// Trusted sender preflight only. No token storage, network call or delivery receipt.
// Call immediately before each future provider submission, including retries.
export async function prepareReminderPush(db, notificationId) {
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(db.collection('notifications').doc(notificationId))
    const notice = snapshot.data()
    if (!notice || notice.readAt || !['reminder', 'followUp', 'escalation'].includes(notice.action))
      return null
    const [patient, occurrence] = await tx.getAll(
      db.doc('users/' + notice.patientId),
      db.doc('medicationOccurrences/' + notice.occurrenceId),
    )
    const dose = occurrence.data()
    if (patient.get('role') !== 'patient' || !dose || dose.patientId !== notice.patientId) return null
    const rx = await tx.get(db.doc('prescriptions/' + dose.prescriptionId))
    if (!rx.exists || rx.get('discontinued') || rx.get('patientId') !== notice.patientId) return null
    if (notice.action === 'escalation') {
      const [link, recipient, request] = await tx.getAll(
        db.doc('connections/' + notice.connectionId),
        db.doc('users/' + notice.recipientId),
        db.doc('assistanceRequests/' + notice.requestId),
      )
      if (
        recipient.get('role') !== 'family' ||
        link.get('familyId') !== notice.recipientId ||
        link.get('patientId') !== notice.patientId ||
        link.get('grantId') !== notice.grantId ||
        link.get('status') !== 'approved' ||
        !link.get('monitoring') ||
        !patient.get('reminderPolicy.grants')?.includes(notice.grantId) ||
        dose.escalationId !== notice.requestId ||
        request.get('status') !== 'active'
      )
        return null
    } else if (
      notice.recipientId !== notice.patientId ||
      dose.status !== 'pending_confirmation' ||
      dose.presentation !== notice.eventId ||
      dose.reminderClock.deadline <= snapshot.readTime.toMillis()
    )
      return null
    // Only payload may be forwarded to the device. Routing and deduplication stay server-side.
    return {
      recipientId: notice.recipientId,
      deduplicationId: notice.deduplicationId,
      payload: { title: 'Medi Reminder', body: 'Open the app to review an update.' },
    }
  })
}
