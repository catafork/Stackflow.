import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/firebaseConfig';
import {
  fileToBase64,
  generateClientId,
  validateMedicineImageFile,
} from '../utils/aiMedicalValidation';
import { withTimeout } from '../utils/firestoreHelpers';
import { dedupeCachedRequest } from '../utils/requestCache';
import { apiService } from './apiService';

const EXTRACTIONS_COL = 'medicineAiExtractions';

function sanitizeFileName(name = 'medicine.jpg') {
  return String(name)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
}

/**
 * Analyzes a medicine package / label / prescription photo using the secure Gemini backend
 * WITHOUT requiring Firebase Storage (the image stays on the user's device and is sent
 * directly over HTTPS to the backend for extraction).
 *
 * IMPORTANT: Never automatically saves a medicine record or generates reminders!
 * Returns staged extraction results for explicit user confirmation & manual review.
 */
export async function extractMedicineUsingAi({
  ownerId,
  uploadedBy,
  file,
  imageHint = 'auto',
  idToken,
  forceRetry = false,
  onProgress,
  onStage,
}) {
  if (!ownerId || !uploadedBy) {
    throw new Error('Authentication is required to analyze a medicine image.');
  }

  const fileError = validateMedicineImageFile(file);
  if (fileError) throw new Error(fileError);

  const dedupeKey = `ai-med:${ownerId}:${file.name || ''}:${file.size || 0}:${file.lastModified || 0}:${imageHint}`;

  return dedupeCachedRequest(
    dedupeKey,
    async () => {
      const extractionId = generateClientId('AIX');
      const safeName = sanitizeFileName(file.name || 'medicine.jpg');
      const localRefPath = `local://medicineAiImages/${ownerId}/${extractionId}/${safeName}`;
      const mimeType =
        String(file.type || '').toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type;

      onStage?.('image_uploaded');
      onProgress?.(45);
      const fileBase64 = await fileToBase64(file);
      onProgress?.(100);

      // Create staging document in `medicineAiExtractions` (non-blocking if rules not yet published)
      const extractionRef = doc(db, EXTRACTIONS_COL, extractionId);
      try {
        await withTimeout(
          setDoc(extractionRef, {
            extractionId,
            ownerId,
            uploadedBy,
            imageStoragePath: localRefPath,
            extractedFields: {},
            fieldVerificationStatus: {},
            processingStatus: 'processing',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          8000
        );
      } catch {
        // Proceed with AI extraction cleanly
      }

      onStage?.('processing');
      try {
        const result = await apiService.extractMedicineFromImage(idToken, {
          ownerId,
          extractionId,
          storagePath: localRefPath,
          mimeType,
          imageHint,
          forceRetry,
          fileBase64,
        });

        const finalStatus = result.processingStatus || 'needs_verification';
        try {
          await updateDoc(extractionRef, {
            sourceType: result.sourceType || 'unknown',
            extractedFields: result.extractedFields || {},
            fieldVerificationStatus: result.fieldVerificationStatus || {},
            warnings: result.warnings || [],
            processingStatus: finalStatus,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal
        }

        onStage?.(finalStatus);
        return {
          extractionId,
          ownerId,
          imageStoragePath: localRefPath,
          ...result,
        };
      } catch (err) {
        const message =
          err.message === 'Failed to fetch'
            ? 'Could not reach the backend AI server. Start the Express server (`npm run dev`) and retry.'
            : err.message ||
              'AI medicine extraction failed. Please try a clearer photo or enter details manually.';

        try {
          await updateDoc(extractionRef, {
            processingStatus: 'failed',
            errorMessage: message.slice(0, 260),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Ignore
        }
        onStage?.('failed');
        throw new Error(message);
      }
    },
    { ttlMs: 60000, forceRefresh: forceRetry }
  );
}

/**
 * Discards an unconfirmed extraction staging record cleanly.
 */
export async function discardMedicineExtraction(extraction) {
  if (!extraction?.extractionId) return;
  try {
    await deleteDoc(doc(db, EXTRACTIONS_COL, extraction.extractionId));
  } catch {
    // Non-fatal
  }
}
