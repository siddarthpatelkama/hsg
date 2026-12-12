import { afterEach, describe, expect, it, vi } from 'vitest';
import type { School } from '../../types/domain';
import {
  parseCoordinatesOrMapsUrl,
  reverseGeocodeCoords,
  searchPlaces,
} from '../placeSearch';

const SAMPLE_SCHOOLS: School[] = [
  {
    id: 'sch-sage',
    name: 'Sage School Medipalli',
    place_id: 'kgmid-119trnf00',
    address: 'Sy. No. 26/A, Opp. C.P.R.I., Warangal Hwy, Medipally',
    district: 'Medchal-Malkajgiri',
    latitude: 17.4071,
    longitude: 78.6042,
    radius_meters: 200,
    geofence_mode: 'strict',
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
  },
];

describe('placeSearch Google-Maps-style parsing & geocoding', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses raw coordinates, N/E degree strings, and Google Maps share URLs', () => {
    expect(parseCoordinatesOrMapsUrl('17.4071, 78.6042')).toEqual({
      latitude: 17.4071,
      longitude: 78.6042,
    });
    expect(parseCoordinatesOrMapsUrl('17.4071° N, 78.6042° E')).toEqual({
      latitude: 17.4071,
      longitude: 78.6042,
    });
    expect(
      parseCoordinatesOrMapsUrl(
        'https://www.google.com/maps/place/Sage+School/@17.407123,78.604245,17z/data=!3m1!4b1!4m6!3m5!1s0x0!8m2!3d17.407999!4d78.604888'
      )
    ).toEqual({
      latitude: 17.407999,
      longitude: 78.604888,
    });
    expect(
      parseCoordinatesOrMapsUrl('https://maps.google.com/?q=17.4198,78.6061')
    ).toEqual({
      latitude: 17.4198,
      longitude: 78.6061,
    });
    expect(parseCoordinatesOrMapsUrl('0, 0')).toBeNull();
    expect(parseCoordinatesOrMapsUrl('95.5, 200.1')).toBeNull();
    expect(parseCoordinatesOrMapsUrl('Vidya Jyothi High School')).toBeNull();
  });

  it('matches local saved schools + Photon geocoder and falls back to Nominatim when sparse', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          features: [
            {
              geometry: { coordinates: [78.6061, 17.4198] },
              properties: {
                osm_id: 9001,
                osm_type: 'N',
                name: 'Vidya Jyothi High School',
                locality: 'Chengicherla',
                district: 'Medchal-Malkajgiri',
                countrycode: 'IN',
              },
            },
            {
              geometry: { coordinates: [-0.1, 51.5] },
              properties: {
                osm_id: 9002,
                name: 'Foreign Place',
                countrycode: 'GB',
              },
            },
          ],
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            place_id: 7711,
            display_name:
              'Medipally High School, Warangal Hwy, Medchal-Malkajgiri, Telangana',
            lat: '17.4102',
            lon: '78.6021',
            address: {
              school: 'Medipally High School',
              state_district: 'Medchal-Malkajgiri',
            },
          },
        ],
      } as Response);

    const hits = await searchPlaces('Medipalli', {
      savedSchools: SAMPLE_SCHOOLS,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(hits.some((h) => h.source === 'saved_school')).toBe(true);
    expect(hits.some((h) => h.name === 'Vidya Jyothi High School')).toBe(true);
    expect(hits.some((h) => h.name === 'Foreign Place')).toBe(false);
    expect(hits.some((h) => h.name === 'Medipally High School')).toBe(true);
  });

  it('returns direct coordinate suggestion immediately without external HTTP calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const hits = await searchPlaces('13.185613, 80.105672', {
      savedSchools: SAMPLE_SCHOOLS,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      source: 'coordinates',
      latitude: 13.185613,
      longitude: 80.105672,
    });
  });

  it('reverse geocodes coordinates via Photon with Nominatim fallback', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: false } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          place_id: 444,
          display_name: 'Adikmet, Hyderabad, Telangana',
          address: { city: 'Hyderabad' },
        }),
      } as Response);

    const resolved = await reverseGeocodeCoords(17.4036, 78.5144);
    expect(resolved).toEqual({
      address: 'Adikmet, Hyderabad, Telangana',
      district: 'Hyderabad',
      placeId: 'osm-444',
    });
    expect(await reverseGeocodeCoords(0, 0)).toBeNull();
  });
});
