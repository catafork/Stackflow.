import { useState } from 'react';
import { AlertTriangle, Check, Trash2, X } from 'lucide-react';
import { AlertBanner } from '../common/AlertBanner';
import { useAuth } from '../../hooks/useAuth';
import {
  approveMedicineDeletionRequest,
  rejectMedicineDeletionRequest,
} from '../../services/medicineDeletionService';
import { formatDateValue } from '../../utils/patientValidation';

/**
 * Displays pending deletion confirmation requests to the medicine owner.
 * Nothing is deleted until the medicine owner explicitly clicks "Confirm & Delete".
 */
export function DeletionRequestsBanner({
  pendingRequests = [],
  onResolved = null,
}) {
  const { firebaseUser, userProfile } = useAuth();
  const [busyId, setBusyId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  if (!pendingRequests || pendingRequests.length === 0) {
    return feedback ? (
      <div className="mb-2">
        <AlertBanner type="success">{feedback}</AlertBanner>
      </div>
    ) : null;
  }

  const ownerName = userProfile?.fullName || firebaseUser?.displayName || 'Medicine Owner';

  const handleApprove = async (req) => {
    const id = req.id || req.requestId;
    setBusyId(id);
    setError('');
    setFeedback('');
    try {
      await approveMedicineDeletionRequest({
        requestRecord: req,
        ownerUid: firebaseUser.uid,
        ownerName,
      });
      setFeedback(`Confirmed and deleted ${req.medicineName}.`);
      onResolved?.('approved', req);
    } catch (err) {
      setError(err.message || 'Could not confirm medicine deletion.');
    } finally {
      setBusyId('');
    }
  };

  const handleReject = async (req) => {
    const id = req.id || req.requestId;
    setBusyId(id);
    setError('');
    setFeedback('');
    try {
      await rejectMedicineDeletionRequest({
        requestRecord: req,
        ownerUid: firebaseUser.uid,
        ownerName,
      });
      setFeedback(`Kept ${req.medicineName} — deletion request declined.`);
      onResolved?.('rejected', req);
    } catch (err) {
      setError(err.message || 'Could not decline deletion request.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="form-stack mb-2" role="region" aria-label="Medicine deletion confirmations">
      {error && <AlertBanner type="danger">{error}</AlertBanner>}
      {feedback && <AlertBanner type="success">{feedback}</AlertBanner>}

      {pendingRequests.map((req) => {
        const id = req.id || req.requestId;
        const isBusy = busyId === id;
        return (
          <div
            key={id}
            className="family-card"
            style={{
              background: '#fffbeb',
              borderColor: '#fcd34d',
              padding: '1rem 1.15rem',
            }}
          >
            <div className="flex-between" style={{ alignItems: 'flex-start', gap: '0.75rem' }}>
              <div className="flex-row" style={{ alignItems: 'flex-start', gap: '0.65rem' }}>
                <AlertTriangle size={20} color="#b45309" style={{ marginTop: '2px', flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 800, fontSize: '0.98rem', color: '#92400e' }}>
                    Confirm Medicine Deletion
                  </div>
                  <div className="text-sm" style={{ marginTop: '0.2rem' }}>
                    <strong>{req.requestedByName || 'A family member'}</strong> requested to delete{' '}
                    <strong>
                      {req.medicineName}
                      {req.medicineStrength ? ` (${req.medicineStrength})` : ''}
                    </strong>
                    . This medicine will stay active unless you confirm.
                  </div>
                  {req.reason && (
                    <div className="text-muted text-sm" style={{ marginTop: '0.2rem' }}>
                      Reason: &quot;{req.reason}&quot;
                    </div>
                  )}
                  <div className="text-muted" style={{ fontSize: '0.75rem', marginTop: '0.2rem' }}>
                    Requested {formatDateValue(req.createdAt, true)}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={isBusy}
                onClick={() => handleApprove(req)}
              >
                <Trash2 size={14} />
                <span>{isBusy ? 'Deleting...' : 'Confirm & Delete'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isBusy}
                onClick={() => handleReject(req)}
              >
                <X size={14} />
                <span>Keep Medicine</span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
