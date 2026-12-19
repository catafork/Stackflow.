import { Temporal } from '@js-temporal/polyfill'
import { dayKey, progress } from './medicationStatus.js'

export const weekStart = (end) => Temporal.PlainDate.from(end).subtract({ days: 6 }).toString()
export const rangeRows = (rows, zone, start, end) =>
  rows.filter((row) => {
    const day = dayKey(row.scheduledAt.toMillis(), zone)
    return day >= start && day <= end
  })
export function summary(rows, now) {
  const counts = progress(rows, now)
  return { ...counts, percent: counts.total ? Math.round((100 * counts.taken) / counts.total) : null }
}
export function joinDoses(source) {
  const current = new Map(source.prescriptions.map((rx) => [rx.id, rx]))
  const history = new Map(source.history.map((rx) => [rx.id, rx]))
  return source.doses
    .map((row) => ({
      ...row,
      rx: history.get(row.prescriptionId + '-' + row.version),
      discontinued: current.get(row.prescriptionId)?.discontinued ?? true,
    }))
    .sort((a, b) => a.scheduledAt.toMillis() - b.scheduledAt.toMillis() || a.id.localeCompare(b.id))
}
