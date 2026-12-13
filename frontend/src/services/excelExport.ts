import type {
  AdminAuditLog,
  Holiday,
  MonthlyStaffRankEntry,
  WorkingDayOverride,
  WorkingDaysMode,
} from '../types/domain';
import { escapeCsvCell, formatIstDateTime } from './monthlyReport';

type CellValue = string | number | boolean | null | undefined;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnLetters(colIndex0: number): string {
  let n = colIndex0 + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildWorksheetXml(rows: CellValue[][]): string {
  const rowXml = rows
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellXml = cells
        .map((val, cIdx) => {
          const ref = `${columnLetters(cIdx)}${rNum}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}" t="n"><v>${val}</v></c>`;
          }
          const strVal = val === null || val === undefined ? '' : String(val);
          const safeStr =
            strVal.startsWith('=') ||
            strVal.startsWith('+') ||
            strVal.startsWith('@')
              ? `'${strVal}`
              : strVal;
          const styleAttr = rIdx === 0 || rIdx === 2 ? ' s="1"' : '';
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${escapeXml(
            safeStr
          )}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml}</sheetData>
</worksheet>`;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/**
 * Minimal pure-TS OpenXML .xlsx ZIP builder (zero runtime dependency risk).
 */
export function buildXlsxArchive(
  sheets: Array<{ name: string; rows: CellValue[][] }>
): Uint8Array {
  const files: Array<{ path: string; data: Uint8Array }> = [];

  const sheetOverrides = sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  files.push({
    path: '[Content_Types].xml',
    data: encodeUtf8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`
    ),
  });

  files.push({
    path: '_rels/.rels',
    data: encodeUtf8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
    ),
  });

  const workbookSheetsXml = sheets
    .map(
      (s, i) =>
        `<sheet name="${escapeXml(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');
  files.push({
    path: 'xl/workbook.xml',
    data: encodeUtf8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${workbookSheetsXml}</sheets>
</workbook>`
    ),
  });

  const workbookRelsXml = [
    ...sheets.map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    ),
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ].join('');
  files.push({
    path: 'xl/_rels/workbook.xml.rels',
    data: encodeUtf8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRelsXml}</Relationships>`
    ),
  });

  files.push({
    path: 'xl/styles.xml',
    data: encodeUtf8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0B2545"/><name val="Calibri"/></font>
  </fonts>
  <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`
    ),
  });

  sheets.forEach((s, i) => {
    files.push({
      path: `xl/worksheets/sheet${i + 1}.xml`,
      data: encodeUtf8(buildWorksheetXml(s.rows)),
    });
  });

  // Pack standard STORE ZIP archive
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const entry of files) {
    const nameBytes = encodeUtf8(entry.path);
    const data = entry.data;
    const sum = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localChunks.push(localHeader, data);
    centralChunks.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralChunks.reduce((acc, c) => acc + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of localChunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  for (const chunk of centralChunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  out.set(eocd, pos);
  return out;
}

export function buildMonthlyReportXlsxBytes(params: {
  summaries: MonthlyStaffRankEntry[];
  holidays: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  year: number;
  month1To12: number;
  workingDaysMode?: WorkingDaysMode;
  generatedBy?: string;
}): Uint8Array {
  const {
    summaries,
    holidays,
    workingDayOverrides = [],
    year,
    month1To12,
    workingDaysMode = 'mon_sat',
    generatedBy = 'State HQ Admin',
  } = params;
  const monthLabel = `${year}-${String(month1To12).padStart(2, '0')}`;
  const generatedAtIst = `${formatIstDateTime(new Date().toISOString())} IST`;
  const scheduleLabel =
    workingDaysMode === 'mon_fri'
      ? 'Mon–Fri (Weekends & Holidays excluded)'
      : 'Mon–Sat (Sundays & Holidays excluded)';

  const summaryRows: CellValue[][] = [
    [
      'HINDUSTAN SCOUTS & GUIDES — TELANGANA STATE HEADQUARTERS',
      `Monthly Attendance Report (${monthLabel})`,
    ],
    [`Schedule: ${scheduleLabel}`, `Generated By: ${generatedBy}`],
    [
      'Rank',
      'HSG ID',
      'Full Name',
      'Email',
      'Designation',
      'Score %',
      'Current Streak',
      'Best Streak',
      'Working Days',
      'Days Worked',
      'Full Days',
      'Half Days',
      'Missing Check-Ins',
      'Missed Dates',
      'Geofence Violations',
      'App Opens',
    ],
    ...summaries.map((row) => [
      row.rank,
      row.hsg_id,
      row.full_name,
      row.email,
      row.designation,
      row.attendance_pct,
      row.current_streak,
      row.best_streak,
      row.working_days_in_scope,
      row.days_worked,
      row.full_days,
      row.half_days,
      row.missing_checkins_count,
      row.missing_dates.join('; '),
      row.geofence_violations_count,
      row.total_app_opens,
    ]),
    [],
    [`Signed: Generated at ${generatedAtIst}`, `Authority: ${generatedBy}`],
  ];

  const monthHolidays = holidays.filter((h) =>
    h.holiday_date.startsWith(monthLabel)
  );
  const monthOverrides = workingDayOverrides.filter((o) =>
    o.override_date.startsWith(monthLabel)
  );

  const holidayRows: CellValue[][] = [
    [
      'HINDUSTAN SCOUTS & GUIDES — TELANGANA STATE HEADQUARTERS',
      `Holidays & Working-Day Schedule (${monthLabel})`,
    ],
    [`Base Schedule: ${scheduleLabel}`],
    ['Date (IST)', 'Entry Type', 'Description / Reason'],
    ...monthHolidays.map((h) => [h.holiday_date, 'Holiday (Closed)', h.name]),
    ...monthOverrides.map((o) => [
      o.override_date,
      'Declared Working Day Override',
      o.reason,
    ]),
    ...(monthHolidays.length === 0 && monthOverrides.length === 0
      ? [['—', 'Default Weekly Schedule', 'All Mon–Sat days open; Sundays holiday']]
      : []),
    [],
    [`Signed: Generated at ${generatedAtIst}`, `Authority: ${generatedBy}`],
  ];

  return buildXlsxArchive([
    { name: `Monthly ${monthLabel}`, rows: summaryRows },
    { name: 'Holidays & Schedule', rows: holidayRows },
  ]);
}

export function exportAuditLogsCsv(
  logs: AdminAuditLog[],
  generatedBy = 'State HQ Admin'
): string {
  const headers = [
    'Audit ID',
    'Timestamp (IST)',
    'Actor Email',
    'Action Type',
    'Target Table',
    'Target Label',
    'Summary',
  ];
  const rows = logs.map((l) =>
    [
      l.id,
      `${formatIstDateTime(l.created_at)} IST`,
      l.actor_email,
      l.action_type,
      l.target_table,
      l.target_label,
      l.summary,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  const footer = [
    `Generated at ${formatIstDateTime(new Date().toISOString())} IST`,
    `Exported by ${generatedBy}`,
  ]
    .map(escapeCsvCell)
    .join(',');

  return [headers.map(escapeCsvCell).join(','), ...rows, footer].join('\r\n');
}
