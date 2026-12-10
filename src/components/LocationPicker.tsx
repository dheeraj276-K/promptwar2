import { useState } from 'react';
import { MapPin, Navigation, Search } from 'lucide-react';
import type { User } from 'firebase/auth';
import { CAMPUS_ZONES } from '../types/domain';
import { applyPublicLocationPrivacy, findNearestCampusZone } from '../utils/locationIntelligence';

interface LocationPickerProps {
  campusArea: string;
  lat: number;
  lng: number;
  user?: User | null;
  onChange: (next: { campusArea: string; lat: number; lng: number }) => void;
  error?: string;
}

export function LocationPicker({
  campusArea,
  lat,
  lng,
  user,
  onChange,
  error,
}: LocationPickerProps) {
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);

  const handleZoneSelect = (zoneId: string) => {
    const zone = CAMPUS_ZONES.find((z) => z.id === zoneId);
    if (!zone) return;
    const approx = applyPublicLocationPrivacy(zone.lat, zone.lng);
    onChange({ campusArea: zone.name, lat: approx.lat, lng: approx.lng });
    setGeoMessage(`Pinned approximate zone: ${zone.name} (${zone.buildingCode}).`);
  };

  const handleUseCurrentLocation = () => {
    if (!('geolocation' in navigator)) {
      setGeoMessage('Browser geolocation is unavailable. Select a campus building below.');
      return;
    }
    setGeoLoading(true);
    setGeoMessage('Requesting browser location permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const approx = applyPublicLocationPrivacy(pos.coords.latitude, pos.coords.longitude);
        const nearest = findNearestCampusZone(approx.lat, approx.lng);
        onChange({
          campusArea:
            nearest.distanceMeters < 1500 ? nearest.zone.name : 'Current Area (Approximate)',
          lat: approx.lat,
          lng: approx.lng,
        });
        setGeoMessage(
          `Current location captured and rounded to ~35m privacy grid (${approx.lat.toFixed(4)}, ${approx.lng.toFixed(4)}).`
        );
        setGeoLoading(false);
      },
      (err) => {
        setGeoMessage(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Please choose a campus building or search below.'
            : 'Could not read GPS location. Please choose a campus building manually.'
        );
        setGeoLoading(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleAddressSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    const localZone = CAMPUS_ZONES.find(
      (z) =>
        z.name.toLowerCase().includes(q.toLowerCase()) ||
        z.buildingCode.toLowerCase().includes(q.toLowerCase())
    );
    if (localZone) {
      handleZoneSelect(localZone.id);
      return;
    }

    if (!user) {
      setGeoMessage(
        'Sign in with Google for external address lookup, or pick a campus building from the list.'
      );
      return;
    }

    setSearching(true);
    setGeoMessage(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/geocode?address=${encodeURIComponent(q)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        setGeoMessage(
          errPayload.error || 'Could not resolve address; select a campus zone manually.'
        );
        return;
      }
      const data = (await res.json()) as {
        formattedAddress?: string;
        location?: { lat: number; lng: number };
      };
      if (data.location) {
        const approx = applyPublicLocationPrivacy(data.location.lat, data.location.lng);
        onChange({
          campusArea: data.formattedAddress || q,
          lat: approx.lat,
          lng: approx.lng,
        });
        setGeoMessage(`Resolved approximate location: ${data.formattedAddress || q}`);
      }
    } catch {
      setGeoMessage('Address lookup unavailable offline. Select a campus zone below.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="campus-zone-select" className="block text-sm font-medium text-slate-800">
          Campus Building or Area <span className="text-red-600">*</span>
        </label>
        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={geoLoading}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 px-2.5 py-1.5 rounded-md border border-blue-200 bg-blue-50/60 transition-colors"
        >
          <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
          {geoLoading ? 'Locating...' : 'Use Current Location'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <select
          id="campus-zone-select"
          value={CAMPUS_ZONES.find((z) => z.name === campusArea)?.id || ''}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'location-picker-error' : undefined}
          onChange={(e) => {
            if (e.target.value) handleZoneSelect(e.target.value);
          }}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        >
          <option value="">Select a campus building...</option>
          {CAMPUS_ZONES.map((z) => (
            <option key={z.id} value={z.id}>
              {z.name} ({z.buildingCode})
            </option>
          ))}
        </select>

        <div className="flex gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAddressSearch();
              }
            }}
            placeholder="Or search building / address..."
            aria-label="Search campus building or address"
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleAddressSearch()}
            disabled={searching}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 transition-colors"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            {searching ? '...' : 'Locate'}
          </button>
        </div>
      </div>

      <div>
        <label htmlFor="custom-campus-area" className="block text-xs text-slate-600 mb-1">
          Specific area label (publicly shown as approximate zone)
        </label>
        <input
          id="custom-campus-area"
          type="text"
          value={campusArea}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'location-picker-error' : undefined}
          onChange={(e) => onChange({ campusArea: e.target.value, lat, lng })}
          placeholder="e.g., Campus Commons & Main Library — 2nd Floor"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          <MapPin className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
          Approx. coordinates: {lat.toFixed(4)}, {lng.toFixed(4)}
        </span>
        <span>Public pins rounded for privacy</span>
      </div>

      {geoMessage && (
        <p className="text-xs text-blue-700" role="status" aria-live="polite">
          {geoMessage}
        </p>
      )}
      {error && (
        <p
          id="location-picker-error"
          className="text-xs text-red-700"
          role="alert"
          aria-live="assertive"
        >
          {error}
        </p>
      )}
    </div>
  );
}
