import { useState } from 'react'
import { useSession } from '../../hooks/useSession'
import { useConnections, useAction } from '../../hooks/useClinical'
import { defaults } from '../../utils/reminderPolicy'
import { saveReminderPolicy } from '../../services/reminderService'
import { Button, Field } from '../common/UI'

export default function ReminderSettings() {
  const { reminderPolicy = defaults, timeZone } = useSession()
  const { links, error } = useConnections()
  const { run, busy, error: problem } = useAction()
  const [saved, setSaved] = useState(false)
  const family = links?.filter((l) => l.familyId && l.monitoring && l.status === 'approved')
  return (
    <section className="preferences">
      <h2>Reminder preferences</h2>
      <p>
        Times are in {timeZone || 'Asia/Kathmandu'}. Change the time zone for new prescriptions in My
        connections.
      </p>
      <p>
        Demo settings only. Timing applies to new reminder cycles. Snoozing starts a new cycle. Prescribed
        times and doses stay unchanged.
      </p>
      <form
        onChange={() => setSaved(false)}
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          run(async () => {
            await saveReminderPolicy({
              delay: Number(data.get('delay')),
              interval: Number(data.get('interval')),
              attempts: Number(data.get('attempts')),
              threshold: Number(data.get('threshold')),
              inbox: data.has('inbox'),
              snooze: data.has('snooze'),
              grants: data.getAll('grant'),
            })
            setSaved(true)
          })
        }}
      >
        <fieldset disabled={busy}>
          <legend>Timing</legend>
          {[
            ['delay', 'Minutes after prescribed time', 0, 30],
            ['interval', 'Minutes between follow-ups', 1, 60],
            ['attempts', 'Maximum follow-ups', 0, 5],
            ['threshold', 'Minutes after initial reminder before marking unconfirmed', 2, 240],
          ].map(([key, label, min, max]) => (
            <Field
              key={key}
              name={key}
              type="number"
              min={min}
              max={max}
              label={label}
              defaultValue={reminderPolicy[key]}
            />
          ))}
          <label className="inline">
            <input type="checkbox" name="snooze" defaultChecked={reminderPolicy.snooze} />
            Allow snoozing
          </label>
          <label className="inline">
            <input type="checkbox" name="inbox" defaultChecked={reminderPolicy.inbox} />
            Save reminders in my inbox
          </label>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Family alerts</legend>
          <p>
            Selected caregivers receive an in-app alert when a reminder remains unanswered. All approved
            monitoring caregivers can already see confirmation records and coordinate any shared case. Leave
            everyone unchecked to disable automatic cases. Existing cases remain visible.
          </p>
          {error ? (
            <p role="alert">Cannot verify caregivers.</p>
          ) : !family ? (
            <p>Checking connections…</p>
          ) : !family.length ? (
            <p>No monitoring caregivers.</p>
          ) : (
            family.map((l) => (
              <label key={l.grantId} className="inline">
                <input
                  name="grant"
                  type="checkbox"
                  value={l.grantId}
                  defaultChecked={reminderPolicy.grants.includes(l.grantId)}
                />
                {l.familyName} · {l.familyId.slice(-6)}
              </label>
            ))
          )}
        </fieldset>
        <Button type="submit" disabled={busy || !links || !!error}>
          {busy ? 'Saving…' : 'Save reminder settings'}
        </Button>
        {saved && <p role="status">Reminder settings saved.</p>}
        {problem && <p role="alert">{problem}</p>}
      </form>
    </section>
  )
}
