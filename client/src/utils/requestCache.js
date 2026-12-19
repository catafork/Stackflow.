/**
 * In-flight request deduplication & bounded TTL read cache for Firestore and AI calls.
 * - Prevents duplicate concurrent Firestore reads or Gemini API calls for identical keys.
 * - Caches reusable read results briefly in memory and invalidates immediately on writes.
 * - Never caches rejected/failed requests so retries always run fresh.
 */

const MAX_CACHE_ENTRIES = 120;
const responseCache = new Map(); // key -> { value, expiresAt }
const inFlightRequests = new Map(); // key -> Promise

function pruneCacheIfNeeded() {
  const now = Date.now();
  for (const [k, entry] of responseCache.entries()) {
    if (entry.expiresAt <= now) {
      responseCache.delete(k);
    }
  }
  while (responseCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey === undefined) break;
    responseCache.delete(oldestKey);
  }
}

export function getCachedValue(key) {
  const entry = responseCache.get(key);
  if (!entry) return { hit: false, value: undefined };
  if (entry.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return { hit: false, value: undefined };
  }
  return { hit: true, value: entry.value };
}

export function setCachedValue(key, value, ttlMs = 30000) {
  if (!key || ttlMs <= 0) return value;
  pruneCacheIfNeeded();
  responseCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
  return value;
}

/**
 * Deduplicates concurrent calls with the same key and optionally caches successful results.
 * Failed calls are never cached and clear their in-flight slot immediately for retry.
 */
export async function dedupeCachedRequest(key, fetcher, { ttlMs = 0, forceRefresh = false } = {}) {
  if (!key) return fetcher();

  if (!forceRefresh && ttlMs > 0) {
    const cached = getCachedValue(key);
    if (cached.hit) return cached.value;
  }

  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key);
  }

  const promise = Promise.resolve()
    .then(() => fetcher())
    .then((result) => {
      if (ttlMs > 0) {
        setCachedValue(key, result, ttlMs);
      }
      return result;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, promise);
  return promise;
}

export function invalidateCacheKey(key) {
  if (!key) return;
  responseCache.delete(key);
}

export function invalidateCachePrefix(prefix) {
  if (!prefix) return;
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

export function clearRequestCache() {
  responseCache.clear();
  inFlightRequests.clear();
}

export function getRequestCacheStats() {
  return {
    cachedEntries: responseCache.size,
    inFlightCount: inFlightRequests.size,
  };
}
