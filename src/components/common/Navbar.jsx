import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HeartPulse, LogOut, Pill } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import '../../styles/navbar.css';

const ROLE_LABELS = {
  patient: 'Patient',
  family: 'Family Member',
  pharmacist: 'Pharmacist',
};

function getInitials(name, email) {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export default function Navbar() {
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const displayName = profile?.name || user?.displayName || user?.email || 'User';
  const roleLabel = ROLE_LABELS[profile?.role] || 'Member';
  const initials = getInitials(profile?.name || user?.displayName, user?.email);

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch {
      setSigningOut(false);
    }
  }

  return (
    <header className="nav-header">
      <div className="nav-inner">
        <div className="nav-brand">
          <div className="nav-logo" aria-hidden="true">
            <HeartPulse size={20} strokeWidth={2.2} />
            <Pill size={14} strokeWidth={2.2} className="nav-logo-accent" />
          </div>
          <span className="nav-brand-name">Medi Reminder</span>
        </div>

        <div className="nav-user-area">
          <div className="nav-user-chip">
            <span className="nav-avatar" aria-hidden="true">
              {initials}
            </span>
            <div className="nav-user-meta">
              <span className="nav-user-name">{displayName}</span>
              <span className="nav-role-badge">{roleLabel}</span>
            </div>
          </div>

          <button
            type="button"
            className="nav-logout-btn"
            onClick={handleLogout}
            disabled={signingOut}
            aria-label="Sign out"
          >
            <LogOut size={18} aria-hidden="true" />
            <span>{signingOut ? 'Signing out...' : 'Logout'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
