import crypto from 'node:crypto';
import {
  MEDICAL_REPORT_CATEGORIES,
  validateAndNormalizeMedicalReportResult,
  validateAndNormalizeMedicineExtraction,
  validateBase64Document,
} from '../utils/aiMedicalValidation.js';

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const KEY_HEALTH_TTL_MS = 5 * 60 * 1000;
const GEMINI_RESULT_CACHE_TTL_MS = 5 * 60 * 1000;
const GEMINI_RESULT_CACHE_MAX = 25;

// In-memory server-side key health cache (never exposed to clients or logs)
const keyHealthCache = new Map();
// Deduplicates identical concurrent/recent Gemini OCR requests (never caches failures)
const geminiInFlightMap = new Map();
const geminiResultCache = new Map();

export function resetGeminiKeyHealthCache() {
  keyHealthCache.clear();
  geminiInFlightMap.clear();
  geminiResultCache.clear();
}

function buildGeminiFingerprint(parts = []) {
  const hash = crypto.createHash('sha256');
  for (const part of parts) {
    hash.update(String(part ?? ''));
    hash.update('\u0000');
  }
  return hash.digest('hex');
}

async function runDeduplicatedGeminiTask(fingerprint, taskFn, { bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache) {
    const cached = geminiResultCache.get(fingerprint);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
    if (cached) geminiResultCache.delete(fingerprint);

    if (geminiInFlightMap.has(fingerprint)) {
      return geminiInFlightMap.get(fingerprint);
    }
  }

  const promise = Promise.resolve()
    .then(() => taskFn())
    .then((result) => {
      if (geminiResultCache.size >= GEMINI_RESULT_CACHE_MAX) {
        const oldest = geminiResultCache.keys().next().value;
        if (oldest !== undefined) geminiResultCache.delete(oldest);
      }
      geminiResultCache.set(fingerprint, {
        value: result,
        expiresAt: Date.now() + GEMINI_RESULT_CACHE_TTL_MS,
      });
      return result;
    })
    .finally(() => {
      geminiInFlightMap.delete(fingerprint);
    });

  if (!bypassCache) {
    geminiInFlightMap.set(fingerprint, promise);
  }
  return promise;
}

export function getConfiguredGeminiKeys(env = process.env) {
  const raw = [];
  if (env.GEMINI_API_KEY_1) raw.push(env.GEMINI_API_KEY_1);
  if (env.GEMINI_API_KEY_2) raw.push(env.GEMINI_API_KEY_2);
  if (env.GEMINI_API_KEYS) {
    raw.push(...String(env.GEMINI_API_KEYS).split(','));
  }
  if (env.GEMINI_API_KEY) raw.push(env.GEMINI_API_KEY);

  const unique = [];
  const seen = new Set();
  for (const item of raw) {
    const clean = String(item || '').trim();
    if (clean.length > 10 && !seen.has(clean)) {
      seen.add(clean);
      unique.push(clean);
    }
  }
  return unique;
}

export function isGeminiConfigured(env = process.env) {
  return getConfiguredGeminiKeys(env).length > 0;
}

export function getGeminiModelName(env = process.env) {
  return (env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
}

function shuffleKeys(list, randomFn = Math.random) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(randomFn() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Lightweight zero-token probe to verify whether a Gemini API key is active.
 */
async function probeSingleGeminiKey(key, fetchImpl = fetch) {
  const now = Date.now();
  const cached = keyHealthCache.get(key);
  if (cached && now - cached.checkedAt < KEY_HEALTH_TTL_MS) {
    return cached.healthy;
  }

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(
      key
    )}`;
    const res = await fetchImpl(url, { method: 'GET' });
    const healthy = res.ok;
    keyHealthCache.set(key, { healthy, checkedAt: now });
    return healthy;
  } catch {
    keyHealthCache.set(key, { healthy: false, checkedAt: now });
    return false;
  }
}

/**
 * Resolves the ordered list of Gemini API keys to try:
 * - If only 1 key is configured or only 1 key is working, uses it directly without shuffling.
 * - If 2+ keys are working, shuffles randomly so requests distribute across healthy keys,
 *   keeping remaining healthy keys as silent automatic failover.
 */
export async function resolveOrderedGeminiKeys({
  keys = getConfiguredGeminiKeys(),
  fetchImpl = fetch,
  randomFn = Math.random,
  skipHealthProbe = false,
} = {}) {
  const cleanKeys = [...new Set((keys || []).map((k) => String(k || '').trim()).filter((k) => k.length > 10))];
  if (cleanKeys.length <= 1) {
    return cleanKeys;
  }

  if (skipHealthProbe) {
    return shuffleKeys(cleanKeys, randomFn);
  }

  const probeResults = await Promise.all(
    cleanKeys.map(async (key) => ({
      key,
      healthy: await probeSingleGeminiKey(key, fetchImpl),
    }))
  );

  const workingKeys = probeResults.filter((r) => r.healthy).map((r) => r.key);

  if (workingKeys.length === 1) {
    // Only one working key available — do not shuffle, use it directly
    return [workingKeys[0]];
  }

  if (workingKeys.length > 1) {
    // Multiple working keys available — shuffle and pick randomly (with failover order)
    return shuffleKeys(workingKeys, randomFn);
  }

  // Fallback if probes all failed due to transient network hiccup: try keys in random order
  return shuffleKeys(cleanKeys, randomFn);
}

function extractJsonTextFromGeminiResponse(payload) {
  const candidates = payload?.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    const blockReason = payload?.promptFeedback?.blockReason;
    const err = new Error(
      blockReason
        ? `Gemini could not process this document (${blockReason}).`
        : 'Gemini returned an empty response for this document.'
    );
    err.code = 'GEMINI_EMPTY_RESPONSE';
    throw err;
  }

  const parts = candidates[0]?.content?.parts || [];
  const combined = parts
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .join('\n')
    .trim();

  if (!combined) {
    const err = new Error('Gemini did not return readable output for this document.');
    err.code = 'GEMINI_EMPTY_RESPONSE';
    throw err;
  }

  // Strip accidental markdown fences if present
  const cleaned = combined
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    const err = new Error('AI returned an invalid structured response. Please retry processing.');
    err.code = 'GEMINI_INVALID_JSON';
    throw err;
  }
}

async function callGeminiMultimodalJson({
  prompt,
  base64Data,
  mimeType,
  fetchImpl = fetch,
  apiKey = null,
  apiKeys = null,
  model = getGeminiModelName(),
  randomFn = Math.random,
  skipHealthProbe = false,
}) {
  const candidateKeys = apiKey
    ? [String(apiKey).trim()].filter((k) => k.length > 10)
    : Array.isArray(apiKeys) && apiKeys.length > 0
      ? await resolveOrderedGeminiKeys({
          keys: apiKeys,
          fetchImpl,
          randomFn,
          skipHealthProbe,
        })
      : await resolveOrderedGeminiKeys({
          keys: getConfiguredGeminiKeys(),
          fetchImpl,
          randomFn,
          skipHealthProbe,
        });

  if (candidateKeys.length === 0) {
    const err = new Error(
      'AI document service is temporarily unavailable. Please try again shortly.'
    );
    err.code = 'GEMINI_NOT_CONFIGURED';
    err.statusCode = 503;
    throw err;
  }

  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  };

  let lastError = null;

  for (let i = 0; i < candidateKeys.length; i += 1) {
    const currentKey = candidateKeys[i];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(currentKey)}`;

    let response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      keyHealthCache.set(currentKey, { healthy: false, checkedAt: Date.now() });
      lastError = Object.assign(
        new Error('Unable to reach AI processing service. Please try again.'),
        { code: 'GEMINI_NETWORK_ERROR', statusCode: 502 }
      );
      continue;
    }

    if (!response.ok) {
      const errPayload = await response.json().catch(() => ({}));
      const rawMsg = errPayload?.error?.message || `AI service returned HTTP ${response.status}.`;
      const isRetryableKeyError =
        response.status === 401 ||
        response.status === 403 ||
        response.status === 429 ||
        response.status >= 500;

      if (isRetryableKeyError) {
        keyHealthCache.set(currentKey, { healthy: false, checkedAt: Date.now() });
      }

      lastError = Object.assign(
        new Error(
          response.status === 429
            ? 'AI processing is busy right now. Please wait a moment and retry.'
            : `AI document processing failed: ${rawMsg}`
        ),
        {
          code: response.status === 429 ? 'GEMINI_RATE_LIMITED' : 'GEMINI_API_ERROR',
          statusCode: response.status === 429 ? 429 : 502,
        }
      );

      if (isRetryableKeyError && i < candidateKeys.length - 1) {
        continue;
      }
      throw lastError;
    }

    keyHealthCache.set(currentKey, { healthy: true, checkedAt: Date.now() });
    const json = await response.json();
    return extractJsonTextFromGeminiResponse(json);
  }

  throw (
    lastError ||
    Object.assign(new Error('AI document processing failed. Please try again.'), {
      code: 'GEMINI_API_ERROR',
      statusCode: 502,
    })
  );
}

/**
 * OCR + Structured Non-Diagnostic Medical Report Analysis via Google Gemini.
 */
export async function analyzeMedicalReportWithGemini(
  { base64Data, mimeType, title = '', category = 'Other Medical Documents', reportDate = '' },
  options = {}
) {
  const checked = validateBase64Document({ base64Data, mimeType, kind: 'report' });
  if (!checked.valid) {
    const err = new Error(checked.error);
    err.code = 'INVALID_DOCUMENT';
    err.statusCode = 400;
    throw err;
  }

  const prompt = `You are a careful medical document OCR and plain-language summary assistant.
Analyze the attached medical document (${checked.cleanMime}, user category: "${category}").

STRICT SAFETY & ACCURACY RULES:
1. Extract ALL readable text accurately across all pages into "extractedText".
2. NEVER invent, guess, or fabricate missing numbers, dates, units, or reference ranges. Leave missing fields as "".
3. Preserve original units and reference ranges verbatim from the document.
4. Clearly list any blurry, handwritten, cut-off, or uncertain areas in "uncertainSections" and set "needsVerification": true.
5. NEVER diagnose diseases, NEVER prescribe treatments, and NEVER recommend changing any medications.
6. Distinguish extracted report facts ("mainFindings", "testResults", "importantObservations") from the plain-language explanation ("simpleExplanation") and questions for a clinician ("doctorFollowUp").
7. Allowed categories for reference: ${MEDICAL_REPORT_CATEGORIES.join(', ')}.

Return ONLY valid JSON matching this exact schema:
{
  "extractedText": "Full OCR text extracted from the document",
  "reportInfo": {
    "title": "Document title if visible, else empty string",
    "patientName": "Patient name if visible, else empty string",
    "reportDate": "Report date (YYYY-MM-DD if clear, or verbatim date), else empty string",
    "facilityName": "Hospital, clinic, or laboratory name if visible, else empty string"
  },
  "mainFindings": ["Key factual findings stated directly in the document"],
  "testResults": [
    {
      "testName": "Exact test name",
      "result": "Exact result value",
      "unit": "Exact unit or empty string",
      "referenceRange": "Exact reference range or empty string",
      "status": "normal | high | low | abnormal | borderline | critical | not_specified",
      "confidence": "extracted | needs_verification"
    }
  ],
  "importantObservations": ["Values flagged as High, Low, or outside stated reference ranges in the report"],
  "simpleExplanation": "Plain-language explanation of medical terms found in this report (non-diagnostic)",
  "doctorFollowUp": ["Helpful questions or flagged values the user may discuss with their healthcare professional"],
  "uncertainSections": ["Any unreadable, blurry, or uncertain lines"],
  "needsVerification": false
}`;

  const fingerprint = buildGeminiFingerprint([
    'medical-report',
    checked.cleanMime,
    category,
    title,
    reportDate,
    checked.cleanBase64,
  ]);

  const rawAi = await runDeduplicatedGeminiTask(
    fingerprint,
    () =>
      callGeminiMultimodalJson({
        prompt,
        base64Data: checked.cleanBase64,
        mimeType: checked.cleanMime,
        ...options,
      }),
    { bypassCache: Boolean(options.bypassCache) }
  );

  return validateAndNormalizeMedicalReportResult(rawAi, { title, reportDate });
}

/**
 * Multimodal Medicine Package / Label / Prescription Extraction via Google Gemini.
 * Enforces Smart Extraction Rules both in the prompt and programmatically afterwards.
 */
export async function extractMedicineImageWithGemini(
  { base64Data, mimeType, imageHint = 'auto' },
  options = {}
) {
  const checked = validateBase64Document({ base64Data, mimeType, kind: 'medicine' });
  if (!checked.valid) {
    const err = new Error(checked.error);
    err.code = 'INVALID_IMAGE';
    err.statusCode = 400;
    throw err;
  }

  const prompt = `You are a careful medicine label and prescription OCR extraction assistant.
Inspect the attached image (user hint: "${imageHint}").

CRITICAL SMART EXTRACTION RULES:
1. First classify "sourceType":
   - "medicine_package" if this is a medicine box, bottle, blister strip, or general retail/packaging label.
   - "prescription" if this is a doctor's prescription or patient-specific pharmacy dispensing label showing prescribed instructions.
   - "unknown" if unclear.
2. Extract ONLY information that is directly visible and reliably readable in the image.
3. NEVER invent medicine names. NEVER guess dosage.
4. NEVER assume a frequency (for example, do NOT guess "Twice daily") and NEVER infer frequency from the medicine type.
5. NEVER invent administration times unless exact clock times are printed/written on the prescription (convert to 24-hour HH:MM only if explicitly stated).
6. NEVER calculate treatment duration or start/end dates unless explicitly stated.
7. If this is a "medicine_package", leave "frequency", "administrationTimes", "durationText", "startDate", "endDate", "prescriberName", "clinicName", and "prescriptionDate" empty ("" or []).
8. If any field is unreadable, handwritten ambiguously, or uncertain, mark its status in "fieldVerificationStatus" as "needs_verification". If not visible, leave the value empty and mark status "not_found". Only mark "extracted" when clearly readable.
9. For "administrationRoute", use one of: Oral, Sublingual, Topical, Inhalation, Injection, Ophthalmic, Otic, Nasal, Transdermal, Other, or "".
10. For "frequency", map ONLY when explicitly stated to one of: Once daily, Twice daily, Three times daily, Four times daily, Every 8 hours, Every 12 hours, Weekly, Specific days, Custom, As directed, or "".

Return ONLY valid JSON matching this exact schema:
{
  "sourceType": "medicine_package | prescription | unknown",
  "rawText": "Visible text read from the image",
  "extractedFields": {
    "medicineName": "",
    "genericName": "",
    "brandName": "",
    "strength": "",
    "dosageForm": "",
    "administrationRoute": "",
    "manufacturer": "",
    "dosageInstructions": "",
    "frequency": "",
    "customFrequency": "",
    "administrationTimes": [],
    "durationText": "",
    "startDate": "",
    "endDate": "",
    "foodInstruction": "",
    "specialInstructions": "",
    "prescriberName": "",
    "clinicName": "",
    "prescriptionDate": ""
  },
  "fieldVerificationStatus": {
    "medicineName": "extracted | needs_verification | not_found",
    "genericName": "extracted | needs_verification | not_found",
    "brandName": "extracted | needs_verification | not_found",
    "strength": "extracted | needs_verification | not_found",
    "dosageForm": "extracted | needs_verification | not_found",
    "administrationRoute": "extracted | needs_verification | not_found",
    "manufacturer": "extracted | needs_verification | not_found",
    "dosageInstructions": "extracted | needs_verification | not_found",
    "frequency": "extracted | needs_verification | not_found",
    "customFrequency": "extracted | needs_verification | not_found",
    "administrationTimes": "extracted | needs_verification | not_found",
    "durationText": "extracted | needs_verification | not_found",
    "startDate": "extracted | needs_verification | not_found",
    "endDate": "extracted | needs_verification | not_found",
    "foodInstruction": "extracted | needs_verification | not_found",
    "specialInstructions": "extracted | needs_verification | not_found",
    "prescriberName": "extracted | needs_verification | not_found",
    "clinicName": "extracted | needs_verification | not_found",
    "prescriptionDate": "extracted | needs_verification | not_found"
  },
  "warnings": ["Any legibility warnings or missing prescription details"]
}`;

  const fingerprint = buildGeminiFingerprint([
    'medicine-extract',
    checked.cleanMime,
    imageHint,
    checked.cleanBase64,
  ]);

  const rawAi = await runDeduplicatedGeminiTask(
    fingerprint,
    () =>
      callGeminiMultimodalJson({
        prompt,
        base64Data: checked.cleanBase64,
        mimeType: checked.cleanMime,
        ...options,
      }),
    { bypassCache: Boolean(options.bypassCache) }
  );

  return validateAndNormalizeMedicineExtraction(rawAi);
}
