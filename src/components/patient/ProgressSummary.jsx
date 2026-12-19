import { patientCopy as copy } from '../../config/patientCopy'
import { progress } from '../../utils/medicationStatus'
export default function ProgressSummary({ rows, now }) {
  const { taken, skipped, total, unconfirmed } = progress(rows, now)
  if (!total) return null
  return (
    <div className="progress">
      <strong>
        {taken} of {total} due marked taken
      </strong>
      <progress aria-label="Marked taken" value={taken} max={total} />
      <p>
        {skipped} skipped · {unconfirmed} unconfirmed · {total - taken - skipped - unconfirmed} awaiting
        response
      </p>
      <small>{copy.disclaimer}</small>
    </div>
  )
}
