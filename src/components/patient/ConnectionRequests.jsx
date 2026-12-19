import { IssueInvite, ReceiveInvite } from '../common/Invitation'
import { patientCopy as copy } from '../../config/patientCopy'
import { useState } from 'react'
import { Button, Field, Modal } from '../common/UI'
import { useAction, useConnections } from '../../hooks/useClinical'
import { useSession } from '../../hooks/useSession'
import { issueCode, respond, updateSharing } from '../../services/connectionService'
import { DEFAULT_ZONE } from '../../utils/medicationScheduler'

function Sharing({ link }) {
  const { run, busy, error } = useAction()
  const [saved, setSaved] = useState(false)
  return (
    <details>
      <summary>{copy.sharing}</summary>
      <p>
        Monitoring includes past and future prescriptions, estimated stock, dose records and help messages. All monitoring
        caregivers see who handles a request.
      </p>
      <form
        onChange={() => setSaved(false)}
        onSubmit={(event) => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          run(async () => {
            await updateSharing(link.id, values.get('phone').trim(), values.has('circle'))
            setSaved(true)
          })
        }}
      >
        <Field
          type="tel"
          name="phone"
          required={false}
          label="Share phone for calls and SMS (optional, clear to remove)"
          defaultValue={link.phone || ''}
        />
        <label>
          <input type="checkbox" name="circle" defaultChecked={link.showCircle} />
          Allow this person to see my caregiver list
        </label>
        <Button type="submit" disabled={busy}>
          {link.monitoring ? 'Save sharing settings' : 'Enable monitoring'}
        </Button>
        {saved && <p role="status">Sharing updated.</p>}
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  )
}
export default function ConnectionRequests({ now }) {
  const { timeZone, connectionCodeHash, connectionCode: legacy, codeExpiresAt } = useSession()
  const [issued, setIssued] = useState(null)
  const connectionCode = issued?.hash === connectionCodeHash ? issued?.code || legacy : legacy
  const [zone, setZone] = useState(timeZone || DEFAULT_ZONE)
  const [copied, setCopied] = useState('')
  const [decision, setDecision] = useState(null)
  const action = useAction()
  const { links, error } = useConnections()
  const active = links?.find((l) => l.id === decision?.link.id && l.status === decision.link.status)
  return (
    <section className="consent" id="connections">
      <h2>{copy.access}</h2>
      <div className="invite-actions">
        <ReceiveInvite />
        <IssueInvite type="family" />
      </div>
      <p>
        Share a single-use code privately with your pharmacist or family member. Verify their identity before
        approving.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          action.run(async () => setIssued(await issueCode(zone)))
        }}
      >
        <Field label={copy.zone} list="zones" value={zone} onChange={(e) => setZone(e.target.value)} />
        <datalist id="zones">
          {[DEFAULT_ZONE, 'UTC', ...Intl.supportedValuesOf('timeZone')].map((z, i) => (
            <option key={i} value={z} />
          ))}
        </datalist>
        <Button disabled={action.busy} type="submit">
          {copy.generate}
        </Button>
      </form>
      {connectionCode && codeExpiresAt?.toMillis() > now && (
        <p role="status">
          One use within 15 minutes: <strong>{connectionCode}</strong>
          <Button
            onClick={() =>
              action.run(async () => {
                await navigator.clipboard.writeText(connectionCode)
                setCopied(connectionCode)
              })
            }
          >
            {copied === connectionCode ? 'Copied' : 'Copy code'}
          </Button>
        </p>
      )}
      {error && <p role="alert">Unable to read requests. Reload to retry.</p>}
      {!links && !error && <p role="status">Loading requests…</p>}
      {links?.length === 0 && <p>No requests yet.</p>}
      {links &&
        [copy.pending, copy.pharmacists, copy.family, copy.previous].map((group, i) => {
          const items = links.filter((l) =>
            l.status === 'pending' ? i === 0 : l.status === 'approved' ? i === (l.familyId ? 2 : 1) : i === 3,
          )
          if (!items.length) return null
          return (
            <div key={group}>
              <h3>{group}</h3>

              {items.map((link) => (
                <div className="line" key={link.id}>
                  <div>
                    <strong>{link.pharmacistName || link.familyName}</strong>
                    {link.relationship && <p>Relationship provided: {link.relationship}</p>}
                    <p>
                      {link.familyId ? 'Family' : 'Pharmacist'} · ID ending{' '}
                      {(link.familyId || link.pharmacistId).slice(-6)}
                    </p>
                    {link.status}
                  </div>
                  {link.familyId && link.status === 'approved' && <Sharing link={link} />}
                  {['pending', 'approved'].includes(link.status) &&
                    (link.status === 'pending' ? ['approved', 'rejected'] : ['revoked']).map((status) => (
                      <Button
                        key={status}
                        disabled={action.busy}
                        onClick={() => setDecision({ link, status })}
                      >
                        {{ approved: copy.approve, rejected: copy.reject, revoked: copy.revoke }[status]}
                      </Button>
                    ))}
                </div>
              ))}
            </div>
          )
        })}
      {active && (
        <Modal title="Confirm access decision" close={() => setDecision(null)}>
          <p>
            {active.pharmacistName || active.familyName} · {decision.status}
          </p>
          <p>
            {decision.status === 'approved'
              ? active.familyId
                ? 'Allow access to your medication history, future schedules, responses and help messages? Caregivers can see who handles a request. Phone and caregiver list sharing are off by default.'
                : 'This pharmacist can create schedules and read or change prescriptions they assigned to you. Verify their identity first.'
              : 'This person will have no access. Existing prescriptions are retained.'}
          </p>
          <Button
            disabled={action.busy}
            onClick={() =>
              action.run(async () => {
                await respond(active.id, decision.status, !!active.familyId)
                setDecision(null)
              })
            }
          >
            {copy.confirm}
          </Button>
          {action.error && <p role="alert">{action.error}</p>}
        </Modal>
      )}
      {!active && action.error && <p role="alert">{action.error}</p>}
    </section>
  )
}
