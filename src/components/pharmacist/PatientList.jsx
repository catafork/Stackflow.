import { IssueInvite } from '../common/Invitation'
import { Status, DataTable } from '../common/Workspace'
import { useState } from 'react'
import { Button, Field } from '../common/UI'
import { requestAccess } from '../../services/connectionService'
import { useAction } from '../../hooks/useClinical'

export default function PatientList({ links, view, rows }) {
  const [term, setTerm] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const { run, busy, error } = useAction()
  const visible = links.filter((l) =>
    [l.patientName, l.patientId, l.status].join(' ').toLowerCase().includes(term.toLowerCase()),
  )
  return (
    <section>
      <h2>Patients and requests</h2>
      <div className="invite-actions">
        <IssueInvite type="pharmacy" />
      </div>
      <form
        className="actions"
        onSubmit={(e) => {
          e.preventDefault()
          setSent(false)
          run(async () => {
            const result = await requestAccess(code)
            setCode('')
            setSent(result.id)
          })
        }}
      >
        <Field
          label="Patient connection code"
          autoComplete="off"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <Button type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Request access'}
        </Button>
      </form>
      {links.some((l) => l.id === sent && l.status === 'pending') && (
        <p role="status">Request sent. Awaiting patient approval.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <Field
        required={false}
        label="Search by patient, UID or status"
        type="search"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      <DataTable
        caption="Patients and requests"
        head={['Patient', 'Access', 'Prescriptions', 'Actions']}
        rows={visible}
        empty={links.length ? 'No matching patients.' : 'No connection requests yet.'}
        render={(link) => [
          <>
            <strong>{link.patientName || 'Request · ' + link.createdAt.toDate().toLocaleDateString()}</strong>
            <small>ID ending {link.patientId.slice(-6)}</small>
          </>,
          <Status key="access" value={link.status} />,
          link.status === 'approved' ? rows.filter((r) => r.connectionId === link.id).length : '—',
          link.status === 'approved' ? (
            <Button className="button secondary" onClick={() => view(link.id)}>
              View medications
            </Button>
          ) : (
            '—'
          ),
        ]}
      />
    </section>
  )
}
