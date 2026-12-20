import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Bell,
  FileText,
  Menu,
  ClipboardList,
  Eye,
  Globe,
  Home,
  LogOut,
  MessageSquare,
  Moon,
  PhoneCall,
  Pill,
  Settings,
  Sun,
  Type,
  User,
  Users,
} from 'lucide-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useThrottledCallback } from '../../hooks/useDebounce';
import { usePresenceHeartbeat, useUnreadMessagesBadge } from '../../hooks/useMessaging';
import { getLocalizedProfileTagLabel } from '../../i18n/translations';
import { logoutUser } from '../../services/authService';
import { canAccessPharmacistDashboard } from '../../utils/platform';
import { getDashboardPathForUser } from '../../utils/validation';
import { NotificationPopover } from '../notifications/NotificationPopover';

export function Navbar() {
  const { firebaseUser, userProfile } = useAuth();
  const { settings, language, resolvedTheme, updateSettings, t } = usePreferences();
  const unreadMessages = useUnreadMessagesBadge();
  const navigate = useNavigate();
  const location = useLocation();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const trigger = useRef(null);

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
  }, [location.key]);

  const handleWindowResize = useThrottledCallback(() => {
    setMenuOpen(false);
  }, 200);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', handleWindowResize, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', handleWindowResize);
    };
  }, [menuOpen, handleWindowResize]);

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
  const profileTagLabel = getLocalizedProfileTagLabel(
    userProfile?.profileTag || userProfile?.role,
    language
  );
  const showWebPharmacistNav = canAccessPharmacistDashboard(userProfile);

  const handleToggleLanguage = () => {
    updateSettings({ language: language === 'ne' ? 'en' : 'ne' });
  };

  return (
    <>
      {import.meta.env.DEV && import.meta.env.VITE_FIREBASE_PROJECT_ID === 'demo-stackflow' && (
        <div className="demo-notice">Local demo · Use test data and passwords only</div>
      )}
      <header className="navbar">
        <div className="navbar-inner">
          <Link to={homePath} className="brand">
            <img
              src="/medi_reminder_logo.svg"
              alt=""
              className="brand-logo-img"
            />
            <span>Medi Reminder</span>
          </Link>

          {/* Clean 5-Destination Primary Navigation (Desktop) */}
          {canNavigateApp && (
            <nav className="nav-primary" aria-label="Main Navigation">
              <NavLink to="/dashboard" className="nav-link" end>
                <Home size={16} />
                <span>{t('nav.home')}</span>
              </NavLink>
              <NavLink to="/medicines" className="nav-link">
                <Pill size={16} />
                <span>{t('nav.medicines')}</span>
              </NavLink>
              <NavLink to="/connections" className="nav-link">
                <Users size={16} />
                <span>{t('nav.family')}</span>
              </NavLink>
              <NavLink to="/messages" className="nav-link">
                <MessageSquare size={16} />
                <span>{t('nav.messages')}</span>
                {unreadMessages > 0 && (
                  <span className="unread-badge-red">
                    {unreadMessages > 99 ? '99+' : unreadMessages}
                  </span>
                )}
              </NavLink>
              <NavLink to="/profile" className="nav-link">
                <User size={16} />
                <span>{t('nav.profile')}</span>
              </NavLink>
              {showWebPharmacistNav && (
                <NavLink to="/pharmacist" className="nav-link">
                  <ClipboardList size={16} />
                  <span>{t('nav.pharmacist')}</span>
                </NavLink>
              )}
            </nav>
          )}

          {/* Right Clean Utility Controls */}
          <div className="flex-row" style={{ gap: '0.5rem' }}>
            <button
              type="button"
              className="lang-toggle-btn"
              onClick={handleToggleLanguage}
              aria-label={language === 'ne' ? 'Switch language to English' : 'भाषा नेपालीमा बदल्नुहोस्'}
              title={language === 'ne' ? 'Switch to English' : 'नेपालीमा हेर्नुहोस्'}
            >
              <Globe size={14} aria-hidden="true" />
              <span>{language === 'ne' ? 'EN' : 'नेपाली'}</span>
            </button>

            {canNavigateApp && <NotificationPopover />}

            <div className="nav-utilities">
              {firebaseUser ? (
                userProfile ? (
                  <div className="nav-user-menu" ref={menuRef}
                    onBlur={(event) => {
                      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
                    }}>
                    <button
                      type="button"
                      className="nav-user-trigger"
                      onClick={() => setMenuOpen((o) => !o)}
                      aria-expanded={menuOpen}
                      ref={trigger}
                      aria-label={language === 'ne' ? 'मेनु' : 'Account and navigation'}
                      aria-controls={menuOpen ? 'account-links' : undefined}
                    >
                      <Menu className="compact-menu" size={22} />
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
                      <div className="nav-dropdown" id="account-links"
                        onClick={(event) => { if (event.target.closest('a')) setMenuOpen(false); }}>
                        <div className="nav-dropdown-header">
                          <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                            {userProfile.fullName}
                          </div>
                          <div className="mt-1">
                            <span className="badge badge-info">{profileTagLabel}</span>
                          </div>
                        </div>

                        {canNavigateApp && <>
                          <NavLink to="/reminders" className="nav-dropdown-item"><Bell size={17} />{t('nav.reminders')}</NavLink>
                          <NavLink to="/medical-reports" className="nav-dropdown-item"><FileText size={17} />{t('nav.medicalReports')}</NavLink>
                          <NavLink to="/reports" className="nav-dropdown-item"><ClipboardList size={17} />{t('nav.reports')}</NavLink>
                        </>}
                        <Link to="/profile" className="nav-dropdown-item">
                          <User size={16} />
                          <span>{t('nav.profile')}</span>
                        </Link>

                        {showWebPharmacistNav && (
                          <Link to="/pharmacist" className="nav-dropdown-item">
                            <ClipboardList size={16} color="var(--primary)" />
                            <span>{t('nav.pharmacistDashboard')}</span>
                          </Link>
                        )}

                        <Link to="/emergency" className="nav-dropdown-item">
                          <PhoneCall size={16} color="var(--danger)" />
                          <span>{t('nav.emergency')}</span>
                        </Link>

                        <Link to="/settings" className="nav-dropdown-item">
                          <Settings size={16} />
                          <span>{t('nav.settings')}</span>
                        </Link>

                        <button
                          type="button"
                          className="nav-dropdown-item"
                          onClick={handleToggleLanguage}
                        >
                          <Globe size={16} />
                          <span>
                            {t('nav.language')}: {language === 'ne' ? 'English' : 'नेपाली'}
                          </span>
                        </button>

                        <button
                          type="button"
                          className="nav-dropdown-item"
                          onClick={() =>
                            updateSettings({
                              theme: resolvedTheme === 'dark' ? 'light' : 'dark',
                            })
                          }
                        >
                          {resolvedTheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                          <span>
                            {resolvedTheme === 'dark'
                              ? t('theme.light')
                              : t('theme.dark')}
                          </span>
                        </button>

                        <button
                          type="button"
                          className="nav-dropdown-item"
                          onClick={() =>
                            updateSettings({
                              fontSize:
                                settings.fontSize === 'large' || settings.fontSize === 'xlarge'
                                  ? 'default'
                                  : 'large',
                            })
                          }
                        >
                          <Type size={16} />
                          <span>
                            {settings.fontSize === 'large' || settings.fontSize === 'xlarge'
                              ? t('font.default')
                              : t('font.large')}
                          </span>
                        </button>

                        <button
                          type="button"
                          className="nav-dropdown-item"
                          onClick={() =>
                            updateSettings({ highContrast: !settings.highContrast })
                          }
                        >
                          <Eye size={16} />
                          <span>{t('a11y.highContrast')}</span>
                        </button>

                        <div className="divider" style={{ margin: '0.25rem 0' }} />

                        <button
                          type="button"
                          className="nav-dropdown-item danger"
                          onClick={handleLogout}
                        >
                          <LogOut size={16} />
                          <span>{t('nav.signOut')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleLogout}>
                    <LogOut size={15} />
                    <span>{t('nav.signOut')}</span>
                  </button>
                )
              ) : (
                <>
                  <NavLink to="/login" className="btn btn-ghost btn-sm">
                    {t('nav.signIn')}
                  </NavLink>
                  <NavLink to="/register" className="btn btn-primary btn-sm">
                    {t('nav.createAccount')}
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
            <span>{t('nav.home')}</span>
          </NavLink>

          <NavLink to="/medicines" className="bottom-nav-item">
            <span className="bottom-nav-icon">
              <Pill size={20} />
            </span>
            <span>{t('nav.medicines')}</span>
          </NavLink>

          <NavLink to="/connections" className="bottom-nav-item">
            <span className="bottom-nav-icon">
              <Users size={20} />
            </span>
            <span>{t('nav.family')}</span>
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
            <span>{t('nav.messages')}</span>
          </NavLink>

          <NavLink to="/profile" className="bottom-nav-item">
            <span className="bottom-nav-icon">
              <User size={20} />
            </span>
            <span>{t('nav.profile')}</span>
          </NavLink>
        </nav>
      )}
    </>
  );
}
