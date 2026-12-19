import { BellRing, HeartPulse, Pill, ShieldCheck, Users } from 'lucide-react';
import '../../styles/auth.css';

export default function AuthLayout({ children }) {
  return (
    <div className="auth-shell">
      <aside className="auth-brand-panel" aria-label="Medi Reminder overview">
        <div className="auth-brand-top">
          <div className="auth-brand-logo">
            <div className="auth-logo-badge" aria-hidden="true">
              <HeartPulse size={24} strokeWidth={2.2} />
              <Pill size={16} strokeWidth={2.2} className="auth-logo-pill" />
            </div>
            <span className="auth-brand-title">Medi Reminder</span>
          </div>

          <div className="auth-illustration" aria-hidden="true">
            <div className="auth-illustration-ring" />
            <div className="auth-illustration-center">
              <Pill size={34} strokeWidth={2} />
            </div>
            <div className="auth-illustration-orbit auth-orbit-1">
              <BellRing size={18} />
            </div>
            <div className="auth-illustration-orbit auth-orbit-2">
              <Users size={18} />
            </div>
            <div className="auth-illustration-orbit auth-orbit-3">
              <ShieldCheck size={18} />
            </div>
          </div>

          <h1 className="auth-hero-heading">
            Smart medicine schedules &amp; connected family care.
          </h1>
          <p className="auth-hero-subtitle">
            Stay on top of prescribed daily doses with pharmacist-managed schedules and
            peace of mind for loved ones.
          </p>
        </div>

        <ul className="auth-highlights">
          <li className="auth-highlight-item">
            <span className="auth-highlight-icon" aria-hidden="true">
              <BellRing size={18} />
            </span>
            <span>Medicine reminders</span>
          </li>
          <li className="auth-highlight-item">
            <span className="auth-highlight-icon" aria-hidden="true">
              <Users size={18} />
            </span>
            <span>Family care</span>
          </li>
          <li className="auth-highlight-item">
            <span className="auth-highlight-icon" aria-hidden="true">
              <ShieldCheck size={18} />
            </span>
            <span>Real-time updates</span>
          </li>
        </ul>
      </aside>

      <main className="auth-form-panel">
        <div className="auth-mobile-header">
          <div className="auth-logo-badge auth-logo-badge-sm" aria-hidden="true">
            <HeartPulse size={20} strokeWidth={2.2} />
            <Pill size={13} strokeWidth={2.2} className="auth-logo-pill" />
          </div>
          <span className="auth-mobile-brand">Medi Reminder</span>
        </div>

        <div className="auth-card">{children}</div>
      </main>
    </div>
  );
}
