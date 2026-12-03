import type { CvData, TemplateLayout } from '../types/cv.ts';
import type { DocxLayoutMeta } from './docxLayoutBuilder.ts';

export type CvDensityMode = 'airy' | 'normal' | 'compact';

export interface CvDensityMetrics {
  mode: CvDensityMode;
  score: number;
  pagePadY: number;
  sectionGap: number;
  itemGap: number;
  bodySizePx: number;
  summarySizePx: number;
  expTitleSizePx: number;
  metaSizePx: number;
  lineHeight: number;
  docxScale: number;
  docxFontDelta: number;
}

export function computeCvDensity(cv: CvData): CvDensityMetrics {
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

  // Short CV: gently increase text size and section spacing for natural page fill
  if (score < 1300) {
    return {
      mode: 'airy',
      score,
      pagePadY: 32,
      sectionGap: 22,
      itemGap: 14,
      bodySizePx: 11.8,
      summarySizePx: 12,
      expTitleSizePx: 13.5,
      metaSizePx: 11,
      lineHeight: 1.54,
      docxScale: 1.35,
      docxFontDelta: 2,
    };
  }

  // Long CV: tighten slightly before flowing cleanly onto page 2
  if (score > 2600) {
    return {
      mode: 'compact',
      score,
      pagePadY: 20,
      sectionGap: 11,
      itemGap: 8,
      bodySizePx: 10.2,
      summarySizePx: 10.5,
      expTitleSizePx: 12,
      metaSizePx: 9.8,
      lineHeight: 1.36,
      docxScale: 0.9,
      docxFontDelta: -1,
    };
  }

  // Standard rich CV
  return {
    mode: 'normal',
    score,
    pagePadY: 24,
    sectionGap: 14,
    itemGap: 10,
    bodySizePx: 10.6,
    summarySizePx: 11,
    expTitleSizePx: 12.5,
    metaSizePx: 10.2,
    lineHeight: 1.42,
    docxScale: 1,
    docxFontDelta: 0,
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
