import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit3,
  FileSearch,
  FileText,
  RefreshCw,
  Save,
  Sparkles,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import {
  downloadMedicalReport,
  getAuthorizedReportPreview,
} from '../../services/medicalReportService';
import { isLocalReportPath } from '../../services/localReportStorage';
import {
  MEDICAL_REPORT_CATEGORIES,
  PROCESSING_STATUS_META,
} from '../../utils/aiMedicalValidation';
import { usePreferences } from '../../context/PreferencesContext';
import { AlertBanner } from '../common/AlertBanner';
import { Modal } from '../common/Modal';

const TEST_STATUS_BADGE = {
  normal: 'badge-success',
  high: 'badge-danger',
  low: 'badge-warning',
  abnormal: 'badge-danger',
  critical: 'badge-danger',
  borderline: 'badge-warning',
  not_specified: 'badge-neutral',
};

export function MedicalReportViewer({
  report,
  isOwner = false,
  canEdit = false,
  retrying = false,
  onRetry,
  onSaveMetadata,
  onDelete,
  onClose,
}) {
  const { t } = usePreferences();
  const [activeView, setActiveView] = useState('summary'); // summary | text | original
  const [signedUrl, setSignedUrl] = useState('');
  const [isObjectUrl, setIsObjectUrl] = useState(false);
  const [missingOnDevice, setMissingOnDevice] = useState(false);
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  const [editingMeta, setEditingMeta] = useState(false);
  const [metaForm, setMetaForm] = useState({
    title: '',
    category: 'Other Medical Documents',
    reportDate: '',
    description: '',
  });
  const [savingMeta, setSavingMeta] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!report) return;
    setMetaForm({
      title: report.title || '',
      category: report.category || 'Other Medical Documents',
      reportDate: report.reportDate || '',
      description: report.description || '',
    });
    setEditingMeta(false);
    setSignedUrl((prev) => {
      if (prev && isObjectUrl) URL.revokeObjectURL(prev);
      return '';
    });
    setIsObjectUrl(false);
    setMissingOnDevice(false);
    setUrlError('');
    setActiveView(report.aiSummary ? 'summary' : 'original');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report?.reportId]);

  useEffect(() => {
    return () => {
      if (signedUrl && isObjectUrl) {
        URL.revokeObjectURL(signedUrl);
      }
    };
  }, [signedUrl, isObjectUrl]);

  useEffect(() => {
    if (!report?.storagePath || activeView !== 'original' || signedUrl || missingOnDevice) return;
    let mounted = true;
    setUrlLoading(true);
    setUrlError('');
    getAuthorizedReportPreview(report.storagePath)
      .then((res) => {
        if (!mounted) {
          if (res?.isObjectUrl && res?.url) URL.revokeObjectURL(res.url);
          return;
        }
        setSignedUrl(res?.url || '');
        setIsObjectUrl(Boolean(res?.isObjectUrl));
        setMissingOnDevice(Boolean(res?.missingOnDevice));
      })
      .catch((err) => {
        if (mounted) {
          setUrlError(
            err?.code === 'storage/unauthorized'
              ? 'You are not authorized to preview this private medical file.'
              : err?.message || 'Unable to load original document preview.'
          );
        }
      })
      .finally(() => {
        if (mounted) setUrlLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [activeView, report?.storagePath, signedUrl, missingOnDevice]);

  if (!report) return null;

  const statusMeta =
    PROCESSING_STATUS_META[report.processingStatus] || PROCESSING_STATUS_META.uploaded;
  const summary = report.aiSummary || null;
  const isPdf = report.fileType === 'application/pdf';

  const handleDownload = async () => {
    setUrlError('');
    try {
      await downloadMedicalReport(report);
    } catch (err) {
      setUrlError(err.message || 'Could not download original document.');
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(report.extractedText || '');
      setCopiedText(true);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedText(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSaveMeta = async (e) => {
    e.preventDefault();
    setSavingMeta(true);
    try {
      await onSaveMetadata?.(report, metaForm);
      setEditingMeta(false);
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDeleteConfirm = async () => {
    setDeleting(true);
    try {
      await onDelete?.(report);
      setConfirmDeleteOpen(false);
      onClose?.();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal open={Boolean(report)} title={report.title || 'Medical Report'} onClose={onClose} wide>
      <div className="form-stack">
        {/* Top Metadata & Action Strip */}
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
          <div className="flex-row" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
            <span className="badge badge-info">{report.category}</span>
            <span className={`badge ${statusMeta.badgeClass}`}>{statusMeta.label}</span>
            {isLocalReportPath(report.storagePath) && (
              <span className="badge badge-neutral">{t('medicalReports.savedOnDevice')}</span>
            )}
            {report.reportDate && <span className="text-muted text-sm">{report.reportDate}</span>}
          </div>

          <div className="flex-row" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-xs" onClick={handleDownload}>
              <Download size={14} />
              <span>{t('medicalReports.download')}</span>
            </button>
            {canEdit && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={retrying}
                  onClick={() => onRetry?.(report)}
                >
                  <RefreshCw size={14} />
                  <span>{retrying ? t('common.loading') : t('medicalReports.retryOcr')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setEditingMeta((v) => !v)}
                >
                  <Edit3 size={14} />
                  <span>{t('medicalReports.editDetails')}</span>
                </button>
              </>
            )}
            {isOwner && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                style={{ color: 'var(--danger)' }}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 size={14} />
                <span>{t('common.delete')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline Edit Metadata Form */}
        {editingMeta && (
          <form className="section-subcard form-stack" onSubmit={handleSaveMeta}>
            <div className="form-grid-2">
              <div className="form-field">
                <label className="form-label" htmlFor="edit-rep-title">Title</label>
                <input
                  id="edit-rep-title"
                  type="text"
                  className="input"
                  value={metaForm.title}
                  onChange={(e) => setMetaForm((p) => ({ ...p, title: e.target.value }))}
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="edit-rep-cat">Category</label>
                <select
                  id="edit-rep-cat"
                  className="select"
                  value={metaForm.category}
                  onChange={(e) => setMetaForm((p) => ({ ...p, category: e.target.value }))}
                >
                  {MEDICAL_REPORT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="form-grid-2">
              <div className="form-field">
                <label className="form-label" htmlFor="edit-rep-date">Report Date</label>
                <input
                  id="edit-rep-date"
                  type="date"
                  className="input"
                  value={metaForm.reportDate}
                  onChange={(e) => setMetaForm((p) => ({ ...p, reportDate: e.target.value }))}
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="edit-rep-desc">Description</label>
                <input
                  id="edit-rep-desc"
                  type="text"
                  className="input"
                  value={metaForm.description}
                  onChange={(e) => setMetaForm((p) => ({ ...p, description: e.target.value }))}
                />
              </div>
            </div>
            <div className="flex-row" style={{ justifyContent: 'flex-end', gap: '0.45rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => setEditingMeta(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-xs" disabled={savingMeta}>
                <Save size={13} />
                <span>{savingMeta ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        )}

        {report.processingStatus === 'failed' && report.lastErrorMessage && (
          <AlertBanner type="danger">
            <strong>AI Processing Failed:</strong> {report.lastErrorMessage}
          </AlertBanner>
        )}

        {/* 3 Required Views: AI Summary | Extracted Text | Original Report */}
        <div className="reminder-tabs" role="tablist" aria-label="Medical report views">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'summary'}
            className={`reminder-tab-btn ${activeView === 'summary' ? 'active' : ''}`}
            onClick={() => setActiveView('summary')}
          >
            <Sparkles size={15} />
            <span>{t('medicalReports.aiSummary')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'text'}
            className={`reminder-tab-btn ${activeView === 'text' ? 'active' : ''}`}
            onClick={() => setActiveView('text')}
          >
            <FileSearch size={15} />
            <span>{t('medicalReports.extractedText')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'original'}
            className={`reminder-tab-btn ${activeView === 'original' ? 'active' : ''}`}
            onClick={() => setActiveView('original')}
          >
            <FileText size={15} />
            <span>{t('medicalReports.originalReport')}</span>
          </button>
        </div>

        {/* VIEW 1: AI STRUCTURED SUMMARY */}
        {activeView === 'summary' && (
          <div className="form-stack">
            {!summary ? (
              <div className="section-subcard text-muted text-sm">
                No AI summary is available yet. Click <strong>Retry AI OCR</strong> above once the
                backend Gemini server is configured.
              </div>
            ) : (
              <>
                <div className="emergency-disclaimer-box" role="note">
                  <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <strong>Informational Only (Not Medical Advice):</strong>{' '}
                    {summary.disclaimer ||
                      'Extracted facts and plain-language explanations do not diagnose diseases or replace clinical evaluation.'}
                  </div>
                </div>

                {/* Report Info */}
                <div className="section-subcard">
                  <strong style={{ display: 'block', marginBottom: '0.5rem' }}>
                    Extracted Report Information
                  </strong>
                  <div className="form-grid-2 text-sm" style={{ gap: '0.45rem' }}>
                    <div>
                      <span className="text-muted">Title:</span>{' '}
                      <strong>{summary.reportInfo?.title || report.title}</strong>
                    </div>
                    <div>
                      <span className="text-muted">Report Date:</span>{' '}
                      <strong>{summary.reportInfo?.reportDate || report.reportDate || 'Not stated'}</strong>
                    </div>
                    <div>
                      <span className="text-muted">Patient Name:</span>{' '}
                      <strong>{summary.reportInfo?.patientName || 'Not stated'}</strong>
                    </div>
                    <div>
                      <span className="text-muted">Hospital / Lab:</span>{' '}
                      <strong>{summary.reportInfo?.facilityName || 'Not stated'}</strong>
                    </div>
                  </div>
                </div>

                {/* Uncertain OCR Warnings */}
                {summary.uncertainSections?.length > 0 && (
                  <AlertBanner type="warning">
                    <strong>Uncertain OCR Sections (Verify with Original Document):</strong>
                    <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.15rem' }}>
                      {summary.uncertainSections.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </AlertBanner>
                )}

                {/* Main Findings */}
                {summary.mainFindings?.length > 0 && (
                  <div className="section-subcard">
                    <strong>Main Findings (Extracted Facts)</strong>
                    <ul className="text-sm" style={{ margin: '0.45rem 0 0', paddingLeft: '1.2rem' }}>
                      {summary.mainFindings.map((f, i) => (
                        <li key={i} style={{ marginBottom: '0.25rem' }}>{f}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Structured Test Results Table */}
                {summary.testResults?.length > 0 && (
                  <div>
                    <strong style={{ display: 'block', marginBottom: '0.45rem' }}>
                      Extracted Test Results ({summary.testResults.length})
                    </strong>
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Test Name</th>
                            <th>Result</th>
                            <th>Unit</th>
                            <th>Reference Range</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.testResults.map((row, idx) => (
                            <tr key={`${row.testName}-${idx}`}>
                              <td>
                                <strong>{row.testName}</strong>
                                {row.confidence === 'needs_verification' && (
                                  <div>
                                    <span className="badge badge-warning" style={{ fontSize: '0.68rem' }}>
                                      Needs Verification
                                    </span>
                                  </div>
                                )}
                              </td>
                              <td><strong>{row.result || '—'}</strong></td>
                              <td>{row.unit || '—'}</td>
                              <td>{row.referenceRange || '—'}</td>
                              <td>
                                <span
                                  className={`badge ${
                                    TEST_STATUS_BADGE[row.status] || 'badge-neutral'
                                  }`}
                                >
                                  {row.status === 'not_specified' ? 'Not stated' : row.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Important Observations */}
                {summary.importantObservations?.length > 0 && (
                  <div className="section-subcard" style={{ borderColor: 'rgba(245, 158, 11, 0.45)' }}>
                    <strong>Important Observations (High / Low / Out-of-Range)</strong>
                    <ul className="text-sm" style={{ margin: '0.45rem 0 0', paddingLeft: '1.2rem' }}>
                      {summary.importantObservations.map((obs, i) => (
                        <li key={i} style={{ marginBottom: '0.25rem' }}>{obs}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* AI Simple Explanation (clearly distinguished from extracted facts) */}
                {summary.simpleExplanation && (
                  <div className="section-subcard">
                    <div className="flex-between mb-1">
                      <strong>Simple Explanation (AI-Generated)</strong>
                      <span className="badge badge-info">Plain Language</span>
                    </div>
                    <p className="text-sm" style={{ margin: 0, whiteSpace: 'pre-line' }}>
                      {summary.simpleExplanation}
                    </p>
                  </div>
                )}

                {/* Doctor Follow-up */}
                {summary.doctorFollowUp?.length > 0 && (
                  <div className="section-subcard">
                    <div className="flex-row" style={{ gap: '0.45rem', marginBottom: '0.4rem' }}>
                      <Stethoscope size={16} color="var(--primary)" />
                      <strong>Questions to Discuss With Your Doctor</strong>
                    </div>
                    <ul className="text-sm" style={{ margin: 0, paddingLeft: '1.2rem' }}>
                      {summary.doctorFollowUp.map((q, i) => (
                        <li key={i} style={{ marginBottom: '0.25rem' }}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* VIEW 2: RAW EXTRACTED OCR TEXT */}
        {activeView === 'text' && (
          <div className="form-stack">
            <div className="flex-between">
              <strong className="text-sm">Raw Extracted OCR Text</strong>
              {report.extractedText && (
                <button type="button" className="btn btn-secondary btn-xs" onClick={handleCopyText}>
                  {copiedText ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedText ? 'Copied' : 'Copy Text'}</span>
                </button>
              )}
            </div>
            {report.extractedText ? (
              <pre className="ocr-text-pre">{report.extractedText}</pre>
            ) : (
              <div className="section-subcard text-muted text-sm">
                No extracted text available yet.
              </div>
            )}
          </div>
        )}

        {/* VIEW 3: ORIGINAL REPORT PREVIEW (FROM DEVICE VAULT) */}
        {activeView === 'original' && (
          <div className="form-stack">
            {urlError && <AlertBanner type="danger">{urlError}</AlertBanner>}
            {urlLoading ? (
              <div className="section-subcard text-muted text-sm">
                Loading original document from your device...
              </div>
            ) : missingOnDevice ? (
              <AlertBanner type="info">
                <strong>Stored on Owner&apos;s Device:</strong> The original PDF/image file is saved
                locally on the device where it was added (no cloud storage used). You can still read
                the complete <strong>AI Summary</strong> and <strong>Extracted Text</strong> in the
                tabs above.
              </AlertBanner>
            ) : signedUrl ? (
              isPdf ? (
                <iframe
                  title={report.title || 'Original PDF medical report'}
                  src={signedUrl}
                  style={{
                    width: '100%',
                    height: '520px',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '14px',
                    background: '#fff',
                  }}
                />
              ) : (
                <div style={{ textAlign: 'center' }}>
                  <img
                    src={signedUrl}
                    alt={report.title || 'Original medical report image'}
                    style={{
                      maxWidth: '100%',
                      maxHeight: '540px',
                      borderRadius: '14px',
                      border: '1px solid var(--border-subtle)',
                    }}
                  />
                </div>
              )
            ) : (
              <div className="section-subcard text-muted text-sm">
                Click <strong>Download</strong> above to view the original document securely.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Owner-only Delete Confirmation */}
      <Modal
        open={confirmDeleteOpen}
        title="Delete Medical Report?"
        onClose={() => !deleting && setConfirmDeleteOpen(false)}
      >
        <div className="form-stack">
          <AlertBanner type="danger">
            This permanently deletes <strong>{report.title}</strong>, its AI summary, and the saved
            file from this device.
          </AlertBanner>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={deleting}
              onClick={() => setConfirmDeleteOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={deleting}
              onClick={handleDeleteConfirm}
            >
              {deleting ? 'Deleting...' : 'Delete Permanently'}
            </button>
          </div>
        </div>
      </Modal>
    </Modal>
  );
}
