import { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  ChevronDown,
  Eye,
  HeartPulse,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Pill,
  Settings,
  Type,
  User,
  Users,
  X,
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
  const [mobileOpen, setMobileOpen] = useState(false);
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
    setMobileOpen(false);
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
    setMobileOpen(false);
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

  const renderPrimaryLinks = () => {
    if (!canNavigateApp) return null;

    return (
      <>
        <NavLink to="/dashboard" className="nav-link" end>
          <LayoutDashboard size={16} />
          <span>Dashboard</span>
        </NavLink>
        <NavLink to="/reminders" className="nav-link">
          <Bell size={16} />
          <span>Reminders</span>
        </NavLink>
        <NavLink to="/medicines" className="nav-link">
          <Pill size={16} />
          <span>Medicines</span>
        </NavLink>
        <NavLink to="/refills" className="nav-link">
          <Package size={16} />
          <span>Refills</span>
        </NavLink>
        <NavLink to="/reports" className="nav-link">
          <BarChart3 size={16} />
          <span>Reports</span>
        </NavLink>
        <NavLink to="/connections" className="nav-link">
          <Users size={16} />
          <span>Connections</span>
        </NavLink>
        <NavLink to="/messages" className="nav-link">
          <MessageSquare size={16} />
          <span>Messages</span>
          {unreadMessages > 0 && (
            <span className="nav-badge-count">
              {unreadMessages > 99 ? '99+' : unreadMessages}
            </span>
          )}
        </NavLink>
      </>
    );
  };

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to={homePath} className="brand">
          <span className="brand-icon" aria-hidden="true">
            <HeartPulse size={20} />
          </span>
          <span>Medi Alarm</span>
        </Link>

        {/* Center Primary Navigation (Desktop) — Equal for ALL users */}
        <nav className="nav-primary" aria-label="Main Navigation">
          {renderPrimaryLinks()}
        </nav>

        {/* Right Utility Controls (Desktop) */}
        <div className="nav-utilities">
          {canNavigateApp && (
            <NavLink
              to="/notifications"
              className="btn btn-secondary btn-sm notif-bell-btn"
              aria-label={`Notification Center${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
              title="Notification Center"
            >
              <Bell size={15} />
              {unreadCount > 0 && (
                <span className="nav-badge-count">{unreadCount > 99 ? '99+' : unreadCount}</span>
              )}
            </NavLink>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => toggleAccessibility('largeText')}
            aria-pressed={accessibility.largeText}
            title={
              accessibility.largeText ? 'Switch to standard text size' : 'Switch to larger text size'
            }
          >
            <Type size={15} />
            <span>{accessibility.largeText ? 'Normal' : 'Larger Text'}</span>
          </button>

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
                    <span className="avatar avatar-xs" aria-hidden="true">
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
                      <span>Profile &amp; Tag</span>
                    </Link>

                    <Link to="/history" className="nav-dropdown-item" role="menuitem">
                      <History size={16} />
                      <span>Medicine History &amp; Audit</span>
                    </Link>

                    <Link to="/notifications?tab=preferences" className="nav-dropdown-item" role="menuitem">
                      <Bell size={16} />
                      <span>Notification Settings</span>
                    </Link>

                    <Link to="/reminders?tab=preferences" className="nav-dropdown-item" role="menuitem">
                      <Bell size={16} />
                      <span>Reminder Preferences</span>
                    </Link>

                    <Link to="/settings" className="nav-dropdown-item" role="menuitem">
                      <Settings size={16} />
                      <span>Account Settings</span>
                    </Link>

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

        {/* Mobile Menu Button */}
        <button
          type="button"
          className="nav-mobile-toggle"
          onClick={() => setMobileOpen((o) => !o)}
          aria-expanded={mobileOpen}
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {/* Mobile Drawer */}
      <div className={`nav-mobile-drawer ${mobileOpen ? 'open' : ''}`}>
        {renderPrimaryLinks()}

        {firebaseUser && userProfile && (
          <>
            <NavLink to="/notifications" className="nav-link">
              <Bell size={16} />
              <span>Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
            </NavLink>
            <NavLink to="/history" className="nav-link">
              <History size={16} />
              <span>History &amp; Audit</span>
            </NavLink>
            <NavLink to="/profile" className="nav-link">
              <User size={16} />
              <span>Profile &amp; Tag</span>
            </NavLink>
            <NavLink to="/settings" className="nav-link">
              <Settings size={16} />
              <span>Account Settings</span>
            </NavLink>
          </>
        )}

        <div className="flex-row mt-1">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ flex: 1 }}
            onClick={() => toggleAccessibility('largeText')}
          >
            <Type size={15} />
            <span>{accessibility.largeText ? 'Normal Text' : 'Larger Text'}</span>
          </button>

          {firebaseUser ? (
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              style={{ flex: 1 }}
              onClick={handleLogout}
            >
              <LogOut size={15} />
              <span>Sign Out</span>
            </button>
          ) : (
            <>
              <NavLink to="/login" className="btn btn-secondary btn-sm" style={{ flex: 1 }}>
                Sign In
              </NavLink>
              <NavLink to="/register" className="btn btn-primary btn-sm" style={{ flex: 1 }}>
                Create Account
              </NavLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
