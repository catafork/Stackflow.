import { EMPTY_PERMISSIONS, sanitizePermissions } from './validation';

/**
 * Merges active incoming AND outgoing connections by unique connected user UID,
 * while strictly preserving INDEPENDENT TWO-WAY PERMISSIONS:
 *
 * - `permissions` (what YOU can see/do on the other person's account) comes STRICTLY
 *   from `outgoingConn.permissions` (`patientAccess/{otherUid}_{yourUid}` — granted BY them TO you).
 * - `grantedByMe` (what THEY can see/do on YOUR account) comes STRICTLY from
 *   `incomingConn.permissions` (`patientAccess/{yourUid}_{otherUid}` — granted BY you TO them).
 *
 * Example:
 * - If Ram allows Shyam to see Ram's medicines (`Ram_Shyam.viewMedicines = true`), Shyam sees Ram's medicines.
 * - Ram can see Shyam's medicines ONLY when Shyam enables permission on `Shyam_Ram` ("Permissions you grant to Ram").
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
    const grantedByMe = sanitizePermissions(conn.permissions);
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
        grantedByMe,
        permissions: { ...EMPTY_PERMISSIONS },
      };
    } else {
      byUid[uid].incomingConn = conn;
      byUid[uid].grantedByMe = grantedByMe;
    }
  }

  for (const conn of activeOutgoing) {
    const uid = conn.ownerId || conn.patientId;
    if (!uid || uid === currentUid) continue;
    const grantedToMe = sanitizePermissions(conn.permissions);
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
        grantedByMe: { ...EMPTY_PERMISSIONS },
        permissions: grantedToMe,
      };
    } else {
      byUid[uid].outgoingConn = conn;
      byUid[uid].permissions = grantedToMe;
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
        member.permissions.viewAdherenceStats ||
        member.permissions.recordReminders
    ),
    canViewReports: Boolean(
      member.permissions.viewAdherenceStats ||
        member.permissions.viewReminderHistory ||
        member.permissions.viewRefillInfo
    ),
    canViewAdherence: Boolean(
      member.permissions.viewAdherenceStats || member.permissions.viewReminderHistory
    ),
    canViewHistory: Boolean(
      member.permissions.viewReminderHistory || member.permissions.viewAdherenceStats
    ),
    canViewRefills: Boolean(
      member.permissions.viewRefillInfo || member.permissions.manageRefills
    ),
    canManageRefills: Boolean(member.permissions.manageRefills),
    canExportReports: Boolean(member.permissions.exportReports),
    canViewMedicalReports: Boolean(
      member.permissions.viewMedicalReports || member.permissions.uploadMedicalReports
    ),
    canUploadMedicalReports: Boolean(member.permissions.uploadMedicalReports),
  }));
}
