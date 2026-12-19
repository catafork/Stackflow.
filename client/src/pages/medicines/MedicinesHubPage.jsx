import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Lock,
  Pill,
  Plus,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AiMedicineEntryPanel } from '../../components/medicines/AiMedicineEntryPanel';
import { DeletionRequestsBanner } from '../../components/medicines/DeletionRequestsBanner';
import { MedicineForm } from '../../components/medicines/MedicineForm';
import { MedicineImportModal } from '../../components/medicines/MedicineImportModal';
import { MedicineScheduleForm } from '../../components/medicines/MedicineScheduleForm';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useMedicineDeletionRequests } from '../../hooks/useMedicineDeletionRequests';
import { useMedicines } from '../../hooks/useMedicines';
import { useMedicineSchedules } from '../../hooks/useMedicineSchedules';
import {
  cancelMedicineDeletionRequest,
  deleteOwnMedicine,
  requestMedicineDeletion,
} from '../../services/medicineDeletionService';
import { buildMutualFamilyMembers } from '../../utils/familyConnections';
import {
  formatFrequencyLabel,
  formatTime12Hour,
  MEDICINE_SORT_OPTIONS,
  MEDICINE_STATUS_FILTERS,
  normalizeTimes,
} from '../../utils/medicineValidation';
import { matchRoutineSlotLabel } from '../../utils/routineTimes';

/**
 * Unified Medicine Management hub available equally to every verified user.
 * Users always have full access to their own medicines and can switch to any connected
 * user's medicines according to the exact permissions that user granted them.
 */
export function MedicinesHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { firebaseUser, userProfile } = useAuth();
  const { routineTimes, t } = usePreferences();
  const { activeIncoming, activeOutgoing, loading: connectionsLoading } = useConnections();
  const { pendingIncoming: pendingDeleteConfirmations, pendingByMedicineId } =
    useMedicineDeletionRequests();

  const requestedOwner = searchParams.get('ownerId') || '';
  const urlImportToken = searchParams.get('importToken') || '';
  const urlImportCode = searchParams.get('importCode') || '';
  const [selectedOwnerId, setSelectedOwnerId] = useState('self');
  const [modalMode, setModalMode] = useState(null); // 'add' | 'edit' | 'schedule' | 'status' | 'delete'
  const [importModalOpen, setImportModalOpen] = useState(
    Boolean(urlImportToken || urlImportCode)
  );
  const [importLaunchParams, setImportLaunchParams] = useState({
    token: urlImportToken,
    code: urlImportCode,
  });
  const [showHubAiEntry, setShowHubAiEntry] = useState(false);
  const [hubAiPrefill, setHubAiPrefill] = useState(null);
  const [activeMedicine, setActiveMedicine] = useState(null);
  const [targetStatus, setTargetStatus] = useState('completed');
  const [statusReason, setStatusReason] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  // Mutual family members (both incoming & outgoing) with medicine view or edit permissions
  const accessibleFamily = useMemo(
    () =>
      buildMutualFamilyMembers({
        activeIncoming,
        activeOutgoing,
        currentUid: firebaseUser?.uid || '',
      }).filter((m) => m.canViewMedicines || m.canEditMedicines),
    [activeIncoming, activeOutgoing, firebaseUser?.uid]
  );

  useEffect(() => {
    if (!requestedOwner) return;
    const match = accessibleFamily.find((m) => m.uid === requestedOwner);
    if (match) setSelectedOwnerId(requestedOwner);
  }, [requestedOwner, accessibleFamily]);

  // Auto-open Medicine Import Modal whenever user opens a scanned QR link (?importToken=...)
  useEffect(() => {
    if (!urlImportToken && !urlImportCode) return;
    setSelectedOwnerId('self');
    setImportLaunchParams({ token: urlImportToken, code: urlImportCode });
    setImportModalOpen(true);
  }, [urlImportToken, urlImportCode]);

  // Immediately revoke view if the connected owner turns off "Show my Medicines"
  useEffect(() => {
    if (connectionsLoading || selectedOwnerId === 'self') return;
    if (!accessibleFamily.some((m) => m.uid === selectedOwnerId)) {
      setSelectedOwnerId('self');
    }
  }, [connectionsLoading, selectedOwnerId, accessibleFamily]);

  const effectiveOwnerId =
    selectedOwnerId === 'self' ? firebaseUser?.uid : selectedOwnerId;

  const currentMember = useMemo(
    () =>
      selectedOwnerId === 'self'
        ? null
        : accessibleFamily.find((m) => m.uid === selectedOwnerId) || null,
    [selectedOwnerId, accessibleFamily]
  );

  const isOwnWorkspace = selectedOwnerId === 'self' || effectiveOwnerId === firebaseUser?.uid;
  const canEditCurrent = isOwnWorkspace || Boolean(currentMember?.canEditMedicines);
  const canManagePrescriptions = isOwnWorkspace || Boolean(currentMember?.canManagePrescriptions);

  const editableOwnerIds = useMemo(
    () => (canEditCurrent && effectiveOwnerId ? [effectiveOwnerId] : []),
    [canEditCurrent, effectiveOwnerId]
  );

  const {
    schedules,
    addSchedule,
    editSchedule,
    refresh: refreshSchedules,
  } = useMedicineSchedules({ patientId: effectiveOwnerId });

  const {
    filteredMedicines,
    overviewStats,
    loading,
    loadingMore,
    hasMore,
    error,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    sortBy,
    setSortBy,
    resetFilters,
    refresh,
    loadMore,
    addMedicine,
    editMedicine,
    changeMedicineStatus,
  } = useMedicines({
    patientId: effectiveOwnerId,
    editableOwnerIds,
    schedules,
  });

  const activeOwnerName = isOwnWorkspace
    ? `${userProfile?.fullName || 'My'} Profile`
    : currentMember?.name || 'Family Member';

  const handleSaveMedicine = async (values) => {
    setActionError('');
    setNotice('');
    setBusy(true);
    try {
      if (modalMode === 'edit' && activeMedicine) {
        const updatedMed = await editMedicine({
          existingMedicine: activeMedicine,
          formValues: values,
          canManagePrescriptions,
        });

        // Keep medicineSchedules in sync whenever administrationTimes are set/edited
        const cleanTimes = normalizeTimes(values.administrationTimes || []);
        if (cleanTimes.length > 0) {
          const medId = activeMedicine.docId || activeMedicine.medicineId;
          const existingActiveSch = schedules.find(
            (s) => s.medicineId === medId && s.status === 'active'
          );
          const schedulePayload = {
            frequency: values.frequency,
            customFrequency: values.customFrequency,
            scheduledTimes: cleanTimes,
            daysOfWeek: existingActiveSch?.daysOfWeek || [],
            startDate: values.startDate,
            endDate: values.endDate,
            dosageInstructions: values.dosageInstructions,
            timezone:
              existingActiveSch?.timezone ||
              Intl.DateTimeFormat().resolvedOptions().timeZone ||
              'UTC',
            instructions: values.specialInstructions,
            requiresPharmacistReview: values.requiresPharmacistReview,
          };

          try {
            if (existingActiveSch) {
              await editSchedule({
                existingSchedule: existingActiveSch,
                medicine: { ...activeMedicine, ...updatedMed },
                formValues: schedulePayload,
              });
            } else {
              await addSchedule({
                medicine: { ...activeMedicine, ...updatedMed },
                formValues: schedulePayload,
              });
            }
            await refreshSchedules();
          } catch {
            // Times remain saved on the medicine record and highlighted on the card
          }
        }
        setNotice(`Updated ${values.medicineName}.`);
      } else {
        const created = await addMedicine({
          formValues: { ...values, patientId: effectiveOwnerId },
          canManagePrescriptions,
        });
        if (values.administrationTimes?.length > 0) {
          await addSchedule({
            medicine: created,
            formValues: {
              frequency: values.frequency,
              customFrequency: values.customFrequency,
              scheduledTimes: values.administrationTimes,
              daysOfWeek: [],
              startDate: values.startDate,
              endDate: values.endDate,
              dosageInstructions: values.dosageInstructions,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
              instructions: values.specialInstructions,
              requiresPharmacistReview: values.requiresPharmacistReview,
            },
          });
        }
        setNotice(`Added ${values.medicineName} (${created.medicineId}).`);
      }
      setModalMode(null);
      setActiveMedicine(null);
    } catch (err) {
      setActionError(err.message || 'Could not save medicine record.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSchedule = async (values) => {
    if (!activeMedicine) return;
    setActionError('');
    setNotice('');
    setBusy(true);
    try {
      await addSchedule({ medicine: activeMedicine, formValues: values });
      setNotice(`Schedule added for ${activeMedicine.medicineName}.`);
      setModalMode(null);
      setActiveMedicine(null);
    } catch (err) {
      setActionError(err.message || 'Could not create schedule.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmStatus = async () => {
    if (!activeMedicine) return;
    setActionError('');
    setNotice('');
    setBusy(true);
    try {
      await changeMedicineStatus({
        existingMedicine: activeMedicine,
        status: targetStatus,
        reason: statusReason,
      });
      await refreshSchedules();
      setNotice(`${activeMedicine.medicineName} marked as ${targetStatus}.`);
      setModalMode(null);
      setActiveMedicine(null);
      setStatusReason('');
    } catch (err) {
      setActionError(err.message || 'Could not update medicine status.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteOrRequest = async () => {
    if (!activeMedicine) return;
    setActionError('');
    setNotice('');
    setBusy(true);
    try {
      const isMine = activeMedicine.patientId === firebaseUser.uid;
      if (isMine) {
        await deleteOwnMedicine({
          medicine: activeMedicine,
          ownerUid: firebaseUser.uid,
        });
        await refresh();
        await refreshSchedules();
        setNotice(`Deleted ${activeMedicine.medicineName}.`);
      } else {
        await requestMedicineDeletion({
          medicine: activeMedicine,
          requesterUid: firebaseUser.uid,
          requesterName: userProfile?.fullName || firebaseUser?.displayName || 'A family member',
          reason: deleteReason,
        });
        setNotice(
          `Deletion request sent to ${activeOwnerName} for confirmation. ${activeMedicine.medicineName} will NOT be deleted until they confirm.`
        );
      }
      setModalMode(null);
      setActiveMedicine(null);
      setDeleteReason('');
    } catch (err) {
      setActionError(err.message || 'Could not process medicine deletion.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelDeletionReq = async (req) => {
    setActionError('');
    try {
      await cancelMedicineDeletionRequest({
        requestRecord: req,
        requesterUid: firebaseUser.uid,
      });
      setNotice(`Cancelled deletion request for ${req.medicineName}.`);
    } catch (err) {
      setActionError(err.message || 'Could not cancel deletion request.');
    }
  };

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('medicines.title')}</h1>
          <p className="page-subtitle">{t('medicines.subtitle')}</p>
        </div>

        <div className="flex-row" style={{ flexWrap: 'wrap' }}>
          <Link to="/refills" className="btn btn-secondary btn-sm">
            {t('nav.refills')}
          </Link>
          <Link to="/reminders" className="btn btn-secondary btn-sm">
            {t('nav.reminders')}
          </Link>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setSelectedOwnerId('self');
              setImportLaunchParams({ token: '', code: '' });
              setImportModalOpen(true);
            }}
          >
            <QrCode size={16} />
            <span>{t('import.importMedicinesBtn')}</span>
          </button>
          {canEditCurrent && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setActionError('');
                setActiveMedicine(null);
                setModalMode('add');
              }}
            >
              <Plus size={16} />
              <span>{t('medicines.addMedicine')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Pending Deletion Confirmation Requests for YOUR medicines */}
      <DeletionRequestsBanner
        pendingRequests={pendingDeleteConfirmations}
        onResolved={() => {
          refresh();
          refreshSchedules();
        }}
      />

      {/* Workspace Switcher — Mutual Family Collaboration */}
      <div className="workspace-switcher" role="group" aria-label="Choose care profile">
        <span className="text-sm text-muted" style={{ fontWeight: 600 }}>
          {t('medicines.viewing')}
        </span>
        <button
          type="button"
          className={`tag-pill-btn ${selectedOwnerId === 'self' ? 'active' : ''}`}
          onClick={() => setSelectedOwnerId('self')}
        >
          <User size={15} />
          <span>{t('medicines.myMedicines')}</span>
        </button>

        {accessibleFamily.map((member) => {
          const active = selectedOwnerId === member.uid;
          return (
            <button
              key={member.uid}
              type="button"
              className={`tag-pill-btn ${active ? 'active' : ''}`}
              onClick={() => setSelectedOwnerId(member.uid)}
            >
              <Users size={15} />
              <span>{member.name}</span>
              <span
                className="badge badge-neutral"
                style={{
                  background: active ? 'rgba(255,255,255,0.2)' : undefined,
                  color: active ? '#fff' : undefined,
                  border: 'none',
                  fontSize: '0.7rem',
                }}
              >
                {member.canEditMedicines ? t('medicines.canAddEdit') : 'View Only'}
              </span>
            </button>
          );
        })}
      </div>

      {!isOwnWorkspace && !canEditCurrent && (
        <div className="mb-2">
          <AlertBanner type="info">
            <div className="flex-row">
              <Lock size={16} />
              <span>
                Read-only view for <strong>{activeOwnerName}</strong> — they granted View Medicine
                Schedules but have not enabled Edit Medicine Records.
              </span>
            </div>
          </AlertBanner>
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

      {/* Overview Stats */}
      <div className="stats-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">{t('medicines.total')}</div>
            <div className="stat-value">{overviewStats.total}</div>
          </div>
          <Pill size={22} color="#0f766e" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">{t('medicines.active')}</div>
            <div className="stat-value">{overviewStats.active}</div>
          </div>
          <CheckCircle2 size={22} color="#15803d" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">{t('medicines.completed')}</div>
            <div className="stat-value">{overviewStats.completed}</div>
          </div>
          <CalendarClock size={22} color="#0369a1" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">{t('medicines.discontinued')}</div>
            <div className="stat-value">{overviewStats.discontinued}</div>
          </div>
          <XCircle size={22} color="#b91c1c" />
        </div>
      </div>

      {/* Filters & Medicine List */}
      <div className="card form-stack">
        <div className="filter-toolbar">
          <div className="search-input-wrap">
            <Search size={17} className="search-input-icon" aria-hidden="true" />
            <input
              type="search"
              className="input"
              aria-label="Search medicines"
              placeholder={t('medicines.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            {MEDICINE_STATUS_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.value === 'all'
                  ? t('medicines.allStatuses')
                  : f.value === 'active'
                    ? t('medicines.active')
                    : f.value === 'completed'
                      ? t('medicines.completed')
                      : f.value === 'discontinued'
                        ? t('medicines.discontinued')
                        : f.label}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Sort medicines"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            {MEDICINE_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value === 'newest'
                  ? t('medicines.sortNewest')
                  : opt.value === 'oldest'
                    ? t('medicines.sortOldest')
                    : opt.value === 'name_asc'
                      ? t('medicines.sortNameAsc')
                      : opt.value === 'name_desc'
                        ? t('medicines.sortNameDesc')
                        : opt.label}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="flex-row" style={{ padding: '1.25rem 0' }}>
            <span className="spinner" />
            <span className="text-muted">{t('common.loading')}</span>
          </div>
        ) : filteredMedicines.length === 0 ? (
          <div className="empty-state">
            <h3 style={{ margin: '0 0 0.35rem' }}>{t('medicines.noMedicines')}</h3>
            <p className="text-muted text-sm" style={{ margin: '0 0 0.9rem' }}>
              {search || statusFilter !== 'all'
                ? t('home.clearSearch')
                : t('medicines.noMedicinesDesc', { name: activeOwnerName })}
            </p>
            <div className="flex-row" style={{ justifyContent: 'center' }}>
              {(search || statusFilter !== 'all') && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>
                  {t('home.clearSearch')}
                </button>
              )}
              {canEditCurrent && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setActiveMedicine(null);
                    setModalMode('add');
                  }}
                >
                  <Plus size={15} />
                  <span>{t('medicines.addFirst')}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="form-stack">
            {filteredMedicines.map((med) => {
              const medId = med.docId || med.medicineId;
              const medSchedules = schedules.filter((s) => s.medicineId === medId);
              const activeMedSchedules = medSchedules.filter((s) => s.status === 'active');
              const mergedTimes = normalizeTimes([
                ...(Array.isArray(med.administrationTimes) ? med.administrationTimes : []),
                ...activeMedSchedules.flatMap((s) => s.scheduledTimes || []),
              ]);
              const pendingDelete = pendingByMedicineId[medId] || null;
              const isMyMedicine = med.patientId === firebaseUser?.uid;

              return (
                <article key={medId} className="section-subcard form-stack">
                  <div className="flex-between">
                    <div>
                      <div className="flex-row" style={{ flexWrap: 'wrap' }}>
                        <Link
                          to={`/medicines/${medId}`}
                          style={{ fontWeight: 700, fontSize: '1.04rem' }}
                        >
                          {med.medicineName} ({med.strength})
                        </Link>
                        <StatusBadge status={med.status} />
                        {pendingDelete && (
                          <span className="pill-soft-yellow">
                            <Clock size={12} />
                            <span>Deletion Pending Confirmation</span>
                          </span>
                        )}
                        {med.prescriptionId && (
                          <span className="badge badge-info">Rx: {med.prescriptionId}</span>
                        )}
                      </div>
                      <div className="text-muted text-sm mt-1">
                        {med.dosageInstructions} · {formatFrequencyLabel(med)} ·{' '}
                        {med.administrationRoute}
                      </div>
                      <div className="text-muted text-sm">
                        {t('medicines.period')}: {med.startDate || '—'} → {med.endDate || t('medicines.ongoing')}
                      </div>

                      {/* Highlighted Reminder Times Strip */}
                      <div className="med-time-highlight-row" aria-label="Scheduled reminder times">
                        {mergedTimes.length > 0 ? (
                          mergedTimes.map((timeVal) => {
                            const slot = matchRoutineSlotLabel(timeVal, routineTimes);
                            const slotLabel =
                              slot === 'Wake-up'
                                ? t('routine.wakeup')
                                : slot === 'Lunch'
                                  ? t('routine.lunch')
                                  : slot === 'Dinner'
                                    ? t('routine.dinner')
                                    : slot === 'Sleeping'
                                      ? t('routine.sleep')
                                      : slot;
                            return (
                              <span key={timeVal} className="med-time-highlight-chip">
                                <Clock size={13} aria-hidden="true" />
                                <span>{formatTime12Hour(timeVal)}</span>
                                {slotLabel && <span className="med-time-slot-tag">{slotLabel}</span>}
                              </span>
                            );
                          })
                        ) : (
                          canEditCurrent &&
                          med.status === 'active' && (
                            <button
                              type="button"
                              className="med-time-empty-btn"
                              onClick={() => {
                                setActionError('');
                                setActiveMedicine(med);
                                setModalMode('schedule');
                              }}
                            >
                              <Clock size={13} />
                              <span>{t('medicines.noTimeSet')}</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    <div className="flex-row" style={{ flexWrap: 'wrap' }}>
                      <Link to={`/medicines/${medId}`} className="btn btn-secondary btn-sm">
                        {t('medicines.viewDetails')}
                      </Link>
                      {canEditCurrent && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setActionError('');
                              setActiveMedicine(med);
                              setModalMode('edit');
                            }}
                          >
                            {t('medicines.edit')}
                          </button>
                          {med.status === 'active' && (
                            <>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setActionError('');
                                  setActiveMedicine(med);
                                  setModalMode('schedule');
                                }}
                              >
                                <CalendarClock size={14} />
                                <span>{t('medicines.schedule')}</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => {
                                  setActiveMedicine(med);
                                  setTargetStatus('completed');
                                  setStatusReason('');
                                  setModalMode('status');
                                }}
                              >
                                {t('medicines.complete')}
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => {
                                  setActiveMedicine(med);
                                  setTargetStatus('discontinued');
                                  setStatusReason('');
                                  setModalMode('status');
                                }}
                              >
                                {t('medicines.discontinue')}
                              </button>
                            </>
                          )}

                          {pendingDelete && pendingDelete.requestedBy === firebaseUser?.uid ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleCancelDeletionReq(pendingDelete)}
                            >
                              {t('medicines.cancelDeleteReq')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              disabled={Boolean(pendingDelete && !isMyMedicine)}
                              onClick={() => {
                                setActionError('');
                                setActiveMedicine(med);
                                setDeleteReason('');
                                setModalMode('delete');
                              }}
                            >
                              <Trash2 size={14} />
                              <span>
                                {isMyMedicine ? t('medicines.delete') : t('medicines.requestDelete')}
                              </span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {medSchedules.some((s) => s.status !== 'active') && (
                    <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.4rem' }}>
                      {medSchedules
                        .filter((s) => s.status !== 'active')
                        .map((sch) => (
                          <span key={sch.docId || sch.scheduleId} className="time-chip">
                            {(sch.scheduledTimes || []).map(formatTime12Hour).join(', ')} ·{' '}
                            {sch.status}
                          </span>
                        ))}
                    </div>
                  )}
                </article>
              );
            })}
            {hasMore && (
              <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={loadingMore}
                  onClick={loadMore}
                >
                  {loadingMore ? t('medicines.loadingMore') : t('medicines.loadMore')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add / Edit Medicine Modal */}
      <Modal
        open={modalMode === 'add' || modalMode === 'edit'}
        title={
          modalMode === 'edit' && activeMedicine
            ? `Edit ${activeMedicine.medicineName}`
            : `Add Medicine · ${activeOwnerName}`
        }
        onClose={() => {
          if (busy) return;
          setModalMode(null);
          setShowHubAiEntry(false);
          setHubAiPrefill(null);
        }}
        wide
      >
        <div className="form-stack">
          {modalMode === 'add' && (
            <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <span className="text-muted text-sm">
                Enter manually below or scan a medicine label / prescription with AI.
              </span>
              <button
                type="button"
                className={`btn ${showHubAiEntry ? 'btn-secondary' : 'btn-primary'} btn-xs`}
                onClick={() => setShowHubAiEntry((v) => !v)}
              >
                <Sparkles size={14} />
                <span>{showHubAiEntry ? 'Hide AI Scanner' : 'Add Medicine Using AI'}</span>
              </button>
            </div>
          )}

          {modalMode === 'add' && showHubAiEntry && (
            <AiMedicineEntryPanel
              ownerId={effectiveOwnerId}
              onUseExtracted={(prefill) => {
                setHubAiPrefill(prefill);
                setShowHubAiEntry(false);
              }}
              onCancelExtraction={() => {
                setHubAiPrefill(null);
                setShowHubAiEntry(false);
              }}
            />
          )}

          <MedicineForm
            initialMedicine={modalMode === 'edit' ? activeMedicine : null}
            aiPrefill={modalMode === 'add' ? hubAiPrefill : null}
            preselectedPatientId={effectiveOwnerId}
            fixedOwnerLabel={activeOwnerName}
            canManagePrescriptions={canManagePrescriptions}
            submitting={busy}
            serverError={actionError}
            onSubmit={async (vals) => {
              await handleSaveMedicine(vals);
              setHubAiPrefill(null);
              setShowHubAiEntry(false);
            }}
            onCancel={() => {
              setModalMode(null);
              setShowHubAiEntry(false);
              setHubAiPrefill(null);
            }}
          />
        </div>
      </Modal>

      {/* Add Schedule Modal */}
      <Modal
        open={modalMode === 'schedule' && Boolean(activeMedicine)}
        title={`Add Schedule · ${activeMedicine?.medicineName || ''}`}
        onClose={() => !busy && setModalMode(null)}
        wide
      >
        {activeMedicine && (
          <MedicineScheduleForm
            medicine={activeMedicine}
            submitting={busy}
            serverError={actionError}
            onSubmit={handleSaveSchedule}
            onCancel={() => setModalMode(null)}
          />
        )}
      </Modal>

      {/* Complete / Discontinue Status Modal */}
      <Modal
        open={modalMode === 'status' && Boolean(activeMedicine)}
        title={targetStatus === 'completed' ? 'Mark Medicine Completed' : 'Discontinue Medicine'}
        onClose={() => !busy && setModalMode(null)}
      >
        <div className="form-stack">
          <AlertBanner type={targetStatus === 'completed' ? 'info' : 'warning'}>
            {targetStatus === 'completed'
              ? 'Marks this course as Completed and closes active schedules while preserving full history.'
              : 'Stops active schedules immediately while preserving all history and audit logs.'}
          </AlertBanner>
          <div className="form-field">
            <label htmlFor="hub-status-reason" className="form-label">
              Note / Reason (Optional)
            </label>
            <input
              id="hub-status-reason"
              type="text"
              className="input"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Document reason or completion note"
            />
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => setModalMode(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${targetStatus === 'completed' ? 'btn-primary' : 'btn-danger'}`}
              disabled={busy}
              onClick={handleConfirmStatus}
            >
              {busy ? 'Updating...' : 'Confirm'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete Own Medicine OR Request Confirmation from Owner */}
      <Modal
        open={modalMode === 'delete' && Boolean(activeMedicine)}
        title={
          activeMedicine?.patientId === firebaseUser?.uid
            ? `Delete ${activeMedicine?.medicineName}`
            : `Request Deletion — ${activeMedicine?.medicineName}`
        }
        onClose={() => !busy && setModalMode(null)}
      >
        {activeMedicine && (
          <div className="form-stack">
            {activeMedicine.patientId === firebaseUser?.uid ? (
              <AlertBanner type="danger">
                Are you sure you want to permanently delete{' '}
                <strong>{activeMedicine.medicineName}</strong>? Its active schedules and upcoming
                unconfirmed reminders will be removed.
              </AlertBanner>
            ) : (
              <>
                <AlertBanner type="warning">
                  <strong>Owner Confirmation Required:</strong> Deleting{' '}
                  <strong>{activeMedicine.medicineName}</strong> will <strong>not</strong> delete it
                  immediately. A confirmation request will be sent to{' '}
                  <strong>{activeOwnerName}</strong>, who can confirm deletion or keep the medicine.
                </AlertBanner>
                <div className="form-field">
                  <label htmlFor="hub-delete-reason" className="form-label">
                    Reason for Deletion (Optional)
                  </label>
                  <input
                    id="hub-delete-reason"
                    type="text"
                    className="input"
                    maxLength={240}
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                    placeholder="e.g., Doctor changed prescription / no longer needed"
                  />
                </div>
              </>
            )}

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => setModalMode(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={busy}
                onClick={handleConfirmDeleteOrRequest}
              >
                {busy
                  ? 'Processing...'
                  : activeMedicine.patientId === firebaseUser?.uid
                    ? 'Delete Permanently'
                    : 'Send Deletion Confirmation'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* QR Code & 6-Digit Code Medicine Import Modal (Works on Web & APK) */}
      <MedicineImportModal
        open={importModalOpen}
        initialToken={importLaunchParams.token}
        initialCode={importLaunchParams.code}
        onClose={() => {
          setImportModalOpen(false);
          setImportLaunchParams({ token: '', code: '' });
          if (searchParams.has('importToken') || searchParams.has('importCode')) {
            const next = new URLSearchParams(searchParams);
            next.delete('importToken');
            next.delete('importCode');
            setSearchParams(next, { replace: true });
          }
        }}
        onImported={({ addedCount }) => {
          refresh();
          refreshSchedules();
          if (addedCount > 0) {
            setNotice(`Imported ${addedCount} confirmed medicine(s) into your account.`);
          }
        }}
      />
    </div>
  );
}
