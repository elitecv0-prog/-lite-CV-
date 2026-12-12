import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Briefcase,
  CheckCircle2,
  FolderKanban,
  Globe,
  GraduationCap,
  Heart,
  Languages,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  User,
} from 'lucide-react';
import {
  deduplicateEducationAndCertifications,
  keepCertificationDateTogether,
  parseCertificationEntry,
} from '../lib/cvContentRules';
import { computeCvDensity } from '../lib/cvDensity';
import {
  formatCvPeriodForFormat,
  getCvSectionHeadings,
  normalizeCvFormat,
} from '../lib/cvFormat';
import { formatLanguageDisplayLabel } from '../lib/languageUtils';
import { CvData, CvFontSize, TemplateLayout } from '../types/cv';

interface CvRendererProps {
  cv: CvData;
  layout: TemplateLayout;
  accentColor: string;
  hasPhoto?: boolean;
  showWatermark?: boolean;
  fixedA4Width?: boolean;
  singlePage?: boolean;
  priority?: boolean;
  cvRef?: React.RefObject<HTMLDivElement | null>;
  onPageCountChange?: (count: number) => void;
  onLayoutSettled?: (info: {
    fontSize: CvFontSize;
    pageCount: number;
    completenessVerified: boolean;
  }) => void;
}

const PAGE_GAP_PX = 16;

type SidebarBlock =
  | { id: 'sb-identity'; kind: 'sb-identity'; section: 'identity' }
  | { id: string; kind: 'sb-edu'; eduIndex: number; section: 'edu' }
  | { id: string; kind: 'sb-skill'; skillIndex: number; section: 'skills' }
  | { id: string; kind: 'sb-lang'; langIndex: number; section: 'languages' }
  | { id: 'sb-qualities'; kind: 'sb-qualities'; section: 'qualities' }
  | { id: string; kind: 'sb-cert'; certIndex: number; section: 'certifications' }
  | { id: 'sb-interests'; kind: 'sb-interests'; section: 'interests' };

type MainBlock =
  | { id: 'summary'; kind: 'summary'; section: 'summary' }
  | {
      id: string;
      kind: 'exp';
      expIndex: number;
      startHighlight?: number;
      endHighlight?: number;
      isContinuation?: boolean;
      section: 'exp';
    }
  | { id: string; kind: 'edu'; eduIndex: number; section: 'edu' }
  | { id: string; kind: 'proj'; projIndex: number; section: 'proj' }
  | { id: 'meta-grid'; kind: 'meta-grid'; section: 'meta-grid' }
  | { id: string; kind: 'mc-cert-pair'; indices: number[]; section: 'mc-cert' }
  | { id: string; kind: 'mc-skill-pair'; indices: number[]; section: 'mc-skill' }
  | { id: string; kind: 'mc-lang-pair'; indices: number[]; section: 'mc-lang' }
  | { id: 'mc-qualities'; kind: 'mc-qualities'; section: 'mc-qualities' }
  | { id: 'mc-interests'; kind: 'mc-interests'; section: 'mc-interests' };

interface PagePlan {
  sidebarBlocks: SidebarBlock[];
  topMainBlocks: MainBlock[];
  bottomMainBlocks: MainBlock[];
  stretchSidebarFullHeight: boolean;
  compactGapScale: number;
  padYScale: number;
  contentUsedH?: number;
}

function AvatarBlock({
  cv,
  accentColor,
  shape,
  sizeClass = 'w-24 h-24',
  onDark = false,
  priority = false,
}: {
  cv: CvData;
  accentColor: string;
  shape: 'circle' | 'square' | 'rounded';
  sizeClass?: string;
  onDark?: boolean;
  priority?: boolean;
}) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [cv.photoDataUrl]);

  if (!cv.photoDataUrl || imgError) {
    return null;
  }

  const radiusClass =
    shape === 'circle' ? 'rounded-full' : shape === 'rounded' ? 'rounded-2xl' : 'rounded-lg';

  return (
    <div
      className={`${sizeClass} shrink-0 overflow-hidden ${radiusClass} shadow-sm`}
      style={{
        border: onDark ? '3px solid rgba(255,255,255,0.88)' : `3px solid ${accentColor}`,
        backgroundColor: onDark ? 'rgba(255,255,255,0.12)' : `${accentColor}15`,
      }}
    >
      <img
        src={cv.photoDataUrl}
        alt={cv.fullName || 'Portrait professionnel'}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        onError={() => setImgError(true)}
        className="w-full h-full object-cover object-top"
      />
    </div>
  );
}

export const CvRenderer: React.FC<CvRendererProps> = ({
  cv,
  layout,
  accentColor,
  showWatermark = false,
  fixedA4Width = false,
  singlePage = false,
  priority = false,
  cvRef,
  onPageCountChange,
  onLayoutSettled,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const internalCvRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const lastPlanSignatureRef = useRef<string>('');
  const [responsiveScale, setResponsiveScale] = useState(0.5);
  const [extraSafetyPx, setExtraSafetyPx] = useState(0);
  const [completenessVerified, setCompletenessVerified] = useState(false);

  const setMergedCvRef = (node: HTMLDivElement | null) => {
    internalCvRef.current = node;
    if (cvRef) {
      (cvRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
    }
  };

  const normalizedCv = useMemo(() => deduplicateEducationAndCertifications(cv), [cv]);
  const density = useMemo(() => computeCvDensity(normalizedCv), [normalizedCv]);
  const formatMeta = useMemo(() => normalizeCvFormat(normalizedCv), [normalizedCv]);
  const headings = useMemo(() => getCvSectionHeadings(normalizedCv), [normalizedCv]);
  const sheetWidth = formatMeta.pageDimensionsPx.width;
  const sheetHeight = formatMeta.pageDimensionsPx.height;

  useEffect(() => {
    if (fixedA4Width) return;
    const el = wrapperRef.current;
    if (!el) return;

    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setResponsiveScale(w / sheetWidth);
    };

    update();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }
  }, [fixedA4Width, sheetWidth]);

  const isTwoColLeft =
    layout === 'two-col-left' || layout === 'photo-circle-left' || layout === 'creative-ribbon';
  const isTwoColRight = layout === 'two-col-right';
  const isTopBanner = layout === 'top-banner' || layout === 'split-header';
  const isSerif = layout === 'classic-serif' || cv.fontFamily === 'serif';
  const isDisplay = cv.fontFamily === 'display';
  const isTimeline = layout === 'timeline-pro';
  const isSwiss = layout === 'swiss-grid';
  const isCardSections = layout === 'card-sections';
  const isAts = layout === 'ats-clean';
  const isPhotoSquareTop = layout === 'photo-square-top';
  const hasSidebarLayout = isTwoColLeft || isTwoColRight || isTopBanner || isSwiss;

  // Wide sidebar geometry (~37% for dark sidebars, ~36% for tinted grid cards) so headings never crush 1 word/line
  const ribbonWidthPx = layout === 'creative-ribbon' ? 14 : 0;
  const twoColSidebarPx = sheetWidth >= 816 ? 302 : 294;
  const cardSidebarPx = sheetWidth >= 816 ? 276 : 268;
  const sidebarColPx = isTwoColLeft || isTwoColRight ? twoColSidebarPx : cardSidebarPx;
  const narrowMainColPx =
    isTwoColLeft || isTwoColRight
      ? sheetWidth - ribbonWidthPx - twoColSidebarPx - 56 // px-7 = 56
      : sheetWidth - 56 - cardSidebarPx - 20; // px-7 + gap-5
  const fullMainColPx =
    isTwoColLeft || isTwoColRight ? sheetWidth - ribbonWidthPx - 56 : sheetWidth - 56;

  const headingFontClass = isSerif ? 'font-serif-cv' : 'font-display';
  const rootFontClass = isSerif ? 'font-serif-cv' : isDisplay ? 'font-display' : '';

  // Never display gray initials silhouette box when no photo exists
  const showAvatar = !formatMeta.hidePhoto && Boolean(cv.photoDataUrl);

  const contactItems = useMemo(
    () =>
      [
        normalizedCv.email?.trim()
          ? { kind: 'email' as const, icon: Mail, label: normalizedCv.email.trim() }
          : null,
        normalizedCv.phone?.trim()
          ? { kind: 'phone' as const, icon: Phone, label: normalizedCv.phone.trim() }
          : null,
        normalizedCv.location?.trim()
          ? { kind: 'location' as const, icon: MapPin, label: normalizedCv.location.trim() }
          : null,
        normalizedCv.website?.trim()
          ? { kind: 'website' as const, icon: Globe, label: normalizedCv.website.trim() }
          : null,
      ].filter(Boolean) as {
        kind: 'email' | 'phone' | 'location' | 'website';
        icon: React.ComponentType<{ className?: string }>;
        label: string;
      }[],
    [normalizedCv.email, normalizedCv.phone, normalizedCv.location, normalizedCv.website]
  );

  const validExperiences = useMemo(
    () =>
      (normalizedCv.experiences || []).filter(
        (e) =>
          Boolean(e.role?.trim()) ||
          Boolean(e.company?.trim()) ||
          Boolean(e.period?.trim()) ||
          Boolean(e.location?.trim()) ||
          Boolean(e.highlights?.some((h) => Boolean(h?.trim())))
      ),
    [normalizedCv.experiences]
  );
  const validEducation = useMemo(
    () =>
      (normalizedCv.education || []).filter(
        (ed) =>
          Boolean(ed.degree?.trim()) ||
          Boolean(ed.school?.trim()) ||
          Boolean(ed.period?.trim()) ||
          Boolean(ed.details?.trim())
      ),
    [normalizedCv.education]
  );
  const validProjects = useMemo(
    () =>
      (normalizedCv.projects || []).filter(
        (p) =>
          Boolean(p.title?.trim()) ||
          Boolean(p.description?.trim()) ||
          Boolean(p.role?.trim()) ||
          Boolean(p.period?.trim())
      ),
    [normalizedCv.projects]
  );
  const validInterests = useMemo(
    () => (normalizedCv.interests || []).map((s) => s.trim()).filter(Boolean),
    [normalizedCv.interests]
  );
  const validQualities = useMemo(
    () => (normalizedCv.qualities || []).map((s) => s.trim()).filter(Boolean),
    [normalizedCv.qualities]
  );
  const validCertifications = useMemo(
    () => (normalizedCv.certifications || []).map((s) => s.trim()).filter(Boolean),
    [normalizedCv.certifications]
  );
  const validLanguages = useMemo(
    () => (normalizedCv.languages || []).map((s) => s.trim()).filter(Boolean),
    [normalizedCv.languages]
  );
  const validSkills = useMemo(
    () => (normalizedCv.skills || []).map((s) => s.trim()).filter(Boolean),
    [normalizedCv.skills]
  );

  const explicitSkillEntries = useMemo(() => {
    const levelMap = new Map<string, number>();
    if (Array.isArray(cv.skillLevels)) {
      for (const item of cv.skillLevels) {
        const key = (item?.name || '').trim().toLowerCase();
        const lvl = typeof item?.level === 'number' ? item.level : 0;
        if (key && lvl > 0 && lvl <= 100) {
          levelMap.set(key, Math.round(lvl));
        }
      }
    }
    if (validSkills.length === 0 && levelMap.size > 0) {
      return (cv.skillLevels || [])
        .filter((s) => s.name?.trim() && s.level > 0)
        .slice(0, 7)
        .map((s) => ({ name: s.name.trim(), level: Math.round(s.level) as number | null }));
    }
    return validSkills.map((name) => {
      const matchedLevel = levelMap.get(name.toLowerCase());
      return {
        name,
        level: typeof matchedLevel === 'number' ? matchedLevel : null,
      };
    });
  }, [cv.skillLevels, validSkills]);

  const hasAnyExplicitSkillLevel = useMemo(
    () => explicitSkillEntries.some((s) => s.level !== null),
    [explicitSkillEntries]
  );

  const hasSummary = Boolean(cv.summary?.trim());

  const isCompletelyEmptyCv =
    !cv.fullName?.trim() &&
    !cv.headline?.trim() &&
    contactItems.length === 0 &&
    !hasSummary &&
    validExperiences.length === 0 &&
    validEducation.length === 0 &&
    validProjects.length === 0 &&
    explicitSkillEntries.length === 0 &&
    validLanguages.length === 0 &&
    validQualities.length === 0 &&
    validCertifications.length === 0 &&
    validInterests.length === 0;

  // Expected item keys (every item + every experience highlight) for exact DOM completeness verification
  const expectedItemKeys = useMemo(() => {
    const keys: string[] = [];
    if (hasSummary) keys.push('summary');
    validExperiences.forEach((exp, idx) => {
      keys.push(`exp-${idx}`);
      const cleanHighlights = (exp.highlights || []).map((h) => h.trim()).filter(Boolean);
      cleanHighlights.forEach((_, hi) => keys.push(`exp-${idx}-h-${hi}`));
    });
    validEducation.forEach((_, idx) => keys.push(`edu-${idx}`));
    validProjects.forEach((_, idx) => keys.push(`proj-${idx}`));
    explicitSkillEntries.forEach((_, idx) => keys.push(`skill-${idx}`));
    validLanguages.forEach((_, idx) => keys.push(`lang-${idx}`));
    validQualities.forEach((_, idx) => keys.push(`qual-${idx}`));
    validCertifications.forEach((_, idx) => keys.push(`cert-${idx}`));
    validInterests.forEach((_, idx) => keys.push(`interest-${idx}`));
    return keys;
  }, [
    hasSummary,
    validExperiences,
    validEducation,
    validProjects,
    explicitSkillEntries,
    validLanguages,
    validQualities,
    validCertifications,
    validInterests,
  ]);

  const bodyTextStyle: React.CSSProperties = {
    fontSize: `${density.bodySizePt}pt`,
    lineHeight: density.lineHeight,
  };
  const summaryTextStyle: React.CSSProperties = {
    fontSize: `${density.summarySizePt}pt`,
    lineHeight: density.lineHeight,
  };
  const expTitleStyle: React.CSSProperties = {
    fontSize: `${density.expTitleSizePt}pt`,
  };
  const metaTextStyle: React.CSSProperties = {
    fontSize: `${density.metaSizePt}pt`,
    lineHeight: Math.max(1.3, density.lineHeight - 0.04),
  };
  const badgeTextStyle: React.CSSProperties = {
    fontSize: `${Math.max(8, density.metaSizePt - 0.5)}pt`,
  };

  const hasSidebarMetaContent =
    explicitSkillEntries.length > 0 ||
    validLanguages.length > 0 ||
    validQualities.length > 0 ||
    validCertifications.length > 0 ||
    validInterests.length > 0;

  const hasSingleColMetaGridContent = hasSidebarMetaContent;

  // Ordered atomic blocks for Sidebar
  const sidebarBlocks = useMemo<SidebarBlock[]>(() => {
    if (!hasSidebarLayout) return [];
    const blocks: SidebarBlock[] = [];
    if (isTwoColLeft) {
      blocks.push({ id: 'sb-identity', kind: 'sb-identity', section: 'identity' });
    }
    if (isTopBanner || isSwiss) {
      validEducation.forEach((_, idx) => {
        blocks.push({ id: `sb-edu-${idx}`, kind: 'sb-edu', eduIndex: idx, section: 'edu' });
      });
    }
    explicitSkillEntries.forEach((_, idx) => {
      blocks.push({ id: `sb-skill-${idx}`, kind: 'sb-skill', skillIndex: idx, section: 'skills' });
    });
    validLanguages.forEach((_, idx) => {
      blocks.push({ id: `sb-lang-${idx}`, kind: 'sb-lang', langIndex: idx, section: 'languages' });
    });
    if (validQualities.length > 0) {
      blocks.push({ id: 'sb-qualities', kind: 'sb-qualities', section: 'qualities' });
    }
    validCertifications.forEach((_, idx) => {
      blocks.push({ id: `sb-cert-${idx}`, kind: 'sb-cert', certIndex: idx, section: 'certifications' });
    });
    if (validInterests.length > 0) {
      blocks.push({ id: 'sb-interests', kind: 'sb-interests', section: 'interests' });
    }
    return blocks;
  }, [
    hasSidebarLayout,
    isTwoColLeft,
    isTopBanner,
    isSwiss,
    validEducation,
    explicitSkillEntries,
    validLanguages,
    validQualities,
    validCertifications,
    validInterests,
  ]);

  // Ordered atomic blocks for Main Column
  const baseMainBlocks = useMemo<MainBlock[]>(() => {
    const blocks: MainBlock[] = [];
    if (hasSummary) {
      blocks.push({ id: 'summary', kind: 'summary', section: 'summary' });
    }
    validExperiences.forEach((_, idx) => {
      blocks.push({ id: `exp-${idx}`, kind: 'exp', expIndex: idx, section: 'exp' });
    });

    if (isTwoColLeft || isTwoColRight) {
      validEducation.forEach((_, idx) => {
        blocks.push({ id: `edu-${idx}`, kind: 'edu', eduIndex: idx, section: 'edu' });
      });
      validProjects.forEach((_, idx) => {
        blocks.push({ id: `proj-${idx}`, kind: 'proj', projIndex: idx, section: 'proj' });
      });
    } else if (isTopBanner || isSwiss) {
      validProjects.forEach((_, idx) => {
        blocks.push({ id: `proj-${idx}`, kind: 'proj', projIndex: idx, section: 'proj' });
      });
    } else {
      validEducation.forEach((_, idx) => {
        blocks.push({ id: `edu-${idx}`, kind: 'edu', eduIndex: idx, section: 'edu' });
      });
      validProjects.forEach((_, idx) => {
        blocks.push({ id: `proj-${idx}`, kind: 'proj', projIndex: idx, section: 'proj' });
      });
      if (hasSingleColMetaGridContent) {
        blocks.push({ id: 'meta-grid', kind: 'meta-grid', section: 'meta-grid' });
      }
    }

    return blocks;
  }, [
    hasSummary,
    validExperiences,
    validEducation,
    validProjects,
    isTwoColLeft,
    isTwoColRight,
    isTopBanner,
    isSwiss,
    hasSingleColMetaGridContent,
  ]);

  // Granular meta blocks used when single-col `meta-grid` overflows a page boundary
  const granularMetaBlocks = useMemo<MainBlock[]>(() => {
    if (hasSidebarLayout || !hasSingleColMetaGridContent) return [];
    const blocks: MainBlock[] = [];
    for (let i = 0; i < validCertifications.length; i += 2) {
      const pair = i + 1 < validCertifications.length ? [i, i + 1] : [i];
      blocks.push({ id: `mc-cert-pair-${i}`, kind: 'mc-cert-pair', indices: pair, section: 'mc-cert' });
    }
    for (let i = 0; i < explicitSkillEntries.length; i += 2) {
      const pair = i + 1 < explicitSkillEntries.length ? [i, i + 1] : [i];
      blocks.push({ id: `mc-skill-pair-${i}`, kind: 'mc-skill-pair', indices: pair, section: 'mc-skill' });
    }
    for (let i = 0; i < validLanguages.length; i += 2) {
      const pair = i + 1 < validLanguages.length ? [i, i + 1] : [i];
      blocks.push({ id: `mc-lang-pair-${i}`, kind: 'mc-lang-pair', indices: pair, section: 'mc-lang' });
    }
    if (validQualities.length > 0) {
      blocks.push({ id: 'mc-qualities', kind: 'mc-qualities', section: 'mc-qualities' });
    }
    if (validInterests.length > 0) {
      blocks.push({ id: 'mc-interests', kind: 'mc-interests', section: 'mc-interests' });
    }
    return blocks;
  }, [
    hasSidebarLayout,
    hasSingleColMetaGridContent,
    validCertifications,
    explicitSkillEntries,
    validLanguages,
    validQualities,
    validInterests,
  ]);

  const singlePagePlan = useMemo<PagePlan[]>(
    () => [
      {
        sidebarBlocks,
        topMainBlocks: baseMainBlocks,
        bottomMainBlocks: [],
        stretchSidebarFullHeight: isTwoColLeft || isTwoColRight,
        compactGapScale: 1,
        padYScale: 1,
      },
    ],
    [sidebarBlocks, baseMainBlocks, isTwoColLeft, isTwoColRight]
  );

  const [pagePlans, setPagePlans] = useState<PagePlan[]>(() => singlePagePlan);

  // Reset extraSafetyPx when CV / layout / size inputs change
  useEffect(() => {
    setExtraSafetyPx(0);
    setCompletenessVerified(false);
  }, [
    cv,
    layout,
    accentColor,
    density.baseFontPt,
    formatMeta.cvFormat,
    formatMeta.cvLanguage,
    formatMeta.pageFormat,
  ]);

  // DOM-measured deterministic pagination across sidebar + main + full-width continuation
  useLayoutEffect(() => {
    if (singlePage) {
      setPagePlans(singlePagePlan);
      return;
    }

    const root = measureRef.current;
    if (!root || root.offsetWidth === 0) return;

    const getMeasureH = (selector: string, fallback = 0): number => {
      const el = root.querySelector<HTMLElement>(selector);
      return el ? el.offsetHeight : fallback;
    };

    const topStripH = getMeasureH('[data-measure-topstrip="true"]', 0);
    const headerH = getMeasureH('[data-measure-header="true"]', 0);
    const twoColRightHeaderH = isTwoColRight ? getMeasureH('[data-measure-right-header="true"]', 0) : 0;

    const mainHeadingsH: Record<string, number> = {
      exp: getMeasureH('[data-measure-heading="exp"]', 28) + 2,
      edu: getMeasureH('[data-measure-heading="edu"]', 28) + 2,
      proj: getMeasureH('[data-measure-heading="proj"]', 28) + 2,
      'mc-cert': getMeasureH('[data-measure-heading="mc-cert"]', 24) + 2,
      'mc-skill': getMeasureH('[data-measure-heading="mc-skill"]', 24) + 2,
      'mc-lang': getMeasureH('[data-measure-heading="mc-lang"]', 24) + 2,
      'mc-qualities': 0,
      'mc-interests': 0,
      summary: 0,
      'meta-grid': 0,
    };

    const sbHeadingsH: Record<string, number> = {
      identity: 0,
      edu: getMeasureH('[data-measure-sb-heading="edu"]', 26) + 2,
      skills: getMeasureH('[data-measure-sb-heading="skills"]', 24) + 2,
      languages: getMeasureH('[data-measure-sb-heading="languages"]', 24) + 2,
      qualities: 0,
      certifications: getMeasureH('[data-measure-sb-heading="certifications"]', 24) + 2,
      interests: 0,
    };

    const sidebarHeights = new Map<string, number>();
    for (const sb of sidebarBlocks) {
      sidebarHeights.set(sb.id, getMeasureH(`[data-measure-sb="${sb.id}"]`, 32));
    }

    const narrowMainHeights = new Map<string, number>();
    const fullMainHeights = new Map<string, number>();
    for (const mb of [...baseMainBlocks, ...granularMetaBlocks]) {
      narrowMainHeights.set(mb.id, getMeasureH(`[data-measure-narrow="${mb.id}"]`, 54));
      fullMainHeights.set(mb.id, getMeasureH(`[data-measure-full="${mb.id}"]`, 48));
    }

    const measureExpSplitParts = (
      expIndex: number,
      widthKind: 'narrow' | 'full',
      startHighlight = 0
    ): { headH: number; bulletHeights: number[]; totalFromStart: number } => {
      const prefix = widthKind === 'narrow' ? 'narrow' : 'full';
      const headH =
        startHighlight === 0
          ? getMeasureH(`[data-measure-${prefix}-exphead="${expIndex}"]`, 38)
          : getMeasureH(`[data-measure-${prefix}-expconthead="${expIndex}"]`, 22);
      const exp = validExperiences[expIndex];
      const cleanHighlights = (exp?.highlights || []).map((h) => h.trim()).filter(Boolean);
      const bulletHeights: number[] = [];
      for (let bi = startHighlight; bi < cleanHighlights.length; bi++) {
        bulletHeights.push(
          getMeasureH(`[data-measure-${prefix}-expbullet="${expIndex}-${bi}"]`, 20)
        );
      }
      const sumBullets = bulletHeights.reduce((a, b) => a + b + 4, 0);
      return { headH, bulletHeights, totalFromStart: headH + sumBullets + 6 };
    };

    const getPageAvailH = (isFirst: boolean, gapScale: number, padYScale: number): number => {
      const effectivePadY = Math.max(11, Math.round(density.pagePadY * padYScale));
      if (isFirst) {
        const effectivePadTop = isTopBanner
          ? Math.max(10, Math.round(density.pagePadY * 0.85 * padYScale))
          : effectivePadY;
        const effectiveHeaderGap =
          !isTwoColLeft && !isTwoColRight && !isTopBanner && headerH > 0
            ? Math.max(5, Math.round(density.sectionGap * gapScale))
            : 0;
        return Math.max(
          260,
          sheetHeight -
            topStripH -
            headerH -
            effectiveHeaderGap -
            effectivePadTop -
            effectivePadY -
            baseSafety
        );
      }
      return Math.max(360, sheetHeight - topStripH - effectivePadY * 2 - baseSafety);
    };

    const sbCardPadH = isTopBanner || isSwiss ? 30 : 0;
    const baseSafety = 14 + extraSafetyPx;
    const pageNextAvailH = Math.max(
      360,
      sheetHeight - topStripH - density.pagePadY * 2 - baseSafety
    );
    const voidThresholdPx = sheetHeight * 0.1; // Max 10% empty void allowed on non-last pages
    const smallLastPageThresholdPx = sheetHeight * 0.15; // Last page must not contain < 15% of page alone

    const sbGapBetween = (prev: SidebarBlock | null, next: SidebarBlock, gapScale: number): number => {
      if (!prev) return 0;
      const base =
        prev.section === next.section
          ? next.kind === 'sb-edu'
            ? Math.max(4, Math.round((density.itemGap - 1) * gapScale))
            : next.kind === 'sb-cert'
            ? Math.max(4, Math.round(6 * gapScale))
            : Math.max(3, Math.round(5 * gapScale))
          : Math.max(5, Math.round((density.sectionGap - 2) * gapScale));
      return base;
    };

    const mainGapBetween = (
      prev: MainBlock | null,
      next: MainBlock,
      gapScale: number,
      headerAlreadyUsed = false
    ): number => {
      if (!prev) {
        return headerAlreadyUsed ? Math.max(5, Math.round(density.sectionGap * gapScale)) : 0;
      }
      const sameSection = prev.section === next.section;
      if (sameSection) {
        if (next.kind === 'mc-cert-pair') {
          return Math.max(4, Math.round(6 * gapScale));
        }
        if (next.kind === 'mc-skill-pair' || next.kind === 'mc-lang-pair') {
          return Math.max(3, Math.round(4 * gapScale));
        }
        return Math.max(3, Math.round(density.itemGap * gapScale));
      }
      return Math.max(5, Math.round(density.sectionGap * gapScale));
    };

    // Pure greedy packer for a sidebar slice up to maxH
    const packSidebarSlice = (
      queue: SidebarBlock[],
      maxH: number,
      gapScale: number
    ): { taken: SidebarBlock[]; rest: SidebarBlock[]; usedH: number } => {
      if (queue.length === 0 || maxH <= 24) {
        return { taken: [], rest: queue, usedH: 0 };
      }
      const taken: SidebarBlock[] = [];
      const seenSections = new Set<string>();
      let usedH = 0;

      for (let i = 0; i < queue.length; i++) {
        const blk = queue[i];
        const prev = taken.length > 0 ? taken[taken.length - 1] : null;
        const gap = sbGapBetween(prev, blk, gapScale);
        const headingH = seenSections.has(blk.section) ? 0 : sbHeadingsH[blk.section] || 0;
        const itemH = sidebarHeights.get(blk.id) ?? 32;
        const needed = gap + headingH + itemH;

        if (taken.length === 0) {
          // Ensure at least 1 block if possible unless it genuinely overflows maxH after previous checks
          if (needed <= maxH || maxH >= pageNextAvailH * 0.85) {
            taken.push(blk);
            usedH += needed;
            seenSections.add(blk.section);
          } else {
            return { taken: [], rest: queue, usedH: 0 };
          }
        } else if (usedH + needed <= maxH) {
          taken.push(blk);
          usedH += needed;
          seenSections.add(blk.section);
        } else {
          return { taken, rest: queue.slice(i), usedH };
        }
      }
      return { taken, rest: [], usedH };
    };

    // Pure greedy packer for a main column slice up to maxH (supports meta-grid expansion + exp bullet split)
    const packMainSlice = (
      queue: MainBlock[],
      maxH: number,
      widthKind: 'narrow' | 'full',
      gapScale: number,
      initialHeaderOffsetH: number,
      allowVoidFillSplit: boolean
    ): { taken: MainBlock[]; rest: MainBlock[]; usedH: number } => {
      const heightsMap = widthKind === 'narrow' ? narrowMainHeights : fullMainHeights;
      const workingQueue = [...queue];
      const taken: MainBlock[] = [];
      const seenSections = new Set<string>();
      let usedH = initialHeaderOffsetH;

      let idx = 0;
      while (idx < workingQueue.length) {
        const blk = workingQueue[idx];
        const prev = taken.length > 0 ? taken[taken.length - 1] : null;
        const gap = mainGapBetween(prev, blk, gapScale, initialHeaderOffsetH > 0);
        const headingH = seenSections.has(blk.section) ? 0 : mainHeadingsH[blk.section] || 0;

        let itemH = heightsMap.get(blk.id) ?? 50;
        if (blk.kind === 'exp' && (blk.startHighlight !== undefined || blk.endHighlight !== undefined)) {
          const exp = validExperiences[blk.expIndex];
          const totalBullets = (exp?.highlights || []).map((h) => h.trim()).filter(Boolean).length;
          const start = blk.startHighlight ?? 0;
          const end = blk.endHighlight ?? totalBullets;
          const parts = measureExpSplitParts(blk.expIndex, widthKind, start);
          let sumH = parts.headH;
          for (let k = 0; k < end - start && k < parts.bulletHeights.length; k++) {
            sumH += parts.bulletHeights[k] + 4;
          }
          itemH = sumH + 6;
        }

        const needed = gap + headingH + itemH;

        if (usedH + needed <= maxH) {
          taken.push(blk);
          usedH += needed;
          seenSections.add(blk.section);
          idx++;
          continue;
        }

        // Did not fit whole:
        // 1. If it's monolithic meta-grid in single-col, expand into granular row blocks so there is zero >10% void!
        if (blk.kind === 'meta-grid' && granularMetaBlocks.length > 0) {
          workingQueue.splice(idx, 1, ...granularMetaBlocks);
          continue;
        }

        // 2. If it's an experience AND leaving it out creates a void > 10% on this page (or if it's taller than a full page),
        // split cleanly between highlights while keeping Title + Meta + at least first 2 highlights together!
        const remainingH = maxH - usedH;
        const wouldLeaveLargeVoid = remainingH > voidThresholdPx || (taken.length === 0 && initialHeaderOffsetH === 0);
        if (allowVoidFillSplit && blk.kind === 'exp' && wouldLeaveLargeVoid) {
          const exp = validExperiences[blk.expIndex];
          const cleanHighlights = (exp?.highlights || []).map((h) => h.trim()).filter(Boolean);
          const start = blk.startHighlight ?? 0;
          const end = blk.endHighlight ?? cleanHighlights.length;
          const availBullets = end - start;
          const minKeep = start === 0 ? Math.min(2, availBullets) : 1;

          if (availBullets >= minKeep + 1) {
            const parts = measureExpSplitParts(blk.expIndex, widthKind, start);
            let splitEnd = start;
            let accH = gap + headingH + parts.headH + 6;
            for (let k = 0; k < availBullets; k++) {
              const bh = (parts.bulletHeights[k] ?? 18) + 4;
              if (usedH + accH + bh <= maxH) {
                accH += bh;
                splitEnd = start + k + 1;
              } else {
                break;
              }
            }

            if (splitEnd - start >= minKeep && splitEnd < end) {
              taken.push({
                ...blk,
                id: `${blk.id}__p${start}_${splitEnd}`,
                startHighlight: start,
                endHighlight: splitEnd,
              });
              usedH += accH;
              seenSections.add(blk.section);

              const contBlk: MainBlock = {
                id: `exp-${blk.expIndex}__cont_${splitEnd}`,
                kind: 'exp',
                expIndex: blk.expIndex,
                startHighlight: splitEnd,
                endHighlight: end,
                isContinuation: true,
                section: 'exp',
              };
              const restQueue = [contBlk, ...workingQueue.slice(idx + 1)];
              return { taken, rest: restQueue, usedH };
            }
          }
        }

        // If nothing has been placed on an empty page yet (extreme edge case: single giant indivisible block > sheetHeight),
        // force place 1 block so we never enter an infinite loop
        if (taken.length === 0 && initialHeaderOffsetH === 0) {
          taken.push(blk);
          usedH += needed;
          idx++;
        }

        return { taken, rest: workingQueue.slice(idx), usedH };
      }

      return { taken, rest: [], usedH };
    };

    const runPackWithOptions = (
      pageScaleOverride?: (pageIndex: number) => { gapScale: number; padYScale: number } | null
    ): PagePlan[] => {
      let sbQueue = [...sidebarBlocks];
      let mainQueue = [...baseMainBlocks];
      const plans: PagePlan[] = [];
      let pageIdx = 0;

      while ((sbQueue.length > 0 || mainQueue.length > 0) && pageIdx < 16) {
        const isFirst = pageIdx === 0;
        const rightHeaderH = isFirst && isTwoColRight ? twoColRightHeaderH : 0;
        const customOverride = pageScaleOverride ? pageScaleOverride(pageIdx) : null;
        const candidates: { gapScale: number; padYScale: number }[] = customOverride
          ? [customOverride]
          : [
              { gapScale: 1, padYScale: 1 },
              { gapScale: 0.84, padYScale: 1 },
              { gapScale: 0.72, padYScale: 1 },
            ];

        let chosenPlan: PagePlan | null = null;
        let chosenSbRest: SidebarBlock[] = sbQueue;
        let chosenMainRest: MainBlock[] = mainQueue;

        for (const { gapScale, padYScale } of candidates) {
          const availH = getPageAvailH(isFirst, gapScale, padYScale);
          const effectiveSectionGapPx = Math.max(5, Math.round(density.sectionGap * gapScale));

          // 1. Pack Sidebar on this page (if any remains)
          const rawSbPack = hasSidebarLayout
            ? packSidebarSlice(sbQueue, Math.max(24, availH - sbCardPadH), gapScale)
            : { taken: [] as SidebarBlock[], rest: sbQueue, usedH: 0 };
          const sbPack = {
            ...rawSbPack,
            usedH: rawSbPack.taken.length > 0 ? rawSbPack.usedH + sbCardPadH : 0,
          };

          // 2. If no sidebar blocks on this page -> entire page is 100% full width!
          if (sbPack.taken.length === 0) {
            const fullPack = packMainSlice(
              mainQueue,
              availH,
              'full',
              gapScale,
              rightHeaderH,
              true
            );
            const hasNextPage = fullPack.rest.length > 0 || sbPack.rest.length > 0;
            const voidH = availH - fullPack.usedH;

            chosenPlan = {
              sidebarBlocks: [],
              topMainBlocks: fullPack.taken,
              bottomMainBlocks: [],
              stretchSidebarFullHeight: false,
              compactGapScale: gapScale,
              padYScale,
              contentUsedH: fullPack.usedH,
            };
            chosenSbRest = sbPack.rest;
            chosenMainRest = fullPack.rest;

            if (!hasNextPage || voidH <= voidThresholdPx || customOverride) {
              break;
            }
            continue;
          }

          // 3. Sidebar HAS blocks on this page:
          const sidebarFinishedHere = sbPack.rest.length === 0;
          const canRunFullWidthBelow =
            sidebarFinishedHere &&
            availH - sbPack.usedH >= 115 &&
            !(
              isFirst &&
              (isTwoColLeft || isTwoColRight) &&
              packMainSlice(mainQueue, availH, 'narrow', gapScale, rightHeaderH, false).rest
                .length === 0
            );

          if (canRunFullWidthBelow) {
            const topTargetH = Math.max(sbPack.usedH + 22, rightHeaderH + 40);
            const topPack = packMainSlice(
              mainQueue,
              Math.min(availH, topTargetH),
              'narrow',
              gapScale,
              rightHeaderH,
              true
            );

            const rowPadExtra = isTwoColLeft || isTwoColRight
              ? Math.max(16, Math.round(30 * Math.max(0.6, gapScale)))
              : 8;
            const rowH = Math.max(sbPack.usedH, topPack.usedH);
            const remainingForBottomH = availH - rowH - effectiveSectionGapPx - rowPadExtra;

            let bottomTaken: MainBlock[] = [];
            let finalMainRest = topPack.rest;
            let bottomUsedH = 0;

            if (topPack.rest.length > 0 && remainingForBottomH >= 60) {
              const bottomPack = packMainSlice(
                topPack.rest,
                remainingForBottomH,
                'full',
                gapScale,
                0,
                true
              );
              bottomTaken = bottomPack.taken;
              finalMainRest = bottomPack.rest;
              bottomUsedH = bottomPack.usedH;
            }

            const totalUsedH =
              rowH + (bottomTaken.length > 0 ? effectiveSectionGapPx + bottomUsedH : 0);
            const hasNextPage = finalMainRest.length > 0 || sbPack.rest.length > 0;
            const voidH = availH - totalUsedH;

            if (
              bottomTaken.length === 0 &&
              finalMainRest.length > 0 &&
              isFirst &&
              (isTwoColLeft || isTwoColRight)
            ) {
              const fullColPack = packMainSlice(
                mainQueue,
                availH,
                'narrow',
                gapScale,
                rightHeaderH,
                true
              );
              const colUsedH = Math.max(sbPack.usedH, fullColPack.usedH);
              chosenPlan = {
                sidebarBlocks: sbPack.taken,
                topMainBlocks: fullColPack.taken,
                bottomMainBlocks: [],
                stretchSidebarFullHeight: true,
                compactGapScale: gapScale,
                padYScale,
                contentUsedH: colUsedH,
              };
              chosenSbRest = sbPack.rest;
              chosenMainRest = fullColPack.rest;
              if (
                fullColPack.rest.length === 0 ||
                availH - colUsedH <= voidThresholdPx ||
                customOverride
              ) {
                break;
              }
              continue;
            }

            chosenPlan = {
              sidebarBlocks: sbPack.taken,
              topMainBlocks: topPack.taken,
              bottomMainBlocks: bottomTaken,
              stretchSidebarFullHeight:
                (isTwoColLeft || isTwoColRight) && bottomTaken.length === 0 && !hasNextPage,
              compactGapScale: gapScale,
              padYScale,
              contentUsedH: totalUsedH,
            };
            chosenSbRest = sbPack.rest;
            chosenMainRest = finalMainRest;

            if (!hasNextPage || voidH <= voidThresholdPx || customOverride) {
              break;
            }
            continue;
          }

          // Standard 2-column page
          const topPack = packMainSlice(
            mainQueue,
            availH,
            'narrow',
            gapScale,
            rightHeaderH,
            true
          );
          const hasNextPage = topPack.rest.length > 0 || sbPack.rest.length > 0;
          const usedH = Math.max(sbPack.usedH, topPack.usedH);
          const voidH = availH - usedH;

          chosenPlan = {
            sidebarBlocks: sbPack.taken,
            topMainBlocks: topPack.taken,
            bottomMainBlocks: [],
            stretchSidebarFullHeight: isTwoColLeft || isTwoColRight,
            compactGapScale: gapScale,
            padYScale,
            contentUsedH: usedH,
          };
          chosenSbRest = sbPack.rest;
          chosenMainRest = topPack.rest;

          if (!hasNextPage || voidH <= voidThresholdPx || customOverride) {
            break;
          }
        }

        if (!chosenPlan) break;
        plans.push(chosenPlan);
        sbQueue = chosenSbRest;
        mainQueue = chosenMainRest;
        pageIdx++;
      }

      return plans;
    };

    let plans = runPackWithOptions();

    // Prevent a tiny orphan last page (< 15% of page height) by gently tightening gaps and margins
    // WITHOUT ever lowering the font size chosen by the client.
    if (plans.length >= 2) {
      const lastPlan = plans[plans.length - 1];
      const lastUsedH = lastPlan.contentUsedH ?? 0;
      if (lastUsedH > 0 && lastUsedH < smallLastPageThresholdPx) {
        const targetMaxPages = plans.length - 1;
        const penultimateIdx = plans.length - 2;
        const compactAttempts: { gapScale: number; padYScale: number; scope: 'penultimate' | 'all' }[] =
          [
            { gapScale: 0.76, padYScale: 0.84, scope: 'penultimate' },
            { gapScale: 0.64, padYScale: 0.72, scope: 'penultimate' },
            { gapScale: 0.54, padYScale: 0.62, scope: 'penultimate' },
            { gapScale: 0.68, padYScale: 0.76, scope: 'all' },
            { gapScale: 0.56, padYScale: 0.64, scope: 'all' },
            { gapScale: 0.48, padYScale: 0.54, scope: 'all' },
          ];

        for (const attempt of compactAttempts) {
          const candidatePlans = runPackWithOptions((idx) => {
            if (attempt.scope === 'penultimate') {
              return idx === penultimateIdx
                ? { gapScale: attempt.gapScale, padYScale: attempt.padYScale }
                : null;
            }
            return { gapScale: attempt.gapScale, padYScale: attempt.padYScale };
          });
          if (candidatePlans.length > 0 && candidatePlans.length <= targetMaxPages) {
            plans = candidatePlans;
            break;
          }
        }
      }
    }

    const finalPlans = plans.length > 0 ? plans : singlePagePlan;
    const signature = finalPlans
      .map(
        (p) =>
          `${p.compactGapScale}:${p.padYScale}:${p.stretchSidebarFullHeight}:${p.sidebarBlocks
            .map((b) => b.id)
            .join(',')}|${p.topMainBlocks.map((b) => b.id).join(',')}|${p.bottomMainBlocks
            .map((b) => b.id)
            .join(',')}`
      )
      .join('||');

    if (lastPlanSignatureRef.current !== signature) {
      lastPlanSignatureRef.current = signature;
      setPagePlans(finalPlans);
    }
  }, [
    singlePage,
    singlePagePlan,
    sidebarBlocks,
    baseMainBlocks,
    granularMetaBlocks,
    validExperiences,
    layout,
    accentColor,
    showAvatar,
    density,
    sheetHeight,
    sheetWidth,
    formatMeta.cvFormat,
    formatMeta.cvLanguage,
    formatMeta.pageFormat,
    hasSidebarLayout,
    isTopBanner,
    isTwoColLeft,
    isTwoColRight,
    isSwiss,
    contactItems.length,
    cv.fullName,
    cv.headline,
    extraSafetyPx,
  ]);

  const effectivePlans = useMemo(
    () => (singlePage ? singlePagePlan : pagePlans),
    [singlePage, singlePagePlan, pagePlans]
  );

  // Live DOM completeness + anti-clipping verification before displaying multiPageNotice
  useLayoutEffect(() => {
    if (singlePage) {
      setCompletenessVerified(true);
      onPageCountChange?.(1);
      return;
    }

    const container = internalCvRef.current;
    if (!container) return;

    const renderedKeys = new Set<string>();
    container.querySelectorAll<HTMLElement>('[data-cv-item]').forEach((el) => {
      const k = el.getAttribute('data-cv-item');
      if (k) renderedKeys.add(k);
    });
    container.querySelectorAll<HTMLElement>('[data-cv-subitem]').forEach((el) => {
      const k = el.getAttribute('data-cv-subitem');
      if (k) renderedKeys.add(k);
    });

    const allPresent = expectedItemKeys.every((k) => renderedKeys.has(k));

    let anyClipped = false;
    const pageEls = Array.from(container.querySelectorAll<HTMLElement>('[data-cv-page="true"]'));
    for (const pEl of pageEls) {
      if (pEl.scrollHeight > pEl.clientHeight + 3) {
        anyClipped = true;
        break;
      }
      const cols = pEl.querySelectorAll<HTMLElement>('[data-cv-col="true"]');
      for (const cEl of Array.from(cols)) {
        if (cEl.scrollHeight > cEl.clientHeight + 3) {
          anyClipped = true;
          break;
        }
      }
      if (anyClipped) break;
    }

    if ((!allPresent || anyClipped) && extraSafetyPx < 72) {
      setCompletenessVerified(false);
      setExtraSafetyPx((prev) => prev + 24);
      return;
    }

    const ok = allPresent && !anyClipped;
    setCompletenessVerified(ok);
    onPageCountChange?.(effectivePlans.length);
    onLayoutSettled?.({
      fontSize: density.baseFontPt,
      pageCount: effectivePlans.length,
      completenessVerified: ok,
    });
  }, [
    singlePage,
    effectivePlans,
    expectedItemKeys,
    extraSafetyPx,
    density.baseFontPt,
    onPageCountChange,
    onLayoutSettled,
  ]);

  const SectionHeading = ({
    title,
    icon: Icon,
    onDark = false,
    compact = false,
    inSidebar = false,
  }: {
    title: string;
    icon: React.ComponentType<{ className?: string }>;
    onDark?: boolean;
    compact?: boolean;
    inSidebar?: boolean;
  }) => {
    const fontSizePt = inSidebar
      ? Math.min(density.headingSizePt, density.bodySizePt + 1.5)
      : density.headingSizePt;
    return (
      <div
        className={`flex items-center ${inSidebar ? 'gap-1.5' : 'gap-2'} border-b ${
          compact ? 'pb-1 mb-1.5' : 'pb-1.5 mb-2'
        }`}
        style={{
          borderColor: onDark ? 'rgba(255,255,255,0.28)' : `${accentColor}45`,
        }}
      >
        <span
          className={`${inSidebar ? 'w-4 h-4' : 'w-5 h-5'} rounded-md flex items-center justify-center shrink-0`}
          style={{
            backgroundColor: onDark ? 'rgba(255,255,255,0.18)' : `${accentColor}16`,
            color: onDark ? '#ffffff' : accentColor,
          }}
        >
          <Icon className={inSidebar ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
        </span>
        <h3
          className={`font-extrabold uppercase ${
            inSidebar ? 'tracking-[0.025em]' : 'tracking-[0.055em]'
          } ${headingFontClass} min-w-0`}
          style={{
            color: onDark ? '#ffffff' : accentColor,
            fontSize: `${fontSizePt}pt`,
            lineHeight: 1.18,
          }}
        >
          {title}
        </h3>
      </div>
    );
  };

  const renderSummary = (boxed = false) => {
    if (!cv.summary?.trim()) return null;
    return (
      <section data-cv-item="summary">
        <SectionHeading title={headings.summary} icon={User} />
        <p
          className={`text-slate-700 ${boxed ? 'p-3 rounded-lg border' : ''}`}
          style={{
            ...summaryTextStyle,
            ...(boxed
              ? {
                  backgroundColor: `${accentColor}09`,
                  borderColor: `${accentColor}28`,
                }
              : {}),
          }}
        >
          {cv.summary}
        </p>
      </section>
    );
  };

  const renderExperienceItem = (
    expIdx: number,
    compactCards = false,
    opts?: { startHighlight?: number; endHighlight?: number; isContinuation?: boolean }
  ) => {
    const exp = validExperiences[expIdx];
    if (!exp) return null;
    const allHighlights = (exp.highlights || []).map((h) => h.trim()).filter(Boolean);
    const start = opts?.startHighlight ?? 0;
    const end = opts?.endHighlight ?? allHighlights.length;
    const sliceHighlights = allHighlights.slice(start, end);
    const isCont = Boolean(opts?.isContinuation) || start > 0;

    return (
      <div
        key={`${expIdx}-${start}`}
        data-cv-item={`exp-${expIdx}`}
        className={isCardSections || compactCards ? 'p-2.5 rounded-lg border relative' : 'relative'}
        style={
          isCardSections || compactCards
            ? {
                backgroundColor: `${accentColor}06`,
                borderColor: `${accentColor}22`,
              }
            : undefined
        }
      >
        {isTimeline && (
          <span
            className="absolute -left-[25px] top-1.5 w-3 h-3 rounded-full border-2 border-white shadow-xs"
            style={{ backgroundColor: accentColor }}
          />
        )}
        {!isCont ? (
          <>
            {(exp.role?.trim() || exp.period?.trim()) && (
              <div className="flex items-baseline justify-between gap-2">
                {exp.role?.trim() ? (
                  <p className="font-bold text-slate-900 leading-snug" style={expTitleStyle}>
                    {exp.role}
                  </p>
                ) : (
                  <span />
                )}
                {exp.period?.trim() && (
                  <span
                    className="font-semibold px-2 py-0.5 rounded whitespace-nowrap shrink-0"
                    style={{
                      ...badgeTextStyle,
                      backgroundColor: `${accentColor}12`,
                      color: accentColor,
                    }}
                  >
                    {formatCvPeriodForFormat(exp.period, cv)}
                  </span>
                )}
              </div>
            )}
            {(exp.company?.trim() || exp.location?.trim()) && (
              <p className="font-semibold mt-0.5" style={{ ...metaTextStyle, color: accentColor }}>
                {exp.company}
                {exp.company?.trim() && exp.location?.trim() ? ' — ' : ''}
                <span className="text-slate-600 font-medium">{exp.location}</span>
              </p>
            )}
          </>
        ) : (
          (exp.role?.trim() || exp.company?.trim()) && (
            <p className="font-semibold text-slate-500 italic mb-1" style={metaTextStyle}>
              {[exp.role, exp.company].filter(Boolean).join(' — ')} (
              {formatMeta.headingLanguage === 'en' ? 'cont.' : 'suite'})
            </p>
          )
        )}

        {sliceHighlights.length > 0 && (
          <ul className={`${isCont ? '' : 'mt-1.5'} space-y-1 text-slate-700`} style={bodyTextStyle}>
            {sliceHighlights.map((h, i) => {
              const absIdx = start + i;
              return (
                <li
                  key={absIdx}
                  data-cv-subitem={`exp-${expIdx}-h-${absIdx}`}
                  className="flex items-start gap-1.5"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full mt-[7px] shrink-0"
                    style={{ backgroundColor: accentColor }}
                  />
                  <span>{h}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  const renderEducationItem = (eduIdx: number, inCard = false, inDarkSidebar = false) => {
    const edu = validEducation[eduIdx];
    if (!edu) return null;
    return (
      <div
        key={eduIdx}
        data-cv-item={`edu-${eduIdx}`}
        className={inCard ? 'p-2.5 rounded-lg border' : ''}
        style={
          inCard
            ? { backgroundColor: `${accentColor}06`, borderColor: `${accentColor}22` }
            : undefined
        }
      >
        {(edu.degree?.trim() || edu.period?.trim()) && (
          <div className="flex items-baseline justify-between gap-2">
            {edu.degree?.trim() ? (
              <p
                className={`font-bold leading-snug ${inDarkSidebar ? 'text-white' : 'text-slate-900'}`}
                style={expTitleStyle}
              >
                {edu.degree}
              </p>
            ) : (
              <span />
            )}
            {edu.period?.trim() && (
              <span
                className={`font-semibold whitespace-nowrap shrink-0 ${
                  inDarkSidebar ? 'text-white/80' : 'text-slate-500'
                }`}
                style={badgeTextStyle}
              >
                {formatCvPeriodForFormat(edu.period, cv)}
              </span>
            )}
          </div>
        )}
        {edu.school?.trim() && (
          <p
            className="font-semibold mt-0.5"
            style={{ ...metaTextStyle, color: inDarkSidebar ? 'rgba(255,255,255,0.9)' : accentColor }}
          >
            {edu.school}
          </p>
        )}
        {edu.details?.trim() && (
          <p
            className={`mt-0.5 ${inDarkSidebar ? 'text-white/80' : 'text-slate-600'}`}
            style={metaTextStyle}
          >
            {edu.details}
          </p>
        )}
      </div>
    );
  };

  const renderProjectItem = (projIdx: number) => {
    const proj = validProjects[projIdx];
    if (!proj) return null;
    return (
      <div
        key={projIdx}
        data-cv-item={`proj-${projIdx}`}
        className="p-2.5 rounded-lg border"
        style={{
          backgroundColor: `${accentColor}07`,
          borderColor: `${accentColor}24`,
        }}
      >
        {(proj.title?.trim() || proj.role?.trim() || proj.period?.trim()) && (
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-bold text-slate-900" style={expTitleStyle}>
              {proj.title}
              {proj.role?.trim() ? (
                <span className="font-semibold" style={{ color: accentColor }}>
                  {proj.title?.trim() ? ' · ' : ''}
                  {proj.role}
                </span>
              ) : null}
            </p>
            {proj.period?.trim() && (
              <span
                className="font-medium text-slate-500 whitespace-nowrap shrink-0"
                style={badgeTextStyle}
              >
                {formatCvPeriodForFormat(proj.period, cv)}
              </span>
            )}
          </div>
        )}
        {proj.description?.trim() && (
          <p className="text-slate-700 mt-0.5" style={bodyTextStyle}>
            {proj.description}
          </p>
        )}
      </div>
    );
  };

  const renderSingleSkillItem = (
    sk: { name: string; level: number | null },
    idx: number,
    inDarkSidebar: boolean,
    styleVariant: 'bars' | 'dots' | 'pills' = 'bars'
  ) => {
    if (formatMeta.hideSkillBars || !hasAnyExplicitSkillLevel) {
      return (
        <div
          key={idx}
          data-cv-item={`skill-${idx}`}
          className={`flex items-start gap-1.5 leading-snug ${
            inDarkSidebar ? 'text-white/95' : 'text-slate-700 font-medium'
          }`}
          style={metaTextStyle}
        >
          <span
            className="w-1.5 h-1.5 rounded-full mt-[5px] shrink-0"
            style={{
              backgroundColor: inDarkSidebar ? 'rgba(255,255,255,0.75)' : accentColor,
            }}
          />
          <span>{sk.name}</span>
        </div>
      );
    }

    if (styleVariant === 'dots' && !inDarkSidebar) {
      const filledDots =
        sk.level !== null ? Math.max(1, Math.min(5, Math.round(sk.level / 20))) : 0;
      return (
        <div
          key={idx}
          data-cv-item={`skill-${idx}`}
          className="flex items-center justify-between gap-2"
        >
          <span className="font-medium text-slate-800 truncate" style={metaTextStyle}>
            {sk.name}
          </span>
          {sk.level !== null && (
            <div className="flex items-center gap-1 shrink-0">
              {[1, 2, 3, 4, 5].map((dot) => (
                <span
                  key={dot}
                  className="w-2 h-2 rounded-full"
                  style={{
                    backgroundColor: dot <= filledDots ? accentColor : `${accentColor}22`,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      );
    }

    if (styleVariant === 'pills' && !inDarkSidebar) {
      return (
        <div
          key={idx}
          data-cv-item={`skill-${idx}`}
          className="px-2 py-1.5 rounded-md border"
          style={{
            borderColor: `${accentColor}28`,
            backgroundColor: `${accentColor}0A`,
          }}
        >
          <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-slate-800">
            <span className="truncate">{sk.name}</span>
            {sk.level !== null && <span style={{ color: accentColor }}>{sk.level}%</span>}
          </div>
          {sk.level !== null && (
            <div
              className="mt-1 h-1 rounded-full overflow-hidden"
              style={{ backgroundColor: `${accentColor}20` }}
            >
              <div
                className="h-full rounded-full"
                style={{ width: `${sk.level}%`, backgroundColor: accentColor }}
              />
            </div>
          )}
        </div>
      );
    }

    return (
      <div key={idx} data-cv-item={`skill-${idx}`}>
        <div className="flex items-center justify-between gap-2" style={metaTextStyle}>
          <span
            className={`truncate font-medium ${inDarkSidebar ? 'text-white/95' : 'text-slate-800'}`}
          >
            {sk.name}
          </span>
          {sk.level !== null && (
            <span
              className={`text-[9.5px] font-semibold shrink-0 ${
                inDarkSidebar ? 'text-white/75' : 'text-slate-500'
              }`}
            >
              {sk.level}%
            </span>
          )}
        </div>
        {sk.level !== null && (
          <div
            className="mt-1 h-1.5 w-full rounded-full overflow-hidden"
            style={{
              backgroundColor: inDarkSidebar ? 'rgba(255,255,255,0.2)' : `${accentColor}1E`,
            }}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${sk.level}%`,
                backgroundColor:
                  inDarkSidebar && layout === 'creative-ribbon'
                    ? accentColor
                    : inDarkSidebar
                    ? '#ffffff'
                    : accentColor,
              }}
            />
          </div>
        )}
      </div>
    );
  };

  const renderSingleLanguageItem = (
    rawLang: string,
    idx: number,
    inDarkSidebar: boolean,
    styleVariant: 'bars' | 'dots' | 'pills' = 'bars'
  ) => {
    if (formatMeta.hideSkillBars) {
      const { display } = formatLanguageDisplayLabel(rawLang, formatMeta.headingLanguage);
      return (
        <div
          key={idx}
          data-cv-item={`lang-${idx}`}
          className={`flex items-start gap-1.5 leading-snug ${
            inDarkSidebar ? 'text-white/95' : 'text-slate-700 font-medium'
          }`}
          style={metaTextStyle}
        >
          <span
            className="w-1.5 h-1.5 rounded-full mt-[5px] shrink-0"
            style={{
              backgroundColor: inDarkSidebar ? 'rgba(255,255,255,0.75)' : accentColor,
            }}
          />
          <span>{display}</span>
        </div>
      );
    }

    const { display, dots, pct, hasLevel } = formatLanguageDisplayLabel(
      rawLang,
      formatMeta.headingLanguage
    );
    if (styleVariant === 'dots' && !inDarkSidebar) {
      return (
        <div
          key={idx}
          data-cv-item={`lang-${idx}`}
          className="flex items-center justify-between gap-2"
        >
          <span className="text-slate-700 font-medium leading-snug" style={metaTextStyle}>
            {display}
          </span>
          {hasLevel && (
            <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((dot) => (
                <span
                  key={dot}
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: dot <= dots ? accentColor : `${accentColor}22`,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      );
    }

    return (
      <div key={idx} data-cv-item={`lang-${idx}`}>
        <p
          className={`leading-snug ${inDarkSidebar ? 'text-white/95' : 'text-slate-700 font-medium'}`}
          style={metaTextStyle}
        >
          {display}
        </p>
        {hasLevel && (
          <div
            className="mt-1 h-1 w-full rounded-full overflow-hidden"
            style={{
              backgroundColor: inDarkSidebar ? 'rgba(255,255,255,0.2)' : `${accentColor}1E`,
            }}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${pct}%`,
                backgroundColor:
                  inDarkSidebar && layout === 'creative-ribbon'
                    ? accentColor
                    : inDarkSidebar
                    ? 'rgba(255,255,255,0.88)'
                    : accentColor,
              }}
            />
          </div>
        )}
      </div>
    );
  };

  const renderContactLabel = (
    item: { kind: 'email' | 'phone' | 'location' | 'website'; label: string },
    inNarrowCol: boolean,
    alignRight = false
  ) => {
    const clean = item.label.trim();
    if (item.kind === 'phone') {
      const phoneSegments = clean.split(/(\s*[/|;\n]+\s*)/).filter(Boolean);
      const hasMulti = phoneSegments.length > 1;
      const phoneFontPt = inNarrowCol
        ? clean.length > 18
          ? Math.max(7.2, density.metaSizePt - 1.5)
          : Math.max(7.6, density.metaSizePt - 1)
        : undefined;
      if (hasMulti) {
        return (
          <span
            className={`inline-flex flex-wrap gap-x-1 leading-snug min-w-0 ${
              alignRight ? 'justify-end' : ''
            }`}
            style={phoneFontPt ? { fontSize: `${phoneFontPt}pt` } : undefined}
          >
            {phoneSegments.map((seg, idx) => (
              <span key={idx} className="whitespace-nowrap">
                {seg.trim()}
              </span>
            ))}
          </span>
        );
      }
      return (
        <span
          className="whitespace-nowrap leading-snug"
          style={phoneFontPt ? { fontSize: `${phoneFontPt}pt` } : undefined}
        >
          {clean}
        </span>
      );
    }

    if (item.kind === 'email') {
      const atIdx = clean.indexOf('@');
      const emailFontPt = inNarrowCol
        ? clean.length > 28
          ? Math.max(7.0, density.metaSizePt - 1.8)
          : clean.length > 22
          ? Math.max(7.4, density.metaSizePt - 1.4)
          : Math.max(7.8, density.metaSizePt - 1.0)
        : undefined;
      if (atIdx > 0) {
        const localPart = clean.slice(0, atIdx);
        const domainPart = clean.slice(atIdx + 1);
        return (
          <span
            className={`inline-flex flex-wrap leading-snug min-w-0 ${alignRight ? 'justify-end' : ''}`}
            style={emailFontPt ? { fontSize: `${emailFontPt}pt` } : undefined}
          >
            <span className="whitespace-nowrap">{localPart}@</span>
            <span className="whitespace-nowrap">{domainPart}</span>
          </span>
        );
      }
      return (
        <span
          className="whitespace-nowrap leading-snug"
          style={emailFontPt ? { fontSize: `${emailFontPt}pt` } : undefined}
        >
          {clean}
        </span>
      );
    }

    if (item.kind === 'website') {
      const siteFontPt = inNarrowCol
        ? clean.length > 26
          ? Math.max(7.2, density.metaSizePt - 1.5)
          : Math.max(7.6, density.metaSizePt - 1)
        : undefined;
      const segments = clean.split('/');
      return (
        <span
          className="leading-snug break-words min-w-0"
          style={siteFontPt ? { fontSize: `${siteFontPt}pt` } : undefined}
        >
          {segments.map((seg, i) => (
            <React.Fragment key={i}>
              {i > 0 && '/'}
              {i > 0 && <wbr />}
              {seg}
            </React.Fragment>
          ))}
        </span>
      );
    }

    return <span className="leading-snug break-words min-w-0">{clean}</span>;
  };

  const renderSingleCertItem = (cert: string, idx: number, inDarkSidebar: boolean) => {
    const parsed = parseCertificationEntry(cert);
    const rawFormattedDate = parsed.date ? formatCvPeriodForFormat(parsed.date, normalizedCv) : '';
    const formattedDate = rawFormattedDate ? keepCertificationDateTogether(rawFormattedDate) : '';
    return (
      <div key={idx} data-cv-item={`cert-${idx}`} className="leading-snug">
        <p
          className={`font-semibold flex items-start gap-1.5 ${
            inDarkSidebar ? 'text-white' : 'text-slate-900'
          }`}
          style={metaTextStyle}
        >
          <span
            className="w-1.5 h-1.5 rounded-full mt-[5px] shrink-0"
            style={{
              backgroundColor: inDarkSidebar ? 'rgba(255,255,255,0.75)' : accentColor,
            }}
          />
          <span>{parsed.title || cert}</span>
        </p>
        {parsed.issuer && (
          <p
            className={`pl-3 ${inDarkSidebar ? 'text-white/90' : 'font-medium'}`}
            style={{
              ...metaTextStyle,
              color: inDarkSidebar ? 'rgba(255,255,255,0.88)' : accentColor,
            }}
          >
            {parsed.issuer}
          </p>
        )}
        {formattedDate && (
          <p
            className={`pl-3 ${formattedDate.length <= 26 ? 'whitespace-nowrap ' : ''}${
              inDarkSidebar ? 'text-white/75' : 'text-slate-500'
            }`}
            style={badgeTextStyle}
          >
            {formattedDate}
          </p>
        )}
      </div>
    );
  };

  const renderQualitiesChips = (inDarkSidebar: boolean) => (
    <div className="flex flex-wrap gap-1.5">
      {validQualities.map((q, idx) => (
        <span
          key={idx}
          data-cv-item={`qual-${idx}`}
          className="text-[10px] font-semibold px-2 py-0.5 rounded-md"
          style={{
            backgroundColor: inDarkSidebar ? 'rgba(255,255,255,0.16)' : `${accentColor}12`,
            color: inDarkSidebar ? '#ffffff' : accentColor,
            border: inDarkSidebar
              ? '1px solid rgba(255,255,255,0.24)'
              : `1px solid ${accentColor}30`,
          }}
        >
          {q}
        </span>
      ))}
    </div>
  );

  const renderInterestsLine = (inDarkSidebar: boolean) => (
    <p className={inDarkSidebar ? 'text-white/85' : 'text-slate-700'} style={metaTextStyle}>
      {validInterests.map((interest, idx) => (
        <React.Fragment key={idx}>
          {idx > 0 && '  ·  '}
          <span data-cv-item={`interest-${idx}`}>{interest}</span>
        </React.Fragment>
      ))}
    </p>
  );

  // Classic 2-col meta grid at end of single-column CVs when it fits whole
  const renderSingleColMetaGrid = (gapScale = 1) => {
    if (!hasSingleColMetaGridContent) return null;
    const hasLeftCol = validCertifications.length > 0 || validInterests.length > 0;
    const skillVariant = isCardSections || isAts ? 'pills' : 'dots';
    const langVariant = isCardSections || isAts ? 'bars' : 'dots';
    const colGapPx = Math.max(5, Math.round((density.itemGap + 2) * gapScale));
    const topPadPx = Math.max(5, Math.round(10 * gapScale));
    return (
      <div
        className="grid grid-cols-12 gap-5 border-t border-slate-200/80"
        style={{ paddingTop: `${topPadPx}px` }}
      >
        {hasLeftCol && (
          <div className="col-span-6 flex flex-col" style={{ gap: `${colGapPx}px` }}>
            {validCertifications.length > 0 && (
              <section>
                <SectionHeading title={headings.certifications} icon={Award} compact />
                <div className="space-y-1.5">
                  {validCertifications.map((cert, idx) => renderSingleCertItem(cert, idx, false))}
                </div>
              </section>
            )}
            {validInterests.length > 0 && (
              <section>
                <SectionHeading title={headings.interests} icon={Heart} compact />
                {renderInterestsLine(false)}
              </section>
            )}
          </div>
        )}

        <div
          className={`${hasLeftCol ? 'col-span-6' : 'col-span-12'} flex flex-col`}
          style={{ gap: `${colGapPx}px` }}
        >
          {explicitSkillEntries.length > 0 && (
            <section>
              <SectionHeading title={headings.skills} icon={Sparkles} compact />
              <div
                className={
                  skillVariant === 'pills' && !formatMeta.hideSkillBars && hasAnyExplicitSkillLevel
                    ? 'grid grid-cols-2 gap-1.5'
                    : 'space-y-1.5'
                }
              >
                {explicitSkillEntries.map((sk, idx) =>
                  renderSingleSkillItem(sk, idx, false, skillVariant)
                )}
              </div>
            </section>
          )}
          {validLanguages.length > 0 && (
            <section>
              <SectionHeading title={headings.languages} icon={Languages} compact />
              <div className="space-y-1.5">
                {validLanguages.map((lang, idx) =>
                  renderSingleLanguageItem(lang, idx, false, langVariant)
                )}
              </div>
            </section>
          )}
          {validQualities.length > 0 && (
            <section>
              <SectionHeading title={headings.qualities} icon={CheckCircle2} compact />
              {renderQualitiesChips(false)}
            </section>
          )}
        </div>
      </div>
    );
  };

  // Render an ordered list of SidebarBlocks assigned to a given page
  const renderSidebarBlocks = (
    blocks: SidebarBlock[],
    opts: { inDarkSidebar: boolean; skillVariant: 'bars' | 'dots' | 'pills'; gapScale?: number }
  ) => {
    if (blocks.length === 0) return null;
    const gapScale = opts.gapScale ?? 1;

    type SbSegment =
      | { type: 'identity' }
      | { type: 'edu-group'; items: Extract<SidebarBlock, { kind: 'sb-edu' }>[] }
      | { type: 'skill-group'; items: Extract<SidebarBlock, { kind: 'sb-skill' }>[] }
      | { type: 'lang-group'; items: Extract<SidebarBlock, { kind: 'sb-lang' }>[] }
      | { type: 'qualities' }
      | { type: 'cert-group'; items: Extract<SidebarBlock, { kind: 'sb-cert' }>[] }
      | { type: 'interests' };

    const segments: SbSegment[] = [];
    for (const b of blocks) {
      const last = segments[segments.length - 1];
      if (b.kind === 'sb-identity') {
        segments.push({ type: 'identity' });
      } else if (b.kind === 'sb-edu') {
        if (last && last.type === 'edu-group') last.items.push(b);
        else segments.push({ type: 'edu-group', items: [b] });
      } else if (b.kind === 'sb-skill') {
        if (last && last.type === 'skill-group') last.items.push(b);
        else segments.push({ type: 'skill-group', items: [b] });
      } else if (b.kind === 'sb-lang') {
        if (last && last.type === 'lang-group') last.items.push(b);
        else segments.push({ type: 'lang-group', items: [b] });
      } else if (b.kind === 'sb-qualities') {
        segments.push({ type: 'qualities' });
      } else if (b.kind === 'sb-cert') {
        if (last && last.type === 'cert-group') last.items.push(b);
        else segments.push({ type: 'cert-group', items: [b] });
      } else if (b.kind === 'sb-interests') {
        segments.push({ type: 'interests' });
      }
    }

    const contSuffix = formatMeta.headingLanguage === 'en' ? ' (cont.)' : ' (suite)';

    return (
      <div
        className="flex flex-col"
        style={{ gap: `${Math.max(5, Math.round((density.sectionGap - 2) * gapScale))}px` }}
      >
        {segments.map((seg, idx) => {
          if (seg.type === 'identity') {
            return (
              <div
                key={`sb-id-${idx}`}
                className="flex flex-col"
                style={{ gap: `${Math.max(10, density.itemGap)}px` }}
              >
                {showAvatar && (
                  <div className="flex justify-center pt-1">
                    <AvatarBlock
                      cv={cv}
                      accentColor={accentColor}
                      shape={layout === 'photo-circle-left' ? 'circle' : 'rounded'}
                      sizeClass="w-28 h-28"
                      onDark
                      priority={priority}
                    />
                  </div>
                )}

                <div className={showAvatar ? 'text-center' : 'text-left pt-1'}>
                  {displayFullName && (
                    <h1
                      className={`font-extrabold leading-tight tracking-tight ${headingFontClass}`}
                      style={{ fontSize: `${density.sidebarNameSizePt}pt` }}
                    >
                      {displayFullName}
                    </h1>
                  )}
                  {displayHeadline && (
                    <p
                      className="mt-1.5 font-semibold text-white/90 leading-snug"
                      style={{ fontSize: `${density.headlineSizePt}pt` }}
                    >
                      {displayHeadline}
                    </p>
                  )}
                </div>

                {contactItems.length > 0 && (
                  <div
                    className="space-y-1.5 text-white/90 border-t border-white/25 pt-3"
                    style={metaTextStyle}
                  >
                    {contactItems.map((item, i) => {
                      const Icon = item.icon;
                      return (
                        <div key={i} className="flex items-start gap-2 min-w-0">
                          <Icon className="w-3.5 h-3.5 text-white/80 shrink-0 mt-0.5" />
                          {renderContactLabel(item, true)}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          if (seg.type === 'edu-group') {
            const isCont = seg.items[0].eduIndex > 0;
            return (
              <section key={`sb-ed-${idx}`}>
                <SectionHeading
                  title={isCont ? headings.educationCont : headings.education}
                  icon={GraduationCap}
                  onDark={opts.inDarkSidebar}
                  inSidebar
                />
                <div
                  className="flex flex-col"
                  style={{ gap: `${Math.max(4, Math.round((density.itemGap - 1) * gapScale))}px` }}
                >
                  {seg.items.map((it) => renderEducationItem(it.eduIndex, false, opts.inDarkSidebar))}
                </div>
              </section>
            );
          }

          if (seg.type === 'skill-group') {
            const isCont = seg.items[0].skillIndex > 0;
            return (
              <section key={`sb-sk-${idx}`}>
                <SectionHeading
                  title={`${headings.skills}${isCont ? contSuffix : ''}`}
                  icon={Sparkles}
                  onDark={opts.inDarkSidebar}
                  compact
                  inSidebar
                />
                <div className="space-y-1.5">
                  {seg.items.map((it) => {
                    const sk = explicitSkillEntries[it.skillIndex];
                    return sk
                      ? renderSingleSkillItem(sk, it.skillIndex, opts.inDarkSidebar, opts.skillVariant)
                      : null;
                  })}
                </div>
              </section>
            );
          }

          if (seg.type === 'lang-group') {
            const isCont = seg.items[0].langIndex > 0;
            return (
              <section key={`sb-lg-${idx}`}>
                <SectionHeading
                  title={`${headings.languages}${isCont ? contSuffix : ''}`}
                  icon={Languages}
                  onDark={opts.inDarkSidebar}
                  compact
                  inSidebar
                />
                <div className="space-y-1.5">
                  {seg.items.map((it) => {
                    const rawLang = validLanguages[it.langIndex];
                    return rawLang !== undefined
                      ? renderSingleLanguageItem(
                          rawLang,
                          it.langIndex,
                          opts.inDarkSidebar,
                          opts.skillVariant
                        )
                      : null;
                  })}
                </div>
              </section>
            );
          }

          if (seg.type === 'qualities') {
            return (
              <section key={`sb-q-${idx}`}>
                <SectionHeading
                  title={headings.qualities}
                  icon={CheckCircle2}
                  onDark={opts.inDarkSidebar}
                  compact
                  inSidebar
                />
                {renderQualitiesChips(opts.inDarkSidebar)}
              </section>
            );
          }

          if (seg.type === 'cert-group') {
            const isCont = seg.items[0].certIndex > 0;
            return (
              <section key={`sb-c-${idx}`}>
                <SectionHeading
                  title={`${headings.certifications}${isCont ? contSuffix : ''}`}
                  icon={Award}
                  onDark={opts.inDarkSidebar}
                  compact
                  inSidebar
                />
                <div
                  className="flex flex-col"
                  style={{ gap: `${Math.max(4, Math.round(6 * gapScale))}px` }}
                >
                  {seg.items.map((it) => {
                    const cert = validCertifications[it.certIndex];
                    return cert !== undefined
                      ? renderSingleCertItem(cert, it.certIndex, opts.inDarkSidebar)
                      : null;
                  })}
                </div>
              </section>
            );
          }

          if (seg.type === 'interests') {
            return (
              <section key={`sb-int-${idx}`}>
                <SectionHeading
                  title={headings.interests}
                  icon={Heart}
                  onDark={opts.inDarkSidebar}
                  compact
                  inSidebar
                />
                {renderInterestsLine(opts.inDarkSidebar)}
              </section>
            );
          }

          return null;
        })}
      </div>
    );
  };

  // Render an ordered list of MainBlocks assigned to a given page/zone cleanly with grouped headings
  const renderMainBlocks = (
    blocks: MainBlock[],
    opts: {
      boxedSummary: boolean;
      compactExpCards: boolean;
      compactEduCards?: boolean;
      gapScale?: number;
    }
  ) => {
    if (blocks.length === 0) return null;
    const gapScale = opts.gapScale ?? 1;
    const contSuffix = formatMeta.headingLanguage === 'en' ? ' (cont.)' : ' (suite)';

    type Segment =
      | { type: 'single'; block: MainBlock }
      | { type: 'exp-group'; blocks: Extract<MainBlock, { kind: 'exp' }>[] }
      | { type: 'edu-group'; blocks: Extract<MainBlock, { kind: 'edu' }>[] }
      | { type: 'proj-group'; blocks: Extract<MainBlock, { kind: 'proj' }>[] }
      | { type: 'mc-cert-group'; blocks: Extract<MainBlock, { kind: 'mc-cert-pair' }>[] }
      | { type: 'mc-skill-group'; blocks: Extract<MainBlock, { kind: 'mc-skill-pair' }>[] }
      | { type: 'mc-lang-group'; blocks: Extract<MainBlock, { kind: 'mc-lang-pair' }>[] };

    const segments: Segment[] = [];
    for (const b of blocks) {
      const last = segments[segments.length - 1];
      if (b.kind === 'exp') {
        if (last && last.type === 'exp-group') last.blocks.push(b);
        else segments.push({ type: 'exp-group', blocks: [b] });
      } else if (b.kind === 'edu') {
        if (last && last.type === 'edu-group') last.blocks.push(b);
        else segments.push({ type: 'edu-group', blocks: [b] });
      } else if (b.kind === 'proj') {
        if (last && last.type === 'proj-group') last.blocks.push(b);
        else segments.push({ type: 'proj-group', blocks: [b] });
      } else if (b.kind === 'mc-cert-pair') {
        if (last && last.type === 'mc-cert-group') last.blocks.push(b);
        else segments.push({ type: 'mc-cert-group', blocks: [b] });
      } else if (b.kind === 'mc-skill-pair') {
        if (last && last.type === 'mc-skill-group') last.blocks.push(b);
        else segments.push({ type: 'mc-skill-group', blocks: [b] });
      } else if (b.kind === 'mc-lang-pair') {
        if (last && last.type === 'mc-lang-group') last.blocks.push(b);
        else segments.push({ type: 'mc-lang-group', blocks: [b] });
      } else {
        segments.push({ type: 'single', block: b });
      }
    }

    const sectionGapPx = Math.max(5, Math.round(density.sectionGap * gapScale));
    const itemGapPx = Math.max(3, Math.round(density.itemGap * gapScale));

    return (
      <div className="flex flex-col" style={{ gap: `${sectionGapPx}px` }}>
        {segments.map((seg, sIdx) => {
          if (seg.type === 'single') {
            if (seg.block.kind === 'summary') {
              return <React.Fragment key={`s-${sIdx}`}>{renderSummary(opts.boxedSummary)}</React.Fragment>;
            }
            if (seg.block.kind === 'meta-grid') {
              return (
                <React.Fragment key={`mg-${sIdx}`}>
                  {renderSingleColMetaGrid(gapScale)}
                </React.Fragment>
              );
            }
            if (seg.block.kind === 'mc-qualities') {
              return (
                <section key={`mcq-${sIdx}`}>
                  <SectionHeading title={headings.qualities} icon={CheckCircle2} compact />
                  {renderQualitiesChips(false)}
                </section>
              );
            }
            if (seg.block.kind === 'mc-interests') {
              return (
                <section key={`mci-${sIdx}`}>
                  <SectionHeading title={headings.interests} icon={Heart} compact />
                  {renderInterestsLine(false)}
                </section>
              );
            }
            return null;
          }

          if (seg.type === 'exp-group') {
            const firstExp = seg.blocks[0];
            const isCont = firstExp.expIndex > 0 || Boolean(firstExp.startHighlight);
            return (
              <section key={`eg-${sIdx}`}>
                <SectionHeading
                  title={isCont ? headings.experienceCont : headings.experience}
                  icon={Briefcase}
                />
                <div
                  className={isTimeline ? 'relative pl-4.5 border-l-2 flex flex-col' : 'flex flex-col'}
                  style={{
                    gap: `${itemGapPx}px`,
                    ...(isTimeline ? { borderColor: `${accentColor}45` } : {}),
                  }}
                >
                  {seg.blocks.map((eb) =>
                    renderExperienceItem(eb.expIndex, opts.compactExpCards, {
                      startHighlight: eb.startHighlight,
                      endHighlight: eb.endHighlight,
                      isContinuation: eb.isContinuation,
                    })
                  )}
                </div>
              </section>
            );
          }

          if (seg.type === 'edu-group') {
            const isCont = seg.blocks[0].eduIndex > 0;
            return (
              <section key={`edug-${sIdx}`}>
                <SectionHeading
                  title={isCont ? headings.educationCont : headings.education}
                  icon={GraduationCap}
                />
                <div className="flex flex-col" style={{ gap: `${Math.max(5, itemGapPx - 1)}px` }}>
                  {seg.blocks.map((ed) => renderEducationItem(ed.eduIndex, opts.compactEduCards))}
                </div>
              </section>
            );
          }

          if (seg.type === 'proj-group') {
            const isCont = seg.blocks[0].projIndex > 0;
            return (
              <section key={`pg-${sIdx}`}>
                <SectionHeading
                  title={isCont ? headings.projectsCont : headings.projects}
                  icon={FolderKanban}
                />
                <div className="flex flex-col" style={{ gap: `${Math.max(5, itemGapPx - 2)}px` }}>
                  {seg.blocks.map((pr) => renderProjectItem(pr.projIndex))}
                </div>
              </section>
            );
          }

          if (seg.type === 'mc-cert-group') {
            const firstIdx = seg.blocks[0].indices[0] ?? 0;
            const isCont = firstIdx > 0;
            return (
              <section key={`mcc-${sIdx}`}>
                <SectionHeading
                  title={`${headings.certifications}${isCont ? contSuffix : ''}`}
                  icon={Award}
                  compact
                />
                <div
                  className="grid grid-cols-2 gap-x-6"
                  style={{ rowGap: `${Math.max(4, Math.round(6 * gapScale))}px` }}
                >
                  {seg.blocks.flatMap((b) =>
                    b.indices.map((ci) => {
                      const cert = validCertifications[ci];
                      return cert !== undefined ? renderSingleCertItem(cert, ci, false) : null;
                    })
                  )}
                </div>
              </section>
            );
          }

          if (seg.type === 'mc-skill-group') {
            const firstIdx = seg.blocks[0].indices[0] ?? 0;
            const isCont = firstIdx > 0;
            const skillVariant = isCardSections || isAts ? 'pills' : 'dots';
            return (
              <section key={`mcs-${sIdx}`}>
                <SectionHeading
                  title={`${headings.skills}${isCont ? contSuffix : ''}`}
                  icon={Sparkles}
                  compact
                />
                <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                  {seg.blocks.flatMap((b) =>
                    b.indices.map((si) => {
                      const sk = explicitSkillEntries[si];
                      return sk ? renderSingleSkillItem(sk, si, false, skillVariant) : null;
                    })
                  )}
                </div>
              </section>
            );
          }

          if (seg.type === 'mc-lang-group') {
            const firstIdx = seg.blocks[0].indices[0] ?? 0;
            const isCont = firstIdx > 0;
            const langVariant = isCardSections || isAts ? 'bars' : 'dots';
            return (
              <section key={`mcl-${sIdx}`}>
                <SectionHeading
                  title={`${headings.languages}${isCont ? contSuffix : ''}`}
                  icon={Languages}
                  compact
                />
                <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                  {seg.blocks.flatMap((b) =>
                    b.indices.map((li) => {
                      const rawLang = validLanguages[li];
                      return rawLang !== undefined
                        ? renderSingleLanguageItem(rawLang, li, false, langVariant)
                        : null;
                    })
                  )}
                </div>
              </section>
            );
          }

          return null;
        })}
      </div>
    );
  };

  const displayFullName = cv.fullName?.trim() || (isCompletelyEmptyCv ? headings.emptyFullName : '');
  const displayHeadline = cv.headline?.trim() || (isCompletelyEmptyCv ? headings.emptyHeadline : '');

  // Shared Headers for Page 1 & Measurement
  const twoColRightHeader = (
    <header className="pb-3.5 border-b-2" style={{ borderColor: accentColor }}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          {displayFullName && (
            <h1
              className={`font-extrabold text-slate-900 leading-tight ${headingFontClass}`}
              style={{ fontSize: `${density.nameSizePt}pt` }}
            >
              {displayFullName}
            </h1>
          )}
          {displayHeadline && (
            <p
              className="font-bold mt-1"
              style={{ color: accentColor, fontSize: `${density.headlineSizePt}pt` }}
            >
              {displayHeadline}
            </p>
          )}
        </div>
        {showAvatar && (
          <AvatarBlock
            cv={cv}
            accentColor={accentColor}
            shape="rounded"
            sizeClass="w-24 h-24"
            priority={priority}
          />
        )}
      </div>
      {contactItems.length > 0 && (
        <div
          className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-slate-600"
          style={metaTextStyle}
        >
          {contactItems.map((item, i) => {
            const Icon = item.icon;
            return (
              <span key={i} className="inline-flex items-center gap-1.5 min-w-0">
                <span style={{ color: accentColor }}>
                  <Icon className="w-3 h-3 shrink-0" />
                </span>
                {renderContactLabel(item, false)}
              </span>
            );
          })}
        </div>
      )}
    </header>
  );

  const topBannerHeader = (
    <header
      className="px-7 py-5 text-white flex items-center justify-between gap-5 shrink-0"
      style={{
        backgroundColor: layout === 'split-header' ? '#0F172A' : accentColor,
        borderBottom:
          layout === 'split-header'
            ? `6px solid ${accentColor}`
            : '4px solid rgba(255,255,255,0.2)',
      }}
    >
      <div className="min-w-0 flex-1">
        {displayFullName && (
          <h1
            className={`font-extrabold tracking-tight leading-tight ${headingFontClass}`}
            style={{ fontSize: `${density.nameSizePt}pt` }}
          >
            {displayFullName}
          </h1>
        )}
        {displayHeadline && (
          <p
            className="font-semibold mt-1"
            style={{
              color: layout === 'split-header' ? '#E2E8F0' : 'rgba(255,255,255,0.92)',
              fontSize: `${density.headlineSizePt}pt`,
            }}
          >
            {displayHeadline}
          </p>
        )}
        {contactItems.length > 0 && (
          <div
            className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-white/90"
            style={metaTextStyle}
          >
            {contactItems.map((item, i) => {
              const Icon = item.icon;
              return (
                <span key={i} className="inline-flex items-center gap-1.5 min-w-0">
                  <Icon className="w-3.5 h-3.5 text-white/80 shrink-0" />
                  {renderContactLabel(item, false)}
                </span>
              );
            })}
          </div>
        )}
      </div>
      {showAvatar && (
        <AvatarBlock
          cv={cv}
          accentColor={accentColor}
          shape={layout === 'split-header' ? 'rounded' : 'circle'}
          sizeClass="w-24 h-24"
          onDark
          priority={priority}
        />
      )}
    </header>
  );

  const editorialHeader = (
    <header
      className={`pb-3.5 ${
        isSwiss
          ? 'grid grid-cols-12 items-end gap-4 border-b-2'
          : isAts || isCardSections
          ? 'p-4 rounded-xl border flex items-center justify-between gap-4'
          : 'border-b-2 flex items-center justify-between gap-4'
      }`}
      style={{
        borderColor: isAts || isCardSections ? `${accentColor}30` : accentColor,
        backgroundColor: isAts || isCardSections ? `${accentColor}0A` : undefined,
      }}
    >
      <div className={isSwiss ? 'col-span-8' : 'min-w-0 flex-1'}>
        {displayFullName && (
          <h1
            className={`font-extrabold text-slate-900 leading-tight ${headingFontClass}`}
            style={{ fontSize: `${density.nameSizePt}pt` }}
          >
            {displayFullName}
          </h1>
        )}
        {displayHeadline && (
          <p
            className="font-bold mt-0.5"
            style={{ color: accentColor, fontSize: `${density.headlineSizePt}pt` }}
          >
            {displayHeadline}
          </p>
        )}
        {!isSwiss && contactItems.length > 0 && (
          <div
            className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-slate-700"
            style={metaTextStyle}
          >
            {contactItems.map((item, i) => {
              const Icon = item.icon;
              return (
                <span key={i} className="inline-flex items-center gap-1.5 min-w-0">
                  <span style={{ color: accentColor }}>
                    <Icon className="w-3 h-3 shrink-0" />
                  </span>
                  {renderContactLabel(item, false)}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {isSwiss && (
        <div
          className="col-span-4 text-right text-slate-700 space-y-1 min-w-0"
          style={metaTextStyle}
        >
          {contactItems.map((item, i) => {
            const Icon = item.icon;
            return (
              <div key={i} className="flex items-start justify-end gap-1.5 min-w-0">
                {renderContactLabel(item, true, true)}
                <span style={{ color: accentColor }}>
                  <Icon className="w-3 h-3 shrink-0 mt-0.5" />
                </span>
              </div>
            );
          })}
        </div>
      )}

      {showAvatar && (
        <AvatarBlock
          cv={cv}
          accentColor={accentColor}
          shape={isPhotoSquareTop ? 'square' : 'rounded'}
          sizeClass="w-24 h-24"
          priority={priority}
        />
      )}
    </header>
  );

  const renderPageSheet = (plan: PagePlan, pageIndex: number) => {
    const isFirstPage = pageIndex === 0;
    const hasSidebarOnPage = plan.sidebarBlocks.length > 0;
    const sectionGapPx = Math.max(5, Math.round(density.sectionGap * plan.compactGapScale));
    const padYScale = plan.padYScale ?? 1;
    const effectivePadY = Math.max(11, Math.round(density.pagePadY * padYScale));
    const effectiveFirstBannerPadY = Math.max(
      10,
      Math.round(density.pagePadY * 0.85 * padYScale)
    );

    return (
      <div
        key={`page-${pageIndex}`}
        data-cv-page="true"
        data-page-format={formatMeta.pageFormat}
        style={{ width: `${sheetWidth}px`, height: `${sheetHeight}px` }}
        className={`relative bg-white text-slate-900 overflow-hidden select-none ${rootFontClass}`}
      >
        {/* Creative vertical left ribbon spans full height on every page */}
        {layout === 'creative-ribbon' && (
          <div
            className="absolute left-0 top-0 bottom-0 w-3.5 z-10 flex flex-col items-center pt-7"
            style={{ backgroundColor: accentColor }}
          >
            {isFirstPage && <span className="w-2 h-2 rounded-full bg-white/90" />}
          </div>
        )}

        {/* LAYOUT 1 & 2: TWO-COLUMN LEFT OR TWO-COLUMN RIGHT */}
        {(isTwoColLeft || isTwoColRight) && (
          <div
            className={`flex flex-col h-full ${layout === 'creative-ribbon' ? 'pl-3.5' : ''}`}
          >
            {hasSidebarOnPage ? (
              <>
                <div
                  className={`grid ${plan.stretchSidebarFullHeight ? 'flex-1' : 'shrink-0'}`}
                  style={{
                    gridTemplateColumns: isTwoColLeft
                      ? `${sidebarColPx}px 1fr`
                      : `1fr ${sidebarColPx}px`,
                  }}
                >
                  {isTwoColLeft && (
                    <aside
                      data-cv-col="true"
                      className="px-4 text-white flex flex-col justify-start"
                      style={{
                        backgroundColor:
                          layout === 'creative-ribbon' ? '#0F172A' : accentColor,
                        paddingTop: effectivePadY,
                        paddingBottom: plan.stretchSidebarFullHeight
                          ? effectivePadY
                          : Math.max(12, Math.round(effectivePadY * 0.78)),
                      }}
                    >
                      {renderSidebarBlocks(plan.sidebarBlocks, {
                        inDarkSidebar: true,
                        skillVariant: 'bars',
                        gapScale: plan.compactGapScale,
                      })}
                    </aside>
                  )}

                  <main
                    data-cv-col="true"
                    className="px-7 flex flex-col justify-start"
                    style={{
                      paddingTop: effectivePadY,
                      paddingBottom:
                        plan.bottomMainBlocks.length > 0 ? Math.max(8, sectionGapPx) : effectivePadY,
                      gap: `${sectionGapPx}px`,
                    }}
                  >
                    {isFirstPage && isTwoColRight && twoColRightHeader}
                    {renderMainBlocks(plan.topMainBlocks, {
                      boxedSummary: true,
                      compactExpCards: layout === 'creative-ribbon',
                      gapScale: plan.compactGapScale,
                    })}
                  </main>

                  {isTwoColRight && (
                    <aside
                      data-cv-col="true"
                      className="px-4 text-white flex flex-col justify-start"
                      style={{
                        backgroundColor: accentColor,
                        paddingTop: effectivePadY,
                        paddingBottom: plan.stretchSidebarFullHeight
                          ? effectivePadY
                          : Math.max(12, Math.round(effectivePadY * 0.78)),
                      }}
                    >
                      {renderSidebarBlocks(plan.sidebarBlocks, {
                        inDarkSidebar: true,
                        skillVariant: 'bars',
                        gapScale: plan.compactGapScale,
                      })}
                    </aside>
                  )}
                </div>

                {plan.bottomMainBlocks.length > 0 && (
                  <div
                    data-cv-col="true"
                    className="px-7 flex-1 flex flex-col justify-start"
                    style={{
                      paddingTop: Math.max(6, Math.round(sectionGapPx * 0.6)),
                      paddingBottom: effectivePadY,
                    }}
                  >
                    {renderMainBlocks(plan.bottomMainBlocks, {
                      boxedSummary: true,
                      compactExpCards: layout === 'creative-ribbon',
                      gapScale: plan.compactGapScale,
                    })}
                  </div>
                )}
              </>
            ) : (
              /* Sidebar finished on earlier page -> 100% full width main text, ZERO empty colored/gray column */
              <main
                data-cv-col="true"
                className="px-7 flex flex-col justify-start flex-1 w-full"
                style={{
                  paddingTop: effectivePadY,
                  paddingBottom: effectivePadY,
                  gap: `${sectionGapPx}px`,
                }}
              >
                {isFirstPage && isTwoColRight && twoColRightHeader}
                {renderMainBlocks(plan.topMainBlocks, {
                  boxedSummary: true,
                  compactExpCards: layout === 'creative-ribbon',
                  gapScale: plan.compactGapScale,
                })}
              </main>
            )}
          </div>
        )}

        {/* LAYOUT 3: TOP BANNER & SPLIT HEADER */}
        {isTopBanner && (
          <div className="flex flex-col h-full">
            {isFirstPage ? (
              topBannerHeader
            ) : (
              <div
                className="h-2 w-full shrink-0"
                style={{ backgroundColor: layout === 'split-header' ? '#0F172A' : accentColor }}
              />
            )}

            <div
              className="px-7 flex flex-col flex-1"
              style={{
                paddingTop: isFirstPage ? effectiveFirstBannerPadY : effectivePadY,
                paddingBottom: effectivePadY,
                gap: `${sectionGapPx}px`,
              }}
            >
              {hasSidebarOnPage ? (
                plan.topMainBlocks.length === 0 && plan.bottomMainBlocks.length === 0 && !isFirstPage ? (
                  /* If only sidebar items overflowed onto this continuation page, render cleanly full-width without empty white main col */
                  <div
                    data-cv-col="true"
                    className="rounded-xl p-4 border w-full"
                    style={{
                      backgroundColor: `${accentColor}08`,
                      borderColor: `${accentColor}24`,
                    }}
                  >
                    {renderSidebarBlocks(plan.sidebarBlocks, {
                      inDarkSidebar: false,
                      skillVariant: 'bars',
                      gapScale: plan.compactGapScale,
                    })}
                  </div>
                ) : (
                  <>
                    <div
                      className="grid items-start"
                      style={{
                        gridTemplateColumns: `1fr ${sidebarColPx}px`,
                        gap: '20px',
                      }}
                    >
                      <div data-cv-col="true" className="flex flex-col justify-start min-w-0">
                        {renderMainBlocks(plan.topMainBlocks, {
                          boxedSummary: true,
                          compactExpCards: false,
                          gapScale: plan.compactGapScale,
                        })}
                      </div>

                      <div
                        data-cv-col="true"
                        className="rounded-xl p-3.5 flex flex-col justify-start border self-start"
                        style={{
                          backgroundColor: `${accentColor}08`,
                          borderColor: `${accentColor}24`,
                        }}
                      >
                        {renderSidebarBlocks(plan.sidebarBlocks, {
                          inDarkSidebar: false,
                          skillVariant: 'bars',
                          gapScale: plan.compactGapScale,
                        })}
                      </div>
                    </div>

                    {plan.bottomMainBlocks.length > 0 && (
                      <div data-cv-col="true" className="w-full">
                        {renderMainBlocks(plan.bottomMainBlocks, {
                          boxedSummary: true,
                          compactExpCards: false,
                          gapScale: plan.compactGapScale,
                        })}
                      </div>
                    )}
                  </>
                )
              ) : (
                <div data-cv-col="true" className="w-full flex flex-col justify-start">
                  {renderMainBlocks(plan.topMainBlocks, {
                    boxedSummary: true,
                    compactExpCards: false,
                    gapScale: plan.compactGapScale,
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* LAYOUT 4: SINGLE / EDITORIAL / SWISS / TIMELINE / CARDS / ATS / PHOTO-SQUARE */}
        {!isTwoColLeft && !isTwoColRight && !isTopBanner && (
          <div className="flex flex-col h-full">
            <div className="h-2 w-full shrink-0" style={{ backgroundColor: accentColor }} />

            <div
              className="px-7 flex flex-col justify-start flex-1"
              style={{
                paddingTop: effectivePadY,
                paddingBottom: effectivePadY,
                gap: `${sectionGapPx}px`,
              }}
            >
              {isFirstPage && editorialHeader}

              {isSwiss ? (
                hasSidebarOnPage ? (
                  plan.topMainBlocks.length === 0 && plan.bottomMainBlocks.length === 0 && !isFirstPage ? (
                    <div
                      data-cv-col="true"
                      className="rounded-xl p-3.5 border w-full"
                      style={{
                        backgroundColor: `${accentColor}07`,
                        borderColor: `${accentColor}22`,
                      }}
                    >
                      {renderSidebarBlocks(plan.sidebarBlocks, {
                        inDarkSidebar: false,
                        skillVariant: 'dots',
                        gapScale: plan.compactGapScale,
                      })}
                    </div>
                  ) : (
                    <>
                      <div
                        className="grid items-start"
                        style={{
                          gridTemplateColumns: `${sidebarColPx}px 1fr`,
                          gap: '20px',
                        }}
                      >
                        <div
                          data-cv-col="true"
                          className="rounded-xl p-3.5 border flex flex-col justify-start self-start"
                          style={{
                            backgroundColor: `${accentColor}07`,
                            borderColor: `${accentColor}22`,
                          }}
                        >
                          {renderSidebarBlocks(plan.sidebarBlocks, {
                            inDarkSidebar: false,
                            skillVariant: 'dots',
                            gapScale: plan.compactGapScale,
                          })}
                        </div>
                        <div data-cv-col="true" className="flex flex-col justify-start min-w-0">
                          {renderMainBlocks(plan.topMainBlocks, {
                            boxedSummary: true,
                            compactExpCards: false,
                            gapScale: plan.compactGapScale,
                          })}
                        </div>
                      </div>

                      {plan.bottomMainBlocks.length > 0 && (
                        <div data-cv-col="true" className="w-full">
                          {renderMainBlocks(plan.bottomMainBlocks, {
                            boxedSummary: true,
                            compactExpCards: false,
                            gapScale: plan.compactGapScale,
                          })}
                        </div>
                      )}
                    </>
                  )
                ) : (
                  <div data-cv-col="true" className="w-full flex flex-col justify-start">
                    {renderMainBlocks(plan.topMainBlocks, {
                      boxedSummary: true,
                      compactExpCards: false,
                      gapScale: plan.compactGapScale,
                    })}
                  </div>
                )
              ) : (
                <div data-cv-col="true" className="w-full flex flex-col justify-start">
                  {renderMainBlocks(plan.topMainBlocks, {
                    boxedSummary: isCardSections || isPhotoSquareTop,
                    compactExpCards: isCardSections,
                    compactEduCards: isCardSections,
                    gapScale: plan.compactGapScale,
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* FULL-PAGE DIAGONAL SEMI-TRANSPARENT WATERMARK OVERLAY WHEN LOCKED */}
        {showWatermark && (
          <div
            aria-hidden="true"
            data-cv-watermark="true"
            className="pointer-events-none absolute inset-0 z-20 overflow-hidden select-none"
          >
            <div className="absolute -inset-[28%] grid grid-cols-3 gap-x-10 gap-y-16 -rotate-30 content-center justify-items-center opacity-[0.17]">
              {Array.from({ length: 18 }).map((_, idx) => (
                <div key={idx} className="text-center whitespace-nowrap">
                  <span className="block text-[32px] font-extrabold tracking-[0.18em] text-slate-900 font-display uppercase">
                    Elite CV
                  </span>
                  <span className="block text-[10px] font-bold tracking-[0.22em] text-slate-700 uppercase">
                    Aperçu protégé
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  // Helper to render measurement containers for an experience (header + individual bullets)
  const renderMeasureExpFragments = (expIdx: number, prefix: 'narrow' | 'full', compactCards: boolean) => {
    const exp = validExperiences[expIdx];
    if (!exp) return null;
    const cleanHighlights = (exp.highlights || []).map((h) => h.trim()).filter(Boolean);
    return (
      <>
        <div
          data-measure-exphead={prefix === 'narrow' ? expIdx : undefined}
          {...(prefix === 'narrow'
            ? { 'data-measure-narrow-exphead': expIdx }
            : { 'data-measure-full-exphead': expIdx })}
          className={compactCards ? 'px-2.5 pt-2.5' : ''}
        >
          {(exp.role?.trim() || exp.period?.trim()) && (
            <div className="flex items-baseline justify-between gap-2">
              {exp.role?.trim() ? (
                <p className="font-bold text-slate-900 leading-snug" style={expTitleStyle}>
                  {exp.role}
                </p>
              ) : (
                <span />
              )}
              {exp.period?.trim() && (
                <span className="font-semibold px-2 py-0.5 rounded whitespace-nowrap shrink-0" style={badgeTextStyle}>
                  {formatCvPeriodForFormat(exp.period, cv)}
                </span>
              )}
            </div>
          )}
          {(exp.company?.trim() || exp.location?.trim()) && (
            <p className="font-semibold mt-0.5" style={metaTextStyle}>
              {exp.company}
              {exp.company?.trim() && exp.location?.trim() ? ' — ' : ''}
              <span>{exp.location}</span>
            </p>
          )}
        </div>
        <div
          {...(prefix === 'narrow'
            ? { 'data-measure-narrow-expconthead': expIdx }
            : { 'data-measure-full-expconthead': expIdx })}
        >
          <p className="font-semibold italic" style={metaTextStyle}>
            {[exp.role, exp.company].filter(Boolean).join(' — ')} (suite)
          </p>
        </div>
        <ul style={bodyTextStyle}>
          {cleanHighlights.map((h, bi) => (
            <li
              key={bi}
              {...(prefix === 'narrow'
                ? { 'data-measure-narrow-expbullet': `${expIdx}-${bi}` }
                : { 'data-measure-full-expbullet': `${expIdx}-${bi}` })}
              className="flex items-start gap-1.5"
            >
              <span className="w-1.5 h-1.5 rounded-full mt-[7px] shrink-0" />
              <span>{h}</span>
            </li>
          ))}
        </ul>
      </>
    );
  };

  // Hidden offscreen DOM measurement block for pixel-exact multi-page & multi-width calculation
  const measurementBox = !singlePage ? (
    <div
      ref={measureRef}
      aria-hidden="true"
      style={{ width: `${sheetWidth}px` }}
      className={`fixed -left-[14000px] top-0 bg-white pointer-events-none opacity-0 ${rootFontClass}`}
    >
      {(isTopBanner || (!isTwoColLeft && !isTwoColRight)) && (
        <div data-measure-topstrip="true" className="h-2 w-full" />
      )}

      {isTwoColRight && (
        <div style={{ width: `${narrowMainColPx}px` }} data-measure-right-header="true">
          {twoColRightHeader}
        </div>
      )}
      {isTopBanner && <div data-measure-header="true">{topBannerHeader}</div>}
      {!isTwoColLeft && !isTwoColRight && !isTopBanner && (
        <div className="px-7" data-measure-header="true">
          {editorialHeader}
        </div>
      )}

      {/* Main heading height references */}
      <div style={{ width: `${narrowMainColPx}px` }}>
        <div data-measure-heading="exp">
          <SectionHeading title={headings.experience} icon={Briefcase} />
        </div>
        <div data-measure-heading="edu">
          <SectionHeading title={headings.education} icon={GraduationCap} />
        </div>
        <div data-measure-heading="proj">
          <SectionHeading title={headings.projects} icon={FolderKanban} />
        </div>
        <div data-measure-heading="mc-cert">
          <SectionHeading title={headings.certifications} icon={Award} compact />
        </div>
        <div data-measure-heading="mc-skill">
          <SectionHeading title={headings.skills} icon={Sparkles} compact />
        </div>
        <div data-measure-heading="mc-lang">
          <SectionHeading title={headings.languages} icon={Languages} compact />
        </div>
      </div>

      {/* Sidebar heading & block measurements */}
      {hasSidebarLayout && (
        <div
          style={{ width: `${sidebarColPx}px` }}
          className={isTwoColLeft || isTwoColRight ? 'px-4' : 'p-3.5'}
        >
          <div data-measure-sb-heading="edu">
            <SectionHeading title={headings.education} icon={GraduationCap} inSidebar />
          </div>
          <div data-measure-sb-heading="skills">
            <SectionHeading title={headings.skills} icon={Sparkles} compact inSidebar />
          </div>
          <div data-measure-sb-heading="languages">
            <SectionHeading title={headings.languages} icon={Languages} compact inSidebar />
          </div>
          <div data-measure-sb-heading="certifications">
            <SectionHeading title={headings.certifications} icon={Award} compact inSidebar />
          </div>

          {sidebarBlocks.map((sb) => (
            <div key={sb.id} data-measure-sb={sb.id}>
              {sb.kind === 'sb-identity' && (
                <div className="flex flex-col" style={{ gap: `${Math.max(10, density.itemGap)}px` }}>
                  {showAvatar && <div className="w-28 h-28 pt-1" />}
                  <div>
                    {displayFullName && (
                      <h1
                        className={`font-extrabold leading-tight tracking-tight ${headingFontClass}`}
                        style={{ fontSize: `${density.sidebarNameSizePt}pt` }}
                      >
                        {displayFullName}
                      </h1>
                    )}
                    {displayHeadline && (
                      <p className="mt-1.5 font-semibold leading-snug" style={{ fontSize: `${density.headlineSizePt}pt` }}>
                        {displayHeadline}
                      </p>
                    )}
                  </div>
                  {contactItems.length > 0 && (
                    <div className="space-y-1.5 border-t pt-3" style={metaTextStyle}>
                      {contactItems.map((item, i) => (
                        <div key={i} className="flex items-start gap-2 min-w-0">
                          <span className="w-3.5 h-3.5 shrink-0" />
                          {renderContactLabel(item, true)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {sb.kind === 'sb-edu' && renderEducationItem(sb.eduIndex, false, isTwoColLeft || isTwoColRight)}
              {sb.kind === 'sb-skill' &&
                explicitSkillEntries[sb.skillIndex] &&
                renderSingleSkillItem(
                  explicitSkillEntries[sb.skillIndex],
                  sb.skillIndex,
                  isTwoColLeft || isTwoColRight,
                  isSwiss ? 'dots' : 'bars'
                )}
              {sb.kind === 'sb-lang' &&
                validLanguages[sb.langIndex] !== undefined &&
                renderSingleLanguageItem(
                  validLanguages[sb.langIndex],
                  sb.langIndex,
                  isTwoColLeft || isTwoColRight,
                  isSwiss ? 'dots' : 'bars'
                )}
              {sb.kind === 'sb-qualities' && (
                <>
                  <SectionHeading title={headings.qualities} icon={CheckCircle2} compact inSidebar />
                  {renderQualitiesChips(isTwoColLeft || isTwoColRight)}
                </>
              )}
              {sb.kind === 'sb-cert' &&
                validCertifications[sb.certIndex] !== undefined &&
                renderSingleCertItem(
                  validCertifications[sb.certIndex],
                  sb.certIndex,
                  isTwoColLeft || isTwoColRight
                )}
              {sb.kind === 'sb-interests' && (
                <>
                  <SectionHeading title={headings.interests} icon={Heart} compact inSidebar />
                  {renderInterestsLine(isTwoColLeft || isTwoColRight)}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Main blocks measured at NARROW width (alongside sidebar) */}
      {hasSidebarLayout && (
        <div style={{ width: `${narrowMainColPx}px` }}>
          {baseMainBlocks.map((b) => (
            <div key={`n-${b.id}`} data-measure-narrow={b.id}>
              {b.kind === 'summary' && renderSummary(true)}
              {b.kind === 'exp' && (
                <div className={isTimeline ? 'pl-4.5' : ''}>
                  {renderExperienceItem(b.expIndex, layout === 'creative-ribbon')}
                </div>
              )}
              {b.kind === 'edu' && renderEducationItem(b.eduIndex)}
              {b.kind === 'proj' && renderProjectItem(b.projIndex)}
            </div>
          ))}
          {validExperiences.map((_, idx) => (
            <React.Fragment key={`n-frag-${idx}`}>
              {renderMeasureExpFragments(idx, 'narrow', layout === 'creative-ribbon')}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Main blocks measured at FULL width (single-col OR continuation after sidebar ends) */}
      <div style={{ width: `${fullMainColPx}px` }}>
        {[...baseMainBlocks, ...granularMetaBlocks].map((b) => (
          <div key={`f-${b.id}`} data-measure-full={b.id}>
            {b.kind === 'summary' &&
              renderSummary(
                hasSidebarLayout ? true : isCardSections || isPhotoSquareTop
              )}
            {b.kind === 'exp' && (
              <div className={isTimeline ? 'pl-4.5' : ''}>
                {renderExperienceItem(
                  b.expIndex,
                  hasSidebarLayout ? layout === 'creative-ribbon' : isCardSections
                )}
              </div>
            )}
            {b.kind === 'edu' &&
              renderEducationItem(b.eduIndex, !hasSidebarLayout && isCardSections)}
            {b.kind === 'proj' && renderProjectItem(b.projIndex)}
            {b.kind === 'meta-grid' && renderSingleColMetaGrid()}
            {b.kind === 'mc-cert-pair' && (
              <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                {b.indices.map((ci) =>
                  validCertifications[ci] !== undefined
                    ? renderSingleCertItem(validCertifications[ci], ci, false)
                    : null
                )}
              </div>
            )}
            {b.kind === 'mc-skill-pair' && (
              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                {b.indices.map((si) =>
                  explicitSkillEntries[si]
                    ? renderSingleSkillItem(
                        explicitSkillEntries[si],
                        si,
                        false,
                        isCardSections || isAts ? 'pills' : 'dots'
                      )
                    : null
                )}
              </div>
            )}
            {b.kind === 'mc-lang-pair' && (
              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                {b.indices.map((li) =>
                  validLanguages[li] !== undefined
                    ? renderSingleLanguageItem(
                        validLanguages[li],
                        li,
                        false,
                        isCardSections || isAts ? 'bars' : 'dots'
                      )
                    : null
                )}
              </div>
            )}
            {b.kind === 'mc-qualities' && (
              <section>
                <SectionHeading title={headings.qualities} icon={CheckCircle2} compact />
                {renderQualitiesChips(false)}
              </section>
            )}
            {b.kind === 'mc-interests' && (
              <section>
                <SectionHeading title={headings.interests} icon={Heart} compact />
                {renderInterestsLine(false)}
              </section>
            )}
          </div>
        ))}
        {validExperiences.map((_, idx) => (
          <React.Fragment key={`f-frag-${idx}`}>
            {renderMeasureExpFragments(
              idx,
              'full',
              hasSidebarLayout ? layout === 'creative-ribbon' : isCardSections
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  ) : null;

  const sheets = (
    <div ref={setMergedCvRef} className="flex flex-col" style={{ gap: `${PAGE_GAP_PX}px` }}>
      {effectivePlans.map((plan, pIdx) => renderPageSheet(plan, pIdx))}
    </div>
  );

  if (fixedA4Width) {
    return (
      <>
        {measurementBox}
        {sheets}
      </>
    );
  }

  const pageCount = effectivePlans.length;
  const totalHeightPx = pageCount * sheetHeight + Math.max(0, pageCount - 1) * PAGE_GAP_PX;

  return (
    <>
      {measurementBox}
      <div className="space-y-2">
        <div
          ref={wrapperRef}
          className={`relative w-full overflow-hidden rounded-sm shadow-sm border border-slate-200 ${
            pageCount > 1 ? 'bg-slate-200/75' : 'bg-white'
          }`}
          style={{
            height: responsiveScale > 0 ? Math.ceil(totalHeightPx * responsiveScale) : undefined,
            aspectRatio: pageCount === 1 ? `${sheetWidth} / ${sheetHeight}` : undefined,
          }}
        >
          <div
            className="origin-top-left"
            style={{
              width: sheetWidth,
              height: totalHeightPx,
              transform: `scale(${responsiveScale})`,
            }}
          >
            {sheets}
          </div>
        </div>
        {pageCount > 1 && completenessVerified && (
          <p className="text-center text-[11px] font-medium text-[#1E293B] bg-[#F8FAFC] border border-slate-200 rounded-lg px-3 py-1.5">
            {headings.multiPageNotice(pageCount, formatMeta.pageFormat)}
          </p>
        )}
      </div>
    </>
  );
};
