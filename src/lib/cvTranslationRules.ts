import {
  deduplicateEducationAndCertifications,
  formatCanonicalCertificationString,
  normalizeUppercaseJobTitleCase,
  parseCertificationEntry,
} from './cvContentRules.ts';
import { getDefaultCvFontSize, normalizeCvFontSize } from './cvDensity.ts';
import { formatCvPeriodForFormat } from './cvFormat.ts';
import {
  formatLanguageEntry,
  formatStandardLanguageLevelForLang,
  matchStandardLanguageLevel,
  parseLanguageString,
} from './languageUtils.ts';
import type {
  CvData,
  CvEducation,
  CvExperience,
  CvProject,
  InternationalZone,
} from '../types/cv.ts';

function cleanStr(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.trim();
}

function cleanStrArr(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

const MONTH_INDEX_PATTERNS: [RegExp, number][] = [
  [/\b(?:janvier|janv\.?|january|jan\.?)\b/i, 1],
  [/\b(?:f[eé]vrier|f[eé]vr\.?|february|feb\.?)\b/i, 2],
  [/\b(?:mars|march|mar\.?)\b/i, 3],
  [/\b(?:avril|avr\.?|april|apr\.?)\b/i, 4],
  [/\b(?:mai|may)\b/i, 5],
  [/\b(?:juin|june|jun\.?)\b/i, 6],
  [/\b(?:juillet|juil\.?|july|jul\.?)\b/i, 7],
  [/\b(?:ao[uû]t|august|aug\.?)\b/i, 8],
  [/\b(?:septembre|sept\.?|september|sep\.?)\b/i, 9],
  [/\b(?:octobre|oct\.?|october)\b/i, 10],
  [/\b(?:novembre|nov\.?|november)\b/i, 11],
  [/\b(?:d[eé]cembre|d[eé]c\.?|december|dec\.?)\b/i, 12],
];

function extractPeriodSignature(periodStr: string): { years: string[]; months: number[] } {
  const formatted = formatCvPeriodForFormat(periodStr, {
    cvFormat: 'international_en',
    cvLanguage: 'en',
    englishTranslationValidated: true,
  });
  const years = formatted.match(/\b(?:19|20)\d{2}\b/g) || [];
  const months: number[] = [];
  // Scan tokens in order so we preserve exact sequence of months
  const tokens = formatted.split(/\s+/);
  for (const tok of tokens) {
    for (const [rx, mIdx] of MONTH_INDEX_PATTERNS) {
      if (rx.test(tok)) {
        months.push(mIdx);
        break;
      }
    }
  }
  return { years, months };
}

/**
 * Formats an English CV period while guaranteeing that the month and year from the source
 * period are NEVER altered and incomplete dates (e.g. "2021" or "Octobre") never have
 * months or years invented.
 */
export function formatTranslatedPeriodFromSource(
  sourcePeriod: string,
  translatedPeriod: string | undefined,
  targetMeta: { cvFormat: 'canada' | 'international_en'; internationalZone?: InternationalZone }
): string {
  const srcClean = cleanStr(sourcePeriod);
  if (!srcClean) return '';

  const formatCtx: Partial<CvData> = {
    cvFormat: targetMeta.cvFormat,
    internationalZone: targetMeta.internationalZone,
    cvLanguage: 'en',
    englishTranslationValidated: true,
  };

  const fromSource = formatCvPeriodForFormat(srcClean, formatCtx);
  const trClean = cleanStr(translatedPeriod);
  if (!trClean) return fromSource;

  const fromTranslated = formatCvPeriodForFormat(trClean, formatCtx);
  const srcSig = extractPeriodSignature(srcClean);
  const trSig = extractPeriodSignature(fromTranslated);

  // Reject translated period if LLM changed, dropped, or invented any year or month!
  const sameYears =
    srcSig.years.length === trSig.years.length &&
    srcSig.years.every((y, i) => y === trSig.years[i]);
  const sameMonths =
    srcSig.months.length === trSig.months.length &&
    srcSig.months.every((m, i) => m === trSig.months[i]);

  if (!sameYears || !sameMonths) {
    return fromSource;
  }

  // Prefer deterministic source formatting whenever source cleanly resolves to EN format,
  // and only keep translated phrasing if source still contains untranslated prose (like "Été").
  const stillHasFrench =
    /\b(depuis|aujourd|cours|actuel|janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre|[àa]\s+ce\s+jour)\b/i.test(
      fromSource
    );
  return stillHasFrench ? fromTranslated : fromSource;
}

const FR_TO_EN_LANGUAGE_NAMES: Record<string, string> = {
  francais: 'French',
  anglais: 'English',
  espagnol: 'Spanish',
  allemand: 'German',
  italien: 'Italian',
  portugais: 'Portuguese',
  arabe: 'Arabic',
  chinois: 'Chinese',
  'chinois (mandarin)': 'Chinese (Mandarin)',
  mandarin: 'Mandarin',
  neerlandais: 'Dutch',
  russe: 'Russian',
  japonais: 'Japanese',
  coreen: 'Korean',
  turc: 'Turkish',
  hindi: 'Hindi',
  swahili: 'Swahili',
  lingala: 'Lingala',
  wolof: 'Wolof',
  yoruba: 'Yoruba',
  fon: 'Fon',
  ewe: 'Ewe',
  moore: 'Mooré',
  bambara: 'Bambara',
};

function normalizeLangLookupKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function translateLanguageNameFallback(frName: string): string {
  const key = normalizeLangLookupKey(frName);
  return FR_TO_EN_LANGUAGE_NAMES[key] || frName.trim();
}

function extractRawSeparatorLevel(raw: string): { name: string; customLevel: string } {
  const trimmed = cleanStr(raw);
  if (!trimmed) return { name: '', customLevel: '' };
  const sepMatch = trimmed.match(/^(.+?)\s*(?:—|–|:|\s-\s)\s*(.+)$/);
  if (sepMatch) {
    return { name: sepMatch[1].trim(), customLevel: sepMatch[2].trim() };
  }
  const parenMatch = trimmed.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    return { name: parenMatch[1].trim(), customLevel: parenMatch[2].trim() };
  }
  return { name: trimmed, customLevel: '' };
}

/**
 * Preserves the exact count and client-selected proficiency levels from sourceLanguages
 * so the AI never drops, upgrades, downgrades, or invents language levels.
 */
export function preserveTranslatedLanguages(
  sourceLanguages: string[],
  translatedLanguages: string[]
): string[] {
  const cleanSource = sourceLanguages.map((s) => cleanStr(s)).filter(Boolean);
  if (cleanSource.length === 0) return [];
  const cleanTranslated = translatedLanguages.map((s) => cleanStr(s)).filter(Boolean);

  return cleanSource.map((srcRaw, idx) => {
    const srcParsed = parseLanguageString(srcRaw, 'fr');
    const srcRawParts = extractRawSeparatorLevel(srcRaw);
    const srcStandardLevel = matchStandardLanguageLevel(srcParsed.level || srcRawParts.customLevel);
    const srcHasCustomLevel = !srcStandardLevel && Boolean(srcRawParts.customLevel);

    const trRaw = cleanTranslated[idx] || '';
    const trParsed = trRaw ? parseLanguageString(trRaw, 'en') : { name: '', level: '' };
    const trRawParts = trRaw ? extractRawSeparatorLevel(trRaw) : { name: '', customLevel: '' };

    const baseSrcName = srcParsed.name || srcRawParts.name || srcRaw;
    const translatedName =
      trParsed.name && !matchStandardLanguageLevel(trParsed.name)
        ? trParsed.name
        : translateLanguageNameFallback(baseSrcName);

    if (srcStandardLevel) {
      const exactEnglishLevel = formatStandardLanguageLevelForLang(srcStandardLevel, 'en');
      return formatLanguageEntry({ name: translatedName, level: exactEnglishLevel });
    }

    if (srcHasCustomLevel) {
      const customLevel = trParsed.level || trRawParts.customLevel || srcRawParts.customLevel;
      return formatLanguageEntry({ name: translatedName, level: customLevel });
    }

    // Source had NO level chosen: never allow AI to invent one
    return translatedName;
  });
}

export function postProcessTranslatedCv(
  sourceCv: Partial<CvData>,
  rawTranslated: Partial<CvData>,
  opts: {
    targetFormat: 'canada' | 'international_en';
    targetZone?: InternationalZone;
  }
): CvData {
  const resolvedFormat = opts.targetFormat === 'international_en' ? 'international_en' : 'canada';
  const resolvedZone: InternationalZone | undefined =
    resolvedFormat === 'international_en'
      ? opts.targetZone === 'usa'
        ? 'usa'
        : 'uk_europe'
      : undefined;
  const resolvedPageFormat =
    resolvedFormat === 'canada' || resolvedZone === 'usa' ? 'letter' : 'a4';

  const formatCtx = {
    cvFormat: resolvedFormat,
    internationalZone: resolvedZone,
  } as const;

  const srcFullName = cleanStr(sourceCv.fullName);
  const srcHeadline = cleanStr(sourceCv.headline);
  const srcEmail = cleanStr(sourceCv.email);
  const srcPhone = cleanStr(sourceCv.phone);
  const srcLocation = cleanStr(sourceCv.location);
  const srcWebsite = cleanStr(sourceCv.website);
  const srcSummary = cleanStr(sourceCv.summary);

  const rawExps = Array.isArray(sourceCv.experiences) ? sourceCv.experiences : [];
  const trExps = Array.isArray(rawTranslated.experiences) ? rawTranslated.experiences : [];
  const experiences: CvExperience[] = rawExps.map((srcExp, idx) => {
    const trExp = trExps[idx];
    const srcRole = cleanStr(srcExp?.role);
    const srcCompany = cleanStr(srcExp?.company);
    const srcPeriod = cleanStr(srcExp?.period);
    const srcExpLoc = cleanStr(srcExp?.location);
    const srcHighlights = cleanStrArr(srcExp?.highlights);
    const trHighlights = cleanStrArr(trExp?.highlights);

    const roleRaw = srcRole ? cleanStr(trExp?.role) || srcRole : '';
    return {
      role: roleRaw ? normalizeUppercaseJobTitleCase(roleRaw) : '',
      company: srcCompany, // Exact proper noun preserved verbatim
      period: formatTranslatedPeriodFromSource(srcPeriod, trExp?.period, formatCtx),
      location: srcExpLoc, // Exact proper noun if present; "" if empty in source
      highlights: srcHighlights.length === 0 ? [] : trHighlights.length > 0 ? trHighlights : srcHighlights,
    };
  });

  const rawEdu = Array.isArray(sourceCv.education) ? sourceCv.education : [];
  const trEdu = Array.isArray(rawTranslated.education) ? rawTranslated.education : [];
  const education: CvEducation[] = rawEdu.map((srcEd, idx) => {
    const trEd = trEdu[idx];
    const srcDegree = cleanStr(srcEd?.degree);
    const srcSchool = cleanStr(srcEd?.school);
    const srcPeriod = cleanStr(srcEd?.period);
    const srcDetails = cleanStr(srcEd?.details);
    return {
      degree: srcDegree ? cleanStr(trEd?.degree) || srcDegree : '',
      school: srcSchool, // Exact proper noun preserved verbatim
      period: formatTranslatedPeriodFromSource(srcPeriod, trEd?.period, formatCtx),
      details: srcDetails ? cleanStr(trEd?.details) || srcDetails : '',
    };
  });

  const rawProj = Array.isArray(sourceCv.projects) ? sourceCv.projects : [];
  const trProj = Array.isArray(rawTranslated.projects) ? rawTranslated.projects : [];
  const projects: CvProject[] = rawProj.map((srcPr, idx) => {
    const trPr = trProj[idx];
    const srcTitle = cleanStr(srcPr?.title);
    const srcRole = cleanStr(srcPr?.role);
    const srcPeriod = cleanStr(srcPr?.period);
    const srcDesc = cleanStr(srcPr?.description);
    const roleRaw = srcRole ? cleanStr(trPr?.role) || srcRole : '';
    return {
      title: srcTitle, // Exact project title preserved verbatim
      role: roleRaw ? normalizeUppercaseJobTitleCase(roleRaw) : '',
      period: formatTranslatedPeriodFromSource(srcPeriod, trPr?.period, formatCtx),
      description: srcDesc ? cleanStr(trPr?.description) || srcDesc : '',
    };
  });

  const srcSkills = cleanStrArr(sourceCv.skills);
  const trSkills = cleanStrArr(rawTranslated.skills);
  const skills = srcSkills.length === 0 ? [] : trSkills.length > 0 ? trSkills : srcSkills;

  const srcQualities = cleanStrArr(sourceCv.qualities);
  const trQualities = cleanStrArr(rawTranslated.qualities);
  const qualities =
    srcQualities.length === 0 ? [] : trQualities.length > 0 ? trQualities : srcQualities;

  const srcLanguages = cleanStrArr(sourceCv.languages);
  const trLanguages = cleanStrArr(rawTranslated.languages);
  const languages = preserveTranslatedLanguages(srcLanguages, trLanguages);

  const srcCerts = cleanStrArr(sourceCv.certifications);
  const trCerts = cleanStrArr(rawTranslated.certifications);
  const rawMergedCerts = srcCerts.length === 0 ? [] : trCerts.length > 0 ? trCerts : srcCerts;
  const certifications = rawMergedCerts.map((cert, idx) => {
    const srcParsed = parseCertificationEntry(srcCerts[idx] || '');
    const trParsed = parseCertificationEntry(cert);
    const effectiveDate = srcParsed.date
      ? formatTranslatedPeriodFromSource(srcParsed.date, trParsed.date, formatCtx)
      : '';
    return (
      formatCanonicalCertificationString({
        title: trParsed.title || cert,
        issuer: srcParsed.issuer || trParsed.issuer,
        date: effectiveDate,
      }) || cert
    );
  });

  const srcInterests = cleanStrArr(sourceCv.interests);
  const trInterests = cleanStrArr(rawTranslated.interests);
  const interests =
    srcInterests.length === 0 ? [] : trInterests.length > 0 ? trInterests : srcInterests;

  const defaultEnSize = getDefaultCvFontSize({ cvFormat: resolvedFormat });
  const inheritedSize =
    sourceCv.fontSize && sourceCv.fontSize !== getDefaultCvFontSize(sourceCv)
      ? sourceCv.fontSize
      : defaultEnSize;

  const headlineRaw = srcHeadline ? cleanStr(rawTranslated.headline) || srcHeadline : '';

  return deduplicateEducationAndCertifications(
    {
      fullName: srcFullName,
      headline: headlineRaw ? normalizeUppercaseJobTitleCase(headlineRaw) : '',
      email: srcEmail,
      phone: srcPhone,
      location: srcLocation,
      website: srcWebsite,
      fontFamily: sourceCv.fontFamily || 'sans',
      fontSize: normalizeCvFontSize(inheritedSize, { cvFormat: resolvedFormat }),
      cvFormat: resolvedFormat,
      cvLanguage: 'en',
      englishTranslationValidated: true,
      ...(resolvedZone ? { internationalZone: resolvedZone } : {}),
      pageFormat: resolvedPageFormat,
      summary: srcSummary ? cleanStr(rawTranslated.summary) || srcSummary : '',
      experiences,
      education,
      skills,
      qualities,
      languages,
      certifications,
      projects,
      interests,
    },
    { classifyShortCourses: true }
  );
}
