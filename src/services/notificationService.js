import { clinical, watchRows } from './connectionService'
import { orderBy, limit } from 'firebase/firestore'

export const markRead = (notice) =>
  clinical('markRead', { id: notice.id, connectionId: notice.connectionId, grantId: notice.grantId })
export function watchNotices(link, receive, fail) {
  return watchRows(
    'notifications',
    { connectionId: link.id, grantId: link.grantId, patientId: link.patientId, recipientId: link.familyId },
    receive,
    fail,
    [orderBy('createdAt', 'desc'), limit(60)],
  )
}
export const notificationLabels = {
  approved: 'Connection approved',
  help: 'Help requested',
  medication: 'Medication update',
  prescription: 'Prescription change',
  escalation: 'Unconfirmed reminder alert',
  supply: 'Supply alert',
}
