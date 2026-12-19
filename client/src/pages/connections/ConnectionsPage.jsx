import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  FileText,
  KeyRound,
  Link2Off,
  MessageSquare,
  Pill,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PermissionMatrix } from '../../components/connections/PermissionMatrix';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { getLocalizedProfileTagLabel } from '../../i18n/translations';
import {
  approveConnectionRequest,
  leaveConnectionAsGrantee,
  requestConnectionWithInviteCode,
  revokeOrDeclineConnection,
  updateConnectionPermissions,
  upsertOwnerPermissionsForConnectedUser,
} from '../../services/connectionService';
import {
  deactivateCareInvite,
  generateCareInviteCode,
  getAllCareInvites,
} from '../../services/userService';
import { formatDateValue } from '../../utils/patientValidation';
import {
  DEFAULT_APPROVAL_PERMISSIONS,
  EMPTY_PERMISSIONS,
  getProfileTagLabel,
  sanitizePermissions,
} from '../../utils/validation';

const EXPIRY_OPTIONS = [
  { value: 24, label: '24 hours' },
  { value: 48, label: '48 hours' },
  { value: 168, label: '7 days' },
  { value: 720, label: '30 days' },
];

const USAGE_LIMIT_OPTIONS = [
  { value: 1, label: '1 person' },
  { value: 3, label: 'Up to 3' },
  { value: 5, label: 'Up to 5' },
  { value: 0, label: 'Unlimited' },
];

function getInitials(name = 'U') {
  return String(name)
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function PillSwitch({ checked, disabled, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`toggle-switch ${checked ? 'on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-thumb" />
    </button>
  );
}

export function ConnectionsPage() {
  const { firebaseUser, userProfile } = useAuth();
  const { t, language } = usePreferences();
  const {
    pendingIncoming,
    activeIncoming,
    pastIncoming,
    activeOutgoing,
    pendingOutgoing,
    pastOutgoing,
    loading: connectionsLoading,
    error: connectionsError,
  } = useConnections();

  const [invites, setInvites] = useState([]);
  const [showInviteOptions, setShowInviteOptions] = useState(false);
  const [inviteExpiryHours, setInviteExpiryHours] = useState(48);
  const [inviteMaxUses, setInviteMaxUses] = useState(3);
  const [generatingInvite, setGeneratingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState('');
  const [familySearch, setFamilySearch] = useState('');
  const debouncedFamilySearch = useDebouncedValue(familySearch, 300);
  const copyTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  const [enterCodeOpen, setEnterCodeOpen] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [relationshipInput, setRelationshipInput] = useState('');
  const [requesting, setRequesting] = useState(false);

  const [draftPermissions, setDraftPermissions] = useState({});
  const [expandedPendingId, setExpandedPendingId] = useState(null);
  const [fullPermsPersonUid, setFullPermsPersonUid] = useState('');
  const [optimisticPermsByUid, setOptimisticPermsByUid] = useState({});
  const [modalError, setModalError] = useState('');
  const [showPastHistory, setShowPastHistory] = useState(false);

  const [busyAccessId, setBusyAccessId] = useState('');
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!firebaseUser?.uid) return;
    getAllCareInvites(firebaseUser.uid)
      .then(setInvites)
      .catch(() => {});
  }, [firebaseUser?.uid]);

  const activeInvite = useMemo(
    () => invites.find((i) => i.computedStatus === 'active' || i.active) || null,
    [invites]
  );

  // Merge active incoming & outgoing connections by unique person (no duplicate cards!)
  const connectedPeople = useMemo(() => {
    const map = {};
    for (const conn of activeIncoming) {
      const uid = conn.granteeId || conn.familyMemberId;
      if (!uid) continue;
      map[uid] = {
        uid,
        name: conn.granteeName || 'Family Member',
        email: conn.granteeEmail || '',
        photo: conn.granteePhoto || '',
        tag: conn.granteeTag || 'family_member',
        relationship: conn.relationship || 'Family Member',
        incomingConn: conn,
        outgoingConn: null,
      };
    }
    for (const conn of activeOutgoing) {
      const uid = conn.ownerId || conn.patientId;
      if (!uid) continue;
      if (!map[uid]) {
        map[uid] = {
          uid,
          name: conn.ownerName || 'Family Member',
          email: conn.ownerEmail || '',
          photo: conn.ownerPhoto || '',
          tag: conn.ownerTag || 'patient',
          relationship: conn.relationship || 'Family Member',
          incomingConn: null,
          outgoingConn: conn,
        };
      } else {
        map[uid].outgoingConn = conn;
      }
    }
    return Object.values(map);
  }, [activeIncoming, activeOutgoing]);

  const filteredConnectedPeople = useMemo(() => {
    const q = debouncedFamilySearch.trim().toLowerCase();
    if (!q) return connectedPeople;
    return connectedPeople.filter((p) =>
      [p.name, p.email, p.relationship, getProfileTagLabel(p.tag)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [connectedPeople, debouncedFamilySearch]);

  const pastAll = useMemo(
    () => [
      ...pastIncoming.map((c) => ({ ...c, _direction: 'incoming' })),
      ...pastOutgoing.map((c) => ({ ...c, _direction: 'outgoing' })),
    ],
    [pastIncoming, pastOutgoing]
  );

  const handleGenerateInvite = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setGeneratingInvite(true);
    try {
      const created = await generateCareInviteCode(
        firebaseUser.uid,
        userProfile?.fullName || firebaseUser.displayName || 'Medi Reminder User',
        userProfile?.profileTag || userProfile?.role || 'patient',
        userProfile?.email || firebaseUser.email || '',
        {
          expiresInHours: inviteExpiryHours,
          maxUses: inviteMaxUses,
          ownerPhoto: userProfile?.profileImage || '',
        }
      );
      setInvites((prev) => [{ ...created, computedStatus: 'active' }, ...prev]);
      setStatusMessage(`New invitation code ${created.inviteCode} ready to share.`);
    } catch (err) {
      setErrorMessage(err.message || 'Could not generate invite code.');
    } finally {
      setGeneratingInvite(false);
    }
  };

  const handleDeactivateInvite = async (code) => {
    setErrorMessage('');
    try {
      await deactivateCareInvite(code);
      setInvites((prev) =>
        prev.map((i) =>
          i.inviteCode === code ? { ...i, active: false, computedStatus: 'revoked' } : i
        )
      );
      setStatusMessage(`Invite code ${code} disabled.`);
    } catch (err) {
      setErrorMessage(err.message || 'Could not disable invite code.');
    }
  };

  const handleCopyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      setStatusMessage(`Invite code: ${code}`);
    }
  };

  const handleShareCode = async (code) => {
    const text = `Connect with ${userProfile?.fullName || 'me'} on Medi Reminder using code: ${code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Medi Reminder Invite Code', text });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyCode(code);
  };

  const handleRequestConnection = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setStatusMessage('');
    setRequesting(true);
    try {
      const res = await requestConnectionWithInviteCode({
        inviteCode: inviteCodeInput,
        requesterUid: firebaseUser.uid,
        requesterProfile: userProfile,
        relationship: relationshipInput || 'Family Member',
      });
      setInviteCodeInput('');
      setRelationshipInput('');
      setEnterCodeOpen(false);
      setStatusMessage(res.message);
    } catch (err) {
      setErrorMessage(err.message || 'Unable to send connection request.');
    } finally {
      setRequesting(false);
    }
  };

  const getDraftForRequest = (accessId) =>
    draftPermissions[accessId] || {
      ...DEFAULT_APPROVAL_PERMISSIONS,
      viewMedicines: true,
      viewMedicineSchedules: true,
      viewReminderStatuses: true,
      viewReminderHistory: true,
      viewAdherenceStats: true,
      viewRefillInfo: true,
      editMedicines: true,
      receiveCareUpdates: true,
      sendMessages: true,
    };

  const handleApproveRequest = async (conn) => {
    const id = conn.id || conn.accessId;
    setErrorMessage('');
    setStatusMessage('');
    setBusyAccessId(id);
    try {
      await approveConnectionRequest(id, firebaseUser.uid, getDraftForRequest(id), {
        ...conn,
        ownerName: userProfile?.fullName || conn.ownerName,
      });
      setStatusMessage(`Connected with ${conn.granteeName || 'family member'}.`);
    } catch (err) {
      setErrorMessage(err.message || 'Failed to accept request.');
    } finally {
      setBusyAccessId('');
    }
  };

  const fullPermsPerson = useMemo(
    () =>
      fullPermsPersonUid
        ? connectedPeople.find((p) => p.uid === fullPermsPersonUid) || null
        : null,
    [fullPermsPersonUid, connectedPeople]
  );

  const handleUpdatePermissionsForPerson = async (person, nextPerms) => {
    if (!person?.uid) return;
    setErrorMessage('');
    setModalError('');
    const cleanNext = sanitizePermissions(nextPerms);
    const inConn = person.incomingConn;
    const busyKey = inConn ? inConn.id || inConn.accessId : person.uid;

    // Immediate optimistic update so switches & modal checkboxes respond smoothly
    setOptimisticPermsByUid((prev) => ({ ...prev, [person.uid]: cleanNext }));
    setBusyAccessId(busyKey);
    try {
      if (inConn) {
        const id = inConn.id || inConn.accessId;
        await updateConnectionPermissions(id, cleanNext, {
          ...inConn,
          ownerName: userProfile?.fullName || inConn.ownerName,
        });
      } else {
        await upsertOwnerPermissionsForConnectedUser({
          ownerUid: firebaseUser.uid,
          ownerProfile: userProfile,
          targetPerson: person,
          permissions: cleanNext,
        });
      }
      setOptimisticPermsByUid((prev) => {
        const copy = { ...prev };
        delete copy[person.uid];
        return copy;
      });
    } catch (err) {
      // Revert optimistic state on error and display the message both on page & inside modal
      setOptimisticPermsByUid((prev) => {
        const copy = { ...prev };
        delete copy[person.uid];
        return copy;
      });
      const targetAccessId = inConn
        ? inConn.id || inConn.accessId
        : `${firebaseUser?.uid}_${person.uid}`;
      console.error('Permission update failed:', {
        mode: inConn ? 'update' : 'upsert',
        accessId: targetAccessId,
        ownerUid: firebaseUser?.uid,
        targetUid: person.uid,
        code: err?.code,
        message: err?.message,
      });
      const msg =
        err?.code === 'permission-denied'
          ? `Permission denied by Firestore rules (${inConn ? 'update' : 'create'} ${targetAccessId}). Please publish the updated firestore.rules in Firebase Console and try again.`
          : err.message || 'Could not update permission.';
      setErrorMessage(msg);
      setModalError(msg);
    } finally {
      setBusyAccessId('');
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget) return;
    setErrorMessage('');
    setStatusMessage('');
    const { mode, person, conn } = confirmTarget;
    setBusyAccessId(person?.uid || conn?.id || 'busy');
    try {
      if (mode === 'disconnect_person' && person) {
        if (person.incomingConn) {
          await revokeOrDeclineConnection(
            person.incomingConn.id || person.incomingConn.accessId,
            'revoked',
            person.incomingConn
          );
        }
        if (person.outgoingConn) {
          await leaveConnectionAsGrantee(
            person.outgoingConn.id || person.outgoingConn.accessId,
            person.outgoingConn,
            'revoked'
          );
        }
        setStatusMessage(`Disconnected from ${person.name}.`);
      } else if (mode === 'owner_decline' && conn) {
        await revokeOrDeclineConnection(conn.id || conn.accessId, 'declined', conn);
        setStatusMessage('Connection request declined.');
      } else if (mode === 'grantee_cancel' && conn) {
        await leaveConnectionAsGrantee(conn.id || conn.accessId, conn, 'cancelled');
        setStatusMessage('Pending request cancelled.');
      }
      setConfirmTarget(null);
    } catch (err) {
      setErrorMessage(err.message || 'Action failed.');
    } finally {
      setBusyAccessId('');
    }
  };

  return (
    <div className="container" style={{ maxWidth: '880px' }}>
      {/* Clean Page Header */}
      <div className="home-greeting">
        <div>
          <h1>{t('family.title')}</h1>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ color: 'var(--primary)', fontWeight: 700 }}
          onClick={() => setEnterCodeOpen(true)}
        >
          <UserPlus size={18} />
          <span>{t('family.addFamily')}</span>
        </button>
      </div>

      {(errorMessage || connectionsError) && (
        <div className="mb-2">
          <AlertBanner type="danger">{errorMessage || connectionsError}</AlertBanner>
        </div>
      )}
      {statusMessage && (
        <div className="mb-2">
          <AlertBanner type="success">{statusMessage}</AlertBanner>
        </div>
      )}

      {/* 1. Unique Invitation Code Hero Card (Inspired by Screenshot 5) */}
      <section className="invite-hero-card mb-2" aria-label="Invitation code">
        <div className="flex-between" style={{ gap: '0.75rem' }}>
          <div className="flex-row" style={{ gap: '0.85rem' }}>
            <QrCode size={32} color="var(--primary)" />
            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--primary)' }}>
                {t('family.inviteTitle')}
              </div>
              {activeInvite ? (
                <div className="invite-code-big">{activeInvite.inviteCode}</div>
              ) : (
                <div className="text-muted text-sm">{t('family.noActiveCode')}</div>
              )}
            </div>
          </div>

          <div className="flex-row" style={{ gap: '0.35rem' }}>
            {activeInvite ? (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: 'var(--primary)' }}
                  onClick={() => handleCopyCode(activeInvite.inviteCode)}
                  aria-label="Copy invite code"
                >
                  {copiedCode === activeInvite.inviteCode ? <Check size={18} /> : <Copy size={18} />}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: 'var(--primary)' }}
                  onClick={() => handleShareCode(activeInvite.inviteCode)}
                  aria-label="Share invite code"
                >
                  <Share2 size={17} />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleGenerateInvite}
                disabled={generatingInvite}
              >
                {generatingInvite ? 'Creating...' : 'Generate'}
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          style={{ width: '100%', borderRadius: '14px', padding: '0.78rem 1rem' }}
          onClick={() => setEnterCodeOpen(true)}
        >
          <KeyRound size={17} />
          <span>{t('family.enterCodeBtn')}</span>
        </button>

        <div className="flex-between" style={{ fontSize: '0.82rem' }}>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            style={{ color: 'var(--text-muted)', padding: '0.15rem 0.25rem' }}
            onClick={() => setShowInviteOptions((v) => !v)}
          >
            <SlidersHorizontal size={13} />
            <span>{showInviteOptions ? t('family.hideCodeOptions') : t('family.codeOptions')}</span>
          </button>

          {activeInvite && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              style={{ color: 'var(--primary)', padding: '0.15rem 0.25rem' }}
              onClick={handleGenerateInvite}
              disabled={generatingInvite}
            >
              <RefreshCw size={13} />
              <span>{generatingInvite ? 'Generating...' : 'New Code'}</span>
            </button>
          )}
        </div>

        {showInviteOptions && (
          <div className="form-stack" style={{ paddingTop: '0.5rem', borderTop: '1px solid #dbeafe' }}>
            <div className="form-grid-2">
              <div>
                <label className="label" htmlFor="inv-exp">Expires After</label>
                <select
                  id="inv-exp"
                  className="input"
                  value={inviteExpiryHours}
                  onChange={(e) => setInviteExpiryHours(Number(e.target.value))}
                >
                  {EXPIRY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="inv-uses">Usage Limit</label>
                <select
                  id="inv-uses"
                  className="input"
                  value={inviteMaxUses}
                  onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                >
                  {USAGE_LIMIT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {invites.length > 0 && (
              <div className="form-stack" style={{ gap: '0.4rem' }}>
                {invites.slice(0, 5).map((inv) => (
                  <div key={inv.inviteCode} className="flex-between text-sm" style={{ background: '#fff', padding: '0.5rem 0.75rem', borderRadius: '10px' }}>
                    <div>
                      <code>{inv.inviteCode}</code>{' '}
                      <span className="text-muted">
                        ({inv.usesCount || 0}/{inv.maxUses || '∞'} uses)
                      </span>
                    </div>
                    <div className="flex-row" style={{ gap: '0.35rem' }}>
                      <StatusBadge status={inv.computedStatus || (inv.active ? 'active' : 'revoked')} />
                      {inv.active && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => handleDeactivateInvite(inv.inviteCode)}
                          aria-label={`Disable ${inv.inviteCode}`}
                        >
                          <Trash2 size={14} color="#dc2626" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Family Monitoring Dashboard Card (Soft Mint-Teal — Screenshot 5) */}
      <Link to="/reports?tab=connected" className="monitoring-banner-card mb-2">
        <div className="flex-row" style={{ gap: '0.9rem' }}>
          <span className="monitoring-icon-sq" aria-hidden="true">
            <Activity size={24} />
          </span>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>
              Family Monitoring Dashboard
            </div>
            <div className="text-muted text-sm">
              Live monitoring {connectedPeople.length} connected family member
              {connectedPeople.length === 1 ? '' : 's'} (Medicines &amp; Reports)
            </div>
          </div>
        </div>
        <ChevronRight size={20} color="var(--text-muted)" />
      </Link>

      {/* 3. Pending Requests (Only rendered when requests exist) */}
      {(pendingIncoming.length > 0 || pendingOutgoing.length > 0) && (
        <section className="form-stack mb-2">
          {pendingIncoming.map((conn) => {
            const id = conn.id || conn.accessId;
            const isBusy = busyAccessId === id;
            const expanded = expandedPendingId === id;
            return (
              <div key={id} className="family-card" style={{ borderColor: '#fde68a', background: '#fffbeb' }}>
                <div className="flex-between">
                  <div>
                    <strong>{conn.granteeName || 'New Request'}</strong> wants to connect
                    <div className="text-muted text-sm">
                      {conn.relationship || 'Family Member'} · {getProfileTagLabel(conn.granteeTag)}
                    </div>
                  </div>
                  <StatusBadge status="pending" />
                </div>

                {expanded && (
                  <PermissionMatrix
                    permissions={getDraftForRequest(id)}
                    editable
                    disabled={isBusy}
                    onChange={(next) => setDraftPermissions((prev) => ({ ...prev, [id]: next }))}
                  />
                )}

                <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isBusy}
                    onClick={() => handleApproveRequest(conn)}
                  >
                    <CheckCircle2 size={15} />
                    <span>{isBusy ? 'Accepting...' : 'Accept'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setExpandedPendingId(expanded ? null : id)}
                  >
                    {expanded ? 'Hide Permissions' : 'Choose Permissions'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    disabled={isBusy}
                    onClick={() => setConfirmTarget({ conn, mode: 'owner_decline' })}
                  >
                    <XCircle size={15} />
                    <span>Decline</span>
                  </button>
                </div>
              </div>
            );
          })}

          {pendingOutgoing.map((conn) => (
            <div key={conn.id || conn.accessId} className="family-card">
              <div className="flex-between">
                <div>
                  <strong>{conn.ownerName || 'Medi Reminder User'}</strong>
                  <div className="text-muted text-sm">
                    Request sent · Waiting for approval
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-danger-outline btn-sm"
                  onClick={() => setConfirmTarget({ conn, mode: 'grantee_cancel' })}
                >
                  Cancel
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* 4. Connected Family Cards (Inspired by Screenshot 1) */}
      <section aria-label="Connected family">
        <div className="flex-between" style={{ margin: '0.25rem 0 0.85rem', gap: '0.75rem', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800 }}>
            {t('family.connectedHeading', { count: connectedPeople.length })}
          </h2>
          {(connectedPeople.length >= 2 || familySearch) && (
            <div className="search-input-wrap" style={{ minWidth: '220px', maxWidth: '300px', flex: '1 1 220px' }}>
              <Search size={15} className="search-icon" aria-hidden="true" />
              <input
                type="search"
                className="input"
                placeholder={t('family.searchPlaceholder')}
                value={familySearch}
                onChange={(e) => setFamilySearch(e.target.value)}
                aria-label={t('family.searchPlaceholder')}
              />
            </div>
          )}
        </div>

        {connectionsLoading ? (
          <div className="card text-muted text-sm">{t('family.loading')}</div>
        ) : connectedPeople.length === 0 ? (
          <div className="empty-state">
            <div style={{ fontWeight: 700, marginBottom: '0.3rem' }}>{t('family.emptyTitle')}</div>
            <p className="text-muted text-sm" style={{ margin: 0 }}>
              {t('family.emptyDesc')}
            </p>
          </div>
        ) : filteredConnectedPeople.length === 0 ? (
          <div className="empty-state">
            <p className="text-muted text-sm" style={{ margin: '0 0 0.65rem' }}>
              {t('family.noMatch', { query: familySearch })}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setFamilySearch('')}
            >
              {t('home.clearSearch')}
            </button>
          </div>
        ) : (
          <div className="form-stack">
            {filteredConnectedPeople.map((person) => {
              const firstName = person.name.trim().split(/\s+/)[0];
              const inConn = person.incomingConn;
              // Every connected member has their own independent "Permissions you grant to {firstName}"
              // (starts all-false until you explicitly switch them on!)
              const myGrantedPerms = optimisticPermsByUid[person.uid]
                ? sanitizePermissions(optimisticPermsByUid[person.uid])
                : inConn
                  ? sanitizePermissions(inConn.permissions)
                  : { ...EMPTY_PERMISSIONS };
              const outPerms = person.outgoingConn
                ? sanitizePermissions(person.outgoingConn.permissions)
                : { ...EMPTY_PERMISSIONS };
              const canMessage = Boolean(myGrantedPerms.sendMessages || outPerms.sendMessages);
              const isBusy =
                busyAccessId === (inConn?.id || inConn?.accessId || person.uid);

              const canViewTheirMeds = Boolean(
                outPerms.viewMedicines || outPerms.viewMedicineSchedules || outPerms.editMedicines
              );
              const canViewTheirReports = Boolean(
                outPerms.viewAdherenceStats || outPerms.viewReminderHistory
              );
              const canViewTheirMedicalReports = Boolean(
                outPerms.viewMedicalReports || outPerms.uploadMedicalReports
              );

              return (
                <article key={person.uid} className="family-card">
                  {/* Top Identity Row */}
                  <div className="flex-between" style={{ alignItems: 'flex-start' }}>
                    <div className="flex-row" style={{ gap: '0.85rem' }}>
                      <div className="chat-avatar-wrap">
                        {person.photo ? (
                          <img src={person.photo} alt={person.name} className="avatar avatar-sm" />
                        ) : (
                          <span className="avatar avatar-sm avatar-teal" aria-hidden="true">
                            {getInitials(person.name)}
                          </span>
                        )}
                        <span className="presence-dot online" />
                      </div>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>{person.name}</div>
                        <div className="text-muted text-sm">
                          {person.relationship} · {getLocalizedProfileTagLabel(person.tag, language)}
                        </div>
                      </div>
                    </div>
                    <span className="badge badge-success">{t('family.connected')}</span>
                  </div>

                  {/* Two Clean Side-by-Side Buttons (Message + Disconnect) */}
                  <div className="family-action-row">
                    <Link
                      to={`/messages?user=${person.uid}`}
                      className="btn-outline-blue"
                      title={canMessage ? `Message ${firstName}` : 'Open chat'}
                    >
                      <MessageSquare size={16} />
                      <span>{t('family.message')}</span>
                    </Link>

                    <button
                      type="button"
                      className="btn-outline-red"
                      disabled={isBusy}
                      onClick={() => setConfirmTarget({ person, mode: 'disconnect_person' })}
                    >
                      <Link2Off size={16} />
                      <span>{t('family.disconnect')}</span>
                    </button>
                  </div>

                  {/* ALWAYS shown on BOTH sides: Independent "Permissions you grant to {firstName}" */}
                  <div style={{ paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
                    <div
                      className="flex-between"
                      style={{ marginBottom: '0.5rem', fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 700 }}
                    >
                      <span>{t('family.permissionsGrantedTo', { name: firstName })}</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        style={{ color: 'var(--primary)', fontWeight: 700 }}
                        onClick={() => {
                          setModalError('');
                          setFullPermsPersonUid(person.uid);
                        }}
                      >
                        {t('family.allPermissions')} ›
                      </button>
                    </div>

                    <div className="perm-switch-row">
                      <span>{t('family.permShowMedicines')}</span>
                      <PillSwitch
                        checked={Boolean(
                          myGrantedPerms.viewMedicines || myGrantedPerms.viewMedicineSchedules
                        )}
                        disabled={isBusy}
                        label={`Show my Medicines to ${firstName}`}
                        onChange={(on) =>
                          handleUpdatePermissionsForPerson(person, {
                            ...myGrantedPerms,
                            viewMedicines: on,
                            viewMedicineSchedules: on,
                            viewReminderStatuses: on ? true : false,
                            viewPrescriptions: on ? true : false,
                            viewRefillInfo: on ? true : myGrantedPerms.viewRefillInfo,
                            editMedicines: on ? myGrantedPerms.editMedicines : false,
                            managePrescriptions: on ? myGrantedPerms.managePrescriptions : false,
                            manageRefills: on ? myGrantedPerms.manageRefills : false,
                            recordReminders: on ? myGrantedPerms.recordReminders : false,
                          })
                        }
                      />
                    </div>

                    <div className="perm-switch-row">
                      <span>{t('family.permViewReports')}</span>
                      <PillSwitch
                        checked={Boolean(
                          myGrantedPerms.viewAdherenceStats || myGrantedPerms.viewReminderHistory
                        )}
                        disabled={isBusy}
                        label={`Allow ${firstName} to view reports and history`}
                        onChange={(on) =>
                          handleUpdatePermissionsForPerson(person, {
                            ...myGrantedPerms,
                            viewAdherenceStats: on,
                            viewReminderHistory: on,
                            viewRefillInfo: on ? true : myGrantedPerms.viewRefillInfo,
                            exportReports: on,
                          })
                        }
                      />
                    </div>

                    <div className="perm-switch-row">
                      <span>{t('family.permViewMedicalReports')}</span>
                      <PillSwitch
                        checked={Boolean(myGrantedPerms.viewMedicalReports)}
                        disabled={isBusy}
                        label={`Allow ${firstName} to view medical reports`}
                        onChange={(on) =>
                          handleUpdatePermissionsForPerson(person, {
                            ...myGrantedPerms,
                            viewMedicalReports: on,
                            uploadMedicalReports: on ? myGrantedPerms.uploadMedicalReports : false,
                          })
                        }
                      />
                    </div>

                    <div className="perm-switch-row">
                      <span>{t('family.permEditMedicines')}</span>
                      <PillSwitch
                        checked={myGrantedPerms.editMedicines}
                        disabled={isBusy}
                        label={`Allow ${firstName} to edit medicines`}
                        onChange={(on) =>
                          handleUpdatePermissionsForPerson(person, {
                            ...myGrantedPerms,
                            editMedicines: on,
                            viewMedicines: on ? true : myGrantedPerms.viewMedicines,
                            viewMedicineSchedules: on ? true : myGrantedPerms.viewMedicineSchedules,
                          })
                        }
                      />
                    </div>

                    <div className="perm-switch-row">
                      <span>{t('family.permCareAlerts')}</span>
                      <PillSwitch
                        checked={myGrantedPerms.receiveCareUpdates}
                        disabled={isBusy}
                        label={`Allow ${firstName} to receive alerts`}
                        onChange={(on) =>
                          handleUpdatePermissionsForPerson(person, {
                            ...myGrantedPerms,
                            receiveCareUpdates: on,
                            viewReminderStatuses: on ? true : myGrantedPerms.viewReminderStatuses,
                            viewRefillInfo: on ? true : myGrantedPerms.viewRefillInfo,
                          })
                        }
                      />
                    </div>

                    <div className="perm-switch-row">
                      <span>Can message with me privately</span>
                      <PillSwitch
                        checked={myGrantedPerms.sendMessages}
                        disabled={isBusy}
                        label={`Allow ${firstName} to send messages`}
                        onChange={(on) =>
                          handleUpdatePermissionsForPerson(person, {
                            ...myGrantedPerms,
                            sendMessages: on,
                          })
                        }
                      />
                    </div>
                  </div>

                  {/* Quick Links to {firstName}'s Data — shown ONLY for what {firstName} explicitly granted YOU */}
                  <div
                    className="flex-between"
                    style={{
                      paddingTop: '0.65rem',
                      borderTop: '1px solid var(--border-subtle)',
                      fontSize: '0.86rem',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                    }}
                  >
                    {canViewTheirMeds || canViewTheirReports || canViewTheirMedicalReports ? (
                      <div className="flex-row" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
                        {canViewTheirMeds && (
                          <Link
                            to={`/medicines?ownerId=${person.uid}`}
                            className="btn btn-secondary btn-xs"
                          >
                            <Pill size={13} />
                            <span>{firstName}&apos;s Medicines</span>
                          </Link>
                        )}
                        {canViewTheirReports && (
                          <Link
                            to={`/reports?ownerId=${person.uid}`}
                            className="btn btn-secondary btn-xs"
                          >
                            <BarChart3 size={13} />
                            <span>{firstName}&apos;s Reports</span>
                          </Link>
                        )}
                        {canViewTheirMedicalReports && (
                          <Link
                            to={`/medical-reports?ownerId=${person.uid}`}
                            className="btn btn-secondary btn-xs"
                          >
                            <FileText size={13} />
                            <span>{firstName}&apos;s Lab Reports</span>
                          </Link>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted text-sm">
                        {firstName} hasn&apos;t shared their medicines or reports with you yet.
                      </span>
                    )}
                    {person.outgoingConn && (
                      <Link to={`/connected/${person.uid}`} style={{ fontWeight: 700 }}>
                        Open Workspace ›
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Subtle Past & Revoked Collapsible Section */}
      {pastAll.length > 0 && (
        <div className="mt-2" style={{ textAlign: 'center' }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm text-muted"
            onClick={() => setShowPastHistory((v) => !v)}
          >
            {showPastHistory ? 'Hide' : 'Show'} Past &amp; Revoked Connections ({pastAll.length})
          </button>

          {showPastHistory && (
            <div className="card mt-1" style={{ textAlign: 'left' }}>
              <div className="form-stack">
                {pastAll.map((c) => (
                  <div key={`${c._direction}-${c.id || c.accessId}`} className="flex-between text-sm">
                    <div>
                      <strong>
                        {c._direction === 'incoming' ? c.granteeName : c.ownerName}
                      </strong>{' '}
                      <span className="text-muted">· {formatDateValue(c.updatedAt, true)}</span>
                    </div>
                    <StatusBadge status={c.accessStatus} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Enter Invitation Code */}
      <Modal
        open={enterCodeOpen}
        title="Connect with Invitation Code"
        onClose={() => !requesting && setEnterCodeOpen(false)}
      >
        <form className="form-stack" onSubmit={handleRequestConnection}>
          <div>
            <label className="label" htmlFor="modal-invite-code">
              Invitation Code *
            </label>
            <input
              id="modal-invite-code"
              type="text"
              className="input"
              placeholder="e.g., ASDF-6348"
              value={inviteCodeInput}
              onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
              required
            />
          </div>

          <div>
            <label className="label" htmlFor="modal-relationship">
              Relationship Label (Optional)
            </label>
            <input
              id="modal-relationship"
              type="text"
              className="input"
              placeholder="e.g., Son, Daughter, Caregiver, Pharmacist"
              value={relationshipInput}
              onChange={(e) => setRelationshipInput(e.target.value)}
            />
          </div>

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setEnterCodeOpen(false)}
              disabled={requesting}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={requesting}>
              {requesting ? 'Sending...' : 'Send Connection Request'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: All Permissions */}
      <Modal
        open={Boolean(fullPermsPerson)}
        wide
        title={t('family.permissionsGrantedTo', {
          name: fullPermsPerson?.name || 'Family Member',
        })}
        onClose={() => {
          setModalError('');
          setFullPermsPersonUid('');
        }}
      >
        {fullPermsPerson && (
          <div className="form-stack">
            {modalError && <AlertBanner type="danger">{modalError}</AlertBanner>}
            <PermissionMatrix
              permissions={
                optimisticPermsByUid[fullPermsPerson.uid]
                  ? sanitizePermissions(optimisticPermsByUid[fullPermsPerson.uid])
                  : fullPermsPerson.incomingConn
                    ? sanitizePermissions(fullPermsPerson.incomingConn.permissions)
                    : { ...EMPTY_PERMISSIONS }
              }
              editable
              disabled={
                busyAccessId ===
                (fullPermsPerson.incomingConn?.id ||
                  fullPermsPerson.incomingConn?.accessId ||
                  fullPermsPerson.uid)
              }
              onChange={(nextPerms) =>
                handleUpdatePermissionsForPerson(fullPermsPerson, nextPerms)
              }
            />
          </div>
        )}
      </Modal>

      {/* Modal: Disconnect / Decline / Cancel Confirmation */}
      <Modal
        open={Boolean(confirmTarget)}
        title="Confirm Action"
        onClose={() => setConfirmTarget(null)}
      >
        <div className="form-stack">
          <p style={{ margin: 0 }}>
            {confirmTarget?.mode === 'disconnect_person'
              ? `Disconnect from ${confirmTarget.person?.name}? All shared permissions and messaging access will be revoked immediately while preserving historical records.`
              : confirmTarget?.mode === 'owner_decline'
                ? 'Decline this incoming connection request?'
                : 'Cancel your pending connection request?'}
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setConfirmTarget(null)}
            >
              Keep
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleConfirmAction}
              disabled={Boolean(busyAccessId)}
            >
              Confirm
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
