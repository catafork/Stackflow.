export default function SchedulePreview({ rx, count }) {
  return (
    <div className="preview">
      {rx.image && <img src={rx.image} alt={'Medicine: ' + rx.medicine} />}
      <h3>
        {rx.medicine} · {rx.dosage} {rx.unit}
      </h3>
      <p>
        {rx.start} – {rx.end} inclusive
      </p>
      <p>
        {rx.frequency} per day · {rx.times.join(', ')} · {rx.timeZone}
      </p>
      <p>{rx.meal}</p>
      <p>
        Supplied: {rx.supplied} {rx.stockUnit} · Per dose: {rx.quantity}
      </p>
      {rx.instructions && <p className="notes">{rx.instructions}</p>}
      {count != null && <p>{count} future time slots. Past doses and existing responses stay unchanged.</p>}
    </div>
  )
}
