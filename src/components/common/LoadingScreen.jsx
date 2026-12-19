import { HeartPulse, Loader2 } from 'lucide-react';
import '../../styles/loading.css';

export default function LoadingScreen({ message = 'Loading Medi Reminder...' }) {
  return (
    <div className="shared-loading-screen" role="status" aria-live="polite">
      <div className="shared-loading-card">
        <div className="shared-brand-mark" aria-hidden="true">
          <HeartPulse size={28} strokeWidth={2.2} />
        </div>
        <h1 className="shared-loading-title">Medi Reminder</h1>
        <div className="shared-loading-spinner-row">
          <Loader2 className="shared-spin" size={20} aria-hidden="true" />
          <p className="shared-loading-text">{message}</p>
        </div>
      </div>
    </div>
  );
}
