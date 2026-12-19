import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { SessionProvider } from './contexts/Session'
import { Account, ProtectedDashboard } from './components/common/Dashboard'
import Home from './pages/Home'
import Login from './pages/Login'
import { Loading } from './components/common/UI'
const Pharmacist = lazy(() => import('./pages/PharmacistDashboard'))
const Patient = lazy(() => import('./pages/PatientDashboard'))
const Family = lazy(() => import('./pages/FamilyDashboard'))
import './styles/main.css'
import './styles/pharmacist.css'
import './styles/patient.css'
import './styles/family.css'
import './styles/mobile.css'
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('/sw.js').catch(() => console.warn('Static caching unavailable')),
  )
}

const dashboards = { pharmacist: Pharmacist, patient: Patient, family: Family }

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Home />} />
            {['login', 'register', 'recover'].map((mode) => (
              <Route key={mode} path={'/' + mode} element={<Login key={mode} mode={mode} />} />
            ))}
            {Object.entries(dashboards).map(([role, Page]) => (
              <Route key={role} path={role} element={<ProtectedDashboard required={role} />}>
                <Route index element={<Page />} />
                <Route path="account" element={<Account />} />
              </Route>
            ))}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
)
