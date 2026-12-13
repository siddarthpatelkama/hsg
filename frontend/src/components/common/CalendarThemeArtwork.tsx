import React from 'react';
import type { MonthlyCalendarTheme } from '../../services/calendarThemes';

export const CalendarThemeArtwork: React.FC<{
  theme: MonthlyCalendarTheme;
}> = ({ theme }) => {
  switch (theme.id) {
    case 'christmas':
      // Crisp snowy winter cabin & evergreen pines (matching Dec screenshot aesthetic)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <rect x="0" y="54" width="140" height="14" rx="4" fill="#E2E8F0" />
          {/* Snowflakes */}
          <circle cx="22" cy="14" r="1.5" fill="#94A3B8" />
          <circle cx="52" cy="10" r="1.2" fill="#94A3B8" />
          <circle cx="88" cy="16" r="1.5" fill="#94A3B8" />
          <circle cx="124" cy="12" r="1.3" fill="#94A3B8" />
          {/* Pine trees */}
          <polygon points="24,20 12,48 36,48" fill="#64748B" />
          <polygon points="24,14 15,34 33,34" fill="#94A3B8" />
          <polygon points="44,24 34,54 54,54" fill="#475569" />
          <polygon points="118,22 106,52 130,52" fill="#64748B" />
          <polygon points="118,16 110,36 126,36" fill="#94A3B8" />
          {/* Cozy cabin */}
          <rect x="64" y="34" width="32" height="22" fill="#9A5B25" />
          <polygon points="59,36 80,20 101,36" fill="#7C3F12" />
          <polygon points="58,36 80,18 102,36 98,38 80,23 62,38" fill="#F8FAFC" />
          <rect x="70" y="40" width="7" height="7" rx="1" fill="#FDE68A" />
          <rect x="83" y="40" width="7" height="7" rx="1" fill="#FDE68A" />
          <rect x="77" y="47" width="6" height="9" fill="#451A03" />
        </svg>
      );

    case 'sankranti':
      // Flying kites & sugarcane harvest motif (January)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <path d="M18 58 Q48 44 74 30" stroke="#CBD5E1" strokeWidth="1.2" fill="none" />
          <polygon points="74,10 88,24 74,38 60,24" fill="#D97706" />
          <line x1="74" y1="10" x2="74" y2="38" stroke="#FEF3C7" strokeWidth="1" />
          <line x1="60" y1="24" x2="88" y2="24" stroke="#FEF3C7" strokeWidth="1" />
          <polygon points="110,16 120,26 110,36 100,26" fill="#15803D" />
          {/* Sugarcane stalks */}
          <line x1="36" y1="62" x2="40" y2="26" stroke="#15803D" strokeWidth="2.5" />
          <line x1="44" y1="62" x2="48" y2="30" stroke="#65A30D" strokeWidth="2.5" />
          {/* Pongal pot */}
          <ellipse cx="98" cy="54" rx="11" ry="8" fill="#B45309" />
          <rect x="91" y="44" width="14" height="4" rx="2" fill="#92400E" />
        </svg>
      );

    case 'dasara_bathukamma':
      // Traditional Telangana Bathukamma floral cone & Shami leaves (October)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <rect x="52" y="54" width="54" height="6" rx="3" fill="#B45309" />
          <rect x="57" y="46" width="44" height="7" rx="3" fill="#D97706" />
          <rect x="62" y="38" width="34" height="7" rx="3" fill="#DC2626" />
          <rect x="67" y="30" width="24" height="7" rx="3" fill="#15803D" />
          <rect x="72" y="23" width="14" height="6" rx="3" fill="#F59E0B" />
          <circle cx="79" cy="18" r="4" fill="#B45309" />
          {/* Marigold & Shami accents */}
          <circle cx="28" cy="46" r="6" fill="#F59E0B" />
          <circle cx="28" cy="46" r="2.5" fill="#92400E" />
          <circle cx="122" cy="44" r="5" fill="#D97706" />
        </svg>
      );

    case 'founder':
      // Scouting Fleur-de-lis & Compass (February)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <circle cx="42" cy="36" r="18" fill="none" stroke="#CBD5E1" strokeWidth="2" />
          <polygon points="42,20 46,36 42,52 38,36" fill="#0B2545" />
          <circle cx="42" cy="36" r="3" fill="#D97706" />
          {/* Stylized Scout Fleur-de-lis silhouette */}
          <path d="M98 14 C106 24 106 36 98 44 C90 36 90 24 98 14 Z" fill="#0B2545" />
          <path d="M98 28 C110 26 118 33 114 44 C106 43 102 38 98 36 Z" fill="#15803D" />
          <path d="M98 28 C86 26 78 33 82 44 C90 43 94 38 98 36 Z" fill="#15803D" />
          <rect x="92" y="45" width="12" height="4" rx="2" fill="#D97706" />
        </svg>
      );

    case 'telangana_yoga':
      // Kakatiya Kala Thoranam arch & green leaf (June)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <rect x="34" y="26" width="8" height="34" fill="#0F766E" />
          <rect x="86" y="26" width="8" height="34" fill="#0F766E" />
          <rect x="26" y="20" width="76" height="7" rx="2" fill="#0B2545" />
          <path d="M44 20 Q64 8 84 20" stroke="#D97706" strokeWidth="3" fill="none" />
          <path d="M112 52 C112 36 128 30 128 30 C128 46 118 54 112 52 Z" fill="#15803D" />
        </svg>
      );

    case 'independence_scarf':
      // Tricolor wave & Scout woggle/scarf motif (August)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <path d="M18 20 Q50 12 82 20 L82 28 Q50 20 18 28 Z" fill="#EA580C" />
          <path d="M18 28 Q50 20 82 28 L82 36 Q50 28 18 36 Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="0.6" />
          <path d="M18 36 Q50 28 82 36 L82 44 Q50 36 18 44 Z" fill="#15803D" />
          <circle cx="50" cy="28" r="3" fill="#0B2545" />
          {/* Scarf knot */}
          <polygon points="108,16 124,16 116,42" fill="#0B2545" />
          <rect x="111" y="30" width="10" height="5" rx="2" fill="#D97706" />
        </svg>
      );

    case 'diwali_bsg':
      // Lit Diya oil lamp (November)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <path d="M50 42 C50 56 96 56 96 42 Z" fill="#9A3412" />
          <ellipse cx="73" cy="42" rx="23" ry="4" fill="#C2410C" />
          <path d="M73 16 C80 26 79 37 73 40 C67 37 66 26 73 16 Z" fill="#F59E0B" />
          <path d="M73 24 C76 30 76 36 73 38 C70 36 70 30 73 24 Z" fill="#FEF3C7" />
          <circle cx="34" cy="24" r="2" fill="#F59E0B" />
          <circle cx="112" cy="22" r="2" fill="#F59E0B" />
        </svg>
      );

    case 'summer_camp':
      // A-frame Scout camp tent & sun (May)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <circle cx="112" cy="22" r="9" fill="#F59E0B" />
          <polygon points="36,56 64,20 92,56" fill="#15803D" />
          <polygon points="56,56 64,34 72,56" fill="#0B2545" />
          <rect x="20" y="56" width="100" height="4" rx="2" fill="#CBD5E1" />
        </svg>
      );

    case 'monsoon_plantation':
      // Monsoon rain droplets & sapling (July)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <path d="M40 30 A12 10 0 0 1 62 24 A14 12 0 0 1 86 28 A10 8 0 0 1 82 40 L42 40 Z" fill="#94A3B8" />
          <line x1="48" y1="45" x2="45" y2="54" stroke="#0E7490" strokeWidth="2" strokeLinecap="round" />
          <line x1="64" y1="45" x2="61" y2="54" stroke="#0E7490" strokeWidth="2" strokeLinecap="round" />
          <line x1="80" y1="45" x2="77" y2="54" stroke="#0E7490" strokeWidth="2" strokeLinecap="round" />
          <line x1="112" y1="58" x2="112" y2="38" stroke="#15803D" strokeWidth="2.5" />
          <ellipse cx="118" cy="40" rx="6" ry="3.5" fill="#15803D" />
          <ellipse cx="106" cy="43" rx="6" ry="3.5" fill="#16A34A" />
        </svg>
      );

    case 'ugadi_holi':
      // Mango leaves toranam & spring droplets (March)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <path d="M24 18 Q70 28 116 18" stroke="#92400E" strokeWidth="2" fill="none" />
          <ellipse cx="42" cy="30" rx="5" ry="10" fill="#15803D" />
          <ellipse cx="64" cy="33" rx="5" ry="10" fill="#16A34A" />
          <ellipse cx="86" cy="33" rx="5" ry="10" fill="#15803D" />
          <ellipse cx="106" cy="30" rx="5" ry="10" fill="#16A34A" />
          <circle cx="32" cy="52" r="4" fill="#EA580C" />
          <circle cx="116" cy="50" r="3.5" fill="#0EA5E9" />
        </svg>
      );

    case 'harvest_equity':
      // Open constitution book & wheat stalks (April)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <path d="M36 28 Q56 24 70 30 L70 54 Q56 48 36 52 Z" fill="#EFF6FF" stroke="#1E3A8A" strokeWidth="1.8" />
          <path d="M104 28 Q84 24 70 30 L70 54 Q84 48 104 52 Z" fill="#EFF6FF" stroke="#1E3A8A" strokeWidth="1.8" />
          <circle cx="118" cy="24" r="7" fill="none" stroke="#1E3A8A" strokeWidth="1.5" />
          <circle cx="118" cy="24" r="2" fill="#1E3A8A" />
        </svg>
      );

    case 'teachers_floral':
    default:
      // Study lamp & marigold blossom (September)
      return (
        <svg
          viewBox="0 0 140 68"
          aria-hidden="true"
          className="h-14 w-28 shrink-0 sm:h-16 sm:w-32"
        >
          <rect x="44" y="48" width="44" height="8" rx="2" fill="#0B2545" />
          <rect x="52" y="38" width="32" height="8" rx="2" fill="#475569" />
          <circle cx="106" cy="34" r="10" fill="#F59E0B" />
          <circle cx="106" cy="34" r="5" fill="#B45309" />
          <circle cx="106" cy="34" r="2" fill="#FEF3C7" />
        </svg>
      );
  }
};
