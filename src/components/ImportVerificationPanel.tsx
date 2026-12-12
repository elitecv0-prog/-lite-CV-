import React, { useState } from 'react';
import { ArrowLeft, Check, Plus, Trash2 } from 'lucide-react';
import {
  LANGUAGE_LEVEL_OPTIONS,
  LANGUAGE_SUGGESTIONS,
  LanguageEntry,
  buildLanguageRowsFromCv,
  formatLanguageEntry,
} from '../lib/languageUtils';
import { normalizeCvFontSize } from '../lib/cvDensity';
import {
  deduplicateEducationAndCertifications,
  stripImportedBulletPrefix,
} from '../lib/cvContentRules';
import { CvFormatSelector } from './CvFormatSelector';
import { CvData } from '../types/cv';

const MissingBadge: React.FC<{ label?: string }> = ({ label = 'Non trouvé, à compléter' }) => (
  <span className="inline-flex items-center rounded-lg bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
    {label}
  </span>
);

function splitCommaOrLineList(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((s) => stripImportedBulletPrefix(s))
    .filter(Boolean);
}

function splitLineOnlyList(raw: string): string[] {
  return raw
    .split(/\n/)
    .map((s) => stripImportedBulletPrefix(s))
    .filter(Boolean);
}

interface ImportVerificationPanelProps {
  initialCv: CvData;
  sourceName: string;
  onBackToUpload: () => void;
  onConfirm: (validatedCv: CvData) => void;
}

export const ImportVerificationPanel: React.FC<ImportVerificationPanelProps> = ({
  initialCv,
  sourceName,
  onBackToUpload,
  onConfirm,
}) => {
  const [cv, setCv] = useState<CvData>(initialCv);
  const [skillsText, setSkillsText] = useState<string>(initialCv.skills.join(', '));
  const [certsText, setCertsText] = useState<string>(initialCv.certifications.join('\n'));
  const [interestsText, setInterestsText] = useState<string>((initialCv.interests || []).join(', '));
  const [languageRows, setLanguageRows] = useState<LanguageEntry[]>(() => {
    const rows = buildLanguageRowsFromCv(initialCv.languages);
    return initialCv.languages.length > 0 ? rows : [];
  });

  const handleConfirm = () => {
    const cleanSkills = splitCommaOrLineList(skillsText);
    const cleanSkillSet = new Set(cleanSkills.map((s) => s.toLowerCase()));
    const preservedSkillLevels = Array.isArray(cv.skillLevels)
      ? cv.skillLevels.filter((sl) => cleanSkillSet.has((sl.name || '').trim().toLowerCase()))
      : [];

    const cleanLanguages = languageRows
      .map((row) => formatLanguageEntry(row))
      .filter(Boolean);

    const cleanCerts = splitLineOnlyList(certsText);
    const cleanInterests = splitCommaOrLineList(interestsText);

    const cleanExperiences = (cv.experiences || [])
      .map((e) => ({
        role: e.role.trim(),
        company: e.company.trim(),
        period: e.period.trim(),
        location: e.location.trim(),
        highlights: (e.highlights || []).map((h) => stripImportedBulletPrefix(h)).filter(Boolean),
      }))
      .filter((e) => e.role || e.company || e.period || e.location || e.highlights.length > 0);

    const cleanEducation = (cv.education || [])
      .map((ed) => ({
        degree: ed.degree.trim(),
        school: ed.school.trim(),
        period: ed.period.trim(),
        details: ed.details.trim(),
      }))
      .filter((ed) => ed.degree || ed.school || ed.period || ed.details);

    const cleanProjects = (cv.projects || [])
      .map((p) => ({
        title: p.title.trim(),
        role: p.role.trim(),
        period: p.period.trim(),
        description: p.description.trim(),
      }))
      .filter((p) => p.title || p.role || p.period || p.description);

    const validatedCv: CvData = deduplicateEducationAndCertifications(
      {
        fullName: cv.fullName.trim(),
        headline: cv.headline.trim(),
        email: cv.email.trim(),
        phone: cv.phone.trim(),
        location: cv.location.trim(),
        website: cv.website.trim(),
        fontFamily: cv.fontFamily || 'sans',
        fontSize: normalizeCvFontSize(cv.fontSize, cv),
        ...(cv.cvFormat ? { cvFormat: cv.cvFormat } : {}),
        ...(cv.cvLanguage ? { cvLanguage: cv.cvLanguage } : {}),
        ...(cv.internationalZone ? { internationalZone: cv.internationalZone } : {}),
        ...(cv.pageFormat ? { pageFormat: cv.pageFormat } : {}),
        summary: cv.summary.trim(),
        experiences: cleanExperiences,
        education: cleanEducation,
        skills: cleanSkills,
        ...(preservedSkillLevels.length > 0 ? { skillLevels: preservedSkillLevels } : {}),
        qualities: (cv.qualities || []).map((q) => q.trim()).filter(Boolean),
        languages: cleanLanguages,
        certifications: cleanCerts,
        projects: cleanProjects,
        interests: cleanInterests,
      },
      { classifyShortCourses: true }
    );

    onConfirm(validatedCv);
  };

  const personalFields: {
    key: 'fullName' | 'headline' | 'email' | 'phone' | 'location' | 'website';
    label: string;
    type?: string;
  }[] = [
    { key: 'fullName', label: 'Nom complet' },
    { key: 'headline', label: 'Poste visé / Titre' },
    { key: 'email', label: 'E-mail', type: 'email' },
    { key: 'phone', label: 'Téléphone', type: 'tel' },
    { key: 'location', label: 'Ville / Pays' },
    { key: 'website', label: 'LinkedIn / Site web' },
  ];

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Scrollable Verification Form */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-4 space-y-5">
        <div className="rounded-xl border border-[#C9A24D]/45 bg-[#C9A24D]/8 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#0F172A]">
          <span>
            Document lu : <strong className="font-semibold">{sourceName}</strong>
          </span>
          <span className="text-[#64748B]">
            Aucune donnée d’exemple ajoutée · Modifiez librement avant validation.
          </span>
        </div>

        <CvFormatSelector cv={cv} onChange={setCv} />

        {/* 1. INFORMATIONS PERSONNELLES */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-sm font-bold text-[#0F172A] font-display">
            Informations personnelles
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {personalFields.map(({ key, label, type = 'text' }) => {
              const value = cv[key] || '';
              const isMissing = !value.trim();
              return (
                <div key={key}>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                    <label className="text-xs font-semibold text-[#0F172A]">{label}</label>
                    {isMissing && <MissingBadge />}
                  </div>
                  <input
                    type={type}
                    value={value}
                    onChange={(e) => setCv((prev) => ({ ...prev, [key]: e.target.value }))}
                    placeholder="Non trouvé, à compléter"
                    className={`w-full rounded-xl border px-3 py-2 text-sm text-[#0F172A] placeholder:text-amber-700/75 focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200 ${
                      isMissing
                        ? 'border-amber-200 bg-amber-50/35'
                        : 'border-slate-200 bg-[#F8FAFC]'
                    }`}
                  />
                </div>
              );
            })}
          </div>
        </section>

        {/* 2. PROFIL PROFESSIONNEL */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0F172A] font-display">
              Profil professionnel
            </h3>
            {!cv.summary.trim() && <MissingBadge />}
          </div>
          <textarea
            rows={3}
            value={cv.summary}
            onChange={(e) => setCv((prev) => ({ ...prev, summary: e.target.value }))}
            placeholder="Non trouvé, à compléter"
            className={`w-full rounded-xl border px-3 py-2 text-sm text-[#0F172A] placeholder:text-amber-700/75 focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none leading-relaxed transition-all duration-200 ${
              !cv.summary.trim()
                ? 'border-amber-200 bg-amber-50/35'
                : 'border-slate-200 bg-[#F8FAFC]'
            }`}
          />
        </section>

        {/* 3. EXPÉRIENCES PROFESSIONNELLES */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#0F172A] font-display">
                Expériences professionnelles ({cv.experiences.length})
              </h3>
              {cv.experiences.length === 0 && <MissingBadge />}
            </div>
            <button
              type="button"
              onClick={() =>
                setCv((prev) => ({
                  ...prev,
                  experiences: [
                    ...prev.experiences,
                    { role: '', company: '', period: '', location: '', highlights: [] },
                  ],
                }))
              }
              className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/14 border border-[#C9A24D]/55 px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/24 transition-all duration-200"
            >
              <Plus className="w-3.5 h-3.5 text-[#9A7420]" />
              Ajouter une expérience
            </button>
          </div>

          {cv.experiences.length === 0 ? (
            <p className="text-xs text-amber-800 bg-amber-50/50 border border-dashed border-amber-200 rounded-xl p-3 text-center">
              Aucune expérience détectée dans ce document — Non trouvé, à compléter.
            </p>
          ) : (
            <div className="space-y-3">
              {cv.experiences.map((exp, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#64748B]">
                      Expérience #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCv((prev) => ({
                          ...prev,
                          experiences: prev.experiences.filter((_, i) => i !== idx),
                        }))
                      }
                      className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer
                    </button>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-[11px] font-semibold text-[#64748B]">Poste</label>
                      {!exp.role.trim() && <MissingBadge />}
                    </div>
                    <input
                      type="text"
                      value={exp.role}
                      onChange={(e) => {
                        const next = [...cv.experiences];
                        next[idx] = { ...exp, role: e.target.value };
                        setCv((prev) => ({ ...prev, experiences: next }));
                      }}
                      placeholder="Non trouvé, à compléter"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-[#0F172A] placeholder:text-amber-700/75 focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-[11px] font-semibold text-[#64748B]">Entreprise</label>
                        {!exp.company.trim() && <MissingBadge label="Non trouvé" />}
                      </div>
                      <input
                        type="text"
                        value={exp.company}
                        onChange={(e) => {
                          const next = [...cv.experiences];
                          next[idx] = { ...exp, company: e.target.value };
                          setCv((prev) => ({ ...prev, experiences: next }));
                        }}
                        placeholder="Non trouvé, à compléter"
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#0F172A] placeholder:text-amber-700/75 focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-[11px] font-semibold text-[#64748B]">Période</label>
                        {!exp.period.trim() && <MissingBadge label="Non trouvé" />}
                      </div>
                      <input
                        type="text"
                        value={exp.period}
                        onChange={(e) => {
                          const next = [...cv.experiences];
                          next[idx] = { ...exp, period: e.target.value };
                          setCv((prev) => ({ ...prev, experiences: next }));
                        }}
                        placeholder="Non trouvé, à compléter"
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#0F172A] placeholder:text-amber-700/75 focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                        Lieu
                      </label>
                      <input
                        type="text"
                        value={exp.location}
                        onChange={(e) => {
                          const next = [...cv.experiences];
                          next[idx] = { ...exp, location: e.target.value };
                          setCv((prev) => ({ ...prev, experiences: next }));
                        }}
                        placeholder="Non trouvé, à compléter"
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#0F172A] placeholder:text-amber-700/75 focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="text-[11px] font-semibold text-[#64748B]">
                        Missions & réalisations (une ligne par point)
                      </label>
                      {exp.highlights.filter((h) => h.trim()).length === 0 && (
                        <MissingBadge label="Non trouvé" />
                      )}
                    </div>
                    <textarea
                      rows={3}
                      value={exp.highlights.join('\n')}
                      onChange={(e) => {
                        const next = [...cv.experiences];
                        next[idx] = { ...exp, highlights: e.target.value.split('\n') };
                        setCv((prev) => ({ ...prev, experiences: next }));
                      }}
                      placeholder="Non trouvé, à compléter"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A] placeholder:text-amber-700/75 leading-relaxed focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. FORMATIONS ET DIPLÔMES */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#0F172A] font-display">
                Formations et diplômes ({cv.education.length})
              </h3>
              {cv.education.length === 0 && <MissingBadge />}
            </div>
            <button
              type="button"
              onClick={() =>
                setCv((prev) => ({
                  ...prev,
                  education: [
                    ...prev.education,
                    { degree: '', school: '', period: '', details: '' },
                  ],
                }))
              }
              className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/14 border border-[#C9A24D]/55 px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/24 transition-all duration-200"
            >
              <Plus className="w-3.5 h-3.5 text-[#9A7420]" />
              Ajouter une formation
            </button>
          </div>

          {cv.education.length === 0 ? (
            <p className="text-xs text-amber-800 bg-amber-50/50 border border-dashed border-amber-200 rounded-xl p-3 text-center">
              Aucune formation détectée dans ce document — Non trouvé, à compléter.
            </p>
          ) : (
            <div className="space-y-3">
              {cv.education.map((edu, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#64748B]">
                      Formation #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCv((prev) => ({
                          ...prev,
                          education: prev.education.filter((_, i) => i !== idx),
                        }))
                      }
                      className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer
                    </button>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="text-[11px] font-semibold text-[#64748B]">Diplôme</label>
                      {!edu.degree.trim() && <MissingBadge />}
                    </div>
                    <input
                      type="text"
                      value={edu.degree}
                      onChange={(e) => {
                        const next = [...cv.education];
                        next[idx] = { ...edu, degree: e.target.value };
                        setCv((prev) => ({ ...prev, education: next }));
                      }}
                      placeholder="Non trouvé, à compléter"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-[#0F172A] placeholder:text-amber-700/75 focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-[11px] font-semibold text-[#64748B]">
                          École / Université
                        </label>
                        {!edu.school.trim() && <MissingBadge label="Non trouvé" />}
                      </div>
                      <input
                        type="text"
                        value={edu.school}
                        onChange={(e) => {
                          const next = [...cv.education];
                          next[idx] = { ...edu, school: e.target.value };
                          setCv((prev) => ({ ...prev, education: next }));
                        }}
                        placeholder="Non trouvé, à compléter"
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#0F172A] placeholder:text-amber-700/75 focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-[11px] font-semibold text-[#64748B]">
                          Année / Période
                        </label>
                        {!edu.period.trim() && <MissingBadge label="Non trouvé" />}
                      </div>
                      <input
                        type="text"
                        value={edu.period}
                        onChange={(e) => {
                          const next = [...cv.education];
                          next[idx] = { ...edu, period: e.target.value };
                          setCv((prev) => ({ ...prev, education: next }));
                        }}
                        placeholder="Non trouvé, à compléter"
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#0F172A] placeholder:text-amber-700/75 focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                      />
                    </div>
                  </div>

                  <input
                    type="text"
                    value={edu.details}
                    onChange={(e) => {
                      const next = [...cv.education];
                      next[idx] = { ...edu, details: e.target.value };
                      setCv((prev) => ({ ...prev, education: next }));
                    }}
                    placeholder="Mention ou spécialité (facultatif)"
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#0F172A] placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 5. COMPÉTENCES */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0F172A] font-display">
              Compétences (séparées par des virgules)
            </h3>
            {splitCommaOrLineList(skillsText).length === 0 && <MissingBadge />}
          </div>
          <textarea
            rows={2}
            value={skillsText}
            onChange={(e) => setSkillsText(e.target.value)}
            placeholder="Non trouvé, à compléter"
            className={`w-full rounded-xl border px-3 py-2 text-xs sm:text-sm text-[#0F172A] placeholder:text-amber-700/75 focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200 ${
              splitCommaOrLineList(skillsText).length === 0
                ? 'border-amber-200 bg-amber-50/35'
                : 'border-slate-200 bg-[#F8FAFC]'
            }`}
          />
        </section>

        {/* 6. LANGUES */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#0F172A] font-display">
                Langues ({languageRows.filter((r) => r.name.trim()).length})
              </h3>
              {languageRows.filter((r) => r.name.trim()).length === 0 && <MissingBadge />}
            </div>
            <button
              type="button"
              onClick={() => setLanguageRows((prev) => [...prev, { name: '', level: '' }])}
              className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/14 border border-[#C9A24D]/55 px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/24 transition-all duration-200"
            >
              <Plus className="w-3.5 h-3.5 text-[#9A7420]" />
              Ajouter une langue
            </button>
          </div>

          <datalist id="verify-language-suggestions">
            {LANGUAGE_SUGGESTIONS.map((lang) => (
              <option key={lang} value={lang} />
            ))}
          </datalist>

          {languageRows.length === 0 ? (
            <p className="text-xs text-amber-800 bg-amber-50/50 border border-dashed border-amber-200 rounded-xl p-3 text-center">
              Aucune langue détectée dans ce document — Non trouvé, à compléter.
            </p>
          ) : (
            <div className="space-y-2">
              {languageRows.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-2.5"
                >
                  <div className="sm:col-span-6">
                    <input
                      type="text"
                      list="verify-language-suggestions"
                      value={row.name}
                      onChange={(e) => {
                        const next = [...languageRows];
                        next[idx] = { ...row, name: e.target.value };
                        setLanguageRows(next);
                      }}
                      placeholder="Langue (ex : Français, Anglais)"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-[#0F172A] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <select
                      value={row.level}
                      onChange={(e) => {
                        const next = [...languageRows];
                        next[idx] = { ...row, level: e.target.value };
                        setLanguageRows(next);
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-[#0F172A] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                    >
                      <option value="">Non précisé dans le CV</option>
                      {LANGUAGE_LEVEL_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.value}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setLanguageRows((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Supprimer la langue ${idx + 1}`}
                      className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 p-2"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 7. CERTIFICATIONS */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0F172A] font-display">
              Certifications (une par ligne)
            </h3>
            {splitLineOnlyList(certsText).length === 0 && <MissingBadge />}
          </div>
          <textarea
            rows={3}
            value={certsText}
            onChange={(e) => setCertsText(e.target.value)}
            placeholder="Non trouvé, à compléter"
            className={`w-full rounded-xl border px-3 py-2 text-xs sm:text-sm text-[#0F172A] placeholder:text-amber-700/75 focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200 ${
              splitLineOnlyList(certsText).length === 0
                ? 'border-amber-200 bg-amber-50/35'
                : 'border-slate-200 bg-[#F8FAFC]'
            }`}
          />
        </section>

        {/* OPTIONAL EXTRACTED PROJECTS OR INTERESTS */}
        {((cv.projects && cv.projects.length > 0) || splitCommaOrLineList(interestsText).length > 0) && (
          <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-bold text-[#0F172A] font-display">
              Autres éléments extraits du CV
            </h3>
            {cv.projects && cv.projects.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#64748B]">
                  Projets & réalisations ({cv.projects.length})
                </p>
                {cv.projects.map((proj, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={proj.title}
                        onChange={(e) => {
                          const next = [...(cv.projects || [])];
                          next[idx] = { ...proj, title: e.target.value };
                          setCv((prev) => ({ ...prev, projects: next }));
                        }}
                        placeholder="Titre du projet"
                        className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F172A]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCv((prev) => ({
                            ...prev,
                            projects: (prev.projects || []).filter((_, i) => i !== idx),
                          }))
                        }
                        className="text-rose-600 p-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={proj.description}
                      onChange={(e) => {
                        const next = [...(cv.projects || [])];
                        next[idx] = { ...proj, description: e.target.value };
                        setCv((prev) => ({ ...prev, projects: next }));
                      }}
                      placeholder="Description"
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#0F172A]"
                    />
                  </div>
                ))}
              </div>
            )}

            {splitCommaOrLineList(interestsText).length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[#64748B] mb-1">
                  Centres d’intérêt
                </label>
                <input
                  type="text"
                  value={interestsText}
                  onChange={(e) => setInterestsText(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
                />
              </div>
            )}
          </section>
        )}
      </div>

      {/* Sticky Footer */}
      <div className="border-t border-slate-200 bg-[#F8FAFC] px-5 sm:px-7 py-3.5 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onBackToUpload}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#0F172A] shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Importer un autre fichier
        </button>

        <button
          type="button"
          onClick={handleConfirm}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-6 py-2.5 text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[46px]"
        >
          <Check className="w-4 h-4" />
          Valider et voir mon CV
        </button>
      </div>
    </div>
  );
};
