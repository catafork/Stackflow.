import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  MessageSquare,
  Package,
  Pill,
  Plus,
  ShieldCheck,
  Stethoscope,
  Tag,
  User,
  Users,
} from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PermissionMatrix } from '../../components/connections/PermissionMatrix';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useReminders } from '../../hooks/useReminders';
import { subscribeToPatientMedicines } from '../../services/medicineService';
import { subscribeToPatientSchedules } from '../../services/medicineScheduleService';
import {
  generateCareInviteCode,
  getActiveCareInvites,
  updateUserProfile,
} from '../../services/userService';
import {
  buildUpcomingScheduleList,
  formatTime12Hour,
} from '../../utils/medicineValidation';
import {
  calculateProfileCompleteness,
  getProfileTagLabel,
  PROFILE_TAGS,
} from '../../utils/validation';

const TAG_ICONS = {
  patient: ShieldCheck,
  family_member: Users,
  pharmacist: Stethoscope,
};

export function UnifiedDashboard() {
  const { firebaseUser, userProfile, setUserProfile } = useAuth();
  const {
    pendingIncoming,
    activeIncoming,
    activeOutgoing,
    loading: connectionsLoading,
  } = useConnections();

  const { categorized: todayReminders } = useReminders({
    targetUserId: firebaseUser?.uid || null,
    canView: Boolean(firebaseUser?.uid),
    canSync: Boolean(firebaseUser?.uid),
    canRecord: Boolean(firebaseUser?.uid),
  });

  const [medicines, setMedicines] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [invites, setInvites] = useState([]);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [updatingTag, setUpdatingTag] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedCode, setCopiedCode] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const currentTag = userProfile?.profileTag || userProfile?.role || 'patient';

  useEffect(() => {
    if (!firebaseUser?.uid) return undefined;

    const unsubMeds = subscribeToPatientMedicines(firebaseUser.uid, setMedicines, () => {});
    const unsubSch = subscribeToPatientSchedules(firebaseUser.uid, setSchedules, () => {});
    getActiveCareInvites(firebaseUser.uid)
      .then(setInvites)
      .catch(() => {});

    return () => {
      unsubMeds();
      unsubSch();
    };
  }, [firebaseUser?.uid]);

  const activeMedicines = useMemo(
    () => medicines.filter((m) => m.status === 'active'),
    [medicines]
  );

  const upcomingSchedules = useMemo(() => {
    const medMap = {};
    for (const m of medicines) {
      medMap[m.docId || m.medicineId] = m;
    }
    return buildUpcomingScheduleList(schedules, medMap, {});
  }, [medicines, schedules]);

  const completeness = useMemo(
    () => calculateProfileCompleteness(userProfile),
    [userProfile]
  );

  const handleTagSwitch = async (nextTag) => {
    if (nextTag === currentTag || updatingTag) return;
    setError('');
    setNotice('');
    setUpdatingTag(true);
    try {
      const saved = await updateUserProfile(firebaseUser.uid, { profileTag: nextTag });
      setUserProfile((prev) => (prev ? { ...prev, ...saved } : prev));
      setNotice(
        `Profile tag updated to "${getProfileTagLabel(nextTag)}". Tags are editable display labels and never restrict your permissions.`
      );
    } catch (err) {
      setError(err.message || 'Could not update your profile tag.');
    } finally {
      setUpdatingTag(false);
    }
  };

  const handleGenerateInvite = async () => {
    setError('');
    setNotice('');
    setGeneratingCode(true);
    try {
      const created = await generateCareInviteCode(
        firebaseUser.uid,
        userProfile?.fullName || firebaseUser.displayName || 'Medi Alarm User',
        currentTag
      );
      setInvites((prev) => [created, ...prev]);
      setNotice(`Invite code ${created.inviteCode} generated! Share it so someone can request access.`);
    } catch (err) {
      setError(err.message || 'Could not generate invite code.');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleCopy = async (text, target) => {
    try {
      await navigator.clipboard.writeText(text);
      if (target === 'uid') {
        setCopiedId(true);
        setTimeout(() => setCopiedId(false), 2000);
      } else {
        setCopiedCode(text);
        setTimeout(() => setCopiedCode(''), 2000);
      }
    } catch {
      setNotice(`Copied value: ${text}`);
    }
  };

  const initials = (userProfile?.fullName || firebaseUser?.email || 'U')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="container">
      {/* Hero Banner */}
      <section className="hero-banner mb-2">
        <div className="hero-banner-content">
          {userProfile?.profileImage ? (
            <img src={userProfile.profileImage} alt={userProfile.fullName} className="avatar" />
          ) : (
            <div className="avatar">{initials}</div>
          )}
          <div>
            <div className="flex-row" style={{ gap: '0.5rem' }}>
              <h1 style={{ margin: 0, fontSize: '1.5rem' }}>
                Welcome, {userProfile?.fullName || 'Medi Alarm User'}
              </h1>
              <span className="badge badge-info">{getProfileTagLabel(currentTag)}</span>
            </div>
            <p className="text-muted text-sm" style={{ margin: '0.25rem 0 0' }}>
              Manage your medicines, share invite codes, and control exact permissions for everyone
              you connect with.
            </p>
          </div>
        </div>

        <div className="flex-row">
          <Link to="/refills" className="btn btn-secondary">
            <Package size={16} />
            <span>Refills</span>
          </Link>
          <Link to="/reports" className="btn btn-secondary">
            <BarChart3 size={16} />
            <span>Reports</span>
          </Link>
          <Link to="/messages" className="btn btn-secondary">
            <MessageSquare size={16} />
            <span>Messages</span>
          </Link>
          <Link to="/reminders" className="btn btn-secondary">
            <Bell size={16} />
            <span>
              Reminders
              {todayReminders.stats.dueCount > 0
                ? ` (${todayReminders.stats.dueCount} due)`
                : ''}
            </span>
          </Link>
          <Link to="/medicines/new" className="btn btn-primary">
            <Plus size={16} />
            <span>Add Medicine</span>
          </Link>
        </div>
      </section>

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

      {pendingIncoming.length > 0 && (
        <div className="mb-2">
          <AlertBanner type="warning">
            <div className="flex-between" style={{ width: '100%' }}>
              <span>
                You have <strong>{pendingIncoming.length}</strong> pending connection request
                {pendingIncoming.length > 1 ? 's' : ''} awaiting your approval and permission
                selection.
              </span>
              <Link to="/connections" className="btn btn-primary btn-sm">
                Review Requests
              </Link>
            </div>
          </AlertBanner>
        </div>
      )}

      {/* Summary Stats */}
      <div className="stats-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">My Active Medicines</div>
            <div className="stat-value">{activeMedicines.length}</div>
          </div>
          <Pill size={24} color="#0f766e" />
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">Today&apos;s Taken / Total</div>
            <div className="stat-value">
              {todayReminders.stats.taken} / {todayReminders.stats.total}
            </div>
          </div>
          <CalendarClock size={24} color="#0f766e" />
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">People With Access to Me</div>
            <div className="stat-value">{activeIncoming.length}</div>
          </div>
          <ShieldCheck size={24} color="#0f766e" />
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">Connected Care Profiles</div>
            <div className="stat-value">{activeOutgoing.length}</div>
          </div>
          <Users size={24} color="#0f766e" />
        </div>
      </div>

      {/* Main Balanced 2-Column Grid */}
      <div className="dashboard-grid">
        {/* Card 1: My Medicines & Upcoming Reminders */}
        <article className="card">
          <div className="card-top">
            <div>
              <h2 className="card-title">My Medicines &amp; Schedules</h2>
              <p className="card-subtitle">Live overview of your active prescriptions and times</p>
            </div>
            <Pill size={22} color="#0f766e" />
          </div>

          <div className="card-body form-stack">
            {activeMedicines.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                No active medicines yet. Add your first medicine record to start tracking daily
                schedules.
              </div>
            ) : (
              activeMedicines.slice(0, 4).map((med) => {
                const medId = med.docId || med.medicineId;
                const medTimes = upcomingSchedules
                  .filter((u) => u.medicineId === medId)
                  .map((u) => formatTime12Hour(u.scheduledTime));
                return (
                  <div key={medId} className="section-subcard flex-between">
                    <div>
                      <Link to={`/medicines/${medId}`} style={{ fontWeight: 700 }}>
                        {med.medicineName} ({med.strength})
                      </Link>
                      <div className="text-muted text-sm">
                        {med.dosageInstructions} · {med.frequency}
                      </div>
                      {medTimes.length > 0 && (
                        <div className="flex-row mt-1">
                          {medTimes.slice(0, 4).map((t, idx) => (
                            <span key={idx} className="time-chip">
                              <Bell size={11} /> {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <StatusBadge status={med.status} />
                  </div>
                );
              })
            )}
          </div>

          <div className="card-footer">
            <Link to="/reminders" className="btn btn-secondary btn-sm">
              <Bell size={15} />
              <span>Today&apos;s Reminders</span>
            </Link>
            <Link to="/medicines" className="btn btn-ghost btn-sm">
              All Medicines
            </Link>
            <Link to="/medicines/new" className="btn btn-primary btn-sm">
              <Plus size={15} />
              <span>Add Medicine</span>
            </Link>
          </div>
        </article>

        {/* Card 2: Access Control & Invite Codes */}
        <article className="card">
          <div className="card-top">
            <div>
              <h2 className="card-title">Share Access With an Invite Code</h2>
              <p className="card-subtitle">
                You choose who connects and exactly which permissions they receive
              </p>
            </div>
            <KeyRound size={22} color="#0f766e" />
          </div>

          <div className="card-body form-stack">
            {invites.length > 0 ? (
              <div className="section-subcard flex-between">
                <div>
                  <div className="text-muted text-sm">Active Invite Code</div>
                  <div className="code-copy-row mt-1">
                    <span className="code-copy-value">{invites[0].inviteCode}</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleCopy(invites[0].inviteCode, 'invite')}
                    >
                      {copiedCode === invites[0].inviteCode ? (
                        <Check size={14} />
                      ) : (
                        <Copy size={14} />
                      )}
                      <span>{copiedCode === invites[0].inviteCode ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
                <span className="badge badge-success">Active</span>
              </div>
            ) : (
              <div className="section-subcard text-muted text-sm">
                Generate a temporary 8-character invite code so a family member, caregiver, or
                pharmacist can request access to your data.
              </div>
            )}

            <div className="section-subcard flex-between">
              <span className="text-sm">
                <strong>{activeIncoming.length}</strong> connected user
                {activeIncoming.length === 1 ? '' : 's'} currently have access to your data
              </span>
              {pendingIncoming.length > 0 && (
                <span className="badge badge-warning">{pendingIncoming.length} Pending</span>
              )}
            </div>
          </div>

          <div className="card-footer">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleGenerateInvite}
              disabled={generatingCode}
            >
              <KeyRound size={15} />
              <span>{generatingCode ? 'Generating...' : 'Generate Code'}</span>
            </button>
            <Link to="/connections" className="btn btn-primary btn-sm">
              Manage Permissions
            </Link>
          </div>
        </article>

        {/* Card 3: Connected Care Profiles */}
        <article className="card">
          <div className="card-top">
            <div>
              <h2 className="card-title">Connected Care Profiles</h2>
              <p className="card-subtitle">
                People who approved your connection and granted you access
              </p>
            </div>
            <Users size={22} color="#0f766e" />
          </div>

          <div className="card-body form-stack">
            {connectionsLoading ? (
              <div className="text-muted text-sm">Loading connected profiles...</div>
            ) : activeOutgoing.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                You aren&apos;t connected to anyone else&apos;s workspace yet. Enter their invite
                code on the Connections page to request access.
              </div>
            ) : (
              activeOutgoing.slice(0, 3).map((conn) => {
                const ownerId = conn.ownerId || conn.patientId;
                return (
                  <div key={conn.id || conn.accessId} className="section-subcard form-stack">
                    <div className="flex-between">
                      <div>
                        <strong>{conn.ownerName || 'Connected User'}</strong>
                        <span className="badge badge-info" style={{ marginLeft: '0.45rem' }}>
                          {getProfileTagLabel(conn.ownerTag)}
                        </span>
                      </div>
                      <Link to={`/connected/${ownerId}`} className="btn btn-primary btn-sm">
                        <ExternalLink size={14} />
                        <span>Open</span>
                      </Link>
                    </div>
                    <PermissionMatrix permissions={conn.permissions} showDenied={false} />
                  </div>
                );
              })
            )}
          </div>

          <div className="card-footer">
            <Link to="/connections" className="btn btn-secondary btn-sm">
              Connect With Invite Code
            </Link>
          </div>
        </article>

        {/* Card 4: Editable Profile Tag & Account Summary */}
        <article className="card">
          <div className="card-top">
            <div>
              <h2 className="card-title">My Profile &amp; Editable Tag</h2>
              <p className="card-subtitle">
                Switch your profile label anytime — tags never restrict app capabilities
              </p>
            </div>
            <Tag size={22} color="#0f766e" />
          </div>

          <div className="card-body form-stack">
            <div>
              <div className="form-label mb-1">Profile Tag (Display Label Only)</div>
              <div className="tag-pill-group" role="group" aria-label="Switch profile tag">
                {PROFILE_TAGS.map((tag) => {
                  const Icon = TAG_ICONS[tag.value];
                  const active = currentTag === tag.value;
                  return (
                    <button
                      key={tag.value}
                      type="button"
                      className={`tag-pill-btn ${active ? 'active' : ''}`}
                      disabled={updatingTag}
                      aria-pressed={active}
                      onClick={() => handleTagSwitch(tag.value)}
                    >
                      <Icon size={15} />
                      <span>{tag.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex-between text-sm mb-1">
                <span>Profile Completeness</span>
                <strong>{completeness.percent}%</strong>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${completeness.percent}%` }} />
              </div>
            </div>

            <ul className="info-list">
              <li className="info-row">
                <span className="info-key">Account ID</span>
                <span className="info-val">
                  <span className="code-copy-row">
                    <span className="code-copy-value" title={firebaseUser?.uid}>
                      {firebaseUser?.uid}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleCopy(firebaseUser?.uid, 'uid')}
                    >
                      {copiedId ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  </span>
                </span>
              </li>
              <li className="info-row">
                <span className="info-key">Phone</span>
                <span className="info-val">{userProfile?.phoneNumber || 'Not set'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Emergency Contact</span>
                <span className="info-val">{userProfile?.emergencyContact || 'Not set'}</span>
              </li>
            </ul>
          </div>

          <div className="card-footer">
            <Link to="/profile" className="btn btn-secondary btn-sm">
              <User size={15} />
              <span>Edit Profile</span>
            </Link>
            <Link to="/settings" className="btn btn-ghost btn-sm">
              Account Settings
            </Link>
          </div>
        </article>
      </div>
    </div>
  );
}
