import React from 'react';
import { Loader2, RefreshCw } from 'lucide-react';

interface PwaUpdateBannerProps {
  visible: boolean;
  isUpdating: boolean;
  onUpdate: () => void;
}

export const PwaUpdateBanner: React.FC<PwaUpdateBannerProps> = ({
  visible,
  isUpdating,
  onUpdate,
}) => {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md rounded-2xl bg-[#0F172A] text-white border border-[#C9A24D]/45 px-4 py-3 shadow-2xl flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-2.5 h-2.5 rounded-full bg-[#C9A24D] shrink-0" />
        <p className="text-xs sm:text-sm font-semibold text-white truncate">
          Nouvelle version disponible
        </p>
      </div>

      <button
        type="button"
        onClick={onUpdate}
        disabled={isUpdating}
        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] disabled:opacity-70 px-3.5 py-2 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 shrink-0 min-h-[38px] whitespace-nowrap"
      >
        {isUpdating ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        ) : (
          <RefreshCw className="w-3.5 h-3.5 shrink-0" />
        )}
        {isUpdating ? 'Mise à jour...' : 'Mettre à jour'}
      </button>
    </div>
  );
};
