import { useEffect, useState } from 'react'
import { useSession } from './useSession'
import { watchConnections } from '../services/connectionService'
import { watchPrescriptions } from '../services/medicineService'

export function useConnections() {
  const {
    user: { uid },
    role,
  } = useSession()
  const [state, set] = useState({})
  useEffect(() => {
    let stop,
      revision = 0
    const unsubscribe = watchConnections(
      uid,
      role,
      (links) => {
        stop?.()
        const key = ++revision
        set({ uid, links })
        if (!links || role !== 'pharmacist') return
        const approved = links.filter((l) => l.status === 'approved')
        stop = watchPrescriptions(
          approved,
          (rows) => {
            if (key === revision) set({ uid, links, approved, rows })
          },
          () => {
            if (key === revision) set({ uid, error: true })
          },
        )
      },
      () => {
        revision++
        stop?.()
        set({ uid, error: true })
      },
    )
    return () => {
      revision++
      stop?.()
      unsubscribe()
    }
  }, [uid, role])
  return state.uid === uid ? state : {}
}

export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(task) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (err) {
      setError(err.message || 'Operation failed.')
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}
