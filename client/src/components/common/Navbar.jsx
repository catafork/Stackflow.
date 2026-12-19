import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  Eye,
  HeartPulse,
  Home,
  LogOut,
  MessageSquare,
  Pill,
  Settings,
  Type,
  User,
  Users,
} from 'lucide-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { usePresenceHeartbeat, useUnreadMessagesBadge } from '../../hooks/useMessaging';
import { useNotifications } from '../../hooks/useNotifications';
import { logoutUser } from '../../services/authService';
import { getDashboardPathForUser, getProfileTagLabel } from '../../utils/validation';

export function Navbar() {
  const { firebaseUser, userProfile, accessibility, toggleAccessibility } = useAuth();
  const { unreadCount } = useNotifications();
  const unreadMessages = useUnreadMessagesBadge();
  const navigate = useNavigate();
  const location = useLocation();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const homePath = firebaseUser
    ? getDashboardPathForUser(firebaseUser, userProfile)
    : '/login';

  const canNavigateApp =
    Boolean(firebaseUser) &&
    Boolean(userProfile) &&
    firebaseUser.emailVerified &&
    userProfile.accountStatus !== 'suspended';

  usePresenceHeartbeat(canNavigateApp);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logoutUser();
    navigate('/login');
  };

  const firstName = (userProfile?.fullName || firebaseUser?.displayName || 'Account')
    .trim()
    .split(/\s+/)[0];
  const initials = (userProfile?.fullName || firebaseUser?.email || 'U')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const profileTagLabel = getProfileTagLabel(userProfile?.profileTag || userProfile?.role);

  return (
    <>
      <header className="navbar">
        <div className="navbar-inner">
          <Link to={homePath} className="brand">
            <span className="brand-icon" aria-hidden="true">
              <HeartPulse size={20} />
            </span>
            <span>Medi Alarm</span>
          </Link>

          {/* Clean 5-Destination Primary Navigation (Desktop) */}
          {canNavigateApp && (
            <nav className="nav-primary" aria-label="Main Navigation">
              <NavLink to="/dashboard" className="nav-link" end>
                <Home size={16} />
                <span>Home</span>
              </NavLink>
              <NavLink to="/medicines" className="nav-link">
                <Pill size={16} />
                <span>Medicines</span>
              </NavLink>
              <NavLink to="/connections" className="nav-link">
                <Users size={16} />
                <span>Family</span>
              </NavLink>
              <NavLink to="/messages" className="nav-link">
                <MessageSquare size={16} />
                <span>Messages</span>
                {unreadMessages > 0 && (
                  <span className="unread-badge-red">
                    {unreadMessages > 99 ? '99+' : unreadMessages}
                  </span>
                )}
              </NavLink>
              <NavLink to="/profile" className="nav-link">
                <User size={16} />
                <span>Profile</span>
              </NavLink>
            </nav>
          )}

          {/* Right Clean Utility Controls */}
          <div className="flex-row" style={{ gap: '0.55rem' }}>
            {canNavigateApp && (
              <NavLink
                to="/notifications"
                className="notif-bell-icon-btn"
                aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
                title="Notifications"
              >
                <Bell size={19} />
                {unreadCount > 0 && (
                  <span className="unread-badge-red">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </NavLink>
            )}

            <div className="nav-utilities">
              {firebaseUser ? (
                userProfile ? (
                  <div className="nav-user-menu" ref={menuRef}>
                    <button
                      type="button"
                      className="nav-user-trigger"
                      onClick={() => setMenuOpen((o) => !o)}
                      aria-expanded={menuOpen}
                      aria-haspopup="menu"
                    >
                      {userProfile.profileImage ? (
                        <img
                          src={userProfile.profileImage}
                          alt={userProfile.fullName}
                          className="avatar avatar-xs"
                        />
                      ) : (
                        <span className="avatar avatar-xs avatar-teal" aria-hidden="true">
                          {initials}
                        </span>
                      )}
                      <span>{firstName}</span>
                      <ChevronDown size={15} color="var(--text-muted)" />
                    </button>

                    {menuOpen && (
                      <div className="nav-dropdown" role="menu">
                        <div className="nav-dropdown-header">
                          <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                            {userProfile.fullName}
                          </div>
                          <div className="mt-1">
                            <span className="badge badge-info">{profileTagLabel}</span>
                          </div>
                        </div>

                        <Link to="/profile" className="nav-dropdown-item" role="menuitem">
                          <User size={16} />
                          <span>Profile &amp; Care Hub</span>
                        </Link>

                        <Link to="/settings" className="nav-dropdown-item" role="menuitem">
                          <Settings size={16} />
                          <span>Account Settings</span>
                        </Link>

                        <button
                          type="button"
                          className="nav-dropdown-item"
                          role="menuitem"
                          onClick={() => toggleAccessibility('largeText')}
                        >
                          <Type size={16} />
                          <span>{accessibility.largeText ? 'Standard Text' : 'Larger Text'}</span>
                        </button>

                        <button
                          type="button"
                          className="nav-dropdown-item"
                          role="menuitem"
                          onClick={() => toggleAccessibility('highContrast')}
                        >
                          <Eye size={16} />
                          <span>
                            {accessibility.highContrast ? 'Standard Contrast' : 'High Contrast'}
                          </span>
                        </button>

                        <div className="divider" style={{ margin: '0.25rem 0' }} />

                        <button
                          type="button"
                          className="nav-dropdown-item danger"
                          role="menuitem"
                          onClick={handleLogout}
                        >
                          <LogOut size={16} />
                          <span>Sign Out</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleLogout}>
                    <LogOut size={15} />
                    <span>Sign Out</span>
                  </button>
                )
              ) : (
                <>
                  <NavLink to="/login" className="btn btn-ghost btn-sm">
                    Sign In
                  </NavLink>
                  <NavLink to="/register" className="btn btn-primary btn-sm">
                    Create Account
                  </NavLink>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Clean 5-Tab Bottom Navigation Bar on Mobile (Inspired by Sample UI) */}
      {canNavigateApp && (
        <nav className="bottom-nav" aria-label="Mobile Navigation">
          <NavLink to="/dashboard" className="bottom-nav-item" end>
            <span className="bottom-nav-icon">
              <Home size={20} />
            </span>
            <span>Home</span>
          </NavLink>

          <NavLink to="/medicines" className="bottom-nav-item">
            <span className="bottom-nav-icon">
              <Pill size={20} />
            </span>
            <span>Medicines</span>
          </NavLink>

          <NavLink to="/connections" className="bottom-nav-item">
            <span className="bottom-nav-icon">
              <Users size={20} />
            </span>
            <span>Family</span>
          </NavLink>

          <NavLink to="/messages" className="bottom-nav-item">
            <span className="bottom-nav-icon">
              <MessageSquare size={20} />
              {unreadMessages > 0 && (
                <span className="unread-badge-red">
                  {unreadMessages > 99 ? '99+' : unreadMessages}
                </span>
              )}
            </span>
            <span>Messages</span>
          </NavLink>

          <NavLink to="/profile" className="bottom-nav-item">
            <span className="bottom-nav-icon">
              <User size={20} />
            </span>
            <span>Profile</span>
          </NavLink>
        </nav>
      )}
    </>
  );
}
