import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { FieldValue } from 'firebase-admin/firestore';
import {
  adminDb,
  adminStorage,
  hasAdminCredentials,
} from '../config/firebaseAdmin.js';
import {
  requireVerifiedEmail,
  verifyFirebaseToken,
} from '../middleware/authMiddleware.js';
import {
  analyzeMedicalReportWithGemini,
  extractMedicineImageWithGemini,
  isGeminiConfigured,
} from '../services/geminiService.js';
import {
  generateExtractionId,
  generateProcessingId,
} from '../utils/aiMedicalValidation.js';

const router = Router();

// Allow larger JSON bodies strictly on AI document/image analysis endpoints (up to ~15 MB file -> ~22 MB base64)
router.use(express.json({ limit: '22mb' }));

const aiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many AI document analysis requests. Please wait a few minutes and try again.',
    code: 'AI_RATE_LIMIT_EXCEEDED',
  },
});

router.use(aiRateLimiter);

async function hasScopedPermission(ownerId, actorUid, permKey, allowMutual = false) {
  if (!ownerId || !actorUid) return false;
  if (ownerId === actorUid) return true;
  if (!hasAdminCredentials || !adminDb) return false;

  const direct = await adminDb
    .collection('patientAccess')
    .doc(`${ownerId}_${actorUid}`)
    .get();
  if (direct.exists) {
    const d = direct.data();
    if (d?.accessStatus === 'active' && Boolean(d?.permissions?.[permKey])) {
      return true;
    }
  }

  if (allowMutual) {
    const reverse = await adminDb
      .collection('patientAccess')
      .doc(`${actorUid}_${ownerId}`)
      .get();
    if (reverse.exists) {
      const r = reverse.data();
      if (r?.accessStatus === 'active' && Boolean(r?.permissions?.[permKey])) {
        return true;
      }
    }
  }

  return false;
}

async function resolveFileBase64({ fileBase64, storagePath, expectedOwnerPrefix }) {
  if (typeof fileBase64 === 'string' && fileBase64.trim().length > 20) {
    return fileBase64.trim();
  }
  if (storagePath && hasAdminCredentials && adminStorage) {
    const cleanPath = String(storagePath).replace(/^\/+/, '');
    if (expectedOwnerPrefix && !cleanPath.startsWith(expectedOwnerPrefix)) {
      const err = new Error('Storage path does not match the authorized owner scope.');
      err.statusCode = 403;
      err.code = 'INVALID_STORAGE_PATH';
      throw err;
    }
    const [buffer] = await adminStorage.bucket().file(cleanPath).download();
    return buffer.toString('base64');
  }
  const err = new Error('Document data is missing. Upload the file and try again.');
  err.statusCode = 400;
  err.code = 'DOCUMENT_MISSING';
  throw err;
}

/**
 * Reports only whether AI processing is configured (never reveals keys or internal routing details).
 */
router.get('/status', verifyFirebaseToken, (req, res) => {
  res.json({
    configured: isGeminiConfigured(),
  });
});

/**
 * Processes an uploaded medical report (PDF / JPG / JPEG / PNG) via Google Gemini OCR
 * and generates a validated non-diagnostic structured summary.
 */
router.post(
  '/medical-reports/analyze',
  verifyFirebaseToken,
  requireVerifiedEmail,
  async (req, res, next) => {
    const ownerId = String(req.body?.ownerId || req.user.uid).trim();
    const reportId = String(req.body?.reportId || '').trim();
    const processingId = String(req.body?.processingId || generateProcessingId()).trim();
    const storagePath = String(req.body?.storagePath || '').trim();
    const mimeType = String(req.body?.mimeType || req.body?.fileType || '').trim();
    const title = String(req.body?.title || '').trim().slice(0, 160);
    const category = String(req.body?.category || 'Other Medical Documents').trim().slice(0, 60);
    const reportDate = String(req.body?.reportDate || '').trim().slice(0, 40);

    try {
      const allowed = await hasScopedPermission(ownerId, req.user.uid, 'uploadMedicalReports', false);
      if (!allowed) {
        return res.status(403).json({
          error: 'You do not have Upload Medical Reports permission for this profile.',
          code: 'MEDICAL_REPORT_UPLOAD_DENIED',
        });
      }

      const base64Data = await resolveFileBase64({
        fileBase64: req.body?.fileBase64,
        storagePath,
        expectedOwnerPrefix: `medicalReports/${ownerId}/`,
      });

      const result = await analyzeMedicalReportWithGemini(
        {
          base64Data,
          mimeType,
          title,
          category,
          reportDate,
        },
        { bypassCache: Number(req.body?.retryCount || 0) > 0 }
      );

      // Persist directly via Admin SDK when configured (client also safely handles state updates)
      if (hasAdminCredentials && adminDb && reportId) {
        const batch = adminDb.batch();
        const reportRef = adminDb.collection('medicalReports').doc(reportId);
        const existingReport = await reportRef.get();
        if (existingReport.exists && existingReport.data()?.ownerId === ownerId) {
          batch.update(reportRef, {
            extractedText: result.extractedText,
            aiSummary: result.aiSummary,
            processingStatus: result.processingStatus,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        batch.set(
          adminDb.collection('medicalReportProcessing').doc(processingId),
          {
            processingId,
            reportId,
            ownerId,
            status: result.processingStatus,
            retryCount: Number(req.body?.retryCount || 0),
            processingCompletedAt: FieldValue.serverTimestamp(),
            errorCode: '',
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        await batch.commit();
      }

      return res.json({
        reportId,
        processingId,
        ...result,
      });
    } catch (error) {
      // Never log sensitive medical content — only sanitized error code
      console.error('Medical report AI analysis failed:', error.code || error.message);

      if (hasAdminCredentials && adminDb && reportId) {
        try {
          await adminDb
            .collection('medicalReportProcessing')
            .doc(processingId)
            .set(
              {
                processingId,
                reportId,
                ownerId,
                status: 'failed',
                retryCount: Number(req.body?.retryCount || 0),
                processingCompletedAt: FieldValue.serverTimestamp(),
                errorCode: String(error.code || 'AI_PROCESSING_FAILED').slice(0, 60),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
        } catch {
          // Non-fatal
        }
      }

      if (error.statusCode) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code || 'AI_PROCESSING_FAILED',
        });
      }
      return next(error);
    }
  }
);

/**
 * Extracts medicine or prescription details from an uploaded photo using Google Gemini.
 * Strictly returns staged extraction fields for user verification — NEVER auto-saves a medicine.
 */
router.post(
  '/medicines/extract',
  verifyFirebaseToken,
  requireVerifiedEmail,
  async (req, res, next) => {
    const ownerId = String(req.body?.ownerId || req.user.uid).trim();
    const extractionId = String(req.body?.extractionId || generateExtractionId()).trim();
    const storagePath = String(req.body?.storagePath || '').trim();
    const mimeType = String(req.body?.mimeType || '').trim();
    const imageHint = String(req.body?.imageHint || 'auto').trim().slice(0, 40);

    try {
      const allowed = await hasScopedPermission(ownerId, req.user.uid, 'editMedicines', false);
      if (!allowed) {
        return res.status(403).json({
          error: 'You do not have Edit Medicine Records permission for this profile.',
          code: 'MEDICINE_EXTRACT_DENIED',
        });
      }

      const base64Data = await resolveFileBase64({
        fileBase64: req.body?.fileBase64,
        storagePath,
        expectedOwnerPrefix: `medicineAiImages/${ownerId}/`,
      });

      const extraction = await extractMedicineImageWithGemini(
        {
          base64Data,
          mimeType,
          imageHint,
        },
        { bypassCache: Boolean(req.body?.forceRetry) }
      );

      if (hasAdminCredentials && adminDb && extractionId) {
        await adminDb
          .collection('medicineAiExtractions')
          .doc(extractionId)
          .set(
            {
              extractionId,
              ownerId,
              uploadedBy: req.user.uid,
              imageStoragePath: storagePath,
              sourceType: extraction.sourceType,
              extractedFields: extraction.extractedFields,
              fieldVerificationStatus: extraction.fieldVerificationStatus,
              warnings: extraction.warnings,
              processingStatus: extraction.processingStatus,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
      }

      return res.json({
        extractionId,
        ownerId,
        imageStoragePath: storagePath,
        ...extraction,
      });
    } catch (error) {
      console.error('Medicine AI extraction failed:', error.code || error.message);

      if (error.statusCode) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code || 'AI_EXTRACTION_FAILED',
        });
      }
      return next(error);
    }
  }
);

export default router;
