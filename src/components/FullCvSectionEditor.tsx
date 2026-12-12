import React, { useEffect, useState } from 'react';
import {
  Award,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  FolderKanban,
  GraduationCap,
  Heart,
  ImagePlus,
  Languages,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { stripImportedBulletPrefix } from '../lib/cvContentRules';
import { CV_FORMAT_PHOTO_NOTICE, normalizeCvFormat } from '../lib/cvFormat';
import {
  LANGUAGE_LEVEL_OPTIONS,
  LANGUAGE_SUGGESTIONS,
  buildLanguageRowsFromCv,
  formatLanguageEntry,
} from '../lib/languageUtils';
import type { CvData, CvEducation, CvExperience, CvProject } from '../types/cv';

interface FullCvSectionEditorProps {
  cv: CvData;
  onChange: (nextCv: CvData) => void;
  title?: string;
  subtitle?: string;
  showSaveBannerText?: string;
  onJumpToStep?: (stepIndex: number) => void;
}

function splitListText(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((s) => stripImportedBulletPrefix(s))
    .filter(Boolean);
}

function splitCertificationsDraftText(raw: string): string[] {
  const hasNewlines = raw.includes('\n');
  return raw
    .split(hasNewlines ? /\n/ : /,/)
    .map((s) => stripImportedBulletPrefix(s))
    .filter(Boolean);
}

export const FullCvSectionEditor: React.FC<FullCvSectionEditorProps> = ({
  cv,
  onChange,
  title = 'Modifier chaque section du CV',
  subtitle = 'Cliquez sur « Modifier », « Ajouter » ou « Supprimer » dans la rubrique souhaitée. L’aperçu se met à jour dès l’enregistrement.',
  showSaveBannerText,
  onJumpToStep,
}) => {
  const [openSection, setOpenSection] = useState<string | null>('identity');
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [localSavedHint, setLocalSavedHint] = useState('');

  // Draft states for inline Modifier / Enregistrer / Annuler per section
  const [identityDraft, setIdentityDraft] = useState({
    fullName: cv.fullName || '',
    headline: cv.headline || '',
    email: cv.email || '',
    phone: cv.phone || '',
    location: cv.location || '',
    website: cv.website || '',
    photoDataUrl: cv.photoDataUrl || '',
  });
  const [summaryDraft, setSummaryDraft] = useState(cv.summary || '');

  // Item-level editing for Experience, Education, Project
  const [editingExpIdx, setEditingExpIdx] = useState<number | null>(null);
  const [expDraft, setExpDraft] = useState<CvExperience>({
    role: '',
    company: '',
    period: '',
    location: '',
    highlights: [],
  });

  const [editingEduIdx, setEditingEduIdx] = useState<number | null>(null);
  const [eduDraft, setEduDraft] = useState<CvEducation>({
    degree: '',
    school: '',
    period: '',
    details: '',
  });

  const [editingProjIdx, setEditingProjIdx] = useState<number | null>(null);
  const [projDraft, setProjDraft] = useState<CvProject>({
    title: '',
    role: '',
    period: '',
    description: '',
  });

  const [skillsDraftText, setSkillsDraftText] = useState((cv.skills || []).join(', '));
  const [qualitiesDraftText, setQualitiesDraftText] = useState((cv.qualities || []).join(', '));
  const [certsDraftText, setCertsDraftText] = useState((cv.certifications || []).join('\n'));
  const [interestsDraftText, setInterestsDraftText] = useState((cv.interests || []).join(', '));
  const [langRowsDraft, setLangRowsDraft] = useState(() =>
    buildLanguageRowsFromCv(cv.languages || [])
  );

  // Keep draft inputs synced when external cv changes and we aren't actively editing that block
  useEffect(() => {
    if (editingSection !== 'identity') {
      setIdentityDraft({
        fullName: cv.fullName || '',
        headline: cv.headline || '',
        email: cv.email || '',
        phone: cv.phone || '',
        location: cv.location || '',
        website: cv.website || '',
        photoDataUrl: cv.photoDataUrl || '',
      });
    }
    if (editingSection !== 'summary') {
      setSummaryDraft(cv.summary || '');
    }
    if (editingSection !== 'skills') {
      setSkillsDraftText((cv.skills || []).join(', '));
      setQualitiesDraftText((cv.qualities || []).join(', '));
    }
    if (editingSection !== 'certs') {
      setCertsDraftText((cv.certifications || []).join('\n'));
    }
    if (editingSection !== 'interests') {
      setInterestsDraftText((cv.interests || []).join(', '));
    }
    if (editingSection !== 'languages') {
      setLangRowsDraft(buildLanguageRowsFromCv(cv.languages || []));
    }
  }, [cv, editingSection]);

  const flashLocalSaved = (msg = 'Modifications enregistrées') => {
    setLocalSavedHint(msg);
    setTimeout(() => setLocalSavedHint(''), 2500);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const max = 420;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        setIdentityDraft((prev) => ({ ...prev, photoDataUrl: compressed }));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const toggleAccordion = (key: string) => {
    setOpenSection((prev) => (prev === key ? null : key));
  };

  const SectionHeaderBar = ({
    id,
    icon: Icon,
    label,
    count,
    stepHintIndex,
  }: {
    id: string;
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    count?: number;
    stepHintIndex?: number;
  }) => {
    const isOpen = openSection === id;
    return (
      <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#F8FAFC] border-b border-slate-100">
        <button
          type="button"
          onClick={() => toggleAccordion(id)}
          className="flex items-center gap-2.5 text-left flex-1 min-w-0 min-h-[36px]"
        >
          <span className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0 text-[#0F172A]">
            <Icon className="w-3.5 h-3.5 text-[#9A7420]" />
          </span>
          <span className="text-xs sm:text-sm font-bold text-[#0F172A] truncate">
            {label}
            {typeof count === 'number' ? ` (${count})` : ''}
          </span>
          {isOpen ? (
            <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
          )}
        </button>

        {onJumpToStep && typeof stepHintIndex === 'number' && (
          <button
            type="button"
            onClick={() => onJumpToStep(stepHintIndex)}
            className="text-[11px] font-semibold text-[#9A7420] hover:underline shrink-0 px-2 py-1"
          >
            Étape {stepHintIndex + 1}
          </button>
        )}
      </div>
    );
  };

  const experiences = cv.experiences || [];
  const education = cv.education || [];
  const projects = cv.projects || [];
  const skills = cv.skills || [];
  const qualities = cv.qualities || [];
  const certifications = cv.certifications || [];
  const interests = cv.interests || [];
  const languages = cv.languages || [];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-[#0F172A] font-display">{title}</h3>
          <p className="text-[11px] sm:text-xs text-[#64748B] mt-0.5">{subtitle}</p>
        </div>
        {(showSaveBannerText || localSavedHint) && (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800">
            <Check className="w-3.5 h-3.5" />
            {showSaveBannerText || localSavedHint}
          </span>
        )}
      </div>

      <div className="divide-y divide-slate-200">
        {/* 1. IDENTITÉ, CONTACTS & PHOTO */}
        <div>
          <SectionHeaderBar
            id="identity"
            icon={User}
            label="Identité, titre, contacts & photo"
            stepHintIndex={0}
          />
          {openSection === 'identity' && (
            <div className="p-4 space-y-3">
              {editingSection === 'identity' ? (
                <>
                  <div className="flex flex-wrap items-center gap-3 pb-1">
                    {identityDraft.photoDataUrl ? (
                      <img
                        src={identityDraft.photoDataUrl}
                        alt="Aperçu portrait"
                        className="w-14 h-14 rounded-xl object-cover border border-slate-200"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                        <User className="w-6 h-6" />
                      </div>
                    )}
                    <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-[#0F172A] cursor-pointer min-h-[44px]">
                      <ImagePlus className="w-3.5 h-3.5 text-[#9A7420]" />
                      {identityDraft.photoDataUrl ? 'Changer la photo' : 'Ajouter une photo'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        className="hidden"
                      />
                    </label>
                    {identityDraft.photoDataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setIdentityDraft((prev) => ({ ...prev, photoDataUrl: '' }))
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 min-h-[44px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer la photo
                      </button>
                    )}
                  </div>

                  {normalizeCvFormat(cv).hidePhoto && identityDraft.photoDataUrl && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                      {CV_FORMAT_PHOTO_NOTICE}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                        Nom complet
                      </label>
                      <input
                        type="text"
                        value={identityDraft.fullName}
                        onChange={(e) =>
                          setIdentityDraft((p) => ({ ...p, fullName: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                        Poste visé / Titre professionnel
                      </label>
                      <input
                        type="text"
                        value={identityDraft.headline}
                        onChange={(e) =>
                          setIdentityDraft((p) => ({ ...p, headline: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                        E-mail
                      </label>
                      <input
                        type="email"
                        value={identityDraft.email}
                        onChange={(e) =>
                          setIdentityDraft((p) => ({ ...p, email: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                        Téléphone
                      </label>
                      <input
                        type="tel"
                        value={identityDraft.phone}
                        onChange={(e) =>
                          setIdentityDraft((p) => ({ ...p, phone: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                        Ville / Pays
                      </label>
                      <input
                        type="text"
                        value={identityDraft.location}
                        onChange={(e) =>
                          setIdentityDraft((p) => ({ ...p, location: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                        LinkedIn / Portfolio
                      </label>
                      <input
                        type="text"
                        value={identityDraft.website}
                        onChange={(e) =>
                          setIdentityDraft((p) => ({ ...p, website: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIdentityDraft({
                          fullName: cv.fullName || '',
                          headline: cv.headline || '',
                          email: cv.email || '',
                          phone: cv.phone || '',
                          location: cv.location || '',
                          website: cv.website || '',
                          photoDataUrl: cv.photoDataUrl || '',
                        });
                        setEditingSection(null);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                    >
                      <X className="w-3.5 h-3.5" />
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChange({
                          ...cv,
                          fullName: identityDraft.fullName,
                          headline: identityDraft.headline,
                          email: identityDraft.email,
                          phone: identityDraft.phone,
                          location: identityDraft.location,
                          website: identityDraft.website,
                          ...(identityDraft.photoDataUrl
                            ? { photoDataUrl: identityDraft.photoDataUrl }
                            : { photoDataUrl: '' }),
                        });
                        setEditingSection(null);
                        flashLocalSaved();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2 text-xs font-bold text-white min-h-[44px]"
                    >
                      <Check className="w-3.5 h-3.5 text-[#C9A24D]" />
                      Enregistrer
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="text-xs text-[#0F172A] space-y-1">
                    <p className="font-bold text-sm">{cv.fullName || 'Nom non renseigné'}</p>
                    <p className="text-[#9A7420] font-semibold">
                      {cv.headline || 'Titre du poste non renseigné'}
                    </p>
                    <p className="text-[#64748B]">
                      {[cv.email, cv.phone, cv.location, cv.website].filter(Boolean).join(' · ') ||
                        'Aucune coordonnée renseignée'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingSection('identity')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#9A7420]" />
                    Modifier
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 2. RÉSUMÉ / PROFIL */}
        <div>
          <SectionHeaderBar
            id="summary"
            icon={User}
            label="Profil professionnel / Résumé"
            stepHintIndex={1}
          />
          {openSection === 'summary' && (
            <div className="p-4 space-y-3">
              {editingSection === 'summary' ? (
                <>
                  <textarea
                    rows={4}
                    value={summaryDraft}
                    onChange={(e) => setSummaryDraft(e.target.value)}
                    placeholder="Décrivez votre profil professionnel en 3 à 4 lignes..."
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A] leading-relaxed"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSummaryDraft(cv.summary || '');
                        setEditingSection(null);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                    >
                      <X className="w-3.5 h-3.5" />
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChange({ ...cv, summary: summaryDraft });
                        setEditingSection(null);
                        flashLocalSaved();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2 text-xs font-bold text-white min-h-[44px]"
                    >
                      <Check className="w-3.5 h-3.5 text-[#C9A24D]" />
                      Enregistrer
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="text-xs sm:text-sm text-[#0F172A] leading-relaxed flex-1 min-w-[200px]">
                    {cv.summary?.trim() || 'Aucun résumé renseigné pour le moment.'}
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    {cv.summary?.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          onChange({ ...cv, summary: '' });
                          flashLocalSaved();
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 min-h-[44px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSummaryDraft(cv.summary || '');
                        setEditingSection('summary');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                    >
                      <Pencil className="w-3.5 h-3.5 text-[#9A7420]" />
                      Modifier
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 3. EXPÉRIENCES PROFESSIONNELLES */}
        <div>
          <SectionHeaderBar
            id="experiences"
            icon={Briefcase}
            label="Expériences professionnelles"
            count={experiences.length}
            stepHintIndex={2}
          />
          {openSection === 'experiences' && (
            <div className="p-4 space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = experiences.length;
                    const blank: CvExperience = {
                      role: '',
                      company: '',
                      period: '',
                      location: '',
                      highlights: [''],
                    };
                    onChange({ ...cv, experiences: [...experiences, blank] });
                    setExpDraft(blank);
                    setEditingExpIdx(nextIdx);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 py-2 text-xs font-bold text-[#0F172A] min-h-[44px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter une expérience
                </button>
              </div>

              {experiences.length === 0 ? (
                <p className="text-xs text-[#64748B] text-center py-3">
                  Aucune expérience ajoutée pour le moment.
                </p>
              ) : (
                experiences.map((exp, idx) => {
                  const isEditing = editingExpIdx === idx;
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-3.5 space-y-2.5"
                    >
                      {isEditing ? (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              value={expDraft.role}
                              onChange={(e) =>
                                setExpDraft((p) => ({ ...p, role: e.target.value }))
                              }
                              placeholder="Intitulé du poste"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A]"
                            />
                            <input
                              type="text"
                              value={expDraft.company}
                              onChange={(e) =>
                                setExpDraft((p) => ({ ...p, company: e.target.value }))
                              }
                              placeholder="Entreprise / Organisation"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                            />
                            <input
                              type="text"
                              value={expDraft.period}
                              onChange={(e) =>
                                setExpDraft((p) => ({ ...p, period: e.target.value }))
                              }
                              placeholder="Période (ex : 2022 – Présent)"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                            />
                            <input
                              type="text"
                              value={expDraft.location}
                              onChange={(e) =>
                                setExpDraft((p) => ({ ...p, location: e.target.value }))
                              }
                              placeholder="Ville / Pays"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                              Missions & réalisations (une ligne par point)
                            </label>
                            <textarea
                              rows={3}
                              value={(expDraft.highlights || []).join('\n')}
                              onChange={(e) =>
                                setExpDraft((p) => ({
                                  ...p,
                                  highlights: e.target.value.split('\n'),
                                }))
                              }
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingExpIdx(null)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                            >
                              <X className="w-3.5 h-3.5" />
                              Annuler
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...experiences];
                                next[idx] = {
                                  ...expDraft,
                                  highlights: (expDraft.highlights || [])
                                    .map((h) => stripImportedBulletPrefix(h))
                                    .filter(Boolean),
                                };
                                onChange({ ...cv, experiences: next });
                                setEditingExpIdx(null);
                                flashLocalSaved();
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-bold text-white min-h-[44px]"
                            >
                              <Check className="w-3.5 h-3.5 text-[#C9A24D]" />
                              Enregistrer
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-bold text-[#0F172A]">
                              {exp.role || 'Poste à compléter'}
                            </p>
                            <p className="text-xs text-[#64748B]">
                              {[exp.company, exp.period, exp.location].filter(Boolean).join(' · ') ||
                                'Détails à compléter'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setExpDraft({
                                  role: exp.role || '',
                                  company: exp.company || '',
                                  period: exp.period || '',
                                  location: exp.location || '',
                                  highlights: [...(exp.highlights || [])],
                                });
                                setEditingExpIdx(idx);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                            >
                              <Pencil className="w-3.5 h-3.5 text-[#9A7420]" />
                              Modifier
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onChange({
                                  ...cv,
                                  experiences: experiences.filter((_, i) => i !== idx),
                                });
                                if (editingExpIdx === idx) setEditingExpIdx(null);
                                flashLocalSaved();
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 min-h-[44px]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Supprimer
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* 4. FORMATIONS */}
        <div>
          <SectionHeaderBar
            id="education"
            icon={GraduationCap}
            label="Formations et diplômes"
            count={education.length}
            stepHintIndex={3}
          />
          {openSection === 'education' && (
            <div className="p-4 space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = education.length;
                    const blank: CvEducation = {
                      degree: '',
                      school: '',
                      period: '',
                      details: '',
                    };
                    onChange({ ...cv, education: [...education, blank] });
                    setEduDraft(blank);
                    setEditingEduIdx(nextIdx);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 py-2 text-xs font-bold text-[#0F172A] min-h-[44px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter une formation
                </button>
              </div>

              {education.length === 0 ? (
                <p className="text-xs text-[#64748B] text-center py-3">
                  Aucune formation ajoutée pour le moment.
                </p>
              ) : (
                education.map((edu, idx) => {
                  const isEditing = editingEduIdx === idx;
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-3.5 space-y-2.5"
                    >
                      {isEditing ? (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              value={eduDraft.degree}
                              onChange={(e) =>
                                setEduDraft((p) => ({ ...p, degree: e.target.value }))
                              }
                              placeholder="Diplôme / Intitulé"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A]"
                            />
                            <input
                              type="text"
                              value={eduDraft.school}
                              onChange={(e) =>
                                setEduDraft((p) => ({ ...p, school: e.target.value }))
                              }
                              placeholder="École / Université"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                            />
                            <input
                              type="text"
                              value={eduDraft.period}
                              onChange={(e) =>
                                setEduDraft((p) => ({ ...p, period: e.target.value }))
                              }
                              placeholder="Année / Période"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                            />
                            <input
                              type="text"
                              value={eduDraft.details}
                              onChange={(e) =>
                                setEduDraft((p) => ({ ...p, details: e.target.value }))
                              }
                              placeholder="Spécialité / Mention (facultatif)"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingEduIdx(null)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                            >
                              <X className="w-3.5 h-3.5" />
                              Annuler
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...education];
                                next[idx] = { ...eduDraft };
                                onChange({ ...cv, education: next });
                                setEditingEduIdx(null);
                                flashLocalSaved();
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-bold text-white min-h-[44px]"
                            >
                              <Check className="w-3.5 h-3.5 text-[#C9A24D]" />
                              Enregistrer
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-bold text-[#0F172A]">
                              {edu.degree || 'Diplôme à compléter'}
                            </p>
                            <p className="text-xs text-[#64748B]">
                              {[edu.school, edu.period, edu.details].filter(Boolean).join(' · ') ||
                                'Détails à compléter'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEduDraft({
                                  degree: edu.degree || '',
                                  school: edu.school || '',
                                  period: edu.period || '',
                                  details: edu.details || '',
                                });
                                setEditingEduIdx(idx);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                            >
                              <Pencil className="w-3.5 h-3.5 text-[#9A7420]" />
                              Modifier
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onChange({
                                  ...cv,
                                  education: education.filter((_, i) => i !== idx),
                                });
                                if (editingEduIdx === idx) setEditingEduIdx(null);
                                flashLocalSaved();
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 min-h-[44px]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Supprimer
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* 5. COMPÉTENCES & QUALITÉS */}
        <div>
          <SectionHeaderBar
            id="skills"
            icon={Sparkles}
            label="Compétences & qualités"
            count={skills.length + qualities.length}
            stepHintIndex={4}
          />
          {openSection === 'skills' && (
            <div className="p-4 space-y-3">
              {editingSection === 'skills' ? (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                      Compétences (séparées par des virgules ou une par ligne)
                    </label>
                    <textarea
                      rows={3}
                      value={skillsDraftText}
                      onChange={(e) => setSkillsDraftText(e.target.value)}
                      placeholder="Ex : Gestion de projet, Excel avancé, Négociation..."
                      className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                      Qualités clés (facultatif, séparées par des virgules)
                    </label>
                    <input
                      type="text"
                      value={qualitiesDraftText}
                      onChange={(e) => setQualitiesDraftText(e.target.value)}
                      placeholder="Ex : Rigueur, Leadership, Esprit d'équipe"
                      className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSkillsDraftText(skills.join(', '));
                        setQualitiesDraftText(qualities.join(', '));
                        setEditingSection(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                    >
                      <X className="w-3.5 h-3.5" />
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextSkills = splitListText(skillsDraftText);
                        const nextQualities = splitListText(qualitiesDraftText);
                        onChange({
                          ...cv,
                          skills: nextSkills,
                          qualities: nextQualities,
                        });
                        setEditingSection(null);
                        flashLocalSaved();
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white min-h-[44px]"
                    >
                      <Check className="w-3.5 h-3.5 text-[#C9A24D]" />
                      Enregistrer
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-[200px]">
                    <p className="text-xs text-[#0F172A]">
                      <span className="font-semibold">Compétences : </span>
                      {skills.length > 0 ? skills.join(', ') : 'Aucune compétence'}
                    </p>
                    {qualities.length > 0 && (
                      <p className="text-xs text-[#64748B]">
                        <span className="font-semibold text-[#0F172A]">Qualités : </span>
                        {qualities.join(', ')}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSkillsDraftText(skills.join(', '));
                      setQualitiesDraftText(qualities.join(', '));
                      setEditingSection('skills');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#9A7420]" />
                    Modifier
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 6. LANGUES */}
        <div>
          <SectionHeaderBar
            id="languages"
            icon={Languages}
            label="Langues"
            count={languages.length}
            stepHintIndex={5}
          />
          {openSection === 'languages' && (
            <div className="p-4 space-y-3">
              <datalist id="editor-lang-suggestions">
                {LANGUAGE_SUGGESTIONS.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>

              {editingSection === 'languages' ? (
                <>
                  <div className="space-y-2">
                    {langRowsDraft.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          list="editor-lang-suggestions"
                          value={row.name}
                          onChange={(e) => {
                            const next = [...langRowsDraft];
                            next[idx] = { ...row, name: e.target.value };
                            setLangRowsDraft(next);
                          }}
                          placeholder="Langue"
                          className="sm:col-span-6 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
                        />
                        <select
                          value={row.level}
                          onChange={(e) => {
                            const next = [...langRowsDraft];
                            next[idx] = { ...row, level: e.target.value };
                            setLangRowsDraft(next);
                          }}
                          className="sm:col-span-5 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
                        >
                          <option value="">Niveau non précisé</option>
                          {LANGUAGE_LEVEL_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.value}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setLangRowsDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Supprimer cette langue"
                          className="sm:col-span-1 inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 p-2 min-h-[40px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setLangRowsDraft((prev) => [...prev, { name: '', level: '' }])
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/18 border border-[#C9A24D]/55 px-3 py-2 text-xs font-bold text-[#0F172A] min-h-[44px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Ajouter une langue
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setLangRowsDraft(buildLanguageRowsFromCv(languages));
                          setEditingSection(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                      >
                        <X className="w-3.5 h-3.5" />
                        Annuler
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextLangs = langRowsDraft
                            .map((r) => formatLanguageEntry(r))
                            .filter(Boolean);
                          onChange({ ...cv, languages: nextLangs });
                          setEditingSection(null);
                          flashLocalSaved();
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white min-h-[44px]"
                      >
                        <Check className="w-3.5 h-3.5 text-[#C9A24D]" />
                        Enregistrer
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="text-xs text-[#0F172A] flex-1 min-w-[200px]">
                    {languages.length > 0 ? languages.join(' · ') : 'Aucune langue renseignée'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setLangRowsDraft(
                        languages.length > 0
                          ? buildLanguageRowsFromCv(languages)
                          : [{ name: '', level: '' }]
                      );
                      setEditingSection('languages');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#9A7420]" />
                    Modifier
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 7. CERTIFICATIONS */}
        <div>
          <SectionHeaderBar
            id="certs"
            icon={Award}
            label="Certifications"
            count={certifications.length}
            stepHintIndex={6}
          />
          {openSection === 'certs' && (
            <div className="p-4 space-y-3">
              {editingSection === 'certs' ? (
                <>
                  <textarea
                    rows={3}
                    value={certsDraftText}
                    onChange={(e) => setCertsDraftText(e.target.value)}
                    placeholder="Une certification par ligne ou séparées par des virgules..."
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCertsDraftText(certifications.join('\n'));
                        setEditingSection(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                    >
                      <X className="w-3.5 h-3.5" />
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChange({
                          ...cv,
                          certifications: splitCertificationsDraftText(certsDraftText),
                        });
                        setEditingSection(null);
                        flashLocalSaved();
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white min-h-[44px]"
                    >
                      <Check className="w-3.5 h-3.5 text-[#C9A24D]" />
                      Enregistrer
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="text-xs text-[#0F172A] flex-1 min-w-[200px]">
                    {certifications.length > 0
                      ? certifications.join(' · ')
                      : 'Aucune certification renseignée'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCertsDraftText(certifications.join('\n'));
                      setEditingSection('certs');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#9A7420]" />
                    Modifier
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 8. PROJETS */}
        <div>
          <SectionHeaderBar
            id="projects"
            icon={FolderKanban}
            label="Projets & réalisations"
            count={projects.length}
            stepHintIndex={7}
          />
          {openSection === 'projects' && (
            <div className="p-4 space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = projects.length;
                    const blank: CvProject = {
                      title: '',
                      role: '',
                      period: '',
                      description: '',
                    };
                    onChange({ ...cv, projects: [...projects, blank] });
                    setProjDraft(blank);
                    setEditingProjIdx(nextIdx);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 py-2 text-xs font-bold text-[#0F172A] min-h-[44px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter un projet
                </button>
              </div>

              {projects.length === 0 ? (
                <p className="text-xs text-[#64748B] text-center py-3">
                  Aucun projet ajouté pour le moment.
                </p>
              ) : (
                projects.map((proj, idx) => {
                  const isEditing = editingProjIdx === idx;
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-3.5 space-y-2.5"
                    >
                      {isEditing ? (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              value={projDraft.title}
                              onChange={(e) =>
                                setProjDraft((p) => ({ ...p, title: e.target.value }))
                              }
                              placeholder="Titre du projet"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A]"
                            />
                            <input
                              type="text"
                              value={projDraft.role}
                              onChange={(e) =>
                                setProjDraft((p) => ({ ...p, role: e.target.value }))
                              }
                              placeholder="Rôle"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                            />
                            <input
                              type="text"
                              value={projDraft.period}
                              onChange={(e) =>
                                setProjDraft((p) => ({ ...p, period: e.target.value }))
                              }
                              placeholder="Période"
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                            />
                          </div>
                          <textarea
                            rows={2}
                            value={projDraft.description}
                            onChange={(e) =>
                              setProjDraft((p) => ({ ...p, description: e.target.value }))
                            }
                            placeholder="Description et impact"
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                          />
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingProjIdx(null)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                            >
                              <X className="w-3.5 h-3.5" />
                              Annuler
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...projects];
                                next[idx] = { ...projDraft };
                                onChange({ ...cv, projects: next });
                                setEditingProjIdx(null);
                                flashLocalSaved();
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-bold text-white min-h-[44px]"
                            >
                              <Check className="w-3.5 h-3.5 text-[#C9A24D]" />
                              Enregistrer
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-bold text-[#0F172A]">
                              {proj.title || 'Projet à compléter'}
                            </p>
                            <p className="text-xs text-[#64748B]">
                              {[proj.role, proj.period].filter(Boolean).join(' · ') ||
                                proj.description ||
                                'Détails à compléter'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setProjDraft({
                                  title: proj.title || '',
                                  role: proj.role || '',
                                  period: proj.period || '',
                                  description: proj.description || '',
                                });
                                setEditingProjIdx(idx);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                            >
                              <Pencil className="w-3.5 h-3.5 text-[#9A7420]" />
                              Modifier
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onChange({
                                  ...cv,
                                  projects: projects.filter((_, i) => i !== idx),
                                });
                                if (editingProjIdx === idx) setEditingProjIdx(null);
                                flashLocalSaved();
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 min-h-[44px]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Supprimer
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* 9. CENTRES D'INTÉRÊT */}
        <div>
          <SectionHeaderBar
            id="interests"
            icon={Heart}
            label="Centres d’intérêt"
            count={interests.length}
            stepHintIndex={8}
          />
          {openSection === 'interests' && (
            <div className="p-4 space-y-3">
              {editingSection === 'interests' ? (
                <>
                  <input
                    type="text"
                    value={interestsDraftText}
                    onChange={(e) => setInterestsDraftText(e.target.value)}
                    placeholder="Ex : Lecture, Sport, Bénévolat..."
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setInterestsDraftText(interests.join(', '));
                        setEditingSection(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                    >
                      <X className="w-3.5 h-3.5" />
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChange({
                          ...cv,
                          interests: splitListText(interestsDraftText),
                        });
                        setEditingSection(null);
                        flashLocalSaved();
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white min-h-[44px]"
                    >
                      <Check className="w-3.5 h-3.5 text-[#C9A24D]" />
                      Enregistrer
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="text-xs text-[#0F172A] flex-1 min-w-[200px]">
                    {interests.length > 0
                      ? interests.join(' · ')
                      : 'Aucun centre d’intérêt renseigné'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setInterestsDraftText(interests.join(', '));
                      setEditingSection('interests');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#0F172A] min-h-[44px]"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#9A7420]" />
                    Modifier
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
