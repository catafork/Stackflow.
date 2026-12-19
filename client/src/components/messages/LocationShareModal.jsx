import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  MapPin,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import {
  buildGoogleMapsUrl,
  formatCoordinates,
} from '../../utils/callValidation';
import { Modal } from '../common/Modal';

function mapGeolocationError(err, t) {
  if (!err) return t('location.errorUnavailable');
  if (err.code === 1) return t('location.errorDenied');
  if (err.code === 2) return t('location.errorUnavailable');
  if (err.code === 3) return t('location.errorTimeout');
  return err.message || t('location.errorUnavailable');
}

/**
 * One-time current location capture & preview modal.
 * Strictly triggered only by explicit user tap — never auto-shares and never tracks continuously.
 */
export function LocationShareModal({
  open,
  peerName = '',
  onClose,
  onConfirmShare,
}) {
  const { t } = usePreferences();
  const tRef = useRef(t);
  tRef.current = t;
  const [status, setStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'error' | 'sending'
  const [coords, setCoords] = useState(null);
  const [note, setNote] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const requestLocationOnce = useCallback(() => {
    setErrorMessage('');
    setCoords(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('error');
      setErrorMessage(tRef.current('location.errorUnsupported'));
      return;
    }

    setStatus('loading');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        const accuracyMeters = Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy)
          : null;
        try {
          const mapsUrl = buildGoogleMapsUrl(lat, lng);
          setCoords({
            latitude: lat,
            longitude: lng,
            accuracyMeters,
            mapsUrl,
          });
          setStatus('ready');
        } catch (err) {
          setStatus('error');
          setErrorMessage(err.message || tRef.current('location.errorUnavailable'));
        }
      },
      (err) => {
        setStatus('error');
        setErrorMessage(mapGeolocationError(err, tRef.current));
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  }, []);

  useEffect(() => {
    if (open) {
      setNote('');
      requestLocationOnce();
    } else {
      setStatus('idle');
      setCoords(null);
      setErrorMessage('');
    }
  }, [open, requestLocationOnce]);

  const handleConfirm = async () => {
    if (!coords || status === 'sending') return;
    setStatus('sending');
    setErrorMessage('');
    try {
      await onConfirmShare({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracyMeters: coords.accuracyMeters,
        mapsUrl: coords.mapsUrl,
        label: note.trim() || t('location.sharedLocationLabel'),
        note: note.trim(),
      });
      onClose?.();
    } catch (err) {
      setStatus('ready');
      setErrorMessage(err?.message || t('location.errorSendFailed'));
    }
  };

  return (
    <Modal open={open} title={t('location.modalTitle')} onClose={onClose}>
      <div className="location-modal-body">
        {status === 'loading' && (
          <div className="location-modal-loading">
            <Loader2 size={28} className="spin" />
            <strong>{t('location.fetching')}</strong>
            <p className="text-muted text-sm" style={{ margin: 0 }}>
              {t('location.fetchingHint')}
            </p>
          </div>
        )}

        {status === 'error' && (
          <div className="location-modal-error">
            <div className="location-error-box" role="alert">
              <AlertCircle size={18} />
              <span>{errorMessage}</span>
            </div>
            <div className="location-modal-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={requestLocationOnce}
              >
                <RefreshCw size={15} />
                <span>{t('location.retry')}</span>
              </button>
            </div>
          </div>
        )}

        {(status === 'ready' || status === 'sending') && coords && (
          <>
            <div className="location-preview-card">
              <div className="location-preview-header">
                <span className="location-pin-badge">
                  <MapPin size={18} />
                </span>
                <div>
                  <strong>{t('location.previewHeading')}</strong>
                  <div className="text-muted text-xs">
                    {formatCoordinates(coords.latitude, coords.longitude)}
                    {coords.accuracyMeters !== null && ` · ±${coords.accuracyMeters}m`}
                  </div>
                </div>
              </div>

              <div className="location-url-preview">
                <span className="text-xs text-muted">{t('location.googleMapsLink')}</span>
                <a
                  href={coords.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="location-preview-link"
                >
                  <span>{coords.mapsUrl}</span>
                  <ExternalLink size={13} />
                </a>
              </div>
            </div>

            <div className="form-group" style={{ marginTop: '0.85rem' }}>
              <label htmlFor="location-share-note" className="label">
                {t('location.optionalNote')}
              </label>
              <input
                id="location-share-note"
                type="text"
                className="input"
                maxLength={120}
                placeholder={t('location.notePlaceholder')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={status === 'sending'}
              />
            </div>

            <p className="location-privacy-note">
              <ShieldCheck size={14} />
              <span>
                {t('location.privacyNote', { name: peerName || t('calls.connectedUser') })}
              </span>
            </p>

            {errorMessage && (
              <div className="location-error-box" role="alert" style={{ marginBottom: '0.75rem' }}>
                <AlertCircle size={16} />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="location-modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                disabled={status === 'sending'}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirm}
                disabled={status === 'sending'}
              >
                <Send size={15} />
                <span>
                  {status === 'sending' ? t('location.sharing') : t('location.confirmShare')}
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
