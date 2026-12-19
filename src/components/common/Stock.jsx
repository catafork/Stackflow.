import { useState } from 'react'
import { Button, Field } from './UI'
import { clinical } from '../../services/connectionService'
import { useAction } from '../../hooks/useClinical'
import { forecast } from '../../utils/inventory'
import { formatTime } from '../../utils/medicationStatus'
import '../../styles/stock.css'

export default function Stock({ rx, now, readOnly = false }) {
  const stock = rx.stock
  const estimate = forecast(rx, now, stock)
  const date = (ms) => formatTime(ms, rx.timeZone, true)
  const unit = stock?.unit || rx.stockUnit || 'units'
  return (
    <div className="stock">
      <strong>
        {estimate
          ? 'Estimated stock · ' + stock.remaining + ' ' + unit
          : rx.discontinued
            ? 'Tracking stopped'
            : 'Stock estimate unavailable'}
      </strong>
      {estimate && (
        <>
          <p>
            {estimate.doses} of {estimate.planned} future doses covered · {rx.quantity} {unit} per dose
          </p>
          {estimate.firstShort ? (
            <p className={estimate.soon ? 'stock-warning' : ''}>
              First dose beyond estimated stock · {date(estimate.firstShort)}
            </p>
          ) : (
            <p>{estimate.planned ? 'Covers the remaining schedule.' : 'No future scheduled doses.'}</p>
          )}
          {estimate.depletion && <p>Estimated depletion · {date(estimate.depletion)}</p>}
          {!!estimate.planned && (
            <p>
              {estimate.firstShort ? 'Time to projected shortfall' : 'Time to last scheduled dose'} ·{' '}
              {Math.floor(estimate.durationMs / 86400000)} d {Math.floor(estimate.durationMs / 3600000) % 24}{' '}
              h {Math.floor(estimate.durationMs / 60000) % 60} min · {rx.timeZone}
            </p>
          )}
          <small>
            Based on recorded counts and Taken responses. Check actual stock. Alerts start {stock.hours} hours
            before a projected shortfall.
          </small>
        </>
      )}
      {!estimate && !rx.discontinued && <p>A current count or complete schedule is needed.</p>}
      {stock?.updatedAt && <p>Updated {date(stock.updatedAt.toMillis())}</p>}
      {!readOnly && <Manage key={rx.id} rx={rx} unit={unit} />}
    </div>
  )
}
function Manage({ rx, unit }) {
  const [type, set] = useState('refill')
  const [rows, show] = useState([])
  const [message, say] = useState('')
  const { run, busy, error } = useAction()
  function history() {
    return clinical('inventory', { id: rx.id, type: 'history' }).then((result) => show(result.rows))
  }
  function submit(e) {
    e.preventDefault()
    const form = e.currentTarget
    const values = Object.fromEntries(new FormData(form))
    say('')
    run(async () => {
      await clinical('inventory', {
        ...values,
        id: rx.id,
        type,
        hours: Number(values.hours),
        revision: Number(values.revision),
        version: rx.version,
      })
      say('Supply update saved.')
      set('refill')
      form.reset()
      show([])
    })
  }
  return (
    <details>
      <summary>Manage supply and view history</summary>
      {!rx.discontinued && (
        <form onSubmit={submit} key={type + '-' + rx.stock?.revision}>
          <input type="hidden" name="revision" value={rx.stock?.revision ?? 0} />
          <label>
            Stock action
            <select
              value={type}
              disabled={busy}
              onChange={(e) => {
                set(e.target.value)
                say('')
              }}
            >
              <option value="refill">Add refill</option>
              <option value="manual_correction">Record current count</option>
              <option value="adjustment">Adjust by signed quantity</option>
              <option value="threshold">Change alert timing</option>
              {type === 'reversal' && <option value="reversal">Reverse an entry</option>}
            </select>
          </label>
          {type === 'threshold' ? (
            <Field
              type="number"
              name="hours"
              min="1"
              max="720"
              label="Hours before shortfall"
              defaultValue={rx.stock?.hours ?? 72}
            />
          ) : (
            <>
              {type === 'reversal' ? (
                <label>
                  Entry to reverse
                  <select required name="entry">
                    {rows
                      .filter(
                        (r) =>
                          ['recorded_consumption', 'refill', 'adjustment'].includes(r.type) &&
                          r.revision > (rx.stock?.countRevision ?? 0) &&
                          !rows.some((x) => x.reverses === r.id),
                      )
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          #{r.revision} · {r.type.replaceAll('_', ' ')} · {r.change}
                        </option>
                      ))}
                  </select>
                </label>
              ) : (
                <Field
                  name="amount"
                  type="number"
                  step="any"
                  min={type === 'adjustment' ? undefined : type === 'refill' ? '0.00000001' : '0'}
                  label={
                    {
                      refill: 'Quantity added',
                      manual_correction: 'Replace balance with',
                      adjustment: 'Change (+ or −)',
                    }[type] +
                    ' · ' +
                    unit
                  }
                />
              )}
              <Field name="reason" label="Reason" maxLength={160} />
            </>
          )}
          <Button disabled={busy} type="submit">
            {busy ? 'Saving…' : type === 'reversal' ? 'Confirm stock reversal' : 'Save supply update'}
          </Button>
        </form>
      )}
      <p role="status">{message}</p>
      {error && <p role="alert">{error}</p>}
      <Button className="secondary" disabled={busy} onClick={() => run(history)}>
        Load latest 50 entries
      </Button>
      {rows.length > 0 && (
        <>
          {!rx.discontinued && (
            <Button
              className="secondary"
              disabled={busy}
              onClick={() => {
                set('reversal')
                say('Select an entry above. This changes stock only.')
              }}
            >
              Reverse an entry
            </Button>
          )}
          {rows.map((r) => (
            <p key={r.id}>
              #{r.revision} · {r.type.replaceAll('_', ' ')} · {formatTime(r.createdAt, rx.timeZone, true)}
              <br />
              {r.previous ?? '—'} → {r.result ?? 'Unknown'} {unit} · {r.reason}
            </p>
          ))}
        </>
      )}
    </details>
  )
}
