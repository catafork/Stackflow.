import { Selector, Status, DataTable } from '../common/Workspace'
import { useState } from 'react'
import { Button, Field } from '../common/UI'
import { stateOf } from '../../utils/medicationScheduler'

export default function MedicineList({ rows, patients, selected, select, open }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const matches = rows.filter(
    (row) =>
      (!selected || row.connectionId === selected) &&
      (!status || stateOf(row) === status) &&
      [row.medicine, row.patientName, row.patientId]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  return (
    <section>
      <h2>Medications</h2>
      <div className="filters">
        <Field
          type="search"
          required={false}
          label="Search medications or patients"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Selector
          label="Patient"
          value={selected}
          onChange={(e) => select(e.target.value)}
          options={patients.map((p) => [p.id, p.patientName + ' · ' + p.patientId.slice(-6)])}
        >
          <option value="">All authorized patients</option>
        </Selector>
        <Selector
          label="Schedule status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={['Active', 'Upcoming', 'Completed', 'Discontinued'].map((s) => [s, s])}
        >
          <option value="">All statuses</option>
        </Selector>
      </div>
      <DataTable
        caption="Prescriptions"
        rows={matches}
        head={['Medication', 'Patient', 'Treatment dates', 'Status', 'Review']}
        empty="No medications match this view."
        render={(rx) => [
          <>
            <strong>{rx.medicine}</strong>{rx.stock?.alert && <small>Review supply</small>}
            <small>
              {rx.dosage} {rx.unit} · {rx.frequency} per day
            </small>
          </>,
          rx.patientName,
          <>
            {rx.start}
            <small>to {rx.end}</small>
          </>,
          <Status key="status" value={stateOf(rx)} />,
          <Button key="details" className="button secondary" onClick={() => open(rx)}>
            Details
          </Button>,
        ]}
      />
    </section>
  )
}
