import { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  ClipboardList,
  Edit3,
  Loader2,
  Pill,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { MedicineListEditor } from '../../components/pharmacist/MedicineListEditor';
import { ShareCodeModal } from '../../components/pharmacist/ShareCodeModal';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import {
  createMyPharmacistList,
  deleteMyPharmacistList,
  fetchMyPharmacistLists,
  updateMyPharmacistList,
} from '../../services/pharmacistListService';

function formatShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function PharmacistDashboardPage() {
  const { userProfile } = useAuth();
  const { t } = usePreferences();

  const [lists, setLists] = useState([]);
  const [summary, setSummary] = useState({
    totalLists: 0,
    activeSharedLists: 0,
    totalMedicines: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingList, setEditingList] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [editorError, setEditorError] = useState('');

  const [shareModalList, setShareModalList] = useState(null);
  const [initialShareData, setInitialShareData] = useState(null);

  const [deletingList, setDeletingList] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadLists = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchMyPharmacistLists();
      setLists(res.lists || []);
      setSummary(
        res.summary || {
          totalLists: (res.lists || []).length,
          activeSharedLists: (res.lists || []).filter((l) => l.shareStatus === 'active').length,
          totalMedicines: (res.lists || []).reduce((acc, l) => acc + (l.medicineCount || 0), 0),
        }
      );
    } catch (err) {
      setError(
        err.message ||
          'Unable to load your pharmacist medicine lists. Ensure the server is running and updated firestore.rules are published.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLists();
  }, [loadLists]);

  const handleSaveList = async (payload) => {
    setSubmitting(true);
    setEditorError('');
    setNotice('');
    try {
      if (editingList?.listId) {
        await updateMyPharmacistList(editingList.listId, payload);
        setNotice(t('pharmacist.listUpdatedNotice'));
        setEditorOpen(false);
        setEditingList(null);
        await loadLists();
      } else {
        const res = await createMyPharmacistList(payload);
        setEditorOpen(false);
        setEditingList(null);
        await loadLists();
        if (res.list) {
          setShareModalList(res.list);
          setInitialShareData(res.share || null);
        }
        setNotice(t('pharmacist.listCreatedNotice'));
      }
    } catch (err) {
      setEditorError(err.message || 'Could not save medicine list.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingList?.listId) return;
    setDeletingBusy(true);
    setError('');
    setNotice('');
    try {
      await deleteMyPharmacistList(deletingList.listId);
      setDeletingList(null);
      setNotice(t('pharmacist.listDeletedNotice'));
      await loadLists();
    } catch (err) {
      setError(err.message || 'Could not delete medicine list.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const renderShareStatusBadge = (shareStatus) => {
    switch (shareStatus) {
      case 'active':
        return <span className="badge badge-success">{t('pharmacist.badgeActive')}</span>;
      case 'expired':
        return <span className="badge badge-warning">{t('pharmacist.badgeExpired')}</span>;
      case 'revoked':
        return <span className="badge badge-danger">{t('pharmacist.badgeRevoked')}</span>;
      default:
        return <span className="badge badge-neutral">{t('pharmacist.badgeUnshared')}</span>;
    }
  };

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('pharmacist.dashboardTitle')}</h1>
          <p className="page-subtitle">{t('pharmacist.dashboardSubtitle')}</p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setEditingList(null);
            setEditorError('');
            setEditorOpen(true);
          }}
        >
          <Plus size={18} />
          <span>{t('pharmacist.createListBtn')}</span>
        </button>
      </div>

      {/* Explicit Permission Boundary Reminder */}
      <div className="pharm-privacy-banner mb-2">
        <ShieldCheck size={18} />
        <span>{t('pharmacist.tagBoundaryNote')}</span>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}
      {notice && (
        <div className="mb-2">
          <AlertBanner type="success">{notice}</AlertBanner>
        </div>
      )}

      {/* Clean Summary Cards */}
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
        <div className="stat-card">
          <div>
            <div className="stat-label">{t('pharmacist.totalLists')}</div>
            <div className="stat-value">{summary.totalLists}</div>
          </div>
          <ClipboardList size={22} color="var(--primary)" />
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">{t('pharmacist.activeShares')}</div>
            <div className="stat-value">{summary.activeSharedLists}</div>
          </div>
          <QrCode size={22} color="var(--success)" />
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">{t('pharmacist.totalMedicinesListed')}</div>
            <div className="stat-value">{summary.totalMedicines}</div>
          </div>
          <Pill size={22} color="#0f766e" />
        </div>
      </div>

      {/* Medicine Lists Section */}
      <div className="card form-stack">
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            {t('pharmacist.recentListsHeading')}
          </h2>
          <span className="text-muted text-sm">{t('pharmacist.webOnlyBadge')}</span>
        </div>

        {loading ? (
          <div className="location-modal-loading" style={{ padding: '2rem 0' }}>
            <Loader2 size={24} className="spin" />
            <span className="text-muted text-sm">{t('common.loading')}</span>
          </div>
        ) : lists.length === 0 ? (
          <div className="empty-state">
            <ClipboardList size={32} color="var(--primary)" style={{ marginBottom: '0.5rem' }} />
            <h3 style={{ margin: '0 0 0.35rem' }}>{t('pharmacist.emptyTitle')}</h3>
            <p className="text-muted text-sm" style={{ margin: '0 0 1rem' }}>
              {t('pharmacist.emptyDesc')}
            </p>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setEditingList(null);
                setEditorError('');
                setEditorOpen(true);
              }}
            >
              <Plus size={16} />
              <span>{t('pharmacist.createFirstListBtn')}</span>
            </button>
          </div>
        ) : (
          <div className="pharm-lists-grid">
            {lists.map((list) => (
              <article key={list.listId} className="pharm-list-card">
                <div className="flex-between" style={{ gap: '0.5rem', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <h3 className="pharm-list-title">{list.title}</h3>
                    <div className="text-muted text-xs" style={{ marginTop: '0.2rem' }}>
                      <Calendar size={12} style={{ verticalAlign: 'middle', marginRight: '0.25rem' }} />
                      {formatShortDate(list.createdAt)}
                      {list.pharmacyName ? ` · ${list.pharmacyName}` : ''}
                    </div>
                  </div>
                  {renderShareStatusBadge(list.shareStatus)}
                </div>

                <div className="pharm-list-preview-pills">
                  {(list.medicines || []).slice(0, 4).map((m, idx) => (
                    <span key={m.itemId || idx} className="pharm-med-chip">
                      <Pill size={11} />
                      <span>
                        {m.medicineName}
                        {m.strength ? ` (${m.strength})` : ''}
                      </span>
                    </span>
                  ))}
                  {list.medicineCount > 4 && (
                    <span className="pharm-med-chip more">+{list.medicineCount - 4} more</span>
                  )}
                </div>

                {list.notes && (
                  <p className="text-muted text-xs" style={{ margin: 0 }}>
                    {list.notes}
                  </p>
                )}

                <div className="pharm-list-card-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setInitialShareData(null);
                      setShareModalList(list);
                    }}
                  >
                    <QrCode size={15} />
                    <span>{t('pharmacist.qrAndCodeBtn')}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setEditingList(list);
                      setEditorError('');
                      setEditorOpen(true);
                    }}
                  >
                    <Edit3 size={14} />
                    <span>{t('medicines.edit')}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() => setDeletingList(list)}
                    aria-label={`Delete ${list.title}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Create / Edit Medicine List Modal */}
      <Modal
        open={editorOpen}
        title={
          editingList
            ? t('pharmacist.editListModalTitle')
            : t('pharmacist.createListModalTitle')
        }
        onClose={() => {
          if (submitting) return;
          setEditorOpen(false);
          setEditingList(null);
        }}
        wide
      >
        <MedicineListEditor
          initialList={editingList}
          defaultPharmacyName={userProfile?.pharmacistDetails?.pharmacyName || ''}
          submitting={submitting}
          serverError={editorError}
          onSubmit={handleSaveList}
          onCancel={() => {
            setEditorOpen(false);
            setEditingList(null);
          }}
        />
      </Modal>

      {/* QR Code & 6-Digit Share Modal */}
      <ShareCodeModal
        open={Boolean(shareModalList)}
        list={shareModalList}
        initialShare={initialShareData}
        onClose={() => {
          setShareModalList(null);
          setInitialShareData(null);
        }}
        onShareChanged={loadLists}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deletingList)}
        title={t('pharmacist.deleteModalTitle')}
        onClose={() => !deletingBusy && setDeletingList(null)}
      >
        <div className="form-stack">
          <p className="text-sm" style={{ margin: 0 }}>
            {t('pharmacist.deleteModalBody', { title: deletingList?.title || '' })}
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setDeletingList(null)}
              disabled={deletingBusy}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleConfirmDelete}
              disabled={deletingBusy}
            >
              <Trash2 size={15} />
              <span>{deletingBusy ? t('common.saving') : t('common.delete')}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
