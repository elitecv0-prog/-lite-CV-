import React from 'react';
import { Check, Globe2, Info } from 'lucide-react';
import {
  CV_FORMAT_PHOTO_NOTICE,
  normalizeCvFormat,
} from '../lib/cvFormat';
import { getDefaultCvFontSize } from '../lib/cvDensity';
import type { CvData, CvFormat, CvLanguage, InternationalZone } from '../types/cv';

interface CvFormatSelectorProps {
  cv: CvData;
  onChange: (updater: CvData | ((prev: CvData) => CvData)) => void;
  compact?: boolean;
}

export const CvFormatSelector: React.FC<CvFormatSelectorProps> = ({
  cv,
  onChange,
  compact = false,
}) => {
  const meta = normalizeCvFormat(cv);

  const selectFormat = (nextFormat: CvFormat) => {
    onChange((prev) => {
      const oldDefaultSize = getDefaultCvFontSize(prev);
      const nextDefaultSize = getDefaultCvFontSize({ cvFormat: nextFormat });
      const shouldUpdateDefaultFontSize =
        prev.fontSize === undefined || prev.fontSize === oldDefaultSize;
      const resolvedFontSize = shouldUpdateDefaultFontSize ? nextDefaultSize : prev.fontSize;

      if (nextFormat === 'fr_afrique') {
        return {
          ...prev,
          cvFormat: 'fr_afrique',
          cvLanguage: 'fr',
          pageFormat: 'a4',
          fontSize: resolvedFontSize,
        };
      }
      if (nextFormat === 'canada') {
        const lang: CvLanguage = prev.cvLanguage === 'fr' ? 'fr' : 'en';
        return {
          ...prev,
          cvFormat: 'canada',
          cvLanguage: lang,
          pageFormat: 'letter',
          fontSize: resolvedFontSize,
        };
      }
      const zone: InternationalZone =
        prev.internationalZone === 'usa' ? 'usa' : 'uk_europe';
      return {
        ...prev,
        cvFormat: 'international_en',
        cvLanguage: 'en',
        internationalZone: zone,
        pageFormat: zone === 'usa' ? 'letter' : 'a4',
        fontSize: resolvedFontSize,
      };
    });
  };

  const selectCanadaLang = (lang: CvLanguage) => {
    onChange((prev) => ({
      ...prev,
      cvFormat: 'canada',
      cvLanguage: lang,
      pageFormat: 'letter',
    }));
  };

  const selectInternationalZone = (zone: InternationalZone) => {
    onChange((prev) => ({
      ...prev,
      cvFormat: 'international_en',
      cvLanguage: 'en',
      internationalZone: zone,
      pageFormat: zone === 'usa' ? 'letter' : 'a4',
    }));
  };

  const formatOptions: {
    id: CvFormat;
    title: string;
    subtitle: string;
  }[] = [
    {
      id: 'fr_afrique',
      title: 'France / Afrique francophone',
      subtitle: 'A4 · Photo autorisée · Titres FR',
    },
    {
      id: 'canada',
      title: 'Canada',
      subtitle: 'Format Letter · Sans photo · ATS',
    },
    {
      id: 'international_en',
      title: 'Anglais international (USA, UK, Europe)',
      subtitle: 'Anglais · Sans photo · Letter ou A4',
    },
  ];

  return (
    <div
      className={`rounded-xl border border-slate-200/90 bg-[#F8FAFC] ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 sm:p-4 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe2 className="w-4 h-4 text-[#9A7420] shrink-0" />
          <span className="text-xs font-bold text-[#0F172A]">Format du CV</span>
        </div>
        <span className="text-[11px] font-semibold text-[#8A661A] bg-[#C9A24D]/15 border border-[#C9A24D]/40 rounded-lg px-2 py-0.5">
          {meta.pageFormat === 'letter' ? 'Page Letter (US/CA)' : 'Page A4'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {formatOptions.map((opt) => {
          const active = meta.cvFormat === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => selectFormat(opt.id)}
              className={`rounded-xl border p-2.5 text-left transition-all duration-150 min-h-[44px] ${
                active
                  ? 'border-[#C9A24D] bg-white ring-1 ring-[#C9A24D]/50 shadow-2xs'
                  : 'border-slate-200 bg-white/75 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <span className="text-xs font-bold text-[#0F172A] leading-snug">
                  {opt.title}
                </span>
                {active && <Check className="w-3.5 h-3.5 text-[#9A7420] shrink-0 mt-0.5" />}
              </div>
              {!compact && (
                <p className="text-[10.5px] text-[#64748B] mt-0.5 leading-snug">
                  {opt.subtitle}
                </p>
              )}
            </button>
          );
        })}
      </div>

      {meta.cvFormat === 'canada' && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-slate-200/70">
          <span className="text-[11px] font-semibold text-[#475569]">
            Langue du CV Canada :
          </span>
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => selectCanadaLang('en')}
              className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition-colors min-h-[32px] ${
                meta.cvLanguage === 'en'
                  ? 'bg-[#0F172A] text-[#C9A24D]'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Anglais
            </button>
            <button
              type="button"
              onClick={() => selectCanadaLang('fr')}
              className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition-colors min-h-[32px] ${
                meta.cvLanguage === 'fr'
                  ? 'bg-[#0F172A] text-[#C9A24D]'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Français
            </button>
          </div>
        </div>
      )}

      {meta.cvFormat === 'international_en' && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-slate-200/70">
          <span className="text-[11px] font-semibold text-[#475569]">
            Format de page :
          </span>
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => selectInternationalZone('uk_europe')}
              className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition-colors min-h-[32px] ${
                meta.internationalZone === 'uk_europe'
                  ? 'bg-[#0F172A] text-[#C9A24D]'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              UK / Europe (A4)
            </button>
            <button
              type="button"
              onClick={() => selectInternationalZone('usa')}
              className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition-colors min-h-[32px] ${
                meta.internationalZone === 'usa'
                  ? 'bg-[#0F172A] text-[#C9A24D]'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              USA (Letter)
            </button>
          </div>
        </div>
      )}

      {meta.isNorthAmericaOrEn && (
        <div className="space-y-1.5">
          {Boolean(cv.photoDataUrl) && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
              <p className="text-[11px] text-amber-900 leading-snug">
                {CV_FORMAT_PHOTO_NOTICE} Elle est masquée dans l’aperçu, le PDF et le Word (et reste conservée si vous revenez au format France / Afrique).
              </p>
            </div>
          )}
          <p className="text-[10.5px] text-[#64748B] leading-snug">
            Conforme aux standards Canada / anglophones : aucune photo, aucune barre de niveau, ni âge, date de naissance, état civil ou nationalité. Vos données sont conservées si vous changez de format.
            {meta.headingLanguage === 'fr' && meta.cvLanguage === 'en' && (
              <> Les titres de section restent en français tant que la traduction anglaise n’est pas validée.</>
            )}
          </p>
        </div>
      )}
    </div>
  );
};
