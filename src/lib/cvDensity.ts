import type { CvData, CvFontSize, TemplateLayout } from '../types/cv.ts';
import type { DocxLayoutMeta } from './docxLayoutBuilder.ts';

export const CV_FONT_SIZE_OPTIONS: readonly CvFontSize[] = [10, 11, 12, 13, 14, 16];
export const DEFAULT_CV_FONT_SIZE: CvFontSize = 12;

export function getDefaultCvFontSize(
  cv?: Pick<CvData, 'cvFormat'> | null
): CvFontSize {
  const fmt = cv?.cvFormat;
  if (fmt === 'canada' || fmt === 'international_en') {
    return 11;
  }
  return 12;
}

export function normalizeCvFontSize(
  value: unknown,
  cv?: Pick<CvData, 'cvFormat'> | null
): CvFontSize {
  const num = typeof value === 'string' ? Number(value) : value;
  if (typeof num === 'number' && Number.isFinite(num)) {
    const rounded = Math.round(num);
    if ((CV_FONT_SIZE_OPTIONS as readonly number[]).includes(rounded)) {
      return rounded as CvFontSize;
    }
  }
  return getDefaultCvFontSize(cv);
}

export function ptToCssPx(pt: number): number {
  return Math.round(pt * (96 / 72) * 100) / 100;
}

export type CvDensityMode = 'airy' | 'normal' | 'compact';

export interface CvDensityMetrics {
  mode: CvDensityMode;
  score: number;
  baseFontPt: CvFontSize;
  bodySizePt: number;
  headingSizePt: number;
  expTitleSizePt: number;
  summarySizePt: number;
  metaSizePt: number;
  nameSizePt: number;
  sidebarNameSizePt: number;
  headlineSizePt: number;
  pagePadY: number;
  sectionGap: number;
  itemGap: number;
  bodySizePx: number;
  summarySizePx: number;
  expTitleSizePx: number;
  headingSizePx: number;
  metaSizePx: number;
  lineHeight: number;
  docxScale: number;
  docxFontDelta: number;
}

export function computeCvDensity(cv: CvData, explicitFontSize?: unknown): CvDensityMetrics {
  const validExps = (cv.experiences || []).filter(
    (e) => e.role || e.company || e.period || e.highlights?.some(Boolean)
  );
  const validEdu = (cv.education || []).filter(
    (ed) => ed.degree || ed.school || ed.period || ed.details
  );
  const validProjs = (cv.projects || []).filter((p) => p.title || p.description || p.role);

  const summaryChars = (cv.summary || '').trim().length;
  const expChars = validExps.reduce(
    (sum, e) =>
      sum +
      (e.role?.length || 0) +
      (e.company?.length || 0) +
      (e.highlights || []).filter(Boolean).join(' ').length +
      95,
    0
  );
  const eduChars = validEdu.reduce(
    (sum, ed) => sum + (ed.degree?.length || 0) + (ed.school?.length || 0) + (ed.details?.length || 0) + 65,
    0
  );
  const projChars = validProjs.reduce(
    (sum, p) => sum + (p.title?.length || 0) + (p.description?.length || 0) + 70,
    0
  );
  const metaWeight =
    (cv.skills?.length || 0) * 20 +
    (cv.languages?.length || 0) * 18 +
    (cv.certifications?.length || 0) * 28 +
    (cv.qualities?.length || 0) * 15 +
    (cv.interests?.length || 0) * 14;

  const score = summaryChars + expChars + eduChars + projChars + metaWeight;

  const baseFontPt = normalizeCvFontSize(
    explicitFontSize !== undefined ? explicitFontSize : cv.fontSize,
    cv
  );

  // Strict typographic contract:
  // - Body = selected pt (10, 11, 12, 13, 14, 16; default 12)
  // - Section headings = body + 2 pt
  // - Job titles / subheadings = body + 1 pt
  // - Secondary metadata = max(8.5, body - 1.5) pt
  // - Main name & headline scale proportionally with baseFontPt
  const bodySizePt = baseFontPt;
  const headingSizePt = baseFontPt + 2;
  const expTitleSizePt = baseFontPt + 1;
  const summarySizePt = baseFontPt;
  const metaSizePt = Math.max(8.5, baseFontPt - 1.5);
  const nameSizePt = Math.round((baseFontPt + 8) * 10) / 10;
  const sidebarNameSizePt = Math.round((baseFontPt + 5.5) * 10) / 10;
  const headlineSizePt = Math.round((baseFontPt + 1.5) * 10) / 10;

  const mode: CvDensityMode = score < 1300 ? 'airy' : score > 2600 ? 'compact' : 'normal';
  const sizeRatio = baseFontPt / DEFAULT_CV_FONT_SIZE;

  const pagePadY =
    baseFontPt >= 14
      ? 22
      : baseFontPt <= 10
      ? mode === 'airy'
        ? 30
        : 24
      : mode === 'compact'
      ? 21
      : 25;
  const sectionGap =
    baseFontPt >= 14
      ? 13
      : baseFontPt <= 10
      ? mode === 'airy'
        ? 18
        : 14
      : mode === 'compact'
      ? 12
      : 14;
  const itemGap =
    baseFontPt >= 14 ? 8 : mode === 'airy' ? 12 : mode === 'compact' ? 8 : 10;
  const lineHeight =
    baseFontPt >= 14 ? 1.32 : baseFontPt === 13 ? 1.35 : mode === 'airy' ? 1.44 : 1.38;

  return {
    mode,
    score,
    baseFontPt,
    bodySizePt,
    headingSizePt,
    expTitleSizePt,
    summarySizePt,
    metaSizePt,
    nameSizePt,
    sidebarNameSizePt,
    headlineSizePt,
    pagePadY,
    sectionGap,
    itemGap,
    bodySizePx: ptToCssPx(bodySizePt),
    summarySizePx: ptToCssPx(summarySizePt),
    expTitleSizePx: ptToCssPx(expTitleSizePt),
    headingSizePx: ptToCssPx(headingSizePt),
    metaSizePx: ptToCssPx(metaSizePt),
    lineHeight,
    docxScale: Math.max(0.85, Math.min(1.25, sizeRatio)),
    docxFontDelta: (baseFontPt - 10) * 2,
  };
}

export function layoutToDocxMeta(
  layout: TemplateLayout | undefined,
  accentColor: string,
  cv?: CvData
): DocxLayoutMeta {
  const fontFamily: 'Georgia' | 'Calibri' =
    layout === 'classic-serif' || cv?.fontFamily === 'serif' ? 'Georgia' : 'Calibri';

  if (layout === 'two-col-left' || layout === 'photo-circle-left') {
    return {
      layoutStyle: 'two-col-left',
      accentHex: accentColor,
      sidebarBgHex: accentColor,
      sidebarTextLight: true,
      fontFamily,
    };
  }

  if (layout === 'creative-ribbon') {
    return {
      layoutStyle: 'two-col-left',
      accentHex: accentColor,
      sidebarBgHex: '#0F172A',
      sidebarTextLight: true,
      fontFamily,
    };
  }

  if (layout === 'two-col-right') {
    return {
      layoutStyle: 'two-col-right',
      accentHex: accentColor,
      sidebarBgHex: accentColor,
      sidebarTextLight: true,
      fontFamily,
    };
  }

  if (layout === 'top-banner') {
    return {
      layoutStyle: 'top-banner',
      accentHex: accentColor,
      sidebarBgHex: accentColor,
      sidebarTextLight: true,
      fontFamily,
    };
  }

  if (layout === 'split-header') {
    return {
      layoutStyle: 'top-banner',
      accentHex: accentColor,
      sidebarBgHex: '#0F172A',
      sidebarTextLight: true,
      fontFamily,
    };
  }

  return {
    layoutStyle: 'single-col',
    accentHex: accentColor,
    fontFamily,
  };
}
