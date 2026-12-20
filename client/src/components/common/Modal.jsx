import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export function Modal({ open, title, onClose, wide = false, children }) {
  const titleId = useId();
  const dialog = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const panel = dialog.current;
    const previousFocus = document.activeElement;
    panel.querySelector('button')?.focus({ preventScroll: true });
    const handleKey = (e) => {
      if (!panel.contains(e.target)) return;
      if (e.key === 'Escape') close.current?.();
      if (e.key !== 'Tab') return;
      const items = [...panel.querySelectorAll('button, a[href], input, select, textarea, [tabindex], iframe')]
        .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
      const edge = e.shiftKey ? items[0] : items.at(-1);
      if (edge === e.target) {
        e.preventDefault();
        (e.shiftKey ? items.at(-1) : items[0])?.focus();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
      previousFocus?.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={`modal-card ${wide ? 'modal-card-wide' : ''}`}>
        <div className="modal-header">
          <h2 id={titleId} style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
            {title}
          </h2>
          <button
            type="button"
            className="password-toggle"
            style={{ position: 'static' }}
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
