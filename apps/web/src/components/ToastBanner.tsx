import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastItem {
  id: number;
  message: string;
  tone?: 'info' | 'success' | 'error';
}

interface ToastBannerProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  isDark: boolean;
}

export function ToastBanner({ toasts, onDismiss, isDark }: ToastBannerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed top-[62px] left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-2 pointer-events-none px-4 max-w-[92vw]"
      role="status"
      aria-live="polite"
    >
      {toasts.slice(-2).map((toast) => {
        const tone = toast.tone ?? 'info';
        const icon =
          tone === 'error' ? (
            <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
          ) : tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#3E6AE1] shrink-0" />
          );

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center gap-2 px-3.5 py-2 rounded-xl border backdrop-blur-2xl shadow-lg text-xs font-semibold max-w-md ${
              isDark
                ? 'bg-[#16181D]/95 text-[#F4F5F7] border-white/[0.12]'
                : 'bg-[#F7F8FA]/95 text-[#171A20] border-black/[0.1]'
            }`}
          >
            {icon}
            <span className="leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="p-0.5 rounded opacity-60 hover:opacity-100 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
