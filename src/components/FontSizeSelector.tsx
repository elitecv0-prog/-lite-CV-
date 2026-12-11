import React from 'react';
import { Loader2, Minimize2, Type } from 'lucide-react';
import {
  CV_FONT_SIZE_OPTIONS,
  getDefaultCvFontSize,
  normalizeCvFontSize,
} from '../lib/cvDensity';
import type { CvFormat, CvFontSize } from '../types/cv';

interface FontSizeSelectorProps {
  value: CvFontSize | number | undefined;
  onChange: (nextSize: CvFontSize) => void;
  cvFormat?: CvFormat;
  pageCount?: number;
  onAutoFitTwoPages?: () => void;
  autoFitBusy?: boolean;
  autoFitNotice?: string;
  disabled?: boolean;
  compact?: boolean;
  label?: string;
  helperText?: string;
}

export const FontSizeSelector: React.FC<FontSizeSelectorProps> = ({
  value,
  onChange,
  cvFormat,
  pageCount,
  onAutoFitTwoPages,
  autoFitBusy = false,
  autoFitNotice,
  disabled = false,
  compact = false,
  label = 'Taille du texte du CV',
  helperText,
}) => {
  const defaultSize = getDefaultCvFontSize({ cvFormat });
  const current = normalizeCvFontSize(value ?? defaultSize, { cvFormat });
  const showAutoFit = typeof pageCount === 'number' && pageCount > 2 && Boolean(onAutoFitTwoPages);

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white ${
        compact ? 'p-3' : 'p-3.5 sm:p-4'
      } space-y-2.5`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-[#0F172A] text-[#C9A24D] flex items-center justify-center shrink-0">
            <Type className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-[#0F172A] truncate">{label}</p>
            <p className="text-[11px] text-[#64748B]">
              {helperText ||
                `Corps : ${current} pt · Titres : ${current + 2} pt (aperçu, PDF et Word)`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {typeof pageCount === 'number' && (
            <span
              className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold font-mono-tabular ${
                pageCount > 2
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {pageCount} {pageCount > 1 ? 'pages' : 'page'}
            </span>
          )}
          <span className="text-[11px] font-semibold text-[#64748B] font-mono-tabular">
            Défaut : {defaultSize} pt
          </span>
        </div>
      </div>

      <div
        role="group"
        aria-label={label}
        className="grid grid-cols-3 sm:grid-cols-6 gap-2"
      >
        {CV_FONT_SIZE_OPTIONS.map((sizePt) => {
          const active = current === sizePt;
          return (
            <button
              key={sizePt}
              type="button"
              disabled={disabled || autoFitBusy}
              aria-pressed={active}
              onClick={() => onChange(sizePt)}
              className={`min-h-[44px] rounded-xl border px-2.5 py-2 text-xs font-bold font-mono-tabular transition-all duration-150 active:scale-[0.98] disabled:opacity-50 ${
                active
                  ? 'border-[#C9A24D] bg-[#0F172A] text-[#E2C275] shadow-xs ring-2 ring-[#C9A24D]/35'
                  : 'border-slate-200 bg-[#F8FAFC] text-[#0F172A] hover:border-[#C9A24D]/65 hover:bg-white'
              }`}
            >
              {sizePt} pt
            </button>
          );
        })}
      </div>

      {showAutoFit && onAutoFitTwoPages && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-amber-950 font-medium leading-snug flex-1 min-w-[180px]">
            Votre CV tient actuellement sur <strong>{pageCount} pages</strong>. Réduisez automatiquement à la plus grande taille permettant de tenir sur 2 pages (minimum 10 pt).
          </p>
          <button
            type="button"
            onClick={onAutoFitTwoPages}
            disabled={autoFitBusy || disabled}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2 text-xs font-bold text-[#E2C275] shadow-xs disabled:opacity-60 shrink-0 min-h-[38px]"
          >
            {autoFitBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Minimize2 className="w-3.5 h-3.5" />
            )}
            Ajuster automatiquement
          </button>
        </div>
      )}

      {autoFitNotice && (
        <p className="text-[11px] font-medium text-[#0F172A] bg-[#F8FAFC] border border-slate-200 rounded-lg px-2.5 py-1.5">
          {autoFitNotice}
        </p>
      )}
    </div>
  );
};
