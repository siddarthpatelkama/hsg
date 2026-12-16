import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { GeoJsonObject, Feature, Geometry } from 'geojson';
import { MapPin, RefreshCw } from 'lucide-react';
import type { PublicAnalyticsSummary } from '../../types/domain';

type PublicAnalyticsDistrictRow =
  PublicAnalyticsSummary['district_summary'][number];

export interface TelanganaFootprintMapCardProps {
  districtRows: PublicAnalyticsDistrictRow[];
  selectedMonth: string;
}

interface TelanganaGeoProperties {
  dt_code?: string;
  district?: string;
  dtname?: string;
  DTNAME?: string;
  DISTRICT?: string;
  DIST_NAME?: string;
  district_name?: string;
  District?: string;
  name?: string;
  NAME?: string;
  dt_name?: string;
}

interface TelanganaGeoFeatureCollection {
  type: 'FeatureCollection';
  features: Array<Feature<Geometry, TelanganaGeoProperties>>;
}

interface NormalizedDistrictMetrics {
  campuses: number;
  punches: number;
  completedShifts: number;
  insidePunches: number;
  insideRate: number | null;
}

const DISTRICT_ALIAS_TO_CANONICAL: Record<string, string> = {
  rangareddy: 'rangareddy',
  medchalmalkajgiri: 'medchalmalkajgiri',
  medchal: 'medchalmalkajgiri',
  malkajgiri: 'medchalmalkajgiri',
  yadadri: 'yadadribhuvanagiri',
  yadadribhuvanagiri: 'yadadribhuvanagiri',
  bhuvanagiri: 'yadadribhuvanagiri',
  hanumakonda: 'warangalurban',
  hanamkonda: 'warangalurban',
  warangalurban: 'warangalurban',
  warangal: 'warangalrural',
  warangalrural: 'warangalrural',
  bhadradrikothagudem: 'bhadradrikothagudem',
  kothagudem: 'bhadradrikothagudem',
  jayashankarbhupalapally: 'jayashankarbhupalapally',
  bhupalpally: 'jayashankarbhupalapally',
  jogulambagadwal: 'jogulambagadwal',
  gadwal: 'jogulambagadwal',
  rajannasircilla: 'rajannasircilla',
  sircilla: 'rajannasircilla',
  komarambheem: 'komarambheem',
  kumurambheem: 'komarambheem',
  kumurambheemasifabad: 'komarambheem',
  asifabad: 'komarambheem',
};

function normalizeDistrictKey(value: string): string {
  const cleaned = String(value || '')
    .toLowerCase()
    .replace(/\bdistrict\b/g, '')
    .replace(/[^a-z0-9]/g, '');
  return DISTRICT_ALIAS_TO_CANONICAL[cleaned] ?? cleaned;
}

function getFeatureDistrictName(
  feature: Feature<Geometry, TelanganaGeoProperties>
): string {
  const p = feature.properties || {};
  const candidate =
    p.district ??
    p.dtname ??
    p.DTNAME ??
    p.DISTRICT ??
    p.DIST_NAME ??
    p.district_name ??
    p.District ??
    p.name ??
    p.NAME ??
    p.dt_name;
  return String(candidate || 'Unknown District').trim();
}

function getChoroplethFill(metrics: NormalizedDistrictMetrics | null): string {
  if (!metrics) return '#e9f3ec';
  if (metrics.campuses >= 10) return '#087443';
  if (metrics.campuses >= 5) return '#15965b';
  if (metrics.campuses > 0) return '#7bc99b';
  return '#e9f3ec';
}

function buildPolygonStyle(
  metrics: NormalizedDistrictMetrics | null,
  isSelected: boolean
): L.PathOptions {
  return {
    fillColor: getChoroplethFill(metrics),
    weight: isSelected ? 3 : 1.5,
    opacity: 1,
    color: isSelected ? '#064e3b' : '#ffffff',
    fillOpacity: isSelected ? 0.98 : metrics ? 0.85 : 0.65,
  };
}

export const TelanganaFootprintMapCard: React.FC<
  TelanganaFootprintMapCardProps
> = ({ districtRows, selectedMonth }) => {
  const [geoData, setGeoData] =
    useState<TelanganaGeoFeatureCollection | null>(null);
  const [geoError, setGeoError] = useState<string>('');
  const [selectedDistrictName, setSelectedDistrictName] = useState<
    string | null
  >(null);
  const [filterMode, setFilterMode] = useState<'all' | 'active'>('all');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const geoLayerRef = useRef<L.GeoJSON | null>(null);
  const layerByKeyRef = useRef<Map<string, L.Layer>>(new Map());
  const selectedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/data/telangana-districts.geojson')
      .then((res) => {
        if (!res.ok) {
          throw new Error('Could not load Telangana district boundaries.');
        }
        return res.json() as Promise<TelanganaGeoFeatureCollection>;
      })
      .then((data) => {
        if (cancelled) return;
        if (!data?.features?.length) {
          throw new Error('Telangana GeoJSON contains no district features.');
        }
        setGeoData(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setGeoError(
            err instanceof Error
              ? err.message
              : 'Unable to load Telangana district boundaries.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Build normalized lookup exclusively for recognizable Telangana district polygons;
  // do NOT force sub-district mandal strings or outstation names onto wrong polygons.
  const { districtMetricsMap, recognizedGeoKeys } = useMemo(() => {
    const keys = new Set<string>();
    if (geoData) {
      for (const f of geoData.features) {
        keys.add(normalizeDistrictKey(getFeatureDistrictName(f)));
      }
    }

    const map = new Map<string, NormalizedDistrictMetrics>();
    for (const row of districtRows) {
      const key = normalizeDistrictKey(row.district);
      // Only match cleanly to an official Telangana district key
      if (geoData && !keys.has(key)) {
        continue;
      }
      const prev = map.get(key);
      if (!prev) {
        map.set(key, {
          campuses: row.campuses,
          punches: row.total_punches,
          completedShifts: row.completed_shifts,
          insidePunches: row.inside_punches,
          insideRate: row.compliance_pct,
        });
      } else {
        const nextPunches = prev.punches + row.total_punches;
        const nextInside = prev.insidePunches + row.inside_punches;
        map.set(key, {
          campuses: prev.campuses + row.campuses,
          punches: nextPunches,
          completedShifts: prev.completedShifts + row.completed_shifts,
          insidePunches: nextInside,
          insideRate:
            nextPunches > 0
              ? Math.round((nextInside / nextPunches) * 1000) / 10
              : null,
        });
      }
    }
    return { districtMetricsMap: map, recognizedGeoKeys: keys };
  }, [districtRows, geoData]);

  // Any raw Supabase rows that are sub-district mandal labels or outside Telangana
  const unmappedRows = useMemo(() => {
    if (!geoData) return [] as PublicAnalyticsDistrictRow[];
    return districtRows.filter(
      (r) => !recognizedGeoKeys.has(normalizeDistrictKey(r.district))
    );
  }, [districtRows, geoData, recognizedGeoKeys]);

  const mappedDistrictList = useMemo(() => {
    if (!geoData) return [];
    return geoData.features
      .map((feature) => {
        const name = getFeatureDistrictName(feature);
        const key = normalizeDistrictKey(name);
        const metrics = districtMetricsMap.get(key) ?? null;
        return { name, key, metrics };
      })
      .sort((a, b) => {
        const aScore = a.metrics ? a.metrics.campuses * 100 + a.metrics.punches : -1;
        const bScore = b.metrics ? b.metrics.campuses * 100 + b.metrics.punches : -1;
        if (bScore !== aScore) return bScore - aScore;
        return a.name.localeCompare(b.name);
      });
  }, [geoData, districtMetricsMap]);

  const visibleDistrictList = useMemo(() => {
    if (filterMode === 'active') {
      const onlyActive = mappedDistrictList.filter((d) => d.metrics !== null);
      return onlyActive.length > 0 ? onlyActive : mappedDistrictList;
    }
    return mappedDistrictList;
  }, [mappedDistrictList, filterMode]);

  const activeDistrict = useMemo(() => {
    if (mappedDistrictList.length === 0) return null;
    if (selectedDistrictName) {
      const exact = mappedDistrictList.find(
        (d) => d.name === selectedDistrictName
      );
      if (exact) return exact;
    }
    return (
      mappedDistrictList.find((d) => d.metrics !== null) ??
      mappedDistrictList[0]
    );
  }, [mappedDistrictList, selectedDistrictName]);

  selectedKeyRef.current = activeDistrict?.key ?? null;

  const totalMappedCampuses = useMemo(
    () =>
      Array.from(districtMetricsMap.values()).reduce(
        (sum, item) => sum + item.campuses,
        0
      ),
    [districtMetricsMap]
  );

  const totalMappedPunches = useMemo(
    () =>
      Array.from(districtMetricsMap.values()).reduce(
        (sum, item) => sum + item.punches,
        0
      ),
    [districtMetricsMap]
  );

  // Initialize Leaflet + OpenStreetMap/CARTO Positron + GeoJSON polygons
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || !geoData) return undefined;
    if (typeof L.map !== 'function') return undefined;

    try {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }

      const map = L.map(container, {
        center: [17.9, 79.0],
        zoom: 7,
        minZoom: 6,
        maxZoom: 11,
        scrollWheelZoom: false,
        zoomControl: true,
      });

      if (typeof L.tileLayer === 'function') {
        L.tileLayer(
          'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
          {
            attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
            subdomains: 'abcd',
            maxZoom: 18,
          }
        ).addTo(map);
      }

      layerByKeyRef.current.clear();

      if (typeof L.geoJSON === 'function') {
        const geoLayer = L.geoJSON(geoData as unknown as GeoJsonObject, {
          style: (feature) => {
            if (!feature) return buildPolygonStyle(null, false);
            const fname = getFeatureDistrictName(
              feature as Feature<Geometry, TelanganaGeoProperties>
            );
            const key = normalizeDistrictKey(fname);
            const metrics = districtMetricsMap.get(key) ?? null;
            return buildPolygonStyle(metrics, selectedKeyRef.current === key);
          },
          onEachFeature: (feature, layer) => {
            const typed = feature as Feature<Geometry, TelanganaGeoProperties>;
            const name = getFeatureDistrictName(typed);
            const key = normalizeDistrictKey(name);
            const metrics = districtMetricsMap.get(key) ?? null;
            layerByKeyRef.current.set(key, layer);

            const tooltipText = metrics
              ? `${name} · ${metrics.campuses} campuses · ${metrics.punches} punches${
                  metrics.insideRate !== null
                    ? ` · ${metrics.insideRate}% inside`
                    : ''
                }`
              : `${name} · No mapped campuses`;

            if ('bindTooltip' in layer && typeof layer.bindTooltip === 'function') {
              layer.bindTooltip(tooltipText, {
                sticky: true,
                direction: 'top',
                className: 'hsg-district-tooltip',
              });
            }

            layer.on({
              mouseover: (event: L.LeafletMouseEvent) => {
                const target = event.target as L.Path;
                target.setStyle({
                  weight: 3,
                  color: '#064e3b',
                  fillOpacity: 1,
                });
                if (typeof target.bringToFront === 'function') {
                  target.bringToFront();
                }
              },
              mouseout: (event: L.LeafletMouseEvent) => {
                const target = event.target as L.Path;
                target.setStyle(
                  buildPolygonStyle(metrics, selectedKeyRef.current === key)
                );
              },
              click: () => {
                setSelectedDistrictName(name);
              },
            });
          },
        }).addTo(map);

        geoLayerRef.current = geoLayer;

        if (typeof geoLayer.getBounds === 'function') {
          const bounds = geoLayer.getBounds();
          if (bounds?.isValid?.()) {
            map.fitBounds(bounds, { padding: [16, 16] });
          }
        }
      }

      mapRef.current = map;
      window.setTimeout(() => {
        try {
          mapRef.current?.invalidateSize();
        } catch {
          // Ignore size invalidation if already unmounted
        }
      }, 150);

      return () => {
        layerByKeyRef.current.clear();
        geoLayerRef.current = null;
        if (mapRef.current) {
          mapRef.current.remove();
          mapRef.current = null;
        }
      };
    } catch {
      return undefined;
    }
  }, [geoData, districtMetricsMap]);

  // Keep selected polygon border highlighted cleanly when user clicks table list
  useEffect(() => {
    layerByKeyRef.current.forEach((layer, key) => {
      const path = layer as L.Path;
      if (typeof path.setStyle !== 'function') return;
      const metrics = districtMetricsMap.get(key) ?? null;
      const isSelected = activeDistrict?.key === key;
      path.setStyle(buildPolygonStyle(metrics, isSelected));
      if (isSelected && typeof path.bringToFront === 'function') {
        path.bringToFront();
      }
    });
  }, [activeDistrict, districtMetricsMap]);

  return (
    <section
      data-testid="telangana-district-map-card"
      className="overflow-hidden rounded-xl border border-[#EAEAEA] bg-white"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EAEAEA] px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#C6E7D1] bg-[#EDF7F0] text-[#15803D]">
            <MapPin className="h-4 w-4" strokeWidth={2} />
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-widest text-[#15803D]">
              Geographical Analytics · {selectedMonth}
            </span>
            <h2 className="text-base font-semibold text-[#111827] sm:text-lg">
              Regional District Footprint
            </h2>
            <p className="text-xs text-slate-500">
              Interactive Telangana 33-district map &amp; real-time verification activity
            </p>
          </div>
        </div>

        <div className="text-right tabular-nums">
          <strong className="block font-mono text-2xl font-bold text-[#087443]">
            {geoData?.features.length ?? '--'}
          </strong>
          <span className="text-[11px] text-slate-500">District polygons</span>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 divide-y divide-[#EAEAEA] border-b border-[#EAEAEA] bg-[#FBFBFA] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-3">
          <span className="block text-[11px] text-slate-500">
            Mapped District Campuses
          </span>
          <strong className="mt-0.5 block font-mono text-xl font-semibold tabular-nums text-[#087443]">
            {totalMappedCampuses}
          </strong>
        </div>
        <div className="px-5 py-3">
          <span className="block text-[11px] text-slate-500">
            Mapped District Punches
          </span>
          <strong className="mt-0.5 block font-mono text-xl font-semibold tabular-nums text-[#087443]">
            {totalMappedPunches}
          </strong>
        </div>
        <div className="px-5 py-3">
          <span className="block text-[11px] text-slate-500">
            Matched Districts Active
          </span>
          <strong className="mt-0.5 block font-mono text-xl font-semibold tabular-nums text-[#0B2545]">
            {districtMetricsMap.size}
            {unmappedRows.length > 0 && (
              <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                (+{unmappedRows.length} locality tag{unmappedRows.length > 1 ? 's' : ''})
              </span>
            )}
          </strong>
        </div>
      </div>

      {geoError ? (
        <div className="p-6 text-xs text-red-800">
          <p className="font-semibold">Unable to load Telangana district map</p>
          <p className="mt-1 text-red-700">{geoError}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-12">
          {/* Left 7: Real Leaflet + GeoJSON Interactive Telangana Map */}
          <div className="lg:col-span-7">
            <div className="relative h-[400px] overflow-hidden rounded-xl border border-[#E2ECE5] bg-[#F2F7F3] sm:h-[470px]">
              {!geoData && (
                <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-500">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Loading Telangana district boundaries...
                </div>
              )}
              <div
                ref={mapContainerRef}
                data-testid="telangana-leaflet-map"
                className="h-full w-full"
              />
            </div>
          </div>

          {/* Right 5: Interactive District Inspector & Searchable 33-District Panel */}
          <aside className="flex flex-col justify-between rounded-xl border border-[#E7EEE8] bg-[#FBFBFA] p-4 lg:col-span-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#111827]">
                    District Overview
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Click any map polygon or row below
                  </p>
                </div>
                <div className="inline-flex rounded-md border border-[#EAEAEA] bg-white p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setFilterMode('all')}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      filterMode === 'all'
                        ? 'bg-[#087443] text-white'
                        : 'text-slate-600 hover:text-[#111827]'
                    }`}
                  >
                    All 33
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode('active')}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      filterMode === 'active'
                        ? 'bg-[#087443] text-white'
                        : 'text-slate-600 hover:text-[#111827]'
                    }`}
                  >
                    Active ({districtMetricsMap.size})
                  </button>
                </div>
              </div>

              {/* Selected District Real-Time Impact Box */}
              {activeDistrict && (
                <div
                  data-testid="map-selected-district-impact"
                  className="mt-3 rounded-lg border-l-4 border-[#15803D] bg-[#EAF6EE] p-3.5"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#15803D]">
                    Selected District
                  </span>
                  <h4 className="mt-1 text-base font-bold text-[#142C24]">
                    {activeDistrict.name}
                  </h4>
                  {activeDistrict.metrics ? (
                    <div className="mt-2 grid grid-cols-3 gap-2 border-t border-[#C6E7D1] pt-2 text-xs tabular-nums">
                      <div>
                        <span className="block text-[10px] text-slate-600">
                          Campuses
                        </span>
                        <strong className="font-mono text-sm text-[#087443]">
                          {activeDistrict.metrics.campuses}
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-600">
                          Punches
                        </span>
                        <strong className="font-mono text-sm text-[#0B2545]">
                          {activeDistrict.metrics.punches}
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-600">
                          Inside Rate
                        </span>
                        <strong className="font-mono text-sm text-[#15803D]">
                          {activeDistrict.metrics.insideRate !== null
                            ? `${activeDistrict.metrics.insideRate}%`
                            : '-'}
                        </strong>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-slate-600">
                      No campuses assigned in this district yet.
                    </p>
                  )}
                </div>
              )}

              {/* Choropleth Legend */}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[#EAEAEA] pb-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#087443]" />
                  10+ campuses
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#15965b]" />
                  5-9 campuses
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#7bc99b]" />
                  1-4 campuses
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full border border-[#bdd5c4] bg-[#e9f3ec]" />
                  No data
                </span>
              </div>

              {/* Scrollable District List */}
              <div className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1">
                {visibleDistrictList.map((d) => {
                  const isSelected = activeDistrict?.key === d.key;
                  const slug = d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                  return (
                    <button
                      key={d.name}
                      type="button"
                      data-testid={`district-row-${slug}`}
                      onClick={() => setSelectedDistrictName(d.name)}
                      className={`flex w-full items-center justify-between gap-2 rounded-md border-b border-[#EDF1EE] px-2.5 py-2 text-left text-xs transition ${
                        isSelected
                          ? 'bg-[#EAF6EE] font-semibold text-[#0B2545]'
                          : 'bg-transparent text-slate-700 hover:bg-white'
                      }`}
                    >
                      <span className="truncate">{d.name}</span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums">
                        {d.metrics ? (
                          <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 font-semibold text-[#15803D]">
                            {d.metrics.campuses}c · {d.metrics.punches}p
                            {d.metrics.insideRate !== null
                              ? ` · ${d.metrics.insideRate}%`
                              : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">No data</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sub-district / Outstation rows surfaced transparently without guessing GeoJSON */}
            {unmappedRows.length > 0 && (
              <div
                data-testid="unmapped-locality-clusters"
                className="mt-3 rounded-lg border border-[#EAEAEA] bg-white p-3"
              >
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Mandal / External Locality Entries ({unmappedRows.length})
                </p>
                <div className="mt-1.5 space-y-1 text-[11px] tabular-nums">
                  {unmappedRows.map((row) => (
                    <div
                      key={row.district}
                      className="flex items-center justify-between gap-2 text-slate-700"
                    >
                      <span className="truncate">{row.district}</span>
                      <span className="shrink-0 font-mono text-slate-600">
                        {row.campuses}c · {row.total_punches}p
                        {row.compliance_pct !== null
                          ? ` · ${row.compliance_pct}%`
                          : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAEAEA] bg-[#FBFBFA] px-5 py-2.5 text-[11px] text-slate-500 sm:px-6">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#16A34A]" />
          District-level live telemetry
        </span>
        <span>
          Source: 33 Telangana district GeoJSON boundaries (CartoDB Positron / OSM)
        </span>
      </div>
    </section>
  );
};
