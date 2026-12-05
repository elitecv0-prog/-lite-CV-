import React from 'react';
import { Type } from 'lucide-react';
import {
  CV_FONT_SIZE_OPTIONS,
  DEFAULT_CV_FONT_SIZE,
  normalizeCvFontSize,
} from '../lib/cvDensity';
import type { CvFontSize } from '../types/cv';

interface FontSizeSelectorProps {
  value: CvFontSize | number | undefined;
  onChange: (nextSize: CvFontSize) => void;
  disabled?: boolean;
  compact?: boolean;
  label?: string;
  helperText?: string;
}

export const FontSizeSelector: React.FC<FontSizeSelectorProps> = ({
  value,
  onChange,
  disabled = false,
  compact = false,
  label = 'Taille du texte du CV',
  helperText,
}) => {
  const current = normalizeCvFontSize(value ?? DEFAULT_CV_FONT_SIZE);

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
        <span className="text-[11px] font-semibold text-[#64748B] font-mono-tabular">
          Défaut : 12 pt
        </span>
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
              disabled={disabled}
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
    </div>
  );
};
