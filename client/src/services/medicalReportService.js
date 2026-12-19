import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, getBlob, getDownloadURL, ref } from 'firebase/storage';
import { db, storage } from '../firebase/firebaseConfig';
import {
  fileToBase64,
  generateClientId,
  MEDICAL_REPORT_CATEGORIES,
  validateMedicalReportFile,
} from '../utils/aiMedicalValidation';
import { withTimeout } from '../utils/firestoreHelpers';
import { toMillisSafe } from '../utils/reminderEngine';
import { dedupeCachedRequest } from '../utils/requestCache';
import { apiService } from './apiService';
import {
  buildLocalReportKey,
  deleteLocalReportFile,
  downloadLocalReportFile,
  getLocalReportFile,
  getLocalReportObjectUrl,
  isLocalReportPath,
  saveLocalReportFile,
  updateLocalReportFileMeta,
} from './localReportStorage';
import { createNotificationRecord } from './notificationService';

const REPORTS_COL = 'medicalReports';
const PROCESSING_COL = 'medicalReportProcessing';
const LOCAL_REPORTS_CACHE_PREFIX = 'medi_alarm_local_reports_';

function readLocalReportsCache(ownerId) {
  if (!ownerId) return [];
  try {
    const raw = localStorage.getItem(`${LOCAL_REPORTS_CACHE_PREFIX}${ownerId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalReportsCache(ownerId, reports) {
  if (!ownerId) return;
  try {
    localStorage.setItem(
      `${LOCAL_REPORTS_CACHE_PREFIX}${ownerId}`,
      JSON.stringify(reports.slice(0, 200))
    );
  } catch {
    // Ignore localStorage quota warnings — IndexedDB holds all binary files
  }
}

function upsertLocalReportCache(ownerId, report) {
  const list = readLocalReportsCache(ownerId);
  const idx = list.findIndex((r) => r.reportId === report.reportId);
  const serializable = {
    ...report,
    createdAt:
      typeof report.createdAt === 'number'
        ? report.createdAt
        : toMillisSafe(report.createdAt) || Date.now(),
    updatedAt: Date.now(),
  };
  if (idx >= 0) list[idx] = { ...list[idx], ...serializable };
  else list.unshift(serializable);
  writeLocalReportsCache(ownerId, list);
  notifyLocalSubscribers(ownerId);
}

function removeFromLocalReportCache(ownerId, reportId) {
  const list = readLocalReportsCache(ownerId).filter((r) => r.reportId !== reportId);
  writeLocalReportsCache(ownerId, list);
  notifyLocalSubscribers(ownerId);
}

// Lightweight pub/sub so on-device-only fallback updates immediately even offline
const localSubscribers = new Map();

function notifyLocalSubscribers(ownerId) {
  const subs = localSubscribers.get(ownerId);
  if (!subs) return;
  const cached = readLocalReportsCache(ownerId);
  subs.forEach((cb) => cb(cached));
}

function mergeAndSortReports(remoteList = [], localList = []) {
  const map = new Map();
  for (const item of localList) {
    if (item?.reportId) map.set(item.reportId, item);
  }
  for (const item of remoteList) {
    if (item?.reportId) map.set(item.reportId, item);
  }
  return [...map.values()].sort((a, b) => {
    const dateCmp = String(b.reportDate || '').localeCompare(String(a.reportDate || ''));
    if (dateCmp !== 0) return dateCmp;
    return toMillisSafe(b.createdAt) - toMillisSafe(a.createdAt);
  });
}

/**
 * Real-time subscription to medical reports:
 * Combines Firestore synced summaries/metadata with the local device cache so reports
 * stay organized and accessible on-device even without Firebase Storage or while offline.
 */
export function subscribeToMedicalReports(ownerId, onData, onError) {
  if (!ownerId) {
    onData([]);
    return () => {};
  }

  let latestRemote = [];
  let latestLocal = readLocalReportsCache(ownerId);

  const emit = () => {
    onData(mergeAndSortReports(latestRemote, latestLocal));
  };

  if (latestLocal.length > 0) {
    emit();
  }

  const localCb = (list) => {
    latestLocal = list;
    emit();
  };
  if (!localSubscribers.has(ownerId)) {
    localSubscribers.set(ownerId, new Set());
  }
  localSubscribers.get(ownerId).add(localCb);

  const q = query(collection(db, REPORTS_COL), where('ownerId', '==', ownerId));
  const unsubFirestore = onSnapshot(
    q,
    (snap) => {
      latestRemote = snap.docs.map((d) => ({
        ...d.data(),
        reportId: d.data().reportId || d.id,
      }));
      // Keep local cache synced with latest remote summaries
      if (latestRemote.length > 0) {
        writeLocalReportsCache(
          ownerId,
          mergeAndSortReports(latestRemote, latestLocal)
        );
      }
      emit();
    },
    (err) => {
      // If Firestore rules aren't deployed yet for medicalReports, still show on-device reports
      if (latestLocal.length > 0) {
        emit();
      } else {
        onError?.(err);
      }
    }
  );

  return () => {
    unsubFirestore();
    localSubscribers.get(ownerId)?.delete(localCb);
  };
}

/**
 * Resolves a preview URL for either a locally stored device file (IndexedDB `blob:` URL)
 * or a legacy cloud Storage path.
 */
export async function getAuthorizedReportPreview(storagePath) {
  if (!storagePath) return { url: '', isObjectUrl: false, missingOnDevice: false };

  if (isLocalReportPath(storagePath)) {
    const local = await getLocalReportObjectUrl(storagePath);
    if (!local?.url) {
      return { url: '', isObjectUrl: false, missingOnDevice: true };
    }
    return { url: local.url, isObjectUrl: true, missingOnDevice: false };
  }

  const url = await withTimeout(
    getDownloadURL(ref(storage, storagePath)),
    12000,
    'Loading report preview timed out.'
  );
  return { url, isObjectUrl: false, missingOnDevice: false };
}

export async function getAuthorizedReportUrl(storagePath) {
  const res = await getAuthorizedReportPreview(storagePath);
  return res.url;
}

export async function downloadMedicalReport(report) {
  if (!report?.storagePath) {
    throw new Error('No document file is attached to this report.');
  }
  if (isLocalReportPath(report.storagePath)) {
    return downloadLocalReportFile(report.storagePath, report.fileName || report.title);
  }
  const url = await getAuthorizedReportUrl(report.storagePath);
  if (url) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return true;
}

/**
 * Zero-Cloud-Storage Medical Report Pipeline:
 * 1. Validates file (PDF/JPG/JPEG/PNG <= 15 MB).
 * 2. Saves original binary document cleanly on the user's device in IndexedDB (organized by owner/category/date).
 * 3. Stores structured metadata in Firestore (free tier) + local device cache.
 * 4. Sends document to the Express Gemini AI backend for OCR text extraction + structured summary.
 * 5. Saves extracted text + AI summary cleanly in Firestore + device cache (never uploads file to Firebase Storage!).
 */
export async function uploadAndAnalyzeMedicalReport(params) {
  const { ownerId, file, title } = params || {};
  const dedupeKey =
    ownerId && file
      ? `report-upload:${ownerId}:${file.name || ''}:${file.size || 0}:${file.lastModified || 0}:${String(title || '').trim()}`
      : null;
  return dedupeCachedRequest(
    dedupeKey,
    () => executeUploadAndAnalyzeMedicalReport(params),
    { ttlMs: 0 }
  );
}

async function executeUploadAndAnalyzeMedicalReport({
  ownerId,
  uploadedBy,
  file,
  title,
  category = 'Other Medical Documents',
  description = '',
  reportDate = '',
  idToken,
  onProgress,
  onStage,
}) {
  if (!ownerId || !uploadedBy) {
    throw new Error('Authentication is required to add a medical report.');
  }

  const fileError = validateMedicalReportFile(file);
  if (fileError) throw new Error(fileError);

  const cleanTitle = String(title || '').trim();
  if (cleanTitle.length < 2) {
    throw new Error('Please enter a report title (at least 2 characters).');
  }
  const cleanCategory = MEDICAL_REPORT_CATEGORIES.includes(category)
    ? category
    : 'Other Medical Documents';

  const reportId = generateClientId('REP');
  const processingId = generateClientId('PRC');
  const cleanReportDate = String(reportDate || new Date().toISOString().slice(0, 10)).trim();
  const localKey = buildLocalReportKey(ownerId, reportId, file.name);
  const fileType = String(file.type || '').toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type;

  // Step 1: Save original file directly on user's device (IndexedDB) — no cloud storage needed!
  onStage?.('saving_local');
  onProgress?.(35);
  await saveLocalReportFile({
    localKey,
    reportId,
    ownerId,
    category: cleanCategory,
    reportDate: cleanReportDate,
    file,
  });
  onProgress?.(100);

  const nowMs = Date.now();
  const initialReport = {
    reportId,
    ownerId,
    uploadedBy,
    title: cleanTitle,
    category: cleanCategory,
    description: String(description || '').trim().slice(0, 600),
    reportDate: cleanReportDate,
    storagePath: localKey,
    storageLocation: 'device',
    fileName: file.name,
    fileType,
    fileSizeBytes: file.size || 0,
    extractedText: '',
    aiSummary: null,
    processingStatus: 'processing',
    retryCount: 0,
    lastErrorMessage: '',
  };

  // Persist locally right away so it's immediately organized on device
  upsertLocalReportCache(ownerId, { ...initialReport, createdAt: nowMs, updatedAt: nowMs });

  // Sync structured metadata to Firestore (non-fatal if rules aren't published yet)
  let firestoreSynced = false;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, REPORTS_COL, reportId), {
      ...initialReport,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, PROCESSING_COL, processingId), {
      processingId,
      reportId,
      ownerId,
      status: 'processing',
      retryCount: 0,
      processingStartedAt: serverTimestamp(),
      processingCompletedAt: null,
      errorCode: '',
      updatedAt: serverTimestamp(),
    });
    await withTimeout(batch.commit(), 12000);
    firestoreSynced = true;
  } catch {
    // Device-local storage still works completely even if Firestore rules aren't published yet
  }

  // Step 2: Run Gemini AI OCR & Structured Summarization via secure Express backend
  onStage?.('analyzing');
  try {
    const fileBase64 = await fileToBase64(file);
    const analysis = await apiService.analyzeMedicalReport(idToken, {
      ownerId,
      reportId,
      processingId,
      storagePath: localKey,
      fileName: file.name,
      mimeType: fileType,
      title: cleanTitle,
      category: cleanCategory,
      reportDate: cleanReportDate,
      retryCount: 0,
      fileBase64,
    });

    const finalStatus = analysis.processingStatus || 'completed';
    const completedReport = {
      ...initialReport,
      extractedText: analysis.extractedText || '',
      aiSummary: analysis.aiSummary || null,
      processingStatus: finalStatus,
      lastErrorMessage: '',
      createdAt: nowMs,
      updatedAt: Date.now(),
    };

    // Always update device cache with full OCR text & structured AI summary
    upsertLocalReportCache(ownerId, completedReport);

    if (firestoreSynced) {
      try {
        const updateBatch = writeBatch(db);
        updateBatch.update(doc(db, REPORTS_COL, reportId), {
          extractedText: completedReport.extractedText,
          aiSummary: completedReport.aiSummary,
          processingStatus: finalStatus,
          lastErrorMessage: '',
          updatedAt: serverTimestamp(),
        });
        updateBatch.set(
          doc(db, PROCESSING_COL, processingId),
          {
            processingId,
            reportId,
            ownerId,
            status: finalStatus,
            retryCount: 0,
            processingCompletedAt: serverTimestamp(),
            errorCode: '',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        await withTimeout(updateBatch.commit(), 12000);
      } catch {
        // Already saved on device
      }
    }

    createNotificationRecord({
      recipientId: ownerId,
      actorId: uploadedBy,
      title:
        finalStatus === 'needs_verification'
          ? `Report Summary Ready (Verify): ${cleanTitle}`
          : `Report AI Summary Ready: ${cleanTitle}`,
      message: `${cleanCategory} report summarized and saved on your device.`,
      category: 'medicine_update',
      eventType: 'medical_report_processed',
      actionUrl: `/medical-reports?reportId=${reportId}`,
      entityRef: { type: 'medical_report', id: reportId, ownerId },
      dedupeKey: `medrep_${reportId}_${finalStatus}`,
    }).catch(() => {});

    return completedReport;
  } catch (err) {
    const errMsg =
      err.message === 'Failed to fetch'
        ? 'Could not reach the backend server (start Express with `npm run dev`). Your medical report is safely saved on this device—click Retry AI OCR once the server is running.'
        : err.message || 'AI summarization failed. Your report is saved on this device—you can retry anytime.';

    const failedReport = {
      ...initialReport,
      processingStatus: 'failed',
      lastErrorMessage: errMsg.slice(0, 300),
      createdAt: nowMs,
      updatedAt: Date.now(),
    };
    upsertLocalReportCache(ownerId, failedReport);

    if (firestoreSynced) {
      try {
        const failBatch = writeBatch(db);
        failBatch.update(doc(db, REPORTS_COL, reportId), {
          processingStatus: 'failed',
          lastErrorMessage: errMsg.slice(0, 300),
          updatedAt: serverTimestamp(),
        });
        failBatch.set(
          doc(db, PROCESSING_COL, processingId),
          {
            processingId,
            reportId,
            ownerId,
            status: 'failed',
            retryCount: 0,
            processingCompletedAt: serverTimestamp(),
            errorCode: String(err.code || 'AI_PROCESSING_FAILED').slice(0, 60),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        await failBatch.commit();
      } catch {
        // Non-fatal
      }
    }

    return {
      ...failedReport,
      aiWarning: errMsg,
    };
  }
}

/**
 * Retries Gemini OCR & summarization directly from the original file saved on the user's device.
 */
export async function retryMedicalReportProcessing(params) {
  const reportId = params?.report?.reportId;
  if (!reportId || !params?.report?.storagePath) {
    throw new Error('Invalid medical report reference.');
  }
  return dedupeCachedRequest(
    `report-retry:${reportId}`,
    () => executeRetryMedicalReportProcessing(params),
    { ttlMs: 0 }
  );
}

async function executeRetryMedicalReportProcessing({ report, actorUid, idToken }) {
  if (!report?.reportId || !report?.storagePath) {
    throw new Error('Invalid medical report reference.');
  }

  const nextRetry = Number(report.retryCount || 0) + 1;
  const processingId = generateClientId('PRC');

  upsertLocalReportCache(report.ownerId, {
    ...report,
    processingStatus: 'processing',
    retryCount: nextRetry,
    lastErrorMessage: '',
  });

  try {
    let fileBase64 = '';
    if (isLocalReportPath(report.storagePath)) {
      const localRecord = await getLocalReportFile(report.storagePath);
      if (!localRecord?.blob) {
        throw new Error(
          'Original file is stored on another device. Retry AI OCR from the device where you added this report.'
        );
      }
      fileBase64 = await fileToBase64(localRecord.blob);
    } else {
      const blob = await withTimeout(getBlob(ref(storage, report.storagePath)), 15000);
      fileBase64 = await fileToBase64(blob);
    }

    const analysis = await apiService.analyzeMedicalReport(idToken, {
      ownerId: report.ownerId,
      reportId: report.reportId,
      processingId,
      storagePath: report.storagePath,
      fileName: report.fileName,
      mimeType: report.fileType,
      title: report.title,
      category: report.category,
      reportDate: report.reportDate,
      retryCount: nextRetry,
      fileBase64,
    });

    const finalStatus = analysis.processingStatus || 'completed';
    upsertLocalReportCache(report.ownerId, {
      ...report,
      extractedText: analysis.extractedText || '',
      aiSummary: analysis.aiSummary || null,
      processingStatus: finalStatus,
      retryCount: nextRetry,
      lastErrorMessage: '',
    });

    try {
      const doneBatch = writeBatch(db);
      doneBatch.update(doc(db, REPORTS_COL, report.reportId), {
        extractedText: analysis.extractedText || '',
        aiSummary: analysis.aiSummary || null,
        processingStatus: finalStatus,
        retryCount: nextRetry,
        lastErrorMessage: '',
        updatedAt: serverTimestamp(),
      });
      doneBatch.set(
        doc(db, PROCESSING_COL, processingId),
        {
          processingId,
          reportId: report.reportId,
          ownerId: report.ownerId,
          status: finalStatus,
          retryCount: nextRetry,
          processingCompletedAt: serverTimestamp(),
          errorCode: '',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await withTimeout(doneBatch.commit(), 12000);
    } catch {
      // Already saved cleanly on device
    }

    createNotificationRecord({
      recipientId: report.ownerId,
      actorId: actorUid,
      title: `Report Processed: ${report.title}`,
      message: 'AI extraction and structured summary completed.',
      category: 'medicine_update',
      eventType: 'medical_report_processed',
      actionUrl: `/medical-reports?reportId=${report.reportId}`,
      entityRef: { type: 'medical_report', id: report.reportId, ownerId: report.ownerId },
      dedupeKey: `medrep_${report.reportId}_${finalStatus}_r${nextRetry}`,
    }).catch(() => {});

    return analysis;
  } catch (err) {
    const errMsg =
      err.message === 'Failed to fetch'
        ? 'Could not connect to the backend server. Start the Express server and retry.'
        : err.message || 'Retry failed.';

    upsertLocalReportCache(report.ownerId, {
      ...report,
      processingStatus: 'failed',
      retryCount: nextRetry,
      lastErrorMessage: errMsg.slice(0, 300),
    });

    try {
      await updateDoc(doc(db, REPORTS_COL, report.reportId), {
        processingStatus: 'failed',
        retryCount: nextRetry,
        lastErrorMessage: errMsg.slice(0, 300),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal
    }
    throw new Error(errMsg);
  }
}

export async function updateMedicalReportMetadata(report, updates) {
  const reportId = typeof report === 'string' ? report : report?.reportId;
  if (!reportId) throw new Error('Invalid report ID.');

  const safe = {};
  if (typeof updates.title === 'string' && updates.title.trim().length >= 2) {
    safe.title = updates.title.trim().slice(0, 160);
  }
  if (typeof updates.category === 'string' && MEDICAL_REPORT_CATEGORIES.includes(updates.category)) {
    safe.category = updates.category;
  }
  if (typeof updates.description === 'string') {
    safe.description = updates.description.trim().slice(0, 600);
  }
  if (typeof updates.reportDate === 'string') {
    safe.reportDate = updates.reportDate.trim().slice(0, 40);
  }

  if (typeof report === 'object' && report?.ownerId) {
    upsertLocalReportCache(report.ownerId, { ...report, ...safe });
    if (isLocalReportPath(report.storagePath)) {
      await updateLocalReportFileMeta(report.storagePath, safe).catch(() => {});
    }
  }

  try {
    await withTimeout(
      updateDoc(doc(db, REPORTS_COL, reportId), {
        ...safe,
        updatedAt: serverTimestamp(),
      }),
      10000
    );
  } catch {
    // Updated cleanly in device storage
  }
}

/**
 * Deletes a medical report consistently from device storage (IndexedDB + local cache)
 * and Firestore metadata/processing logs.
 */
export async function deleteMedicalReport(report, idToken = null) {
  if (!report?.reportId) return;

  if (isLocalReportPath(report.storagePath)) {
    await deleteLocalReportFile(report.storagePath).catch(() => {});
  } else if (report.storagePath) {
    try {
      await deleteObject(ref(storage, report.storagePath));
    } catch {
      // Non-fatal
    }
  }

  if (report.ownerId) {
    removeFromLocalReportCache(report.ownerId, report.reportId);
  }

  if (idToken && !isLocalReportPath(report.storagePath)) {
    try {
      await apiService.deleteMedicalReportOnServer(idToken, report.reportId);
      return;
    } catch {
      // Fallback to direct Firestore delete below
    }
  }

  try {
    const procSnap = await getDocs(
      query(collection(db, PROCESSING_COL), where('reportId', '==', report.reportId))
    ).catch(() => ({ docs: [] }));

    const batch = writeBatch(db);
    batch.delete(doc(db, REPORTS_COL, report.reportId));
    procSnap.docs.forEach((d) => batch.delete(d.ref));
    await withTimeout(batch.commit(), 10000);
  } catch {
    // Already removed locally
  }
}

export { deleteDoc };
