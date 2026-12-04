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
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md"
    >
      <button
        type="button"
        onClick={onUpdate}
        disabled={isUpdating}
        className="w-full rounded-2xl bg-[#0F172A] hover:bg-[#1E293B] text-white border border-[#C9A24D]/55 px-4 py-3 shadow-2xl flex items-center justify-between gap-3 text-left active:scale-[0.99] transition-all duration-200 disabled:opacity-75"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full bg-[#C9A24D] shrink-0" />
          <span className="text-xs sm:text-sm font-semibold text-white leading-snug">
            {isUpdating
              ? 'Mise à jour en cours...'
              : 'Nouvelle version disponible, toucher pour actualiser'}
          </span>
        </div>

        <span className="inline-flex items-center justify-center rounded-xl bg-[#C9A24D] p-2 text-[#0F172A] shrink-0 shadow-sm">
          {isUpdating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
        </span>
      </button>
    </div>
  );
};
