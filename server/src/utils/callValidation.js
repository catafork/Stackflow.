import crypto from 'node:crypto';

export const VALID_CALL_TYPES = new Set(['voice', 'video']);

export const VALID_CALL_STATUSES = new Set([
  'ringing',
  'accepted',
  'connecting',
  'connected',
  'rejected',
  'cancelled',
  'missed',
  'ended',
  'failed',
]);

export const TERMINAL_CALL_STATUSES = new Set([
  'rejected',
  'cancelled',
  'missed',
  'ended',
  'failed',
]);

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

export const GOOGLE_MAPS_QUERY_PREFIX = 'https://www.google.com/maps/search/?api=1&query=';

export function isValidCallStatusTransition(fromStatus, toStatus) {
  if (!VALID_CALL_STATUSES.has(fromStatus) || !VALID_CALL_STATUSES.has(toStatus)) {
    return false;
  }
  if (fromStatus === toStatus) return true;
  return Boolean(ALLOWED_CALL_TRANSITIONS[fromStatus]?.has(toStatus));
}

export function buildGoogleMapsUrl(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error('Latitude must be between -90 and 90.');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error('Longitude must be between -180 and 180.');
  }
  return `${GOOGLE_MAPS_QUERY_PREFIX}${Number(lat.toFixed(6))},${Number(lng.toFixed(6))}`;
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
  if (
    rawLocation.mapsUrl &&
    !String(rawLocation.mapsUrl).startsWith(GOOGLE_MAPS_QUERY_PREFIX)
  ) {
    return { valid: false, error: 'Location URL must use https://www.google.com/maps/search/?api=1&query=' };
  }

  const cleanLat = Number(lat.toFixed(6));
  const cleanLng = Number(lng.toFixed(6));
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
      mapsUrl: buildGoogleMapsUrl(cleanLat, cleanLng),
      accuracyMeters: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null,
      label: String(rawLocation.label || 'Shared Current Location').trim().slice(0, 120),
    },
  };
}

/**
 * Generates WebRTC ICE server configuration on the trusted server:
 * - Always includes reliable public STUN servers (or STUN_URLS from env).
 * - When TURN_URLS + TURN_SHARED_SECRET are configured, mints short-lived RFC HMAC-SHA1
 *   ephemeral TURN credentials (never exposing the shared secret to the frontend!).
 * - Also supports TURN_URLS + TURN_USERNAME + TURN_CREDENTIAL kept strictly server-side
 *   and delivered only over authenticated HTTPS requests.
 */
export function buildIceServerConfig(userId = 'anonymous', env = process.env, nowSeconds = Math.floor(Date.now() / 1000)) {
  const stunUrls = String(
    env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302'
  )
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  const iceServers = [{ urls: stunUrls }];
  let turnConfigured = false;
  let ttlSeconds = 0;

  const turnUrls = String(env.TURN_URLS || env.TURN_URL || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  if (turnUrls.length > 0 && env.TURN_SHARED_SECRET) {
    ttlSeconds = Math.min(Math.max(Number(env.TURN_CREDENTIAL_TTL_SECONDS) || 3600, 300), 86400);
    const expiry = nowSeconds + ttlSeconds;
    const safeUid = String(userId || 'user').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || 'user';
    const username = `${expiry}:${safeUid}`;
    const credential = crypto
      .createHmac('sha1', String(env.TURN_SHARED_SECRET))
      .update(username)
      .digest('base64');

    iceServers.push({
      urls: turnUrls,
      username,
      credential,
    });
    turnConfigured = true;
  } else if (turnUrls.length > 0 && env.TURN_USERNAME && env.TURN_CREDENTIAL) {
    iceServers.push({
      urls: turnUrls,
      username: String(env.TURN_USERNAME),
      credential: String(env.TURN_CREDENTIAL),
    });
    turnConfigured = true;
  }

  return {
    iceServers,
    turnConfigured,
    ttlSeconds,
  };
}
