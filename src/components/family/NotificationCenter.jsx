import { useEffect, useState } from 'react'
import { Bell } from 'lucide-react'
import { Slot } from '../common/Workspace'
import { Button, Modal } from '../common/UI'
import { watchNotices, markRead, notificationLabels } from '../../services/notificationService'
import { useAction } from '../../hooks/useClinical'
import { formatTime, labels } from '../../utils/medicationStatus'

export default function NotificationCenter({ links, select }) {
  const [open, setOpen] = useState(false)
  const [groups, setGroups] = useState({})
  const [category, filter] = useState('')
  const [unread, toggle] = useState(false)
  const { busy, error, run } = useAction()
  useEffect(() => {
    let live = true
    setGroups({})
    const stops = links.map((link) => {
      const write = (rows) => {
        if (live) setGroups((prev) => ({ ...prev, [link.grantId]: rows }))
      }
      return watchNotices(link, write, () => write('error'))
    })
    return () => {
      live = false
      stops.forEach((stop) => stop())
    }
  }, [links])
  const items = links
    .flatMap((link) =>
      Array.isArray(groups[link.grantId]) ? groups[link.grantId].map((row) => ({ ...row, link })) : [],
    )
    .sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())
  const loading = links.some((link) => !groups[link.grantId])
  const visible = items.filter((n) => (!category || n.action === category) && (!unread || !n.readAt))
  const failed = links.some((link) => groups[link.grantId] === 'error')
  return (
    <Slot name="inbox">
      <div className="inbox">
        <button className="icon" aria-label="Notifications" onClick={() => setOpen(true)}>
          <Bell size={20} />
          <span aria-live="polite" className="sr">
            {loading
              ? 'Loading…'
              : failed
                ? 'Check access'
                : items.filter((i) => !i.readAt).length + ' unread'}
          </span>
          {(failed || items.some((i) => !i.readAt)) && <i />}
        </button>
        {open && (
          <Modal drawer title="Notifications" close={() => setOpen(false)}>
            <p>
              {loading ? 'Loading…' : items.filter((i) => !i.readAt).length + ' unread'} · Latest 60 per
              patient
            </p>
            {failed && <p role="alert">Some notifications could not be loaded.</p>}
            <div className="care-grid">
              <label>
                Notification category
                <select value={category} onChange={(e) => filter(e.target.value)}>
                  <option value="">All categories</option>
                  {Object.entries(notificationLabels).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="inline">
                <input type="checkbox" checked={unread} onChange={(e) => toggle(e.target.checked)} />
                Unread only
              </label>
            </div>

            {!visible.length && !loading && !failed && <p>No matching notifications.</p>}
            {error && <p role="alert">{error}</p>}
            {visible.map((n) => (
              <article key={n.id} className={n.readAt ? '' : 'unread'}>
                <strong>
                  {n.link.patientName} · {notificationLabels[n.action] || 'Update'}
                </strong>
                <p>
                  {[
                    n.medicine,
                    labels[n.status],
                    { create: 'Created', edit: 'Updated', discontinue: 'Discontinued' }[n.change],
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <p>
                  {formatTime(n.createdAt.toMillis(), n.link.timeZone, true)} · {n.readAt ? 'Read' : 'Unread'}
                </p>
                <div className="care-actions">
                  <button
                    onClick={() => {
                      setOpen(false)
                      select(
                        n.link.id,
                        {
                          help: 'help',
                          escalation: 'help',
                          supply:'prescriptions',
                          prescription: 'prescriptions',
                          approved: 'circle',
                          medication: 'timeline',
                        }[n.action] || 'overview',
                      )
                    }}
                  >
                    View patient
                  </button>
                  {!n.readAt && (
                    <Button disabled={busy} onClick={() => run(() => markRead(n))}>
                      Mark read
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </Modal>
        )}
      </div>
    </Slot>
  )
}
