import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ExternalLink, MapPin } from 'lucide-react';

export function buildDirectionsUrl(originLat, originLng, destLat, destLng) {
  const oLat = Number(originLat);
  const oLng = Number(originLng);
  const dLat = Number(destLat);
  const dLng = Number(destLng);

  if (Number.isFinite(dLat) && Number.isFinite(dLng)) {
    if (
      Number.isFinite(oLat) &&
      Number.isFinite(oLng) &&
      Math.abs(oLat - dLat) < 0.0002 &&
      Math.abs(oLng - dLng) < 0.0002
    ) {
      return `https://www.google.com/maps/search/?api=1&query=${dLat},${dLng}`;
    }
    return `https://www.google.com/maps/dir/?api=1&destination=${dLat},${dLng}&travelmode=driving`;
  }
  return `https://www.openstreetmap.org/?mlat=${destLat}&mlon=${destLng}#map=16/${destLat}/${destLng}`;
}

export function PharmacyMap({ customerCoords, pharmacies = [] }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef({});

  const validPharmacies = useMemo(
    () =>
      pharmacies.filter(
        (ph) => Number.isFinite(Number(ph.latitude)) && Number.isFinite(Number(ph.longitude))
      ),
    [pharmacies]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !customerCoords) return undefined;

    markersRef.current = {};

    try {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }

      const map = L.map(el).setView([customerCoords.latitude, customerCoords.longitude], 13);
      mapRef.current = map;

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const bounds = [[customerCoords.latitude, customerCoords.longitude]];

      const userIcon = L.divIcon({
        className: 'mf-map-pin-user',
        html: `<div style="width:18px;height:18px;border-radius:50%;background:#2563eb;border:3px solid #ffffff;box-shadow:0 0 0 6px rgba(37,99,235,0.25),0 2px 6px rgba(0,0,0,0.3);"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });

      L.marker([customerCoords.latitude, customerCoords.longitude], { icon: userIcon })
        .bindPopup('<strong>Your Location</strong>')
        .addTo(map);

      validPharmacies.forEach((ph) => {
        const pLat = Number(ph.latitude);
        const pLng = Number(ph.longitude);
        bounds.push([pLat, pLng]);

        const dirUrl = buildDirectionsUrl(
          customerCoords.latitude,
          customerCoords.longitude,
          pLat,
          pLng
        );

        const pharmacyIcon = L.divIcon({
          className: 'mf-map-pin-pharmacy',
          html: `<div style="width:32px;height:32px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:linear-gradient(135deg,#0f766e,#10b981);border:2.5px solid #ffffff;box-shadow:0 4px 10px rgba(15,118,110,0.45);display:flex;align-items:center;justify-content:center;"><span style="transform:rotate(45deg);color:#ffffff;font-weight:800;font-size:15px;line-height:1;">+</span></div>`,
          iconSize: [32, 32],
          iconAnchor: [16, 32],
          popupAnchor: [0, -30],
        });

        const distText = ph.roadDistanceKm ?? ph.distanceKm ?? '—';
        const marker = L.marker([pLat, pLng], { icon: pharmacyIcon })
          .bindPopup(
            `<div><strong>${ph.pharmacyName}</strong><br/>Distance: ${distText} km${ph.travelTimeMinutes ? ` (${ph.travelTimeMinutes} min)` : ''}<br/><a href="${dirUrl}" target="_blank" rel="noreferrer">Directions</a></div>`
          )
          .addTo(map);

        markersRef.current[ph.pharmacyId || ph.pharmacyName] = marker;
      });

      if (bounds.length > 1) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      }
    } catch {
      // Gracefully ignore Leaflet layout errors in headless jsdom tests
    }

    return () => {
      if (mapRef.current) {
        try {
          mapRef.current.remove();
        } catch {
          // Ignore cleanup errors
        }
        mapRef.current = null;
      }
    };
  }, [customerCoords, validPharmacies]);

  const handleFocusPharmacy = (ph) => {
    const key = ph.pharmacyId || ph.pharmacyName;
    const marker = markersRef.current[key];
    const map = mapRef.current;
    if (map && Number.isFinite(Number(ph.latitude)) && Number.isFinite(Number(ph.longitude))) {
      map.setView([Number(ph.latitude), Number(ph.longitude)], 15, { animate: true });
      marker?.openPopup();
    }
  };

  return (
    <div>
      <div
        ref={containerRef}
        aria-label="Interactive pharmacy map"
        style={{
          width: '100%',
          height: '300px',
          borderRadius: 'var(--mf-radius-md)',
          border: '1px solid var(--mf-border)',
          overflow: 'hidden',
          backgroundColor: 'var(--mf-surface-subtle)',
        }}
      />
      {validPharmacies.length > 0 && (
        <div className="mf-map-list" aria-label="Nearby pharmacies distance list">
          {validPharmacies.slice(0, 6).map((ph) => {
            const dist = ph.roadDistanceKm ?? ph.distanceKm;
            const dirUrl = buildDirectionsUrl(
              customerCoords?.latitude,
              customerCoords?.longitude,
              ph.latitude,
              ph.longitude
            );
            return (
              <div
                key={ph.pharmacyId || ph.pharmacyName}
                className="mf-map-list__item"
                role="button"
                tabIndex={0}
                onClick={() => handleFocusPharmacy(ph)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleFocusPharmacy(ph);
                  }
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                  <span
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--mf-primary-tint)',
                      color: 'var(--mf-primary-text)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <MapPin size={14} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 'var(--mf-text-xs)',
                        fontWeight: 600,
                        color: 'var(--mf-text)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {ph.pharmacyName}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--mf-text-muted)' }}>
                      {dist !== undefined && dist !== null ? `${dist} km away` : 'Nearby'}
                      {ph.travelTimeMinutes ? ` • ${ph.travelTimeMinutes} min` : ''}
                    </div>
                  </div>
                </div>
                <a
                  href={dirUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`Directions to ${ph.pharmacyName}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11px',
                    fontWeight: 600,
                    color: 'var(--mf-primary-text)',
                    flexShrink: 0,
                  }}
                >
                  <ExternalLink size={12} />
                </a>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
