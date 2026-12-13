export interface MonthlyCalendarTheme {
  month: number; // 1..12
  id:
    | 'sankranti'
    | 'founder'
    | 'ugadi_holi'
    | 'harvest_equity'
    | 'summer_camp'
    | 'telangana_yoga'
    | 'monsoon_plantation'
    | 'independence_scarf'
    | 'teachers_floral'
    | 'dasara_bathukamma'
    | 'diwali_bsg'
    | 'christmas';
  title: string;
  subtitle: string;
  badgeClass: string;
  accentBarColor: string;
  cornerBgClass: string;
}

export interface ImportantDayEntry {
  month: number;
  day: number | null; // null when variable lunar date or weekend pattern
  dateLabel: string;
  title: string;
  category: 'Scouts & Guides' | 'India & Telangana';
  startedInfo: string;
  suggestedHolidayName: string | null;
}

export const MONTHLY_CALENDAR_THEMES: Record<number, MonthlyCalendarTheme> = {
  1: {
    month: 1,
    id: 'sankranti',
    title: 'Makar Sankranti & Republic Month',
    subtitle: 'Harvest kites, Youth Day & Constitution Spirit',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    accentBarColor: '#B45309',
    cornerBgClass: 'bg-amber-50/70',
  },
  2: {
    month: 2,
    id: 'founder',
    title: "Founder's & World Thinking Month",
    subtitle: 'Honoring Scouting & Guiding Fellowship (Feb 22)',
    badgeClass: 'border-sky-200 bg-sky-50 text-[#0B2545]',
    accentBarColor: '#0B2545',
    cornerBgClass: 'bg-sky-50/70',
  },
  3: {
    month: 3,
    id: 'ugadi_holi',
    title: 'Ugadi & Spring Equinox',
    subtitle: 'Fresh spring renewal & community service',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-[#15803D]',
    accentBarColor: '#15803D',
    cornerBgClass: 'bg-emerald-50/60',
  },
  4: {
    month: 4,
    id: 'harvest_equity',
    title: 'Ambedkar Jayanti & Spring Harvest',
    subtitle: 'Civic duty, learning & rural outreach',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    accentBarColor: '#3730A3',
    cornerBgClass: 'bg-indigo-50/60',
  },
  5: {
    month: 5,
    id: 'summer_camp',
    title: 'Summer Scout Campcraft',
    subtitle: 'Outdoor pioneer training & hydration readiness',
    badgeClass: 'border-orange-200 bg-orange-50 text-orange-800',
    accentBarColor: '#C2410C',
    cornerBgClass: 'bg-orange-50/60',
  },
  6: {
    month: 6,
    id: 'telangana_yoga',
    title: 'Telangana Formation & Yoga Month',
    subtitle: 'Telangana Statehood (Jun 2), Environment & Yoga',
    badgeClass: 'border-teal-200 bg-teal-50 text-teal-800',
    accentBarColor: '#0F766E',
    cornerBgClass: 'bg-teal-50/60',
  },
  7: {
    month: 7,
    id: 'monsoon_plantation',
    title: 'Van Mahotsav & Monsoon Service',
    subtitle: 'Haritha Haram plantation & Kargil tribute',
    badgeClass: 'border-cyan-200 bg-cyan-50 text-cyan-800',
    accentBarColor: '#0E7490',
    cornerBgClass: 'bg-cyan-50/60',
  },
  8: {
    month: 8,
    id: 'independence_scarf',
    title: 'Freedom & Scout Scarf Month',
    subtitle: 'Scout Scarf Day (Aug 1) & Independence Day (Aug 15)',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-[#15803D]',
    accentBarColor: '#15803D',
    cornerBgClass: 'bg-emerald-50/60',
  },
  9: {
    month: 9,
    id: 'teachers_floral',
    title: "Teachers' Day & Floral Season",
    subtitle: "Mentorship (Sep 5) & International Peace Day",
    badgeClass: 'border-violet-200 bg-violet-50 text-violet-800',
    accentBarColor: '#5B21B6',
    cornerBgClass: 'bg-violet-50/60',
  },
  10: {
    month: 10,
    id: 'dasara_bathukamma',
    title: 'Dasara & Bathukamma',
    subtitle: 'Telangana Bathukamma, Gandhi Jayanti & JOTA-JOTI',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-900',
    accentBarColor: '#B45309',
    cornerBgClass: 'bg-amber-50/70',
  },
  11: {
    month: 11,
    id: 'diwali_bsg',
    title: 'Diwali Lights & BSG / Youth Month',
    subtitle: 'Scouting Foundation (Nov 7), Children & Constitution Day',
    badgeClass: 'border-orange-200 bg-orange-50 text-orange-900',
    accentBarColor: '#9A3412',
    cornerBgClass: 'bg-orange-50/60',
  },
  12: {
    month: 12,
    id: 'christmas',
    title: 'Christmas & Winter Camp',
    subtitle: 'Year-end warmth, service & winter reflection',
    badgeClass: 'border-slate-200 bg-slate-100 text-[#0B2545]',
    accentBarColor: '#0B2545',
    cornerBgClass: 'bg-slate-100/80',
  },
};

export function getMonthlyCalendarTheme(
  month1To12: number
): MonthlyCalendarTheme {
  return (
    MONTHLY_CALENDAR_THEMES[month1To12] ?? MONTHLY_CALENDAR_THEMES[12]
  );
}

export const IMPORTANT_DAYS_CATALOG: ImportantDayEntry[] = [
  // January
  {
    month: 1,
    day: 12,
    dateLabel: 'Jan 12',
    title: 'National Youth Day (Vivekananda Jayanti)',
    category: 'India & Telangana',
    startedInfo: 'Started 1985 (declared 1984)',
    suggestedHolidayName: null,
  },
  {
    month: 1,
    day: 15,
    dateLabel: 'Jan 15',
    title: 'Indian Army Day',
    category: 'India & Telangana',
    startedInfo: 'Started 1949 (FM K. M. Cariappa)',
    suggestedHolidayName: null,
  },
  {
    month: 1,
    day: null,
    dateLabel: 'Jan 14–15 (Harvest)',
    title: 'Makar Sankranti / Bhogi / Kanuma',
    category: 'India & Telangana',
    startedInfo: 'Traditional harvest festival',
    suggestedHolidayName: 'Makar Sankranti',
  },
  {
    month: 1,
    day: 23,
    dateLabel: 'Jan 23',
    title: 'Parakram Diwas (Netaji Bose Jayanti)',
    category: 'India & Telangana',
    startedInfo: 'Declared 2021 (125th birth anniversary)',
    suggestedHolidayName: null,
  },
  {
    month: 1,
    day: 26,
    dateLabel: 'Jan 26',
    title: 'Republic Day',
    category: 'India & Telangana',
    startedInfo: 'Started 1950 (Constitution in effect)',
    suggestedHolidayName: 'Republic Day',
  },
  {
    month: 1,
    day: 30,
    dateLabel: 'Jan 30',
    title: "Martyrs' Day (Shaheed Diwas)",
    category: 'India & Telangana',
    startedInfo: 'Observed since 1948',
    suggestedHolidayName: null,
  },

  // February
  {
    month: 2,
    day: 22,
    dateLabel: 'Feb 22',
    title: "World Thinking Day / Founder's Day",
    category: 'Scouts & Guides',
    startedInfo: 'Started 1926 (Lord & Lady Baden-Powell b. 1857 / 1889)',
    suggestedHolidayName: null,
  },
  {
    month: 2,
    day: 28,
    dateLabel: 'Feb 28',
    title: 'National Science Day',
    category: 'India & Telangana',
    startedInfo: 'Started 1987 (Raman Effect discovery)',
    suggestedHolidayName: null,
  },

  // April
  {
    month: 4,
    day: 14,
    dateLabel: 'Apr 14',
    title: 'Ambedkar Jayanti',
    category: 'India & Telangana',
    startedInfo: 'First publicly celebrated 1928 (Pune)',
    suggestedHolidayName: 'Ambedkar Jayanti',
  },

  // June
  {
    month: 6,
    day: 2,
    dateLabel: 'Jun 2',
    title: 'Telangana Formation Day',
    category: 'India & Telangana',
    startedInfo: 'Started 2014 (Statehood day)',
    suggestedHolidayName: 'Telangana Formation Day',
  },
  {
    month: 6,
    day: 5,
    dateLabel: 'Jun 5',
    title: 'World Environment Day',
    category: 'Scouts & Guides',
    startedInfo: 'Started 1973 (1972 Stockholm Conference)',
    suggestedHolidayName: null,
  },
  {
    month: 6,
    day: 21,
    dateLabel: 'Jun 21',
    title: 'International Yoga Day',
    category: 'India & Telangana',
    startedInfo: 'Started 2015 (UN declared Dec 2014)',
    suggestedHolidayName: null,
  },

  // July
  {
    month: 7,
    day: 26,
    dateLabel: 'Jul 26',
    title: 'Kargil Vijay Diwas',
    category: 'India & Telangana',
    startedInfo: 'Since 1999 (Operation Vijay)',
    suggestedHolidayName: null,
  },

  // August
  {
    month: 8,
    day: 1,
    dateLabel: 'Aug 1',
    title: 'World Scout Scarf Day (Brownsea Camp)',
    category: 'Scouts & Guides',
    startedInfo: 'Camp 1907 · Scarf Day started 2007',
    suggestedHolidayName: null,
  },
  {
    month: 8,
    day: 15,
    dateLabel: 'Aug 15',
    title: 'Independence Day',
    category: 'India & Telangana',
    startedInfo: 'Started 1947',
    suggestedHolidayName: 'Independence Day',
  },

  // September
  {
    month: 9,
    day: 5,
    dateLabel: 'Sep 5',
    title: "Teachers' Day",
    category: 'India & Telangana',
    startedInfo: 'Started 1962 (Dr. S. Radhakrishnan)',
    suggestedHolidayName: null,
  },
  {
    month: 9,
    day: 21,
    dateLabel: 'Sep 21',
    title: 'International Day of Peace',
    category: 'Scouts & Guides',
    startedInfo: 'UN resolution 1981 · fixed Sep 21 in 2001',
    suggestedHolidayName: null,
  },

  // October
  {
    month: 10,
    day: 2,
    dateLabel: 'Oct 2',
    title: 'Gandhi Jayanti',
    category: 'India & Telangana',
    startedInfo: 'Mahatma Gandhi born 1869',
    suggestedHolidayName: 'Gandhi Jayanti',
  },
  {
    month: 10,
    day: null,
    dateLabel: 'Oct (Lunar / 3rd Wknd)',
    title: 'Dasara / Bathukamma & JOTA-JOTI',
    category: 'Scouts & Guides',
    startedInfo: 'JOTA est. 1957 · JOTI est. 1995 (3rd weekend Oct)',
    suggestedHolidayName: 'Dasara Holiday',
  },
  {
    month: 10,
    day: 31,
    dateLabel: 'Oct 31',
    title: 'Rashtriya Ekta Diwas (National Unity Day)',
    category: 'India & Telangana',
    startedInfo: 'Started 2014 (Sardar Vallabhbhai Patel)',
    suggestedHolidayName: null,
  },

  // November
  {
    month: 11,
    day: 7,
    dateLabel: 'Nov 7',
    title: 'Indian Scouting Unification Day (HSGA roots 1928)',
    category: 'Scouts & Guides',
    startedInfo: '1928 Hindustan Scout Assoc · 1950 BSG Merger · 1998 HSGA Reg',
    suggestedHolidayName: null,
  },
  {
    month: 11,
    day: 14,
    dateLabel: 'Nov 14',
    title: "Children's Day (Bal Diwas)",
    category: 'India & Telangana',
    startedInfo: 'Nov 14 since 1964 (earlier events 1957)',
    suggestedHolidayName: null,
  },
  {
    month: 11,
    day: 26,
    dateLabel: 'Nov 26',
    title: 'Constitution Day (Samvidhan Divas)',
    category: 'India & Telangana',
    startedInfo: 'Notified 2015 (Adoption Nov 26, 1949)',
    suggestedHolidayName: null,
  },

  // December
  {
    month: 12,
    day: 25,
    dateLabel: 'Dec 25',
    title: 'Christmas Day',
    category: 'India & Telangana',
    startedInfo: 'Fixed gazetted public holiday',
    suggestedHolidayName: 'Christmas',
  },
];

export function getImportantDaysForMonth(
  month1To12: number
): ImportantDayEntry[] {
  return IMPORTANT_DAYS_CATALOG.filter((d) => d.month === month1To12);
}
