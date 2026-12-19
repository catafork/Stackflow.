import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Phone, Video } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';

/**
 * Single unified Call icon button in the message composer.
 * Clicking smoothly reveals a viewport-safe floating menu with Voice Call & Video Call.
 * Uses a portal so it is never clipped by the chat container and stays visible on mobile.
 */
export function UnifiedCallButton({
  disabled = false,
  peerName = '',
  onSelectVoiceCall,
  onSelectVideoCall,
}) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const viewportWidth = vv?.width || window.innerWidth || 375;
    const viewportHeight = vv?.height || window.innerHeight || 667;
    const offsetTop = vv?.offsetTop || 0;
    const offsetLeft = vv?.offsetLeft || 0;

    const menuWidth = 186;
    const estimatedHeight = 112;
    const gap = 10;

    // Prefer opening above the composer (works cleanly even when mobile keyboard is open)
    const spaceAbove = rect.top - offsetTop;
    const openBelow = spaceAbove < estimatedHeight + gap + 12;

    const top = openBelow
      ? Math.min(rect.bottom + gap, offsetTop + viewportHeight - estimatedHeight - 8)
      : Math.max(offsetTop + 8, rect.top - estimatedHeight - gap);

    const idealLeft = rect.right - menuWidth;
    const left = Math.max(
      offsetLeft + 8,
      Math.min(idealLeft, offsetLeft + viewportWidth - menuWidth - 8)
    );

    setMenuStyle({
      position: 'fixed',
      top: `${Math.round(top)}px`,
      left: `${Math.round(left)}px`,
      width: `${menuWidth}px`,
      transformOrigin: openBelow ? 'top right' : 'bottom right',
    });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    updateMenuPosition();

    const handleOutside = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        menuRef.current?.contains(e.target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleReposition = () => updateMenuPosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    window.visualViewport?.addEventListener('resize', handleReposition);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      window.visualViewport?.removeEventListener('resize', handleReposition);
    };
  }, [open, updateMenuPosition]);

  const handleToggle = () => {
    if (disabled) return;
    setOpen((prev) => !prev);
  };

  const handleChoose = (type) => {
    setOpen(false);
    if (type === 'voice') {
      onSelectVoiceCall?.();
    } else if (type === 'video') {
      onSelectVideoCall?.();
    }
  };

  const menuContent = open ? (
    <div
      ref={menuRef}
      className="call-popover-menu"
      style={menuStyle || { position: 'fixed', bottom: '80px', right: '20px', width: '186px' }}
      role="menu"
      aria-label={t('calls.callOptions')}
    >
      <button
        type="button"
        role="menuitem"
        className="call-popover-option"
        onClick={() => handleChoose('voice')}
      >
        <span className="call-popover-icon voice">
          <Phone size={16} />
        </span>
        <span className="call-popover-label">{t('calls.voiceCallLabel')}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className="call-popover-option"
        onClick={() => handleChoose('video')}
      >
        <span className="call-popover-icon video">
          <Video size={16} />
        </span>
        <span className="call-popover-label">{t('calls.videoCallLabel')}</span>
      </button>
    </div>
  ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`btn btn-secondary chat-composer-icon-btn ${open ? 'active' : ''}`}
        onClick={handleToggle}
        disabled={disabled}
        aria-label={peerName ? `${t('calls.callButton')} ${peerName}` : t('calls.callButton')}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('calls.callOptions')}
      >
        <Phone size={17} />
      </button>

      {menuContent && typeof document !== 'undefined'
        ? createPortal(menuContent, document.body)
        : menuContent}
    </>
  );
}
