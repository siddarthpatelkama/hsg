import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastMessage {
  id: number;
  variant: ToastVariant;
  title: string;
  description?: string;
}

export interface ToastContextValue {
  showToast: (input: {
    title: string;
    description?: string;
    variant?: ToastVariant;
    durationMs?: number;
  }) => void;
}

const noopToastContext: ToastContextValue = {
  showToast: () => {},
};

const ToastContext = createContext<ToastContextValue>(noopToastContext);

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const nextIdRef = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (input: {
      title: string;
      description?: string;
      variant?: ToastVariant;
      durationMs?: number;
    }) => {
      const id = nextIdRef.current;
      nextIdRef.current += 1;
      const msg: ToastMessage = {
        id,
        title: input.title,
        description: input.description,
        variant: input.variant ?? 'info',
      };
      setToasts((prev) => [...prev.slice(-3), msg]);
      const delay = input.durationMs ?? 4000;
      if (delay > 0 && typeof window !== 'undefined') {
        window.setTimeout(() => dismiss(id), delay);
      }
    },
    [dismiss]
  );

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          data-testid="toast-viewport"
          className="no-print pointer-events-none fixed right-3 top-3 z-[1200] flex w-[calc(100%-1.5rem)] max-w-sm flex-col gap-2 sm:right-5 sm:top-5"
        >
          {toasts.map((t) => {
            const borderClass =
              t.variant === 'success'
                ? 'border-emerald-300 bg-white text-[#14532D]'
                : t.variant === 'error'
                  ? 'border-red-300 bg-white text-red-900'
                  : t.variant === 'warning'
                    ? 'border-amber-300 bg-white text-amber-900'
                    : 'border-slate-300 bg-white text-[#0B2545]';

            return (
              <div
                key={t.id}
                role="status"
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-lg ${borderClass}`}
              >
                {t.variant === 'success' && (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                )}
                {t.variant === 'error' && (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                )}
                {(t.variant === 'info' || t.variant === 'warning') && (
                  <Info
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      t.variant === 'warning'
                        ? 'text-amber-600'
                        : 'text-[#0B2545]'
                    }`}
                  />
                )}
                <div className="min-w-0 flex-1 text-xs">
                  <p className="font-bold leading-snug">{t.title}</p>
                  {t.description && (
                    <p className="mt-0.5 text-[11px] opacity-85">
                      {t.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                  className="rounded p-0.5 opacity-60 hover:bg-slate-100 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
};
