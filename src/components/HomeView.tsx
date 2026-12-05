import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Mail,
  Maximize2,
  MessageCircle,
  Phone,
  Share2,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getSampleCvForTemplate } from '../data/templates';
import { APP_VERSION } from '../lib/appVersion';
import { getTemplateCanadaStatus } from '../lib/cvFormat';
import { buildWhatsAppUrl } from '../lib/pricing';
import { CvTemplate, HomeSettings, TemplateCategory } from '../types/cv';
import { BrandLogo } from './BrandLogo';
import { CvRenderer } from './CvRenderer';
import { TemplatePreviewThumb } from './TemplatePreviewThumb';

type GalleryFilter = 'Tous' | TemplateCategory | 'Avec photo';

const CATEGORIES: GalleryFilter[] = [
  'Tous',
  'Standards',
  'Ultra pro',
  'Recommandés',
  'Demandés',
  'Tendances',
  'Avec photo',
];

const SHORT_SLIDE_CAPTIONS = [
  'CV pro prêt en quelques minutes.',
  'Optimisé ATS pour les recruteurs.',
  'Téléchargement direct PDF et Word.',
  'Créez et exportez sur téléphone.',
];

function getCompactSlideCaption(rawCaption: string | undefined, idx: number, fallback: string): string {
  const clean = (rawCaption || fallback || '').trim();
  if (clean && clean.length <= 40) return clean;
  return SHORT_SLIDE_CAPTIONS[idx % SHORT_SLIDE_CAPTIONS.length];
}

const A4_WIDTH = 794;
const A4_HEIGHT = 1123;

interface CvFullscreenZoomModalProps {
  template: CvTemplate;
  onClose: () => void;
  onChoose: (template: CvTemplate) => void;
}

const CvFullscreenZoomModal: React.FC<CvFullscreenZoomModalProps> = ({
  template,
  onClose,
  onChoose,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 380, height: 600 });
  const [zoom, setZoom] = useState(1);

  const zoomRef = useRef(1);
  zoomRef.current = zoom;

  const sampleCv = useMemo(() => {
    const raw = getSampleCvForTemplate(template.id);
    if (template.hasPhoto && !raw.photoDataUrl) {
      return { ...raw, photoDataUrl: '/portraits/p1.jpg' };
    }
    return raw;
  }, [template.id, template.hasPhoto]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      setStageSize({
        width: el.clientWidth || 380,
        height: el.clientHeight || 600,
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Pinch-to-zoom & mobile double-tap support on the zoomable stage
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    let initialPinchDist: number | null = null;
    let initialZoom = 1;
    let lastTapTime = 0;
    let touchMoved = false;
    let tapStartPos: { x: number; y: number } | null = null;

    const getDistance = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        initialPinchDist = getDistance(e.touches[0], e.touches[1]);
        initialZoom = zoomRef.current;
        touchMoved = true;
      } else if (e.touches.length === 1) {
        touchMoved = false;
        tapStartPos = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && initialPinchDist) {
        e.preventDefault();
        const currentDist = getDistance(e.touches[0], e.touches[1]);
        const nextZoom = Math.min(2.8, Math.max(1, initialZoom * (currentDist / initialPinchDist)));
        setZoom(Number(nextZoom.toFixed(2)));
      } else if (e.touches.length === 1 && tapStartPos) {
        const dx = Math.abs(e.touches[0].clientX - tapStartPos.x);
        const dy = Math.abs(e.touches[0].clientY - tapStartPos.y);
        if (dx > 10 || dy > 10) {
          touchMoved = true;
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        initialPinchDist = null;
      }
      if (e.touches.length === 0 && !touchMoved && e.changedTouches.length === 1) {
        const now = Date.now();
        if (now - lastTapTime < 280) {
          e.preventDefault();
          setZoom((prev) => (prev > 1.25 ? 1 : 2));
          lastTapTime = 0;
        } else {
          lastTapTime = now;
        }
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  const padX = stageSize.width < 640 ? 20 : 48;
  const padY = stageSize.height < 640 ? 20 : 40;
  const baseScale = Math.min(
    Math.max(0.25, (stageSize.width - padX) / A4_WIDTH),
    Math.max(0.25, (stageSize.height - padY) / A4_HEIGHT),
    1.05
  );
  const effectiveScale = baseScale * zoom;
  const scaledWidth = Math.round(A4_WIDTH * effectiveScale);
  const scaledHeight = Math.round(A4_HEIGHT * effectiveScale);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/95 backdrop-blur-xs flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={`Aperçu plein écran du modèle ${template.name}`}
    >
      {/* Always-visible Sticky Top Action Bar */}
      <div className="shrink-0 bg-[#1E293B]/95 border-b border-slate-700/70 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-white truncate font-display">
            {template.name}
          </h2>
          <p className="text-[11px] text-slate-300 truncate hidden sm:block">
            {template.category} · {template.tag}
            {template.hasPhoto && !template.tag.toLowerCase().includes('photo') ? ' · Avec photo' : ''}
            {getTemplateCanadaStatus(template).status === 'recommended'
              ? ' · Recommandé pour le Canada'
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="hidden xs:flex sm:flex items-center rounded-xl bg-[#0F172A] border border-slate-700/80 p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.35).toFixed(2))))}
              disabled={zoom <= 1}
              aria-label="Dézoomer"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-200 hover:bg-[#1E293B] disabled:opacity-40 transition-colors duration-200"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="px-1.5 text-[11px] font-semibold text-slate-200 tabular-nums min-w-[42px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.8, Number((z + 0.35).toFixed(2))))}
              disabled={zoom >= 2.8}
              aria-label="Zoomer"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-200 hover:bg-[#1E293B] disabled:opacity-40 transition-colors duration-200"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onChoose(template)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[40px] whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            Choisir ce modèle
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l'aperçu"
            className="w-10 h-10 min-w-[40px] min-h-[40px] rounded-xl bg-[#0F172A] border border-slate-700/80 text-white hover:bg-[#1E293B] hover:border-[#C9A24D]/60 active:scale-[0.98] flex items-center justify-center transition-all duration-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Scrollable Vector-Sharp A4 Canvas Stage */}
      <div
        ref={stageRef}
        onDoubleClick={() => setZoom((prev) => (prev > 1.25 ? 1 : 2))}
        className="flex-1 overflow-auto flex p-2.5 sm:p-5 touch-pan-x touch-pan-y select-none cursor-zoom-in"
      >
        <div
          className="m-auto shrink-0 rounded-xl overflow-hidden shadow-2xl bg-white ring-1 ring-[#C9A24D]/35"
          style={{ width: `${scaledWidth}px`, height: `${scaledHeight}px` }}
        >
          <div
            style={{
              width: `${A4_WIDTH}px`,
              height: `${A4_HEIGHT}px`,
              transform: `scale(${effectiveScale})`,
              transformOrigin: 'top left',
            }}
          >
            <CvRenderer
              cv={sampleCv}
              layout={template.layout}
              accentColor={template.accentColor}
              hasPhoto={template.hasPhoto}
              fixedA4Width
              singlePage
              priority
            />
          </div>
        </div>
      </div>

      {/* Bottom Help Hint + Mobile Quick Zoom Controls */}
      <div className="shrink-0 bg-[#1E293B]/95 border-t border-slate-700/70 px-3 py-1.5 flex items-center justify-center gap-3 text-[11px] text-slate-300">
        <span>Double-clic ou pincez pour zoomer</span>
        <span className="text-slate-500">·</span>
        <button
          type="button"
          onClick={() => setZoom((prev) => (prev > 1.25 ? 1 : 2))}
          className="text-[#E2C275] font-semibold hover:underline"
        >
          {zoom > 1.25 ? 'Réinitialiser (100%)' : 'Zoom x2'}
        </button>
      </div>
    </div>
  );
};

interface HomeViewProps {
  settings: HomeSettings;
  templates: CvTemplate[];
  selectedTemplateId: string;
  searchQuery: string;
  publicAppUrl: string;
  whatsappNumber: string;
  socialProofMessage: string;
  communityUrl: string;
  onSelectTemplate: (templateId: string) => void;
  onStartWithTemplate: (template: CvTemplate) => void;
  onOpenPricing: () => void;
  onOpenImport: () => void;
  onOpenCoverLetter: () => void;
  onOpenHelp: () => void;
  onOpenShare: () => void;
  shareCopied?: boolean;
  onOpenInstall: () => void;
  showInstallButton: boolean;
}

export const HomeView: React.FC<HomeViewProps> = ({
  settings,
  templates,
  selectedTemplateId,
  searchQuery,
  publicAppUrl,
  whatsappNumber,
  socialProofMessage,
  communityUrl,
  onSelectTemplate,
  onStartWithTemplate,
  onOpenPricing,
  onOpenImport,
  onOpenCoverLetter,
  onOpenHelp,
  onOpenShare,
  shareCopied = false,
  onOpenInstall,
  showInstallButton,
}) => {
  const [activeCategory, setActiveCategory] = useState<GalleryFilter>('Tous');
  const [slideIndex, setSlideIndex] = useState(0);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [zoomPreviewTemplate, setZoomPreviewTemplate] = useState<CvTemplate | null>(null);

  const touchStartXRef = useRef<number | null>(null);
  const touchEndXRef = useRef<number | null>(null);

  const slides = settings.slides?.length ? settings.slides : [];

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % slides.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [slides.length]);

  const filteredTemplates = useMemo(
    () =>
      templates.filter((t) => {
        if (t.active === false) return false;
        const matchesCat =
          activeCategory === 'Tous' ||
          (activeCategory === 'Avec photo' ? t.hasPhoto : t.category === activeCategory);
        const q = searchQuery.trim().toLowerCase();
        const matchesSearch =
          !q ||
          t.name.toLowerCase().includes(q) ||
          t.tag.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          (t.hasPhoto && q.includes('photo'));
        return matchesCat && matchesSearch;
      }),
    [templates, activeCategory, searchQuery]
  );

  // Reset carousel to the first item whenever filter or search changes
  useEffect(() => {
    setCarouselIndex(0);
  }, [activeCategory, searchQuery]);

  // Clamp index if filtered list shrinks
  useEffect(() => {
    if (filteredTemplates.length > 0 && carouselIndex >= filteredTemplates.length) {
      setCarouselIndex(0);
    }
  }, [filteredTemplates.length, carouselIndex]);

  // Sync active template selection smoothly
  useEffect(() => {
    const active = filteredTemplates[carouselIndex];
    if (active && active.id !== selectedTemplateId) {
      onSelectTemplate(active.id);
    }
  }, [filteredTemplates, carouselIndex, selectedTemplateId, onSelectTemplate]);

  // Preload portraits for immediate neighbors so swiping stays instant
  useEffect(() => {
    const n = filteredTemplates.length;
    if (n === 0 || typeof Image === 'undefined') return;
    const offsets = [-2, -1, 0, 1, 2];
    offsets.forEach((offset) => {
      const idx = ((carouselIndex + offset) % n + n) % n;
      const tpl = filteredTemplates[idx];
      if (!tpl) return;
      const sample = getSampleCvForTemplate(tpl.id);
      const src = sample.photoDataUrl || (tpl.hasPhoto ? '/portraits/p1.jpg' : undefined);
      if (src) {
        const img = new Image();
        img.src = src;
      }
    });
  }, [filteredTemplates, carouselIndex]);

  const handlePrev = useCallback(() => {
    const n = filteredTemplates.length;
    if (n <= 1) return;
    setCarouselIndex((prev) => (prev - 1 + n) % n);
  }, [filteredTemplates.length]);

  const handleNext = useCallback(() => {
    const n = filteredTemplates.length;
    if (n <= 1) return;
    setCarouselIndex((prev) => (prev + 1) % n);
  }, [filteredTemplates.length]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchEndXRef.current = null;
    touchStartXRef.current = e.targetTouches[0]?.clientX ?? null;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndXRef.current = e.targetTouches[0]?.clientX ?? null;
  };

  const handleTouchEnd = () => {
    if (touchStartXRef.current === null || touchEndXRef.current === null) return;
    const distance = touchStartXRef.current - touchEndXRef.current;
    if (distance > 42) {
      handleNext();
    } else if (distance < -42) {
      handlePrev();
    }
    touchStartXRef.current = null;
    touchEndXRef.current = null;
  };

  const currentSlideIdx = slideIndex % Math.max(slides.length, 1);
  const activeSlide = slides[currentSlideIdx];
  const compactSlideCaption = getCompactSlideCaption(
    activeSlide?.caption,
    currentSlideIdx,
    settings.heroSubtitle
  );

  const activeTemplate = filteredTemplates[carouselIndex] || null;

  const totalCount = filteredTemplates.length;
  const prevIndex =
    totalCount >= 3
      ? (carouselIndex - 1 + totalCount) % totalCount
      : totalCount === 2 && carouselIndex === 1
      ? 0
      : null;
  const nextIndex =
    totalCount >= 3
      ? (carouselIndex + 1) % totalCount
      : totalCount === 2 && carouselIndex === 0
      ? 1
      : null;

  const prevTemplate = prevIndex !== null ? filteredTemplates[prevIndex] : null;
  const nextTemplate = nextIndex !== null ? filteredTemplates[nextIndex] : null;

  const supportWhatsAppUrl = buildWhatsAppUrl(
    whatsappNumber || '+229 0154115223',
    'Bonjour Elite CV, j’ai besoin d’assistance.'
  );

  return (
    <div className="flex flex-col w-full overflow-x-clip">
      {/* Compact Hero Slideshow: kept small on mobile, moderate on tablet/desktop */}
      <section className="max-w-[1200px] w-full mx-auto px-3 sm:px-4 lg:px-6 pt-1.5 sm:pt-3">
        <div className="relative rounded-xl overflow-hidden bg-[#0F172A] h-[56px] sm:h-[72px] md:h-[84px] lg:h-[96px] border border-[#C9A24D]/30 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.35)]">
          {activeSlide ? (
            <img
              key={activeSlide.id}
              src={activeSlide.imageUrl}
              alt={compactSlideCaption || settings.heroTitle}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover transition-opacity duration-300"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#0F172A]" />
          )}

          <div className="absolute inset-0 bg-gradient-to-r from-[#0F172A]/95 via-[#0F172A]/82 to-[#1E293B]/45" />

          <div className="absolute inset-0 px-3 py-1.5 sm:px-5 sm:py-2 lg:px-7 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-[13px] sm:text-lg md:text-xl lg:text-2xl font-bold text-white tracking-tight leading-tight whitespace-nowrap font-display">
                  {settings.heroTitle}
                </h1>
                {activeSlide?.stepLabel && (
                  <span className="hidden md:inline-block text-[11px] lg:text-xs font-semibold text-[#E2C275] whitespace-nowrap shrink-0">
                    · {activeSlide.stepLabel}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] sm:text-xs lg:text-sm text-slate-200 leading-tight whitespace-nowrap">
                {compactSlideCaption}
              </p>
            </div>

            {slides.length > 1 && (
              <div className="flex items-center gap-1.5 shrink-0">
                {slides.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`Diapositive ${idx + 1}`}
                    onClick={() => setSlideIndex(idx)}
                    className={`h-1.5 rounded-full transition-all duration-200 ${
                      idx === currentSlideIdx
                        ? 'w-5 bg-[#C9A24D]'
                        : 'w-1.5 bg-white/40 hover:bg-white/75'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Filters + Horizontal Centered CV Carousel */}
      <section id="modeles" className="max-w-[1200px] w-full mx-auto px-3 sm:px-4 lg:px-6 pt-2 md:pt-3.5 pb-4 md:pb-6 flex flex-col">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {CATEGORIES.map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 active:scale-[0.98] transition-all duration-200 min-h-[34px] sm:min-h-[38px] ${
                    active
                      ? 'bg-[#0F172A] text-[#C9A24D] border border-[#0F172A] shadow-sm'
                      : 'bg-white text-[#0F172A] border border-slate-200/90 hover:border-[#C9A24D]/60 hover:bg-white shadow-2xs'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {totalCount > 0 && (
            <p className="text-xs font-semibold text-[#64748B] whitespace-nowrap shrink-0 tabular-nums px-1.5">
              {carouselIndex + 1} / {totalCount}
            </p>
          )}
        </div>

        {/* Horizontal Carousel */}
        {totalCount === 0 || !activeTemplate ? (
          <div className="mt-4 rounded-xl bg-white border border-slate-200/90 p-8 text-center shadow-sm">
            <p className="text-sm font-semibold text-[#0F172A]">
              Aucun modèle ne correspond à votre recherche.
            </p>
            <button
              type="button"
              onClick={() => setActiveCategory('Tous')}
              className="mt-3 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-5 py-2.5 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
            >
              Afficher tous les modèles
            </button>
          </div>
        ) : (
          <div
            className="mt-1.5 sm:mt-2.5 md:mt-3.5 flex flex-col items-center outline-none w-full"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                handlePrev();
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                handleNext();
              }
            }}
          >
            {/* Carousel Stage with centered large CV and left/right peeks */}
            <div
              className="relative w-full max-w-full flex items-center justify-center overflow-hidden py-1 sm:py-2 touch-pan-y select-none"
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
            >
              {/* Previous CV Peek (Desktop >= 1024px) */}
              <div className="hidden lg:flex flex-1 min-w-0 justify-end pr-3 xl:pr-5 z-0">
                {prevTemplate && prevIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setCarouselIndex(prevIndex)}
                    aria-label={`Voir le modèle précédent : ${prevTemplate.name}`}
                    className="w-[192px] xl:w-[250px] shrink-0 opacity-65 hover:opacity-95 scale-[0.9] transition-all duration-300 rounded-xl focus:outline-none cursor-pointer"
                  >
                    <TemplatePreviewThumb template={prevTemplate} />
                  </button>
                )}
              </div>

              {/* Previous CV Peek (Tablet 768-1023px) */}
              <div className="hidden md:flex lg:hidden flex-1 min-w-0 justify-end -mr-3 z-0">
                {prevTemplate && prevIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setCarouselIndex(prevIndex)}
                    aria-label={`Voir le modèle précédent : ${prevTemplate.name}`}
                    className="w-[148px] shrink-0 opacity-60 hover:opacity-90 scale-[0.88] transition-all duration-300 rounded-xl focus:outline-none cursor-pointer"
                  >
                    <TemplatePreviewThumb template={prevTemplate} />
                  </button>
                )}
              </div>

              {/* Previous CV Peek (Small 640-767px) */}
              <div className="hidden sm:flex md:hidden flex-1 min-w-0 justify-end -mr-4 z-0">
                {prevTemplate && prevIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setCarouselIndex(prevIndex)}
                    aria-label={`Voir le modèle précédent : ${prevTemplate.name}`}
                    className="w-[130px] shrink-0 opacity-55 hover:opacity-85 scale-[0.82] transition-all duration-300 rounded-xl focus:outline-none cursor-pointer"
                  >
                    <TemplatePreviewThumb template={prevTemplate} />
                  </button>
                )}
              </div>

              {/* Previous CV Peek (Mobile < 640px) */}
              <div className="flex sm:hidden w-[62px] shrink-0 justify-end -mr-6 z-0">
                {prevTemplate && prevIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setCarouselIndex(prevIndex)}
                    aria-label={`Modèle précédent : ${prevTemplate.name}`}
                    className="w-[140px] shrink-0 opacity-50 scale-[0.76] transition-all duration-300 rounded-xl focus:outline-none"
                  >
                    <TemplatePreviewThumb template={prevTemplate} />
                  </button>
                )}
              </div>

              {/* Left Arrow Button */}
              {totalCount > 1 && (
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Modèle précédent"
                  className="absolute left-1 sm:left-2 lg:left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 min-w-[40px] min-h-[40px] rounded-full bg-white/95 border border-slate-200/90 text-[#0F172A] shadow-md hover:bg-[#0F172A] hover:text-[#C9A24D] hover:border-[#0F172A] active:scale-[0.95] transition-all duration-200 flex items-center justify-center"
                >
                  <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
              )}

              {/* Active Centered A4 CV: mobile 208px (unchanged), tablet >=450px (460px), desktop >=560px (568-580px) */}
              <div className="relative z-10 w-[208px] sm:w-[298px] md:w-[460px] lg:w-[568px] xl:w-[580px] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onSelectTemplate(activeTemplate.id);
                    setZoomPreviewTemplate(activeTemplate);
                  }}
                  aria-label={`Agrandir le modèle ${activeTemplate.name}`}
                  className="group relative w-full text-left rounded-xl ring-2 ring-[#C9A24D]/85 shadow-[0_18px_40px_-14px_rgba(15,23,42,0.28)] hover:shadow-[0_22px_48px_-14px_rgba(15,23,42,0.36)] transition-all duration-300 focus:outline-none cursor-zoom-in"
                >
                  <TemplatePreviewThumb template={activeTemplate} priority />
                  <span className="absolute bottom-2 right-2 md:bottom-3 md:right-3 inline-flex items-center gap-1 rounded-xl bg-[#0F172A]/90 border border-[#C9A24D]/45 text-white px-2.5 py-1 text-[10px] md:text-xs font-semibold opacity-92 group-hover:opacity-100 shadow-sm transition-opacity duration-200">
                    <Maximize2 className="w-3 h-3 md:w-3.5 md:h-3.5 text-[#C9A24D]" />
                    Agrandir
                  </span>
                </button>
              </div>

              {/* Right Arrow Button */}
              {totalCount > 1 && (
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Modèle suivant"
                  className="absolute right-1 sm:right-2 lg:right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 min-w-[40px] min-h-[40px] rounded-full bg-white/95 border border-slate-200/90 text-[#0F172A] shadow-md hover:bg-[#0F172A] hover:text-[#C9A24D] hover:border-[#0F172A] active:scale-[0.95] transition-all duration-200 flex items-center justify-center"
                >
                  <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
              )}

              {/* Next CV Peek (Desktop >= 1024px) */}
              <div className="hidden lg:flex flex-1 min-w-0 justify-start pl-3 xl:pl-5 z-0">
                {nextTemplate && nextIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setCarouselIndex(nextIndex)}
                    aria-label={`Voir le modèle suivant : ${nextTemplate.name}`}
                    className="w-[192px] xl:w-[250px] shrink-0 opacity-65 hover:opacity-95 scale-[0.9] transition-all duration-300 rounded-xl focus:outline-none cursor-pointer"
                  >
                    <TemplatePreviewThumb template={nextTemplate} />
                  </button>
                )}
              </div>

              {/* Next CV Peek (Tablet 768-1023px) */}
              <div className="hidden md:flex lg:hidden flex-1 min-w-0 justify-start -ml-3 z-0">
                {nextTemplate && nextIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setCarouselIndex(nextIndex)}
                    aria-label={`Voir le modèle suivant : ${nextTemplate.name}`}
                    className="w-[148px] shrink-0 opacity-60 hover:opacity-90 scale-[0.88] transition-all duration-300 rounded-xl focus:outline-none cursor-pointer"
                  >
                    <TemplatePreviewThumb template={nextTemplate} />
                  </button>
                )}
              </div>

              {/* Next CV Peek (Small 640-767px) */}
              <div className="hidden sm:flex md:hidden flex-1 min-w-0 justify-start -ml-4 z-0">
                {nextTemplate && nextIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setCarouselIndex(nextIndex)}
                    aria-label={`Voir le modèle suivant : ${nextTemplate.name}`}
                    className="w-[130px] shrink-0 opacity-55 hover:opacity-85 scale-[0.82] transition-all duration-300 rounded-xl focus:outline-none cursor-pointer"
                  >
                    <TemplatePreviewThumb template={nextTemplate} />
                  </button>
                )}
              </div>

              {/* Next CV Peek (Mobile < 640px) */}
              <div className="flex sm:hidden w-[62px] shrink-0 justify-start -ml-6 z-0">
                {nextTemplate && nextIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setCarouselIndex(nextIndex)}
                    aria-label={`Modèle suivant : ${nextTemplate.name}`}
                    className="w-[140px] shrink-0 opacity-50 scale-[0.76] transition-all duration-300 rounded-xl focus:outline-none"
                  >
                    <TemplatePreviewThumb template={nextTemplate} />
                  </button>
                )}
              </div>
            </div>

            {/* Active Template Name, Metadata & Primary Action */}
            <div className="mt-1.5 sm:mt-2 md:mt-3 w-full max-w-md flex flex-col items-center text-center px-2">
              <div className="flex items-center justify-center gap-2">
                <h2 className="text-sm sm:text-lg font-bold text-[#0F172A] font-display">
                  {activeTemplate.name}
                </h2>
                <span className="text-[11px] sm:text-xs font-semibold text-[#64748B] tabular-nums">
                  {carouselIndex + 1} / {totalCount}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-[#64748B]">
                {activeTemplate.category} · {activeTemplate.tag}
                {activeTemplate.hasPhoto && !activeTemplate.tag.toLowerCase().includes('photo')
                  ? ' · Avec photo'
                  : ''}
              </p>
              {getTemplateCanadaStatus(activeTemplate).status === 'recommended' && (
                <span className="mt-1 inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                  Recommandé pour le Canada
                </span>
              )}

              <div className="mt-2 sm:mt-2.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2 w-full">
                <button
                  type="button"
                  onClick={() => {
                    onSelectTemplate(activeTemplate.id);
                    onStartWithTemplate(activeTemplate);
                  }}
                  className="w-full sm:w-auto sm:min-w-[220px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-6 py-2.5 sm:py-3 text-sm font-bold text-[#0F172A] shadow-sm hover:shadow-md active:scale-[0.98] transition-all duration-200 min-h-[42px] sm:min-h-[46px] whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  Choisir ce modèle
                </button>
                <button
                  type="button"
                  onClick={onOpenCoverLetter}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-[#0F172A]/20 bg-white hover:bg-[#F8FAFC] hover:border-[#0F172A] px-5 py-2.5 sm:py-3 text-sm font-bold text-[#0F172A] shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[42px] sm:min-h-[46px] whitespace-nowrap"
                >
                  <FileText className="w-4 h-4 shrink-0 text-[#9A7420]" />
                  Lettre de motivation
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {zoomPreviewTemplate && (
        <CvFullscreenZoomModal
          template={zoomPreviewTemplate}
          onClose={() => setZoomPreviewTemplate(null)}
          onChoose={(tpl) => {
            onSelectTemplate(tpl.id);
            setZoomPreviewTemplate(null);
            onStartWithTemplate(tpl);
          }}
        />
      )}

      {/* REAL FOOTER: follows directly after the Choose button without empty gap */}
      <footer className="mt-3 sm:mt-4 bg-[#0F172A] text-slate-300 border-t border-[#1E293B]">
        <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-8 grid grid-cols-1 md:grid-cols-12 gap-8">
          {/* Brand + Description + Share/Install */}
          <div className="md:col-span-5 space-y-3">
            <div className="flex items-center gap-3 text-white">
              <BrandLogo size="md" variant="dark" />
              <span className="text-lg font-bold tracking-tight font-display">Elite CV</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-md">
              Créez, importez et optimisez votre CV professionnel en français depuis votre téléphone
              ou ordinateur. Aperçu gratuit, formats PDF et Word prêts pour les recruteurs.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenShare}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E293B] border border-slate-700/80 px-4 py-2.5 text-xs font-semibold text-white hover:border-[#C9A24D]/60 shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
              >
                {shareCopied ? (
                  <>
                    <Check className="w-4 h-4 text-[#C9A24D]" />
                    Lien copié
                  </>
                ) : (
                  <>
                    <Share2 className="w-4 h-4 text-[#C9A24D]" />
                    Partager l’application
                  </>
                )}
              </button>
              {showInstallButton && (
                <button
                  type="button"
                  onClick={onOpenInstall}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                >
                  <Download className="w-4 h-4" />
                  Installer l’application
                </button>
              )}
            </div>
          </div>

          {/* Navigation Links */}
          <div className="md:col-span-3 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#C9A24D] font-display">
              Navigation
            </h3>
            <ul className="space-y-2 text-xs sm:text-sm">
              <li>
                <a
                  href="#modeles"
                  className="hover:text-[#E2C275] transition-colors duration-200 inline-block py-0.5"
                >
                  Modèles
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenPricing}
                  className="hover:text-[#E2C275] transition-colors duration-200 py-0.5 text-left"
                >
                  Tarifs
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenImport}
                  className="hover:text-[#E2C275] transition-colors duration-200 py-0.5 text-left"
                >
                  Importer mon CV
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenCoverLetter}
                  className="hover:text-[#E2C275] transition-colors duration-200 py-0.5 text-left"
                >
                  Lettre de motivation
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenHelp}
                  className="hover:text-[#E2C275] transition-colors duration-200 py-0.5 text-left"
                >
                  Aide
                </button>
              </li>
            </ul>
          </div>

          {/* Contact / Assistance */}
          <div className="md:col-span-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#C9A24D] font-display">
              Contact / Assistance
            </h3>
            <div className="space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#C9A24D] shrink-0" />
                <div>
                  <span className="text-slate-400 mr-1.5">E-mail :</span>
                  <a
                    href="mailto:elitecv0@gmail.com"
                    className="text-white hover:text-[#E2C275] underline transition-colors duration-200"
                  >
                    elitecv0@gmail.com
                  </a>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[#C9A24D] shrink-0" />
                  <div>
                    <span className="text-slate-400 mr-1.5">Assistance :</span>
                    <a
                      href="tel:+2290154115223"
                      className="text-white hover:text-[#E2C275] underline font-mono-tabular transition-colors duration-200"
                    >
                      +229 0154115223
                    </a>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pl-6">
                  <a
                    href="tel:+2290154115223"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E293B] border border-slate-700/80 px-3.5 py-2 text-xs font-semibold text-white hover:border-[#C9A24D]/60 shadow-sm active:scale-[0.98] transition-all duration-200"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#C9A24D]" />
                    Appeler
                  </a>
                  <a
                    href={supportWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 shadow-sm active:scale-[0.98] transition-all duration-200"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-[#1E293B] bg-[#0B1120]">
          <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-200">
              <Sparkles className="w-3.5 h-3.5 text-[#C9A24D] shrink-0" />
              <span className="font-medium">{socialProofMessage}</span>
            </div>
            {communityUrl && (
              <a
                href={communityUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 py-2 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 whitespace-nowrap"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                Rejoindre la communauté
              </a>
            )}
          </div>
        </div>

        <div className="border-t border-[#1E293B] py-4 px-4 text-center text-[11px] text-slate-400">
          © {new Date().getFullYear()} Elite CV — Tous droits réservés · Version {APP_VERSION}
        </div>
      </footer>

    </div>
  );
};
