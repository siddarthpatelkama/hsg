import React from 'react';

export type StatusBadgeVariant =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral';

export interface StatusBadgeProps {
  variant: StatusBadgeVariant;
  children: React.ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Record<StatusBadgeVariant, string> = {
  success:
    'bg-emerald-50 text-[#15803D] border-emerald-200 ring-1 ring-inset ring-emerald-600/15',
  warning:
    'bg-amber-50 text-amber-800 border-amber-200 ring-1 ring-inset ring-amber-600/20',
  danger:
    'bg-red-50 text-red-700 border-red-200 ring-1 ring-inset ring-red-600/20',
  info: 'bg-sky-50 text-[#0B2545] border-sky-200 ring-1 ring-inset ring-sky-700/15',
  neutral:
    'bg-slate-100 text-slate-700 border-slate-200 ring-1 ring-inset ring-slate-500/10',
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  variant,
  children,
  className = '',
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5 ${VARIANT_CLASSES[variant]} ${className}`.trim()}
    >
      {children}
    </span>
  );
};
