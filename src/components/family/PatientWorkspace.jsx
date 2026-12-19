import Stock from '../common/Stock'
import { useMobile } from '../common/Mobile'
import {
  Phone,
  MessageSquare,
  LayoutDashboard,
  ListClock,
  ChartColumn,
  HandHeart,
  Pill,
  Users,
  UserPlus,
} from 'lucide-react'
import { Slot } from '../common/Workspace'
import { Field, Loading } from '../common/UI'
import { useCare } from '../../hooks/useCare'
import { attention, validRange, addDays as plusDays } from '../../utils/care'
import { stateOf } from '../../utils/medicationScheduler'
import { weekStart, joinDoses, rangeRows } from '../../utils/familyReport'
import { dayKey, finalStatus, formatTime, labels } from '../../utils/medicationStatus'
import { Events } from './EventHistory'
import Circle from './Circle'
import Assistance from './Assistance'
import Report, { Timeline, Totals } from './Report'
const addMax = (day) => plusDays(day, 7)
export default function Monitor({ link, page, navigate, filters, change }) {
  const mobile = useMobile()
  const now = Date.now()
  const zone = link.timeZone
  const today = dayKey(now, zone)
  const { start = weekStart(today), end = today, date = today, status = '' } = filters
  const range = page === 'reports' && validRange(start, end, today)
  const source = useCare(
    link,
    today,
    true,
    range ? start : page === 'timeline' ? date : today,
    range ? end : date,
  )
  if (source?.error) return <p role="alert">Access changed or records are unavailable. Reload to retry.</p>
  if (!source) return <Loading />
  const rows = joinDoses(source)
  const day = rangeRows(rows, zone, today, today).filter((r) => !r.discontinued || finalStatus(r))
  const week = rangeRows(rows, zone, weekStart(today), today)
  const recent = week
    .filter((r) => r.responseAt)
    .sort((a, b) => b.responseAt.toMillis() - a.responseAt.toMillis())
  const activeRx = source.prescriptions.filter((rx) => ['Active', 'Upcoming'].includes(stateOf(rx)))
  const changed = source.history.filter((rx) => rx.updatedAt.toMillis() > now - 7 * 86400000)
  const care = attention(
    {
      help: source.active,
      doses: [...week, ...rows.filter((r) => r.scheduledAt.toMillis() > now && !day.includes(r))],
      prescriptions: activeRx,
    },
    now,
  )
  const related = { link, zone, requests: source.help }
  const timeline = rangeRows(rows, zone, date, date).filter((r) => !status || r.status === status)
  const help = <Assistance requests={source.help} link={link} rows={rows} all={page === 'help'} />
  return (
    <>
      <div className="care-row identity">
        <div>
          <h2>{link.patientName}</h2>
          <p>
            {link.relationship || 'Relative'} · {zone} · {formatTime(now, zone)}
          </p>
        </div>
        {link.phone && (
          <div className="care-actions">
            <a href={'tel:' + link.phone}>
              <Phone size={18} />
              Call
            </a>
            <a href={'sms:' + link.phone}>
              <MessageSquare size={18} />
              SMS
            </a>
          </div>
        )}
      </div>
      <Slot>
        {Object.entries({
          overview: LayoutDashboard,
          timeline: ListClock,
          reports: ChartColumn,
          help: HandHeart,
          prescriptions: Pill,
          circle: Users,
          connections: UserPlus,
        }).map(([item, Icon]) => {
          const label =
            item[0].toUpperCase() +
            item.slice(1) +
            (item === 'help' && source.active.length ? ' (' + source.active.length + ')' : '')
          return (
            <button
              key={item}
              title={label}
              aria-label={label}
              aria-pressed={page === item}
              onClick={() => navigate(item)}
            >
              <Icon />
              <span>{label}</span>
            </button>
          )
        })}
      </Slot>
      <small>Based on recorded responses. Medication consumption is not verified.</small>
      {mobile && page !== 'overview' && (
        <div className="subnav">
          {(page === 'circle' || page === 'connections'
            ? ['circle', 'connections']
            : ['timeline', 'reports', 'help', 'prescriptions']
          ).map((id) => (
            <button key={id} aria-pressed={page === id} onClick={() => navigate(id)}>
              {id[0].toUpperCase() + id.slice(1)}
              {id === 'help' && source.active.length ? ' (' + source.active.length + ')' : ''}
            </button>
          ))}
        </div>
      )}
      {mobile && page === 'overview' && (
        <>
          {help}
          {week.some((r) => r.status === 'unconfirmed' && !r.discontinued) ? (
            <section>
              <h2>Unconfirmed · last seven days</h2>
              {week
                .filter((r) => r.status === 'unconfirmed' && !r.discontinued)
                .reverse()
                .slice(0, 3)
                .map((r) => (
                  <button
                    className="case-link"
                    key={r.id}
                    onClick={() => {
                      change({ date: dayKey(r.scheduledAt.toMillis(), zone), status: 'unconfirmed' })
                      navigate('timeline')
                    }}
                  >
                    {r.rx?.medicine || 'Medication'} · {formatTime(r.scheduledAt.toMillis(), zone, true)} ·
                    View
                  </button>
                ))}
            </section>
          ) : (
            !source.active.length && (
              <p>No open help requests. No unconfirmed records in the last seven days.</p>
            )
          )}
          <Totals title="Today’s confirmations" rows={day} now={now} />
          {source.events.length > 0 && (
            <section>
              <h2>Recent activity</h2>
              <Events events={source.events.slice(0, 4)} link={link} />
            </section>
          )}
          <div className="subnav">
            <button onClick={() => navigate('help')}>
              Help{source.active.length ? ' (' + source.active.length + ')' : ''}
            </button>
            <button onClick={() => navigate('reports')}>Reports</button>
          </div>
          {care.upcoming.length > 0 && (
            <section>
              <h2>Next reminder</h2>
              <Timeline rows={care.upcoming.slice(0, 1)} {...related} />
            </section>
          )}
        </>
      )}
      {!mobile && page === 'overview' && (
        <>
          <section className="attention">
            <h2>Care priorities</h2>
            <small>Responses from the past seven dates · refill alerts by prescription</small>
            {care.first.rank >= 4 && <p>No unresolved alerts in this view.</p>}
            {care.reasons.map((r) => (
              <button
                key={r.text}
                onClick={() => {
                  if (r.page === 'timeline') {
                    const match =
                      r.rank === 1
                        ? week.find((row) => row.status === 'unconfirmed' && !row.discontinued)
                        : r.rank === 2
                          ? care.waiting[0]
                          : care.upcoming[0]
                    change({
                      date: match ? dayKey(match.scheduledAt.toMillis(), zone) : today,
                      status: r.rank === 1 ? 'unconfirmed' : '',
                    })
                  }
                  navigate(r.page)
                }}
              >
                {r.text} · {r.count}
              </button>
            ))}
            {changed.length > 0 && (
              <button onClick={() => navigate('prescriptions')}>
                Recent prescription changes · {changed.length}
              </button>
            )}
          </section>
          <div className="monitor-grid">
            <div className="primary">
              <Totals title="Today’s confirmations" rows={day} now={now} />
              <section>
                <h2>Today’s timeline</h2>
                <Timeline rows={day} {...related} />
              </section>
              <section>
                <h2>Upcoming · next seven dates</h2>
                <Timeline rows={care.upcoming.slice(0, 5)} {...related} />
              </section>
              <section>
                <h2>Skipped and unconfirmed · last week</h2>
                <Timeline
                  rows={week.filter((r) => ['unconfirmed', 'skipped'].includes(r.status)).reverse()}
                  {...related}
                />
              </section>
            </div>
            <div className="secondary">
              {help}
              <section>
                <h2>Latest response this week</h2>
                <Timeline rows={recent.slice(0, 1)} {...related} />
              </section>
              <section>
                <h2>Recent activity</h2>
                <Events events={source.events} link={link} />
              </section>
            </div>
          </div>
        </>
      )}
      {page === 'timeline' && (
        <section>
          <h2>Medication timeline</h2>
          <div className="care-grid">
            <Field
              type="date"
              label="Patient date"
              value={date}
              max={addMax(today)}
              onChange={(e) => {
                if (e.target.value && e.target.value <= addMax(today)) change({ date: e.target.value })
              }}
            />
            <label>
              Recorded status
              <select value={status} onChange={(e) => change({ status: e.target.value })}>
                <option value="">All statuses</option>
                {Object.entries(labels).map(([id, text]) => (
                  <option key={id} value={id}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {source.rangeLoading ? (
            <p role="status">Loading date…</p>
          ) : (
            <Timeline rows={timeline} {...related} />
          )}
        </section>
      )}
      {page === 'reports' && (
        <Report
          {...related}
          rows={rows}
          now={now}
          today={today}
          filters={filters}
          change={change}
          loading={source.rangeLoading}
        />
      )}
      {page === 'help' && help}
      {page === 'prescriptions' && (
        <>
          <section>
            <h2>Active and upcoming prescriptions</h2>
            <p>Only patients and their prescribing pharmacist can update supply.</p>
            {!activeRx.length && <p>No active prescriptions.</p>}
            {activeRx.map((rx) => {
              return (
                <article key={rx.id}>
                  <strong>
                    {rx.medicine} · {rx.dosage} {rx.unit}
                  </strong>
                  <p>
                    {stateOf(rx)} · {rx.start} – {rx.end} · {rx.times.join(', ')} · {rx.timeZone}
                  </p>
                  <p>
                    {rx.meal} {rx.instructions}
                  </p>
                  <p>
                    Supplied {rx.supplied} · Per dose {rx.quantity}
                  </p>
                  <Stock rx={rx} now={now} readOnly />
                </article>
              )
            })}
          </section>
          <section>
            <h2>Latest 30 prescription revisions</h2>
            {source.history.slice(0, 30).map((rx) => (
              <details key={rx.id}>
                <summary>
                  {rx.medicine} · v{rx.version} · {rx.action}
                </summary>
                <p>
                  {formatTime(rx.updatedAt.toMillis(), zone, true)} ·{' '}
                  {rx.pharmacistName || rx.pharmacistId.slice(-6)}
                </p>
                <p>
                  {rx.dosage} {rx.unit} · {rx.times.join(', ')} · {rx.meal} {rx.instructions}
                </p>
              </details>
            ))}
          </section>
        </>
      )}
      {page === 'circle' && <Circle link={link} />}
    </>
  )
}
