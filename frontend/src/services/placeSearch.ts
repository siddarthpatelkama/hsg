import type { School } from '../types/domain';

export interface PlaceSearchSuggestion {
  id: string;
  source: 'coordinates' | 'saved_school' | 'photon' | 'nominatim';
  name: string;
  address: string;
  district: string;
  latitude: number;
  longitude: number;
  placeId: string;
  existingSchoolId?: string;
}

interface PhotonFeature {
  geometry?: {
    coordinates?: [number, number];
  };
  properties?: {
    osm_type?: string;
    osm_id?: number | string;
    name?: string;
    street?: string;
    housenumber?: string;
    locality?: string;
    suburb?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
    countrycode?: string;
  };
}

interface NominatimItem {
  place_id: number | string;
  display_name: string;
  lat: string;
  lon: string;
  name?: string;
  address?: {
    school?: string;
    college?: string;
    university?: string;
    amenity?: string;
    building?: string;
    road?: string;
    suburb?: string;
    state_district?: string;
    county?: string;
    city?: string;
    town?: string;
  };
}

const DEFAULT_TELANGANA_LAT = 17.4036;
const DEFAULT_TELANGANA_LNG = 78.5144;

function isValidCoordPair(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/**
 * Parses pasted raw coordinates (e.g. "17.4071, 78.6042", "17.4071° N, 78.6042° E")
 * or Google Maps URLs containing @lat,lng, ?q=lat,lng, or !3dlat!4dlng pins.
 */
export function parseCoordinatesOrMapsUrl(
  rawInput: string
): { latitude: number; longitude: number } | null {
  const input = rawInput.trim();
  if (!input) return null;

  // Google Maps exact pin syntax: !3d17.4071!4d78.6042
  const pinMatch = input.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/i);
  if (pinMatch) {
    const lat = Number(pinMatch[1]);
    const lng = Number(pinMatch[2]);
    if (isValidCoordPair(lat, lng)) {
      return {
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
      };
    }
  }

  // Google Maps URL patterns: @lat,lng or q=lat,lng or ll=lat,lng
  const urlMatch = input.match(
    /(?:@|[?&](?:q|query|ll)=)\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i
  );
  if (urlMatch) {
    const lat = Number(urlMatch[1]);
    const lng = Number(urlMatch[2]);
    if (isValidCoordPair(lat, lng)) {
      return {
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
      };
    }
  }

  // Direct coordinate text: "17.4071, 78.6042" or "17.4071° N, 78.6042° E"
  const plainMatch = input.match(
    /^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*\)?$/i
  );
  if (plainMatch) {
    let lat = Number(plainMatch[1]);
    let lng = Number(plainMatch[3]);
    if (plainMatch[2]?.toUpperCase() === 'S') lat = -Math.abs(lat);
    if (plainMatch[4]?.toUpperCase() === 'W') lng = -Math.abs(lng);
    if (isValidCoordPair(lat, lng)) {
      return {
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
      };
    }
  }

  return null;
}

function formatPhotonAddress(props: NonNullable<PhotonFeature['properties']>): {
  name: string;
  address: string;
  district: string;
} {
  const streetLine = [props.housenumber, props.street]
    .filter(Boolean)
    .join(' ');
  const parts = [
    streetLine,
    props.locality,
    props.suburb,
    props.district,
    props.city,
    props.county,
    props.state,
    props.postcode,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .filter((v, idx, arr) => arr.indexOf(v) === idx);

  const primaryName =
    props.name?.trim() ||
    parts[0] ||
    'Selected Location';
  const addressParts = parts.filter(
    (p) => p.toLowerCase() !== primaryName.toLowerCase()
  );
  const fullAddress =
    addressParts.length > 0
      ? `${primaryName}, ${addressParts.join(', ')}`
      : primaryName;
  const district =
    props.district ||
    props.county ||
    props.city ||
    props.state ||
    'Telangana';

  return { name: primaryName, address: fullAddress, district };
}

function dedupeSuggestions(
  items: PlaceSearchSuggestion[]
): PlaceSearchSuggestion[] {
  const seen = new Set<string>();
  const output: PlaceSearchSuggestion[] = [];
  for (const item of items) {
    const key = `${item.source === 'saved_school' ? 'saved' : 'geo'}:${item.name
      .trim()
      .toLowerCase()}:${item.latitude.toFixed(4)}:${item.longitude.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(item);
  }
  return output;
}

export async function searchPlaces(
  query: string,
  options: {
    savedSchools?: School[];
    biasLat?: number;
    biasLng?: number;
    signal?: AbortSignal;
    includeNominatimFallback?: boolean;
  } = {}
): Promise<PlaceSearchSuggestion[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const results: PlaceSearchSuggestion[] = [];

  // 1. Direct coordinates / Google Maps URL
  const parsedCoords = parseCoordinatesOrMapsUrl(trimmed);
  if (parsedCoords) {
    results.push({
      id: `coords-${parsedCoords.latitude}-${parsedCoords.longitude}`,
      source: 'coordinates',
      name: `Pin at ${parsedCoords.latitude.toFixed(6)}, ${parsedCoords.longitude.toFixed(6)}`,
      address: 'Exact GPS / Google Maps coordinates — click to center map & lookup address',
      district: 'Telangana',
      latitude: parsedCoords.latitude,
      longitude: parsedCoords.longitude,
      placeId: `coords-${parsedCoords.latitude.toFixed(5)}-${parsedCoords.longitude.toFixed(5)}`,
    });
  }

  // 2. Instant match against saved schools in database
  const qLower = trimmed.toLowerCase();
  if (options.savedSchools && options.savedSchools.length > 0 && trimmed.length >= 2) {
    const matchingSaved = options.savedSchools
      .filter(
        (sch) =>
          sch.name.toLowerCase().includes(qLower) ||
          sch.address.toLowerCase().includes(qLower) ||
          sch.district.toLowerCase().includes(qLower)
      )
      .slice(0, 3);

    for (const sch of matchingSaved) {
      results.push({
        id: `saved-${sch.id}`,
        source: 'saved_school',
        name: sch.name,
        address: sch.address || `${sch.district}, Telangana`,
        district: sch.district || 'Telangana',
        latitude: sch.latitude,
        longitude: sch.longitude,
        placeId: sch.place_id ?? '',
        existingSchoolId: sch.id,
      });
    }
  }

  // 3. Skip external geocoder for pure coordinate paste when it was already parsed
  if (parsedCoords && /^[@\d.,\s°NSEW()+-]+$/i.test(trimmed)) {
    return results;
  }

  const latBias = options.biasLat ?? DEFAULT_TELANGANA_LAT;
  const lngBias = options.biasLng ?? DEFAULT_TELANGANA_LNG;

  let photonHits: PlaceSearchSuggestion[] = [];
  if (trimmed.length >= 2) {
    try {
      const photonParams = new URLSearchParams({
        q: trimmed,
        lat: String(latBias),
        lon: String(lngBias),
        limit: '8',
        lang: 'en',
      });
      const resp = await fetch(
        `https://photon.komoot.io/api/?${photonParams.toString()}`,
        {
          headers: { Accept: 'application/json' },
          signal: options.signal,
        }
      );
      if (resp.ok) {
        const json = (await resp.json()) as { features?: PhotonFeature[] };
        const features = json.features ?? [];
        // Keep Indian results first so local searches don't jump abroad
        const sorted = [...features].sort((a, b) => {
          const aIn = a.properties?.countrycode === 'IN' ? 0 : 1;
          const bIn = b.properties?.countrycode === 'IN' ? 0 : 1;
          return aIn - bIn;
        });

        for (let idx = 0; idx < sorted.length && photonHits.length < 6; idx += 1) {
          const f = sorted[idx];
          const code = f.properties?.countrycode;
          if (code && code !== 'IN') continue;
          const coords = f.geometry?.coordinates;
          const props = f.properties ?? {};
          if (!coords || coords.length < 2) continue;
          const lng = Number(coords[0]);
          const lat = Number(coords[1]);
          if (!isValidCoordPair(lat, lng)) continue;
          const formatted = formatPhotonAddress(props);
          const osmPrefix = props.osm_type ? `${props.osm_type}-` : '';
          photonHits.push({
            id: `photon-${props.osm_id ?? idx}-${lat.toFixed(5)}`,
            source: 'photon',
            name: formatted.name,
            address: formatted.address,
            district: formatted.district,
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lng.toFixed(6)),
            placeId: props.osm_id
              ? `osm-${osmPrefix}${props.osm_id}`
              : `osm-${lat.toFixed(5)}-${lng.toFixed(5)}`,
          });
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
    }
  }

  results.push(...photonHits);

  // 4. Nominatim fallback when Photon returned sparse hits or explicit submit requested
  if (
    trimmed.length >= 3 &&
    (options.includeNominatimFallback || photonHits.length < 3)
  ) {
    try {
      const nomParams = new URLSearchParams({
        format: 'jsonv2',
        addressdetails: '1',
        limit: '6',
        countrycodes: 'in',
        viewbox: '77.0,19.9,81.5,15.8',
        q: trimmed,
      });
      const nomResp = await fetch(
        `https://nominatim.openstreetmap.org/search?${nomParams.toString()}`,
        {
          headers: { Accept: 'application/json' },
          signal: options.signal,
        }
      );
      if (nomResp.ok) {
        const nomData = (await nomResp.json()) as NominatimItem[];
        for (const item of nomData) {
          const lat = Number(item.lat);
          const lng = Number(item.lon);
          if (!isValidCoordPair(lat, lng)) continue;
          const inferredName =
            item.name ||
            item.address?.school ||
            item.address?.college ||
            item.address?.amenity ||
            item.address?.building ||
            item.display_name.split(',')[0] ||
            'Selected Place';
          results.push({
            id: `nom-${item.place_id}`,
            source: 'nominatim',
            name: inferredName.trim(),
            address: item.display_name,
            district:
              item.address?.state_district ||
              item.address?.county ||
              item.address?.city ||
              item.address?.town ||
              'Telangana',
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lng.toFixed(6)),
            placeId: `osm-${item.place_id}`,
          });
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
    }
  }

  return dedupeSuggestions(results).slice(0, 8);
}

export async function reverseGeocodeCoords(
  latitude: number,
  longitude: number,
  signal?: AbortSignal
): Promise<{ address: string; district: string; placeId?: string } | null> {
  if (!isValidCoordPair(latitude, longitude)) return null;

  try {
    const resp = await fetch(
      `https://photon.komoot.io/reverse?lat=${encodeURIComponent(
        latitude
      )}&lon=${encodeURIComponent(longitude)}&lang=en`,
      { headers: { Accept: 'application/json' }, signal }
    );
    if (resp.ok) {
      const json = (await resp.json()) as { features?: PhotonFeature[] };
      const first = json.features?.[0];
      if (first?.properties) {
        const formatted = formatPhotonAddress(first.properties);
        return {
          address: formatted.address,
          district: formatted.district,
          placeId: first.properties.osm_id
            ? `osm-${first.properties.osm_id}`
            : undefined,
        };
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
  }

  try {
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        latitude
      )}&lon=${encodeURIComponent(longitude)}`,
      { headers: { Accept: 'application/json' }, signal }
    );
    if (resp.ok) {
      const data = (await resp.json()) as NominatimItem;
      if (data.display_name) {
        return {
          address: data.display_name,
          district:
            data.address?.state_district ||
            data.address?.county ||
            data.address?.city ||
            data.address?.town ||
            'Telangana',
          placeId: data.place_id ? `osm-${data.place_id}` : undefined,
        };
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
  }

  return null;
}
