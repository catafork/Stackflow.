import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import {
  analyzeMedicalReportWithGemini,
  extractMedicineImageWithGemini,
  resetGeminiKeyHealthCache,
  resolveOrderedGeminiKeys,
} from '../src/services/geminiService.js';
import {
  MEDICAL_DISCLAIMER_TEXT,
  validateAndNormalizeMedicalReportResult,
  validateAndNormalizeMedicineExtraction,
} from '../src/utils/aiMedicalValidation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let server;
let baseUrl;

before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

function createMockGeminiFetch(jsonResult) {
  return async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify(jsonResult) }],
            },
          },
        ],
      };
    },
  });
}

describe('Category 15 — Gemini Medical OCR, AI Medicine Extraction & Security Rules (Server)', () => {
  it('analyzes a medical report via Gemini multimodal API, preserves units/ranges, flags uncertainty, and attaches disclaimer', async () => {
    const sampleBase64 = Buffer.from('fake-pdf-bytes-for-unit-test-only').toString('base64');
    const mockFetch = createMockGeminiFetch({
      extractedText: 'CBC Report\nHemoglobin: 11.4 g/dL (Ref: 12.0-15.5) LOW',
      reportInfo: {
        title: 'Complete Blood Count',
        patientName: 'Asha Gurung',
        reportDate: '2026-12-18',
        facilityName: 'Kathmandu Central Lab',
      },
      mainFindings: ['Hemoglobin is below the reference range.'],
      testResults: [
        {
          testName: 'Hemoglobin',
          result: '11.4',
          unit: 'g/dL',
          referenceRange: '12.0-15.5',
          status: 'low',
          confidence: 'extracted',
        },
        {
          testName: 'Platelets',
          result: '210',
          unit: '10^3/uL',
          referenceRange: '150-450',
          status: 'normal',
          confidence: 'needs_verification',
        },
      ],
      importantObservations: ['Hemoglobin (11.4 g/dL) is below 12.0-15.5 g/dL.'],
      simpleExplanation: 'Hemoglobin helps red blood cells transport oxygen.',
      doctorFollowUp: ['Discuss low hemoglobin value with your doctor.'],
      uncertainSections: ['Bottom doctor signature stamp partially cropped'],
      needsVerification: true,
    });

    const res = await analyzeMedicalReportWithGemini(
      {
        base64Data: sampleBase64,
        mimeType: 'application/pdf',
        title: 'CBC',
        category: 'CBC',
      },
      { fetchImpl: mockFetch, apiKey: 'test-gemini-key-123456', model: 'gemini-2.5-flash' }
    );

    assert.equal(res.processingStatus, 'needs_verification');
    assert.equal(res.aiSummary.reportInfo.facilityName, 'Kathmandu Central Lab');
    assert.equal(res.aiSummary.testResults.length, 2);
    assert.equal(res.aiSummary.testResults[0].unit, 'g/dL');
    assert.equal(res.aiSummary.testResults[0].referenceRange, '12.0-15.5');
    assert.equal(res.aiSummary.testResults[1].confidence, 'needs_verification');
    assert.equal(res.aiSummary.disclaimer, MEDICAL_DISCLAIMER_TEXT);
  });

  it('enforces Smart Extraction Rules: NEVER allows guessed frequency/duration on a Medicine Package / Label', async () => {
    const sampleBase64 = Buffer.from('fake-jpg-bytes-for-unit-test-only').toString('base64');
    // Simulate an over-eager model attempting to guess frequency & times on a package box
    const mockFetch = createMockGeminiFetch({
      sourceType: 'medicine_package',
      rawText: 'Paracetamol Tablets 500 mg — Acme Pharma',
      extractedFields: {
        medicineName: 'Paracetamol',
        genericName: 'Acetaminophen',
        strength: '500 mg',
        dosageForm: 'Tablet',
        administrationRoute: 'Oral',
        manufacturer: 'Acme Pharma',
        frequency: 'Twice daily', // Must be stripped for medicine_package!
        administrationTimes: ['08:00', '20:00'], // Must be stripped!
        durationText: '5 days', // Must be stripped!
      },
      fieldVerificationStatus: {
        medicineName: 'extracted',
        strength: 'extracted',
        frequency: 'extracted',
      },
      warnings: [],
    });

    const res = await extractMedicineImageWithGemini(
      { base64Data: sampleBase64, mimeType: 'image/jpeg', imageHint: 'medicine_package' },
      { fetchImpl: mockFetch, apiKey: 'test-gemini-key-123456', model: 'gemini-2.5-flash' }
    );

    assert.equal(res.sourceType, 'medicine_package');
    assert.equal(res.extractedFields.medicineName, 'Paracetamol');
    assert.equal(res.extractedFields.strength, '500 mg');
    // Programmatically stripped schedule guesses
    assert.equal(res.extractedFields.frequency, '');
    assert.deepEqual(res.extractedFields.administrationTimes, []);
    assert.equal(res.extractedFields.durationText, '');
    assert.equal(res.fieldVerificationStatus.frequency, 'not_found');
    assert.equal(res.processingStatus, 'needs_verification');
    assert.ok(res.warnings.length > 0);
  });

  it('extracts explicit prescription instructions cleanly while preserving uncertain/not_found statuses', () => {
    const normalized = validateAndNormalizeMedicineExtraction({
      sourceType: 'prescription',
      extractedFields: {
        medicineName: 'Metformin',
        strength: '500 mg',
        dosageInstructions: '1 tablet',
        frequency: 'Twice daily',
        foodInstruction: 'After food',
        durationText: '30 days',
        administrationTimes: ['08:00', 'invalid-time'],
      },
      fieldVerificationStatus: {
        medicineName: 'extracted',
        strength: 'extracted',
        dosageInstructions: 'needs_verification',
        frequency: 'extracted',
        foodInstruction: 'extracted',
        durationText: 'extracted',
        administrationTimes: 'extracted',
      },
    });

    assert.equal(normalized.sourceType, 'prescription');
    assert.equal(normalized.extractedFields.frequency, 'Twice daily');
    assert.deepEqual(normalized.extractedFields.administrationTimes, ['08:00']);
    assert.equal(normalized.fieldVerificationStatus.dosageInstructions, 'needs_verification');
    assert.equal(normalized.fieldVerificationStatus.prescriberName, 'not_found');
    assert.equal(normalized.processingStatus, 'needs_verification');

    // Empty OCR report triggers needsVerification safely without fabricating values
    const emptyReport = validateAndNormalizeMedicalReportResult({});
    assert.equal(emptyReport.needsVerification, true);
    assert.deepEqual(emptyReport.aiSummary.testResults, []);
  });

  it('rejects unauthenticated requests to all AI and medical report endpoints with 401', async () => {
    const checks = [
      ['GET', '/api/ai/status'],
      ['POST', '/api/ai/medical-reports/analyze'],
      ['POST', '/api/ai/medicines/extract'],
      ['GET', '/api/medical-reports'],
      ['PATCH', '/api/medical-reports/REP-1'],
      ['DELETE', '/api/medical-reports/REP-1'],
    ];

    for (const [method, endpoint] of checks) {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify({}),
      });
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${method} ${endpoint}`);
    }
  });

  it('enforces separate viewMedicalReports/uploadMedicalReports permissions and owner-only delete in Firestore and Storage rules', () => {
    const firestoreRules = fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8');
    const storageRules = fs.readFileSync(path.resolve(__dirname, '../../storage.rules'), 'utf8');

    assert.ok(firestoreRules.includes('match /medicalReports/{reportId}'));
    assert.ok(firestoreRules.includes('match /medicalReportProcessing/{processingId}'));
    assert.ok(firestoreRules.includes('match /medicineAiExtractions/{extractionId}'));
    assert.ok(firestoreRules.includes("hasPermission(resource.data.ownerId, 'viewMedicalReports')"));
    assert.ok(
      firestoreRules.includes("hasPermission(request.resource.data.ownerId, 'uploadMedicalReports')")
    );

    assert.ok(storageRules.includes('match /medicalReports/{ownerId}/{reportId}/{fileName}'));
    assert.ok(storageRules.includes('match /medicineAiImages/{ownerId}/{extractionId}/{fileName}'));
    assert.ok(storageRules.includes("hasStoragePermission(ownerId, 'viewMedicalReports')"));
    assert.ok(storageRules.includes("hasStoragePermission(ownerId, 'uploadMedicalReports')"));
    assert.ok(storageRules.includes("request.resource.contentType == 'application/pdf'"));
    assert.ok(storageRules.includes('allow delete: if isSignedIn() && request.auth.uid == ownerId;'));
  });

  it('uses the single working Gemini key directly without shuffling, shuffles when multiple keys work, and fails over silently', async () => {
    resetGeminiKeyHealthCache();

    // Case 1: Only key2 is healthy -> returns [key2] directly without shuffling
    const singleWorkingFetch = async (url) => ({
      ok: url.includes('key-two-healthy'),
      status: url.includes('key-two-healthy') ? 200 : 403,
      async json() {
        return {};
      },
    });
    const onlyHealthy = await resolveOrderedGeminiKeys({
      keys: ['key-one-broken-12345', 'key-two-healthy-12345'],
      fetchImpl: singleWorkingFetch,
    });
    assert.deepEqual(onlyHealthy, ['key-two-healthy-12345']);

    // Case 2: Both keys healthy -> shuffles randomly and silently fails over if first key hits 429
    resetGeminiKeyHealthCache();
    const calledUrls = [];
    const failoverFetch = async (url, init) => {
      calledUrls.push({ method: init?.method || 'GET', url });
      if (init?.method === 'GET') {
        return { ok: true, status: 200, async json() { return {}; } };
      }
      // First generateContent call fails with 429, second succeeds
      if (calledUrls.filter((c) => c.method === 'POST').length === 1) {
        return { ok: false, status: 429, async json() { return { error: { message: 'Quota exceeded' } }; } };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        sourceType: 'prescription',
                        extractedFields: { medicineName: 'Metformin', strength: '500 mg' },
                        fieldVerificationStatus: { medicineName: 'extracted', strength: 'extracted' },
                      }),
                    },
                  ],
                },
              },
            ],
          };
        },
      };
    };

    const sampleBase64 = Buffer.from('fake-jpg-bytes-for-failover-test').toString('base64');
    const result = await extractMedicineImageWithGemini(
      { base64Data: sampleBase64, mimeType: 'image/jpeg' },
      {
        fetchImpl: failoverFetch,
        apiKeys: ['key-alpha-healthy-12345', 'key-beta-healthy-12345'],
        model: 'gemini-3.5-flash-lite',
        randomFn: () => 0.1,
      }
    );

    assert.equal(result.extractedFields.medicineName, 'Metformin');
    assert.equal(calledUrls.filter((c) => c.method === 'POST').length, 2);
  });

  it('deduplicates concurrent & repeated identical Gemini requests, never caches failures, and honors bypassCache retries', async () => {
    resetGeminiKeyHealthCache();
    let postCount = 0;
    let shouldFail = true;

    const mockFetch = async () => {
      postCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      if (shouldFail) {
        return {
          ok: false,
          status: 500,
          async json() {
            return { error: { message: 'Temporary server error' } };
          },
        };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        sourceType: 'prescription',
                        extractedFields: { medicineName: 'Atorvastatin', strength: '20 mg' },
                        fieldVerificationStatus: { medicineName: 'extracted', strength: 'extracted' },
                      }),
                    },
                  ],
                },
              },
            ],
          };
        },
      };
    };

    const sampleBase64 = Buffer.from('unique-dedupe-image-bytes-xyz').toString('base64');

    // 1. Failed request is NOT cached
    await assert.rejects(() =>
      extractMedicineImageWithGemini(
        { base64Data: sampleBase64, mimeType: 'image/jpeg' },
        { fetchImpl: mockFetch, apiKey: 'test-key-dedupe-12345' }
      )
    );
    assert.equal(postCount, 1);

    // 2. Retry succeeds and two concurrent identical requests coalesce into ONE Gemini call
    shouldFail = false;
    const [resA, resB] = await Promise.all([
      extractMedicineImageWithGemini(
        { base64Data: sampleBase64, mimeType: 'image/jpeg' },
        { fetchImpl: mockFetch, apiKey: 'test-key-dedupe-12345' }
      ),
      extractMedicineImageWithGemini(
        { base64Data: sampleBase64, mimeType: 'image/jpeg' },
        { fetchImpl: mockFetch, apiKey: 'test-key-dedupe-12345' }
      ),
    ]);
    assert.equal(resA.extractedFields.medicineName, 'Atorvastatin');
    assert.equal(resB.extractedFields.medicineName, 'Atorvastatin');
    assert.equal(postCount, 2);

    // 3. Repeated identical submission within TTL hits server cache (0 extra Gemini calls)
    const resC = await extractMedicineImageWithGemini(
      { base64Data: sampleBase64, mimeType: 'image/jpeg' },
      { fetchImpl: mockFetch, apiKey: 'test-key-dedupe-12345' }
    );
    assert.equal(resC.extractedFields.medicineName, 'Atorvastatin');
    assert.equal(postCount, 2);

    // 4. Explicit retry with bypassCache forces a fresh Gemini call
    await extractMedicineImageWithGemini(
      { base64Data: sampleBase64, mimeType: 'image/jpeg' },
      { fetchImpl: mockFetch, apiKey: 'test-key-dedupe-12345', bypassCache: true }
    );
    assert.equal(postCount, 3);
  });
});
