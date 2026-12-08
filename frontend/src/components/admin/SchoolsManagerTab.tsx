import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { GeofenceMode, School } from '../../types/domain';
import { getGoogleMapsApiKey } from '../../services/supabaseClient';
import { StatusBadge } from '../common/StatusBadge';

export interface SchoolsManagerTabProps {
  schools: School[];
  defaultRadiusMeters: number;
  onCreateSchool: (input: Omit<School, 'id' | 'created_at'>) => Promise<void>;
  onUpdateSchool: (
    id: string,
    patch: Partial<Omit<School, 'id' | 'created_at'>>
  ) => Promise<void>;
  onDeleteSchool: (id: string) => Promise<void>;
  onDeleteDemoSeeds: () => Promise<void>;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

interface NominatimResult {
  place_id: number | string;
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    school?: string;
    amenity?: string;
    county?: string;
    state_district?: string;
    city?: string;
    town?: string;
    suburb?: string;
  };
}

interface GoogleMapsGlobal {
  maps?: {
    Map: new (
      el: HTMLElement,
      opts: Record<string, unknown>
    ) => {
      setCenter: (pos: { lat: number; lng: number }) => void;
      addListener: (
        event: string,
        cb: (e: { latLng?: { lat: () => number; lng: () => number } }) => void
      ) => void;
    };
    Marker: new (opts: Record<string, unknown>) => {
      setPosition: (pos: { lat: number; lng: number }) => void;
      setMap: (map: unknown) => void;
      addListener: (event: string, cb: () => void) => void;
      getPosition: () => { lat: () => number; lng: () => number } | null;
    };
    Circle: new (opts: Record<string, unknown>) => {
      setCenter: (pos: { lat: number; lng: number }) => void;
      setRadius: (r: number) => void;
      setMap: (map: unknown) => void;
    };
    places?: {
      Autocomplete: new (
        input: HTMLInputElement,
        opts?: Record<string, unknown>
      ) => {
        addListener: (event: string, cb: () => void) => void;
        getPlace: () => {
          name?: string;
          place_id?: string;
          formatted_address?: string;
          geometry?: {
            location?: { lat: () => number; lng: () => number };
          };
          address_components?: Array<{
            long_name: string;
            types: string[];
          }>;
        };
      };
    };
  };
}

function loadGoogleMapsScript(apiKey: string): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  const win = window as unknown as { google?: GoogleMapsGlobal };
  if (win.google?.maps?.places) {
    return Promise.resolve(true);
  }
  const existing = document.getElementById('hsg-google-maps-script');
  if (existing) {
    return new Promise((resolve) => {
      existing.addEventListener('load', () => resolve(Boolean(win.google?.maps)));
      existing.addEventListener('error', () => resolve(false));
    });
  }
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.id = 'hsg-google-maps-script';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey
    )}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(win.google?.maps));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

function createHsgPinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'hsg-custom-leaflet-pin',
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:#0B2545;border:3px solid #EA580C;box-shadow:0 2px 6px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-weight:700;font-size:10px;font-family:sans-serif;">HSG</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export const SchoolsManagerTab: React.FC<SchoolsManagerTabProps> = ({
  schools,
  defaultRadiusMeters,
  onCreateSchool,
  onUpdateSchool,
  onDeleteSchool,
  onDeleteDemoSeeds,
  onRefresh,
  loading = false,
}) => {
  const googleApiKey = getGoogleMapsApiKey();
  const [useGoogleMaps, setUseGoogleMaps] = useState(Boolean(googleApiKey));

  const [editingSchoolId, setEditingSchoolId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [district, setDistrict] = useState('Hyderabad');
  const [address, setAddress] = useState('');
  const [placeId, setPlaceId] = useState('');
  const [latitude, setLatitude] = useState(17.4036);
  const [longitude, setLongitude] = useState(78.5144);
  const [radiusMeters, setRadiusMeters] = useState(defaultRadiusMeters || 200);
  const [geofenceMode, setGeofenceMode] = useState<GeofenceMode>('strict');
  const [isActive, setIsActive] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [nominatimResults, setNominatimResults] = useState<NominatimResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Leaflet refs
  const leafletMapRef = useRef<L.Map | null>(null);
  const leafletMarkerRef = useRef<L.Marker | null>(null);
  const leafletCircleRef = useRef<L.Circle | null>(null);

  // Google Maps refs
  const googleMapRef = useRef<{
    setCenter: (pos: { lat: number; lng: number }) => void;
  } | null>(null);
  const googleMarkerRef = useRef<{
    setPosition: (pos: { lat: number; lng: number }) => void;
    setMap: (map: unknown) => void;
  } | null>(null);
  const googleCircleRef = useRef<{
    setCenter: (pos: { lat: number; lng: number }) => void;
    setRadius: (r: number) => void;
    setMap: (map: unknown) => void;
  } | null>(null);

  // Initialize either Google Map + Places OR Leaflet OSM Map
  useEffect(() => {
    let cancelled = false;

    const cleanupLeaflet = () => {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        leafletMarkerRef.current = null;
        leafletCircleRef.current = null;
      }
    };

    const initLeaflet = () => {
      if (!mapContainerRef.current || leafletMapRef.current) return;

      const map = L.map(mapContainerRef.current, {
        center: [latitude, longitude],
        zoom: 16,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const marker = L.marker([latitude, longitude], {
        draggable: true,
        icon: createHsgPinIcon(),
      }).addTo(map);

      const circle = L.circle([latitude, longitude], {
        radius: radiusMeters,
        color: '#0B2545',
        fillColor: '#EA580C',
        fillOpacity: 0.16,
        weight: 2,
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        setLatitude(Number(pos.lat.toFixed(6)));
        setLongitude(Number(pos.lng.toFixed(6)));
      });

      map.on('click', (e: L.LeafletMouseEvent) => {
        setLatitude(Number(e.latlng.lat.toFixed(6)));
        setLongitude(Number(e.latlng.lng.toFixed(6)));
      });

      leafletMapRef.current = map;
      leafletMarkerRef.current = marker;
      leafletCircleRef.current = circle;
    };

    if (googleApiKey && useGoogleMaps) {
      void loadGoogleMapsScript(googleApiKey).then((ok) => {
        if (cancelled) return;
        const win = window as unknown as { google?: GoogleMapsGlobal };
        if (!ok || !win.google?.maps || !mapContainerRef.current) {
          setUseGoogleMaps(false);
          initLeaflet();
          return;
        }

        cleanupLeaflet();
        const maps = win.google.maps;
        const map = new maps.Map(mapContainerRef.current, {
          center: { lat: latitude, lng: longitude },
          zoom: 16,
          mapTypeControl: false,
          streetViewControl: false,
        });

        const marker = new maps.Marker({
          position: { lat: latitude, lng: longitude },
          map,
          draggable: true,
        });

        const circle = new maps.Circle({
          map,
          center: { lat: latitude, lng: longitude },
          radius: radiusMeters,
          strokeColor: '#0B2545',
          strokeOpacity: 0.9,
          strokeWeight: 2,
          fillColor: '#EA580C',
          fillOpacity: 0.16,
        });

        marker.addListener('dragend', () => {
          const pos = marker.getPosition();
          if (pos) {
            setLatitude(Number(pos.lat().toFixed(6)));
            setLongitude(Number(pos.lng().toFixed(6)));
          }
        });

        map.addListener('click', (e) => {
          if (e.latLng) {
            setLatitude(Number(e.latLng.lat().toFixed(6)));
            setLongitude(Number(e.latLng.lng().toFixed(6)));
          }
        });

        if (searchInputRef.current && maps.places) {
          const ac = new maps.places.Autocomplete(searchInputRef.current, {
            componentRestrictions: { country: 'in' },
            fields: [
              'name',
              'place_id',
              'formatted_address',
              'geometry',
              'address_components',
            ],
          });
          ac.addListener('place_changed', () => {
            const place = ac.getPlace();
            const loc = place.geometry?.location;
            if (loc) {
              setLatitude(Number(loc.lat().toFixed(6)));
              setLongitude(Number(loc.lng().toFixed(6)));
            }
            if (place.name) setName(place.name);
            if (place.formatted_address) setAddress(place.formatted_address);
            if (place.place_id) setPlaceId(place.place_id);
            const distComp = place.address_components?.find((c) =>
              c.types.includes('administrative_area_level_2')
            );
            if (distComp) setDistrict(distComp.long_name);
          });
        }

        googleMapRef.current = map;
        googleMarkerRef.current = marker;
        googleCircleRef.current = circle;
      });
    } else {
      initLeaflet();
    }

    return () => {
      cancelled = true;
      cleanupLeaflet();
      if (googleMarkerRef.current) googleMarkerRef.current.setMap(null);
      if (googleCircleRef.current) googleCircleRef.current.setMap(null);
      googleMapRef.current = null;
      googleMarkerRef.current = null;
      googleCircleRef.current = null;
    };
    // Initialize map engine once when mode changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleApiKey, useGoogleMaps]);

  // Sync pin & geofence circle whenever coordinates or radius change
  useEffect(() => {
    const safeRadius = Number.isFinite(radiusMeters)
      ? Math.max(20, Math.min(5000, radiusMeters))
      : 200;

    if (
      leafletMapRef.current &&
      leafletMarkerRef.current &&
      leafletCircleRef.current
    ) {
      leafletMarkerRef.current.setLatLng([latitude, longitude]);
      leafletCircleRef.current.setLatLng([latitude, longitude]);
      leafletCircleRef.current.setRadius(safeRadius);
      leafletMapRef.current.panTo([latitude, longitude]);
    }

    if (
      googleMapRef.current &&
      googleMarkerRef.current &&
      googleCircleRef.current
    ) {
      const pos = { lat: latitude, lng: longitude };
      googleMarkerRef.current.setPosition(pos);
      googleCircleRef.current.setCenter(pos);
      googleCircleRef.current.setRadius(safeRadius);
      googleMapRef.current.setCenter(pos);
    }
  }, [latitude, longitude, radiusMeters]);

  const handleNominatimSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setSearchMessage(null);
    setNominatimResults([]);

    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&countrycodes=in&q=${encodeURIComponent(
          q
        )}`,
        {
          headers: {
            Accept: 'application/json',
          },
        }
      );
      if (!resp.ok) {
        throw new Error(`Lookup returned HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as NominatimResult[];
      setNominatimResults(data);
      if (data.length === 0) {
        setSearchMessage(
          'No matching OpenStreetMap places found. You can drag the pin on the map or enter coordinates manually below.'
        );
      }
    } catch {
      setSearchMessage(
        'OpenStreetMap lookup is unavailable offline or rate-limited. Drag the map pin or enter latitude/longitude manually.'
      );
    } finally {
      setSearching(false);
    }
  };

  const handleSelectNominatim = (item: NominatimResult) => {
    const latNum = Number(item.lat);
    const lngNum = Number(item.lon);
    if (!Number.isNaN(latNum) && !Number.isNaN(lngNum)) {
      setLatitude(Number(latNum.toFixed(6)));
      setLongitude(Number(lngNum.toFixed(6)));
    }
    const inferredName =
      item.address?.school ||
      item.address?.amenity ||
      item.display_name.split(',')[0] ||
      '';
    setName(inferredName.trim());
    setAddress(item.display_name);
    setPlaceId(`osm-${item.place_id}`);
    setDistrict(
      item.address?.state_district ||
        item.address?.county ||
        item.address?.city ||
        item.address?.town ||
        'Telangana'
    );
    setNominatimResults([]);
    setSearchMessage(null);
  };

  const resetForm = () => {
    setEditingSchoolId(null);
    setName('');
    setDistrict('Hyderabad');
    setAddress('');
    setPlaceId('');
    setLatitude(17.4036);
    setLongitude(78.5144);
    setRadiusMeters(defaultRadiusMeters || 200);
    setGeofenceMode('strict');
    setIsActive(true);
    setFormError(null);
    setFormSuccess(null);
  };

  const handleLoadSchoolForEdit = (school: School) => {
    setEditingSchoolId(school.id);
    setName(school.name);
    setDistrict(school.district);
    setAddress(school.address);
    setPlaceId(school.place_id ?? '');
    setLatitude(school.latitude);
    setLongitude(school.longitude);
    setRadiusMeters(school.radius_meters);
    setGeofenceMode(school.geofence_mode);
    setIsActive(school.is_active);
    setFormError(null);
    setFormSuccess(null);
  };

  const handleSubmitSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!name.trim()) {
      setFormError('School / Campus name is required.');
      return;
    }
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      setFormError('Valid latitude and longitude coordinates are required.');
      return;
    }

    const clampedRadius = Math.max(20, Math.min(5000, Math.round(radiusMeters)));
    setSaving(true);
    try {
      if (editingSchoolId) {
        await onUpdateSchool(editingSchoolId, {
          name: name.trim(),
          district: district.trim(),
          address: address.trim(),
          place_id: placeId.trim() || null,
          latitude,
          longitude,
          radius_meters: clampedRadius,
          geofence_mode: geofenceMode,
          is_active: isActive,
        });
        setFormSuccess(`Updated "${name.trim()}" (${clampedRadius} m ${geofenceMode}).`);
      } else {
        await onCreateSchool({
          name: name.trim(),
          district: district.trim(),
          address: address.trim(),
          place_id: placeId.trim() || null,
          latitude,
          longitude,
          radius_meters: clampedRadius,
          geofence_mode: geofenceMode,
          is_active: isActive,
          is_demo_seed: false,
        });
        setFormSuccess(`Added "${name.trim()}" (${clampedRadius} m ${geofenceMode}).`);
        resetForm();
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save school record.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCleanDemoSeeds = async () => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        'Remove all seeded demo schools, demo staff, and demo attendance records? Live records will be preserved.'
      )
    ) {
      return;
    }
    setFormError(null);
    setFormSuccess(null);
    try {
      await onDeleteDemoSeeds();
      setFormSuccess('Demo seed data cleaned up successfully.');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to clean demo seeds.'
      );
    }
  };

  const demoCount = schools.filter((s) => s.is_demo_seed).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-hsg-navy">
            Schools &amp; Geofence Perimeter Manager
          </h2>
          <p className="text-sm text-slate-600">
            Search schools via{' '}
            {useGoogleMaps
              ? 'Google Places Autocomplete'
              : 'OpenStreetMap Nominatim + Interactive Leaflet Map'}
            , adjust the 200 m geofence circle, and manage strict vs flagged
            enforcement
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCleanDemoSeeds()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clean Up Demo Seeds ({demoCount})
          </button>
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Map + School Editor */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Interactive Map Column */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !useGoogleMaps) {
                    e.preventDefault();
                    void handleNominatimSearch();
                  }
                }}
                placeholder={
                  useGoogleMaps
                    ? 'Search school via Google Places Autocomplete...'
                    : 'Search Telangana school / campus via OpenStreetMap...'
                }
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-hsg-navy focus:outline-none"
              />
            </div>

            {!useGoogleMaps && (
              <button
                type="button"
                onClick={() => void handleNominatimSearch()}
                disabled={searching}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-hsg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-hsg-navy/90 disabled:opacity-60"
              >
                <Search className="h-3.5 w-3.5" />
                {searching ? 'Searching...' : 'Find Place'}
              </button>
            )}
          </div>

          {searchMessage && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {searchMessage}
            </div>
          )}

          {nominatimResults.length > 0 && (
            <div className="max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50">
              {nominatimResults.map((item) => (
                <button
                  key={String(item.place_id)}
                  type="button"
                  onClick={() => handleSelectNominatim(item)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-white"
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-hsg-saffron" />
                  <div>
                    <div className="font-semibold text-slate-900">
                      {item.address?.school ||
                        item.address?.amenity ||
                        item.display_name.split(',')[0]}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {item.display_name}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          <div
            ref={mapContainerRef}
            data-testid="school-geofence-map"
            className="h-[340px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
            <span>
              Drag the <strong>HSG</strong> pin or click anywhere on the map to
              refine center coordinates.
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-hsg-navy">
              {latitude.toFixed(6)}, {longitude.toFixed(6)} • {radiusMeters} m
              ring
            </span>
          </div>
        </div>

        {/* School Form Column */}
        <form
          onSubmit={(e) => void handleSubmitSchool(e)}
          className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-hsg-navy">
              {editingSchoolId ? 'Edit School Geofence' : 'Add New School / Unit'}
            </h3>
            {editingSchoolId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-semibold text-hsg-saffron hover:underline"
              >
                + Switch to Add New
              </button>
            )}
          </div>

          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {formError}
            </div>
          )}
          {formSuccess && (
            <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
              {formSuccess}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              School / Campus Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Zilla Parishad High School, Uppal"
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                District
              </label>
              <input
                type="text"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="Hyderabad"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Place ID (optional)
              </label>
              <input
                type="text"
                value={placeId}
                onChange={(e) => setPlaceId(e.target.value)}
                placeholder="Auto-filled on search"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Full Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street, Mandal, District, Telangana"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Latitude *
              </label>
              <input
                type="number"
                step="0.000001"
                value={latitude}
                onChange={(e) => setLatitude(Number(e.target.value))}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Longitude *
              </label>
              <input
                type="number"
                step="0.000001"
                value={longitude}
                onChange={(e) => setLongitude(Number(e.target.value))}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Geofence Radius (m)
              </label>
              <input
                type="number"
                min={20}
                max={5000}
                value={radiusMeters}
                onChange={(e) => setRadiusMeters(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Enforcement Mode
              </label>
              <select
                value={geofenceMode}
                onChange={(e) =>
                  setGeofenceMode(e.target.value as GeofenceMode)
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="strict">Strict 200 m Lock</option>
                <option value="exception_flagged">Exception Flagged</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-slate-300 text-hsg-navy"
            />
            School active for employee attendance check-in
          </label>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-hsg-navy px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-hsg-navy/90 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {saving
              ? 'Saving School...'
              : editingSchoolId
              ? 'Update School Geofence'
              : 'Save New School'}
          </button>
        </form>
      </div>

      {/* Schools Directory Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-hsg-navy">
            Registered Telangana Schools ({schools.length})
          </h3>
          <span className="text-xs text-slate-500">
            Click &ldquo;Locate &amp; Edit&rdquo; to inspect or drag perimeter on map
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-4 py-3">School &amp; Address</th>
                <th className="px-4 py-3">Coordinates</th>
                <th className="px-4 py-3">Radius</th>
                <th className="px-4 py-3">Geofence Mode</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {schools.map((sch) => (
                <tr key={sch.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900">
                        {sch.name}
                      </span>
                      {sch.is_demo_seed && (
                        <StatusBadge variant="neutral">DEMO SEED</StatusBadge>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {sch.district} • {sch.address}
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] tabular-nums text-slate-700">
                    {sch.latitude.toFixed(5)}, {sch.longitude.toFixed(5)}
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums text-slate-800">
                    {sch.radius_meters} m
                  </td>

                  <td className="whitespace-nowrap px-4 py-3">
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSchool(sch.id, {
                          geofence_mode:
                            sch.geofence_mode === 'strict'
                              ? 'exception_flagged'
                              : 'strict',
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-100"
                    >
                      <ShieldCheck
                        className={`h-3.5 w-3.5 ${
                          sch.geofence_mode === 'strict'
                            ? 'text-hsg-green'
                            : 'text-amber-600'
                        }`}
                      />
                      {sch.geofence_mode === 'strict'
                        ? 'strict'
                        : 'exception_flagged'}
                    </button>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3">
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSchool(sch.id, {
                          is_active: !sch.is_active,
                        })
                      }
                    >
                      <StatusBadge
                        variant={sch.is_active ? 'success' : 'neutral'}
                      >
                        {sch.is_active ? 'Active' : 'Inactive'}
                      </StatusBadge>
                    </button>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleLoadSchoolForEdit(sch)}
                        className="rounded-lg border border-hsg-navy/20 bg-hsg-navy/5 px-2.5 py-1 text-xs font-semibold text-hsg-navy hover:bg-hsg-navy/10"
                      >
                        Locate &amp; Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            typeof window === 'undefined' ||
                            window.confirm(`Delete school "${sch.name}"?`)
                          ) {
                            void onDeleteSchool(sch.id);
                          }
                        }}
                        aria-label={`Delete ${sch.name}`}
                        className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
