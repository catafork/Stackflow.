import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FileImage,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  discardMedicineExtraction,
  extractMedicineUsingAi,
} from '../../services/aiMedicineService';
import {
  FIELD_STATUS_META,
  mapExtractionToMedicineFormPrefill,
  MEDICINE_FIELD_LABELS,
  PROCESSING_STATUS_META,
  validateMedicineImageFile,
} from '../../utils/aiMedicalValidation';
import { AlertBanner } from '../common/AlertBanner';

const REVIEW_FIELD_ORDER = [
  'medicineName',
  'genericName',
  'brandName',
  'strength',
  'dosageForm',
  'administrationRoute',
  'manufacturer',
  'dosageInstructions',
  'frequency',
  'customFrequency',
  'administrationTimes',
  'durationText',
  'startDate',
  'endDate',
  'foodInstruction',
  'specialInstructions',
  'prescriberName',
  'clinicName',
  'prescriptionDate',
];

export function AiMedicineEntryPanel({
  ownerId,
  onUseExtracted,
  onCancelExtraction,
  initialExtraction = null,
}) {
  const { firebaseUser } = useAuth();
  const uploadInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const analyzeInFlightRef = useRef(false);

  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [imageHint, setImageHint] = useState('auto'); // auto | medicine_package | prescription
  const [stage, setStage] = useState(initialExtraction ? initialExtraction.processingStatus : 'idle');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [extraction, setExtraction] = useState(initialExtraction);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelectFile = (file) => {
    setError('');
    if (!file) return;
    const validationErr = validateMedicineImageFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setExtraction(null);
    setStage('image_uploaded');
    setUploadProgress(0);
  };

  const handleRemoveImage = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl('');
    setExtraction(null);
    setStage('idle');
    setUploadProgress(0);
    setError('');
    if (uploadInputRef.current) uploadInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleAnalyze = async () => {
    if (!selectedFile || busy || analyzeInFlightRef.current) return;
    analyzeInFlightRef.current = true;
    const isRetry = stage === 'failed';
    setError('');
    setBusy(true);
    setUploadProgress(0);
    try {
      const idToken = firebaseUser ? await firebaseUser.getIdToken() : '';
      const targetOwner = ownerId || firebaseUser?.uid || '';
      const result = await extractMedicineUsingAi({
        ownerId: targetOwner,
        uploadedBy: firebaseUser?.uid || '',
        file: selectedFile,
        imageHint,
        idToken,
        forceRetry: isRetry,
        onProgress: setUploadProgress,
        onStage: setStage,
      });
      setExtraction(result);
    } catch (err) {
      setStage('failed');
      setError(err.message || 'Could not extract medicine information.');
    } finally {
      analyzeInFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleConfirmUse = () => {
    if (!extraction) return;
    const prefill = mapExtractionToMedicineFormPrefill(extraction);
    onUseExtracted?.(prefill, extraction);
  };

  const handleDiscard = async () => {
    if (extraction) {
      discardMedicineExtraction(extraction).catch(() => {});
    }
    handleRemoveImage();
    onCancelExtraction?.();
  };

  const statusMeta = PROCESSING_STATUS_META[stage] || null;

  return (
    <section
      className="ai-entry-box form-stack"
      aria-label="Add Medicine Using AI"
    >
      <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
        <div className="flex-row" style={{ gap: '0.6rem' }}>
          <span className="ai-sparkle-icon" aria-hidden="true">
            <Sparkles size={18} />
          </span>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              Add Medicine Using AI (Gemini OCR)
            </h2>
            <p className="text-muted text-sm" style={{ margin: '0.1rem 0 0' }}>
              Upload or capture a medicine package, label, or prescription to pre-fill visible
              details. You always review and confirm every field before saving.
            </p>
          </div>
        </div>
        {statusMeta && <span className={`badge ${statusMeta.badgeClass}`}>{statusMeta.label}</span>}
      </div>

      {error && <AlertBanner type="danger">{error}</AlertBanner>}

      {/* Hidden File Inputs (Camera + Gallery/File) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/png"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/jpeg,image/png"
        style={{ display: 'none' }}
        onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
      />

      {/* Step A: Upload / Camera Picker */}
      {!selectedFile && !extraction && (
        <div className="ai-dropzone">
          <FileImage size={28} color="var(--primary)" aria-hidden="true" />
          <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
            Upload a medicine box, label, or prescription photo
          </div>
          <div className="text-muted text-sm">
            Supports JPG, JPEG, and PNG up to 10 MB
          </div>

          <div className="flex-row mt-1" style={{ justifyContent: 'center', flexWrap: 'wrap', gap: '0.55rem' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera size={16} />
              <span>Take Photo</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => uploadInputRef.current?.click()}
            >
              <Upload size={16} />
              <span>Upload Image</span>
            </button>
          </div>
        </div>
      )}

      {/* Step B: Image Preview & Process Controls */}
      {selectedFile && !extraction && (
        <div className="ai-preview-grid">
          <div className="ai-preview-thumb-wrap">
            {previewUrl && (
              <img
                src={previewUrl}
                alt="Selected medicine or prescription preview"
                className="ai-preview-img"
              />
            )}
          </div>

          <div className="form-stack" style={{ justifyContent: 'space-between' }}>
            <div className="form-stack" style={{ gap: '0.65rem' }}>
              <div>
                <strong>{selectedFile.name}</strong>
                <div className="text-muted text-sm">
                  {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · {selectedFile.type}
                </div>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="ai-med-image-hint">
                  Image Type
                </label>
                <select
                  id="ai-med-image-hint"
                  className="select"
                  value={imageHint}
                  disabled={busy}
                  onChange={(e) => setImageHint(e.target.value)}
                >
                  <option value="auto">Auto-detect (Recommended)</option>
                  <option value="medicine_package">Medicine Package / Strip / Bottle Label</option>
                  <option value="prescription">Doctor Prescription / Pharmacy Label</option>
                </select>
                <span className="field-hint">
                  Package labels only extract medicine details; prescribed frequency &amp; duration
                  are never guessed.
                </span>
              </div>

              {busy && (
                <div>
                  <div className="flex-between text-sm mb-1">
                    <span>
                      {stage === 'image_uploaded'
                        ? `Uploading image (${uploadProgress}%)...`
                        : 'Analyzing image with Google Gemini...'}
                    </span>
                    <strong>{stage === 'processing' ? 'AI OCR' : `${uploadProgress}%`}</strong>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${stage === 'processing' ? 88 : uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={handleAnalyze}
              >
                <Sparkles size={15} />
                <span>
                  {busy
                    ? 'Extracting...'
                    : stage === 'failed'
                      ? 'Retry Extraction'
                      : 'Extract Medicine Info'}
                </span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => uploadInputRef.current?.click()}
              >
                <RefreshCw size={15} />
                <span>Replace</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--danger)' }}
                disabled={busy}
                onClick={handleRemoveImage}
              >
                <Trash2 size={15} />
                <span>Remove</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step C: AI Extraction Review & Explicit Confirmation */}
      {extraction && (
        <div className="form-stack" aria-label="AI extraction review">
          <AlertBanner type="warning">
            <span>
              <strong>Review Required:</strong>{' '}
              {extraction.sourceType === 'medicine_package'
                ? 'Package label detected — enter your prescribed schedule & duration manually.'
                : 'Verify extracted fields against your prescription before saving.'}
            </span>
          </AlertBanner>

          {Array.isArray(extraction.warnings) && extraction.warnings.length > 0 && (
            <div className="section-subcard text-sm">
              <strong>AI Legibility Notes:</strong>
              <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.15rem' }}>
                {extraction.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="ai-review-layout">
            {previewUrl && (
              <div className="ai-preview-thumb-wrap">
                <img
                  src={previewUrl}
                  alt="Uploaded medicine image for review"
                  className="ai-preview-img"
                />
                <div className="text-muted text-sm mt-1" style={{ textAlign: 'center' }}>
                  Detected:{' '}
                  <strong>
                    {extraction.sourceType === 'prescription'
                      ? 'Prescription'
                      : extraction.sourceType === 'medicine_package'
                        ? 'Medicine Package / Label'
                        : 'Medical Image'}
                  </strong>
                </div>
              </div>
            )}

            <div className="ai-field-review-list">
              {REVIEW_FIELD_ORDER.map((key) => {
                const rawVal = extraction.extractedFields?.[key];
                const displayVal = Array.isArray(rawVal)
                  ? rawVal.join(', ')
                  : String(rawVal || '');
                const st = extraction.fieldVerificationStatus?.[key] || (displayVal ? 'needs_verification' : 'not_found');
                const meta = FIELD_STATUS_META[st] || FIELD_STATUS_META.not_found;

                return (
                  <div key={key} className="ai-field-review-row">
                    <div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {MEDICINE_FIELD_LABELS[key] || key}
                      </div>
                      <div style={{ fontWeight: displayVal ? 700 : 500, fontSize: '0.92rem' }}>
                        {displayVal || (
                          <span className="text-muted">Not identified — enter manually if needed</span>
                        )}
                      </div>
                    </div>
                    <span className={`badge ${meta.badgeClass}`}>{meta.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.65rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
            <span className="text-muted text-sm">
              Clicking <strong>Use Extracted Information</strong> fills the form below—it does{' '}
              <strong>not</strong> save or schedule reminders until you confirm and submit.
            </span>
            <div className="flex-row" style={{ gap: '0.55rem' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleDiscard}>
                <X size={15} />
                <span>Cancel</span>
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleConfirmUse}>
                <CheckCircle2 size={15} />
                <span>Use Extracted Information</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
