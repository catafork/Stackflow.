import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  History,
  KeyRound,
  Link2,
  MessageSquare,
  Share2,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PermissionMatrix } from '../../components/connections/PermissionMatrix';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import {
  approveConnectionRequest,
  fetchLatestAuthorizedActivity,
  leaveConnectionAsGrantee,
  requestConnectionWithInviteCode,
  revokeOrDeclineConnection,
  updateConnectionPermissions,
} from '../../services/connectionService';
import {
  deactivateCareInvite,
  generateCareInviteCode,
  getAllCareInvites,
} from '../../services/userService';
import { formatDateValue } from '../../utils/patientValidation';
import {
  DEFAULT_APPROVAL_PERMISSIONS,
  getProfileTagLabel,
  sanitizePermissions,
} from '../../utils/validation';

const EXPIRY_OPTIONS = [
  { value: 1, label: '1 hour' },
  { value: 24, label: '24 hours' },
  { value: 48, label: '48 hours (Recommended)' },
  { value: 168, label: '7 days' },
  { value: 720, label: '30 days' },
];

const USAGE_LIMIT_OPTIONS = [
  { value: 1, label: 'Single use (1 person)' },
  { value: 3, label: 'Up to 3 uses' },
  { value: 5, label: 'Up to 5 uses' },
  { value: 10, label: 'Up to 10 uses' },
  { value: 0, label: 'Unlimited until expiry' },
];

function getInitials(name = 'U') {
  return String(name)
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function ConnectionsPage() {
  const { firebaseUser, userProfile } = useAuth();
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

  const [activeTab, setActiveTab] = useState('connected'); // connected | requests | permissions | history
  const [invites, setInvites] = useState([]);
  const [inviteExpiryHours, setInviteExpiryHours] = useState(48);
  const [inviteMaxUses, setInviteMaxUses] = useState(1);
  const [generatingInvite, setGeneratingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState('');

  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [relationshipInput, setRelationshipInput] = useState('');
  const [requesting, setRequesting] = useState(false);

  const [latestActivityByOwner, setLatestActivityByOwner] = useState({});
  const [draftPermissions, setDraftPermissions] = useState({});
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

  // Load latest authorized activity for each active outgoing connection (when permitted)
  useEffect(() => {
    let mounted = true;
    const eligible = activeOutgoing.filter((conn) => {
      const p = sanitizePermissions(conn.permissions);
      return p.viewReminderHistory || p.viewReminderStatuses;
    });
    if (eligible.length === 0) {
      setLatestActivityByOwner({});
      return undefined;
    }

    Promise.all(
      eligible.map(async (conn) => {
        const ownerId = conn.ownerId || conn.patientId;
        const latest = await fetchLatestAuthorizedActivity(ownerId);
        return [ownerId, latest];
      })
    ).then((pairs) => {
      if (!mounted) return;
      const map = {};
      for (const [ownerId, evt] of pairs) {
        if (evt) map[ownerId] = evt;
      }
      setLatestActivityByOwner(map);
    });

    return () => {
      mounted = false;
    };
  }, [activeOutgoing]);

  const handleGenerateInvite = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setGeneratingInvite(true);
    try {
      const created = await generateCareInviteCode(
        firebaseUser.uid,
        userProfile?.fullName || firebaseUser.displayName || 'Medi Alarm User',
        userProfile?.profileTag || userProfile?.role || 'patient',
        userProfile?.email || firebaseUser.email || '',
        {
          expiresInHours: inviteExpiryHours,
          maxUses: inviteMaxUses,
          ownerPhoto: userProfile?.profileImage || '',
        }
      );
      setInvites((prev) => [{ ...created, computedStatus: 'active' }, ...prev]);
      setStatusMessage(
        `Invitation code ${created.inviteCode} created (${
          created.maxUses === 0 ? 'unlimited uses' : `max ${created.maxUses} use${created.maxUses === 1 ? '' : 's'}`
        }, valid for ${created.expiresInHours}h).`
      );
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
      setStatusMessage(`Invite code ${code} has been disabled.`);
    } catch (err) {
      setErrorMessage(err.message || 'Could not disable invite code.');
    }
  };

  const handleCopyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      setStatusMessage(`Invite code: ${code}`);
    }
  };

  const handleShareCode = async (code) => {
    const shareText = `Connect with ${userProfile?.fullName || 'me'} on Medi Alarm using invitation code: ${code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Medi Alarm Invite Code', text: shareText });
        return;
      } catch {
        // User cancelled or share unsupported; fall back to clipboard copy
      }
    }
    await handleCopyCode(code);
    setStatusMessage(`Invite message copied — share code ${code} with your trusted contact.`);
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
        relationship: relationshipInput || 'Care Connection',
      });
      setInviteCodeInput('');
      setRelationshipInput('');
      setStatusMessage(res.message);
    } catch (err) {
      setErrorMessage(err.message || 'Unable to send connection request.');
    } finally {
      setRequesting(false);
    }
  };

  const getDraftForRequest = (accessId) =>
    draftPermissions[accessId] || { ...DEFAULT_APPROVAL_PERMISSIONS };

  const handleApproveRequest = async (conn) => {
    const id = conn.id || conn.accessId;
    setErrorMessage('');
    setStatusMessage('');
    setBusyAccessId(id);
    try {
      const chosen = getDraftForRequest(id);
      await approveConnectionRequest(id, firebaseUser.uid, chosen, {
        ...conn,
        ownerName: userProfile?.fullName || conn.ownerName,
      });
      setStatusMessage(
        `Accepted ${conn.granteeName || 'user'}. You can adjust or revoke their permissions anytime.`
      );
    } catch (err) {
      setErrorMessage(err.message || 'Failed to accept connection request.');
    } finally {
      setBusyAccessId('');
    }
  };

  const handleDeclineRequest = async (conn) => {
    const id = conn.id || conn.accessId;
    setErrorMessage('');
    setStatusMessage('');
    setBusyAccessId(id);
    try {
      await revokeOrDeclineConnection(id, 'declined', {
        ...conn,
        ownerName: userProfile?.fullName || conn.ownerName,
      });
      setStatusMessage(`Rejected connection request from ${conn.granteeName || 'user'}.`);
    } catch (err) {
      setErrorMessage(err.message || 'Failed to reject request.');
    } finally {
      setBusyAccessId('');
    }
  };

  const handleUpdateLivePermissions = async (conn, nextPermissions) => {
    const id = conn.id || conn.accessId;
    setErrorMessage('');
    setBusyAccessId(id);
    try {
      await updateConnectionPermissions(id, nextPermissions, {
        ...conn,
        ownerName: userProfile?.fullName || conn.ownerName,
      });
      setStatusMessage(`Updated permissions for ${conn.granteeName || 'connected user'}.`);
    } catch (err) {
      setErrorMessage(err.message || 'Failed to save permission change.');
    } finally {
      setBusyAccessId('');
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget) return;
    const { conn, mode } = confirmTarget;
    const id = conn.id || conn.accessId;
    setErrorMessage('');
    setStatusMessage('');
    setBusyAccessId(id);
    try {
      if (mode === 'owner_revoke') {
        await revokeOrDeclineConnection(id, 'revoked', {
          ...conn,
          ownerName: userProfile?.fullName || conn.ownerName,
        });
        setStatusMessage(`Revoked all access for ${conn.granteeName || 'user'} immediately.`);
      } else if (mode === 'grantee_cancel') {
        await leaveConnectionAsGrantee(id, conn, 'cancelled');
        setStatusMessage(`Cancelled your pending request to ${conn.ownerName || 'user'}.`);
      } else {
        await leaveConnectionAsGrantee(id, conn, 'revoked');
        setStatusMessage(`Removed your connection with ${conn.ownerName || 'user'}.`);
      }
      setConfirmTarget(null);
    } catch (err) {
      setErrorMessage(err.message || 'Failed to update connection.');
    } finally {
      setBusyAccessId('');
    }
  };

  const activeInvites = invites.filter((i) => i.computedStatus === 'active');
  const inactiveInvites = invites.filter((i) => i.computedStatus !== 'active');
  const pastAll = [
    ...pastIncoming.map((c) => ({ ...c, direction: 'Incoming' })),
    ...pastOutgoing.map((c) => ({ ...c, direction: 'Sent' })),
  ];

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h1 className="page-title">Family Connections &amp; Permissions</h1>
          <p className="page-subtitle">
            Connect with multiple family members, caregivers, or pharmacists via secure invitation
            codes. Every user controls exact access permissions independently of profile tags.
          </p>
        </div>
        <Link to="/dashboard" className="btn btn-secondary">
          Back to Dashboard
        </Link>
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

      {/* Pending Approval Callout */}
      {pendingIncoming.length > 0 && activeTab !== 'requests' && (
        <div className="mb-2">
          <AlertBanner type="warning">
            <div className="flex-between" style={{ width: '100%' }}>
              <span>
                You have <strong>{pendingIncoming.length}</strong> incoming connection request
                {pendingIncoming.length > 1 ? 's' : ''} awaiting your approval.
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setActiveTab('requests')}
              >
                Review Requests
              </button>
            </div>
          </AlertBanner>
        </div>
      )}

      {/* Section Tabs */}
      <div className="mb-2">
        <div className="reminder-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'connected'}
            className={`reminder-tab-btn ${activeTab === 'connected' ? 'active' : ''}`}
            onClick={() => setActiveTab('connected')}
          >
            <Users size={16} />
            <span>Connected Users ({activeOutgoing.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'requests'}
            className={`reminder-tab-btn ${activeTab === 'requests' ? 'active' : ''}`}
            onClick={() => setActiveTab('requests')}
          >
            <KeyRound size={16} />
            <span>
              Invites &amp; Requests ({pendingIncoming.length + pendingOutgoing.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'permissions'}
            className={`reminder-tab-btn ${activeTab === 'permissions' ? 'active' : ''}`}
            onClick={() => setActiveTab('permissions')}
          >
            <ShieldCheck size={16} />
            <span>Permission Management ({activeIncoming.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            className={`reminder-tab-btn ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            <History size={16} />
            <span>Past &amp; Revoked ({pastAll.length})</span>
          </button>
        </div>
      </div>

      {/* TAB 1: CONNECTED USERS DASHBOARD */}
      {activeTab === 'connected' && (
        <div className="form-stack">
          <div className="card">
            <div className="card-top">
              <div>
                <h2 className="card-title">Connected Users Dashboard ({activeOutgoing.length})</h2>
                <p className="card-subtitle">
                  Select any connected user to view their authorized medicines, reminders, history,
                  and adherence statistics in real time.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setActiveTab('requests')}
              >
                <UserPlus size={15} />
                <span>Add Connection</span>
              </button>
            </div>

            {connectionsLoading ? (
              <div className="text-muted text-sm">Loading connected users...</div>
            ) : activeOutgoing.length === 0 ? (
              <div className="empty-state">
                <h3 style={{ margin: '0 0 0.35rem' }}>No connected users yet</h3>
                <p className="text-muted text-sm" style={{ margin: '0 0 0.9rem' }}>
                  Enter another user&apos;s invitation code to request a connection, or share your
                  own code so family members can connect with you.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setActiveTab('requests')}
                >
                  <KeyRound size={15} />
                  <span>Go to Invites &amp; Requests</span>
                </button>
              </div>
            ) : (
              <div className="dashboard-grid">
                {activeOutgoing.map((conn) => {
                  const ownerId = conn.ownerId || conn.patientId;
                  const latestEvent = latestActivityByOwner[ownerId];
                  const perms = sanitizePermissions(conn.permissions);
                  const canSeeHistory = perms.viewReminderHistory || perms.viewAdherenceStats;

                  return (
                    <article key={conn.id || conn.accessId} className="section-subcard form-stack">
                      <div className="flex-between" style={{ alignItems: 'flex-start' }}>
                        <div className="flex-row" style={{ gap: '0.75rem' }}>
                          {conn.ownerPhoto ? (
                            <img
                              src={conn.ownerPhoto}
                              alt={conn.ownerName}
                              className="avatar avatar-sm"
                            />
                          ) : (
                            <span className="avatar avatar-sm" aria-hidden="true">
                              {getInitials(conn.ownerName)}
                            </span>
                          )}
                          <div>
                            <strong>{conn.ownerName || 'Connected User'}</strong>
                            <div className="flex-row mt-1" style={{ gap: '0.35rem' }}>
                              <span className="badge badge-info">
                                {getProfileTagLabel(conn.ownerTag)}
                              </span>
                              {conn.relationship && (
                                <span className="badge badge-neutral">{conn.relationship}</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <StatusBadge status="active" />
                      </div>

                      {latestEvent && (
                        <div className="text-sm text-muted flex-row" style={{ gap: '0.4rem' }}>
                          <Activity size={14} color="var(--primary)" />
                          <span>
                            Latest activity: <strong>{latestEvent.eventType}</strong> ·{' '}
                            {formatDateValue(latestEvent.timestamp, true)}
                          </span>
                        </div>
                      )}

                      <PermissionMatrix permissions={perms} showDenied={false} />

                      <div className="card-footer" style={{ paddingTop: '0.65rem' }}>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          onClick={() => setConfirmTarget({ conn, mode: 'grantee_leave' })}
                        >
                          Remove
                        </button>
                        {canSeeHistory && (
                          <Link
                            to={`/history?ownerId=${ownerId}`}
                            className="btn btn-secondary btn-sm"
                          >
                            <History size={14} />
                            <span>History</span>
                          </Link>
                        )}
                        {perms.sendMessages && (
                          <Link
                            to={`/messages?user=${ownerId}`}
                            className="btn btn-secondary btn-sm"
                          >
                            <MessageSquare size={14} />
                            <span>Message</span>
                          </Link>
                        )}
                        <Link to={`/connected/${ownerId}`} className="btn btn-primary btn-sm">
                          <ExternalLink size={15} />
                          <span>Open Workspace</span>
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: INVITATION CODES + INCOMING & SENT REQUESTS */}
      {activeTab === 'requests' && (
        <div className="form-stack">
          <div className="dashboard-grid">
            {/* Generate & Share Invite Code */}
            <div className="card">
              <div className="card-top">
                <div>
                  <h2 className="card-title">Generate Secure Invitation Code</h2>
                  <p className="card-subtitle">
                    Configure expiration and usage limits. Nothing is shared until you explicitly
                    accept the request and pick permissions.
                  </p>
                </div>
                <KeyRound size={22} color="#0f766e" />
              </div>

              <div className="card-body form-stack">
                <div className="form-grid-2">
                  <div className="form-field">
                    <label htmlFor="invite-expiry" className="form-label">
                      Expires After
                    </label>
                    <select
                      id="invite-expiry"
                      className="select"
                      value={inviteExpiryHours}
                      onChange={(e) => setInviteExpiryHours(Number(e.target.value))}
                    >
                      {EXPIRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label htmlFor="invite-max-uses" className="form-label">
                      Usage Limit
                    </label>
                    <select
                      id="invite-max-uses"
                      className="select"
                      value={inviteMaxUses}
                      onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                    >
                      {USAGE_LIMIT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {activeInvites.length === 0 ? (
                  <div className="section-subcard text-sm text-muted">
                    No active invitation codes right now.
                  </div>
                ) : (
                  <div className="form-stack">
                    {activeInvites.map((inv) => (
                      <div key={inv.inviteCode} className="section-subcard form-stack" style={{ gap: '0.5rem' }}>
                        <div className="flex-between">
                          <div className="code-copy-row">
                            <span className="code-copy-value" style={{ maxWidth: '165px' }}>
                              {inv.inviteCode}
                            </span>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => handleCopyCode(inv.inviteCode)}
                            >
                              {copiedCode === inv.inviteCode ? (
                                <Check size={14} />
                              ) : (
                                <Copy size={14} />
                              )}
                              <span>{copiedCode === inv.inviteCode ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>

                          <div className="flex-row" style={{ gap: '0.35rem' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleShareCode(inv.inviteCode)}
                              title="Share invitation code"
                            >
                              <Share2 size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => handleDeactivateInvite(inv.inviteCode)}
                              title="Disable code"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        <div className="text-muted text-sm">
                          Uses: {inv.usesCount || 0} /{' '}
                          {Number(inv.maxUses || 0) === 0 ? 'Unlimited' : inv.maxUses} · Expires:{' '}
                          {formatDateValue(inv.expiresAt, true)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {inactiveInvites.length > 0 && (
                  <details className="text-sm text-muted">
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                      Previous / Expired / Used Codes ({inactiveInvites.length})
                    </summary>
                    <div className="form-stack mt-1">
                      {inactiveInvites.slice(0, 6).map((inv) => (
                        <div key={inv.inviteCode} className="flex-between">
                          <code>{inv.inviteCode}</code>
                          <StatusBadge status={inv.computedStatus} />
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>

              <div className="card-footer">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleGenerateInvite}
                  disabled={generatingInvite}
                >
                  <KeyRound size={17} />
                  <span>{generatingInvite ? 'Generating...' : 'Generate Invitation Code'}</span>
                </button>
              </div>
            </div>

            {/* Enter Invitation Code */}
            <div className="card">
              <div className="card-top">
                <div>
                  <h2 className="card-title">Enter an Invitation Code</h2>
                  <p className="card-subtitle">
                    Submit another user&apos;s code to send a connection request. All permissions
                    start denied until they approve.
                  </p>
                </div>
                <UserPlus size={22} color="#0f766e" />
              </div>

              <form className="card-body form-stack" onSubmit={handleRequestConnection}>
                <div className="form-field">
                  <label htmlFor="connect-invite-code" className="form-label">
                    Invitation Code *
                  </label>
                  <input
                    id="connect-invite-code"
                    type="text"
                    className="input"
                    value={inviteCodeInput}
                    onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                    placeholder="e.g., K7M9P2Q4R8"
                    maxLength={20}
                    required
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="connect-relationship" className="form-label">
                    Your Relationship / Label (Optional)
                  </label>
                  <input
                    id="connect-relationship"
                    type="text"
                    className="input"
                    value={relationshipInput}
                    onChange={(e) => setRelationshipInput(e.target.value)}
                    placeholder="e.g., Daughter, Spouse, Pharmacist, Caregiver"
                  />
                </div>

                <div className="form-actions" style={{ marginTop: 'auto' }}>
                  <button type="submit" className="btn btn-primary" disabled={requesting}>
                    <Link2 size={17} />
                    <span>{requesting ? 'Sending Request...' : 'Send Connection Request'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Incoming Pending Requests */}
          <div className="card">
            <div className="card-top">
              <div>
                <h2 className="card-title">
                  Incoming Requests Awaiting Approval ({pendingIncoming.length})
                </h2>
                <p className="card-subtitle">
                  Defaults to least privilege (basic info only). Select exact permissions before
                  accepting.
                </p>
              </div>
              <StatusBadge status={pendingIncoming.length > 0 ? 'pending' : 'active'} />
            </div>

            {pendingIncoming.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                No pending incoming connection requests right now.
              </div>
            ) : (
              <div className="form-stack">
                {pendingIncoming.map((conn) => {
                  const id = conn.id || conn.accessId;
                  const isBusy = busyAccessId === id;
                  return (
                    <div key={id} className="section-subcard form-stack">
                      <div className="flex-between">
                        <div className="flex-row" style={{ gap: '0.7rem' }}>
                          {conn.granteePhoto ? (
                            <img
                              src={conn.granteePhoto}
                              alt={conn.granteeName}
                              className="avatar avatar-sm"
                            />
                          ) : (
                            <span className="avatar avatar-sm">
                              {getInitials(conn.granteeName)}
                            </span>
                          )}
                          <div>
                            <div className="flex-row">
                              <strong>{conn.granteeName || 'Medi Alarm User'}</strong>
                              <span className="badge badge-info">
                                {getProfileTagLabel(conn.granteeTag)}
                              </span>
                              {conn.relationship && (
                                <span className="badge badge-neutral">{conn.relationship}</span>
                              )}
                            </div>
                            <div className="text-muted text-sm">{conn.granteeEmail}</div>
                          </div>
                        </div>
                        <StatusBadge status="pending" />
                      </div>

                      <PermissionMatrix
                        permissions={getDraftForRequest(id)}
                        editable
                        disabled={isBusy}
                        onChange={(nextPerms) =>
                          setDraftPermissions((prev) => ({ ...prev, [id]: nextPerms }))
                        }
                      />

                      <div className="form-actions">
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          disabled={isBusy}
                          onClick={() => handleDeclineRequest(conn)}
                        >
                          <XCircle size={15} />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={isBusy}
                          onClick={() => handleApproveRequest(conn)}
                        >
                          <CheckCircle2 size={15} />
                          <span>
                            {isBusy ? 'Accepting...' : 'Accept & Grant Selected Permissions'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sent Pending Requests */}
          <div className="card">
            <div className="card-top">
              <div>
                <h2 className="card-title">Sent Pending Requests ({pendingOutgoing.length})</h2>
                <p className="card-subtitle">
                  Requests you submitted that are still awaiting approval. You can cancel anytime.
                </p>
              </div>
            </div>

            {pendingOutgoing.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                No outgoing pending requests.
              </div>
            ) : (
              <div className="form-stack">
                {pendingOutgoing.map((conn) => (
                  <div key={conn.id || conn.accessId} className="section-subcard flex-between">
                    <div>
                      <div className="flex-row">
                        <strong>{conn.ownerName || 'Medi Alarm User'}</strong>
                        <StatusBadge status="pending" />
                      </div>
                      <div className="text-muted text-sm">
                        Relationship: {conn.relationship || 'Care Connection'} · Sent:{' '}
                        {formatDateValue(conn.requestedAt, true)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => setConfirmTarget({ conn, mode: 'grantee_cancel' })}
                    >
                      Cancel Request
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: DEDICATED PERMISSION MANAGEMENT */}
      {activeTab === 'permissions' && (
        <div className="card">
          <div className="card-top">
            <div>
              <h2 className="card-title">
                People With Access to My Data ({activeIncoming.length})
              </h2>
              <p className="card-subtitle">
                Independently grant or revoke each permission scope in real time. Revoked
                permissions are blocked immediately by Firestore Security Rules and backend APIs.
              </p>
            </div>
            <ShieldCheck size={22} color="#0f766e" />
          </div>

          {activeIncoming.length === 0 ? (
            <div className="section-subcard text-muted text-sm">
              No one currently has access to your account. Your profile, medicines, reminders, and
              history remain strictly private.
            </div>
          ) : (
            <div className="form-stack">
              {activeIncoming.map((conn) => {
                const id = conn.id || conn.accessId;
                const isBusy = busyAccessId === id;
                return (
                  <div key={id} className="section-subcard form-stack">
                    <div className="flex-between">
                      <div className="flex-row" style={{ gap: '0.7rem' }}>
                        {conn.granteePhoto ? (
                          <img
                            src={conn.granteePhoto}
                            alt={conn.granteeName}
                            className="avatar avatar-sm"
                          />
                        ) : (
                          <span className="avatar avatar-sm">{getInitials(conn.granteeName)}</span>
                        )}
                        <div>
                          <div className="flex-row">
                            <strong>{conn.granteeName || 'Connected User'}</strong>
                            <span className="badge badge-info">
                              {getProfileTagLabel(conn.granteeTag)}
                            </span>
                            {conn.relationship && (
                              <span className="badge badge-neutral">{conn.relationship}</span>
                            )}
                          </div>
                          <div className="text-muted text-sm">{conn.granteeEmail}</div>
                        </div>
                      </div>
                      <div className="flex-row">
                        {sanitizePermissions(conn.permissions).sendMessages && (
                          <Link
                            to={`/messages?user=${conn.granteeId || conn.familyMemberId}`}
                            className="btn btn-secondary btn-sm"
                          >
                            <MessageSquare size={14} />
                            <span>Message</span>
                          </Link>
                        )}
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          disabled={isBusy}
                          onClick={() => setConfirmTarget({ conn, mode: 'owner_revoke' })}
                        >
                          <XCircle size={15} />
                          <span>Revoke Access</span>
                        </button>
                      </div>
                    </div>

                    <PermissionMatrix
                      permissions={sanitizePermissions(conn.permissions)}
                      editable
                      disabled={isBusy}
                      onChange={(nextPerms) => handleUpdateLivePermissions(conn, nextPerms)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PAST / REJECTED / CANCELLED / EXPIRED / REVOKED */}
      {activeTab === 'history' && (
        <div className="card">
          <div className="card-top">
            <div>
              <h2 className="card-title">Past &amp; Revoked Connections ({pastAll.length})</h2>
              <p className="card-subtitle">
                Complete visibility into rejected, cancelled, expired, and revoked connection
                records.
              </p>
            </div>
            <History size={22} color="#0f766e" />
          </div>

          {pastAll.length === 0 ? (
            <div className="section-subcard text-muted text-sm">
              No rejected, cancelled, expired, or revoked connections on record.
            </div>
          ) : (
            <div className="form-stack">
              {pastAll.map((conn) => (
                <div key={`${conn.direction}_${conn.id || conn.accessId}`} className="section-subcard flex-between">
                  <div>
                    <div className="flex-row">
                      <strong>
                        {conn.direction === 'Incoming'
                          ? conn.granteeName || 'User'
                          : conn.ownerName || 'User'}
                      </strong>
                      <span className="badge badge-neutral">{conn.direction}</span>
                      <StatusBadge status={conn.accessStatus} />
                    </div>
                    <div className="text-muted text-sm mt-1">
                      {conn.relationship || 'Care Connection'} · Updated:{' '}
                      {formatDateValue(conn.updatedAt || conn.revokedAt, true)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Confirmation Modal */}
      <Modal
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.mode === 'owner_revoke'
            ? 'Revoke All Access?'
            : confirmTarget?.mode === 'grantee_cancel'
              ? 'Cancel Pending Request?'
              : 'Remove Connection?'
        }
        onClose={() => !busyAccessId && setConfirmTarget(null)}
      >
        {confirmTarget && (
          <div className="form-stack">
            <AlertBanner type="warning">
              {confirmTarget.mode === 'owner_revoke'
                ? `${confirmTarget.conn.granteeName || 'This user'} will immediately lose all access to your data and stop receiving future notifications.`
                : confirmTarget.mode === 'grantee_cancel'
                  ? `Cancel your pending connection request to ${confirmTarget.conn.ownerName || 'this user'}?`
                  : `Remove your connection with ${confirmTarget.conn.ownerName || 'this user'}? You will no longer see their shared care data.`}
            </AlertBanner>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={Boolean(busyAccessId)}
                onClick={() => setConfirmTarget(null)}
              >
                Keep
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={Boolean(busyAccessId)}
                onClick={handleConfirmAction}
              >
                {busyAccessId
                  ? 'Updating...'
                  : confirmTarget.mode === 'owner_revoke'
                    ? 'Revoke Access'
                    : confirmTarget.mode === 'grantee_cancel'
                      ? 'Cancel Request'
                      : 'Remove Connection'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
