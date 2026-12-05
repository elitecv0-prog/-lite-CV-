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
import { computeCvDensity } from '../lib/cvDensity';
import {
  formatCvPeriodForFormat,
  getCvSectionHeadings,
  normalizeCvFormat,
} from '../lib/cvFormat';
import { formatLanguageDisplayLabel } from '../lib/languageUtils';
import { CvData, TemplateLayout } from '../types/cv';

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
}

const A4_WIDTH = 794;
const A4_HEIGHT = 1123;
const PAGE_GAP_PX = 16;

type MainBlock =
  | { id: 'summary'; kind: 'summary' }
  | { id: string; kind: 'exp'; expIndex: number }
  | { id: string; kind: 'edu'; eduIndex: number }
  | { id: string; kind: 'proj'; projIndex: number }
  | { id: 'meta-grid'; kind: 'meta-grid' };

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

  const initials = (cv.fullName || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() || '')
    .join('');

  const radiusClass =
    shape === 'circle' ? 'rounded-full' : shape === 'rounded' ? 'rounded-2xl' : 'rounded-lg';

  if (cv.photoDataUrl && !imgError) {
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

  return (
    <div
      className={`relative ${sizeClass} shrink-0 flex flex-col items-center justify-center overflow-hidden border-2 ${radiusClass}`}
      style={{
        backgroundColor: onDark ? 'rgba(255,255,255,0.14)' : `${accentColor}16`,
        borderColor: onDark ? 'rgba(255,255,255,0.45)' : `${accentColor}50`,
        color: onDark ? '#ffffff' : accentColor,
      }}
      aria-label={initials ? `Portrait ${initials}` : 'Portrait neutre'}
    >
      <svg
        viewBox="0 0 64 64"
        className="w-12 h-12 opacity-85"
        fill="currentColor"
        aria-hidden="true"
      >
        <circle cx="32" cy="23" r="11" />
        <path d="M14 54c0-9.9 8.1-17 18-17s18 7.1 18 17v2H14v-2z" />
      </svg>
      {initials && (
        <span className="absolute bottom-1.5 right-2 text-[10px] font-bold tracking-wider opacity-90">
          {initials}
        </span>
      )}
    </div>
  );
}

export const CvRenderer: React.FC<CvRendererProps> = ({
  cv,
  layout,
  accentColor,
  hasPhoto = false,
  showWatermark = false,
  fixedA4Width = false,
  singlePage = false,
  priority = false,
  cvRef,
  onPageCountChange,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const lastPagesKeyRef = useRef<string>('');
  const [responsiveScale, setResponsiveScale] = useState(0.5);

  const density = useMemo(() => computeCvDensity(cv), [cv]);
  const formatMeta = useMemo(() => normalizeCvFormat(cv), [cv]);
  const headings = useMemo(() => getCvSectionHeadings(cv), [cv]);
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

  const headingFontClass = isSerif ? 'font-serif-cv' : 'font-display';
  const rootFontClass = isSerif ? 'font-serif-cv' : isDisplay ? 'font-display' : '';

  const showAvatar = !formatMeta.hidePhoto && (hasPhoto || Boolean(cv.photoDataUrl));

  const contactItems = useMemo(
    () =>
      [
        cv.email ? { icon: Mail, label: cv.email } : null,
        cv.phone ? { icon: Phone, label: cv.phone } : null,
        cv.location ? { icon: MapPin, label: cv.location } : null,
        cv.website ? { icon: Globe, label: cv.website } : null,
      ].filter(Boolean) as { icon: React.ComponentType<{ className?: string }>; label: string }[],
    [cv.email, cv.phone, cv.location, cv.website]
  );

  const validExperiences = useMemo(
    () =>
      (cv.experiences || []).filter(
        (e) =>
          Boolean(e.role?.trim()) ||
          Boolean(e.company?.trim()) ||
          Boolean(e.period?.trim()) ||
          Boolean(e.location?.trim()) ||
          Boolean(e.highlights?.some((h) => Boolean(h?.trim())))
      ),
    [cv.experiences]
  );
  const validEducation = useMemo(
    () =>
      (cv.education || []).filter(
        (ed) =>
          Boolean(ed.degree?.trim()) ||
          Boolean(ed.school?.trim()) ||
          Boolean(ed.period?.trim()) ||
          Boolean(ed.details?.trim())
      ),
    [cv.education]
  );
  const validProjects = useMemo(
    () =>
      (cv.projects || []).filter(
        (p) =>
          Boolean(p.title?.trim()) ||
          Boolean(p.description?.trim()) ||
          Boolean(p.role?.trim()) ||
          Boolean(p.period?.trim())
      ),
    [cv.projects]
  );
  const validInterests = useMemo(
    () => (cv.interests || []).map((s) => s.trim()).filter(Boolean),
    [cv.interests]
  );
  const validQualities = useMemo(
    () => (cv.qualities || []).map((s) => s.trim()).filter(Boolean),
    [cv.qualities]
  );
  const validCertifications = useMemo(
    () => (cv.certifications || []).map((s) => s.trim()).filter(Boolean),
    [cv.certifications]
  );
  const validLanguages = useMemo(
    () => (cv.languages || []).map((s) => s.trim()).filter(Boolean),
    [cv.languages]
  );
  const validSkills = useMemo(
    () => (cv.skills || []).map((s) => s.trim()).filter(Boolean),
    [cv.skills]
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

  const hasSingleColMetaGridContent =
    validCertifications.length > 0 ||
    explicitSkillEntries.length > 0 ||
    validLanguages.length > 0 ||
    validQualities.length > 0 ||
    validInterests.length > 0;

  // Build ordered atomic blocks for main column of active layout
  const mainBlocks = useMemo<MainBlock[]>(() => {
    const blocks: MainBlock[] = [];
    if (hasSummary) {
      blocks.push({ id: 'summary', kind: 'summary' });
    }
    validExperiences.forEach((_, idx) => {
      blocks.push({ id: `exp-${idx}`, kind: 'exp', expIndex: idx });
    });

    if (isTwoColLeft || isTwoColRight) {
      validEducation.forEach((_, idx) => {
        blocks.push({ id: `edu-${idx}`, kind: 'edu', eduIndex: idx });
      });
      validProjects.forEach((_, idx) => {
        blocks.push({ id: `proj-${idx}`, kind: 'proj', projIndex: idx });
      });
    } else if (isTopBanner || isSwiss) {
      validProjects.forEach((_, idx) => {
        blocks.push({ id: `proj-${idx}`, kind: 'proj', projIndex: idx });
      });
    } else {
      validEducation.forEach((_, idx) => {
        blocks.push({ id: `edu-${idx}`, kind: 'edu', eduIndex: idx });
      });
      validProjects.forEach((_, idx) => {
        blocks.push({ id: `proj-${idx}`, kind: 'proj', projIndex: idx });
      });
      if (hasSingleColMetaGridContent) {
        blocks.push({ id: 'meta-grid', kind: 'meta-grid' });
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

  const blockById = useMemo(() => {
    const map = new Map<string, MainBlock>();
    mainBlocks.forEach((b) => map.set(b.id, b));
    return map;
  }, [mainBlocks]);

  const [pages, setPages] = useState<string[][]>(() => [mainBlocks.map((b) => b.id)]);

  useLayoutEffect(() => {
    const fallbackIds = mainBlocks.map((b) => b.id);
    if (singlePage || !measureRef.current || fallbackIds.length === 0) {
      const key = fallbackIds.join(',');
      if (lastPagesKeyRef.current !== key) {
        lastPagesKeyRef.current = key;
        setPages([fallbackIds]);
      }
      return;
    }

    const root = measureRef.current;
    const headerEl = root.querySelector<HTMLElement>('[data-measure-header="true"]');
    const topStripEl = root.querySelector<HTMLElement>('[data-measure-topstrip="true"]');
    const expHeadingEl = root.querySelector<HTMLElement>('[data-measure-heading="exp"]');
    const eduHeadingEl = root.querySelector<HTMLElement>('[data-measure-heading="edu"]');
    const projHeadingEl = root.querySelector<HTMLElement>('[data-measure-heading="proj"]');

    const headerH = headerEl ? headerEl.offsetHeight : 0;
    const topStripH = topStripEl ? topStripEl.offsetHeight : 0;
    const expHeadingH = expHeadingEl ? expHeadingEl.offsetHeight + 8 : 30;
    const eduHeadingH = eduHeadingEl ? eduHeadingEl.offsetHeight + 8 : 30;
    const projHeadingH = projHeadingEl ? projHeadingEl.offsetHeight + 8 : 30;

    // Available height for main column blocks on Page 1 vs Page 2+
    const padPage1Top = isTopBanner ? density.pagePadY * 0.85 : density.pagePadY;
    const safetyBuffer = 14;
    const page1MaxH = Math.max(
      260,
      sheetHeight - topStripH - headerH - padPage1Top - density.pagePadY - safetyBuffer
    );
    const pageNextMaxH = Math.max(
      400,
      sheetHeight - topStripH - density.pagePadY * 2 - safetyBuffer
    );

    const packed: string[][] = [[]];
    let currentUsedH = 0;
    let currentLimit = page1MaxH;
    let prevKindOnPage: MainBlock['kind'] | null = null;
    let expSeenOnPage = false;
    let eduSeenOnPage = false;
    let projSeenOnPage = false;

    for (const block of mainBlocks) {
      const node = root.querySelector<HTMLElement>(`[data-measure-block="${block.id}"]`);
      const itemH = node ? node.offsetHeight : 80;

      // Determine gap and whether a continuation heading is needed
      let extraHeadingH = 0;
      let gapBefore = 0;

      if (packed[packed.length - 1].length > 0) {
        const sameSection =
          (block.kind === 'exp' && prevKindOnPage === 'exp') ||
          (block.kind === 'edu' && prevKindOnPage === 'edu') ||
          (block.kind === 'proj' && prevKindOnPage === 'proj');
        gapBefore = sameSection ? density.itemGap : density.sectionGap;
      }

      if (block.kind === 'exp' && !expSeenOnPage) {
        extraHeadingH = expHeadingH;
      } else if (block.kind === 'edu' && !eduSeenOnPage) {
        extraHeadingH = eduHeadingH;
      } else if (block.kind === 'proj' && !projSeenOnPage) {
        extraHeadingH = projHeadingH;
      }

      const neededIfAddedHere = gapBefore + extraHeadingH + itemH;

      if (
        packed[packed.length - 1].length > 0 &&
        currentUsedH + neededIfAddedHere > currentLimit
      ) {
        // Start next A4 page cleanly without splitting any section/item
        packed.push([block.id]);
        currentLimit = pageNextMaxH;
        const firstHeadingOnNewPage =
          block.kind === 'exp'
            ? expHeadingH
            : block.kind === 'edu'
            ? eduHeadingH
            : block.kind === 'proj'
            ? projHeadingH
            : 0;
        currentUsedH = firstHeadingOnNewPage + itemH;
        prevKindOnPage = block.kind;
        expSeenOnPage = block.kind === 'exp';
        eduSeenOnPage = block.kind === 'edu';
        projSeenOnPage = block.kind === 'proj';
      } else {
        packed[packed.length - 1].push(block.id);
        currentUsedH += neededIfAddedHere;
        prevKindOnPage = block.kind;
        if (block.kind === 'exp') expSeenOnPage = true;
        if (block.kind === 'edu') eduSeenOnPage = true;
        if (block.kind === 'proj') projSeenOnPage = true;
      }
    }

    const nextKey = packed.map((p) => p.join(',')).join('|');
    if (lastPagesKeyRef.current !== nextKey) {
      lastPagesKeyRef.current = nextKey;
      setPages(packed);
    }
  }, [
    mainBlocks,
    singlePage,
    layout,
    accentColor,
    showAvatar,
    density,
    sheetHeight,
    formatMeta.cvFormat,
    formatMeta.cvLanguage,
    formatMeta.pageFormat,
    isTopBanner,
    isTwoColLeft,
    isTwoColRight,
    isSwiss,
    contactItems.length,
    cv.fullName,
    cv.headline,
  ]);

  const effectivePages = useMemo(
    () => (singlePage ? [mainBlocks.map((b) => b.id)] : pages),
    [singlePage, mainBlocks, pages]
  );

  useEffect(() => {
    onPageCountChange?.(effectivePages.length);
  }, [effectivePages.length, onPageCountChange]);

  const SectionHeading = ({
    title,
    icon: Icon,
    onDark = false,
    compact = false,
  }: {
    title: string;
    icon: React.ComponentType<{ className?: string }>;
    onDark?: boolean;
    compact?: boolean;
  }) => (
    <div
      className={`flex items-center gap-2 border-b ${compact ? 'pb-1 mb-2' : 'pb-1.5 mb-2.5'}`}
      style={{
        borderColor: onDark ? 'rgba(255,255,255,0.28)' : `${accentColor}45`,
      }}
    >
      <span
        className="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
        style={{
          backgroundColor: onDark ? 'rgba(255,255,255,0.18)' : `${accentColor}16`,
          color: onDark ? '#ffffff' : accentColor,
        }}
      >
        <Icon className="w-3 h-3" />
      </span>
      <h3
        className={`font-extrabold uppercase tracking-[0.06em] ${headingFontClass}`}
        style={{
          color: onDark ? '#ffffff' : accentColor,
          fontSize: `${density.headingSizePt}pt`,
          lineHeight: 1.2,
        }}
      >
        {title}
      </h3>
    </div>
  );

  const renderSummary = (boxed = false) => {
    if (!cv.summary?.trim()) return null;
    return (
      <section>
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

  const renderExperienceItem = (expIdx: number, compactCards = false) => {
    const exp = validExperiences[expIdx];
    if (!exp) return null;
    const cleanHighlights = (exp.highlights || []).map((h) => h.trim()).filter(Boolean);
    return (
      <div
        key={expIdx}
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
        {cleanHighlights.length > 0 && (
          <ul className="mt-1.5 space-y-1 text-slate-700" style={bodyTextStyle}>
            {cleanHighlights.map((h, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <span
                  className="w-1.5 h-1.5 rounded-full mt-[7px] shrink-0"
                  style={{ backgroundColor: accentColor }}
                />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  const renderEducationItem = (eduIdx: number, inCard = false) => {
    const edu = validEducation[eduIdx];
    if (!edu) return null;
    return (
      <div
        key={eduIdx}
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
              <p className="font-bold text-slate-900 leading-snug" style={expTitleStyle}>
                {edu.degree}
              </p>
            ) : (
              <span />
            )}
            {edu.period?.trim() && (
              <span
                className="font-semibold text-slate-500 whitespace-nowrap shrink-0"
                style={badgeTextStyle}
              >
                {formatCvPeriodForFormat(edu.period, cv)}
              </span>
            )}
          </div>
        )}
        {edu.school?.trim() && (
          <p className="font-semibold mt-0.5" style={{ ...metaTextStyle, color: accentColor }}>
            {edu.school}
          </p>
        )}
        {edu.details?.trim() && (
          <p className="text-slate-600 mt-0.5" style={metaTextStyle}>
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

  const renderEducationAll = (inCard = false) => {
    if (validEducation.length === 0) return null;
    return (
      <section>
        <SectionHeading title={headings.education} icon={GraduationCap} />
        <div className="flex flex-col" style={{ gap: `${Math.max(8, density.itemGap - 1)}px` }}>
          {validEducation.map((_, idx) => renderEducationItem(idx, inCard))}
        </div>
      </section>
    );
  };

  const renderProjectsAll = () => {
    if (validProjects.length === 0) return null;
    return (
      <section>
        <SectionHeading title={headings.projects} icon={FolderKanban} />
        <div className="flex flex-col" style={{ gap: `${Math.max(8, density.itemGap - 2)}px` }}>
          {validProjects.map((_, idx) => renderProjectItem(idx))}
        </div>
      </section>
    );
  };

  const renderSkillsBlock = (inDarkSidebar = false, styleVariant: 'bars' | 'dots' | 'pills' = 'bars') => {
    if (explicitSkillEntries.length === 0) return null;

    // Simple ATS list when format forbids skill bars or when no explicit skill levels exist
    if (formatMeta.hideSkillBars || !hasAnyExplicitSkillLevel) {
      return (
        <section>
          <SectionHeading title={headings.skills} icon={Sparkles} onDark={inDarkSidebar} compact />
          <ul className="space-y-1">
            {explicitSkillEntries.map((sk, idx) => (
              <li
                key={idx}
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
              </li>
            ))}
          </ul>
        </section>
      );
    }

    return (
      <section>
        <SectionHeading title={headings.skills} icon={Sparkles} onDark={inDarkSidebar} compact />
        {styleVariant === 'dots' && !inDarkSidebar ? (
          <div className="space-y-1.5">
            {explicitSkillEntries.map((sk, idx) => {
              const filledDots =
                sk.level !== null ? Math.max(1, Math.min(5, Math.round(sk.level / 20))) : 0;
              return (
                <div key={idx} className="flex items-center justify-between gap-2">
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
            })}
          </div>
        ) : styleVariant === 'pills' && !inDarkSidebar ? (
          <div className="grid grid-cols-2 gap-1.5">
            {explicitSkillEntries.map((sk, idx) => (
              <div
                key={idx}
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
            ))}
          </div>
        ) : (
          <div className="space-y-1.5">
            {explicitSkillEntries.map((sk, idx) => (
              <div key={idx}>
                <div className="flex items-center justify-between gap-2" style={metaTextStyle}>
                  <span className={`truncate font-medium ${inDarkSidebar ? 'text-white/95' : 'text-slate-800'}`}>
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
            ))}
          </div>
        )}
      </section>
    );
  };

  const renderLanguageItems = (
    inDarkSidebar: boolean,
    styleVariant: 'bars' | 'dots' | 'pills' = 'bars'
  ) => {
    if (formatMeta.hideSkillBars) {
      return (
        <ul className="space-y-1">
          {validLanguages.map((rawLang, idx) => {
            const { display } = formatLanguageDisplayLabel(rawLang);
            return (
              <li
                key={idx}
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
              </li>
            );
          })}
        </ul>
      );
    }

    return (
      <div className="space-y-1.5">
        {validLanguages.map((rawLang, idx) => {
          const { display, dots, pct, hasLevel } = formatLanguageDisplayLabel(rawLang);
          if (styleVariant === 'dots' && !inDarkSidebar) {
            return (
              <div key={idx} className="flex items-center justify-between gap-2">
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
            <div key={idx}>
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
        })}
      </div>
    );
  };

  const renderSidebarMetaSections = (inDarkSidebar = false, skillVariant: 'bars' | 'dots' | 'pills' = 'bars') => (
    <div className="flex flex-col" style={{ gap: `${Math.max(12, density.sectionGap - 2)}px` }}>
      {renderSkillsBlock(inDarkSidebar, skillVariant)}

      {validLanguages.length > 0 && (
        <section>
          <SectionHeading title={headings.languages} icon={Languages} onDark={inDarkSidebar} compact />
          {renderLanguageItems(inDarkSidebar, skillVariant)}
        </section>
      )}

      {validQualities.length > 0 && (
        <section>
          <SectionHeading title={headings.qualities} icon={CheckCircle2} onDark={inDarkSidebar} compact />
          <div className="flex flex-wrap gap-1.5">
            {validQualities.map((q, idx) => (
              <span
                key={idx}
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
        </section>
      )}

      {validCertifications.length > 0 && (
        <section>
          <SectionHeading title={headings.certifications} icon={Award} onDark={inDarkSidebar} compact />
          <div className="space-y-1">
            {validCertifications.map((cert, idx) => (
              <p
                key={idx}
                className={inDarkSidebar ? 'text-white/90' : 'text-slate-700'}
                style={metaTextStyle}
              >
                • {cert}
              </p>
            ))}
          </div>
        </section>
      )}

      {validInterests.length > 0 && (
        <section>
          <SectionHeading title={headings.interests} icon={Heart} onDark={inDarkSidebar} compact />
          <p
            className={inDarkSidebar ? 'text-white/85' : 'text-slate-700'}
            style={metaTextStyle}
          >
            {validInterests.join('  ·  ')}
          </p>
        </section>
      )}
    </div>
  );

  const renderSingleColMetaGrid = () => {
    if (!hasSingleColMetaGridContent) return null;
    const hasLeftCol = validCertifications.length > 0 || validInterests.length > 0;
    return (
      <div className="grid grid-cols-12 gap-5 pt-2.5 border-t border-slate-200/80">
        {hasLeftCol && (
          <div
            className="col-span-6 flex flex-col"
            style={{ gap: `${Math.max(10, density.itemGap + 2)}px` }}
          >
            {validCertifications.length > 0 && (
              <section>
                <SectionHeading title={headings.certifications} icon={Award} compact />
                <div className="space-y-1">
                  {validCertifications.map((cert, idx) => (
                    <p key={idx} className="text-slate-700" style={metaTextStyle}>
                      • {cert}
                    </p>
                  ))}
                </div>
              </section>
            )}
            {validInterests.length > 0 && (
              <section>
                <SectionHeading title={headings.interests} icon={Heart} compact />
                <p className="text-slate-700" style={metaTextStyle}>
                  {validInterests.join('  ·  ')}
                </p>
              </section>
            )}
          </div>
        )}

        <div
          className={`${hasLeftCol ? 'col-span-6' : 'col-span-12'} flex flex-col`}
          style={{ gap: `${Math.max(10, density.itemGap + 2)}px` }}
        >
          {renderSkillsBlock(false, isCardSections || isAts ? 'pills' : 'dots')}
          {validLanguages.length > 0 && (
            <section>
              <SectionHeading title={headings.languages} icon={Languages} compact />
              {renderLanguageItems(false, isCardSections || isAts ? 'bars' : 'dots')}
            </section>
          )}

          {validQualities.length > 0 && (
            <section>
              <SectionHeading title={headings.qualities} icon={CheckCircle2} compact />
              <div className="flex flex-wrap gap-1.5">
                {validQualities.map((q, idx) => (
                  <span
                    key={idx}
                    className="font-semibold px-1.5 py-0.5 rounded"
                    style={{
                      ...badgeTextStyle,
                      backgroundColor: `${accentColor}12`,
                      color: accentColor,
                    }}
                  >
                    {q}
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    );
  };

  // Render an ordered list of block IDs assigned to a given page cleanly with grouped headings
  const renderPageBlocks = (
    ids: string[],
    opts: { boxedSummary: boolean; compactExpCards: boolean; compactEduCards?: boolean }
  ) => {
    const resolved = ids
      .map((id) => blockById.get(id))
      .filter((b): b is MainBlock => Boolean(b));

    type Segment =
      | { type: 'single'; block: MainBlock }
      | { type: 'exp-group'; blocks: Extract<MainBlock, { kind: 'exp' }>[] }
      | { type: 'edu-group'; blocks: Extract<MainBlock, { kind: 'edu' }>[] }
      | { type: 'proj-group'; blocks: Extract<MainBlock, { kind: 'proj' }>[] };

    const segments: Segment[] = [];
    for (const b of resolved) {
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
      } else {
        segments.push({ type: 'single', block: b });
      }
    }

    return (
      <div className="flex flex-col" style={{ gap: `${density.sectionGap}px` }}>
        {segments.map((seg, sIdx) => {
          if (seg.type === 'single') {
            if (seg.block.kind === 'summary') {
              return <React.Fragment key={`s-${sIdx}`}>{renderSummary(opts.boxedSummary)}</React.Fragment>;
            }
            if (seg.block.kind === 'meta-grid') {
              return <React.Fragment key={`mg-${sIdx}`}>{renderSingleColMetaGrid()}</React.Fragment>;
            }
            return null;
          }

          if (seg.type === 'exp-group') {
            const isCont = seg.blocks[0].expIndex > 0;
            return (
              <section key={`eg-${sIdx}`}>
                <SectionHeading
                  title={isCont ? headings.experienceCont : headings.experience}
                  icon={Briefcase}
                />
                <div
                  className={isTimeline ? 'relative pl-4.5 border-l-2 flex flex-col' : 'flex flex-col'}
                  style={{
                    gap: `${density.itemGap}px`,
                    ...(isTimeline ? { borderColor: `${accentColor}45` } : {}),
                  }}
                >
                  {seg.blocks.map((eb) => renderExperienceItem(eb.expIndex, opts.compactExpCards))}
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
                <div className="flex flex-col" style={{ gap: `${Math.max(8, density.itemGap - 1)}px` }}>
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
                <div className="flex flex-col" style={{ gap: `${Math.max(8, density.itemGap - 2)}px` }}>
                  {seg.blocks.map((pr) => renderProjectItem(pr.projIndex))}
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
          {contactItems.map(({ icon: Icon, label }, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span style={{ color: accentColor }}>
                <Icon className="w-3 h-3" />
              </span>
              <span>{label}</span>
            </span>
          ))}
        </div>
      )}
    </header>
  );

  const topBannerHeader = (
    <header
      className="px-7 py-6 text-white flex items-center justify-between gap-5 shrink-0"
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
            className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-white/90"
            style={metaTextStyle}
          >
            {contactItems.map(({ icon: Icon, label }, i) => (
              <span key={i} className="inline-flex items-center gap-1.5">
                <Icon className="w-3.5 h-3.5 text-white/80 shrink-0" />
                <span>{label}</span>
              </span>
            ))}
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
            {contactItems.map(({ icon: Icon, label }, i) => (
              <span key={i} className="inline-flex items-center gap-1.5">
                <span style={{ color: accentColor }}>
                  <Icon className="w-3 h-3 shrink-0" />
                </span>
                <span>{label}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {isSwiss && (
        <div
          className="col-span-4 text-right text-slate-700 space-y-1"
          style={metaTextStyle}
        >
          {contactItems.map(({ icon: Icon, label }, i) => (
            <div key={i} className="flex items-center justify-end gap-1.5">
              <span className="truncate">{label}</span>
              <span style={{ color: accentColor }}>
                <Icon className="w-3 h-3 shrink-0" />
              </span>
            </div>
          ))}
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

  const renderPageSheet = (pageBlockIds: string[], pageIndex: number) => {
    const isFirstPage = pageIndex === 0;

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
          <div className={`grid grid-cols-12 h-full ${layout === 'creative-ribbon' ? 'pl-3.5' : ''}`}>
            {isTwoColLeft && (
              <aside
                className="col-span-4 px-5 text-white flex flex-col justify-start h-full"
                style={{
                  backgroundColor: layout === 'creative-ribbon' ? '#0F172A' : accentColor,
                  paddingTop: density.pagePadY,
                  paddingBottom: density.pagePadY,
                  gap: `${density.sectionGap}px`,
                }}
              >
                {isFirstPage && (
                  <>
                    <div className="flex flex-col" style={{ gap: `${Math.max(10, density.itemGap)}px` }}>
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
                          {contactItems.map(({ icon: Icon, label }, i) => (
                            <div key={i} className="flex items-start gap-2">
                              <Icon className="w-3.5 h-3.5 text-white/80 shrink-0 mt-0.5" />
                              <span className="break-all leading-snug">{label}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {renderSidebarMetaSections(true, 'bars')}
                  </>
                )}
              </aside>
            )}

            <main
              className="col-span-8 px-7 flex flex-col justify-start h-full overflow-hidden"
              style={{
                paddingTop: density.pagePadY,
                paddingBottom: density.pagePadY,
                gap: `${density.sectionGap}px`,
              }}
            >
              {isFirstPage && isTwoColRight && twoColRightHeader}
              {renderPageBlocks(pageBlockIds, {
                boxedSummary: true,
                compactExpCards: layout === 'creative-ribbon',
              })}
            </main>

            {isTwoColRight && (
              <aside
                className="col-span-4 px-5 text-white flex flex-col justify-start h-full"
                style={{
                  backgroundColor: accentColor,
                  paddingTop: density.pagePadY,
                  paddingBottom: density.pagePadY,
                  gap: `${density.sectionGap}px`,
                }}
              >
                {isFirstPage && renderSidebarMetaSections(true, 'bars')}
              </aside>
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
              className="px-7 grid grid-cols-12 gap-6 flex-1 overflow-hidden"
              style={{
                paddingTop: isFirstPage ? Math.round(density.pagePadY * 0.85) : density.pagePadY,
                paddingBottom: density.pagePadY,
              }}
            >
              <div className={validEducation.length > 0 || hasSidebarMetaContent ? 'col-span-8 flex flex-col justify-start h-full' : 'col-span-12 flex flex-col justify-start h-full'}>
                {renderPageBlocks(pageBlockIds, {
                  boxedSummary: true,
                  compactExpCards: false,
                })}
              </div>

              {(validEducation.length > 0 || hasSidebarMetaContent) && (
                <div
                  className="col-span-4 rounded-xl p-4 flex flex-col justify-start h-full border"
                  style={{
                    backgroundColor: `${accentColor}08`,
                    borderColor: `${accentColor}24`,
                    gap: `${density.sectionGap}px`,
                  }}
                >
                  {isFirstPage && (
                    <>
                      {renderEducationAll()}
                      {renderSidebarMetaSections(false, 'bars')}
                    </>
                  )}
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
              className="px-7 flex flex-col justify-start flex-1 overflow-hidden"
              style={{
                paddingTop: density.pagePadY,
                paddingBottom: density.pagePadY,
                gap: `${density.sectionGap}px`,
              }}
            >
              {isFirstPage && editorialHeader}

              {isSwiss ? (
                <div className="grid grid-cols-12 gap-5 flex-1">
                  {(validEducation.length > 0 || hasSidebarMetaContent) && (
                    <div
                      className="col-span-4 rounded-xl p-3.5 border flex flex-col justify-start h-full"
                      style={{
                        backgroundColor: `${accentColor}07`,
                        borderColor: `${accentColor}22`,
                        gap: `${density.sectionGap}px`,
                      }}
                    >
                      {isFirstPage && (
                        <>
                          {renderEducationAll()}
                          {renderSidebarMetaSections(false, 'dots')}
                        </>
                      )}
                    </div>
                  )}
                  <div className={validEducation.length > 0 || hasSidebarMetaContent ? 'col-span-8 flex flex-col justify-start' : 'col-span-12 flex flex-col justify-start'}>
                    {renderPageBlocks(pageBlockIds, {
                      boxedSummary: true,
                      compactExpCards: false,
                    })}
                  </div>
                </div>
              ) : (
                renderPageBlocks(pageBlockIds, {
                  boxedSummary: isCardSections || isPhotoSquareTop,
                  compactExpCards: isCardSections,
                  compactEduCards: isCardSections,
                })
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

  // Hidden offscreen DOM measurement block to calculate exact page splits without clipping any section
  const measurementBox = !singlePage ? (
    <div
      ref={measureRef}
      aria-hidden="true"
      style={{ width: `${sheetWidth}px` }}
      className={`fixed -left-[14000px] top-0 bg-white pointer-events-none opacity-0 ${rootFontClass}`}
    >
      {/* Top strip height reference */}
      {(isTopBanner || (!isTwoColLeft && !isTwoColRight)) && (
        <div data-measure-topstrip="true" className="h-2 w-full" />
      )}

      {/* Exact header height reference matching active layout */}
      {isTwoColRight && (
        <div className="grid grid-cols-12">
          <div className="col-span-8 px-7" data-measure-header="true">
            {twoColRightHeader}
          </div>
        </div>
      )}
      {isTopBanner && <div data-measure-header="true">{topBannerHeader}</div>}
      {!isTwoColLeft && !isTwoColRight && !isTopBanner && (
        <div className="px-7" data-measure-header="true">
          {editorialHeader}
        </div>
      )}

      {/* Section headings height reference */}
      <div className="w-[460px]">
        <div data-measure-heading="exp">
          <SectionHeading title={headings.experience} icon={Briefcase} />
        </div>
        <div data-measure-heading="edu">
          <SectionHeading title={headings.education} icon={GraduationCap} />
        </div>
        <div data-measure-heading="proj">
          <SectionHeading title={headings.projects} icon={FolderKanban} />
        </div>
      </div>

      {/* Main blocks rendered inside the exact same column width as the target template */}
      {(isTwoColLeft || isTwoColRight) && (
        <div className={`grid grid-cols-12 ${layout === 'creative-ribbon' ? 'pl-3.5' : ''}`}>
          <div className="col-span-8 px-7">
            {mainBlocks.map((b) => (
              <div key={b.id} data-measure-block={b.id}>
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
          </div>
        </div>
      )}

      {isTopBanner && (
        <div className="px-7 grid grid-cols-12 gap-6">
          <div className="col-span-8">
            {mainBlocks.map((b) => (
              <div key={b.id} data-measure-block={b.id}>
                {b.kind === 'summary' && renderSummary(true)}
                {b.kind === 'exp' && renderExperienceItem(b.expIndex, false)}
                {b.kind === 'proj' && renderProjectItem(b.projIndex)}
              </div>
            ))}
          </div>
        </div>
      )}

      {isSwiss && (
        <div className="px-7 grid grid-cols-12 gap-5">
          <div className="col-span-8 col-start-5">
            {mainBlocks.map((b) => (
              <div key={b.id} data-measure-block={b.id}>
                {b.kind === 'summary' && renderSummary(true)}
                {b.kind === 'exp' && renderExperienceItem(b.expIndex, false)}
                {b.kind === 'proj' && renderProjectItem(b.projIndex)}
              </div>
            ))}
          </div>
        </div>
      )}

      {!isTwoColLeft && !isTwoColRight && !isTopBanner && !isSwiss && (
        <div className="px-7">
          {mainBlocks.map((b) => (
            <div key={b.id} data-measure-block={b.id}>
              {b.kind === 'summary' && renderSummary(isCardSections || isPhotoSquareTop)}
              {b.kind === 'exp' && (
                <div className={isTimeline ? 'pl-4.5' : ''}>
                  {renderExperienceItem(b.expIndex, isCardSections)}
                </div>
              )}
              {b.kind === 'edu' && renderEducationItem(b.eduIndex, isCardSections)}
              {b.kind === 'proj' && renderProjectItem(b.projIndex)}
              {b.kind === 'meta-grid' && renderSingleColMetaGrid()}
            </div>
          ))}
        </div>
      )}
    </div>
  ) : null;

  const sheets = (
    <div ref={cvRef} className="flex flex-col" style={{ gap: `${PAGE_GAP_PX}px` }}>
      {effectivePages.map((pageIds, pIdx) => renderPageSheet(pageIds, pIdx))}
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

  const pageCount = effectivePages.length;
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
        {pageCount > 1 && (
          <p className="text-center text-[11px] font-medium text-[#1E293B] bg-[#F8FAFC] border border-slate-200 rounded-lg px-3 py-1.5">
            {headings.multiPageNotice(pageCount, formatMeta.pageFormat)}
          </p>
        )}
      </div>
    </>
  );
};
