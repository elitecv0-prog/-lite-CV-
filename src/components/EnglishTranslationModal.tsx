import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Languages,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { deduplicateEducationAndCertifications } from '../lib/cvContentRules';
import { getDefaultCvFontSize, normalizeCvFontSize } from '../lib/cvDensity';
import type { CvData, InternationalZone } from '../types/cv';

interface EnglishTranslationModalProps {
  open: boolean;
  sourceCv: CvData;
  existingEnglishCv?: CvData | null;
  priceLabelText?: string;
  englishUnlocked?: boolean;
  onClose: () => void;
  onApplyEnglishCv: (translatedCv: CvData) => void;
}

type EnglishTargetKey = 'canada_en' | 'usa_en' | 'uk_europe_en';

export function resolveInitialEnglishTarget(
  sourceCv: Partial<CvData>,
  existingEnglishCv?: Partial<CvData> | null
): EnglishTargetKey {
  if (existingEnglishCv?.cvFormat === 'canada') return 'canada_en';
  if (existingEnglishCv?.internationalZone === 'usa') return 'usa_en';
  if (existingEnglishCv?.cvFormat === 'international_en') return 'uk_europe_en';

  if (sourceCv.cvFormat === 'canada') return 'canada_en';
  if (sourceCv.cvFormat === 'international_en') {
    return sourceCv.internationalZone === 'usa' ? 'usa_en' : 'uk_europe_en';
  }
  // France / Afrique (A4) defaults to UK / Europe (A4) or Canada (never USA by default)
  return sourceCv.pageFormat === 'letter' ? 'canada_en' : 'uk_europe_en';
}

export const EnglishTranslationModal: React.FC<EnglishTranslationModalProps> = ({
  open,
  sourceCv,
  existingEnglishCv,
  priceLabelText,
  englishUnlocked = false,
  onClose,
  onApplyEnglishCv,
}) => {
  const [target, setTarget] = useState<EnglishTargetKey>(() =>
    resolveInitialEnglishTarget(sourceCv, existingEnglishCv)
  );
  const [draft, setDraft] = useState<CvData | null>(existingEnglishCv || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setTarget(resolveInitialEnglishTarget(sourceCv, existingEnglishCv));
    if (existingEnglishCv) {
      setDraft(existingEnglishCv);
    } else {
      setDraft(null);
    }
  }, [open, existingEnglishCv, sourceCv.cvFormat, sourceCv.internationalZone, sourceCv.pageFormat]);

  if (!open) return null;

  const targetMeta = (key: EnglishTargetKey): {
    cvFormat: 'canada' | 'international_en';
    internationalZone?: InternationalZone;
    pageFormat: 'letter' | 'a4';
  } => {
    if (key === 'canada_en') {
      return { cvFormat: 'canada', pageFormat: 'letter' };
    }
    if (key === 'usa_en') {
      return {
        cvFormat: 'international_en',
        internationalZone: 'usa',
        pageFormat: 'letter',
      };
    }
    return {
      cvFormat: 'international_en',
      internationalZone: 'uk_europe',
      pageFormat: 'a4',
    };
  };

  const applyTargetToDraft = (nextTarget: EnglishTargetKey) => {
    setTarget(nextTarget);
    const meta = targetMeta(nextTarget);
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            cvFormat: meta.cvFormat,
            cvLanguage: 'en',
            internationalZone: meta.internationalZone,
            pageFormat: meta.pageFormat,
          }
        : prev
    );
  };

  const handleTranslate = async () => {
    setError('');
    setLoading(true);
    const meta = targetMeta(target);
    try {
      const resp = await fetch('/api/ai/translate-cv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cvData: sourceCv,
          targetFormat: meta.cvFormat,
          targetZone: meta.internationalZone,
        }),
      });
      const json = (await resp.json().catch(() => null)) as {
        translatedCv?: CvData;
        error?: string;
      } | null;

      if (!resp.ok || !json?.translatedCv) {
        throw new Error(
          json?.error ||
            'La traduction du CV est temporairement indisponible. Réessayez dans un instant.'
        );
      }

      const defaultEnSize = getDefaultCvFontSize({ cvFormat: meta.cvFormat });
      const inheritedSize =
        sourceCv.fontSize && sourceCv.fontSize !== getDefaultCvFontSize(sourceCv)
          ? sourceCv.fontSize
          : defaultEnSize;

      setDraft(
        deduplicateEducationAndCertifications(
          {
            ...json.translatedCv,
            cvFormat: meta.cvFormat,
            cvLanguage: 'en',
            englishTranslationValidated: true,
            internationalZone: meta.internationalZone,
            pageFormat: meta.pageFormat,
            fontFamily: sourceCv.fontFamily,
            fontSize: normalizeCvFontSize(inheritedSize, { cvFormat: meta.cvFormat }),
            photoDataUrl: undefined,
          },
          { classifyShortCourses: true }
        )
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de traduire votre CV pour le moment. Réessayez.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleValidate = () => {
    if (!draft) return;
    const meta = targetMeta(target);
    const defaultEnSize = getDefaultCvFontSize({ cvFormat: meta.cvFormat });
    onApplyEnglishCv(
      deduplicateEducationAndCertifications({
        ...draft,
        cvFormat: meta.cvFormat,
        cvLanguage: 'en',
        englishTranslationValidated: true,
        internationalZone: meta.internationalZone,
        pageFormat: meta.pageFormat,
        fontFamily: draft.fontFamily || sourceCv.fontFamily,
        fontSize: normalizeCvFontSize(draft.fontSize ?? defaultEnSize, {
          cvFormat: meta.cvFormat,
        }),
      })
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-[#F8FAFC] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-[#0F172A] text-[#C9A24D] flex items-center justify-center shrink-0">
                <Languages className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-[#0F172A] font-display">
                  Traduire mon CV en anglais
                </h2>
                <p className="text-[11px] text-[#64748B]">
                  {englishUnlocked
                    ? 'Option CV en anglais débloquée — modifiez librement avant export.'
                    : `Offre payante${priceLabelText ? ` (${priceLabelText})` : ''} · Aperçu protégé modifiable avant validation.`}
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded-xl p-2 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-200/60 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {/* Target format selector */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#0F172A]">
                Format cible de la version anglaise
              </p>
              <button
                type="button"
                onClick={() => void handleTranslate()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3.5 py-2 text-xs font-bold text-[#C9A24D] disabled:opacity-60 min-h-[38px]"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {draft ? 'Retraduire avec l’IA' : 'Traduire mon CV avec l’IA'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                {
                  id: 'canada_en' as const,
                  label: 'Canada — Anglais',
                  sub: 'Format Letter · ATS',
                },
                {
                  id: 'usa_en' as const,
                  label: 'USA — Anglais',
                  sub: 'Format Letter · ATS',
                },
                {
                  id: 'uk_europe_en' as const,
                  label: 'UK / Europe — Anglais',
                  sub: 'Format A4 · ATS',
                },
              ].map((opt) => {
                const active = target === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => applyTargetToDraft(opt.id)}
                    className={`rounded-xl border p-2.5 text-left transition-all ${
                      active
                        ? 'border-[#C9A24D] bg-white ring-1 ring-[#C9A24D]/50'
                        : 'border-slate-200 bg-white/75 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-[#0F172A]">{opt.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#9A7420]" />}
                    </div>
                    <p className="text-[10.5px] text-[#64748B] mt-0.5">{opt.sub}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <p className="text-xs font-medium text-rose-800">{error}</p>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleTranslate()}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-700 hover:bg-rose-800 px-3 py-1.5 text-[11px] font-bold text-white"
              >
                <RefreshCw className="w-3 h-3" />
                Réessayer
              </button>
            </div>
          )}

          {loading && !draft && (
            <div className="rounded-xl border border-[#C9A24D]/40 bg-[#FFFDF7] p-8 text-center space-y-2.5">
              <Loader2 className="w-7 h-7 animate-spin text-[#9A7420] mx-auto" />
              <p className="text-sm font-bold text-[#0F172A]">
                Traduction professionnelle en cours…
              </p>
              <p className="text-xs text-[#64748B]">
                Adaptation des verbes d’action et des dates sans jamais inventer de nouvelles informations.
              </p>
            </div>
          )}

          {draft && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
                Vérifiez et corrigez chaque champ traduit ci-dessous avant de valider votre version anglaise.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={draft.fullName}
                    onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Target Job Title (Headline)
                  </label>
                  <input
                    type="text"
                    value={draft.headline}
                    onChange={(e) => setDraft({ ...draft, headline: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    value={draft.location}
                    onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Email
                  </label>
                  <input
                    type="text"
                    value={draft.email}
                    onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={draft.phone}
                    onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Professional Summary
                </label>
                <textarea
                  rows={3}
                  value={draft.summary}
                  onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#0F172A] leading-relaxed"
                />
              </div>

              {/* Experiences */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-[#0F172A]">Work Experience</p>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        experiences: [
                          ...(draft.experiences || []),
                          { role: '', company: '', period: '', location: '', highlights: [''] },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#0F172A]"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                </div>
                {(draft.experiences || []).map((exp, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#64748B]">
                        Experience #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            experiences: draft.experiences.filter((_, i) => i !== idx),
                          })
                        }
                        className="text-rose-600 hover:underline text-[11px] inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" /> Supprimer
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Role"
                        value={exp.role}
                        onChange={(e) => {
                          const next = [...draft.experiences];
                          next[idx] = { ...exp, role: e.target.value };
                          setDraft({ ...draft, experiences: next });
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Company"
                        value={exp.company}
                        onChange={(e) => {
                          const next = [...draft.experiences];
                          next[idx] = { ...exp, company: e.target.value };
                          setDraft({ ...draft, experiences: next });
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Period (ex: Jan 2022 – Present)"
                        value={exp.period}
                        onChange={(e) => {
                          const next = [...draft.experiences];
                          next[idx] = { ...exp, period: e.target.value };
                          setDraft({ ...draft, experiences: next });
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Location"
                        value={exp.location}
                        onChange={(e) => {
                          const next = [...draft.experiences];
                          next[idx] = { ...exp, location: e.target.value };
                          setDraft({ ...draft, experiences: next });
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={(exp.highlights || []).join('\n')}
                      onChange={(e) => {
                        const next = [...draft.experiences];
                        next[idx] = { ...exp, highlights: e.target.value.split('\n') };
                        setDraft({ ...draft, experiences: next });
                      }}
                      placeholder="One achievement per line starting with an English action verb"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed"
                    />
                  </div>
                ))}
              </div>

              {/* Education */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#0F172A]">Education</p>
                {(draft.education || []).map((edu, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 grid grid-cols-1 sm:grid-cols-2 gap-2"
                  >
                    <input
                      type="text"
                      placeholder="Degree"
                      value={edu.degree}
                      onChange={(e) => {
                        const next = [...draft.education];
                        next[idx] = { ...edu, degree: e.target.value };
                        setDraft({ ...draft, education: next });
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="School"
                      value={edu.school}
                      onChange={(e) => {
                        const next = [...draft.education];
                        next[idx] = { ...edu, school: e.target.value };
                        setDraft({ ...draft, education: next });
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Period"
                      value={edu.period}
                      onChange={(e) => {
                        const next = [...draft.education];
                        next[idx] = { ...edu, period: e.target.value };
                        setDraft({ ...draft, education: next });
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Details"
                      value={edu.details}
                      onChange={(e) => {
                        const next = [...draft.education];
                        next[idx] = { ...edu, details: e.target.value };
                        setDraft({ ...draft, education: next });
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>

              {/* Skills, Languages, Certifications, Interests */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Skills (comma separated)
                  </label>
                  <textarea
                    rows={2}
                    value={(draft.skills || []).join(', ')}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        skills: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Languages (comma separated)
                  </label>
                  <textarea
                    rows={2}
                    value={(draft.languages || []).join(', ')}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        languages: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Certifications (one per line)
                  </label>
                  <textarea
                    rows={2}
                    value={(draft.certifications || []).join('\n')}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        certifications: e.target.value
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Interests (comma separated)
                  </label>
                  <input
                    type="text"
                    value={(draft.interests || []).join(', ')}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        interests: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50"
          >
            Fermer
          </button>
          {draft && (
            <button
              type="button"
              onClick={handleValidate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-5 py-2.5 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm"
            >
              <Check className="w-4 h-4" />
              Valider la version anglaise
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
