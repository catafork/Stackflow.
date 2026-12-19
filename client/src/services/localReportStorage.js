/**
 * Organized On-Device Medical Report File Vault (IndexedDB).
 * Stores original PDF, JPG, JPEG, and PNG files directly on the user's device
 * (no cloud/Firebase Storage required), organized by ownerId, category, reportDate, and reportId.
 * Falls back cleanly to an in-memory Map in environments without IndexedDB (e.g. unit tests).
 */

const DB_NAME = 'medi_alarm_local_vault';
const DB_VERSION = 1;
const STORE_NAME = 'reportFiles';

const memoryFallback = new Map();

function hasIndexedDb() {
  return typeof indexedDB !== 'undefined';
}

function openVaultDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'localKey' });
        store.createIndex('ownerId', 'ownerId', { unique: false });
        store.createIndex('category', 'category', { unique: false });
        store.createIndex('reportId', 'reportId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Unable to open local device storage.'));
  });
}

export function buildLocalReportKey(ownerId, reportId, fileName = 'report') {
  const safeName = String(fileName || 'report')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 90);
  return `local://medicalReports/${ownerId}/${reportId}/${safeName}`;
}

export function isLocalReportPath(storagePath = '') {
  return String(storagePath || '').startsWith('local://');
}

/**
 * Saves an original medical report File/Blob persistently on the user's device.
 */
export async function saveLocalReportFile({
  localKey,
  reportId,
  ownerId,
  category = 'Other Medical Documents',
  reportDate = '',
  file,
}) {
  if (!localKey || !file) {
    throw new Error('Missing file data for local storage.');
  }

  const record = {
    localKey,
    reportId,
    ownerId,
    category,
    reportDate,
    fileName: file.name || 'medical-report',
    fileType: file.type || 'application/octet-stream',
    size: file.size || 0,
    blob: file,
    savedAt: Date.now(),
  };

  if (!hasIndexedDb()) {
    memoryFallback.set(localKey, record);
    return record;
  }

  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve(record);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Could not save file to device storage.'));
    };
  });
}

/**
 * Retrieves an original medical report record (including binary Blob) from the user's device.
 */
export async function getLocalReportFile(localKey) {
  if (!localKey) return null;

  if (!hasIndexedDb()) {
    return memoryFallback.get(localKey) || null;
  }

  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(localKey);
    req.onsuccess = () => {
      db.close();
      resolve(req.result || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Could not read file from device storage.'));
    };
  });
}

/**
 * Updates metadata tags (category / reportDate) stored alongside the local file.
 */
export async function updateLocalReportFileMeta(localKey, patch = {}) {
  if (!localKey) return;
  const existing = await getLocalReportFile(localKey);
  if (!existing) return;

  const updated = {
    ...existing,
    ...(patch.category ? { category: patch.category } : {}),
    ...(patch.reportDate ? { reportDate: patch.reportDate } : {}),
  };

  if (!hasIndexedDb()) {
    memoryFallback.set(localKey, updated);
    return;
  }

  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

/**
 * Deletes an original medical report file from the user's device.
 */
export async function deleteLocalReportFile(localKey) {
  if (!localKey) return;

  if (!hasIndexedDb()) {
    memoryFallback.delete(localKey);
    return;
  }

  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(localKey);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

/**
 * Creates a browser Object URL (`blob:...`) for instant previewing of a locally stored PDF or image.
 * Caller should call `URL.revokeObjectURL(url)` when finished.
 */
export async function getLocalReportObjectUrl(localKey) {
  const record = await getLocalReportFile(localKey);
  if (!record?.blob) return null;
  return {
    url: URL.createObjectURL(record.blob),
    fileName: record.fileName,
    fileType: record.fileType,
    size: record.size,
  };
}

/**
 * Triggers a direct file download straight from device storage.
 */
export async function downloadLocalReportFile(localKey, fallbackName = 'medical-report') {
  const result = await getLocalReportObjectUrl(localKey);
  if (!result?.url) {
    throw new Error(
      'This original document is not stored on this device. Open it on the device where it was originally added.'
    );
  }
  const link = document.createElement('a');
  link.href = result.url;
  link.download = result.fileName || fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(result.url), 10000);
  return true;
}

/**
 * Lists all locally stored files for an owner to compute device storage usage & availability.
 */
export async function listLocalReportFiles(ownerId) {
  if (!ownerId) return [];

  if (!hasIndexedDb()) {
    return [...memoryFallback.values()].filter((r) => r.ownerId === ownerId);
  }

  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const idx = tx.objectStore(STORE_NAME).index('ownerId');
    const req = idx.getAll(ownerId);
    req.onsuccess = () => {
      db.close();
      resolve(req.result || []);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Could not read local device files.'));
    };
  });
}

export async function getLocalVaultStats(ownerId) {
  try {
    const files = await listLocalReportFiles(ownerId);
    const totalBytes = files.reduce((sum, f) => sum + Number(f.size || 0), 0);
    return {
      fileCount: files.length,
      totalBytes,
      storedKeys: new Set(files.map((f) => f.localKey)),
    };
  } catch {
    return { fileCount: 0, totalBytes: 0, storedKeys: new Set() };
  }
}

export function formatBytes(bytes = 0) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
