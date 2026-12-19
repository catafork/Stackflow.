import { useEffect } from 'react';
import { X } from 'lucide-react';

export function Modal({ open, title, onClose, wide = false, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={`modal-card ${wide ? 'modal-card-wide' : ''}`}>
        <div className="modal-header">
          <h2 id="modal-title" style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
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
