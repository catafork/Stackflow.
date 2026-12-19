/**
 * Validation, state machine, formatting, and Google Maps URL helpers
 * for 1-to-1 Voice/Video Calling and One-Time Location Sharing.
 */

export const CALL_TYPES = ['voice', 'video'];
export const VALID_CALL_TYPES = new Set(CALL_TYPES);

export const CALL_STATUSES = [
  'ringing',
  'accepted',
  'connecting',
  'connected',
  'rejected',
  'cancelled',
  'missed',
  'ended',
  'failed',
];

export const VALID_CALL_STATUSES = new Set(CALL_STATUSES);

export const TERMINAL_CALL_STATUSES = new Set([
  'rejected',
  'cancelled',
  'missed',
  'ended',
  'failed',
]);

export const ACTIVE_CALL_STATUSES = new Set([
  'ringing',
  'accepted',
  'connecting',
  'connected',
]);

export const DEFAULT_CALL_RING_TIMEOUT_MS = 45 * 1000;

export const ALLOWED_CALL_TRANSITIONS = {
  ringing: new Set(['accepted', 'rejected', 'cancelled', 'missed', 'failed', 'ended']),
  accepted: new Set(['connecting', 'connected', 'ended', 'failed']),
  connecting: new Set(['connected', 'ended', 'failed']),
  connected: new Set(['connecting', 'ended', 'failed']),
  rejected: new Set([]),
  cancelled: new Set([]),
  missed: new Set([]),
  ended: new Set([]),
  failed: new Set([]),
};

export function isValidCallStatusTransition(fromStatus, toStatus) {
  if (!VALID_CALL_STATUSES.has(fromStatus) || !VALID_CALL_STATUSES.has(toStatus)) {
    return false;
  }
  if (fromStatus === toStatus) return true;
  return Boolean(ALLOWED_CALL_TRANSITIONS[fromStatus]?.has(toStatus));
}

export function generateCallId() {
  let randomHex = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    randomHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  } else {
    randomHex = Math.random().toString(36).slice(2, 10).toUpperCase();
  }
  return `CALL-${Date.now().toString(36).toUpperCase()}-${randomHex}`;
}

export function toCallMillis(value) {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function isCallExpired(call, nowMs = Date.now()) {
  if (!call) return true;
  if (TERMINAL_CALL_STATUSES.has(call.status)) return true;
  const expiresMs = toCallMillis(call.expiresAt);
  if (call.status === 'ringing' && expiresMs > 0 && nowMs >= expiresMs) {
    return true;
  }
  return false;
}

export function computeCallDurationSeconds(call) {
  if (!call) return 0;
  if (typeof call.durationSeconds === 'number' && call.durationSeconds >= 0) {
    return Math.round(call.durationSeconds);
  }
  const startMs = toCallMillis(call.connectedAt);
  const endMs = toCallMillis(call.endedAt);
  if (!startMs || !endMs || endMs <= startMs) return 0;
  return Math.max(0, Math.round((endMs - startMs) / 1000));
}

export function formatCallDuration(totalSeconds = 0) {
  const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(rem).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function getCallStatusDisplayLabel(status) {
  switch (status) {
    case 'ringing':
      return 'Ringing...';
    case 'accepted':
    case 'connecting':
      return 'Connecting...';
    case 'connected':
      return 'Connected';
    case 'rejected':
      return 'Rejected';
    case 'cancelled':
      return 'Cancelled';
    case 'missed':
      return 'Missed';
    case 'ended':
      return 'Call Ended';
    case 'failed':
      return 'Call Failed';
    default:
      return 'Calling...';
  }
}

export const GOOGLE_MAPS_QUERY_PREFIX = 'https://www.google.com/maps/search/?api=1&query=';

/**
 * Generates a standard Google Maps URL from latitude and longitude (no API key required).
 */
export function buildGoogleMapsUrl(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error('Latitude must be a valid number between -90 and 90.');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error('Longitude must be a valid number between -180 and 180.');
  }
  const cleanLat = Number(lat.toFixed(6));
  const cleanLng = Number(lng.toFixed(6));
  return `${GOOGLE_MAPS_QUERY_PREFIX}${cleanLat},${cleanLng}`;
}

export function validateLocationPayload(rawLocation) {
  if (!rawLocation || typeof rawLocation !== 'object') {
    return { valid: false, error: 'Location coordinates are required.' };
  }
  const lat = Number(rawLocation.latitude);
  const lng = Number(rawLocation.longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { valid: false, error: 'Invalid latitude coordinate.' };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { valid: false, error: 'Invalid longitude coordinate.' };
  }

  const cleanLat = Number(lat.toFixed(6));
  const cleanLng = Number(lng.toFixed(6));
  const expectedUrl = buildGoogleMapsUrl(cleanLat, cleanLng);

  if (
    rawLocation.mapsUrl &&
    !String(rawLocation.mapsUrl).startsWith(GOOGLE_MAPS_QUERY_PREFIX)
  ) {
    return { valid: false, error: 'Location URL must be a valid Google Maps query link.' };
  }

  const accuracy =
    rawLocation.accuracyMeters !== undefined && rawLocation.accuracyMeters !== null
      ? Number(rawLocation.accuracyMeters)
      : null;

  return {
    valid: true,
    error: '',
    value: {
      latitude: cleanLat,
      longitude: cleanLng,
      mapsUrl: expectedUrl,
      accuracyMeters: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null,
      label: String(rawLocation.label || 'Shared Current Location').trim().slice(0, 120),
    },
  };
}

export function formatCoordinates(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${latDir}, ${Math.abs(lng).toFixed(5)}° ${lngDir}`;
}
