import { useContext } from 'react'
import { Session } from '../contexts/Session'
export const useSession = () => useContext(Session)
