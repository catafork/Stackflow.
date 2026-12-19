import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Edit3,
  History,
  Lock,
  MessageSquare,
  PhoneCall,
  Pill,
  Plus,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PermissionMatrix } from '../../components/connections/PermissionMatrix';
import { MedicineForm } from '../../components/medicines/MedicineForm';
import { MedicineScheduleForm } from '../../components/medicines/MedicineScheduleForm';
import { ReminderCard } from '../../components/reminders/ReminderCard';
import { useAuth } from '../../hooks/useAuth';
import { useEmergencyContacts } from '../../hooks/useEmergencyContacts';
import { useReminders } from '../../hooks/useReminders';
import { subscribeToConnectionRecord } from '../../services/connectionService';
import { fetchAuditLogsForPatient } from '../../services/medicineAuditService';
import {
  createMedicineRecord,
  subscribeToPatientMedicines,
  updateMedicineRecord,
  updateMedicineStatus,
} from '../../services/medicineService';
import {
  createMedicineSchedule,
  subscribeToPatientSchedules,
} from '../../services/medicineScheduleService';
import {
  getPatientById,
  updateConnectedCareProfile,
} from '../../services/patientService';
import { getUserProfile } from '../../services/userService';
import {
  computeCompletionStats,
} from '../../utils/adherenceEngine';
import {
  buildSmsHref,
  buildTelHref,
  formatPhoneDisplay,
} from '../../utils/emergencyValidation';
import {
  AUDIT_ACTION_LABELS,
  formatTime12Hour,
} from '../../utils/medicineValidation';
import { formatDateValue } from '../../utils/patientValidation';
import { getProfileTagLabel, sanitizePermissions } from '../../utils/validation';

export function ConnectedWorkspacePage() {
  const { ownerId } = useParams();
  const { firebaseUser } = useAuth();

  const [connection, setConnection] = useState(null);
  const [connLoading, setConnLoading] = useState(true);
  const [ownerProfile, setOwnerProfile] = useState(null);
  const [medicines, setMedicines] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  const [showAddMedicine, setShowAddMedicine] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState(null);
  const [schedulingMedicine, setSchedulingMedicine] = useState(null);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({
    phoneNumber: '',
    address: '',
    emergencyName: '',
    emergencyPhone: '',
    emergencyRelationship: '',
  });

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Live subscription to connection & granted permissions
  useEffect(() => {
    if (!ownerId || !firebaseUser?.uid) return undefined;
    setConnLoading(true);
    const unsub = subscribeToConnectionRecord(
      ownerId,
      firebaseUser.uid,
      (record) => {
        setConnection(record);
        setConnLoading(false);
      },
      (err) => {
        setErrorMessage(err.message || 'Unable to verify connection permissions.');
        setConnLoading(false);
      }
    );
    return () => unsub();
  }, [ownerId, firebaseUser?.uid]);

  const isActive = connection?.accessStatus === 'active';
  const perms = sanitizePermissions(connection?.permissions);

  const { contacts: authorizedEmergencyContacts } = useEmergencyContacts(
    ownerId,
    isActive && perms.viewEmergencyContact
  );

  const canViewReminders =
    isActive &&
    (perms.viewReminderStatuses ||
      perms.viewMedicines ||
      perms.viewReminderHistory ||
      perms.viewAdherenceStats ||
      perms.recordReminders);

  const {
    reminders: allConnectedReminders,
    categorized: connectedReminders,
    medicineMap: connectedMedMap,
    scheduleMap: connectedSchMap,
    preferences: connectedPrefs,
    nowMs: remNowMs,
    busyReminderIds,
    handleTaken: handleConnectedTaken,
    handleSkipped: handleConnectedSkipped,
    handleSnooze: handleConnectedSnooze,
  } = useReminders({
    targetUserId: canViewReminders ? ownerId : null,
    canView: canViewReminders,
    canSync: isActive && perms.editMedicines,
    canRecord: isActive && perms.recordReminders,
  });

  const adherenceSummary = computeCompletionStats(allConnectedReminders, {
    nowMs: remNowMs,
    missedWindowMinutes: connectedPrefs.missedWindowMinutes,
  });

  // Load owner care profile when connected
  useEffect(() => {
    if (!isActive || !ownerId || (!perms.viewBasicInfo && !perms.viewEmergencyContact && !perms.editProfile)) {
      setOwnerProfile(null);
      return;
    }

    let mounted = true;
    Promise.all([
      getPatientById(ownerId).catch(() => null),
      getUserProfile(ownerId).catch(() => null),
    ]).then(([careDoc, userDoc]) => {
      if (!mounted) return;
      const merged = {
        fullName: careDoc?.fullName || userDoc?.fullName || connection?.ownerName || 'Connected User',
        email: careDoc?.email || userDoc?.email || connection?.ownerEmail || '',
        phoneNumber: careDoc?.phoneNumber || userDoc?.phoneNumber || '',
        dateOfBirth: careDoc?.dateOfBirth || userDoc?.dateOfBirth || '',
        address: careDoc?.address || userDoc?.address || '',
        profileImage: careDoc?.profileImage || userDoc?.profileImage || '',
        profileTag: userDoc?.profileTag || userDoc?.role || connection?.ownerTag || 'patient',
        emergencyContact: careDoc?.emergencyContact || {
          name: userDoc?.emergencyContact || '',
          phoneNumber: '',
          relationship: '',
        },
        hasCareDoc: Boolean(careDoc),
      };
      setOwnerProfile(merged);
      setProfileForm({
        phoneNumber: merged.phoneNumber,
        address: merged.address,
        emergencyName: merged.emergencyContact?.name || '',
        emergencyPhone: merged.emergencyContact?.phoneNumber || '',
        emergencyRelationship: merged.emergencyContact?.relationship || '',
      });
    });

    return () => {
      mounted = false;
    };
  }, [
    isActive,
    ownerId,
    perms.viewBasicInfo,
    perms.viewEmergencyContact,
    perms.editProfile,
    connection?.ownerName,
    connection?.ownerEmail,
    connection?.ownerTag,
  ]);

  // Live subscription to medicines & schedules ONLY when viewMedicines/viewMedicineSchedules/editMedicines is granted
  useEffect(() => {
    if (
      !isActive ||
      !ownerId ||
      (!perms.viewMedicines && !perms.viewMedicineSchedules && !perms.editMedicines)
    ) {
      setMedicines([]);
      setSchedules([]);
      return undefined;
    }

    const unsubMeds = subscribeToPatientMedicines(ownerId, setMedicines, () => {});
    const unsubSch =
      perms.viewMedicineSchedules || perms.viewMedicines || perms.editMedicines
        ? subscribeToPatientSchedules(ownerId, setSchedules, () => {})
        : () => {};
    return () => {
      unsubMeds();
      unsubSch();
    };
  }, [isActive, ownerId, perms.viewMedicines, perms.viewMedicineSchedules, perms.editMedicines]);

  // Load reminder/audit history ONLY when viewReminderHistory is granted
  useEffect(() => {
    if (!isActive || !ownerId || !perms.viewReminderHistory) {
      setAuditLogs([]);
      return;
    }
    fetchAuditLogsForPatient(ownerId)
      .then(setAuditLogs)
      .catch(() => setAuditLogs([]));
  }, [isActive, ownerId, perms.viewReminderHistory, medicines.length, schedules.length]);

  const handleSaveMedicine = async (values) => {
    setErrorMessage('');
    setStatusMessage('');
    setSaving(true);
    try {
      if (editingMedicine) {
        await updateMedicineRecord({
          existingMedicine: editingMedicine,
          formValues: values,
          updatedBy: firebaseUser.uid,
          canManagePrescriptions: perms.managePrescriptions,
        });
        setEditingMedicine(null);
        setStatusMessage(`Updated ${values.medicineName}.`);
      } else {
        const created = await createMedicineRecord({
          formValues: { ...values, patientId: ownerId },
          pharmacistId: firebaseUser.uid,
          createdBy: firebaseUser.uid,
          canManagePrescriptions: perms.managePrescriptions,
        });
        if (values.administrationTimes?.length > 0) {
          await createMedicineSchedule({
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
            existingSchedules: [],
            createdBy: firebaseUser.uid,
          });
        }
        setShowAddMedicine(false);
        setStatusMessage(`Added ${values.medicineName} to ${connection.ownerName}'s care plan.`);
      }
    } catch (err) {
      setErrorMessage(err.message || 'Unable to save medicine record.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSchedule = async (values) => {
    if (!schedulingMedicine) return;
    setErrorMessage('');
    setSaving(true);
    try {
      await createMedicineSchedule({
        medicine: schedulingMedicine,
        formValues: values,
        existingSchedules: schedules.filter(
          (s) => s.medicineId === (schedulingMedicine.docId || schedulingMedicine.medicineId)
        ),
        createdBy: firebaseUser.uid,
      });
      setSchedulingMedicine(null);
      setStatusMessage(`Added reminder schedule for ${schedulingMedicine.medicineName}.`);
    } catch (err) {
      setErrorMessage(err.message || 'Could not add medicine schedule.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusAction = async (med, status) => {
    setErrorMessage('');
    setSaving(true);
    try {
      await updateMedicineStatus({
        existingMedicine: med,
        status,
        reason: `Updated by connected user`,
        updatedBy: firebaseUser.uid,
      });
      setStatusMessage(`${med.medicineName} marked as ${status}.`);
    } catch (err) {
      setErrorMessage(err.message || 'Could not update medicine status.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveConnectedProfile = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSaving(true);
    try {
      await updateConnectedCareProfile({
        ownerId,
        updates: {
          phoneNumber: profileForm.phoneNumber.trim(),
          address: profileForm.address.trim(),
          emergencyContact: {
            name: profileForm.emergencyName.trim(),
            phoneNumber: profileForm.emergencyPhone.trim(),
            relationship: profileForm.emergencyRelationship.trim(),
          },
        },
      });
      setOwnerProfile((prev) => ({
        ...prev,
        phoneNumber: profileForm.phoneNumber.trim(),
        address: profileForm.address.trim(),
        emergencyContact: {
          name: profileForm.emergencyName.trim(),
          phoneNumber: profileForm.emergencyPhone.trim(),
          relationship: profileForm.emergencyRelationship.trim(),
        },
      }));
      setShowEditProfile(false);
      setStatusMessage('Updated care profile details.');
    } catch (err) {
      setErrorMessage(err.message || 'Unable to update care profile.');
    } finally {
      setSaving(false);
    }
  };

  if (connLoading) {
    return <LoadingScreen message="Checking granted permissions..." />;
  }

  if (!connection || !isActive) {
    return (
      <div className="container" style={{ maxWidth: '720px' }}>
        <div className="card">
          <div className="card-top">
            <div>
              <h1 className="page-title" style={{ fontSize: '1.4rem' }}>
                Access Not Active
              </h1>
              <p className="card-subtitle">
                You do not currently have an active connection to this user&apos;s workspace.
              </p>
            </div>
            <Lock size={24} color="#b91c1c" />
          </div>
          <AlertBanner type="warning">
            {connection?.accessStatus === 'pending'
              ? 'Your connection request is still waiting for approval.'
              : 'This connection was revoked, declined, or does not exist.'}
          </AlertBanner>
          <div className="card-footer">
            <Link to="/connections" className="btn btn-primary">
              <ArrowLeft size={16} />
              <span>Back to Connections</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <div className="flex-row mb-1">
            <Link to="/connections" className="btn btn-ghost btn-sm">
              <ArrowLeft size={15} />
              <span>Connections</span>
            </Link>
            <span className="badge badge-info">
              {getProfileTagLabel(ownerProfile?.profileTag || connection.ownerTag)}
            </span>
            {connection.relationship && (
              <span className="badge badge-neutral">{connection.relationship}</span>
            )}
          </div>
          <h1 className="page-title">
            {ownerProfile?.fullName || connection.ownerName || 'Connected Workspace'}
          </h1>
          <p className="page-subtitle">
            Live permission-controlled view — only actions granted by this user are enabled.
          </p>
        </div>

        <div className="flex-row">
          {perms.sendMessages && (
            <Link to={`/messages?user=${ownerId}`} className="btn btn-secondary">
              <MessageSquare size={16} />
              <span>Message</span>
            </Link>
          )}
          {perms.editProfile && ownerProfile?.hasCareDoc && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowEditProfile(true)}
            >
              <Edit3 size={16} />
              <span>Edit Profile</span>
            </button>
          )}
          {perms.editMedicines && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingMedicine(null);
                setShowAddMedicine(true);
              }}
            >
              <Plus size={16} />
              <span>Add Medicine</span>
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="mb-2">
          <AlertBanner type="danger">{errorMessage}</AlertBanner>
        </div>
      )}
      {statusMessage && (
        <div className="mb-2">
          <AlertBanner type="success">{statusMessage}</AlertBanner>
        </div>
      )}

      {/* Live Granted Permissions Banner */}
      <div className="card mb-2">
        <div className="card-top" style={{ marginBottom: '0.65rem' }}>
          <div className="flex-row">
            <ShieldCheck size={20} color="#0f766e" />
            <h2 className="card-title" style={{ margin: 0 }}>
              Permissions Granted to You
            </h2>
          </div>
          <span className="badge badge-success">Active Connection</span>
        </div>
        <PermissionMatrix permissions={perms} showDenied />
      </div>

      {/* Profile & Emergency Info */}
      <div className="dashboard-grid mb-2">
        <div className="card">
          <div className="card-top">
            <h2 className="card-title">Basic Profile Information</h2>
            <User size={20} color="#0f766e" />
          </div>
          {perms.viewBasicInfo ? (
            <ul className="info-list">
              <li className="info-row">
                <span className="info-key">Full Name</span>
                <span className="info-val">{ownerProfile?.fullName || connection.ownerName}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Phone Number</span>
                <span className="info-val">{ownerProfile?.phoneNumber || 'Not provided'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Email</span>
                <span className="info-val">{ownerProfile?.email || 'Not provided'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Date of Birth</span>
                <span className="info-val">{ownerProfile?.dateOfBirth || 'Not provided'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Address</span>
                <span className="info-val">{ownerProfile?.address || 'Not provided'}</span>
              </li>
            </ul>
          ) : (
            <div className="section-subcard text-muted text-sm flex-row">
              <Lock size={16} />
              <span>Basic profile details are currently denied by this user.</span>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-top">
            <h2 className="card-title">Emergency Contacts</h2>
            <ShieldCheck size={20} color="#0f766e" />
          </div>
          {perms.viewEmergencyContact ? (
            authorizedEmergencyContacts.length > 0 ? (
              <div className="form-stack" style={{ gap: '0.65rem' }}>
                {authorizedEmergencyContacts.map((c) => (
                  <div
                    key={c.contactId}
                    style={{
                      padding: '0.75rem 0.85rem',
                      borderRadius: '14px',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--surface-muted)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.65rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div className="flex-row" style={{ gap: '0.45rem' }}>
                        <strong>{c.fullName}</strong>
                        <span
                          className={`badge ${
                            c.priority === 'primary' ? 'badge-danger' : 'badge-neutral'
                          }`}
                        >
                          {c.priority}
                        </span>
                      </div>
                      <div className="text-muted text-sm">
                        {c.relationship || 'Emergency Contact'} · {formatPhoneDisplay(c.phoneNumber)}
                      </div>
                    </div>
                    <div className="flex-row" style={{ gap: '0.4rem' }}>
                      {buildTelHref(c.phoneNumber) && (
                        <a
                          href={buildTelHref(c.phoneNumber)}
                          className="btn btn-danger btn-xs"
                          aria-label={`Call ${c.fullName}`}
                        >
                          <PhoneCall size={13} />
                          <span>Call</span>
                        </a>
                      )}
                      {buildSmsHref(c.phoneNumber) && (
                        <a
                          href={buildSmsHref(c.phoneNumber)}
                          className="btn btn-secondary btn-xs"
                          aria-label={`SMS ${c.fullName}`}
                        >
                          <MessageSquare size={13} />
                          <span>SMS</span>
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <ul className="info-list">
                <li className="info-row">
                  <span className="info-key">Contact Name</span>
                  <span className="info-val">
                    {ownerProfile?.emergencyContact?.name || 'Not provided'}
                  </span>
                </li>
                <li className="info-row">
                  <span className="info-key">Contact Phone</span>
                  <span className="info-val">
                    {ownerProfile?.emergencyContact?.phoneNumber || 'Not provided'}
                  </span>
                </li>
                <li className="info-row">
                  <span className="info-key">Relationship</span>
                  <span className="info-val">
                    {ownerProfile?.emergencyContact?.relationship || 'Not provided'}
                  </span>
                </li>
              </ul>
            )
          ) : (
            <div className="section-subcard text-muted text-sm flex-row">
              <Lock size={16} />
              <span>Emergency contact visibility is currently denied by this user.</span>
            </div>
          )}
        </div>
      </div>

      {/* Medicines & Schedules */}
      <div className="card mb-2">
        <div className="card-top">
          <div>
            <h2 className="card-title">Medicines &amp; Schedules ({medicines.length})</h2>
            <p className="card-subtitle">
              {perms.editMedicines
                ? perms.managePrescriptions
                  ? 'You can view and edit medicine records, schedules, and prescriptions.'
                  : 'You can edit medicines and schedules. Prescription fields remain protected.'
                : 'Read-only access to medicine schedules.'}
            </p>
          </div>
          <Pill size={22} color="#0f766e" />
        </div>

        {!perms.viewMedicines && !perms.editMedicines ? (
          <div className="section-subcard text-muted text-sm flex-row">
            <Lock size={16} />
            <span>Medicine schedule access is currently denied by this user.</span>
          </div>
        ) : medicines.length === 0 ? (
          <div className="section-subcard text-muted text-sm">
            No medicines recorded for this profile yet.
          </div>
        ) : (
          <div className="form-stack">
            {medicines.map((med) => {
              const medId = med.docId || med.medicineId;
              const medSchedules = schedules.filter((s) => s.medicineId === medId);
              return (
                <div key={medId} className="section-subcard form-stack">
                  <div className="flex-between">
                    <div>
                      <div className="flex-row">
                        <Link
                          to={`/medicines/${medId}`}
                          style={{ fontWeight: 700, fontSize: '1.02rem' }}
                        >
                          {med.medicineName} ({med.strength})
                        </Link>
                        <StatusBadge status={med.status} />
                      </div>
                      <div className="text-muted text-sm mt-1">
                        {med.dosageInstructions} · {med.frequency} · {med.administrationRoute}
                      </div>
                    </div>

                    <div className="flex-row">
                      <Link to={`/medicines/${medId}`} className="btn btn-secondary btn-sm">
                        Details
                      </Link>
                      {perms.editMedicines && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setEditingMedicine(med);
                              setShowAddMedicine(true);
                            }}
                          >
                            Edit
                          </button>
                          {med.status === 'active' && (
                            <>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setSchedulingMedicine(med)}
                              >
                                <CalendarClock size={14} />
                                <span>+ Schedule</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => handleStatusAction(med, 'completed')}
                                disabled={saving}
                              >
                                <CheckCircle2 size={14} />
                                <span>Complete</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger-outline btn-sm"
                                onClick={() => handleStatusAction(med, 'discontinued')}
                                disabled={saving}
                              >
                                <XCircle size={14} />
                                <span>Discontinue</span>
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {medSchedules.length > 0 && (
                    <div className="flex-row">
                      {medSchedules.map((sch) => (
                        <span key={sch.docId || sch.scheduleId} className="time-chip">
                          {(sch.scheduledTimes || []).map(formatTime12Hour).join(', ')} · {sch.status}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Medicine Reminders (Permission-Gated) */}
      <div className="card mb-2">
        <div className="card-top">
          <div>
            <h2 className="card-title">
              Today&apos;s Medicine Reminders ({connectedReminders.stats.taken}/
              {connectedReminders.stats.total} Taken)
            </h2>
            <p className="card-subtitle">
              {perms.recordReminders
                ? 'You have explicit permission to record Taken, Skipped, or Snooze on this user’s behalf.'
                : 'Read-only reminder monitoring — confirming Taken/Skipped requires separate Record Reminders permission.'}
            </p>
          </div>
          <CalendarClock size={22} color="#0f766e" />
        </div>

        {!canViewReminders ? (
          <div className="section-subcard text-muted text-sm flex-row">
            <Lock size={16} />
            <span>Reminder status access is currently denied by this user.</span>
          </div>
        ) : connectedReminders.stats.total === 0 ? (
          <div className="section-subcard text-muted text-sm">
            No reminders scheduled for today.
          </div>
        ) : (
          <div className="form-stack">
            {[
              ...connectedReminders.overdue,
              ...connectedReminders.dueNow,
              ...connectedReminders.upcoming,
              ...connectedReminders.completed,
            ].map((rem) => (
              <ReminderCard
                key={rem.docId || rem.reminderId}
                reminder={rem}
                medicine={connectedMedMap[rem.medicineId]}
                schedule={connectedSchMap[rem.scheduleId]}
                preferences={connectedPrefs}
                nowMs={remNowMs}
                canRecord={perms.recordReminders}
                busy={busyReminderIds.has(rem.docId || rem.reminderId)}
                onTaken={async (r) => {
                  try {
                    await handleConnectedTaken(r);
                    setStatusMessage('Confirmed reminder as Taken.');
                  } catch (e) {
                    setErrorMessage(e.message || 'Unable to confirm reminder.');
                  }
                }}
                onSkipped={async (r, reason) => {
                  try {
                    await handleConnectedSkipped(r, reason);
                    setStatusMessage('Recorded reminder as Skipped.');
                  } catch (e) {
                    setErrorMessage(e.message || 'Unable to mark reminder Skipped.');
                  }
                }}
                onSnooze={async (r, mins) => {
                  try {
                    await handleConnectedSnooze(r, mins);
                    setStatusMessage(`Snoozed reminder for ${mins} minutes.`);
                  } catch (e) {
                    setErrorMessage(e.message || 'Unable to snooze reminder.');
                  }
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Adherence & History Quick Card (when granted viewAdherenceStats or viewReminderHistory) */}
      {(perms.viewAdherenceStats || perms.viewReminderHistory) && (
        <div className="card mb-2">
          <div className="card-top">
            <div>
              <h2 className="card-title">Adherence &amp; Tracking Overview</h2>
              <p className="card-subtitle">
                Real-time completion statistics calculated from recorded reminder history.
              </p>
            </div>
            <div className="flex-row">
              {(perms.viewRefillInfo || perms.manageRefills) && (
                <Link to={`/refills?ownerId=${ownerId}`} className="btn btn-secondary btn-sm">
                  Refill Inventory
                </Link>
              )}
              <Link to={`/reports?ownerId=${ownerId}`} className="btn btn-secondary btn-sm">
                Analytics Report
              </Link>
              <Link to={`/history?ownerId=${ownerId}`} className="btn btn-primary btn-sm">
                Full History
              </Link>
            </div>
          </div>
          {perms.viewAdherenceStats ? (
            <div className="stats-grid" style={{ marginBottom: 0 }}>
              <div className="stat-card">
                <div>
                  <div className="stat-label">Completion %</div>
                  <div className="stat-value">
                    {adherenceSummary.completionPercent === null
                      ? '—'
                      : `${adherenceSummary.completionPercent}%`}
                  </div>
                </div>
              </div>
              <div className="stat-card">
                <div>
                  <div className="stat-label">Taken</div>
                  <div className="stat-value">{adherenceSummary.taken}</div>
                </div>
              </div>
              <div className="stat-card">
                <div>
                  <div className="stat-label">Skipped</div>
                  <div className="stat-value">{adherenceSummary.skipped}</div>
                </div>
              </div>
              <div className="stat-card">
                <div>
                  <div className="stat-label">Missed</div>
                  <div className="stat-value">{adherenceSummary.missed}</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="section-subcard text-muted text-sm flex-row">
              <Lock size={15} />
              <span>
                Adherence statistics are hidden — open the History page to review permitted daily
                records.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Reminder & Audit History */}
      <div className="card">
        <div className="card-top">
          <div>
            <h2 className="card-title">Reminder &amp; Medicine History</h2>
            <p className="card-subtitle">Immutable timeline of medicine and schedule changes.</p>
          </div>
          <History size={22} color="#0f766e" />
        </div>

        {!perms.viewReminderHistory ? (
          <div className="section-subcard text-muted text-sm flex-row">
            <Lock size={16} />
            <span>Reminder history access is currently denied by this user.</span>
          </div>
        ) : auditLogs.length === 0 ? (
          <div className="section-subcard text-muted text-sm">
            No reminder or medicine activity recorded yet.
          </div>
        ) : (
          <div className="form-stack">
            {auditLogs.slice(0, 15).map((log) => (
              <div key={log.id || log.logId} className="section-subcard flex-between">
                <div>
                  <strong>{AUDIT_ACTION_LABELS[log.actionType] || log.actionType}</strong>
                  <div className="text-muted text-sm">{log.summary}</div>
                </div>
                <span className="text-muted text-sm">{formatDateValue(log.timestamp, true)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Medicine Modal */}
      <Modal
        open={showAddMedicine && perms.editMedicines}
        title={editingMedicine ? `Edit ${editingMedicine.medicineName}` : 'Add Medicine'}
        onClose={() => {
          if (!saving) {
            setShowAddMedicine(false);
            setEditingMedicine(null);
          }
        }}
        wide
      >
        <MedicineForm
          initialMedicine={editingMedicine}
          preselectedPatientId={ownerId}
          fixedOwnerLabel={ownerProfile?.fullName || connection.ownerName}
          canManagePrescriptions={perms.managePrescriptions}
          submitting={saving}
          onSubmit={handleSaveMedicine}
          onCancel={() => {
            setShowAddMedicine(false);
            setEditingMedicine(null);
          }}
        />
      </Modal>

      {/* Add Schedule Modal */}
      <Modal
        open={Boolean(schedulingMedicine) && perms.editMedicines}
        title={`Add Schedule · ${schedulingMedicine?.medicineName || ''}`}
        onClose={() => !saving && setSchedulingMedicine(null)}
        wide
      >
        {schedulingMedicine && (
          <MedicineScheduleForm
            medicine={schedulingMedicine}
            submitting={saving}
            onSubmit={handleCreateSchedule}
            onCancel={() => setSchedulingMedicine(null)}
          />
        )}
      </Modal>

      {/* Edit Care Profile Modal */}
      <Modal
        open={showEditProfile && perms.editProfile}
        title="Edit Care Profile"
        onClose={() => !saving && setShowEditProfile(false)}
      >
        <form className="form-stack" onSubmit={handleSaveConnectedProfile}>
          <div className="form-field">
            <label className="form-label" htmlFor="conn-phone">
              Phone Number
            </label>
            <input
              id="conn-phone"
              className="input"
              value={profileForm.phoneNumber}
              onChange={(e) => setProfileForm((p) => ({ ...p, phoneNumber: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="conn-address">
              Residential Address
            </label>
            <input
              id="conn-address"
              className="input"
              value={profileForm.address}
              onChange={(e) => setProfileForm((p) => ({ ...p, address: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="conn-ec-name">
              Emergency Contact Name
            </label>
            <input
              id="conn-ec-name"
              className="input"
              value={profileForm.emergencyName}
              onChange={(e) => setProfileForm((p) => ({ ...p, emergencyName: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="conn-ec-phone">
              Emergency Contact Phone
            </label>
            <input
              id="conn-ec-phone"
              className="input"
              value={profileForm.emergencyPhone}
              onChange={(e) => setProfileForm((p) => ({ ...p, emergencyPhone: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="conn-ec-rel">
              Emergency Contact Relationship
            </label>
            <input
              id="conn-ec-rel"
              className="input"
              value={profileForm.emergencyRelationship}
              onChange={(e) =>
                setProfileForm((p) => ({ ...p, emergencyRelationship: e.target.value }))
              }
            />
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowEditProfile(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
