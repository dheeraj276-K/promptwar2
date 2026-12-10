import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AdvancedMarker,
  APIProvider,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  BookOpen,
  List,
  Map as MapIcon,
  MapPin,
  Navigation,
  Search,
} from 'lucide-react';
import {
  CAMPUS_CENTER,
  CAMPUS_ZONES,
  ITEM_CATEGORIES,
  ItemReport,
  MatchRecord,
} from '../types/domain';
import {
  applyPublicLocationPrivacy,
  calculateDistanceMeters,
  findNearbyReports,
  formatDistance,
} from '../utils/locationIntelligence';

interface MapExplorerProps {
  user?: User | null;
  lostReports: ItemReport[];
  foundReports: ItemReport[];
  matches: MatchRecord[];
  onSelectReport: (report: ItemReport) => void;
  quotaExceeded?: boolean;
}

const LIST_PAGE_SIZE = 10;

type MarkerFilterType = 'all' | 'lost' | 'found' | 'matched' | 'recovered';

function getMarkerPalette(
  report: ItemReport,
  matchedReportIds: Set<string>
): {
  kind: 'lost' | 'found' | 'matched' | 'recovered';
  background: string;
  borderColor: string;
  glyphColor: string;
  label: string;
} {
  if (report.status === 'recovered') {
    return {
      kind: 'recovered',
      background: '#64748b',
      borderColor: '#334155',
      glyphColor: '#ffffff',
      label: 'Recovered',
    };
  }
  if (
    matchedReportIds.has(report.id) ||
    report.status === 'matched' ||
    report.status === 'verifying'
  ) {
    return {
      kind: 'matched',
      background: '#2563eb',
      borderColor: '#1e40af',
      glyphColor: '#ffffff',
      label: 'Potential Match',
    };
  }
  if (report.type === 'lost') {
    return {
      kind: 'lost',
      background: '#ea580c',
      borderColor: '#9a3412',
      glyphColor: '#ffffff',
      label: 'Lost Item',
    };
  }
  return {
    kind: 'found',
    background: '#16a34a',
    borderColor: '#166534',
    glyphColor: '#ffffff',
    label: 'Found Item',
  };
}

function MapCameraController({
  center,
  zoom,
}: {
  center: { lat: number; lng: number };
  zoom: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    map.panTo(center);
    map.setZoom(zoom);
  }, [map, center, zoom]);
  return null;
}

function ReportMarker({
  report,
  palette,
  isOpen,
  onOpen,
  onClose,
  onSelectReport,
}: {
  report: ItemReport;
  palette: ReturnType<typeof getMarkerPalette>;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSelectReport: (report: ItemReport) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: report.approximateLat, lng: report.approximateLng }}
        title={`${report.itemName} (${palette.label})`}
        onClick={onOpen}
      >
        <Pin
          background={palette.background}
          borderColor={palette.borderColor}
          glyphColor={palette.glyphColor}
          glyphText={report.type === 'lost' ? 'L' : 'F'}
        />
      </AdvancedMarker>
      {isOpen && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose}>
          <div className="p-1 max-w-[240px] text-slate-900">
            <p className="text-xs font-medium text-slate-600">
              {report.type.toUpperCase()} · {report.category}
            </p>
            <h4 className="text-sm font-semibold text-slate-900 mt-0.5">{report.itemName}</h4>
            <p className="text-xs text-slate-600 mt-1">{report.campusArea}</p>
            <p className="text-xs text-slate-600 mt-1 tabular-nums">
              Reported: {report.dateTime.replace('T', ' ')} · Status: {report.status}
            </p>
            <button
              type="button"
              onClick={() => onSelectReport(report)}
              className="mt-2.5 w-full px-3 py-1.5 bg-blue-700 text-white text-xs font-medium rounded-md hover:bg-blue-800 transition-colors"
            >
              View details
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function InteractiveGoogleMapCanvas({
  reports,
  matchedReportIds,
  center,
  zoom,
  userPin,
  onSelectManualPin,
  onSelectReport,
}: {
  reports: ItemReport[];
  matchedReportIds: Set<string>;
  center: { lat: number; lng: number };
  zoom: number;
  userPin: { lat: number; lng: number } | null;
  onSelectManualPin: (pos: { lat: number; lng: number }) => void;
  onSelectReport: (report: ItemReport) => void;
}) {
  const apiStatus = useApiLoadingStatus();
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  if (apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="h-[460px] flex flex-col items-center justify-center bg-slate-100 border border-slate-200 rounded-xl p-8 text-center">
        <AlertCircle className="w-8 h-8 text-amber-600 mb-3" aria-hidden="true" />
        <h3 className="text-base font-semibold text-slate-900 mb-1">
          Google Maps failed to initialize
        </h3>
        <p className="text-sm text-slate-600 max-w-md">
          Check your Google Maps JavaScript API key configuration or switch to the Accessible List
          View above to browse all campus reports and distances.
        </p>
      </div>
    );
  }

  return (
    <div className="h-[460px] w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-100 relative">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={CAMPUS_CENTER}
        defaultZoom={16}
        gestureHandling="greedy"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onClick={(ev) => {
          const latLng = ev.detail.latLng;
          if (latLng) {
            onSelectManualPin(applyPublicLocationPrivacy(latLng.lat, latLng.lng));
          }
        }}
        style={{ width: '100%', height: '100%' }}
      >
        <MapCameraController center={center} zoom={zoom} />
        {reports.map((report) => (
          <ReportMarker
            key={report.id}
            report={report}
            palette={getMarkerPalette(report, matchedReportIds)}
            isOpen={selectedReportId === report.id}
            onOpen={() => setSelectedReportId(report.id)}
            onClose={() => setSelectedReportId(null)}
            onSelectReport={onSelectReport}
          />
        ))}

        {userPin && (
          <AdvancedMarker position={userPin} title="Selected Reference Point">
            <Pin background="#0f172a" borderColor="#020617" glyphColor="#ffffff" glyphText="•" />
          </AdvancedMarker>
        )}
      </GoogleMap>
    </div>
  );
}

export function MapExplorer({
  user,
  lostReports,
  foundReports,
  matches,
  onSelectReport,
  quotaExceeded,
}: MapExplorerProps) {
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  const [viewMode, setViewMode] = useState<'map' | 'list'>(mapsApiKey ? 'map' : 'list');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<MarkerFilterType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [listPage, setListPage] = useState(1);
  const [mapCenter, setMapCenter] = useState(CAMPUS_CENTER);
  const [mapZoom, setMapZoom] = useState(16);
  const [referencePoint, setReferencePoint] = useState<{ lat: number; lng: number }>(CAMPUS_CENTER);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [showConfigGuide, setShowConfigGuide] = useState(false);

  const matchedReportIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of matches) {
      if (m.status !== 'rejected') {
        ids.add(m.lostReportId);
        ids.add(m.foundReportId);
      }
    }
    return ids;
  }, [matches]);

  const allReports = useMemo(() => [...lostReports, ...foundReports], [lostReports, foundReports]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allReports.filter((r) => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      const palette = getMarkerPalette(r, matchedReportIds);
      if (statusFilter !== 'all' && palette.kind !== statusFilter) return false;
      if (
        q &&
        !r.itemName.toLowerCase().includes(q) &&
        !r.campusArea.toLowerCase().includes(q) &&
        !r.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allReports, categoryFilter, statusFilter, searchQuery, matchedReportIds]);

  const nearbyReports = useMemo(
    () => findNearbyReports(referencePoint, filteredReports, 1200),
    [referencePoint, filteredReports]
  );

  const totalListPages = Math.max(1, Math.ceil(filteredReports.length / LIST_PAGE_SIZE));
  const currentListPage = Math.min(listPage, totalListPages);
  const pagedReports = filteredReports.slice(
    (currentListPage - 1) * LIST_PAGE_SIZE,
    currentListPage * LIST_PAGE_SIZE
  );

  const handleLocateMe = () => {
    if (!('geolocation' in navigator)) {
      setLocationNotice(
        'Geolocation is not supported in this browser. Pick a campus building instead.'
      );
      return;
    }
    setLocationNotice('Requesting browser location permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const approx = applyPublicLocationPrivacy(pos.coords.latitude, pos.coords.longitude);
        setReferencePoint(approx);
        setMapCenter(approx);
        setMapZoom(17);
        setLocationNotice(
          'Centered near your current location (rounded to public grid for privacy).'
        );
      },
      (err) => {
        setLocationNotice(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Click any point on the map or choose a campus building below.'
            : 'Unable to retrieve browser location. Select a campus building manually.'
        );
      }
    );
  };

  const handleCampusSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    const zone = CAMPUS_ZONES.find(
      (z) =>
        z.name.toLowerCase().includes(q.toLowerCase()) ||
        z.buildingCode.toLowerCase().includes(q.toLowerCase())
    );
    if (zone) {
      setMapCenter({ lat: zone.lat, lng: zone.lng });
      setReferencePoint({ lat: zone.lat, lng: zone.lng });
      setMapZoom(17);
      setLocationNotice(`Focused on ${zone.name} (${zone.buildingCode}).`);
      return;
    }
    if (!user) {
      setLocationNotice(
        'Filtered local campus list. Select a campus zone button or sign in to geocode external addresses.'
      );
      return;
    }
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/geocode?address=${encodeURIComponent(q)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          formattedAddress?: string;
          location?: { lat: number; lng: number };
        };
        if (data.location) {
          setMapCenter(data.location);
          setReferencePoint(data.location);
          setMapZoom(16);
          setLocationNotice(`Centered on ${data.formattedAddress || q}.`);
        }
      }
    } catch {
      // Filtering list locally still works
    }
  };

  return (
    <section aria-labelledby="map-explorer-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="map-explorer-heading" className="text-2xl font-semibold text-slate-900">
            Campus Map Explorer
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Inspect approximate campus report zones, filter potential matches, and check proximity
            distances without exposing private addresses or storage lockers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1"
            role="group"
            aria-label="Map or list view toggle"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'map'}
              onClick={() => setViewMode('map')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'map'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
              Map View
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'list'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              List View
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowConfigGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            Maps Setup Guide
          </button>
        </div>
      </div>

      {showConfigGuide && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 text-sm text-slate-700 space-y-2">
          <h3 className="font-semibold text-slate-900">Google Maps Platform Configuration Guide</h3>
          <p>
            Configure{' '}
            <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
              VITE_GOOGLE_MAPS_API_KEY
            </code>{' '}
            in your environment secrets with HTTP referrer restrictions enabled for Maps JavaScript
            API, Places API (New), and Geocoding API.
          </p>
          <p className="text-xs text-slate-600">
            Advanced Markers use <code className="font-mono">mapId=&quot;DEMO_MAP_ID&quot;</code>{' '}
            and authenticated server-side geocoding via{' '}
            <code className="font-mono">/api/geocode</code>.
          </p>
        </div>
      )}

      {/* Filter & Campus Building Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 flex gap-2">
            <label htmlFor="map-search-input" className="sr-only">
              Search campus buildings or items
            </label>
            <input
              id="map-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setListPage(1);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleCampusSearch();
                }
              }}
              placeholder="Search campus building (e.g. LIB-101) or item..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleCampusSearch()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              Search
            </button>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="map-category-filter" className="sr-only">
              Filter by category
            </label>
            <select
              id="map-category-filter"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setListPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">All Categories</option>
              {ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="map-status-filter" className="sr-only">
              Filter by report status
            </label>
            <select
              id="map-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as MarkerFilterType);
                setListPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="lost">Lost (Orange)</option>
              <option value="found">Found (Green)</option>
              <option value="matched">Potential Matches (Blue)</option>
              <option value="recovered">Recovered (Grey)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="button"
              onClick={handleLocateMe}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-xs font-medium hover:bg-blue-100 transition-colors whitespace-nowrap"
            >
              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              My Location
            </button>
          </div>
        </div>

        {/* Campus quick-jump buildings + Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-600 font-medium mr-1">Campus Zones:</span>
            {CAMPUS_ZONES.map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => {
                  setMapCenter({ lat: z.lat, lng: z.lng });
                  setReferencePoint({ lat: z.lat, lng: z.lng });
                  setMapZoom(17);
                  setLocationNotice(`Showing reports near ${z.name}.`);
                }}
                className="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition-colors"
              >
                {z.buildingCode}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-600" aria-hidden="true" />
              Lost
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-green-600" aria-hidden="true" />
              Found
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600" aria-hidden="true" />
              Match
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-500" aria-hidden="true" />
              Recovered
            </span>
          </div>
        </div>

        {locationNotice && (
          <p className="text-xs text-blue-800" role="status" aria-live="polite">
            {locationNotice}
          </p>
        )}
      </div>

      {/* Main Map or Accessible List Viewport */}
      {viewMode === 'map' && !quotaExceeded && mapsApiKey ? (
        <APIProvider apiKey={mapsApiKey} libraries={['marker']} language="en" region="US">
          <InteractiveGoogleMapCanvas
            reports={filteredReports}
            matchedReportIds={matchedReportIds}
            center={mapCenter}
            zoom={mapZoom}
            userPin={referencePoint}
            onSelectManualPin={(pos) => {
              setReferencePoint(pos);
              setLocationNotice(
                `Reference pin set to ${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)}. Nearby reports updated below.`
              );
            }}
            onSelectReport={onSelectReport}
          />
        </APIProvider>
      ) : (
        <div className="space-y-4">
          {!mapsApiKey && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900">
              <strong>Google Maps API key not configured:</strong> Set{' '}
              <code className="font-mono text-xs bg-amber-100 px-1 py-0.5 rounded">
                VITE_GOOGLE_MAPS_API_KEY
              </code>{' '}
              to render the interactive map canvas. Showing the accessible location report directory
              below.
            </div>
          )}

          {filteredReports.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-sm font-medium text-slate-900">
                No reports match your map filters
              </p>
              <p className="text-xs text-slate-600 mt-1">
                Try clearing the category or status filters to inspect all campus areas.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-3 px-4">Item</th>
                      <th className="py-3 px-4">Type &amp; Status</th>
                      <th className="py-3 px-4">Campus Zone</th>
                      <th className="py-3 px-4 text-right">Distance</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {pagedReports.map((report) => {
                      const palette = getMarkerPalette(report, matchedReportIds);
                      const dist = calculateDistanceMeters(referencePoint, {
                        lat: report.approximateLat,
                        lng: report.approximateLng,
                      });
                      return (
                        <tr key={report.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{report.itemName}</div>
                            <div className="text-xs text-slate-600 font-mono tabular-nums">
                              {report.reportCode} · {report.category}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="text-xs font-medium text-slate-700">
                              {palette.label} · {report.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-600 text-xs">{report.campusArea}</td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                            {formatDistance(dist)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => onSelectReport(report)}
                              className="text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline"
                            >
                              View details
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {totalListPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <span className="tabular-nums">
                    Page {currentListPage} of {totalListPages} ({filteredReports.length} reports)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={currentListPage <= 1}
                      onClick={() => setListPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 border border-slate-300 bg-white rounded-lg disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={currentListPage >= totalListPages}
                      onClick={() => setListPage((p) => Math.min(totalListPages, p + 1))}
                      className="px-3 py-1.5 border border-slate-300 bg-white rounded-lg disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Nearby Reports Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
            <MapPin className="w-4 h-4 text-blue-700" aria-hidden="true" />
            Nearby Reports Within 1.2 km of Reference Point
          </h3>
          <span className="text-xs font-mono text-slate-600 tabular-nums">
            {nearbyReports.length} nearby
          </span>
        </div>
        {nearbyReports.length === 0 ? (
          <p className="text-xs text-slate-600">No reports within 1.2 km of the selected point.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {nearbyReports.slice(0, 6).map(({ report, distanceMeters }) => {
              const palette = getMarkerPalette(report, matchedReportIds);
              return (
                <button
                  key={report.id}
                  type="button"
                  onClick={() => onSelectReport(report)}
                  className="text-left p-3.5 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      {palette.label} · {report.category}
                    </span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatDistance(distanceMeters)}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-slate-900 mt-1 truncate">
                    {report.itemName}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5 truncate">{report.campusArea}</div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
