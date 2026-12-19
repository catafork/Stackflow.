import { useState, useEffect } from 'react'
import { Button, Modal } from '../common/UI'
import { useAction } from '../../hooks/useClinical'
import { disconnect, watchRows } from '../../services/connectionService'
import { EventHistory } from './EventHistory'

export default function Circle({ link }) {
  const [roster, set] = useState(null)
  const [confirm, ask] = useState(false)
  const { run, busy, error } = useAction()
  useEffect(() => {
    if (!link.showCircle) return
    return watchRows('users/' + link.patientId + '/careCircle', {}, set, () => set('error'))
  }, [link.patientId, link.showCircle])
  return (
    <section>
      <h2>Care circle</h2>
      {link.monitoring && (
        <EventHistory link={link} entityId={link.id} scope="connection" title="Connection history" />
      )}
      {!link.showCircle ? (
        <p>The patient has not shared the caregiver list.</p>
      ) : roster === 'error' ? (
        <p role="alert">Unable to load the circle.</p>
      ) : !roster ? (
        <p>Loading caregivers…</p>
      ) : (
        <ul>
          {roster.map((item) => (
            <li key={item.id}>
              {item.name}
              {item.id === link.familyId ? ' (you)' : ''}
            </li>
          ))}
        </ul>
      )}
      <Button className="button leave" onClick={() => ask(true)}>
        Disconnect
      </Button>
      {confirm && (
        <Modal title="Disconnect from patient?" busy={busy} close={() => ask(false)}>
          <p>
            You will lose access to {link.patientName}. Any requests you are handling will return to pending.
          </p>
          <Button disabled={busy} onClick={() => run(() => disconnect(link))}>
            Confirm disconnect
          </Button>
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </section>
  )
}
