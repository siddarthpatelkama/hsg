import React from 'react';

export const PortalCardSkeleton: React.FC<{ lines?: number }> = ({
  lines = 3,
}) => (
  <div
    data-testid="skeleton-card"
    aria-busy="true"
    aria-label="Loading section"
    className="animate-pulse rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
  >
    <div className="h-4 w-40 rounded bg-slate-200" />
    <div className="mt-3 space-y-2.5">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className={`h-3 rounded bg-slate-100 ${
            idx === lines - 1 ? 'w-2/3' : 'w-full'
          }`}
        />
      ))}
    </div>
  </div>
);

export const KpiRowSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        aria-busy="true"
        className="animate-pulse rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm"
      >
        <div className="h-3 w-24 rounded bg-slate-200" />
        <div className="mt-3 h-7 w-16 rounded bg-slate-200" />
        <div className="mt-2 h-2.5 w-32 rounded bg-slate-100" />
      </div>
    ))}
  </div>
);

export const TableRowsSkeleton: React.FC<{ rows?: number }> = ({
  rows = 5,
}) => (
  <div
    aria-busy="true"
    className="animate-pulse divide-y divide-slate-100 rounded-xl border border-[#E2E8F0] bg-white"
  >
    {Array.from({ length: rows }).map((_, idx) => (
      <div key={idx} className="flex items-center justify-between gap-4 px-4 py-3.5">
        <div className="space-y-1.5">
          <div className="h-3 w-44 rounded bg-slate-200" />
          <div className="h-2.5 w-28 rounded bg-slate-100" />
        </div>
        <div className="h-6 w-20 rounded-md bg-slate-100" />
      </div>
    ))}
  </div>
);
