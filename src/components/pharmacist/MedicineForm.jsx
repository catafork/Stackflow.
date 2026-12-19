import { IssueInvite } from '../common/Invitation'
import { useMobile } from '../common/Mobile'
import { Modal } from '../common/UI'
import { useState, useEffect, useRef } from 'react'
import { Button, Field } from '../common/UI'
import SchedulePreview from './SchedulePreview'
import { TextArea, Selector } from '../common/Workspace'
import { meals, plan } from '../../utils/medicationScheduler'
import { savePrescription } from '../../services/medicineService'
import { useAction } from '../../hooks/useClinical'

export default function MedicineForm({ patients, initial, selected, done }) {
  const mobile = useMobile()
  const [step, show] = useState(1)
  const [discard, ask] = useState(false)
  const heading = useRef(null)
  const [id, newId] = useState(() => initial?.id || crypto.randomUUID())
  const [connection, setConnection] = useState(initial?.connectionId || selected || '')
  const [times, setTimes] = useState(initial?.times || [''])
  const [image, setImage] = useState(initial?.image || '')
  const [preview, setPreview] = useState(null)
  const [drafts, queue] = useState([])
  const [saved, count] = useState(0)
  const { busy, error, run } = useAction()
  const patient = patients.find((item) => item.id === connection)
  const zone = initial?.timeZone || patient?.timeZone
  const field = (key, label, props = {}) => (
    <Field name={key} label={label} defaultValue={initial?.[key]} {...props} />
  )
  const amount = { type: 'number', min: '0.00000001', step: 'any', inputMode: 'decimal' }
  useEffect(() => {
    const protect = (e) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [])
  useEffect(() => {
    if (mobile) {
      heading.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [step, preview, mobile])
  function review(event) {
    event.preventDefault()
    if (busy) return
    if (mobile) {
      for (const field of event.currentTarget.elements) {
        if (field.closest('[hidden]')) continue
        if (field.willValidate && !field.reportValidity()) return
      }
      if (step < 4) {
        show(step + 1)
        return
      }
    }
    const values = Object.fromEntries(new FormData(event.currentTarget))
    run(() => {
      if (!patient) throw new Error('Select an approved patient.')
      setPreview(plan({ ...values, times, image }, zone))
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
  }
  function upload(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    run(async () => {
      if (file.size > 102400 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
        throw new Error('Select a PNG, JPEG or WebP up to 100 KB.')
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(new Error('Image could not be read.'))
        reader.readAsDataURL(file)
      })
      setImage(data)
    })
  }
  return (
    <section className={mobile ? 'wizard' : ''}>
      {mobile && (
        <>
          <progress aria-label="Prescription steps" max="5" value={preview ? 5 : step} />
          <p aria-live="polite">Step {preview ? 5 : step} of 5</p>
        </>
      )}
      <h2 tabIndex={-1} ref={heading}>
        {mobile && !preview
          ? ['', 'Select patient', 'Medication and dosage', 'Treatment schedule', 'Supply and instructions'][
              step
            ]
          : preview
            ? 'Review schedule'
            : initial
              ? 'Edit future schedule'
              : 'Create medication schedule'}
      </h2>
      {drafts.length > 0 && !preview && (
        <p>
          {drafts.length} prepared for {patient?.patientName}
        </p>
      )}
      <form noValidate={mobile} key={id} onSubmit={review} hidden={!!preview}>
        <label hidden={mobile && step !== 1}>
          Authorized patient
          <select
            required
            disabled={!!initial || !!drafts.length}
            value={connection}
            onChange={(e) => setConnection(e.target.value)}
          >
            <option value="">Choose patient</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.patientName} · {p.patientId.slice(-6)}
              </option>
            ))}
          </select>
        </label>
        <fieldset hidden={mobile && step !== 2}>
          <legend>Medicine and dosage</legend>
          <div className="pair">
            {field('medicine', 'Medicine name', { maxLength: 120 })}
            <Field
              label="Optional image · up to 100 KB"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              required={false}
              onChange={upload}
            />
            {image && (
              <div>
                <img alt="Selected medicine" src={image} />
                <Button onClick={() => setImage('')}>Remove image</Button>
              </div>
            )}
            {field('dosage', 'Prescribed dosage', amount)}
            {field('unit', 'Dosage unit', { maxLength: 32 })}
            <Selector
              label="Meal instructions"
              name="meal"
              required
              defaultValue={initial?.meal || ''}
              options={meals.map((m) => [m, m])}
            >
              <option value="">Choose instructions</option>
            </Selector>
          </div>
        </fieldset>
        <fieldset hidden={mobile && step !== 3}>
          <legend>Treatment schedule</legend>
          <div className="pair">
            {field('start', 'Treatment start', { type: 'date' })}
            {field('end', 'Treatment end', { type: 'date' })}
            <label>
              Frequency per day
              <select
                name="frequency"
                value={times.length}
                onChange={(e) =>
                  setTimes(Array.from({ length: Number(e.target.value) }, (_, i) => times[i] || ''))
                }
              >
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i}>{i + 1}</option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset hidden={mobile && step !== 3}>
          <legend>Reminder times {zone && '· ' + zone}</legend>
          <div className="pair">
            {times.map((time, i) => (
              <Field
                label={'Time ' + (i + 1)}
                key={i}
                type="time"
                value={time}
                onChange={(e) => setTimes(times.map((t, index) => (index === i ? e.target.value : t)))}
              />
            ))}
          </div>
        </fieldset>
        <fieldset hidden={mobile && step !== 4}>
          <legend>Supply and instructions</legend>
          {field('stockUnit', 'Supply unit (tablets, capsules, mL or other)', {
            maxLength: 32,
            defaultValue: initial?.stockUnit || 'units',
            readOnly: !!initial,
          })}
          {initial && <p>Record refills separately in prescription details.</p>}
          <div className="pair">
            {field('supplied', 'Quantity supplied', { ...amount, readOnly: !!initial })}
            {field('quantity', 'Quantity per scheduled dose', amount)}
          </div>
          <TextArea
            label="Additional prescription instructions"
            maxLength="1500"
            name="instructions"
            defaultValue={initial?.instructions}
          />
        </fieldset>
        <p>
          Record the prescription as provided. Up to 200 doses per course. Only future times are scheduled.
        </p>
        <div className="actions">
          {mobile && step > 1 && (
            <Button className="secondary" disabled={busy} onClick={() => show(step - 1)}>
              Back
            </Button>
          )}
          <Button type="submit" disabled={busy}>
            {mobile && step < 4 ? 'Continue' : 'Preview schedule'}
          </Button>
          <Button disabled={busy} className="button secondary" onClick={() => ask(true)}>
            Cancel
          </Button>
        </div>
      </form>
      {preview && (
        <>
          <p>
            {patient?.patientName} · {patient?.patientId}
          </p>
          {[...drafts, { ...preview, id }].map((item, i) => (
            <div key={item.id}>
              <SchedulePreview rx={item.details} count={item.instants.length} />
              {i < saved ? (
                <p>Saved</p>
              ) : (
                i < drafts.length && (
                  <Button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => queue(drafts.filter((d) => d.id !== item.id))}
                  >
                    Remove {item.details.medicine}
                  </Button>
                )
              )}
            </div>
          ))}
          {!initial && !drafts.length && (
            <div className="invite-actions">
              <p>For patient review, create a QR instead of saving directly. One medicine per invitation.</p>
              <IssueInvite
                type="activation"
                disabled={busy || !patient || preview.details.timeZone !== zone}
                resource={{ connectionId: connection, form: preview.details }}
                onIssued={() => done('Activation invitation created. Waiting for patient confirmation.')}
              />
            </div>
          )}
          {!initial && saved === 0 && (
            <Button
              className="button secondary"
              disabled={busy}
              onClick={() => {
                queue([...drafts, { ...preview, id }])
                newId(crypto.randomUUID())
                show(1)
                setTimes([''])
                setImage('')
                setPreview(null)
              }}
            >
              Prepare another medicine
            </Button>
          )}
          {!!drafts.length && (
            <p>
              Each medicine saves separately. {saved} of {drafts.length + 1} saved.
            </p>
          )}
          <div className="actions">
            <Button
              disabled={busy || !patient || preview.details.timeZone !== zone}
              onClick={() =>
                run(async () => {
                  const batch = [...drafts, { ...preview, id }]
                  for (let i = saved; i < batch.length; i++) {
                    const entry = batch[i]
                    if (entry.instants[0] <= Date.now() || entry.details.timeZone !== zone)
                      throw new Error('A reminder time or time zone changed. Review remaining schedules.')
                    await savePrescription(entry.id, connection, entry.details, initial?.version)
                    count(i + 1)
                  }
                  done('Schedule saved.')
                })
              }
            >
              {busy ? 'Saving…' : 'Confirm and save'}
            </Button>
            <Button
              className="button secondary"
              disabled={busy}
              onClick={() => {
                show(4)
                setPreview(null)
              }}
            >
              Back to form
            </Button>
          </div>
        </>
      )}
      {discard && (
        <Modal title="Discard unsaved changes?" close={() => ask(false)}>
          <p>Unsaved medicines in this draft will be lost. Saved prescriptions will stay on file.</p>
          <div className="actions">
            <Button onClick={() => ask(false)}>Keep editing</Button>
            <Button className="danger" onClick={() => done()}>
              Discard draft
            </Button>
          </div>
        </Modal>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
