import { Timestamp } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';

function getProjectId() {
  return String(process.env.FIREBASE_PROJECT_ID || '').trim();
}

function getBaseUrl() {
  const projectId = getProjectId();
  if (!projectId) {
    const err = new Error('FIREBASE_PROJECT_ID is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents`;
}

// ============================================================================
// Firestore REST Value Encoding / Decoding
// ============================================================================

function toRestValue(val) {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (typeof val === 'object' && typeof val.__timestampMs === 'number') {
    return { timestampValue: new Date(val.__timestampMs).toISOString() };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toRestValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        fields[k] = toRestValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromRestValue(fv) {
  if (!fv || typeof fv !== 'object') return null;
  if ('nullValue' in fv) return null;
  if ('booleanValue' in fv) return Boolean(fv.booleanValue);
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('stringValue' in fv) return String(fv.stringValue);
  if ('timestampValue' in fv) return String(fv.timestampValue);
  if ('arrayValue' in fv) {
    const arr = fv.arrayValue?.values || [];
    return arr.map((item) => fromRestValue(item));
  }
  if ('mapValue' in fv) {
    const out = {};
    const fields = fv.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromRestValue(v);
    }
    return out;
  }
  return null;
}

function fromRestDocument(docObj) {
  if (!docObj?.fields) return null;
  const out = {};
  for (const [k, v] of Object.entries(docObj.fields)) {
    out[k] = fromRestValue(v);
  }
  if (docObj.name) {
    out._docId = docObj.name.split('/').pop();
  }
  return out;
}

function toAdminValue(val) {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return Timestamp.fromDate(val);
  if (typeof val === 'object' && typeof val.__timestampMs === 'number') {
    return Timestamp.fromMillis(val.__timestampMs);
  }
  if (Array.isArray(val)) return val.map((item) => toAdminValue(item));
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) out[k] = toAdminValue(v);
    }
    return out;
  }
  return val;
}

function normalizeAdminData(data) {
  if (!data || typeof data !== 'object') return data;
  if (typeof data.toDate === 'function') {
    return data.toDate().toISOString();
  }
  if (Array.isArray(data)) {
    return data.map((item) => normalizeAdminData(item));
  }
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    out[k] = normalizeAdminData(v);
  }
  return out;
}

export function tsFromMs(ms) {
  return { __timestampMs: Number(ms) || Date.now() };
}

function buildRestError(status, bodyText) {
  let msg = `Firestore request failed (${status})`;
  let code = 'FIRESTORE_ERROR';
  try {
    const parsed = JSON.parse(bodyText);
    const errObj = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
    if (errObj?.message) msg = errObj.message;
    if (errObj?.status) code = errObj.status;
  } catch {
    // Keep default
  }
  const error = new Error(msg);
  error.statusCode = status === 403 ? 403 : status === 404 ? 404 : 502;
  error.code = code;
  return error;
}

// ============================================================================
// Dual-Mode Firestore Store (Admin SDK when configured, verified REST otherwise)
// ============================================================================

export async function getFirestoreDoc(collectionName, docId, { idToken } = {}) {
  if (hasAdminCredentials && adminDb) {
    const snap = await adminDb.collection(collectionName).doc(docId).get();
    if (!snap.exists) return null;
    return { _docId: snap.id, ...normalizeAdminData(snap.data()) };
  }

  const url = `${getBaseUrl()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (res.status === 404) return null;
  if (res.status === 403) {
    // In Firestore security rules, `get` on a non-existent or revoked/expired share doc
    // evaluates to permission-denied (403) when non-owner tries to fetch it.
    const err = buildRestError(403, await res.text());
    err.isPermissionDenied = true;
    throw err;
  }
  if (!res.ok) {
    throw buildRestError(res.status, await res.text());
  }

  const json = await res.json();
  return fromRestDocument(json);
}

export async function setFirestoreDoc(collectionName, docId, data, { idToken } = {}) {
  if (hasAdminCredentials && adminDb) {
    await adminDb.collection(collectionName).doc(docId).set(toAdminValue(data));
    return { _docId: docId, ...normalizeAdminData(toAdminValue(data)) };
  }

  const url = `${getBaseUrl()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const fields = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = toRestValue(v);
  }

  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    throw buildRestError(res.status, await res.text());
  }

  const json = await res.json();
  return fromRestDocument(json);
}

export async function patchFirestoreDoc(collectionName, docId, patchData, { idToken } = {}) {
  if (hasAdminCredentials && adminDb) {
    await adminDb.collection(collectionName).doc(docId).update(toAdminValue(patchData));
    return;
  }

  const keys = Object.keys(patchData).filter((k) => patchData[k] !== undefined);
  if (keys.length === 0) return;

  const maskParams = keys
    .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  const url = `${getBaseUrl()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(
    docId
  )}?${maskParams}`;

  const fields = {};
  for (const k of keys) {
    fields[k] = toRestValue(patchData[k]);
  }

  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    throw buildRestError(res.status, await res.text());
  }
}

export async function deleteFirestoreDoc(collectionName, docId, { idToken } = {}) {
  if (hasAdminCredentials && adminDb) {
    await adminDb.collection(collectionName).doc(docId).delete();
    return;
  }

  const url = `${getBaseUrl()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (res.status === 404) return;
  if (!res.ok) {
    throw buildRestError(res.status, await res.text());
  }
}

export async function queryFirestoreDocs(
  collectionName,
  equalityFilters = [],
  { idToken, limit = 100 } = {}
) {
  if (hasAdminCredentials && adminDb) {
    let q = adminDb.collection(collectionName);
    for (const [field, value] of equalityFilters) {
      q = q.where(field, '==', value);
    }
    const snap = await q.limit(limit).get();
    return snap.docs.map((d) => ({ _docId: d.id, ...normalizeAdminData(d.data()) }));
  }

  const url = `${getBaseUrl()}:runQuery`;
  const fieldFilters = equalityFilters.map(([field, value]) => ({
    fieldFilter: {
      field: { fieldPath: field },
      op: 'EQUAL',
      value: toRestValue(value),
    },
  }));

  let whereClause;
  if (fieldFilters.length === 1) {
    whereClause = fieldFilters[0];
  } else if (fieldFilters.length > 1) {
    whereClause = {
      compositeFilter: {
        op: 'AND',
        filters: fieldFilters,
      },
    };
  }

  const structuredQuery = {
    from: [{ collectionId: collectionName }],
    limit,
  };
  if (whereClause) {
    structuredQuery.where = whereClause;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    throw buildRestError(res.status, await res.text());
  }

  const rows = await res.json();
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => Boolean(row?.document))
    .map((row) => fromRestDocument(row.document));
}
