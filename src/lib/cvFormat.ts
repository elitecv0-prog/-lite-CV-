import type {
  CvData,
  CvFormat,
  CvLanguage,
  CvPageFormat,
  CvTemplate,
  InternationalZone,
} from '../types/cv.ts';
import { resolveEffectiveHeadingLanguage } from './cvContentRules.ts';

export const CV_FORMAT_PHOTO_NOTICE =
  "Les CV pour le Canada et les pays anglophones n'incluent généralement pas de photo.";

export interface NormalizedCvFormat {
  cvFormat: CvFormat;
  cvLanguage: CvLanguage;
  headingLanguage: CvLanguage;
  internationalZone: InternationalZone;
  pageFormat: CvPageFormat;
  isNorthAmericaOrEn: boolean;
  hidePhoto: boolean;
  hideSkillBars: boolean;
  pageDimensionsPx: { width: number; height: number };
  docxPageSizeDxa: { width: number; height: number };
}

export function normalizeCvFormat(cv?: Partial<CvData> | null): NormalizedCvFormat {
  const rawFormat = cv?.cvFormat;
  const cvFormat: CvFormat =
    rawFormat === 'canada' || rawFormat === 'international_en' ? rawFormat : 'fr_afrique';

  const internationalZone: InternationalZone =
    cv?.internationalZone === 'usa' ? 'usa' : 'uk_europe';

  let cvLanguage: CvLanguage = 'fr';
  if (cvFormat === 'international_en') {
    cvLanguage = 'en';
  } else if (cvFormat === 'canada') {
    cvLanguage = cv?.cvLanguage === 'fr' ? 'fr' : 'en';
  } else {
    cvLanguage = 'fr';
  }

  let pageFormat: CvPageFormat = 'a4';
  if (cvFormat === 'canada') {
    pageFormat = 'letter';
  } else if (cvFormat === 'international_en') {
    pageFormat = internationalZone === 'usa' ? 'letter' : 'a4';
  } else {
    pageFormat = 'a4';
  }

  const isNorthAmericaOrEn = cvFormat === 'canada' || cvFormat === 'international_en';
  const headingLanguage = resolveEffectiveHeadingLanguage(cv);

  return {
    cvFormat,
    cvLanguage,
    headingLanguage,
    internationalZone,
    pageFormat,
    isNorthAmericaOrEn,
    hidePhoto: isNorthAmericaOrEn,
    hideSkillBars: isNorthAmericaOrEn,
    pageDimensionsPx:
      pageFormat === 'letter' ? { width: 816, height: 1056 } : { width: 794, height: 1123 },
    docxPageSizeDxa:
      pageFormat === 'letter' ? { width: 12240, height: 15840 } : { width: 11906, height: 16838 },
  };
}

export interface CvSectionHeadings {
  contact: string;
  summary: string;
  experience: string;
  experienceCont: string;
  education: string;
  educationCont: string;
  skills: string;
  languages: string;
  qualities: string;
  certifications: string;
  projects: string;
  projectsCont: string;
  interests: string;
  emptyFullName: string;
  emptyHeadline: string;
  multiPageNotice: (pageCount: number, pageFormat: CvPageFormat) => string;
}

export function getCvSectionHeadings(cv?: Partial<CvData> | null): CvSectionHeadings {
  const meta = normalizeCvFormat(cv);
  if (meta.headingLanguage === 'en') {
    return {
      contact: 'Contact',
      summary: 'Professional Summary',
      experience: 'Work Experience',
      experienceCont: 'Work Experience (cont.)',
      education: 'Education',
      educationCont: 'Education (cont.)',
      skills: 'Skills',
      languages: 'Languages',
      qualities: 'Core Strengths',
      certifications: 'Certifications',
      projects: 'Projects',
      projectsCont: 'Projects (cont.)',
      interests: 'Interests',
      emptyFullName: 'Your Full Name',
      emptyHeadline: 'Target Job Title',
      multiPageNotice: (pageCount, pageFormat) =>
        `Your resume spans ${pageCount} ${pageFormat === 'letter' ? 'Letter' : 'A4'} pages cleanly with no split sections.`,
    };
  }
  if (meta.cvFormat === 'canada') {
    return {
      contact: 'Coordonnées',
      summary: 'Profil professionnel',
      experience: 'Expérience professionnelle',
      experienceCont: 'Expérience professionnelle (suite)',
      education: 'Formation',
      educationCont: 'Formation (suite)',
      skills: 'Compétences',
      languages: 'Langues',
      qualities: 'Qualités clés',
      certifications: 'Certifications',
      projects: 'Projets',
      projectsCont: 'Projets (suite)',
      interests: 'Intérêts',
      emptyFullName: 'Votre Nom Complet',
      emptyHeadline: 'Poste visé',
      multiPageNotice: (pageCount) =>
        `Votre CV tient proprement sur ${pageCount} pages Letter sans couper de rubrique.`,
    };
  }
  return {
    contact: 'Coordonnées',
    summary: 'Profil professionnel',
    experience: 'Expériences professionnelles',
    experienceCont: 'Expériences professionnelles (suite)',
    education: 'Formation',
    educationCont: 'Formation (suite)',
    skills: 'Compétences',
    languages: 'Langues',
    qualities: 'Qualités',
    certifications: 'Certifications',
    projects: 'Projets clés & réalisations',
    projectsCont: 'Projets clés & réalisations (suite)',
    interests: 'Centres d’intérêt',
    emptyFullName: 'Votre Nom Complet',
    emptyHeadline: 'Intitulé du poste visé',
    multiPageNotice: (pageCount, pageFormat) =>
      `Votre CV tient proprement sur ${pageCount} pages ${pageFormat === 'letter' ? 'Letter' : 'A4'} sans couper de rubrique.`,
  };
}

const FR_MONTH_TO_EN: [RegExp, string][] = [
  [/\bjanvier\b|\bjanv\.?/gi, 'Jan'],
  [/\bf[eé]vrier\b|\bf[eé]vr\.?/gi, 'Feb'],
  [/\bmars\b|\bmar\.?/gi, 'Mar'],
  [/\bavril\b|\bavr\.?/gi, 'Apr'],
  [/\bmai\b/gi, 'May'],
  [/\bjuin\b/gi, 'Jun'],
  [/\bjuillet\b|\bjuil\.?/gi, 'Jul'],
  [/\bao[uû]t\b/gi, 'Aug'],
  [/\bseptembre\b|\bsept\.?/gi, 'Sep'],
  [/\boctobre\b|\boct\.?/gi, 'Oct'],
  [/\bnovembre\b|\bnov\.?/gi, 'Nov'],
  [/\bd[eé]cembre\b|\bd[eé]c\.?/gi, 'Dec'],
];

const EN_MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const EN_MONTH_TO_SHORT: [RegExp, string][] = [
  [/\bjanuary\b|\bjan\.?/gi, 'Jan'],
  [/\bfebruary\b|\bfeb\.?/gi, 'Feb'],
  [/\bmarch\b|\bmar\.?/gi, 'Mar'],
  [/\bapril\b|\bapr\.?/gi, 'Apr'],
  [/\bmay\b/gi, 'May'],
  [/\bjune\b|\bjun\.?/gi, 'Jun'],
  [/\bjuly\b|\bjul\.?/gi, 'Jul'],
  [/\baugust\b|\baug\.?/gi, 'Aug'],
  [/\bseptember\b|\bsept\.?|\bsep\.?/gi, 'Sep'],
  [/\boctober\b|\boct\.?/gi, 'Oct'],
  [/\bnovember\b|\bnov\.?/gi, 'Nov'],
  [/\bdecember\b|\bdec\.?/gi, 'Dec'],
];

const ALL_MONTH_NAMES_SRC =
  '(?:janvier|janv\\.?|f[eé]vrier|f[eé]vr\\.?|mars|avril|avr\\.?|mai|juin|juillet|juil\\.?|ao[uû]t|septembre|sept\\.?|octobre|oct\\.?|novembre|nov\\.?|d[eé]cembre|d[eé]c\\.?|january|jan\\.?|february|feb\\.?|march|mar\\.?|april|apr\\.?|may|june|jun\\.?|july|jul\\.?|august|aug\\.?|september|sep\\.?|october|oct\\.?|november|nov\\.?|december|dec\\.?)';

const FR_CA_MONTH_SHORT = [
  'Janv.',
  'Févr.',
  'Mars',
  'Avr.',
  'Mai',
  'Juin',
  'Juil.',
  'Août',
  'Sept.',
  'Oct.',
  'Nov.',
  'Déc.',
];

const FR_MONTH_TO_CA_FR: [RegExp, string][] = [
  [/\bjanvier\b|\bjanv\.?/gi, 'Janv.'],
  [/\bf[eé]vrier\b|\bf[eé]vr\.?/gi, 'Févr.'],
  [/\bmars\b/gi, 'Mars'],
  [/\bavril\b|\bavr\.?/gi, 'Avr.'],
  [/\bmai\b/gi, 'Mai'],
  [/\bjuin\b/gi, 'Juin'],
  [/\bjuillet\b|\bjuil\.?/gi, 'Juil.'],
  [/\bao[uû]t\b/gi, 'Août'],
  [/\bseptembre\b|\bsept\.?/gi, 'Sept.'],
  [/\boctobre\b|\boct\.?/gi, 'Oct.'],
  [/\bnovembre\b|\bnov\.?/gi, 'Nov.'],
  [/\bd[eé]cembre\b|\bd[eé]c\.?/gi, 'Déc.'],
];

export function formatCvPeriodForFormat(period: string, cv?: Partial<CvData> | null): string {
  const raw = String(period || '').trim();
  if (!raw) return '';
  const meta = normalizeCvFormat(cv);
  if (meta.cvFormat === 'fr_afrique') return raw;
  if (meta.headingLanguage === 'fr' && meta.cvFormat === 'international_en') return raw;

  let formatted = raw;
  if (meta.headingLanguage === 'en') {
    // 1. Strip leading "De " / "From " only when introducing a range ("De Oct 2022 à ...")
    formatted = formatted.replace(/^\s*(?:de|from)\s+(?=.+?\s+(?:[àa]|au|to|[-–—])\s+)/i, '');

    // 2. Strip day from ISO dates: YYYY-MM-DD or YYYY/MM/DD -> Mon YYYY
    formatted = formatted.replace(/\b((?:19|20)\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/g, (m, yyyy, mm, dd) => {
      const mNum = Number(mm);
      const dNum = Number(dd);
      if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
        return `${EN_MONTH_SHORT[mNum - 1]} ${yyyy}`;
      }
      return m;
    });

    // 3. Strip day from DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY -> Mon YYYY (without ever altering month/year)
    formatted = formatted.replace(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.]((?:19|20)\d{2})\b/g, (m, p1, p2, yyyy) => {
      const n1 = Number(p1);
      const n2 = Number(p2);
      if (n2 >= 1 && n2 <= 12 && n1 >= 1 && n1 <= 31) {
        return `${EN_MONTH_SHORT[n2 - 1]} ${yyyy}`;
      }
      if (n1 >= 1 && n1 <= 12 && n2 > 12 && n2 <= 31) {
        return `${EN_MONTH_SHORT[n1 - 1]} ${yyyy}`;
      }
      return m;
    });

    // 4. Convert MM/YYYY or MM-YYYY -> Mon YYYY
    formatted = formatted.replace(/\b(\d{1,2})[\/.](\d{4})\b/g, (_m, mm, yyyy) => {
      const idx = Number(mm) - 1;
      if (idx >= 0 && idx < 12) return `${EN_MONTH_SHORT[idx]} ${yyyy}`;
      return `${mm}/${yyyy}`;
    });

    // 5. Strip day from "15 octobre 2022", "1er janvier 2020", "15th October 2022" -> "octobre 2022"
    formatted = formatted.replace(
      new RegExp(`\\b\\d{1,2}(?:er|ere|st|nd|rd|th)?\\s+(${ALL_MONTH_NAMES_SRC})\\b`, 'gi'),
      '$1'
    );

    // 6. Strip day from "October 15, 2022" / "Oct. 15 2022" -> "October 2022"
    formatted = formatted.replace(
      new RegExp(`\\b(${ALL_MONTH_NAMES_SRC})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+((?:19|20)\\d{2})\\b`, 'gi'),
      '$1 $2'
    );

    // 7. Convert French and full English month names to standard 3-letter Mon
    for (const [rx, enName] of FR_MONTH_TO_EN) {
      formatted = formatted.replace(rx, enName);
    }
    for (const [rx, enName] of EN_MONTH_TO_SHORT) {
      formatted = formatted.replace(rx, enName);
    }

    // 8. Clean up trailing punctuation on abbreviated months (e.g. "Oct. 2022" -> "Oct 2022")
    formatted = formatted.replace(
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.(\s+)/g,
      '$1$2'
    );

    // 9. Translate ongoing markers & range connectors without inventing missing dates
    formatted = formatted.replace(
      /\b(pr[eé]sent|present|aujourd['’]?hui|en\s+cours|actuel(?:lement)?|[àa]\s+ce\s+jour|current(?:ly)?|ongoing|now)\b/gi,
      'Present'
    );
    formatted = formatted.replace(/\bdepuis\s+/gi, 'Since ');
    formatted = formatted.replace(/\s+(?:au|[àa]|to)\s+/gi, ' – ');
    return formatted.replace(/\s*[-–—]\s*/g, ' – ').replace(/\s{2,}/g, ' ').trim();
  }

  // Canada (FR)
  formatted = formatted.replace(/\b(\d{1,2})\/(\d{4})\b/g, (_m, mm, yyyy) => {
    const idx = Number(mm) - 1;
    if (idx >= 0 && idx < 12) return `${FR_CA_MONTH_SHORT[idx]} ${yyyy}`;
    return `${mm}/${yyyy}`;
  });
  for (const [rx, frName] of FR_MONTH_TO_CA_FR) {
    formatted = formatted.replace(rx, frName);
  }
  formatted = formatted.replace(
    /\b(present|aujourd'?hui|en\s+cours|actuel(lement)?|[àa]\s+ce\s+jour)\b/gi,
    'Présent'
  );
  return formatted.replace(/\s*[-–—]\s*/g, ' – ');
}

const CANADA_RECOMMENDED_LAYOUTS = new Set([
  'classic-serif',
  'ats-clean',
  'swiss-grid',
  'timeline-pro',
  'card-sections',
]);

export function getTemplateCanadaStatus(tpl: Pick<CvTemplate, 'hasPhoto' | 'isAts' | 'layout'>): {
  status: 'recommended' | 'warning';
  badgeText: string;
} {
  const recommended =
    !tpl.hasPhoto && tpl.isAts && CANADA_RECOMMENDED_LAYOUTS.has(tpl.layout);
  if (recommended) {
    return {
      status: 'recommended',
      badgeText: 'Recommandé pour le Canada',
    };
  }
  return {
    status: 'warning',
    badgeText: 'Ce modèle est peu adapté aux candidatures au Canada',
  };
}

export function formatCvFormatBadgeLabel(cv?: Partial<CvData> | null): string {
  const meta = normalizeCvFormat(cv);
  if (meta.cvFormat === 'canada') {
    return meta.cvLanguage === 'fr' ? 'Canada (Français) · Letter' : 'Canada (English) · Letter';
  }
  if (meta.cvFormat === 'international_en') {
    return meta.internationalZone === 'usa'
      ? 'Anglais international (USA) · Letter'
      : 'Anglais international (UK/Europe) · A4';
  }
  return 'France / Afrique · A4';
}
