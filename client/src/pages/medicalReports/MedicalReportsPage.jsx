import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileText,
  FolderOpen,
  HardDrive,
  History,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { MedicalReportUploadModal } from '../../components/medicalReports/MedicalReportUploadModal';
import { MedicalReportViewer } from '../../components/medicalReports/MedicalReportViewer';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useMedicalReports } from '../../hooks/useMedicalReports';
import {
  deleteMedicalReport,
  downloadMedicalReport,
  retryMedicalReportProcessing,
  updateMedicalReportMetadata,
  uploadAndAnalyzeMedicalReport,
} from '../../services/medicalReportService';
import {
  formatBytes,
  getLocalVaultStats,
  isLocalReportPath,
} from '../../services/localReportStorage';
import {
  MEDICAL_REPORT_CATEGORIES,
  PROCESSING_STATUS_META,
} from '../../utils/aiMedicalValidation';
import { buildMutualFamilyMembers } from '../../utils/familyConnections';

export function MedicalReportsPage() {
  const [searchParams] = useSearchParams();
  const { firebaseUser, userProfile } = useAuth();
  const { t } = usePreferences();
  const { activeIncoming, activeOutgoing } = useConnections();

  const requestedOwner = searchParams.get('ownerId') || '';
  const requestedReportId = searchParams.get('reportId') || '';

  const [selectedOwnerId, setSelectedOwnerId] = useState('self');
  const [activeTab, setActiveTab] = useState('organized'); // organized | reports | history
  const [uploadOpen, setUploadOpen] = useState(false);
  const [viewingReportId, setViewingReportId] = useState(requestedReportId);
  const [retryingId, setRetryingId] = useState('');
  const retryingRef = useRef(false);
  const [vaultStats, setVaultStats] = useState({ fileCount: 0, totalBytes: 0, storedKeys: new Set() });
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const accessibleFamily = useMemo(
    () =>
      buildMutualFamilyMembers({
        activeIncoming,
        activeOutgoing,
        currentUid: firebaseUser?.uid || '',
      }).filter((m) => m.canViewMedicalReports || m.canUploadMedicalReports),
    [activeIncoming, activeOutgoing, firebaseUser?.uid]
  );

  useEffect(() => {
    if (!requestedOwner) return;
    const match = accessibleFamily.find((m) => m.uid === requestedOwner);
    if (match) setSelectedOwnerId(requestedOwner);
  }, [requestedOwner, accessibleFamily]);

  const isOwnWorkspace = selectedOwnerId === 'self' || selectedOwnerId === firebaseUser?.uid;
  const activeMember = useMemo(
    () =>
      isOwnWorkspace
        ? null
        : accessibleFamily.find((m) => m.uid === selectedOwnerId) || null,
    [isOwnWorkspace, accessibleFamily, selectedOwnerId]
  );

  const effectiveOwnerId = isOwnWorkspace ? firebaseUser?.uid : activeMember?.uid || null;
  const canView = isOwnWorkspace || Boolean(activeMember?.canViewMedicalReports);
  const canUpload = isOwnWorkspace || Boolean(activeMember?.canUploadMedicalReports);
  const targetOwnerName = isOwnWorkspace
    ? userProfile?.fullName || 'My Profile'
    : activeMember?.name || 'Connected User';

  const {
    reports,
    filteredReports,
    stats,
    comparableLabs,
    loading,
    error,
    search,
    setSearch,
    categoryFilter,
    setCategoryFilter,
    statusFilter,
    setStatusFilter,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    resetFilters,
  } = useMedicalReports(effectiveOwnerId, Boolean(effectiveOwnerId && canView));

  const viewingReport = useMemo(
    () => reports.find((r) => r.reportId === viewingReportId) || null,
    [reports, viewingReportId]
  );

  // Refresh local on-device storage stats whenever reports change
  useEffect(() => {
    if (!effectiveOwnerId) return;
    getLocalVaultStats(effectiveOwnerId).then(setVaultStats).catch(() => {});
  }, [effectiveOwnerId, reports.length]);

  // Group filtered reports cleanly by Category (organized folder view)
  const reportsByCategory = useMemo(() => {
    const groups = new Map();
    for (const rep of filteredReports) {
      const cat = rep.category || 'Other Medical Documents';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(rep);
    }
    return [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  }, [filteredReports]);

  const handleUploadReport = async ({
    file,
    title,
    category,
    reportDate,
    description,
    onProgress,
    onStage,
  }) => {
    setActionError('');
    setNotice('');
    const idToken = await firebaseUser.getIdToken();
    const created = await uploadAndAnalyzeMedicalReport({
      ownerId: effectiveOwnerId,
      uploadedBy: firebaseUser.uid,
      file,
      title,
      category,
      reportDate,
      description,
      idToken,
      onProgress,
      onStage,
    });
    if (created.aiWarning) {
      setActionError(created.aiWarning);
    } else {
      setNotice(`Saved "${created.title}" on your device and generated its AI summary.`);
    }
    if (effectiveOwnerId) {
      getLocalVaultStats(effectiveOwnerId).then(setVaultStats).catch(() => {});
    }
    setViewingReportId(created.reportId);
  };

  const handleRetryReport = async (report) => {
    if (retryingRef.current) return;
    retryingRef.current = true;
    setActionError('');
    setNotice('');
    setRetryingId(report.reportId);
    try {
      const idToken = await firebaseUser.getIdToken();
      await retryMedicalReportProcessing({
        report,
        actorUid: firebaseUser.uid,
        idToken,
      });
      setNotice(`AI OCR processing completed for "${report.title}".`);
    } catch (err) {
      setActionError(err.message || 'Retry failed.');
    } finally {
      retryingRef.current = false;
      setRetryingId('');
    }
  };

  const handleSaveMetadata = async (reportObj, updates) => {
    setActionError('');
    setNotice('');
    await updateMedicalReportMetadata(reportObj, updates);
    setNotice('Report details updated.');
  };

  const handleDeleteReport = async (report) => {
    setActionError('');
    setNotice('');
    const idToken = await firebaseUser.getIdToken().catch(() => null);
    await deleteMedicalReport(report, idToken);
    setViewingReportId('');
    if (effectiveOwnerId) {
      getLocalVaultStats(effectiveOwnerId).then(setVaultStats).catch(() => {});
    }
    setNotice(`Deleted "${report.title}" from this device.`);
  };

  const handleQuickDownload = async (report) => {
    setActionError('');
    try {
      await downloadMedicalReport(report);
    } catch (err) {
      setActionError(err.message || 'Unable to download report.');
    }
  };

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h1 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Sparkles size={24} color="var(--primary)" />
            <span>{t('medicalReports.title')}</span>
          </h1>
          <p className="card-subtitle">{t('medicalReports.subtitle')}</p>
        </div>

        <div className="page-header-actions">
          <Link to="/reports" className="btn btn-secondary btn-sm">
            {t('reports.title')}
          </Link>
          {canUpload ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setUploadOpen(true)}>
              <Plus size={16} />
              <span>{t('medicalReports.uploadBtn')}</span>
            </button>
          ) : (
            <span className="badge badge-neutral">
              <Lock size={12} /> View Only
            </span>
          )}
        </div>
      </div>

      {/* Connected Family Switcher (Strict Permission Control) */}
      {accessibleFamily.length > 0 && (
        <div className="workspace-switcher mb-2" role="group" aria-label="Choose medical report owner">
          <span className="text-sm text-muted" style={{ fontWeight: 600 }}>
            Profile:
          </span>
          <button
            type="button"
            className={`tag-pill-btn ${isOwnWorkspace ? 'active' : ''}`}
            onClick={() => {
              setSelectedOwnerId('self');
              setViewingReportId('');
            }}
          >
            <User size={14} />
            <span>My Reports</span>
          </button>
          {accessibleFamily.map((member) => (
            <button
              key={member.uid}
              type="button"
              className={`tag-pill-btn ${selectedOwnerId === member.uid ? 'active' : ''}`}
              onClick={() => {
                setSelectedOwnerId(member.uid);
                setViewingReportId('');
              }}
            >
              <Users size={14} />
              <span>
                {member.name}
                {member.canUploadMedicalReports ? ' (View & Upload)' : ' (View Only)'}
              </span>
            </button>
          ))}
        </div>
      )}

      {(error || actionError) && (
        <div className="mb-2">
          <AlertBanner type="danger">{error || actionError}</AlertBanner>
        </div>
      )}
      {notice && (
        <div className="mb-2">
          <AlertBanner type="success">{notice}</AlertBanner>
        </div>
      )}

      {/* Summary Stats */}
      <div className="stats-grid mb-2">
        <div className="stat-card">
          <div>
            <div className="stat-label">Total Reports</div>
            <div className="stat-value">{stats.total}</div>
          </div>
          <FileText size={20} color="var(--primary)" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">AI Summaries Ready</div>
            <div className="stat-value" style={{ color: 'var(--success)' }}>
              {stats.completed}
            </div>
          </div>
          <Sparkles size={20} color="var(--success)" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Needs Verification / Pending</div>
            <div className="stat-value" style={{ color: 'var(--warning)' }}>
              {stats.needsVerification + stats.processing}
            </div>
          </div>
          <AlertTriangle size={20} color="var(--warning)" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Saved on This Device</div>
            <div className="stat-value" style={{ fontSize: '1.15rem' }}>
              {vaultStats.fileCount} file{vaultStats.fileCount === 1 ? '' : 's'} ·{' '}
              {formatBytes(vaultStats.totalBytes)}
            </div>
          </div>
          <HardDrive size={20} color="var(--accent-teal)" />
        </div>
      </div>

      {/* Tabs: By Category (Organized) | All Reports | Chronological History & Value Comparison */}
      <div className="reminder-tabs mb-2" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'organized'}
          className={`reminder-tab-btn ${activeTab === 'organized' ? 'active' : ''}`}
          onClick={() => setActiveTab('organized')}
        >
          <FolderOpen size={15} />
          <span>By Category ({reportsByCategory.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'reports'}
          className={`reminder-tab-btn ${activeTab === 'reports' ? 'active' : ''}`}
          onClick={() => setActiveTab('reports')}
        >
          <FileText size={15} />
          <span>All Reports ({filteredReports.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          className={`reminder-tab-btn ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          <History size={15} />
          <span>History &amp; Comparisons</span>
        </button>
      </div>

      {/* Compact Search & Category Filter Bar */}
      <div className="card mb-2" style={{ padding: '0.85rem 1rem' }}>
        <div className="filter-toolbar" style={{ gap: '0.65rem' }}>
          <div className="search-input-wrap">
            <Search size={15} className="search-icon" />
            <input
              type="search"
              className="input"
              placeholder="Search reports..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by category"
            className="select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All Categories</option>
            {MEDICAL_REPORT_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        {(search || categoryFilter !== 'all') && (
          <div style={{ marginTop: '0.55rem', textAlign: 'right' }}>
            <button type="button" className="btn btn-ghost btn-xs" onClick={resetFilters}>
              Reset
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <LoadingScreen message="Loading medical reports..." />
      ) : activeTab === 'organized' ? (
        reportsByCategory.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: '2.25rem 1.5rem' }}>
            <FolderOpen size={36} color="var(--text-muted)" style={{ margin: '0 auto 0.65rem' }} />
            <h2 style={{ margin: '0 0 0.35rem', fontSize: '1.12rem' }}>No medical reports saved yet</h2>
            <p className="text-muted text-sm" style={{ maxWidth: '480px', margin: '0 auto 1rem' }}>
              Add a PDF or photo of your blood test, scan, or prescription. The original file stays
              safely organized on your device while AI generates a clear summary.
            </p>
            {canUpload && (
              <div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setUploadOpen(true)}
                >
                  <Plus size={16} />
                  <span>Add First Report</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="form-stack">
            {reportsByCategory.map(([catName, catReports]) => (
              <section key={catName} className="card form-stack" style={{ gap: '0.75rem' }}>
                <div className="card-top" style={{ marginBottom: 0 }}>
                  <div className="card-top-title">
                    <FolderOpen size={19} color="var(--primary)" />
                    <h2>{catName}</h2>
                  </div>
                  <span className="badge badge-info">
                    {catReports.length} report{catReports.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="form-stack" style={{ gap: '0.6rem' }}>
                  {catReports.map((rep) => {
                    const stMeta =
                      PROCESSING_STATUS_META[rep.processingStatus] ||
                      PROCESSING_STATUS_META.uploaded;
                    const onThisDevice =
                      isLocalReportPath(rep.storagePath) &&
                      vaultStats.storedKeys.has(rep.storagePath);
                    const findingsCount = rep.aiSummary?.testResults?.length || 0;
                    const firstFinding = rep.aiSummary?.mainFindings?.[0] || '';

                    return (
                      <article
                        key={rep.reportId}
                        style={{
                          padding: '0.9rem 1rem',
                          borderRadius: '14px',
                          border: '1px solid var(--border-subtle)',
                          background: 'var(--surface-muted)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '0.85rem',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="flex-row" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
                            <strong>{rep.title}</strong>
                            <span className={`badge ${stMeta.badgeClass}`}>{stMeta.label}</span>
                            {onThisDevice && (
                              <span className="badge badge-neutral">On This Device</span>
                            )}
                          </div>
                          <div className="text-muted text-sm" style={{ marginTop: '0.2rem' }}>
                            {rep.reportDate || 'No date'}
                            {rep.aiSummary?.reportInfo?.facilityName
                              ? ` · ${rep.aiSummary.reportInfo.facilityName}`
                              : ''}
                            {findingsCount > 0 ? ` · ${findingsCount} lab values` : ''}
                          </div>
                          {firstFinding && (
                            <div
                              className="text-sm"
                              style={{ marginTop: '0.25rem', color: 'var(--text-muted)' }}
                            >
                              {firstFinding}
                            </div>
                          )}
                        </div>

                        <div className="flex-row" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
                          {onThisDevice && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              onClick={() => handleQuickDownload(rep)}
                              title="Download original file from this device"
                            >
                              <Download size={13} />
                              <span>File</span>
                            </button>
                          )}
                          {rep.processingStatus === 'failed' && canUpload && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              disabled={retryingId === rep.reportId}
                              onClick={() => handleRetryReport(rep)}
                            >
                              <RefreshCw size={13} />
                              <span>{retryingId === rep.reportId ? 'Retrying...' : 'Retry'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-primary btn-xs"
                            onClick={() => setViewingReportId(rep.reportId)}
                          >
                            Open Summary
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )
      ) : activeTab === 'reports' ? (
        filteredReports.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: '2.25rem 1.5rem' }}>
            <FileText size={36} color="var(--text-muted)" style={{ margin: '0 auto 0.65rem' }} />
            <h2 style={{ margin: '0 0 0.35rem', fontSize: '1.12rem' }}>No medical reports found</h2>
            <p className="text-muted text-sm" style={{ maxWidth: '460px', margin: '0 auto 1rem' }}>
              Upload PDF or image lab reports, imaging summaries, or prescriptions to extract
              readable text and structured AI summaries securely.
            </p>
            {canUpload && (
              <div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setUploadOpen(true)}
                >
                  <Plus size={16} />
                  <span>Upload First Report</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="form-stack">
            {filteredReports.map((rep) => {
              const stMeta =
                PROCESSING_STATUS_META[rep.processingStatus] || PROCESSING_STATUS_META.uploaded;
              const findingsCount = rep.aiSummary?.testResults?.length || 0;
              const observationsCount = rep.aiSummary?.importantObservations?.length || 0;
              return (
                <article
                  key={rep.reportId}
                  className="card"
                  style={{ padding: '1.1rem 1.25rem', gap: '0.65rem' }}
                >
                  <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
                    <div>
                      <div className="flex-row" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '1.05rem' }}>{rep.title}</strong>
                        <span className="badge badge-info">{rep.category}</span>
                        <span className={`badge ${stMeta.badgeClass}`}>{stMeta.label}</span>
                      </div>
                      <div className="text-muted text-sm mt-1">
                        Report Date: <strong>{rep.reportDate || 'Not specified'}</strong>
                        {rep.aiSummary?.reportInfo?.facilityName
                          ? ` · ${rep.aiSummary.reportInfo.facilityName}`
                          : ''}
                        {findingsCount > 0 ? ` · ${findingsCount} extracted tests` : ''}
                        {observationsCount > 0 ? ` · ${observationsCount} flagged notes` : ''}
                      </div>
                      {rep.description && (
                        <div className="text-muted text-sm" style={{ marginTop: '0.2rem' }}>
                          {rep.description}
                        </div>
                      )}
                    </div>

                    <div className="flex-row" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
                      {rep.processingStatus === 'failed' && canUpload && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={retryingId === rep.reportId}
                          onClick={() => handleRetryReport(rep)}
                        >
                          <RefreshCw size={13} />
                          <span>
                            {retryingId === rep.reportId ? 'Retrying...' : 'Retry OCR'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => setViewingReportId(rep.reportId)}
                      >
                        Open Report &amp; Summary
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        /* TAB 2: CHRONOLOGICAL MEDICAL HISTORY & SAFE VALUE COMPARISONS */
        <div className="form-stack">
          <section className="card form-stack">
            <div className="card-top">
              <div className="card-top-title">
                <Sparkles size={18} color="var(--primary)" />
                <h2>Cross-Date Extracted Test Comparison</h2>
              </div>
            </div>
            <p className="text-muted text-sm" style={{ margin: 0 }}>
              Compares repeated lab measurements chronologically using actual extracted values.
              Trends are shown <strong>only</strong> when units and laboratory reference ranges
              match.
            </p>

            {comparableLabs.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                Upload two or more reports containing the same lab test (for example, HbA1c or
                Cholesterol across different dates) to view chronological value comparisons here.
              </div>
            ) : (
              <div className="form-stack">
                {comparableLabs.map((group) => (
                  <div key={group.testName} className="section-subcard form-stack" style={{ gap: '0.55rem' }}>
                    <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                      <strong>
                        {group.testName}
                        {group.unit ? ` (${group.unit})` : ''}
                      </strong>
                      {group.comparable ? (
                        <span className="badge badge-info">
                          Change: {group.delta > 0 ? `+${group.delta}` : group.delta} {group.unit}
                        </span>
                      ) : (
                        <span className="badge badge-warning">Units/Ranges Differ — No Trend Implied</span>
                      )}
                    </div>
                    {group.incompatibilityReason && (
                      <div className="text-muted text-sm">{group.incompatibilityReason}</div>
                    )}
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Report</th>
                            <th>Result</th>
                            <th>Unit</th>
                            <th>Reference Range</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.entries.map((entry, idx) => (
                            <tr key={`${entry.reportId}-${idx}`}>
                              <td>{entry.reportDate}</td>
                              <td>{entry.reportTitle}</td>
                              <td><strong>{entry.result}</strong></td>
                              <td>{entry.unit || '—'}</td>
                              <td>{entry.referenceRange || '—'}</td>
                              <td>{entry.status === 'not_specified' ? '—' : entry.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card form-stack">
            <div className="card-top">
              <div className="card-top-title">
                <History size={18} color="var(--primary)" />
                <h2>Chronological Report Timeline ({filteredReports.length})</h2>
              </div>
            </div>
            {filteredReports.length === 0 ? (
              <div className="text-muted text-sm">No reports match the current filters.</div>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Report Date</th>
                      <th>Title</th>
                      <th>Category</th>
                      <th>Processing Status</th>
                      <th>Summary</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReports.map((rep) => {
                      const stMeta =
                        PROCESSING_STATUS_META[rep.processingStatus] ||
                        PROCESSING_STATUS_META.uploaded;
                      return (
                        <tr key={rep.reportId}>
                          <td><strong>{rep.reportDate || '—'}</strong></td>
                          <td>{rep.title}</td>
                          <td>{rep.category}</td>
                          <td>
                            <span className={`badge ${stMeta.badgeClass}`}>{stMeta.label}</span>
                          </td>
                          <td>{rep.aiSummary ? 'Available' : 'Not yet generated'}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              onClick={() => setViewingReportId(rep.reportId)}
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      <MedicalReportUploadModal
        open={uploadOpen}
        targetOwnerName={targetOwnerName}
        onUpload={handleUploadReport}
        onClose={() => setUploadOpen(false)}
      />

      <MedicalReportViewer
        report={viewingReport}
        isOwner={isOwnWorkspace}
        canEdit={canUpload}
        retrying={Boolean(viewingReport && retryingId === viewingReport.reportId)}
        onRetry={handleRetryReport}
        onSaveMetadata={handleSaveMetadata}
        onDelete={handleDeleteReport}
        onClose={() => setViewingReportId('')}
      />
    </div>
  );
}
