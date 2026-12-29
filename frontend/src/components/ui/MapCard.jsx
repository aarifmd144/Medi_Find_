import { Clock, ExternalLink, MapPin, Navigation } from 'lucide-react';
import { Badge } from './Badge';
import { Button } from './Button';

function formatDriveTime(minutes) {
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) return '';
  if (mins < 60) return `${mins} min drive`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs} hr ${rem} min drive` : `${hrs} hr drive`;
}

export function MapCard({
  pharmacyName,
  address,
  distanceKm,
  etaMinutes,
  coordinates,
  verified = true,
  openNow = true,
  onDirections,
}) {
  return (
    <article className="mf-map-card">
      <div className="mf-map-card__canvas" aria-label={`Map preview for ${pharmacyName}`}>
        <div className="mf-map-card__pin" aria-hidden="true">
          <MapPin size={20} />
        </div>
        {distanceKm !== undefined && (
          <div className="mf-map-card__distance">
            <Badge variant="verified" showIcon={false}>
              {distanceKm} km away
            </Badge>
          </div>
        )}
      </div>
      <div className="mf-map-card__body">
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div>
            <h4 style={{ fontSize: 'var(--mf-text-base)', fontWeight: 600 }}>
              {pharmacyName}
            </h4>
            <p
              style={{
                fontSize: 'var(--mf-text-xs)',
                color: 'var(--mf-text-muted)',
                marginTop: '2px',
              }}
            >
              {address}
            </p>
          </div>
          {verified && <Badge variant="verified" />}
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            marginTop: 'auto',
            paddingTop: '12px',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '12px',
              fontSize: 'var(--mf-text-xs)',
              color: 'var(--mf-text-muted)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Clock size={14} aria-hidden="true" />
              {openNow ? 'Open now' : 'Closed'}
              {formatDriveTime(etaMinutes) ? ` • ${formatDriveTime(etaMinutes)}` : ''}
            </span>
            {coordinates && (
              <span style={{ fontFamily: 'var(--mf-font-mono)' }}>
                {coordinates}
              </span>
            )}
          </div>

          <div style={{ marginTop: '14px', display: 'flex', gap: '8px' }}>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Navigation size={14} />}
            onClick={onDirections}
          >
            Directions
          </Button>
          <Button
            variant="ghost"
            size="sm"
            rightIcon={<ExternalLink size={14} />}
            onClick={onDirections}
          >
            View map
          </Button>
        </div>
        </div>
      </div>
    </article>
  );
}
