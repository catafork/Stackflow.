import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ClipboardPlus, Pill, UsersRound, ChevronRight } from 'lucide-react'
import { Modal } from '../components/common/UI'
import { Navigation } from '../components/common/Navigation'
import { useSession } from '../hooks/useSession'
import { dashboardPath } from '../utils/roles'

const guides = [
  {
    name: 'Pharmacist',
    icon: ClipboardPlus,
    text: 'Organize prescribed medicines and reminder times.',
    detail: 'Request patient approval, record prescribed instructions and review schedule changes.',
  },
  {
    name: 'Patient',
    icon: Pill,
    text: 'Follow your daily routine and confirm each dose.',
    detail: 'Review reminders, record your responses and request help from connected family.',
  },
  {
    name: 'Family member',
    icon: UsersRound,
    text: 'Stay informed when a loved one needs support.',
    detail:
      'With patient approval, review recorded medication responses and coordinate help with other caregivers.',
  },
]

export default function Home() {
  const [guide, set] = useState(null)
  const { role } = useSession()
  return (
    <>
      <Navigation />
      <main className="wrap">
        <section className="hero">
          <div>
            <h1>
              Care beyond
              <br />
              <span>distance.</span>
            </h1>
            <p>
              One place for patients, pharmacists and families in Nepal to stay connected around daily
              medication.
            </p>
            <Link className="button" to={dashboardPath(role)}>
              {role ? 'Open dashboard' : 'Get started'} <ArrowRight size={20} />
            </Link>
          </div>
        </section>
        <section className="guides">
          <h2>Who uses Medi Reminder?</h2>
          <div className="cards">
            {guides.map(({ name, icon: Icon, text }, i) => (
              <button key={name} onClick={() => set(guides[i])}>
                <Icon className="roleIcon" size={28} />
                <ChevronRight className="arrow" size={20} />
                <strong>{name}</strong>
                <span>{text}</span>
              </button>
            ))}
          </div>
        </section>
        {guide && (
          <Modal title={guide.name} close={() => set(null)}>
            <p>{guide.detail}</p>
            <p>Your administrator assigns your role. Keep the patient dashboard open for reminders.</p>
            <Link className="button" to={dashboardPath(role)}>
              {role ? 'Open dashboard' : 'Sign in'}
            </Link>
          </Modal>
        )}
      </main>
    </>
  )
}
