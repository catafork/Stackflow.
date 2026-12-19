import { useEffect } from 'react';
import { X } from 'lucide-react';

export function Modal({ open, title, onClose, wide = false, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div className={`modal-card ${wide ? 'modal-card-wide' : ''}`}>
        <div className="flex-between mb-2">
          <h2 id="modal-title" style={{ margin: 0, fontSize: '1.2rem' }}>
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
        {children}
      </div>
    </div>
  );
}
