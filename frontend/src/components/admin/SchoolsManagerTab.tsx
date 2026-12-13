import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Building2,
  Loader2,
  LocateFixed,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { GeofenceMode, School } from '../../types/domain';
import { acquireVerifiedLocation } from '../../services/antiCheatService';
import {
  parseCoordinatesOrMapsUrl,
  reverseGeocodeCoords,
  searchPlaces,
  type PlaceSearchSuggestion,
} from '../../services/placeSearch';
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
  onDeleteSchool: (
    id: string,
    options?: { force?: boolean; confirmPhrase?: string }
  ) => Promise<void>;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

interface GoogleMapsGlobal {
  maps?: {
    Map: new (
      el: HTMLElement,
      opts: Record<string, unknown>
    ) => {
      setCenter: (pos: { lat: number; lng: number }) => void;
      setZoom?: (zoom: number) => void;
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
  const [suggestions, setSuggestions] = useState<PlaceSearchSuggestion[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [reverseLookupPending, setReverseLookupPending] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [forceDeletePromptId, setForceDeletePromptId] = useState<string | null>(
    null
  );
  const [forceDeleteConfirmText, setForceDeleteConfirmText] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [directorySuccess, setDirectorySuccess] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const suppressNextDebounceRef = useRef(false);
  const zoomRequestedRef = useRef(false);

  // Leaflet refs
  const leafletMapRef = useRef<L.Map | null>(null);
  const leafletMarkerRef = useRef<L.Marker | null>(null);
  const leafletCircleRef = useRef<L.Circle | null>(null);

  // Google Maps refs
  const googleMapRef = useRef<{
    setCenter: (pos: { lat: number; lng: number }) => void;
    setZoom?: (zoom: number) => void;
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
      setTimeout(() => map.invalidateSize(), 150);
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
              zoomRequestedRef.current = true;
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
      if (zoomRequestedRef.current) {
        leafletMapRef.current.setView(
          [latitude, longitude],
          Math.max(leafletMapRef.current.getZoom(), 16),
          { animate: true }
        );
        zoomRequestedRef.current = false;
      } else {
        leafletMapRef.current.panTo([latitude, longitude]);
      }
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
      if (zoomRequestedRef.current) {
        googleMapRef.current.setZoom?.(17);
        zoomRequestedRef.current = false;
      }
    }
  }, [latitude, longitude, radiusMeters]);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  // Google-Maps-style live debounced type-ahead autocomplete
  useEffect(() => {
    if (useGoogleMaps) return undefined;
    const trimmed = searchQuery.trim();

    if (suppressNextDebounceRef.current) {
      suppressNextDebounceRef.current = false;
      return undefined;
    }

    if (trimmed.length < 2) {
      searchAbortRef.current?.abort();
      setSuggestions([]);
      setDropdownOpen(false);
      setHighlightedIndex(-1);
      setSearching(false);
      return undefined;
    }

    const timer = window.setTimeout(() => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      setSearching(true);
      setSearchMessage(null);

      void searchPlaces(trimmed, {
        savedSchools: schools,
        biasLat: latitude,
        biasLng: longitude,
        signal: controller.signal,
      })
        .then((hits) => {
          if (controller.signal.aborted) return;
          setSuggestions(hits);
          setDropdownOpen(hits.length > 0);
          setHighlightedIndex(-1);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearching(false);
          }
        });
    }, 260);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery, useGoogleMaps, schools, latitude, longitude]);

  const handleLoadSchoolForEdit = useCallback((school: School) => {
    setEditingSchoolId(school.id);
    setName(school.name);
    setDistrict(school.district);
    setAddress(school.address);
    setPlaceId(school.place_id ?? '');
    zoomRequestedRef.current = true;
    setLatitude(school.latitude);
    setLongitude(school.longitude);
    setRadiusMeters(school.radius_meters);
    setGeofenceMode(school.geofence_mode);
    setIsActive(school.is_active);
    setFormError(null);
    setFormSuccess(null);
  }, []);

  const handleSelectSuggestion = useCallback(
    (item: PlaceSearchSuggestion) => {
      suppressNextDebounceRef.current = true;
      setSearchQuery(item.name);
      setSuggestions([]);
      setDropdownOpen(false);
      setHighlightedIndex(-1);
      setSearchMessage(null);

      if (item.source === 'saved_school' && item.existingSchoolId) {
        const existing = schools.find((s) => s.id === item.existingSchoolId);
        if (existing) {
          handleLoadSchoolForEdit(existing);
          return;
        }
      }

      zoomRequestedRef.current = true;
      setLatitude(item.latitude);
      setLongitude(item.longitude);

      if (item.source === 'coordinates') {
        setPlaceId(item.placeId);
        setReverseLookupPending(true);
        void reverseGeocodeCoords(item.latitude, item.longitude)
          .then((geo) => {
            if (geo) {
              setAddress(geo.address);
              setDistrict(geo.district);
              if (geo.placeId) setPlaceId(geo.placeId);
            }
          })
          .finally(() => setReverseLookupPending(false));
        return;
      }

      setName(item.name);
      setAddress(item.address);
      setPlaceId(item.placeId);
      setDistrict(item.district);
    },
    [handleLoadSchoolForEdit, schools]
  );

  const handleExplicitSearch = async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;

    // Allow coordinate/Google Maps URL jump even when Google Maps mode is enabled
    const parsedCoords = parseCoordinatesOrMapsUrl(trimmed);
    if (useGoogleMaps && parsedCoords) {
      handleSelectSuggestion({
        id: `coords-${parsedCoords.latitude}-${parsedCoords.longitude}`,
        source: 'coordinates',
        name: `Pin at ${parsedCoords.latitude.toFixed(6)}, ${parsedCoords.longitude.toFixed(6)}`,
        address: 'Coordinates',
        district: 'Telangana',
        latitude: parsedCoords.latitude,
        longitude: parsedCoords.longitude,
        placeId: `coords-${parsedCoords.latitude.toFixed(5)}-${parsedCoords.longitude.toFixed(5)}`,
      });
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearching(true);
    setSearchMessage(null);

    try {
      const hits = await searchPlaces(trimmed, {
        savedSchools: schools,
        biasLat: latitude,
        biasLng: longitude,
        includeNominatimFallback: true,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (hits.length === 0) {
        setSuggestions([]);
        setDropdownOpen(false);
        setSearchMessage(
          'No matching places found. Try typing the locality name, pasting Google Maps coordinates (e.g. 17.4071, 78.6042), or dragging the HSG pin on the map.'
        );
      } else if (hits.length === 1) {
        handleSelectSuggestion(hits[0]);
      } else {
        setSuggestions(hits);
        setDropdownOpen(true);
        setHighlightedIndex(0);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setSearchMessage(
        'Place lookup unavailable offline or rate-limited. Drag the map pin or enter latitude/longitude manually.'
      );
    } finally {
      if (!controller.signal.aborted) {
        setSearching(false);
      }
    }
  };

  const handleCenterOnMyGps = async () => {
    setLocatingGps(true);
    setSearchMessage(null);
    try {
      const gps = await acquireVerifiedLocation({ timeoutMs: 8000 });
      if (gps.lat === null || gps.lng === null) {
        setSearchMessage(
          gps.reason ?? 'Could not acquire GPS fix. Enable device location permission.'
        );
        return;
      }
      const lat = Number(gps.lat.toFixed(6));
      const lng = Number(gps.lng.toFixed(6));
      zoomRequestedRef.current = true;
      setLatitude(lat);
      setLongitude(lng);

      setReverseLookupPending(true);
      const geo = await reverseGeocodeCoords(lat, lng).finally(() =>
        setReverseLookupPending(false)
      );
      if (geo) {
        setAddress(geo.address);
        setDistrict(geo.district);
        if (geo.placeId) setPlaceId(geo.placeId);
      }
    } catch {
      setSearchMessage('Unable to fetch GPS location from this device.');
    } finally {
      setLocatingGps(false);
    }
  };

  const handleReverseLookupPin = async () => {
    setReverseLookupPending(true);
    setSearchMessage(null);
    try {
      const geo = await reverseGeocodeCoords(latitude, longitude);
      if (!geo) {
        setSearchMessage('Could not resolve address for current pin coordinates.');
        return;
      }
      setAddress(geo.address);
      setDistrict(geo.district);
      if (geo.placeId) setPlaceId(geo.placeId);
    } catch {
      setSearchMessage('Address lookup timed out or unavailable offline.');
    } finally {
      setReverseLookupPending(false);
    }
  };

  const resetForm = useCallback(() => {
    setEditingSchoolId(null);
    setName('');
    setDistrict('Hyderabad');
    setAddress('');
    setPlaceId('');
    zoomRequestedRef.current = true;
    setLatitude(17.4036);
    setLongitude(78.5144);
    setRadiusMeters(defaultRadiusMeters || 200);
    setGeofenceMode('strict');
    setIsActive(true);
    setFormError(null);
    setFormSuccess(null);
  }, [defaultRadiusMeters]);

  const handleToggleSchoolPatch = async (
    schoolId: string,
    patch: Partial<Omit<School, 'id' | 'created_at'>>
  ) => {
    setDirectoryError(null);
    setDirectorySuccess(null);
    try {
      await onUpdateSchool(schoolId, patch);
    } catch (err) {
      setDirectoryError(
        err instanceof Error ? err.message : 'Failed to update school.'
      );
    }
  };

  const handleExecuteDeleteSchool = async (
    school: School,
    force = false
  ) => {
    if (force && forceDeleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setDirectoryError('Type DELETE to permanently remove this school and its linked attendance records.');
      return;
    }
    setDeletingId(school.id);
    setDirectoryError(null);
    setDirectorySuccess(null);
    try {
      await onDeleteSchool(
        school.id,
        force
          ? { force: true, confirmPhrase: forceDeleteConfirmText.trim().toUpperCase() }
          : undefined
      );
      setConfirmDeleteId(null);
      setForceDeletePromptId(null);
      setForceDeleteConfirmText('');
      if (editingSchoolId === school.id) {
        resetForm();
      }
      setDirectorySuccess(
        force
          ? `Deleted "${school.name}" and its linked attendance logs (logged to immutable audit trail).`
          : `Deleted "${school.name}".`
      );
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      const msg =
        err instanceof Error ? err.message : 'Failed to delete school.';
      if (!force && (code === 'SCHOOL_HAS_ATTENDANCE' || msg.includes('SCHOOL_HAS_ATTENDANCE'))) {
        setConfirmDeleteId(null);
        setForceDeletePromptId(school.id);
        setForceDeleteConfirmText('');
        setDirectoryError(
          `"${school.name}" has recorded attendance history. Use "Deactivate" to preserve logs, or type DELETE to permanently delete this school and its attendance records.`
        );
      } else {
        setDirectoryError(msg);
      }
    } finally {
      setDeletingId(null);
    }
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-hsg-navy">
            Schools &amp; Geofence Perimeter Manager
          </h2>
          <p className="text-sm text-slate-600">
            Search schools actively via{' '}
            {useGoogleMaps
              ? 'Google Places Autocomplete'
              : 'Live Place Autocomplete + Interactive Leaflet Map'}
            , paste Google Maps links or coordinates, adjust the geofence ring,
            and manage strict vs flagged enforcement
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <div ref={searchBoxRef} className="relative z-[1000]">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  role="combobox"
                  aria-expanded={dropdownOpen}
                  aria-autocomplete="list"
                  aria-controls="school-map-suggestions"
                  value={searchQuery}
                  onFocus={() => {
                    if (!useGoogleMaps && suggestions.length > 0) {
                      setDropdownOpen(true);
                    }
                  }}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (useGoogleMaps) {
                      if (e.key === 'Enter' && parseCoordinatesOrMapsUrl(searchQuery)) {
                        e.preventDefault();
                        void handleExplicitSearch();
                      }
                      return;
                    }

                    if (e.key === 'ArrowDown' && suggestions.length > 0) {
                      e.preventDefault();
                      setDropdownOpen(true);
                      setHighlightedIndex((prev) =>
                        prev < suggestions.length - 1 ? prev + 1 : 0
                      );
                    } else if (e.key === 'ArrowUp' && suggestions.length > 0) {
                      e.preventDefault();
                      setDropdownOpen(true);
                      setHighlightedIndex((prev) =>
                        prev > 0 ? prev - 1 : suggestions.length - 1
                      );
                    } else if (e.key === 'Escape') {
                      setDropdownOpen(false);
                      setHighlightedIndex(-1);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (
                        dropdownOpen &&
                        highlightedIndex >= 0 &&
                        suggestions[highlightedIndex]
                      ) {
                        handleSelectSuggestion(suggestions[highlightedIndex]);
                      } else {
                        void handleExplicitSearch();
                      }
                    }
                  }}
                  placeholder={
                    useGoogleMaps
                      ? 'Search school via Google Places or paste coordinates...'
                      : 'Search school, locality, or paste Google Maps link / lat, lng...'
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-hsg-navy focus:outline-none focus:ring-1 focus:ring-hsg-navy"
                />
                {searching ? (
                  <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin text-hsg-navy" />
                ) : (
                  searchQuery.length > 0 && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        searchAbortRef.current?.abort();
                        setSearchQuery('');
                        setSuggestions([]);
                        setDropdownOpen(false);
                        setHighlightedIndex(-1);
                        setSearchMessage(null);
                        searchInputRef.current?.focus();
                      }}
                      className="absolute right-2 top-2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )
                )}
              </div>

              <div className="flex shrink-0 gap-2">
                {!useGoogleMaps && (
                  <button
                    type="button"
                    onClick={() => void handleExplicitSearch()}
                    disabled={searching || !searchQuery.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-hsg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-hsg-navy/90 disabled:opacity-60"
                  >
                    <Search className="h-3.5 w-3.5" />
                    Search
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCenterOnMyGps()}
                  disabled={locatingGps}
                  title="Center map pin on my current GPS coordinates"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  {locatingGps ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-hsg-navy" />
                  ) : (
                    <LocateFixed className="h-3.5 w-3.5 text-hsg-saffron" />
                  )}
                  My GPS
                </button>
              </div>
            </div>

            {!useGoogleMaps && dropdownOpen && suggestions.length > 0 && (
              <div
                id="school-map-suggestions"
                role="listbox"
                className="absolute left-0 right-0 top-full z-[1000] mt-1.5 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg"
              >
                {suggestions.map((item, idx) => {
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleSelectSuggestion(item)}
                      className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left text-xs transition ${
                        isHighlighted ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      {item.source === 'saved_school' ? (
                        <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-hsg-navy" />
                      ) : item.source === 'coordinates' ? (
                        <LocateFixed className="mt-0.5 h-4 w-4 shrink-0 text-hsg-green" />
                      ) : (
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-hsg-saffron" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            {item.name}
                          </span>
                          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {item.source === 'saved_school'
                              ? 'Saved School'
                              : item.source === 'coordinates'
                                ? 'GPS Coordinates'
                                : 'Map Match'}
                          </span>
                        </div>
                        <p className="truncate text-[11px] text-slate-500">
                          {item.address}
                        </p>
                      </div>
                      <span className="hidden shrink-0 font-mono text-[10px] text-slate-400 tabular-nums sm:inline">
                        {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {searchMessage && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {searchMessage}
            </div>
          )}

          <div
            ref={mapContainerRef}
            data-testid="school-geofence-map"
            className="relative z-0 h-[340px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
            <span>
              Drag the <strong>HSG</strong> pin or tap anywhere on the map to
              fine-tune the geofence center.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleReverseLookupPin()}
                disabled={reverseLookupPending}
                className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-hsg-navy hover:bg-slate-50 disabled:opacity-60"
              >
                {reverseLookupPending ? 'Looking up address...' : 'Fill address from pin'}
              </button>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-hsg-navy">
                {latitude.toFixed(6)}, {longitude.toFixed(6)} • {radiusMeters} m
                ring
              </span>
            </div>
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

          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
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

          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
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

          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-hsg-navy">
            Registered Telangana Schools ({schools.length})
          </h3>
          <span className="text-xs text-slate-500">
            Click &ldquo;Locate &amp; Edit&rdquo; to inspect or drag perimeter on map
          </span>
        </div>

        {directoryError && (
          <div
            role="alert"
            className="border-b border-red-200 bg-red-50 px-5 py-2.5 text-xs font-medium text-red-800"
          >
            {directoryError}
          </div>
        )}
        {directorySuccess && (
          <div className="border-b border-green-200 bg-green-50 px-5 py-2.5 text-xs font-medium text-green-800">
            {directorySuccess}
          </div>
        )}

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
                        void handleToggleSchoolPatch(sch.id, {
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
                        void handleToggleSchoolPatch(sch.id, {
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
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleLoadSchoolForEdit(sch)}
                        className="rounded-lg border border-hsg-navy/20 bg-hsg-navy/5 px-2.5 py-1 text-xs font-semibold text-hsg-navy hover:bg-hsg-navy/10"
                      >
                        Locate &amp; Edit
                      </button>

                      {forceDeletePromptId === sch.id ? (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <input
                            type="text"
                            data-testid="force-delete-confirm-input"
                            aria-label="Type DELETE to confirm"
                            value={forceDeleteConfirmText}
                            onChange={(e) =>
                              setForceDeleteConfirmText(e.target.value)
                            }
                            placeholder="Type DELETE"
                            className="w-24 rounded-lg border border-red-300 bg-white px-2 py-1 text-[11px] font-mono uppercase text-red-900 placeholder:normal-case focus:border-red-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={deletingId === sch.id}
                            onClick={() => {
                              setForceDeletePromptId(null);
                              setForceDeleteConfirmText('');
                              void handleToggleSchoolPatch(sch.id, {
                                is_active: false,
                              }).then(() =>
                                setDirectorySuccess(
                                  `Deactivated "${sch.name}" (attendance logs preserved).`
                                )
                              );
                            }}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                          >
                            Deactivate
                          </button>
                          <button
                            type="button"
                            data-testid="force-delete-execute-btn"
                            disabled={
                              deletingId === sch.id ||
                              forceDeleteConfirmText.trim().toUpperCase() !==
                                'DELETE'
                            }
                            onClick={() =>
                              void handleExecuteDeleteSchool(sch, true)
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {deletingId === sch.id && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            Delete + Logs
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === sch.id}
                            onClick={() => {
                              setForceDeletePromptId(null);
                              setForceDeleteConfirmText('');
                              setDirectoryError(null);
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : confirmDeleteId === sch.id ? (
                        <>
                          <button
                            type="button"
                            disabled={deletingId === sch.id}
                            onClick={() =>
                              void handleExecuteDeleteSchool(sch, false)
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            {deletingId === sch.id && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === sch.id}
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setForceDeletePromptId(null);
                            setDirectoryError(null);
                            setDirectorySuccess(null);
                            setConfirmDeleteId(sch.id);
                          }}
                          aria-label={`Delete ${sch.name}`}
                          className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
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
