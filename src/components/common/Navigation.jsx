import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Brand } from './UI'
import { useSession } from '../../hooks/useSession'
import { dashboardPath } from '../../utils/roles'

export function Navigation() {
  const { role } = useSession()
  return (
    <header className="wrap">
      <Brand />
      <Link className="button" to={dashboardPath(role)}>
        {role ? 'Dashboard' : 'Sign in'} <ArrowRight size={18} />
      </Link>
    </header>
  )
}
