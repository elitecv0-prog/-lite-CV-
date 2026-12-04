import React from 'react';
import type { CoverLetterFormData, CoverLetterLayout, CvFontFamily } from '../types/cv';

export const COVER_LETTER_TEMPLATES: {
  id: CoverLetterLayout;
  name: string;
  tag: string;
  description: string;
}[] = [
  {
    id: 'classic',
    name: 'Classique Paris',
    tag: 'Sobriété',
    description: 'Présentation française traditionnelle claire et équilibrée.',
  },
  {
    id: 'modern-header',
    name: 'En-tête Moderne',
    tag: 'Structuré',
    description: 'Bandeau supérieur affirmé aux couleurs de votre choix.',
  },
  {
    id: 'sidebar-accent',
    name: 'Colonne Latérale',
    tag: '2 colonnes',
    description: 'Barre latérale dédiée à vos coordonnées et au poste visé.',
  },
  {
    id: 'executive-framed',
    name: 'Cadre Exécutif',
    tag: 'Premium',
    description: 'Papier à en-tête encadré pour profils cadres et direction.',
  },
];

interface CoverLetterRendererProps {
  formData: CoverLetterFormData;
  layout: CoverLetterLayout;
  accentColor: string;
  fontFamily: CvFontFamily;
  showWatermark?: boolean;
}

function resolveFontClass(fontFamily: CvFontFamily): string {
  if (fontFamily === 'serif') return 'font-serif';
  if (fontFamily === 'display') return 'font-sans tracking-tight';
  return 'font-sans';
}

export const CoverLetterRenderer: React.FC<CoverLetterRendererProps> = ({
  formData,
  layout,
  accentColor,
  fontFamily,
  showWatermark = true,
}) => {
  const safeAccent = accentColor || '#0F172A';
  const fontClass = resolveFontClass(fontFamily);
  const fullName = formData.fullName?.trim() || 'Votre Nom & Prénom';
  const targetJob = formData.targetJobTitle?.trim() || 'Poste visé';
  const company = formData.companyName?.trim();
  const recipientName = formData.recipientName?.trim();
  const recipientRole = formData.recipientRole?.trim();
  const contacts = [formData.phone, formData.email, formData.location].filter(Boolean);
  const dateLine =
    formData.location && formData.letterDate
      ? `${formData.location}, le ${formData.letterDate}`
      : formData.letterDate || '';
  const paragraphs =
    Array.isArray(formData.bodyParagraphs) && formData.bodyParagraphs.length > 0
      ? formData.bodyParagraphs.filter((p) => p.trim().length > 0)
      : ["Rédigez ici le contenu de votre lettre de motivation."];

  const watermarkOverlay = showWatermark ? (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden select-none"
    >
      <div className="grid h-full w-full grid-cols-3 grid-rows-4 place-items-center -rotate-24 opacity-[0.11]">
        {Array.from({ length: 12 }).map((_, idx) => (
          <div
            key={idx}
            className="flex flex-col items-center justify-center text-[#0F172A] font-bold tracking-[0.22em] text-2xl uppercase"
          >
            <span>ELITE CV</span>
            <span className="text-[10px] tracking-[0.16em] font-semibold mt-0.5">APERÇU</span>
          </div>
        ))}
      </div>
    </div>
  ) : null;

  const recipientBlock = (
    <div className="text-right text-[13px] leading-relaxed text-[#334155]">
      <div className="font-semibold text-[#0F172A]">
        {recipientName
          ? `À l'attention de ${recipientName}`
          : "À l'attention du Service Recrutement"}
      </div>
      {recipientRole && <div className="text-[#475569]">{recipientRole}</div>}
      {company && (
        <div className="font-semibold mt-0.5" style={{ color: safeAccent }}>
          {company}
        </div>
      )}
    </div>
  );

  const letterBodyBlock = (
    <>
      {dateLine && (
        <div className="text-right text-[13px] italic text-[#475569] mb-6">{dateLine}</div>
      )}

      <div
        className="text-[14px] font-bold mb-6 pb-2 border-b border-[#E2E8F0]"
        style={{ color: safeAccent }}
      >
        {formData.subjectLine?.trim() || `Objet : Candidature au poste de ${targetJob}`}
      </div>

      <div className="text-[13.5px] font-medium text-[#0F172A] mb-5">
        {formData.salutation?.trim() || 'Madame, Monsieur,'}
      </div>

      <div className="space-y-4 text-[13.5px] leading-[1.72] text-[#1E293B] text-justify">
        {paragraphs.map((para, index) => (
          <p key={index}>{para}</p>
        ))}
      </div>

      <div className="mt-6 text-[13.5px] leading-[1.7] text-[#1E293B]">
        {formData.closingFormula?.trim() ||
          "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées."}
      </div>

      <div className="mt-10 text-right">
        <div className="text-[15px] font-bold" style={{ color: safeAccent }}>
          {fullName}
        </div>
        {formData.phone && <div className="text-[12px] text-[#64748B] mt-0.5">{formData.phone}</div>}
      </div>
    </>
  );

  return (
    <div
      data-letter-page="true"
      className={`relative w-[794px] h-[1123px] bg-white text-[#0F172A] overflow-hidden box-border ${fontClass}`}
    >
      {watermarkOverlay}

      {layout === 'modern-header' && (
        <div className="flex flex-col h-full">
          <div className="px-14 py-10 text-white" style={{ backgroundColor: safeAccent }}>
            <h1 className="text-[28px] font-bold tracking-tight">{fullName}</h1>
            <p className="text-[14px] opacity-90 mt-1 font-medium">{targetJob}</p>
            {contacts.length > 0 && (
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] opacity-90 mt-4 pt-3 border-t border-white/20">
                {contacts.map((c, idx) => (
                  <span key={idx}>{c}</span>
                ))}
              </div>
            )}
          </div>
          <div className="px-14 py-10 flex-1 flex flex-col">
            <div className="mb-8">{recipientBlock}</div>
            {letterBodyBlock}
          </div>
        </div>
      )}

      {layout === 'sidebar-accent' && (
        <div className="flex h-full">
          <aside
            className="w-[235px] shrink-0 text-white px-7 py-12 flex flex-col justify-between"
            style={{ backgroundColor: safeAccent }}
          >
            <div>
              <h1 className="text-[22px] font-bold leading-snug">{fullName}</h1>
              <p className="text-[13px] opacity-90 mt-1.5 font-medium">{targetJob}</p>

              <div className="mt-8 pt-6 border-t border-white/20">
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] opacity-75 mb-3">
                  Coordonnées
                </div>
                <div className="space-y-2 text-[12px] leading-snug opacity-95 break-words">
                  {contacts.length > 0 ? (
                    contacts.map((c, idx) => <div key={idx}>{c}</div>)
                  ) : (
                    <div className="opacity-70">À compléter</div>
                  )}
                </div>
              </div>

              {(company || recipientName) && (
                <div className="mt-8 pt-6 border-t border-white/20">
                  <div className="text-[10px] font-bold uppercase tracking-[0.16em] opacity-75 mb-3">
                    Destinataire
                  </div>
                  {company && <div className="text-[13px] font-bold">{company}</div>}
                  {recipientName && <div className="text-[12px] opacity-90 mt-1">{recipientName}</div>}
                  {recipientRole && <div className="text-[11px] opacity-80">{recipientRole}</div>}
                </div>
              )}
            </div>

            <div className="text-[11px] opacity-70 pt-6 border-t border-white/15">
              Candidature professionnelle
            </div>
          </aside>

          <main className="flex-1 px-11 py-12 flex flex-col justify-start">
            {letterBodyBlock}
          </main>
        </div>
      )}

      {layout === 'executive-framed' && (
        <div className="h-full p-8 box-border">
          <div
            className="h-full border-2 px-12 py-11 flex flex-col box-border"
            style={{ borderColor: safeAccent }}
          >
            <div className="text-center pb-6 mb-7 border-b-2" style={{ borderColor: safeAccent }}>
              <h1
                className="text-[26px] font-bold tracking-wide uppercase"
                style={{ color: safeAccent }}
              >
                {fullName}
              </h1>
              <p className="text-[13px] font-medium text-[#475569] mt-1">{targetJob}</p>
              {contacts.length > 0 && (
                <div className="text-[12px] text-[#64748B] mt-2">
                  {contacts.join('   •   ')}
                </div>
              )}
            </div>
            <div className="mb-6">{recipientBlock}</div>
            {letterBodyBlock}
          </div>
        </div>
      )}

      {layout === 'classic' && (
        <div className="px-14 py-12 h-full flex flex-col">
          <div className="flex items-start justify-between gap-6 pb-6 mb-8 border-b-2" style={{ borderColor: safeAccent }}>
            <div>
              <h1 className="text-[24px] font-bold" style={{ color: safeAccent }}>
                {fullName}
              </h1>
              <p className="text-[13px] font-semibold text-[#475569] mt-0.5">{targetJob}</p>
              <div className="mt-2 space-y-0.5 text-[12px] text-[#475569]">
                {formData.phone && <div>{formData.phone}</div>}
                {formData.email && <div>{formData.email}</div>}
                {formData.location && <div>{formData.location}</div>}
              </div>
            </div>
            {recipientBlock}
          </div>
          {letterBodyBlock}
        </div>
      )}
    </div>
  );
};
