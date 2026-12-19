import { createContext, useEffect, useState } from 'react'
import { auth } from '../config/firebase'
import { watchSession } from '../services/auth'
import { watchProfile } from '../services/profiles'
import { roles } from '../utils/roles'

export const Session = createContext(null)

export function SessionProvider({ children }) {
  const [state, set] = useState({ status: auth ? 'loading' : 'setup' })
  useEffect(() => {
    if (!auth) return
    let unsubscribe
    let revision = 0
    const stop = watchSession(
      (user) => {
        unsubscribe?.()
        const current = ++revision
        if (!user) return set({ status: 'guest' })
        const update = (next) => {
          if (revision === current) set({ ...next, user })
        }
        update({ status: 'loading' })
        unsubscribe = watchProfile(
          user.uid,
          (profile, offline) => {
            if (offline) return update({ status: 'checking' })
            if (!roles.includes(profile?.role)) return update({ status: 'unassigned' })
            update({
              status: 'ready',
              role: profile.role,
              reminderPolicy: profile.reminderPolicy,
              timeZone: profile.timeZone,
              connectionCodeHash: profile.connectionCodeHash,
              connectionCode: profile.connectionCode,
              displayName: profile.displayName,
              codeExpiresAt: profile.codeExpiresAt,
            })
          },
          () => update({ status: 'error' }),
        )
      },
      () => {
        revision++
        unsubscribe?.()
        set({ status: 'error' })
      },
    )
    return () => {
      revision++
      stop()
      unsubscribe?.()
    }
  }, [])
  return <Session.Provider value={state}>{children}</Session.Provider>
}
