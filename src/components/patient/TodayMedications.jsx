import { patientCopy as copy } from '../../config/patientCopy'
import MedicineCard from './MedicineCard'
import ProgressSummary from './ProgressSummary'
export default function TodayMedications({ rows, now, zone, open }) {
  return (
    <section>
      <h2>{copy.medicines}</h2>
      <ProgressSummary rows={rows} now={now} />
      {!rows.length && <p>{copy.noMedicines}</p>}
      {rows.map((row, index) => {
        const period = (r) => {
          const hour = Number(
            new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(
              r.scheduledAt.toMillis(),
            ),
          )
          return hour < 5
            ? copy.early
            : hour < 12
              ? copy.morning
              : hour < 17
                ? copy.afternoon
                : hour < 21
                  ? copy.evening
                  : copy.night
        }
        return (
          <div key={row.id}>
            {(!index || period(rows[index - 1]) !== period(row)) && <h3>{period(row)}</h3>}
            <MedicineCard row={row} zone={zone} open={open} />
          </div>
        )
      })}
    </section>
  )
}
