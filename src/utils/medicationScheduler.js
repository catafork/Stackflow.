import { Temporal } from '@js-temporal/polyfill'

export const DEFAULT_ZONE = 'Asia/Kathmandu'
export const MAX_DOSES = 200
export const statuses = ['scheduled', 'pending_confirmation', 'snoozed', 'taken', 'skipped', 'unconfirmed']
export const meals = ['Before meals', 'After meals', 'Other prescribed instructions']

export class InputError extends Error {}
export function check(condition, message) {
  if (!condition) throw new InputError(message)
}

export function zoneOf(zone = DEFAULT_ZONE) {
  try {
    check(typeof zone === 'string' && (zone === 'UTC' || zone.includes('/')), '')
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return zone
  } catch {
    throw new InputError('Choose a valid IANA time zone.')
  }
}

export const today = (zone) => Temporal.Now.plainDateISO(zone).toString()
export const occurrenceId = (id, ms) => id + '_' + ms

function dateOf(text) {
  try {
    check(typeof text === 'string' && /^20\d\d-\d\d-\d\d$/.test(text), '')
    return Temporal.PlainDate.from(text)
  } catch {
    throw new InputError('Enter valid dates between 2000 and 2099.')
  }
}

export function plan(input, zone, now = Date.now()) {
  const timeZone = zoneOf(zone)
  const text = (key, name, max, optional = false) => {
    const value = input[key] ?? ''
    check(
      typeof value === 'string' && (optional || value.trim()) && value.length <= max,
      'Check ' + name + ' (up to ' + max + ' characters).',
    )
    return value.trim()
  }
  const amount = (key, name) => {
    check(['number', 'string'].includes(typeof input[key]), 'Enter a valid ' + name + '.')
    const value = String(input[key])
    check(
      /^\d{1,9}(\.\d{1,8})?$/.test(value) && Number(value) > 0,
      'Enter a positive ' + name + ' (up to 8 decimal places).',
    )
    return value
  }
  check(['number', 'string'].includes(typeof input.frequency), 'Enter the prescribed frequency.')
  const frequency = Number(input.frequency)
  check(
    Number.isInteger(frequency) && frequency >= 1 && frequency <= 12,
    'Frequency must be 1–12 times per day.',
  )
  check(
    Array.isArray(input.times) &&
      input.times.length === frequency &&
      input.times.every((t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) &&
      new Set(input.times).size === frequency,
    'Enter one distinct reminder time for each daily dose.',
  )
  const times = [...input.times].sort()
  const start = dateOf(input.start)
  const end = dateOf(input.end)
  const days = start.until(end).days + 1
  check(days > 0, 'End date cannot precede start date.')
  check(
    days * frequency <= MAX_DOSES,
    'This release supports up to 200 planned doses per course. No partial course was saved.',
  )
  check(meals.includes(input.meal), 'Choose the prescribed meal instructions.')
  const image = input.image ?? ''
  check(
    typeof image === 'string' &&
      image.length <= 140000 &&
      (!image || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)),
    'Use a PNG, JPEG or WebP under 100 KB.',
  )
  const details = {
    medicine: text('medicine', 'medicine name', 120),
    dosage: amount('dosage', 'dosage'),
    unit: text('unit', 'dosage unit', 32),
    frequency,
    times,
    start: input.start,
    end: input.end,
    meal: input.meal,
    stockUnit:text('stockUnit','supply unit',32,true)||'units',
    supplied: amount('supplied', 'quantity supplied'),
    quantity: amount('quantity', 'quantity per dose'),
    image,
    timeZone,
    instructions: text('instructions', 'instructions', 1500, input.meal !== meals[2]),
  }
  const instants = []
  for (let i = 0; i < days; i++) {
    const date = start.add({ days: i })
    for (const time of times) {
      try {
        const instant = date.toPlainDateTime(time).toZonedDateTime(timeZone, { disambiguation: 'reject' })
        if (instant.epochMilliseconds > now) instants.push(instant.epochMilliseconds)
      } catch {
        throw new InputError(
          'Ambiguous or missing local time on ' +
            date.toString() +
            ' at ' +
            time +
            '. Review the prescription.',
        )
      }
    }
  }
  check(instants.length, 'At least one reminder must be in the future.')
  return { details, instants }
}

// Compare only the previous revision's bounded set. Never rewrite a response.
export function changes(id, previous, instants, now) {
  const wanted = new Set(instants.map((ms) => occurrenceId(id, ms)))
  const remove = []
  for (const row of previous) {
    if (row.scheduledAt.toMillis() <= now || row.status !== 'scheduled' || row.responseAt != null) {
      wanted.delete(row.id)
    } else if (!wanted.has(row.id)) remove.push(row.id)
  }
  return { remove, write: instants.filter((ms) => wanted.has(occurrenceId(id, ms))) }
}

export function stateOf(rx, date = today(rx.timeZone)) {
  if (rx.discontinued) return 'Discontinued'
  if (rx.end < date) return 'Completed'
  return rx.start > date ? 'Upcoming' : 'Active'
}
