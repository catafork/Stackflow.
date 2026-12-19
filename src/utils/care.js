import { Temporal } from '@js-temporal/polyfill'
import { dayKey, dueAt, formatTime, finalStatus } from './medicationStatus.js'
import { summary } from './familyReport.js'

export const addDays = (day, days) => Temporal.PlainDate.from(day).add({ days }).toString()
export const startMs = (day, zone) => Temporal.PlainDate.from(day).toZonedDateTime(zone).epochMilliseconds
export function validRange(start, end, today) {
  try {
    return !!(start && end && start <= end && end <= today && addDays(start, 30) >= end)
  } catch {
    return false
  }
}

import {forecast as supply} from './inventory.js'
export {supply}
export function attention({ help, doses, prescriptions }, now) {
  const active = help.filter((r) => ['pending', 'active', 'acknowledged'].includes(r.status))
  const live = doses.filter((d) => !d.discontinued)
  const unconfirmed = live.filter((d) => d.status === 'unconfirmed')
  const waiting = live.filter(
    (d) => d.status === 'pending_confirmation' || (d.status === 'scheduled' && dueAt(d) <= now),
  )
  const low = prescriptions.filter((rx) => rx.end >= dayKey(now, rx.timeZone) && supply(rx, now)?.soon)
  const upcoming = live
    .filter((d) => ['scheduled', 'snoozed'].includes(d.status) && dueAt(d) > now)
    .sort((a, b) => dueAt(a) - dueAt(b))
  const reasons = [
    [
      active.length,
      active.some((r) => r.kind === 'escalation') ? 'Check-ins and assistance' : 'Assistance requested',
      'help',
    ],
    [unconfirmed.length, 'Reminder unconfirmed', 'timeline'],
    [waiting.length, 'Follow-up required', 'timeline'],
    [low.length, 'Estimated supply shortfall', 'prescriptions'],
    [upcoming.length, 'Upcoming medication', 'timeline'],
  ]
    .map(([count, text, page], rank) => ({ count, text, page, rank }))
    .filter((r) => r.count)
  return {
    active,
    waiting,
    low,
    upcoming,
    reasons,
    first: reasons[0] || { rank: 5, text: 'No unresolved alerts', page: 'overview' },
  }
}
export function analytics(rows, zone, now) {
  const groups = new Map(),
    slots = new Map()
  for (const row of rows) {
    const ms = row.scheduledAt.toMillis()
    if (ms > now || (row.discontinued && !finalStatus(row))) continue
    const date = dayKey(ms, zone)
    if (!groups.has(date)) groups.set(date, [])
    groups.get(date).push(row)
    const time = formatTime(ms, zone)
    const entry = slots.get(time) || { time, total: 0, count: 0 }
    entry.total++
    if (row.status === 'unconfirmed') entry.count++
    slots.set(time, entry)
  }
  return {
    days: [...groups]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, items]) => ({ date, ...summary(items, now) })),
    slots: [...slots.values()]
      .filter((g) => g.count)
      .sort((a, b) => b.count - a.count || a.time.localeCompare(b.time)),
  }
}
