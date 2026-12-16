import React, { useMemo, useState } from 'react';
import { MapPin, Navigation } from 'lucide-react';
import type { PublicAnalyticsSummary } from '../../types/domain';

type PublicAnalyticsDistrictRow =
  PublicAnalyticsSummary['district_summary'][number];

export interface TelanganaFootprintMapCardProps {
  districtRows: PublicAnalyticsDistrictRow[];
  selectedMonth: string;
}

const TELANGANA_STATE_PATH =
  'M 97 25 L 121 36 L 147 50 L 173 61 L 187 84 L 199 103 L 219 121 L 237 148 L 229 161 L 205 178 L 183 190 L 174 201 L 149 211 L 133 226 L 115 245 L 87 255 L 63 252 L 42 241 L 38 215 L 44 192 L 47 175 L 46 154 L 49 137 L 52 112 L 58 89 L 67 70 L 71 47 L 81 33 Z';

interface DistrictPinCoord {
  x: number;
  y: number;
  inTelangana: boolean;
}

const DISTRICT_COORDS: Array<{ keywords: string[]; coord: DistrictPinCoord }> = [
  { keywords: ['hyderabad', 'secunderabad', 'golconda', 'charminar'], coord: { x: 94, y: 172, inTelangana: true } },
  { keywords: ['medchal', 'malkajgiri', 'kompally', 'alwal', 'kapra'], coord: { x: 96, y: 152, inTelangana: true } },
  { keywords: ['medipally', 'uppal', 'ghatkesar', 'boduppal'], coord: { x: 112, y: 168, inTelangana: true } },
  { keywords: ['swarnagiri', 'yadadri', 'bhuvanagiri', 'bhongir', 'bibinagar'], coord: { x: 129, y: 158, inTelangana: true } },
  { keywords: ['atmakur', 'wanaparthy'], coord: { x: 70, y: 222, inTelangana: true } },
  { keywords: ['rangareddy', 'ranga reddy', 'shamshabad', 'rajendranagar', 'ibrahimpatnam'], coord: { x: 82, y: 187, inTelangana: true } },
  { keywords: ['sangareddy', 'patancheru', 'zaheerabad'], coord: { x: 70, y: 154, inTelangana: true } },
  { keywords: ['vikarabad', 'tandur', 'parigi'], coord: { x: 61, y: 174, inTelangana: true } },
  { keywords: ['siddipet', 'gajwel', 'husnabad'], coord: { x: 115, y: 128, inTelangana: true } },
  { keywords: ['karimnagar', 'huzurabad'], coord: { x: 130, y: 109, inTelangana: true } },
  { keywords: ['warangal', 'narsampet'], coord: { x: 158, y: 137, inTelangana: true } },
  { keywords: ['hanumakonda', 'hanamkonda', 'kazipet'], coord: { x: 147, y: 129, inTelangana: true } },
  { keywords: ['khammam', 'madhira', 'wyra'], coord: { x: 185, y: 177, inTelangana: true } },
  { keywords: ['bhadradri', 'kothagudem', 'bhadrachalam', 'palwancha'], coord: { x: 210, y: 159, inTelangana: true } },
  { keywords: ['nalgonda', 'miryalaguda', 'devarakonda'], coord: { x: 138, y: 188, inTelangana: true } },
  { keywords: ['suryapet', 'kodad', 'huzurnagar'], coord: { x: 157, y: 183, inTelangana: true } },
  { keywords: ['mahabubnagar', 'jadcherla'], coord: { x: 69, y: 205, inTelangana: true } },
  { keywords: ['nagarkurnool', 'kalwakurthy', 'achampet'], coord: { x: 92, y: 220, inTelangana: true } },
  { keywords: ['nizamabad', 'bodhan', 'armoor'], coord: { x: 75, y: 96, inTelangana: true } },
  { keywords: ['kamareddy', 'banswada'], coord: { x: 88, y: 116, inTelangana: true } },
  { keywords: ['medak', 'narsapur', 'toopran'], coord: { x: 84, y: 131, inTelangana: true } },
  { keywords: ['adilabad', 'utnoor'], coord: { x: 98, y: 39, inTelangana: true } },
  { keywords: ['nirmal', 'bhainsa'], coord: { x: 88, y: 71, inTelangana: true } },
  { keywords: ['mancherial', 'bellampalli'], coord: { x: 147, y: 84, inTelangana: true } },
  { keywords: ['jagtial', 'korutla', 'metpally'], coord: { x: 119, y: 89, inTelangana: true } },
  { keywords: ['peddapalli', 'ramagundam', 'godavarikhani'], coord: { x: 143, y: 99, inTelangana: true } },
  { keywords: ['jogulamba', 'gadwal', 'alampur'], coord: { x: 59, y: 235, inTelangana: true } },
  { keywords: ['narayanpet', 'makthal'], coord: { x: 46, y: 205, inTelangana: true } },
  { keywords: ['mahabubabad', 'dornakal'], coord: { x: 177, y: 157, inTelangana: true } },
  { keywords: ['jangaon', 'station ghanpur'], coord: { x: 131, y: 149, inTelangana: true } },
  { keywords: ['mulugu', 'eturunagaram'], coord: { x: 174, y: 123, inTelangana: true } },
  { keywords: ['bhupalpally', 'jayashankar'], coord: { x: 170, y: 109, inTelangana: true } },
  { keywords: ['kumuram', 'komaram', 'asifabad', 'kagaznagar'], coord: { x: 139, y: 56, inTelangana: true } },
  { keywords: ['sircilla', 'rajanna', 'vemulawada'], coord: { x: 113, y: 112, inTelangana: true } },
  {
    keywords: ['tiruvallur', 'chennai', 'vel tech', 'tamil', 'outstation'],
    coord: { x: 234, y: 234, inTelangana: false },
  },
];

const FALLBACK_INNER_COORDS: DistrictPinCoord[] = [
  { x: 104, y: 144, inTelangana: true },
  { x: 132, y: 168, inTelangana: true },
  { x: 92, y: 184, inTelangana: true },
  { x: 152, y: 144, inTelangana: true },
  { x: 112, y: 202, inTelangana: true },
  { x: 122, y: 124, inTelangana: true },
];

function resolveDistrictPinCoord(
  districtName: string,
  index: number
): DistrictPinCoord {
  const lower = districtName.trim().toLowerCase();
  for (const entry of DISTRICT_COORDS) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      return entry.coord;
    }
  }
  return FALLBACK_INNER_COORDS[index % FALLBACK_INNER_COORDS.length];
}

function getPinFillColor(row: PublicAnalyticsDistrictRow): string {
  if (row.total_punches === 0) return '#64748B';
  if (row.compliance_pct !== null && row.compliance_pct >= 90) return '#15803D';
  return '#0B2545';
}

export const TelanganaFootprintMapCard: React.FC<TelanganaFootprintMapCardProps> = ({
  districtRows,
  selectedMonth,
}) => {
  const [selectedDistrictName, setSelectedDistrictName] = useState<string | null>(
    null
  );

  const mappedPins = useMemo(() => {
    const placed: Array<
      DistrictPinCoord & { row: PublicAnalyticsDistrictRow }
    > = [];
    districtRows.forEach((row, index) => {
      const base = resolveDistrictPinCoord(row.district, index);
      let x = base.x;
      let y = base.y;
      // Nudge pins cleanly apart if two regional mandals share close geography
      for (const prev of placed) {
        const dx = x - prev.x;
        const dy = y - prev.y;
        if (Math.hypot(dx, dy) < 13) {
          x += index % 2 === 0 ? 11 : -11;
          y += index % 3 === 0 ? -9 : 9;
        }
      }
      placed.push({ x, y, inTelangana: base.inTelangana, row });
    });
    return placed;
  }, [districtRows]);

  const activePin = useMemo(() => {
    if (mappedPins.length === 0) return null;
    if (selectedDistrictName) {
      const found = mappedPins.find(
        (p) => p.row.district === selectedDistrictName
      );
      if (found) return found;
    }
    return mappedPins[0];
  }, [mappedPins, selectedDistrictName]);

  const outstationPins = mappedPins.filter((p) => !p.inTelangana);

  return (
    <section
      data-testid="telangana-district-map-card"
      className="overflow-hidden rounded-xl border border-[#E5E5E0] bg-white"
    >
      {/* Header matching Swiss Minimalist footprint design */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAEAEA] px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#C6E7D1] bg-[#EDF7F0] text-[#15803D]">
            <MapPin className="h-4 w-4" strokeWidth={2} />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A] sm:text-base">
              Regional District Footprint
            </h2>
            <p className="text-xs text-slate-500">
              Campus distribution and real-time verification impact across Telangana
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5E0] bg-[#FBFBFA] px-2.5 py-1 text-[11px] font-medium text-slate-600">
          <Navigation className="h-3 w-3 text-[#15803D]" />
          Interactive Map · {districtRows.length} Hub(s)
        </span>
      </div>

      {districtRows.length === 0 ? (
        <p className="px-6 py-12 text-center text-xs text-slate-500">
          No active campus district data recorded yet for {selectedMonth}.
        </p>
      ) : (
        <div className="grid grid-cols-1 divide-y divide-[#EAEAEA] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left 5: Interactive Telangana Outline SVG Map + Active Pin Impact */}
          <div className="flex flex-col justify-between bg-[#FBFBFA] p-5 lg:col-span-5">
            <div className="relative flex flex-col items-center">
              <svg
                viewBox="0 0 280 272"
                role="img"
                aria-label="Interactive Telangana district attendance impact map"
                className="h-60 w-full max-w-[290px] select-none sm:h-64"
              >
                {/* Telangana State Silhouette */}
                <path
                  d={TELANGANA_STATE_PATH}
                  fill="#EDF7F0"
                  stroke="#5E8B73"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                />

                {/* Subtle state grid lines */}
                <line
                  x1="36"
                  y1="145"
                  x2="236"
                  y2="145"
                  stroke="#D3E7DA"
                  strokeWidth="0.75"
                  strokeDasharray="3 3"
                />
                <line
                  x1="125"
                  y1="30"
                  x2="125"
                  y2="248"
                  stroke="#D3E7DA"
                  strokeWidth="0.75"
                  strokeDasharray="3 3"
                />

                {/* Outstation external link arc if any non-TG campus exists */}
                {outstationPins.length > 0 && (
                  <g>
                    <line
                      x1="94"
                      y1="172"
                      x2={outstationPins[0].x}
                      y2={outstationPins[0].y}
                      stroke="#94A3B8"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <rect
                      x="194"
                      y="214"
                      width="78"
                      height="38"
                      rx="6"
                      fill="#FFFFFF"
                      stroke="#CBD5E1"
                      strokeWidth="1"
                    />
                    <text
                      x="202"
                      y="226"
                      fontSize="7.5"
                      fontWeight="600"
                      fill="#64748B"
                    >
                      EXTERNAL HUB
                    </text>
                  </g>
                )}

                {/* Interactive District Pins */}
                {mappedPins.map((pin) => {
                  const isActive =
                    activePin?.row.district === pin.row.district;
                  const fill = getPinFillColor(pin.row);
                  const baseRadius = pin.row.total_punches > 0 ? 5.5 : 4.5;
                  return (
                    <g
                      key={pin.row.district}
                      data-testid={`map-pin-${pin.row.district
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${pin.row.district}: ${pin.row.campuses} campuses, ${pin.row.total_punches} punches`}
                      onClick={() => setSelectedDistrictName(pin.row.district)}
                      onMouseEnter={() =>
                        setSelectedDistrictName(pin.row.district)
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedDistrictName(pin.row.district);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {isActive && (
                        <>
                          <circle
                            cx={pin.x}
                            cy={pin.y}
                            r={13}
                            fill={fill}
                            fillOpacity="0.14"
                          />
                          <circle
                            cx={pin.x}
                            cy={pin.y}
                            r={9}
                            fill="none"
                            stroke={fill}
                            strokeWidth="1.25"
                            strokeOpacity="0.55"
                          />
                        </>
                      )}
                      <circle
                        cx={pin.x}
                        cy={pin.y}
                        r={isActive ? baseRadius + 1.5 : baseRadius}
                        fill={fill}
                        stroke="#FFFFFF"
                        strokeWidth="1.75"
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Map Legend */}
              <div className="mt-1 flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#15803D]" />
                  Verified &ge;90%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#0B2545]" />
                  Active Hub
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#64748B]" />
                  Standby
                </span>
              </div>
            </div>

            {/* Real-Time Pin Impact Detail Strip */}
            {activePin && (
              <div
                data-testid="map-selected-district-impact"
                className="mt-4 rounded-lg border border-[#E5E5E0] bg-white px-3.5 py-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-[#0F172A]">
                    {activePin.row.district}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                      activePin.row.compliance_pct !== null
                        ? 'bg-[#DCFCE7] text-[#15803D]'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {activePin.row.compliance_pct !== null
                      ? `${activePin.row.compliance_pct}% inside`
                      : 'No punches yet'}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 tabular-nums">
                  <span>
                    <strong className="font-mono text-[#0F172A]">
                      {activePin.row.campuses}
                    </strong>{' '}
                    campuses
                  </span>
                  <span>
                    <strong className="font-mono text-[#0F172A]">
                      {activePin.row.total_punches}
                    </strong>{' '}
                    punches
                  </span>
                  <span>
                    <strong className="font-mono text-[#0B2545]">
                      {activePin.row.completed_shifts}
                    </strong>{' '}
                    shifts done
                  </span>
                  <span>
                    <strong className="font-mono text-[#15803D]">
                      {activePin.row.inside_punches}
                    </strong>{' '}
                    in fence
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Right 7: Clean Synchronized District Metrics Table */}
          <div className="flex flex-col justify-between overflow-x-auto lg:col-span-7">
            <table className="min-w-full divide-y divide-[#EAEAEA] text-left text-xs">
              <thead className="bg-[#FAFAFA] text-[11px] font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">District</th>
                  <th className="px-3 py-3 text-right">Campuses</th>
                  <th className="px-3 py-3 text-right">Punches</th>
                  <th className="px-3 py-3 text-right hidden sm:table-cell">
                    Shifts Done
                  </th>
                  <th className="px-5 py-3 text-right">Inside %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEAEA]">
                {districtRows.map((d) => {
                  const isSelected = activePin?.row.district === d.district;
                  return (
                    <tr
                      key={d.district}
                      data-testid={`district-row-${d.district
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')}`}
                      onClick={() => setSelectedDistrictName(d.district)}
                      onMouseEnter={() => setSelectedDistrictName(d.district)}
                      className={`cursor-pointer transition ${
                        isSelected ? 'bg-[#EDF7F0]/75' : 'hover:bg-[#FAFAFA]'
                      }`}
                    >
                      <td className="px-5 py-3 font-medium text-[#0F172A]">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: getPinFillColor(d) }}
                          />
                          <span
                            className={
                              isSelected ? 'font-semibold text-[#0B2545]' : ''
                            }
                          >
                            {d.district}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                        {d.campuses}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                        {d.total_punches}
                      </td>
                      <td className="hidden px-3 py-3 text-right font-mono tabular-nums text-slate-600 sm:table-cell">
                        {d.completed_shifts}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums">
                        {d.compliance_pct !== null ? (
                          <span className="inline-block rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]">
                            {d.compliance_pct}%
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
