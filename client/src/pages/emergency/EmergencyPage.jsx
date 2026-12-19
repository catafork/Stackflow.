import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Edit3,
  Mail,
  MessageSquare,
  Phone,
  PhoneCall,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Avatar } from '../../components/common/Avatar';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { Modal } from '../../components/common/Modal';
import { EmergencyContactForm } from '../../components/emergency/EmergencyContactForm';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useEmergencyContacts } from '../../hooks/useEmergencyContacts';
import {
  addEmergencyContact,
  removeEmergencyContact,
  reorderEmergencyContacts,
  setPrimaryEmergencyContact,
  updateEmergencyContact,
} from '../../services/emergencyContactService';
import { getUserProfile } from '../../services/userService';
import {
  buildSmsHref,
  buildTelHref,
  formatPhoneDisplay,
} from '../../utils/emergencyValidation';
import { getProfileTagLabel } from '../../utils/validation';

export function EmergencyPage() {
  const { firebaseUser, userProfile } = useAuth();
  const { t } = usePreferences();
  const navigate = useNavigate();
  const { activeIncoming, activeOutgoing } = useConnections();

  // Workspace switcher: own contacts OR connected users who explicitly granted `viewEmergencyContact`
  const authorizedOtherWorkspaces = useMemo(
    () =>
      activeOutgoing.filter(
        (conn) => Boolean(conn.permissions?.viewEmergencyContact) && (conn.ownerId || conn.patientId)
      ),
    [activeOutgoing]
  );

  const [selectedOwnerId, setSelectedOwnerId] = useState(null);
  const activeOwnerId = selectedOwnerId || firebaseUser?.uid;
  const isOwnWorkspace = activeOwnerId === firebaseUser?.uid;

  const activeConnectionForWorkspace = useMemo(() => {
    if (isOwnWorkspace) return null;
    return (
      authorizedOtherWorkspaces.find((c) => (c.ownerId || c.patientId) === activeOwnerId) || null
    );
  }, [isOwnWorkspace, authorizedOtherWorkspaces, activeOwnerId]);

  const { contacts, primaryContact, secondaryContacts, loading, error } = useEmergencyContacts(
    activeOwnerId,
    Boolean(activeOwnerId)
  );

  // Deduplicated list of accepted connected users (from both incoming & outgoing) so the owner
  // can explicitly select a trusted family member as an emergency contact.
  const connectedPeople = useMemo(() => {
    const map = new Map();
    for (const conn of activeIncoming) {
      const uid = conn.granteeId || conn.familyMemberId;
      if (!uid || uid === firebaseUser?.uid) continue;
      map.set(uid, {
        userId: uid,
        connectionId: conn.accessId || conn.id,
        name: conn.granteeName || 'Connected User',
        tag: conn.granteeProfileTag || conn.granteeRole || 'family',
        photo: conn.granteePhoto || '',
        canMessage: Boolean(conn.permissions?.sendMessages),
        canFetchProfile: false,
      });
    }
    for (const conn of activeOutgoing) {
      const uid = conn.ownerId || conn.patientId;
      if (!uid || uid === firebaseUser?.uid) continue;
      const existing = map.get(uid);
      map.set(uid, {
        userId: uid,
        connectionId: existing?.connectionId || conn.accessId || conn.id,
        name: conn.ownerName || existing?.name || 'Connected User',
        tag: conn.ownerProfileTag || existing?.tag || 'patient',
        photo: conn.ownerPhoto || existing?.photo || '',
        canMessage: Boolean(existing?.canMessage || conn.permissions?.sendMessages),
        canFetchProfile: Boolean(
          conn.permissions?.viewBasicInfo || conn.permissions?.viewEmergencyContact
        ),
      });
    }
    return [...map.values()];
  }, [activeIncoming, activeOutgoing, firebaseUser?.uid]);

  const linkedUserIds = useMemo(
    () => new Set(contacts.map((c) => c.linkedUserId).filter(Boolean)),
    [contacts]
  );

  const [formOpen, setFormOpen] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [prefillContact, setPrefillContact] = useState(null);
  const [linkedDraft, setLinkedDraft] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busyId, setBusyId] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [actionError, setActionError] = useState('');

  const openAddExternal = () => {
    setEditingContact(null);
    setPrefillContact(null);
    setLinkedDraft(null);
    setFormOpen(true);
  };

  const openEdit = (contact) => {
    setEditingContact(contact);
    setPrefillContact(contact);
    setLinkedDraft(null);
    setFormOpen(true);
  };

  const openAddFromConnection = async (person) => {
    setActionError('');
    let phone = '';
    let email = '';

    // Respect privacy: only load connected user's profile phone/email if they granted viewBasicInfo/viewEmergencyContact
    if (person.canFetchProfile) {
      try {
        const profile = await getUserProfile(person.userId);
        if (profile) {
          phone = profile.phoneNumber || '';
          email = profile.email || '';
        }
      } catch {
        // Private or unavailable — user can still enter phone manually
      }
    }

    setEditingContact(null);
    setLinkedDraft(person);
    setPrefillContact({
      fullName: person.name,
      relationship: getProfileTagLabel(person.tag),
      phoneNumber: phone,
      email,
      notes: 'Connected via Medi Reminder',
      priority: contacts.length === 0 ? 'primary' : 'secondary',
    });
    setFormOpen(true);
  };

  const handleSaveForm = async (values) => {
    setSubmitting(true);
    setActionError('');
    setFeedback('');
    try {
      if (editingContact) {
        await updateEmergencyContact({
          ownerId: firebaseUser.uid,
          contact: editingContact,
          values,
          existingContacts: contacts,
        });
        setFeedback(`Updated emergency contact "${values.fullName}".`);
      } else {
        await addEmergencyContact({
          ownerId: firebaseUser.uid,
          values,
          existingContacts: contacts,
          linkedConnectionId: linkedDraft?.connectionId || '',
          linkedUserId: linkedDraft?.userId || '',
        });
        setFeedback(`Added "${values.fullName}" to your emergency contacts.`);
      }
      setFormOpen(false);
      setEditingContact(null);
      setPrefillContact(null);
      setLinkedDraft(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePromotePrimary = async (contact) => {
    setBusyId(contact.contactId);
    setActionError('');
    setFeedback('');
    try {
      await setPrimaryEmergencyContact({
        contactId: contact.contactId,
        existingContacts: contacts,
      });
      setFeedback(`"${contact.fullName}" is now your Primary emergency contact.`);
    } catch (err) {
      setActionError(err.message || 'Unable to set primary contact.');
    } finally {
      setBusyId('');
    }
  };

  const handleMoveSecondary = async (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= secondaryContacts.length) return;
    const reordered = [...secondaryContacts];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);

    const orderedIds = [
      ...(primaryContact ? [primaryContact.contactId] : []),
      ...reordered.map((c) => c.contactId),
    ];

    setBusyId(moved.contactId);
    setActionError('');
    try {
      await reorderEmergencyContacts(orderedIds);
    } catch (err) {
      setActionError(err.message || 'Unable to reorder emergency contacts.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.contactId);
    setActionError('');
    setFeedback('');
    try {
      await removeEmergencyContact(deleteTarget.contactId);
      setFeedback(`Removed "${deleteTarget.fullName}" from emergency contacts.`);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err.message || 'Unable to remove emergency contact.');
    } finally {
      setBusyId('');
    }
  };

  const handleCopyPhone = async (contact) => {
    try {
      await navigator.clipboard.writeText(contact.phoneNumber);
      setCopiedId(contact.contactId);
      setTimeout(() => setCopiedId(''), 2000);
    } catch {
      setActionError('Unable to copy phone number automatically. Please select and copy it manually.');
    }
  };

  const renderContactCard = (contact, { isPrimary = false, secondaryIdx = -1 } = {}) => {
    const telHref = buildTelHref(contact.phoneNumber);
    const smsHref = buildSmsHref(contact.phoneNumber);
    const isBusy = busyId === contact.contactId;
    const linkedConn = contact.linkedUserId
      ? connectedPeople.find((p) => p.userId === contact.linkedUserId)
      : null;

    return (
      <article
        key={contact.contactId}
        className={isPrimary ? 'emergency-primary-card' : 'emergency-contact-card'}
        aria-label={`${isPrimary ? 'Primary' : 'Secondary'} emergency contact ${contact.fullName}`}
      >
        <div className="flex-between" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', minWidth: 0 }}>
            <Avatar name={contact.fullName} size="md" />
            <div style={{ minWidth: 0 }}>
              <div className="flex-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: isPrimary ? '1.22rem' : '1.05rem', fontWeight: 800 }}>
                  {contact.fullName}
                </h3>
                <span className={`badge ${isPrimary ? 'badge-danger' : 'badge-neutral'}`}>
                  {isPrimary ? (
                    <>
                      <Star size={12} aria-hidden="true" />
                      <span>{t('emergency.primaryContact')}</span>
                    </>
                  ) : (
                    t('emergency.secondaryContacts')
                  )}
                </span>
                {contact.linkedUserId && (
                  <span className="badge badge-info">
                    <Users size={12} aria-hidden="true" />
                    <span>Connected</span>
                  </span>
                )}
              </div>

              <div className="text-muted text-sm" style={{ marginTop: '0.2rem' }}>
                {contact.relationship || 'Emergency Contact'}
              </div>

              <div
                style={{
                  marginTop: '0.35rem',
                  fontSize: isPrimary ? '1.12rem' : '1rem',
                  fontWeight: 700,
                  letterSpacing: '0.01em',
                }}
              >
                {formatPhoneDisplay(contact.phoneNumber)}
              </div>

              {contact.email && (
                <div className="text-muted text-sm flex-row" style={{ gap: '0.35rem', marginTop: '0.2rem' }}>
                  <Mail size={14} aria-hidden="true" />
                  <span>{contact.email}</span>
                </div>
              )}

              {contact.notes && (
                <div className="text-muted text-sm" style={{ marginTop: '0.3rem' }}>
                  {contact.notes}
                </div>
              )}
            </div>
          </div>

          {isOwnWorkspace && (
            <div className="flex-row" style={{ gap: '0.35rem', flexWrap: 'wrap' }}>
              {!isPrimary && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    disabled={isBusy}
                    onClick={() => handlePromotePrimary(contact)}
                    title="Make Primary Contact"
                  >
                    <Star size={13} />
                    <span>Set Primary</span>
                  </button>
                  {secondaryContacts.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={isBusy || secondaryIdx <= 0}
                        onClick={() => handleMoveSecondary(secondaryIdx, -1)}
                        aria-label={`Move ${contact.fullName} up`}
                        title="Move higher priority"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={isBusy || secondaryIdx >= secondaryContacts.length - 1}
                        onClick={() => handleMoveSecondary(secondaryIdx, 1)}
                        aria-label={`Move ${contact.fullName} down`}
                        title="Move lower priority"
                      >
                        <ArrowDown size={14} />
                      </button>
                    </>
                  )}
                </>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => openEdit(contact)}
                aria-label={`Edit ${contact.fullName}`}
              >
                <Edit3 size={14} />
                <span>Edit</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                style={{ color: 'var(--danger)' }}
                onClick={() => setDeleteTarget(contact)}
                aria-label={`Remove ${contact.fullName}`}
              >
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </div>

        {/* User-initiated Quick Contact Actions */}
        <div className="emergency-quick-actions">
          {telHref && (
            <a
              href={telHref}
              className="emergency-call-btn"
              aria-label={`Call ${contact.fullName} at ${contact.phoneNumber}`}
            >
              <PhoneCall size={17} aria-hidden="true" />
              <span>{t('emergency.call')}</span>
            </a>
          )}

          {smsHref && (
            <a
              href={smsHref}
              className="emergency-sms-btn"
              aria-label={`Send SMS message to ${contact.fullName}`}
            >
              <MessageSquare size={17} aria-hidden="true" />
              <span>{t('emergency.sms')}</span>
            </a>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => handleCopyPhone(contact)}
          >
            {copiedId === contact.contactId ? <Check size={15} /> : <Copy size={15} />}
            <span>
              {copiedId === contact.contactId ? t('emergency.copied') : t('emergency.copyPhone')}
            </span>
          </button>

          {linkedConn?.canMessage && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => navigate(`/messages?user=${linkedConn.userId}`)}
            >
              <MessageSquare size={15} />
              <span>In-App Chat</span>
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="container" style={{ maxWidth: '940px' }}>
      <div className="page-header">
        <div>
          <h1 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Phone size={24} color="var(--danger)" aria-hidden="true" />
            <span>{t('emergency.title')}</span>
          </h1>
          <p className="card-subtitle">{t('emergency.subtitle')}</p>
        </div>

        {isOwnWorkspace && (
          <div className="page-header-actions">
            <button type="button" className="btn btn-primary" onClick={openAddExternal}>
              <Plus size={18} />
              <span>{t('emergency.addContact')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Clear, Honest Emergency System Limitations Notice */}
      <div className="emergency-disclaimer-box mb-3" role="note" aria-label="Emergency limitations notice">
        <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
        <div>
          <strong>{t('emergency.disclaimerTitle')}:</strong> {t('emergency.disclaimerBody')}
        </div>
      </div>

      {/* Optional Authorized Connected User Switcher */}
      {authorizedOtherWorkspaces.length > 0 && (
        <div className="schedule-switcher-card mb-3">
          <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-muted)' }}>
            Viewing Emergency Contacts For
          </div>
          <div className="switcher-pill-row">
            <button
              type="button"
              className={`switcher-chip ${isOwnWorkspace ? 'active' : ''}`}
              onClick={() => setSelectedOwnerId(null)}
            >
              <span>{userProfile?.fullName || 'Me'} (My Contacts)</span>
            </button>
            {authorizedOtherWorkspaces.map((conn) => {
              const uid = conn.ownerId || conn.patientId;
              return (
                <button
                  key={uid}
                  type="button"
                  className={`switcher-chip ${activeOwnerId === uid ? 'active' : ''}`}
                  onClick={() => setSelectedOwnerId(uid)}
                >
                  <span>{conn.ownerName || 'Connected User'}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!isOwnWorkspace && activeConnectionForWorkspace && (
        <div className="mb-3">
          <AlertBanner type="info">
            Viewing emergency contacts shared by{' '}
            <strong>{activeConnectionForWorkspace.ownerName || 'Connected User'}</strong> under their
            explicit <strong>View Emergency Contact</strong> permission. Only the account owner can
            edit or delete their contacts.
          </AlertBanner>
        </div>
      )}

      {error && (
        <div className="mb-3">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}
      {actionError && (
        <div className="mb-3">
          <AlertBanner type="danger">{actionError}</AlertBanner>
        </div>
      )}
      {feedback && (
        <div className="mb-3">
          <AlertBanner type="success">{feedback}</AlertBanner>
        </div>
      )}

      {loading ? (
        <LoadingScreen message="Loading emergency contacts..." />
      ) : contacts.length === 0 ? (
        <div className="card mb-3" style={{ textAlign: 'center', padding: '2.25rem 1.5rem' }}>
          <PhoneCall size={36} color="var(--text-muted)" style={{ margin: '0 auto 0.75rem' }} />
          <h2 style={{ margin: '0 0 0.4rem', fontSize: '1.15rem' }}>
            {t('emergency.noContacts')}
          </h2>
          <p className="text-muted text-sm" style={{ maxWidth: '480px', margin: '0 auto 1.15rem' }}>
            {t('emergency.emptyDesc')}
          </p>
          {isOwnWorkspace && (
            <div>
              <button type="button" className="btn btn-primary" onClick={openAddExternal}>
                <Plus size={18} />
                <span>{t('emergency.addContact')}</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="form-stack mb-3">
          {primaryContact && renderContactCard(primaryContact, { isPrimary: true })}

          {secondaryContacts.length > 0 && (
            <section aria-label="Secondary Emergency Contacts" className="form-stack">
              <div className="flex-between" style={{ marginTop: '0.4rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
                  {t('emergency.secondaryContacts')} ({secondaryContacts.length})
                </h2>
                {isOwnWorkspace && (
                  <span className="text-muted text-sm">
                    Use arrows to prioritize secondary contacts
                  </span>
                )}
              </div>
              {secondaryContacts.map((contact, idx) =>
                renderContactCard(contact, { isPrimary: false, secondaryIdx: idx })
              )}
            </section>
          )}
        </div>
      )}

      {/* Connected Family Contact Integration (Explicit Owner Selection Only) */}
      {isOwnWorkspace && (
        <section className="card mb-3" aria-label="Add from Connected Family">
          <div className="card-top">
            <div className="card-top-title">
              <Users size={19} color="var(--primary)" aria-hidden="true" />
              <h2>{t('emergency.addFromFamily')}</h2>
            </div>
            <Link to="/connections" className="btn btn-ghost btn-sm">
              Manage Connections
            </Link>
          </div>
          <p className="text-muted text-sm" style={{ marginTop: 0 }}>
            {t('emergency.connectedFamilyDesc')}
          </p>

          {connectedPeople.length === 0 ? (
            <div className="text-muted text-sm">
              No connected users yet. Connect with family or caregivers on the{' '}
              <Link to="/connections">Family</Link> page, or add any external phone number above.
            </div>
          ) : (
            <div className="form-stack">
              {connectedPeople.map((person) => {
                const alreadyAdded = linkedUserIds.has(person.userId);
                return (
                  <div
                    key={person.userId}
                    className="flex-between"
                    style={{
                      padding: '0.75rem 0.9rem',
                      borderRadius: '14px',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--surface-muted)',
                      gap: '0.75rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div className="flex-row" style={{ gap: '0.75rem' }}>
                      <Avatar name={person.name} src={person.photo} size="sm" />
                      <div>
                        <strong>{person.name}</strong>
                        <div className="text-muted text-sm">
                          {getProfileTagLabel(person.tag)}
                        </div>
                      </div>
                    </div>

                    <div className="flex-row" style={{ gap: '0.5rem' }}>
                      {person.canMessage && (
                        <Link
                          to={`/messages?user=${person.userId}`}
                          className="btn btn-secondary btn-xs"
                        >
                          <MessageSquare size={14} />
                          <span>Message</span>
                        </Link>
                      )}
                      {alreadyAdded ? (
                        <span className="badge badge-success">
                          <Check size={12} />
                          <span>Added</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
                          onClick={() => openAddFromConnection(person)}
                        >
                          <UserPlus size={14} />
                          <span>Select as Emergency Contact</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Privacy reminder pointing to Permissions */}
      {isOwnWorkspace && (
        <div
          className="card"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div className="flex-row" style={{ gap: '0.75rem' }}>
            <ShieldCheck size={20} color="var(--primary)" aria-hidden="true" />
            <div>
              <strong>Emergency Contact Privacy</strong>
              <div className="text-muted text-sm">
                Your emergency contacts are private by default. Connected users can only see them if
                you explicitly grant <strong>View Emergency Contact</strong> permission.
              </div>
            </div>
          </div>
          <Link to="/settings?section=privacy" className="btn btn-secondary btn-sm">
            Manage Permissions
          </Link>
        </div>
      )}

      <EmergencyContactForm
        open={formOpen}
        title={editingContact ? 'Edit Emergency Contact' : t('emergency.addContact')}
        initialValues={prefillContact}
        hasExistingPrimary={Boolean(primaryContact)}
        linkedLabel={linkedDraft?.name || ''}
        submitting={submitting}
        onSubmit={handleSaveForm}
        onClose={() => {
          setFormOpen(false);
          setEditingContact(null);
          setPrefillContact(null);
          setLinkedDraft(null);
        }}
      />

      <Modal
        open={Boolean(deleteTarget)}
        title="Remove Emergency Contact?"
        onClose={() => !busyId && setDeleteTarget(null)}
      >
        <div className="form-stack">
          <p style={{ margin: 0 }}>
            Remove <strong>{deleteTarget?.fullName || 'this contact'}</strong> (
            {deleteTarget?.phoneNumber || ''}) from your emergency contacts list?
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={Boolean(busyId)}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={Boolean(busyId)}
              onClick={handleDeleteConfirm}
            >
              {busyId ? 'Removing...' : 'Remove Contact'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
