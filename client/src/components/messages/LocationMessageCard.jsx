import { ExternalLink, MapPin } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import {
  buildGoogleMapsUrl,
  formatCoordinates,
  GOOGLE_MAPS_QUERY_PREFIX,
} from '../../utils/callValidation';

/**
 * Dedicated message card for a one-time shared Google Maps location inside chat bubbles.
 */
export function LocationMessageCard({ location, text = '', isMine = false }) {
  const { t } = usePreferences();
  if (!location) return null;

  let safeUrl = '';
  if (
    typeof location.mapsUrl === 'string' &&
    location.mapsUrl.startsWith(GOOGLE_MAPS_QUERY_PREFIX)
  ) {
    safeUrl = location.mapsUrl;
  } else if (Number.isFinite(Number(location.latitude)) && Number.isFinite(Number(location.longitude))) {
    try {
      safeUrl = buildGoogleMapsUrl(location.latitude, location.longitude);
    } catch {
      safeUrl = '';
    }
  }

  const formattedCoords = formatCoordinates(location.latitude, location.longitude);
  const showCustomNote =
    text &&
    !text.startsWith('Shared current location (') &&
    text.trim() !== location.label;

  return (
    <div className={`location-msg-card ${isMine ? 'mine' : 'theirs'}`}>
      <div className="location-msg-header">
        <span className="location-msg-pin" aria-hidden="true">
          <MapPin size={16} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="location-msg-title">
            {location.label || t('location.sharedLocationLabel')}
          </div>
          {formattedCoords && (
            <div className="location-msg-coords">
              {formattedCoords}
              {Number.isFinite(location.accuracyMeters) && ` · ±${location.accuracyMeters}m`}
            </div>
          )}
        </div>
      </div>

      {showCustomNote && <div className="location-msg-note">{text}</div>}

      {safeUrl && (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="location-maps-cta"
        >
          <span>{t('location.viewOnGoogleMaps')}</span>
          <ExternalLink size={14} />
        </a>
      )}
    </div>
  );
}
