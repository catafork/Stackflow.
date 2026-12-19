import { useEffect, useRef, useState } from 'react';
import { FileText, Sparkles, Upload, X } from 'lucide-react';
import {
  MEDICAL_REPORT_CATEGORIES,
  validateMedicalReportFile,
} from '../../utils/aiMedicalValidation';
import { AlertBanner } from '../common/AlertBanner';
import { Modal } from '../common/Modal';

export function MedicalReportUploadModal({
  open,
  targetOwnerName = 'My Profile',
  onUpload,
  onClose,
}) {
  const fileInputRef = useRef(null);
  const submitInFlightRef = useRef(false);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Blood Test');
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');

  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setPreviewUrl('');
    setTitle('');
    setCategory('Blood Test');
    setReportDate(new Date().toISOString().slice(0, 10));
    setDescription('');
    setStage('');
    setProgress(0);
    setError('');
  }, [open]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFilePick = (picked) => {
    setError('');
    if (!picked) return;
    const err = validateMedicalReportFile(picked);
    if (err) {
      setError(err);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(picked);
    if (picked.type.startsWith('image/')) {
      setPreviewUrl(URL.createObjectURL(picked));
    } else {
      setPreviewUrl('');
    }
    if (!title.trim()) {
      const base = picked.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setTitle(base.slice(0, 120));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy || submitInFlightRef.current) return;
    setError('');
    const fileErr = validateMedicalReportFile(file);
    if (fileErr) {
      setError(fileErr);
      return;
    }
    if (title.trim().length < 2) {
      setError('Please enter a report title (at least 2 characters).');
      return;
    }

    submitInFlightRef.current = true;
    setBusy(true);
    setProgress(0);
    try {
      await onUpload({
        file,
        title: title.trim(),
        category,
        reportDate,
        description: description.trim(),
        onProgress: setProgress,
        onStage: setStage,
      });
      onClose?.();
    } catch (err) {
      setError(err.message || 'Unable to upload medical report.');
    } finally {
      submitInFlightRef.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`Upload Medical Report · ${targetOwnerName}`}
      onClose={() => !busy && onClose?.()}
      wide
    >
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        {error && <AlertBanner type="danger">{error}</AlertBanner>}

        <AlertBanner type="info">
          Your original report is stored privately on <strong>this device</strong> (no cloud file
          storage required) and organized by category and date. AI summarizes the report into an
          informational non-diagnostic overview.
        </AlertBanner>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          style={{ display: 'none' }}
          onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
        />

        {!file ? (
          <div className="ai-dropzone">
            <Upload size={26} color="var(--primary)" />
            <div style={{ fontWeight: 700 }}>Choose a Medical Report (PDF, JPG, JPEG, PNG)</div>
            <div className="text-muted text-sm">Up to 15 MB · Supports scanned &amp; digital PDFs</div>
            <button
              type="button"
              className="btn btn-primary btn-sm mt-1"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>Select Document</span>
            </button>
          </div>
        ) : (
          <div className="section-subcard flex-between" style={{ gap: '0.85rem', flexWrap: 'wrap' }}>
            <div className="flex-row" style={{ gap: '0.75rem', minWidth: 0 }}>
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Report preview"
                  style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 10 }}
                />
              ) : (
                <span
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 12,
                    background: 'var(--primary-soft)',
                    color: 'var(--primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <FileText size={22} />
                </span>
              )}
              <div style={{ minWidth: 0 }}>
                <strong style={{ wordBreak: 'break-word' }}>{file.name}</strong>
                <div className="text-muted text-sm">
                  {(file.size / (1024 * 1024)).toFixed(2)} MB · {file.type}
                </div>
              </div>
            </div>
            <div className="flex-row" style={{ gap: '0.4rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                Replace
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={busy}
                onClick={() => setFile(null)}
                aria-label="Remove selected document"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        <div className="form-grid-2">
          <div className="form-field">
            <label className="form-label" htmlFor="rep-title">
              Report Title *
            </label>
            <input
              id="rep-title"
              type="text"
              className="input"
              placeholder="e.g., Complete Blood Count (CBC)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
              required
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="rep-category">
              Report Category *
            </label>
            <select
              id="rep-category"
              className="select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              disabled={busy}
            >
              {MEDICAL_REPORT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-grid-2">
          <div className="form-field">
            <label className="form-label" htmlFor="rep-date">
              Report Date *
            </label>
            <input
              id="rep-date"
              type="date"
              className="input"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              disabled={busy}
              required
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="rep-desc">
              Notes / Description (Optional)
            </label>
            <input
              id="rep-desc"
              type="text"
              className="input"
              placeholder="e.g., Annual checkup lab report"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={busy}
            />
          </div>
        </div>

        {busy && (
          <div className="section-subcard">
            <div className="flex-between text-sm mb-1">
              <span>
                {stage === 'analyzing'
                  ? 'Extracting text & generating structured AI summary...'
                  : `Saving report on your device (${progress}%)...`}
              </span>
              <strong>{stage === 'analyzing' ? 'AI OCR' : `${progress}%`}</strong>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${stage === 'analyzing' ? 90 : progress}%` }}
              />
            </div>
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !file}>
            <Sparkles size={16} />
            <span>{busy ? 'Processing...' : 'Save on Device & Summarize'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
