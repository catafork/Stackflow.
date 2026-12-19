import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Home, Pill, Users, Activity, UserRound, ArrowLeft } from 'lucide-react'
import { Slot } from './Workspace'
import { useSession } from '../../hooks/useSession'
import { Button } from './UI'

try {
  if (localStorage.getItem('medi-language') === 'ne') document.documentElement.lang = 'ne'
} catch {
  /* Storage can be blocked */
}
const media = matchMedia('(max-width: 767px)')
const subscribe = (fn) => {
  media.addEventListener('change', fn)
  return () => media.removeEventListener('change', fn)
}
export const useMobile = () => useSyncExternalStore(subscribe, () => media.matches)
const tabs = {
  patient: [
    ['medicines', 'Medicines', Pill],
    ['family', 'Family', Users],
  ],
  pharmacist: [
    ['patients', 'Patients', Users],
    ['medications', 'Prescriptions', Pill],
  ],
  family: [
    ['circle', 'Care Circle', Users],
    ['timeline', 'Activity', Activity],
  ],
}
const ne = {
  Home: 'गृह',
  Medicines: 'औषधि',
  Family: 'परिवार',
  Profile: 'प्रोफाइल',
  Patients: 'बिरामी',
  Prescriptions: 'प्रेस्क्रिप्सन',
  'Care Circle': 'हेरचाह समूह',
  Activity: 'गतिविधि',
  Reports: 'रिपोर्ट',
  Help: 'सहयोग',
  Connections: 'सम्पर्क',
}
export const translate = (label) => (document.documentElement.lang === 'ne' && ne[label]) || label
export function useInitialTab() {
  const { role } = useSession()
  const view = new URLSearchParams(useLocation().search).get('view')
  return tabs[role]?.some(([id]) => id === view) ? view : 'overview'
}
export function MobileNav({ page, navigate, title, back, hidden }) {
  const { role } = useSession()
  const [dock, setDock] = useState(null)
  useEffect(() => {
    if (!dock) return
    const root = document.documentElement
    const observer = new ResizeObserver(([entry]) => {
      if (entry.target.offsetHeight) root.style.setProperty('--dock', entry.target.offsetHeight + 16 + 'px')
    })
    observer.observe(dock)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--dock')
    }
  }, [dock])
  const active =
    {
      reports: 'timeline',
      prescriptions: 'timeline',
      help: 'timeline',
      connections: 'circle',
      details: 'medications',
    }[page] || page
  const items = [['overview', 'Home', Home], ...tabs[role], ['account', 'Profile', UserRound]]
  const heading = title || items.find(([id]) => id === page)?.[1] || page
  function go(id) {
    navigate(id)
    window.scrollTo(0, 0)
    document.getElementById('content')?.focus({ preventScroll: true })
  }
  return (
    <>
      <Slot name="mobileTitle">
        {back && (
          <button className="icon" aria-label="Back" onClick={back}>
            <ArrowLeft />
          </button>
        )}
        <strong>{translate(heading)}</strong>
      </Slot>
      {!hidden && (
        <Slot name="bottom">
          <nav ref={setDock} className="bottom" aria-label="Main navigation">
            {items.map(([id, label, Icon]) => {
              const body = (
                <>
                  <Icon aria-hidden="true" size={21} />
                  {translate(label)}
                </>
              )
              const current = active === id ? 'page' : undefined
              return id === 'account' || !navigate ? (
                <Link
                  key={id}
                  aria-current={current}
                  to={'/' + role + (id === 'account' ? '/account' : id === 'overview' ? '' : '?view=' + id)}
                >
                  {body}
                </Link>
              ) : (
                <button key={id} aria-current={current} onClick={() => go(id)}>
                  {body}
                </button>
              )
            })}
          </nav>
        </Slot>
      )}
    </>
  )
}
let promptEvent
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  promptEvent = event
  window.dispatchEvent(new Event('installready'))
})
export function Preferences() {
  const [error, show] = useState(false)
  const [available, set] = useState(!!promptEvent)
  useEffect(() => {
    const ready = () => set(true)
    window.addEventListener('installready', ready)
    return () => window.removeEventListener('installready', ready)
  }, [])
  return (
    <section className="preferences">
      <label>
        Language / भाषा
        <select
          value={document.documentElement.lang}
          onChange={(e) => {
            try {
              localStorage.setItem('medi-language', e.target.value)
              location.reload()
            } catch {
              show(true)
            }
          }}
        >
          <option value="en">English</option>
          <option value="ne">नेपाली · Navigation and reminders</option>
        </select>
      </label>
      {error && <p role="alert">Language settings require browser storage.</p>}
      <p>Other screens remain in English. Prescribed instructions stay as entered.</p>
      {available && (
        <Button
          onClick={() => {
            const event = promptEvent
            promptEvent = null
            set(false)
            event?.prompt()
          }}
        >
          Install Medi Reminder
        </Button>
      )}
      <p>
        Internet is required to view and save records. Keep the app open for reminders, even after
        installation.
      </p>
    </section>
  )
}
