import { useState } from 'react'
import { analytics, validRange } from '../../utils/care'
import { EventHistory } from './EventHistory'
import { summary, weekStart, rangeRows } from '../../utils/familyReport'
import { labels, formatTime } from '../../utils/medicationStatus'
import { Field } from '../common/UI'

export function Totals({ rows, now, title }) {
  const { total, percent, taken, skipped, unconfirmed } = summary(rows, now)
  return (
    <section>
      <h2>{title}</h2>
      <strong className="rate">{percent === null ? 'No doses due' : percent + '% marked taken'}</strong>
      <div className="meter">
        {total > 0 && <progress aria-label={title + ' marked taken'} max={total} value={taken} />}
      </div>
      <p>
        {taken} taken · {total} eligible doses
      </p>
      <p>
        {skipped} skipped · {unconfirmed} unconfirmed · {total - taken - skipped - unconfirmed} awaiting
        response
      </p>
    </section>
  )
}
export function Timeline({ rows, zone, link, requests = [] }) {
  if (!rows.length) return <p>No records for this view.</p>
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone
  const dual = (ts) =>
    formatTime(ts.toMillis(), zone, true) +
    (formatTime(ts.toMillis(), local, true) !== formatTime(ts.toMillis(), zone, true)
      ? ' · Your time ' + formatTime(ts.toMillis(), local, true)
      : '')
  return rows.map((row) => (
    <article key={row.id}>
      <div className="care-row">
        <strong>{row.rx?.medicine || 'Prescription unavailable'}</strong>
        <span className={'record ' + row.status}>{labels[row.status]}</span>
      </div>
      <p>Scheduled {dual(row.scheduledAt)}</p>
      <p>Response: {row.responseAt ? dual(row.responseAt) : 'None recorded'}</p>
      <details>
        <summary>Prescription details</summary>
        {row.rx && (
          <>
            <p>
              {row.rx.dosage} {row.rx.unit} · {row.rx.meal}
            </p>
            {row.rx.instructions && <p className="notes">{row.rx.instructions}</p>}
          </>
        )}
        {row.nextReminderAt && <p>Last snooze deadline {dual(row.nextReminderAt)}</p>}
        <small>
          Revision {row.version} · Pharmacist {row.rx?.pharmacistName || 'ID …' + row.pharmacistId.slice(-6)}
        </small>
      </details>
      {requests
        .filter((r) => r.occurrenceId === row.id)
        .map((r) => (
          <p key={r.id}>
            Case {r.id} · {r.status} {r.handlerName}
          </p>
        ))}
      {link && <EventHistory link={link} entityId={row.id} title="Reminder and response history" />}
      {row.discontinued && <p>Prescription discontinued</p>}
    </article>
  ))
}
export default function Report({ rows, zone, today, now, filters, change, link, requests, loading }) {
  const { start = weekStart(today), end = today, medicine = '' } = filters
  const [day, focus] = useState('')
  const valid = validRange(start, end, today)
  const items = valid
    ? rangeRows(rows, zone, start, end).filter(
        (row) => row.scheduledAt.toMillis() <= now && (!medicine || row.prescriptionId === medicine),
      )
    : []
  const { days, slots } = analytics(items, zone, now)
  return (
    <>
      <div className="care-grid">
        <Totals title="Today" rows={rangeRows(rows, zone, today, today)} now={now} />
        <Totals title="Last seven days" rows={rangeRows(rows, zone, weekStart(today), today)} now={now} />
      </div>
      <section>
        <h2>Medication history</h2>
        <div className="care-grid">
          <Field
            type="date"
            label="From"
            max={today}
            value={start}
            onChange={(e) => {
              focus('')
              change({ start: e.target.value })
            }}
          />
          <Field
            type="date"
            label="Through"
            max={today}
            value={end}
            onChange={(e) => {
              focus('')
              change({ end: e.target.value })
            }}
          />
        </div>
        <label>
          Prescription
          <select
            value={medicine}
            onChange={(e) => {
              focus('')
              change({ medicine: e.target.value })
            }}
          >
            <option value="">All medicines</option>
            {[...new Map(rows.map((r) => [r.prescriptionId, r.rx?.medicine])).entries()].map(([id, name]) => (
              <option value={id} key={id}>
                {name} · {id.slice(-5)}
              </option>
            ))}
          </select>
        </label>
        {!valid && <p role="alert">Choose up to 31 consecutive dates ending today or earlier.</p>}
      </section>
      {loading && <p role="status">Loading range…</p>}
      {valid && !loading && (
        <>
          <Totals title="Selected dates" rows={items} now={now} />
          <section>
            <h2>Daily trend · taken / eligible</h2>
            {!days.length && <p>No eligible doses.</p>}
            {days.map((d) => (
              <button
                key={d.date}
                className="trend"
                aria-pressed={day === d.date}
                onClick={() => focus(day === d.date ? '' : d.date)}
              >
                {d.date}
                <progress value={d.taken} max={d.total} aria-label={d.date} />
                {d.taken}/{d.total} · {d.percent}%
              </button>
            ))}
            <h3>Unconfirmed by scheduled time</h3>
            {!slots.length && <p>None recorded.</p>}
            {slots.map((s) => (
              <p key={s.time}>
                {s.time} · {s.count} of {s.total} unconfirmed
              </p>
            ))}
          </section>
          <section>
            <h2>Records by date {day}</h2>
            {day && <button onClick={() => focus('')}>Show all selected dates</button>}
            <Timeline
              rows={(day ? rangeRows(items, zone, day, day) : [...items]).reverse()}
              zone={zone}
              link={link}
              requests={requests}
            />
          </section>
        </>
      )}
    </>
  )
}
