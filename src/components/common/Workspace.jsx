import { createContext, useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react'
export const Slots = createContext({})
export function Slot({ name = 'nav', children }) {
  const target = useContext(Slots)[name]
  return target ? createPortal(children, target) : null
}
export function PageHeader({ title, children, subtitle }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children}
    </div>
  )
}
export function SectionHeader({ title, children }) {
  return (
    <div className="section-header">
      <h2>{title}</h2>
      {children}
    </div>
  )
}
export function Status({ value }) {
  return (
    <span className={'status ' + value.toLowerCase().replaceAll(' ', '_')}>{value.replaceAll('_', ' ')}</span>
  )
}
export function Empty({ children }) {
  return (
    <div className="empty">
      <Inbox size={24} />
      {children}
    </div>
  )
}
export function ErrorState({ children }) {
  return (
    <div role="alert">
      {children}{' '}
      <button className="link" onClick={() => location.reload()}>
        Reload
      </button>
    </div>
  )
}
export function Selector({ label, options, children, ...props }) {
  return (
    <label>
      {label}
      <select {...props}>
        {children}
        {options?.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}
export function TextArea({ label, ...props }) {
  return (
    <label>
      {label}
      <textarea rows={3} {...props} />
    </label>
  )
}
export function DataTable({ head, rows, render, empty, caption }) {
  const [page, set] = useState(0)
  const last = Math.max(0, Math.ceil(rows.length / 10) - 1),
    current = Math.min(last, page)
  if (!rows.length) return <Empty>{empty}</Empty>
  return (
    <>
      <table aria-label={caption}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(current * 10, current * 10 + 10).map((r) => (
            <tr key={r.id}>
              {render(r).map((cell, i) => (
                <td key={head[i]} data-title={head[i]}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {last > 0 && (
        <div className="pagination">
          <button aria-label="Previous page" disabled={!current} onClick={() => set(current - 1)}>
            <ChevronLeft />
          </button>
          Page {current + 1} of {last + 1}
          <button aria-label="Next page" disabled={current === last} onClick={() => set(current + 1)}>
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  )
}
export function Toast({ children }) {
  return children ? (
    <p role="status" className="toast">
      {children}
    </p>
  ) : null
}
