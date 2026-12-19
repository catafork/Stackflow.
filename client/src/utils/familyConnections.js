import { sanitizePermissions } from './validation';

/**
 * Merges active incoming AND outgoing connections by unique connected user UID.
 * Enables mutual family collaboration: when Person A connects with Person B as
 * family with `editMedicines` enabled on their active connection, BOTH A and B
 * can view & add medicines for each other.
 */
export function buildMutualFamilyMembers({
  activeIncoming = [],
  activeOutgoing = [],
  currentUid = '',
}) {
  const byUid = {};

  for (const conn of activeIncoming) {
    const uid = conn.granteeId || conn.familyMemberId;
    if (!uid || uid === currentUid) continue;
    const perms = sanitizePermissions(conn.permissions);
    if (!byUid[uid]) {
      byUid[uid] = {
        uid,
        name: conn.granteeName || 'Family Member',
        email: conn.granteeEmail || '',
        photo: conn.granteePhoto || '',
        tag: conn.granteeTag || 'family_member',
        relationship: conn.relationship || 'Family Member',
        incomingConn: conn,
        outgoingConn: null,
        permissions: { ...perms },
      };
    } else {
      byUid[uid].incomingConn = conn;
      for (const [k, v] of Object.entries(perms)) {
        if (v) byUid[uid].permissions[k] = true;
      }
    }
  }

  for (const conn of activeOutgoing) {
    const uid = conn.ownerId || conn.patientId;
    if (!uid || uid === currentUid) continue;
    const perms = sanitizePermissions(conn.permissions);
    if (!byUid[uid]) {
      byUid[uid] = {
        uid,
        name: conn.ownerName || 'Family Member',
        email: conn.ownerEmail || '',
        photo: conn.ownerPhoto || '',
        tag: conn.ownerTag || 'patient',
        relationship: conn.relationship || 'Family Member',
        incomingConn: null,
        outgoingConn: conn,
        permissions: { ...perms },
      };
    } else {
      byUid[uid].outgoingConn = conn;
      for (const [k, v] of Object.entries(perms)) {
        if (v) byUid[uid].permissions[k] = true;
      }
    }
  }

  return Object.values(byUid).map((member) => ({
    ...member,
    canViewMedicines: Boolean(
      member.permissions.viewMedicines ||
        member.permissions.viewMedicineSchedules ||
        member.permissions.editMedicines
    ),
    canEditMedicines: Boolean(member.permissions.editMedicines),
    canManagePrescriptions: Boolean(member.permissions.managePrescriptions),
    canViewReminders: Boolean(
      member.permissions.viewReminderStatuses ||
        member.permissions.viewMedicines ||
        member.permissions.editMedicines ||
        member.permissions.viewReminderHistory ||
        member.permissions.recordReminders
    ),
  }));
}
