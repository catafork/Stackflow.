export const labels = {
  scheduled: 'Scheduled',
  pending_confirmation: 'Awaiting confirmation',
  snoozed: 'Snoozed',
  taken: 'Taken',
  skipped: 'Skipped',
  unconfirmed: 'Unconfirmed',
}
export const snoozeOptions = [5, 10, 15]
export const responseWindow = 60 * 60 * 1000
export const dueAt = (row) => row.reminderClock?.start ?? (row.nextReminderAt ?? row.scheduledAt).toMillis()
export function wakeAt(row) {
  if (row.presentation) return 0
  if (row.status === 'pending_confirmation') return row.nextJobAt?.toMillis() ?? dueAt(row) + responseWindow
  return dueAt(row)
}
export const finalStatus = (row) => ['taken', 'skipped', 'unconfirmed'].includes(row.status)
export function dueAction(row, now) {
  if (finalStatus(row) || row.discontinued || (!row.presentation && now < dueAt(row))) return null
  if (row.presentation) return 'present'
  if (row.status === 'pending_confirmation' && row.nextJobAt) return now >= wakeAt(row) ? 'process' : null
  if (now >= dueAt(row) + responseWindow) return 'expire'
  return ['scheduled', 'snoozed'].includes(row.status) ? 'claim' : null
}
export function progress(rows, now) {
  const eligible = rows.filter((r) => r.scheduledAt.toMillis() <= now && (!r.discontinued || finalStatus(r)))
  const count = (status) => eligible.filter((r) => r.status === status).length
  return {
    total: eligible.length,
    taken: count('taken'),
    skipped: count('skipped'),
    unconfirmed: count('unconfirmed'),
  }
}
export function formatTime(ms, zone, date = false, locale = 'en-GB') {
  return new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    timeStyle: 'short',
    ...(date ? { dateStyle: 'medium' } : {}),
  }).format(ms)
}
const dateFormats = new Map()
export function dayKey(ms, zone) {
  if (!dateFormats.has(zone)) dateFormats.set(zone, new Intl.DateTimeFormat('sv-SE', { timeZone: zone }))
  return dateFormats.get(zone).format(ms)
}
