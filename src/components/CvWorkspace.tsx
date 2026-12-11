import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  FileUp,
  Languages,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { ACCENT_PALETTE, DEFAULT_INTERVIEW_SETTINGS } from '../data/templates';
import { layoutToDocxMeta, normalizeCvFontSize } from '../lib/cvDensity';
import { stripImportedBulletPrefix } from '../lib/cvContentRules';
import {
  CV_FORMAT_PHOTO_NOTICE,
  getTemplateCanadaStatus,
  normalizeCvFormat,
} from '../lib/cvFormat';
import {
  downloadCvAsPdf,
  downloadServerProtectedWord,
  sanitizeCvForFirestore,
  verifyServerCvExport,
} from '../lib/exportCv';
import {
  generateInterviewPrepFromServer,
  persistInterviewSession,
} from '../lib/interviewSessions';
import {
  LANGUAGE_LEVEL_OPTIONS,
  LANGUAGE_SUGGESTIONS,
  LanguageEntry,
  buildLanguageRowsFromCv,
  formatLanguageEntry,
} from '../lib/languageUtils';
import {
  buildEmptyCoverLetterForm,
  downloadCoverLetterAsPdf,
  downloadCoverLetterAsWord,
  parsePlainCoverLetterText,
  stringifyCoverLetterFormData,
} from '../lib/exportCoverLetter';
import {
  buildWhatsAppUrl,
  computePackPricing,
  formatCurrencyAmount,
  getDefaultCvOffer,
  getOfferBadgeLabel,
  getOfferPriceDisplay,
  isCvAdaptationOffer,
  isEnglishCvOffer,
  isFullPackOffer,
  isPackWithCoverLetter,
  isRechargeOffer,
  isStandaloneInterviewOffer,
  resolveOfferKind,
} from '../lib/pricing';
import { sanitizeCommunityUrl } from '../lib/publicStats';
import {
  AdaptationSettings,
  AtsReport,
  CommerceSettings,
  CoverLetterLayout,
  CvData,
  CvFontFamily,
  CvFontSize,
  CvTemplate,
  InterviewSessionDoc,
  InterviewSettings,
  JobAdaptationProposal,
  OfferItem,
  PromoQuoteResult,
  UserCvDoc,
} from '../types/cv';
import { COVER_LETTER_TEMPLATES, CoverLetterRenderer } from './CoverLetterRenderer';
import { CvFormatSelector } from './CvFormatSelector';
import { CvRenderer } from './CvRenderer';
import { EnglishTranslationModal } from './EnglishTranslationModal';
import { FontSizeSelector } from './FontSizeSelector';
import { FullCvSectionEditor } from './FullCvSectionEditor';
import { InterviewCoachPanel, InterviewPrepDraft } from './InterviewCoachPanel';
import { JobAdaptationPanel } from './JobAdaptationPanel';
import { PhotoCropModal, getTemplatePhotoShape } from './PhotoCropModal';
import { getOrCreateGuestKey, PromoCodeInput } from './PromoCodeInput';

export const DRAFT_STORAGE_KEY = 'elite_cv_draft_v1';

interface CvWorkspaceProps {
  initialCv: CvData;
  initialTemplate: CvTemplate;
  templates: CvTemplate[];
  offers: OfferItem[];
  commerce: CommerceSettings;
  adaptationSettings: AdaptationSettings;
  interviewSettings?: InterviewSettings;
  whatsappCommunityUrl?: string;
  activeSavedCvDoc?: UserCvDoc | null;
  user: User | null;
  savedCvId?: string | null;
  initialUnlocked?: boolean;
  initialCoverLetter?: string;
  initialAccentColor?: string;
  initialStepIndex?: number;
  initialOpenAdapt?: boolean;
  entryMode?: 'manual' | 'imported' | 'saved';
  initialOfferId?: string;
  initialEnglishCv?: CvData | null;
  initialDisplayLang?: 'fr' | 'en';
  activePromoCode?: string;
  promoQuote?: PromoQuoteResult | null;
  onPromoChange?: (code: string, quote: PromoQuoteResult | null) => void;
  onBackHome: () => void;
  onOpenImport: () => void;
  onOpenAccount: () => void;
  onSaveUserCv: (payload: {
    id?: string | null;
    title: string;
    templateId: string;
    accentColor: string;
    cvData: CvData;
    englishCvData?: CvData | null;
    activeDisplayLang?: 'fr' | 'en';
    coverLetter?: string;
    atsScore?: number;
    offerId?: string;
  }) => Promise<string | null>;
  onAdaptationApplied?: (info: {
    cvKind: 'userCv' | 'privateLink';
    cvId: string;
    cvTitle: string;
    jobOfferText: string;
    proposal: JobAdaptationProposal;
    appliedChangesCount: number;
  }) => Promise<string | void>;
}

const STEP_TITLES = [
  'Informations personnelles',
  'Profil professionnel',
  'Expériences professionnelles',
  'Formations et diplômes',
  'Compétences',
  'Langues',
  'Certifications',
  'Projets et réalisations',
  "Centres d'intérêt (facultatif)",
  'Design',
  'Terminer',
  'Aperçu et mise en forme',
] as const;

const FONT_OPTIONS: { id: CvFontFamily; label: string; hint: string }[] = [
  { id: 'sans', label: 'Moderne Sans', hint: 'Claire et lisible (ATS)' },
  { id: 'serif', label: 'Classique Serif', hint: 'Élégante et éditoriale' },
  { id: 'display', label: 'Structurée Pro', hint: 'Titres affirmés' },
];

type AiSubTab = 'adapt' | 'ats' | 'interview';

export const CvWorkspace: React.FC<CvWorkspaceProps> = ({
  initialCv,
  initialTemplate,
  templates,
  offers,
  commerce,
  adaptationSettings,
  interviewSettings = DEFAULT_INTERVIEW_SETTINGS,
  whatsappCommunityUrl = '',
  activeSavedCvDoc = null,
  user,
  savedCvId,
  initialUnlocked = false,
  initialCoverLetter = '',
  initialAccentColor,
  initialStepIndex = 0,
  initialOpenAdapt = false,
  entryMode = 'manual',
  initialOfferId,
  initialEnglishCv = null,
  initialDisplayLang,
  activePromoCode = '',
  promoQuote = null,
  onPromoChange,
  onBackHome,
  onOpenImport,
  onOpenAccount,
  onSaveUserCv,
  onAdaptationApplied,
}) => {
  const safeCommunityUrl = sanitizeCommunityUrl(whatsappCommunityUrl);
  const [cv, setCv] = useState<CvData>(initialCv);
  const [englishCv, setEnglishCv] = useState<CvData | null>(
    initialEnglishCv ?? activeSavedCvDoc?.englishCvData ?? null
  );
  const [displayLang, setDisplayLang] = useState<'fr' | 'en'>(
    initialDisplayLang ?? activeSavedCvDoc?.activeDisplayLang ?? 'fr'
  );
  const [englishModalOpen, setEnglishModalOpen] = useState(false);
  const [templateId, setTemplateId] = useState<string>(initialTemplate.id);
  const [accentColor, setAccentColor] = useState<string>(
    initialAccentColor || initialTemplate.accentColor
  );
  const [isUnlocked, setIsUnlocked] = useState<boolean>(initialUnlocked);
  const [currentCvId, setCurrentCvId] = useState<string | null>(savedCvId || null);
  const [stepIndex, setStepIndex] = useState<number>(
    Math.max(0, Math.min(STEP_TITLES.length - 1, initialStepIndex))
  );
  const [languageRows, setLanguageRows] = useState<LanguageEntry[]>(() =>
    buildLanguageRowsFromCv(initialCv.languages)
  );
  const [rawPhotoForCrop, setRawPhotoForCrop] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');
  const [exporting, setExporting] = useState<'pdf' | 'word' | null>(null);
  const [exportError, setExportError] = useState('');
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  // Payment & Offer state (CV & Pack offers prioritized in CV workspace)
  const activeOffers = offers.filter(
    (o) =>
      o.active !== false &&
      !o.archived &&
      resolveOfferKind(o) !== 'cover_letter' &&
      !isRechargeOffer(o) &&
      !isStandaloneInterviewOffer(o)
  );
  const fallbackOfferList =
    activeOffers.length > 0
      ? activeOffers
      : offers.filter(
          (o) =>
            o.active !== false &&
            !o.archived &&
            !isRechargeOffer(o) &&
            !isStandaloneInterviewOffer(o)
        );
  const preferredDefaultOffer =
    getDefaultCvOffer(fallbackOfferList) ||
    fallbackOfferList.find((o) => !isEnglishCvOffer(o)) ||
    fallbackOfferList[0];
  const [selectedOfferId, setSelectedOfferId] = useState<string>(
    () =>
      (initialOfferId && fallbackOfferList.find((o) => o.id === initialOfferId)?.id) ||
      activeSavedCvDoc?.offerId ||
      preferredDefaultOffer?.id ||
      ''
  );
  const [showPaymentBox, setShowPaymentBox] = useState<boolean>(false);
  const [checkoutBusy, setCheckoutBusy] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string>('');
  const [createdOrderLink, setCreatedOrderLink] = useState<{
    orderId: string;
    whatsappUrl: string;
    appliedPriceText: string;
  } | null>(null);

  // Pack Cover Letter Studio controls
  const [packLetterLayout, setPackLetterLayout] = useState<CoverLetterLayout>(
    activeSavedCvDoc?.coverLetterLayout || 'classic'
  );
  const [packLetterGenerating, setPackLetterGenerating] = useState(false);
  const [packLetterExporting, setPackLetterExporting] = useState<'pdf' | 'word' | null>(null);
  const [packLetterError, setPackLetterError] = useState('');
  const [showPackLetterCard, setShowPackLetterCard] = useState(false);

  // AI Improve button state
  const [improvingKey, setImprovingKey] = useState<string | null>(null);
  const [improveError, setImproveError] = useState<string>('');

  // AI & ATS Suite state (Step 11 / drawer)
  const [showAiSuite, setShowAiSuite] = useState(initialOpenAdapt);
  const [aiTab, setAiTab] = useState<AiSubTab>('adapt');
  const [jobOffer, setJobOffer] = useState('');
  const [coverLetter, setCoverLetter] = useState(initialCoverLetter);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [atsReport, setAtsReport] = useState<AtsReport | null>(null);
  const [interviewSession, setInterviewSession] = useState<InterviewSessionDoc | null>(null);
  const [interviewDraft, setInterviewDraft] = useState<InterviewPrepDraft | null>(null);

  const [cvPageCount, setCvPageCount] = useState<number>(1);
  const [autoFitBusy, setAutoFitBusy] = useState<boolean>(false);
  const [autoFitNotice, setAutoFitNotice] = useState<string>('');
  const autoFitQueueRef = useRef<CvFontSize[] | null>(null);

  const previewRef = useRef<HTMLDivElement | null>(null);
  const packLetterRef = useRef<HTMLDivElement | null>(null);
  const paymentBoxRef = useRef<HTMLDivElement | null>(null);
  const didMountAutoSaveRef = useRef(false);
  const autoSaveInFlightRef = useRef(false);

  // Sync if initialCv / savedCvId / initialUnlocked updates (e.g. after Import or real-time unlock)
  useEffect(() => {
    setCv(initialCv);
    setLanguageRows(buildLanguageRowsFromCv(initialCv.languages));
  }, [initialCv]);

  useEffect(() => {
    setTemplateId(initialTemplate.id);
    setAccentColor(initialAccentColor || initialTemplate.accentColor);
  }, [initialTemplate.id, initialTemplate.accentColor, initialAccentColor]);

  useEffect(() => {
    setIsUnlocked(initialUnlocked);
  }, [initialUnlocked]);

  useEffect(() => {
    setCurrentCvId(savedCvId || null);
  }, [savedCvId]);

  useEffect(() => {
    setCoverLetter(initialCoverLetter);
  }, [initialCoverLetter]);

  useEffect(() => {
    setStepIndex(Math.max(0, Math.min(STEP_TITLES.length - 1, initialStepIndex)));
  }, [initialStepIndex]);

  useEffect(() => {
    if (initialOfferId && fallbackOfferList.some((o) => o.id === initialOfferId)) {
      setSelectedOfferId(initialOfferId);
    } else if (!selectedOfferId && preferredDefaultOffer) {
      setSelectedOfferId(preferredDefaultOffer.id);
    }
  }, [initialOfferId, fallbackOfferList, preferredDefaultOffer, selectedOfferId]);

  useEffect(() => {
    if (activeSavedCvDoc?.englishCvData && !englishCv) {
      setEnglishCv(activeSavedCvDoc.englishCvData);
    }
  }, [activeSavedCvDoc?.englishCvData, englishCv]);

  // Auto-save draft locally on every edit & step
  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          cv,
          englishCv,
          displayLang,
          templateId,
          accentColor,
          stepIndex,
          updatedAt: Date.now(),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [cv, englishCv, displayLang, templateId, accentColor, stepIndex]);

  // Debounced auto-save to Firestore when signed in (creates doc if user has content on Step 12 or already saved)
  useEffect(() => {
    if (!didMountAutoSaveRef.current) {
      didMountAutoSaveRef.current = true;
      return;
    }
    if (!user) return;
    const hasContent = Boolean(
      cv.fullName.trim() ||
        cv.headline.trim() ||
        cv.experiences.length > 0 ||
        cv.education.length > 0
    );
    if (!currentCvId && !(stepIndex === STEP_TITLES.length - 1 && hasContent)) {
      return;
    }

    const timer = window.setTimeout(async () => {
      if (autoSaveInFlightRef.current) return;
      autoSaveInFlightRef.current = true;
      try {
        const savedId = await onSaveUserCv({
          id: currentCvId,
          title: cv.fullName ? `CV — ${cv.fullName}` : 'Mon CV Elite',
          templateId,
          accentColor,
          cvData: sanitizeCvForFirestore(cv),
          englishCvData: englishCv ? sanitizeCvForFirestore(englishCv) : undefined,
          activeDisplayLang: englishCv ? displayLang : undefined,
          coverLetter,
          atsScore: atsReport?.overallScore,
          offerId: selectedOfferId || undefined,
        });
        if (savedId && !currentCvId) {
          setCurrentCvId(savedId);
        }
        setSaveNotice('Modifications enregistrées');
        window.setTimeout(() => setSaveNotice(''), 2200);
      } catch {
        // Silent fallback; local draft remains intact
      } finally {
        autoSaveInFlightRef.current = false;
      }
    }, 1100);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cv, englishCv, displayLang, templateId, accentColor, coverLetter, user]);

  const activeTemplate =
    templates.find((t) => t.id === templateId) || templates[0] || initialTemplate;

  const formatMeta = normalizeCvFormat(cv);
  const englishCvOffer =
    fallbackOfferList.find((o) => isEnglishCvOffer(o)) ||
    offers.find((o) => o.active !== false && !o.archived && isEnglishCvOffer(o));
  const englishCvUnlocked = Boolean(activeSavedCvDoc?.englishCvUnlocked);
  const isViewingEnglishVersion = displayLang === 'en' && Boolean(englishCv);
  const renderedCv = isViewingEnglishVersion && englishCv ? englishCv : cv;
  const effectiveUnlocked = isViewingEnglishVersion ? englishCvUnlocked : isUnlocked;

  const applyFontSizeToActiveCv = (nextSize: CvFontSize, clearAutoFitNotice = true) => {
    if (clearAutoFitNotice) {
      autoFitQueueRef.current = null;
      setAutoFitBusy(false);
      setAutoFitNotice('');
    }
    if (isViewingEnglishVersion) {
      setEnglishCv((prev) => (prev ? { ...prev, fontSize: nextSize } : prev));
    } else {
      setCv((prev) => ({ ...prev, fontSize: nextSize }));
    }
  };

  const handleAutoFitTwoPages = () => {
    const current = normalizeCvFontSize(renderedCv.fontSize, renderedCv);
    const candidates: CvFontSize[] = ([14, 13, 12, 11, 10] as CvFontSize[]).filter(
      (s) => s < current
    );
    if (current <= 10 || candidates.length === 0) {
      setAutoFitNotice(
        `Taille déjà au minimum (10 pt) : ce CV dense tient sur ${cvPageCount} pages.`
      );
      return;
    }
    setAutoFitNotice('');
    setAutoFitBusy(true);
    autoFitQueueRef.current = candidates.slice(1);
    applyFontSizeToActiveCv(candidates[0], false);
  };

  const handleCvLayoutSettled = ({
    fontSize: settledSize,
    pageCount,
  }: {
    fontSize: CvFontSize;
    pageCount: number;
    completenessVerified: boolean;
  }) => {
    setCvPageCount(pageCount);
    const queue = autoFitQueueRef.current;
    if (queue === null) return;
    if (pageCount <= 2) {
      autoFitQueueRef.current = null;
      setAutoFitBusy(false);
      setAutoFitNotice(
        `Ajusté automatiquement à ${settledSize} pt (${pageCount} page${pageCount > 1 ? 's' : ''}).`
      );
      return;
    }
    if (queue.length > 0) {
      const next = queue.shift()!;
      applyFontSizeToActiveCv(next, false);
      return;
    }
    autoFitQueueRef.current = null;
    setAutoFitBusy(false);
    setAutoFitNotice(
      `Taille réglée au minimum (10 pt). Ce CV complet tient sur ${pageCount} pages.`
    );
  };

  const defaultCvOffer = getDefaultCvOffer(offers);
  const chosenOffer =
    fallbackOfferList.find((o) => o.id === selectedOfferId) ||
    preferredDefaultOffer ||
    defaultCvOffer;
  const activeOfferQuote =
    promoQuote?.valid && chosenOffer && promoQuote.offerPrices?.[chosenOffer.id]?.applicable
      ? promoQuote.offerPrices[chosenOffer.id]
      : null;
  const effectivePriceAmount = activeOfferQuote
    ? activeOfferQuote.appliedPriceAmount
    : chosenOffer?.priceAmount ?? 0;
  const normalPriceDisplay = getOfferPriceDisplay(chosenOffer?.priceAmount ?? 0, commerce);
  const priceDisplay = getOfferPriceDisplay(effectivePriceAmount, commerce);
  const englishOfferQuote =
    promoQuote?.valid && englishCvOffer && promoQuote.offerPrices?.[englishCvOffer.id]?.applicable
      ? promoQuote.offerPrices[englishCvOffer.id]
      : null;
  const englishOfferPriceText = englishCvOffer
    ? getOfferPriceDisplay(
        englishOfferQuote ? englishOfferQuote.appliedPriceAmount : englishCvOffer.priceAmount,
        commerce
      ).primaryText
    : '';
  const hasPromoDiscount = Boolean(
    activeOfferQuote && activeOfferQuote.appliedPriceAmount < activeOfferQuote.normalPriceAmount
  );
  const isPackSelected = Boolean(
    (chosenOffer && isPackWithCoverLetter(chosenOffer)) ||
      activeSavedCvDoc?.includedCoverLetterUnlocked
  );
  const isFullPackSelected = Boolean(
    (chosenOffer && isFullPackOffer(chosenOffer)) || activeSavedCvDoc?.interviewUnlocked
  );

  const progressPercent = Math.round(((stepIndex + 1) / STEP_TITLES.length) * 100);

  const autoSyncFirestoreIfSignedIn = async () => {
    if (!user || !currentCvId) return;
    try {
      await onSaveUserCv({
        id: currentCvId,
        title: cv.fullName ? `CV — ${cv.fullName}` : 'Mon CV Elite',
        templateId,
        accentColor,
        cvData: sanitizeCvForFirestore(cv),
        englishCvData: englishCv ? sanitizeCvForFirestore(englishCv) : undefined,
        activeDisplayLang: englishCv ? displayLang : undefined,
        coverLetter,
        atsScore: atsReport?.overallScore,
        offerId: chosenOffer?.id,
      });
      setSaveNotice('Sauvegarde auto');
      setTimeout(() => setSaveNotice(''), 1800);
    } catch {
      // Silent auto-save fallback; localStorage remains active
    }
  };

  const goToStep = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(STEP_TITLES.length - 1, nextIdx));
    setStepIndex(clamped);
    setImproveError('');
    void autoSyncFirestoreIfSignedIn();
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result) {
        setRawPhotoForCrop(String(reader.result));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveToAccount = async (quiet = false): Promise<string | null> => {
    if (!user) {
      if (!quiet) onOpenAccount();
      return null;
    }
    setSaving(true);
    setSaveNotice('');
    try {
      const id = await onSaveUserCv({
        id: currentCvId,
        title: cv.fullName ? `CV — ${cv.fullName}` : 'Mon CV Elite',
        templateId,
        accentColor,
        cvData: sanitizeCvForFirestore(cv),
        englishCvData: englishCv ? sanitizeCvForFirestore(englishCv) : undefined,
        activeDisplayLang: englishCv ? displayLang : undefined,
        coverLetter,
        atsScore: atsReport?.overallScore,
        offerId: chosenOffer?.id,
      });
      if (id) setCurrentCvId(id);
      setSaveNotice('Enregistré');
      setTimeout(() => setSaveNotice(''), 2500);
      return id;
    } finally {
      setSaving(false);
    }
  };

  const handleImproveText = async (
    key: string,
    fieldLabel: string,
    text: string,
    onResult: (improved: string) => void
  ) => {
    if (!text.trim()) {
      setImproveError('Écrivez d’abord quelques mots avant d’utiliser l’amélioration IA.');
      return;
    }
    setImproveError('');
    setImprovingKey(key);
    try {
      const res = await fetch('/api/ai/improve-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fieldLabel,
          text,
          targetRole: cv.headline || undefined,
          cvFormat: formatMeta.cvFormat,
          cvLanguage: formatMeta.cvLanguage,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Amélioration impossible');
      if (json.improvedText) {
        onResult(json.improvedText);
      }
    } catch (err) {
      setImproveError(err instanceof Error ? err.message : 'Erreur lors de l’amélioration IA.');
    } finally {
      setImprovingKey(null);
    }
  };

  const handleUnlockRequestClick = async () => {
    if (isViewingEnglishVersion && !englishCvUnlocked && englishCvOffer) {
      setSelectedOfferId(englishCvOffer.id);
    }
    setStepIndex(STEP_TITLES.length - 1);
    setShowPaymentBox(true);
    if (user && !currentCvId) {
      await handleSaveToAccount(true);
    }
    setTimeout(() => {
      paymentBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  };

  const handleDownloadPdf = async () => {
    setExportError('');
    if (!effectiveUnlocked) {
      void handleUnlockRequestClick();
      return;
    }
    if (!user || !currentCvId) {
      setExportError('Enregistrez votre CV sur votre compte pour vérifier le déblocage.');
      return;
    }
    if (!previewRef.current) return;
    setExporting('pdf');
    try {
      const idToken = await user.getIdToken();
      const exportVariant = isViewingEnglishVersion ? 'english' : 'primary';
      await verifyServerCvExport(
        { targetType: 'userCv', targetId: currentCvId, idToken, variant: exportVariant },
        'pdf'
      );
      const slug = (renderedCv.fullName || 'elite-cv').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await downloadCvAsPdf(
        previewRef.current,
        `CV-${slug}${isViewingEnglishVersion ? '-EN' : ''}.pdf`
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Téléchargement PDF refusé : vérifiez que votre CV est débloqué.'
      );
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadWord = async () => {
    setExportError('');
    if (!effectiveUnlocked) {
      void handleUnlockRequestClick();
      return;
    }
    if (!user || !currentCvId) {
      setExportError('Enregistrez votre CV sur votre compte pour vérifier le déblocage.');
      return;
    }
    setExporting('word');
    try {
      const idToken = await user.getIdToken();
      const exportVariant = isViewingEnglishVersion ? 'english' : 'primary';
      const slug = (renderedCv.fullName || 'elite-cv').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await downloadServerProtectedWord({
        target: {
          targetType: 'userCv',
          targetId: currentCvId,
          idToken,
          variant: exportVariant,
        },
        cv: renderedCv,
        accentHex: accentColor,
        fileName: `CV-${slug}${isViewingEnglishVersion ? '-EN' : ''}.docx`,
        layoutMeta: layoutToDocxMeta(activeTemplate.layout, accentColor, renderedCv),
      });
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Téléchargement Word refusé : vérifiez que votre CV est débloqué.'
      );
    } finally {
      setExporting(null);
    }
  };



  const handleComputeAts = async () => {
    setAiError('');
    setAiLoading(true);
    try {
      const res = await fetch('/api/ai/ats-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cvData: cv, jobOffer: jobOffer.trim() || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Analyse ATS impossible');
      setAtsReport(json);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Erreur ATS.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleGenerateInterview = async () => {
    const trimmedOffer = jobOffer.trim();
    const fallbackTitle = cv.headline || (cv.fullName ? `CV — ${cv.fullName}` : 'Poste ciblé');
    setAiError('');
    setAiLoading(true);
    try {
      const effectiveOfferText =
        trimmedOffer.length > 0
          ? trimmedOffer
          : `Entretien général basé sur le profil du candidat : ${fallbackTitle}`;
      const generated = await generateInterviewPrepFromServer({
        cvData: cv,
        jobOffer: effectiveOfferText,
      });
      const firstLine = trimmedOffer.split('\n').map((s) => s.trim()).find(Boolean) || '';
      const derivedJobTitle =
        firstLine.length >= 3 ? firstLine.slice(0, 110) : fallbackTitle;
      const cvTitle = cv.fullName ? `CV — ${cv.fullName}` : 'Mon CV Elite';
      const nextDraft: InterviewPrepDraft = {
        cvKind: currentCvId ? 'userCv' : undefined,
        cvId: currentCvId || undefined,
        cvTitle,
        jobTitle: derivedJobTitle,
        jobOfferText: effectiveOfferText,
        pitch60s: generated.pitch60s,
        questions: generated.questions,
        questionsForRecruiter: generated.questionsForRecruiter,
        practicalTips: generated.practicalTips,
      };
      if (user) {
        const saved = await persistInterviewSession({
          user,
          interviewSettings,
          ...nextDraft,
        });
        setInterviewSession(saved);
        setInterviewDraft(null);
      } else {
        setInterviewSession(null);
        setInterviewDraft(nextDraft);
      }
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : "Le service de préparation à l'entretien est très sollicité en ce moment. Réessayez dans un instant."
      );
    } finally {
      setAiLoading(false);
    }
  };

  const packLetterFormData = React.useMemo(() => {
    const parsed = parsePlainCoverLetterText(coverLetter || '', {
      fullName: cv.fullName,
      email: cv.email,
      phone: cv.phone,
      location: cv.location,
      targetJobTitle: cv.headline || '',
    });
    return {
      ...buildEmptyCoverLetterForm(),
      ...parsed,
    };
  }, [coverLetter, cv.fullName, cv.email, cv.phone, cv.location, cv.headline]);

  const handleGeneratePackLetter = async () => {
    setPackLetterError('');
    setPackLetterGenerating(true);
    try {
      const resp = await fetch('/api/ai/cover-letter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: cv.fullName,
          email: cv.email,
          phone: cv.phone,
          location: cv.location,
          targetJobTitle: cv.headline || 'Poste ciblé',
          companyName: '',
          recipientName: '',
          jobOfferText: jobOffer.trim(),
          clientBackground: [
            cv.summary,
            cv.experiences
              .map((e) => `${e.role} chez ${e.company}: ${(e.highlights || []).join(' · ')}`)
              .join('\n'),
            cv.skills.join(', '),
          ]
            .filter(Boolean)
            .join('\n\n'),
          cvData: cv,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        subjectLine?: string;
        salutation?: string;
        bodyParagraphs?: string[];
        closingFormula?: string;
        error?: string;
      };
      if (!resp.ok || !Array.isArray(json.bodyParagraphs)) {
        throw new Error(json.error || 'Impossible de générer la lettre pour le moment.');
      }
      const nextText = stringifyCoverLetterFormData({
        ...packLetterFormData,
        subjectLine: json.subjectLine || packLetterFormData.subjectLine,
        salutation: json.salutation || packLetterFormData.salutation,
        bodyParagraphs: json.bodyParagraphs,
        closingFormula: json.closingFormula || packLetterFormData.closingFormula,
      });
      setCoverLetter(nextText);
      setShowPackLetterCard(true);
      if (user && currentCvId) {
        await onSaveUserCv({
          id: currentCvId,
          title: cv.fullName ? `CV — ${cv.fullName}` : 'Mon CV Elite',
          templateId,
          accentColor,
          cvData: sanitizeCvForFirestore(cv),
          coverLetter: nextText,
          atsScore: atsReport?.overallScore,
          offerId: chosenOffer?.id,
        });
      }
    } catch (err) {
      setPackLetterError(
        err instanceof Error ? err.message : 'Erreur lors de la génération de la lettre.'
      );
    } finally {
      setPackLetterGenerating(false);
    }
  };

  const handleDownloadPackLetterPdf = async () => {
    if (!isUnlocked) {
      void handleUnlockRequestClick();
      return;
    }
    if (!packLetterRef.current) return;
    setPackLetterExporting('pdf');
    try {
      const slug = (cv.fullName || 'lettre-motivation').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await downloadCoverLetterAsPdf(packLetterRef.current, `Lettre-${slug}.pdf`);
    } finally {
      setPackLetterExporting(null);
    }
  };

  const handleDownloadPackLetterWord = async () => {
    if (!isUnlocked) {
      void handleUnlockRequestClick();
      return;
    }
    setPackLetterExporting('word');
    try {
      const slug = (cv.fullName || 'lettre-motivation').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await downloadCoverLetterAsWord({
        formData: packLetterFormData,
        layout: packLetterLayout,
        accentColor,
        fontFamily: cv.fontFamily || 'sans',
        fileName: `Lettre-${slug}.docx`,
      });
    } finally {
      setPackLetterExporting(null);
    }
  };

  const handleCheckoutAndOpenWhatsapp = async () => {
    if (!chosenOffer) return;
    setCheckoutError('');
    setCheckoutBusy(true);
    try {
      let targetCvId = currentCvId;
      if (user && !targetCvId) {
        targetCvId = await handleSaveToAccount(true);
      }
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        headers.Authorization = `Bearer ${await user.getIdToken()}`;
      }
      const guestKey = getOrCreateGuestKey();
      const resp = await fetch('/api/orders/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          targetType: 'userCv',
          targetId: targetCvId || guestKey,
          offerId: chosenOffer.id,
          promoCode: promoQuote?.valid ? promoQuote.code : undefined,
          guestKey,
          clientName: cv.fullName || 'Client Elite CV',
          clientContact: cv.phone || cv.email || '',
          userEmail: user?.email || cv.email || '',
          method: 'WhatsApp / Mobile Money',
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        order?: {
          id: string;
          appliedPriceAmount?: number;
          normalPriceAmount?: number;
          promoCode?: string;
        };
        error?: string;
      };
      const createdOrder = data.order;
      if (!resp.ok || !createdOrder?.id) {
        setCheckoutError(data.error || 'Impossible de valider votre commande pour le moment.');
        return;
      }

      const appliedText = formatCurrencyAmount(
        typeof createdOrder.appliedPriceAmount === 'number'
          ? createdOrder.appliedPriceAmount
          : effectivePriceAmount,
        commerce.primaryCurrency
      );
      const promoLine = createdOrder.promoCode ? `\nCode promo : ${createdOrder.promoCode}` : '';
      const msg = `Bonjour Elite CV, je souhaite débloquer ma commande.\nNom : ${
        cv.fullName || 'Non précisé'
      }\nOffre : ${chosenOffer.title}\nMontant à régler : ${appliedText}${promoLine}\nCommande : ${
        createdOrder.id
      }${targetCvId ? `\nRéférence CV : ${targetCvId}` : ''}\nVoici ma preuve de paiement.`;
      const waUrl = buildWhatsAppUrl(commerce.whatsappNumber, msg);
      setCreatedOrderLink({
        orderId: createdOrder.id,
        whatsappUrl: waUrl,
        appliedPriceText: appliedText,
      });
      const a = document.createElement('a');
      a.href = waUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } catch {
      setCheckoutError('Connexion au serveur impossible. Réessayez dans un instant.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-12">
      {/* Top Workspace Bar */}
      <div className="bg-white border-b border-slate-200/90 shadow-[0_1px_10px_rgba(15,23,42,0.03)] px-4 py-2.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
            >
              <ArrowLeft className="w-4 h-4" />
              Modèles
            </button>
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
            >
              <FileUp className="w-4 h-4 text-[#9A7420]" />
              <span>Importer mon CV</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPreviewModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#C9A24D]/55 bg-[#C9A24D]/12 px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/22 shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
            >
              <Eye className="w-4 h-4 text-[#9A7420]" />
              <span>Voir l’aperçu</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveToAccount(false)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
            >
              <Save className="w-4 h-4 text-[#64748B]" />
              <span className="hidden sm:inline">
                {saveNotice || (user ? 'Sauvegarder' : 'Sauvegarder')}
              </span>
            </button>

            {effectiveUnlocked ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={exporting !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 py-2 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[40px]"
                >
                  {exporting === 'pdf' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {isViewingEnglishVersion ? 'PDF (EN)' : 'PDF'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadWord}
                  disabled={exporting !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-white shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[40px]"
                >
                  {exporting === 'word' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                  {isViewingEnglishVersion ? 'Word (EN)' : 'Word'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleUnlockRequestClick}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 py-2 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[40px]"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  Télécharger :{' '}
                  {isViewingEnglishVersion && englishOfferPriceText
                    ? englishOfferPriceText
                    : priceDisplay.primaryText}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Layout */}
      <div className="max-w-7xl mx-auto px-4 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: 11-STEP GUIDED WIZARD */}
        <div className="lg:col-span-6 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-sm">
            {/* Progress Header */}
            <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-100 bg-[#F8FAFC]/80">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#8A661A]">
                    Étape {stepIndex + 1} sur {STEP_TITLES.length}
                  </p>
                  <h2 className="text-base sm:text-lg font-bold text-[#0F172A] font-display mt-0.5">
                    {entryMode === 'imported' && stepIndex === STEP_TITLES.length - 1
                      ? 'Vérification et mise en forme'
                      : STEP_TITLES[stepIndex]}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  {stepIndex < STEP_TITLES.length - 1 && (
                    <button
                      type="button"
                      onClick={() => goToStep(STEP_TITLES.length - 1)}
                      className="rounded-xl border border-[#C9A24D]/60 bg-[#C9A24D]/14 hover:bg-[#C9A24D]/25 px-2.5 py-1 text-[11px] font-bold text-[#0F172A] whitespace-nowrap transition-colors"
                    >
                      Étape 12 : Aperçu
                    </button>
                  )}
                  <span className="text-xs font-bold text-[#64748B] font-mono-tabular">
                    {progressPercent}%
                  </span>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="mt-3 h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-[#C9A24D] rounded-full transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              {/* Quick Step Selector */}
              <div className="mt-3 flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                {STEP_TITLES.map((title, i) => {
                  const active = i === stepIndex;
                  const done = i < stepIndex;
                  const displayTitle =
                    entryMode === 'imported' && i === STEP_TITLES.length - 1
                      ? 'Vérification et mise en forme'
                      : title;
                  return (
                    <button
                      key={title}
                      type="button"
                      onClick={() => goToStep(i)}
                      title={displayTitle}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold whitespace-nowrap shrink-0 transition-all duration-200 min-h-[30px] ${
                        active
                          ? 'bg-[#0F172A] text-[#C9A24D] shadow-2xs'
                          : done
                          ? 'bg-[#C9A24D]/16 text-[#0F172A] border border-[#C9A24D]/50'
                          : 'bg-white text-[#64748B] border border-slate-200 hover:text-[#0F172A]'
                      }`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step Body */}
            <div className="p-4 sm:p-5 space-y-4">
              {improveError && (
                <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {improveError}
                </p>
              )}

              {/* STEP 1: INFORMATIONS PERSONNELLES */}
              {stepIndex === 0 && (
                <div className="space-y-3.5">
                  <CvFormatSelector cv={cv} onChange={setCv} />

                  <div className="rounded-xl border border-[#C9A24D]/45 bg-[#C9A24D]/8 p-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[#0F172A]">
                      Vous avez déjà un CV ? Importez-le pour remplir automatiquement.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenImport}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#C9A24D]/60 px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[36px]"
                    >
                      <FileUp className="w-3.5 h-3.5 text-[#9A7420]" />
                      Importer mon CV
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                        Nom complet
                      </label>
                      <input
                        type="text"
                        value={cv.fullName}
                        onChange={(e) => setCv({ ...cv, fullName: e.target.value })}
                        placeholder="Ex : Prénom Nom"
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                        Poste visé
                      </label>
                      <input
                        type="text"
                        value={cv.headline}
                        onChange={(e) => setCv({ ...cv, headline: e.target.value })}
                        placeholder="Ex : Analyste Financière"
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                        E-mail
                      </label>
                      <input
                        type="email"
                        value={cv.email}
                        onChange={(e) => setCv({ ...cv, email: e.target.value })}
                        placeholder="Ex : prenom.nom@exemple.com"
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                        Téléphone
                      </label>
                      <input
                        type="tel"
                        value={cv.phone}
                        onChange={(e) => setCv({ ...cv, phone: e.target.value })}
                        placeholder="Ex : +229 01 00 00 00"
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                        Ville / Pays
                      </label>
                      <input
                        type="text"
                        value={cv.location}
                        onChange={(e) => setCv({ ...cv, location: e.target.value })}
                        placeholder="Ex : Cotonou, Bénin"
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                        LinkedIn / Portfolio
                      </label>
                      <input
                        type="text"
                        value={cv.website}
                        onChange={(e) => setCv({ ...cv, website: e.target.value })}
                        placeholder="Ex : linkedin.com/in/votre-nom"
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                      Photo (facultative — recadrage{' '}
                      {getTemplatePhotoShape(activeTemplate.layout) === 'circle' ? 'rond' : 'carré'} selon le modèle)
                    </label>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs transition-all duration-200 min-h-[44px] inline-flex items-center">
                        {cv.photoDataUrl ? 'Changer la photo' : 'Choisir une photo'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoUpload}
                          className="hidden"
                        />
                      </label>
                      {cv.photoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setCv({ ...cv, photoDataUrl: undefined })}
                          className="text-xs font-semibold text-rose-600 hover:underline min-h-[44px] px-2"
                        >
                          Retirer la photo
                        </button>
                      )}
                    </div>
                    {formatMeta.hidePhoto && (
                      <p className="mt-1.5 text-[11px] font-medium text-amber-800">
                        {CV_FORMAT_PHOTO_NOTICE}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* STEP 2: PROFIL PROFESSIONNEL */}
              {stepIndex === 1 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-[#0F172A]">
                      Résumez votre parcours et votre valeur ajoutée en 3 à 4 lignes
                    </label>
                    <button
                      type="button"
                      disabled={improvingKey === 'summary'}
                      onClick={() =>
                        handleImproveText('summary', 'Profil professionnel', cv.summary, (improved) =>
                          setCv((prev) => ({ ...prev, summary: improved }))
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#C9A24D]/60 bg-[#C9A24D]/12 px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/22 active:scale-[0.98] transition-all duration-200 disabled:opacity-50"
                    >
                      {improvingKey === 'summary' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#9A7420]" />
                      )}
                      Améliorer avec l’IA
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={cv.summary}
                    onChange={(e) => setCv({ ...cv, summary: e.target.value })}
                    placeholder="Ex : Responsable logistique avec 5 ans d’expérience dans la gestion des stocks et la coordination import/export, ayant réduit les délais de livraison de 20 %."
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none leading-relaxed transition-all duration-200"
                  />
                </div>
              )}

              {/* STEP 3: EXPÉRIENCES PROFESSIONNELLES */}
              {stepIndex === 2 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-[#64748B]">
                      Ajoutez vos expériences de la plus récente à la plus ancienne.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setCv({
                          ...cv,
                          experiences: [
                            ...cv.experiences,
                            { role: '', company: '', period: '', location: '', highlights: [''] },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/14 border border-[#C9A24D]/55 px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/24 active:scale-[0.98] transition-all duration-200 min-h-[40px]"
                    >
                      <Plus className="w-4 h-4 text-[#9A7420]" />
                      Ajouter une expérience
                    </button>
                  </div>

                  {cv.experiences.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center space-y-3">
                      <p className="text-xs text-[#64748B]">
                        Aucune expérience ajoutée pour le moment.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setCv({
                            ...cv,
                            experiences: [
                              { role: '', company: '', period: '', location: '', highlights: [''] },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                      >
                        <Plus className="w-4 h-4" />
                        Ajouter ma première expérience
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {cv.experiences.map((exp, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 p-3.5 space-y-2.5 bg-[#F8FAFC]/60"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#64748B]">
                              Expérience #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setCv({
                                  ...cv,
                                  experiences: cv.experiences.filter((_, i) => i !== idx),
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline py-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Supprimer
                            </button>
                          </div>

                          <input
                            type="text"
                            placeholder="Poste occupé (ex : Comptable Senior)"
                            value={exp.role}
                            onChange={(e) => {
                              const next = [...cv.experiences];
                              next[idx] = { ...exp, role: e.target.value };
                              setCv({ ...cv, experiences: next });
                            }}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                          />

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              placeholder="Entreprise (ex : Horizon Audit)"
                              value={exp.company}
                              onChange={(e) => {
                                const next = [...cv.experiences];
                                next[idx] = { ...exp, company: e.target.value };
                                setCv({ ...cv, experiences: next });
                              }}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                            />
                            <input
                              type="text"
                              placeholder="Période (ex : 2022 – 2025)"
                              value={exp.period}
                              onChange={(e) => {
                                const next = [...cv.experiences];
                                next[idx] = { ...exp, period: e.target.value };
                                setCv({ ...cv, experiences: next });
                              }}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                            />
                            <input
                              type="text"
                              placeholder="Ville (ex : Abidjan)"
                              value={exp.location}
                              onChange={(e) => {
                                const next = [...cv.experiences];
                                next[idx] = { ...exp, location: e.target.value };
                                setCv({ ...cv, experiences: next });
                              }}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                            />
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <label className="text-[11px] font-semibold text-[#64748B]">
                              Missions & résultats chiffrés (une ligne par point)
                            </label>
                            <button
                              type="button"
                              disabled={improvingKey === `exp-${idx}`}
                              onClick={() =>
                                handleImproveText(
                                  `exp-${idx}`,
                                  `Réalisations pour ${exp.role || 'ce poste'}`,
                                  exp.highlights.join('\n'),
                                  (improved) => {
                                    const next = [...cv.experiences];
                                    next[idx] = {
                                      ...exp,
                                      highlights: improved
                                        .split('\n')
                                        .map((line) => stripImportedBulletPrefix(line))
                                        .filter(Boolean),
                                    };
                                    setCv({ ...cv, experiences: next });
                                  }
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-xl border border-[#C9A24D]/60 bg-[#C9A24D]/12 px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-[#C9A24D]/22 transition-all duration-200 disabled:opacity-50"
                            >
                              {improvingKey === `exp-${idx}` ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Sparkles className="w-3 h-3 text-[#9A7420]" />
                              )}
                              Améliorer avec l’IA
                            </button>
                          </div>
                          {formatMeta.isNorthAmericaOrEn && (
                            <p className="text-[10.5px] text-[#8A661A]">
                              Conseil format Canada / Anglais : commencez chaque point par un verbe d’action (ex : Géré, Optimisé / Managed, Reduced) avec vos résultats chiffrés.
                            </p>
                          )}

                          <textarea
                            rows={3}
                            placeholder={
                              'Ex :\nGestion d’un portefeuille de 35 clients B2B\nAugmentation du chiffre d’affaires de +22 % en 12 mois'
                            }
                            value={exp.highlights.join('\n')}
                            onChange={(e) => {
                              const next = [...cv.experiences];
                              next[idx] = { ...exp, highlights: e.target.value.split('\n') };
                              setCv({ ...cv, experiences: next });
                            }}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-[#64748B] leading-relaxed focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 4: FORMATIONS ET DIPLÔMES */}
              {stepIndex === 3 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-[#64748B]">
                      Ajoutez vos diplômes universitaires, formations ou baccalauréat.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setCv({
                          ...cv,
                          education: [
                            ...cv.education,
                            { degree: '', school: '', period: '', details: '' },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/14 border border-[#C9A24D]/55 px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/24 active:scale-[0.98] transition-all duration-200 min-h-[40px]"
                    >
                      <Plus className="w-4 h-4 text-[#9A7420]" />
                      Ajouter une formation
                    </button>
                  </div>

                  {cv.education.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center space-y-3">
                      <p className="text-xs text-[#64748B]">
                        Aucune formation ajoutée pour le moment.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setCv({
                            ...cv,
                            education: [{ degree: '', school: '', period: '', details: '' }],
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                      >
                        <Plus className="w-4 h-4" />
                        Ajouter une formation
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {cv.education.map((edu, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 p-3.5 space-y-2.5 bg-[#F8FAFC]/60"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[#64748B]">
                              Formation #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setCv({
                                  ...cv,
                                  education: cv.education.filter((_, i) => i !== idx),
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Supprimer
                            </button>
                          </div>
                          <input
                            type="text"
                            placeholder="Diplôme (ex : Master Finance & Audit)"
                            value={edu.degree}
                            onChange={(e) => {
                              const next = [...cv.education];
                              next[idx] = { ...edu, degree: e.target.value };
                              setCv({ ...cv, education: next });
                            }}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              placeholder="École / Université (ex : UAC / CESAG)"
                              value={edu.school}
                              onChange={(e) => {
                                const next = [...cv.education];
                                next[idx] = { ...edu, school: e.target.value };
                                setCv({ ...cv, education: next });
                              }}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                            />
                            <input
                              type="text"
                              placeholder="Année(s) (ex : 2019 – 2021)"
                              value={edu.period}
                              onChange={(e) => {
                                const next = [...cv.education];
                                next[idx] = { ...edu, period: e.target.value };
                                setCv({ ...cv, education: next });
                              }}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                            />
                          </div>
                          <input
                            type="text"
                            placeholder="Mention ou spécialité (ex : Mention Bien)"
                            value={edu.details}
                            onChange={(e) => {
                              const next = [...cv.education];
                              next[idx] = { ...edu, details: e.target.value };
                              setCv({ ...cv, education: next });
                            }}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 5: COMPÉTENCES */}
              {stepIndex === 4 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#0F172A]">
                      Listez vos compétences clés séparées par des virgules
                    </label>
                    <button
                      type="button"
                      disabled={improvingKey === 'skills'}
                      onClick={() =>
                        handleImproveText(
                          'skills',
                          'Liste de compétences professionnelles',
                          cv.skills.join(', '),
                          (improved) =>
                            setCv((prev) => ({
                              ...prev,
                              skills: improved
                                .split(/,|\n/)
                                .map((s) => stripImportedBulletPrefix(s))
                                .filter(Boolean),
                            }))
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#C9A24D]/60 bg-[#C9A24D]/12 px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/22 active:scale-[0.98] transition-all duration-200 disabled:opacity-50"
                    >
                      {improvingKey === 'skills' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#9A7420]" />
                      )}
                      Améliorer avec l’IA
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={cv.skills.join(', ')}
                    onChange={(e) =>
                      setCv({
                        ...cv,
                        skills: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="Ex : Analyse financière, Excel avancé, Power BI, Normes SYSCOHADA, Gestion de projet"
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                  />
                  {cv.skills.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {cv.skills.map((skill, idx) => (
                        <span
                          key={idx}
                          className="rounded-xl bg-[#F8FAFC] border border-slate-200 px-2.5 py-1 text-xs font-medium text-[#0F172A]"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 6: LANGUES */}
              {stepIndex === 5 && (
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[#64748B]">
                      Indiquez vos langues et sélectionnez votre niveau pour chacune.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const nextRows = [...languageRows, { name: '', level: '' }];
                        setLanguageRows(nextRows);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/14 border border-[#C9A24D]/55 px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/24 active:scale-[0.98] transition-all duration-200 min-h-[40px]"
                    >
                      + Ajouter une langue
                    </button>
                  </div>

                  <datalist id="elite-cv-language-suggestions">
                    {LANGUAGE_SUGGESTIONS.map((lang) => (
                      <option key={lang} value={lang} />
                    ))}
                  </datalist>

                  <div className="space-y-2.5">
                    {languageRows.map((row, idx) => {
                      const syncRows = (nextRows: LanguageEntry[]) => {
                        const normalized =
                          nextRows.length > 0 ? nextRows : [{ name: '', level: '' }];
                        setLanguageRows(normalized);
                        setCv((prev) => ({
                          ...prev,
                          languages: normalized
                            .map((item) => formatLanguageEntry(item))
                            .filter(Boolean),
                        }));
                      };

                      return (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 p-3 bg-[#F8FAFC]/60"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                            <div className="sm:col-span-6">
                              <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                                Langue
                              </label>
                              <input
                                type="text"
                                list="elite-cv-language-suggestions"
                                value={row.name}
                                onChange={(e) => {
                                  const next = [...languageRows];
                                  next[idx] = { ...row, name: e.target.value };
                                  syncRows(next);
                                }}
                                placeholder="Ex : Français, Anglais, Fon, Yoruba..."
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none min-h-[42px] transition-all duration-200"
                              />
                            </div>

                            <div className="sm:col-span-5">
                              <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                                Niveau
                              </label>
                              <select
                                value={row.level}
                                onChange={(e) => {
                                  const next = [...languageRows];
                                  next[idx] = { ...row, level: e.target.value };
                                  syncRows(next);
                                }}
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none min-h-[42px] transition-all duration-200"
                              >
                                <option value="">Choisir un niveau</option>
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
                                aria-label={`Supprimer la langue ${idx + 1}`}
                                title="Supprimer cette langue"
                                onClick={() => {
                                  if (languageRows.length === 1) {
                                    syncRows([{ name: '', level: '' }]);
                                  } else {
                                    syncRows(languageRows.filter((_, i) => i !== idx));
                                  }
                                }}
                                className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 px-2.5 min-h-[42px] min-w-[42px] transition-colors duration-200"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Quick tap suggestions for mobile convenience */}
                  <div className="pt-1">
                    <p className="text-[11px] font-semibold text-[#64748B] mb-1.5">
                      Suggestions rapides :
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {LANGUAGE_SUGGESTIONS.slice(0, 8).map((suggestion) => {
                        const alreadyAdded = languageRows.some(
                          (r) => r.name.trim().toLowerCase() === suggestion.toLowerCase()
                        );
                        return (
                          <button
                            key={suggestion}
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => {
                              const emptyIdx = languageRows.findIndex((r) => !r.name.trim());
                              const next = [...languageRows];
                              if (emptyIdx >= 0) {
                                next[emptyIdx] = { ...next[emptyIdx], name: suggestion };
                              } else {
                                next.push({ name: suggestion, level: '' });
                              }
                              setLanguageRows(next);
                              setCv((prev) => ({
                                ...prev,
                                languages: next.map((item) => formatLanguageEntry(item)).filter(Boolean),
                              }));
                            }}
                            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:border-[#C9A24D] hover:bg-[#C9A24D]/10 transition-colors duration-200 disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            + {suggestion}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 7: CERTIFICATIONS */}
              {stepIndex === 6 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#0F172A]">
                      Certifications, attestations ou formations courtes (séparées par des virgules)
                    </label>
                    <button
                      type="button"
                      disabled={improvingKey === 'certs'}
                      onClick={() =>
                        handleImproveText(
                          'certs',
                          'Intitulés de certifications',
                          cv.certifications.join(', '),
                          (improved) =>
                            setCv((prev) => ({
                              ...prev,
                              certifications: improved
                                .split(/,|\n/)
                                .map((s) => stripImportedBulletPrefix(s))
                                .filter(Boolean),
                            }))
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#C9A24D]/60 bg-[#C9A24D]/12 px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/22 active:scale-[0.98] transition-all duration-200 disabled:opacity-50"
                    >
                      {improvingKey === 'certs' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#9A7420]" />
                      )}
                      Améliorer avec l’IA
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={cv.certifications.join(', ')}
                    onChange={(e) =>
                      setCv({
                        ...cv,
                        certifications: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="Ex : Certification Power BI Analyst, Google Digital Marketing, Gestion de Projet PMP"
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                  />
                </div>
              )}

              {/* STEP 8: PROJETS ET RÉALISATIONS */}
              {stepIndex === 7 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-[#64748B]">
                      Mettez en valeur vos projets marquants, missions freelance ou réalisations.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setCv({
                          ...cv,
                          projects: [
                            ...(cv.projects || []),
                            { title: '', role: '', period: '', description: '' },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/14 border border-[#C9A24D]/55 px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#C9A24D]/24 active:scale-[0.98] transition-all duration-200 min-h-[40px]"
                    >
                      <Plus className="w-4 h-4 text-[#9A7420]" />
                      Ajouter un projet
                    </button>
                  </div>

                  {!cv.projects || cv.projects.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center space-y-3">
                      <p className="text-xs text-[#64748B]">
                        Aucun projet ajouté (vous pouvez aussi passer cette étape).
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setCv({
                            ...cv,
                            projects: [{ title: '', role: '', period: '', description: '' }],
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                      >
                        <Plus className="w-4 h-4" />
                        Ajouter un projet
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {cv.projects.map((proj, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 p-3.5 space-y-2.5 bg-[#F8FAFC]/60"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[#64748B]">
                              Projet #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setCv({
                                  ...cv,
                                  projects: (cv.projects || []).filter((_, i) => i !== idx),
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Supprimer
                            </button>
                          </div>
                          <input
                            type="text"
                            placeholder="Nom du projet (ex : Refonte du suivi budgétaire)"
                            value={proj.title}
                            onChange={(e) => {
                              const next = [...(cv.projects || [])];
                              next[idx] = { ...proj, title: e.target.value };
                              setCv({ ...cv, projects: next });
                            }}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium placeholder:text-slate-400"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              placeholder="Votre rôle (ex : Chef de projet)"
                              value={proj.role}
                              onChange={(e) => {
                                const next = [...(cv.projects || [])];
                                next[idx] = { ...proj, role: e.target.value };
                                setCv({ ...cv, projects: next });
                              }}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-slate-400"
                            />
                            <input
                              type="text"
                              placeholder="Année (ex : 2025)"
                              value={proj.period}
                              onChange={(e) => {
                                const next = [...(cv.projects || [])];
                                next[idx] = { ...proj, period: e.target.value };
                                setCv({ ...cv, projects: next });
                              }}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-slate-400"
                            />
                          </div>
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-[#64748B]">
                              Description & impact
                            </label>
                            <button
                              type="button"
                              disabled={improvingKey === `proj-${idx}`}
                              onClick={() =>
                                handleImproveText(
                                  `proj-${idx}`,
                                  `Description du projet ${proj.title || ''}`,
                                  proj.description,
                                  (improved) => {
                                    const next = [...(cv.projects || [])];
                                    next[idx] = { ...proj, description: improved };
                                    setCv({ ...cv, projects: next });
                                  }
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-xl border border-[#C9A24D]/60 bg-[#C9A24D]/12 px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-[#C9A24D]/22 transition-all duration-200 disabled:opacity-50"
                            >
                              {improvingKey === `proj-${idx}` ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Sparkles className="w-3 h-3 text-[#9A7420]" />
                              )}
                              Améliorer avec l’IA
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            placeholder="Ex : Mise en place d’un tableau de bord hebdomadaire réduisant les erreurs de 30 %."
                            value={proj.description}
                            onChange={(e) => {
                              const next = [...(cv.projects || [])];
                              next[idx] = { ...proj, description: e.target.value };
                              setCv({ ...cv, projects: next });
                            }}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs placeholder:text-[#64748B] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 9: CENTRES D'INTÉRÊT */}
              {stepIndex === 8 && (
                <div className="space-y-3">
                  <label className="block text-xs font-semibold text-[#0F172A]">
                    Centres d’intérêt (facultatif — séparés par des virgules)
                  </label>
                  <textarea
                    rows={3}
                    value={(cv.interests || []).join(', ')}
                    onChange={(e) =>
                      setCv({
                        ...cv,
                        interests: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="Ex : Bénévolat associatif, Lecture économique, Course à pied"
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                  />
                </div>
              )}

              {/* STEP 10: DESIGN (COULEURS, POLICE, MODÈLE) */}
              {stepIndex === 9 && (
                <div className="space-y-5">
                  <CvFormatSelector cv={cv} onChange={setCv} compact />

                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
                      Couleur principale
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {ACCENT_PALETTE.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setAccentColor(c.hex)}
                          title={c.name}
                          className={`w-10 h-10 rounded-xl border-2 flex items-center justify-center transition-transform duration-200 ${
                            accentColor.toLowerCase() === c.hex.toLowerCase()
                              ? 'border-[#0F172A] scale-105'
                              : 'border-white shadow-xs'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        >
                          {accentColor.toLowerCase() === c.hex.toLowerCase() && (
                            <Check className="w-4 h-4 text-white" />
                          )}
                        </button>
                      ))}
                      <input
                        type="color"
                        value={accentColor}
                        onChange={(e) => setAccentColor(e.target.value)}
                        className="w-10 h-10 rounded-xl border border-slate-200 cursor-pointer p-0.5"
                        title="Couleur personnalisée"
                      />
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
                      Police du CV
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {FONT_OPTIONS.map((f) => {
                        const active = (cv.fontFamily || 'sans') === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setCv({ ...cv, fontFamily: f.id })}
                            className={`rounded-xl border p-3 text-left transition-all duration-200 min-h-[44px] ${
                              active
                                ? 'border-[#C9A24D] bg-[#C9A24D]/12 ring-1 ring-[#C9A24D]/40'
                                : 'border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <p className="text-xs font-bold text-[#0F172A]">{f.label}</p>
                            <p className="text-[11px] text-[#64748B] mt-0.5">{f.hint}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <FontSizeSelector
                    value={renderedCv.fontSize}
                    cvFormat={renderedCv.cvFormat}
                    pageCount={cvPageCount}
                    onAutoFitTwoPages={handleAutoFitTwoPages}
                    autoFitBusy={autoFitBusy}
                    autoFitNotice={autoFitNotice}
                    onChange={(size) => applyFontSizeToActiveCv(size, true)}
                  />

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                        Modèle de mise en page ({templates.length})
                      </h3>
                      {formatMeta.isNorthAmericaOrEn && (() => {
                        const cur = getTemplateCanadaStatus(activeTemplate);
                        return (
                          <span
                            className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-md border ${
                              cur.status === 'recommended'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {cur.badgeText}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[260px] overflow-y-auto pr-1">
                      {templates.map((tpl) => {
                        const active = tpl.id === templateId;
                        const canadaStatus = formatMeta.isNorthAmericaOrEn
                          ? getTemplateCanadaStatus(tpl)
                          : null;
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => {
                              setTemplateId(tpl.id);
                              setAccentColor(tpl.accentColor);
                            }}
                            className={`rounded-xl border p-2.5 text-left transition-all duration-200 ${
                              active
                                ? 'border-[#C9A24D] bg-[#C9A24D]/12 ring-1 ring-[#C9A24D]/40'
                                : 'border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <p className="text-xs font-bold text-[#0F172A] truncate">{tpl.name}</p>
                            <p className="text-[11px] text-[#64748B] truncate mt-0.5">{tpl.tag}</p>
                            {canadaStatus && (
                              <span
                                className={`mt-1 inline-block text-[9.5px] font-semibold px-1.5 py-0.5 rounded ${
                                  canadaStatus.status === 'recommended'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                {canadaStatus.status === 'recommended'
                                  ? 'Recommandé pour le Canada'
                                  : 'Peu adapté au Canada'}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 11 & STEP 12 SHARED PAYMENT / DOWNLOAD / AI SUITE */}
              {(stepIndex === 10 || stepIndex === 11) && (
                <div className="space-y-5">
                  {stepIndex === 10 && (
                    <div className="rounded-xl border border-[#C9A24D]/55 bg-[#FFFDF7] p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#0F172A]">
                          Votre CV est complet !
                        </p>
                        <p className="text-[11px] text-[#64748B] mt-0.5">
                          Passez à l’étape 12 pour ajuster la taille du texte (10 à 16 pt) et relire chaque rubrique sur l’aperçu en direct.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => goToStep(11)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3.5 py-2 text-xs font-bold text-[#C9A24D] shrink-0 min-h-[40px]"
                      >
                        Étape 12 : Aperçu et mise en forme
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {stepIndex === 11 && (
                    <div className="space-y-4">
                      {entryMode === 'imported' ? (
                        <div className="rounded-xl border border-[#C9A24D]/55 bg-[#FFFDF7] p-3.5 space-y-1">
                          <p className="text-xs font-bold text-[#0F172A]">
                            CV importé — Vérification et mise en forme
                          </p>
                          <p className="text-[11px] text-[#475569] leading-relaxed">
                            Votre CV a été rempli automatiquement. Vérifiez chaque rubrique ci-dessous, modifiez au besoin et choisissez la taille du texte.
                          </p>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1">
                          <p className="text-xs font-bold text-[#0F172A]">
                            Aperçu et mise en forme finale
                          </p>
                          <p className="text-[11px] text-[#475569] leading-relaxed">
                            Choisissez la taille du texte (10 à 16 pt) et modifiez n’importe quelle section en direct, avant ou après déblocage.
                          </p>
                        </div>
                      )}

                      <CvFormatSelector cv={cv} onChange={setCv} compact />

                      <FontSizeSelector
                        value={renderedCv.fontSize}
                        cvFormat={renderedCv.cvFormat}
                        pageCount={cvPageCount}
                        onAutoFitTwoPages={handleAutoFitTwoPages}
                        autoFitBusy={autoFitBusy}
                        autoFitNotice={autoFitNotice}
                        onChange={(size) => applyFontSizeToActiveCv(size, true)}
                      />

                      {/* Paid AI English Translation Card */}
                      <div className="rounded-xl border border-[#C9A24D]/55 bg-[#FFFDF7] p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                              <Languages className="w-4 h-4 text-[#9A7420]" />
                              Version anglaise par IA (Canada / USA / UK)
                            </p>
                            <p className="text-[11px] text-[#64748B] mt-0.5">
                              {englishCvUnlocked
                                ? 'Option CV en anglais débloquée — PDF et Word sans filigrane prêts.'
                                : englishCvOffer
                                ? `Offre « ${englishCvOffer.title} » (${englishOfferPriceText}) — aperçu avec filigrane gratuit avant déblocage.`
                                : 'Traduisez votre CV et relisez chaque champ avant validation.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setEnglishModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2 text-xs font-bold text-[#C9A24D] shrink-0"
                          >
                            <Languages className="w-3.5 h-3.5" />
                            {englishCv ? 'Modifier la version anglaise' : 'Traduire en anglais'}
                          </button>
                        </div>

                        {englishCv && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#C9A24D]/30">
                            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                              <button
                                type="button"
                                onClick={() => setDisplayLang('fr')}
                                className={`rounded-lg px-3 py-1 text-[11px] font-semibold ${
                                  displayLang === 'fr'
                                    ? 'bg-[#0F172A] text-[#C9A24D]'
                                    : 'text-[#64748B]'
                                }`}
                              >
                                Version principale
                              </button>
                              <button
                                type="button"
                                onClick={() => setDisplayLang('en')}
                                className={`rounded-lg px-3 py-1 text-[11px] font-semibold ${
                                  displayLang === 'en'
                                    ? 'bg-[#0F172A] text-[#C9A24D]'
                                    : 'text-[#64748B]'
                                }`}
                              >
                                English Version
                              </button>
                            </div>
                            {isViewingEnglishVersion && !englishCvUnlocked && englishCvOffer && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedOfferId(englishCvOffer.id);
                                  setShowPaymentBox(true);
                                  setTimeout(() => {
                                    paymentBoxRef.current?.scrollIntoView({
                                      behavior: 'smooth',
                                      block: 'center',
                                    });
                                  }, 80);
                                }}
                                className="text-[11px] font-bold text-[#8A661A] underline hover:no-underline"
                              >
                                Débloquer l’export EN ({englishOfferPriceText})
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {!user && (
                        <div className="rounded-xl border border-[#C9A24D]/50 bg-[#0F172A] text-white p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-[#E2C275]">
                              Brouillon enregistré localement sur cet appareil
                            </p>
                            <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                              Créez votre compte pour sauvegarder votre CV dans votre espace client, le modifier et le retélécharger à tout moment.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={onOpenAccount}
                            className="rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 py-2 text-xs font-bold text-[#0F172A] shrink-0 min-h-[40px]"
                          >
                            Créer un compte
                          </button>
                        </div>
                      )}

                      <FullCvSectionEditor
                        cv={cv}
                        onChange={setCv}
                        showSaveBannerText={saveNotice}
                        onJumpToStep={(idx) => goToStep(idx)}
                      />
                    </div>
                  )}

                  {exportError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-700" />
                      <span>{exportError}</span>
                    </div>
                  )}
                  {effectiveUnlocked ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                      <div>
                        <p className="text-sm font-bold text-emerald-900">
                          {isViewingEnglishVersion
                            ? 'Votre CV en anglais est débloqué sans filigrane !'
                            : 'Votre CV est débloqué sans filigrane !'}
                        </p>
                        <p className="text-xs text-emerald-800 mt-0.5">
                          Modifiez librement toutes les rubriques, retéléchargez en PDF ou Word à
                          volonté, ou adaptez ce CV à une offre d’emploi.
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={handleDownloadPdf}
                          disabled={exporting !== null}
                          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-3 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                        >
                          <Download className="w-4 h-4" />
                          {isViewingEnglishVersion ? 'Télécharger PDF (EN)' : 'Télécharger PDF'}
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadWord}
                          disabled={exporting !== null}
                          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-3 text-xs sm:text-sm font-semibold text-white shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                        >
                          <FileText className="w-4 h-4" />
                          {isViewingEnglishVersion ? 'Télécharger Word (EN)' : 'Télécharger Word'}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAiSuite(true);
                          setAiTab('adapt');
                        }}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#C9A24D] bg-white px-4 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#C9A24D]/12 transition-colors min-h-[42px]"
                      >
                        <Sparkles className="w-4 h-4 text-[#9A7420]" />
                        Adapter à une offre d’emploi (
                        {activeSavedCvDoc?.unlimitedAdaptations
                          ? 'Illimité'
                          : `${activeSavedCvDoc?.adaptationsRemaining ?? adaptationSettings.includedAdaptations} incluse(s)`}
                        )
                      </button>

                      {(isPackSelected || Boolean(coverLetter.trim())) && (
                        <div className="rounded-xl border border-[#C9A24D]/55 bg-white p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-[#0F172A] font-display">
                                Lettre de motivation (Pack)
                              </p>
                              <p className="text-xs text-[#64748B]">
                                Rédigée uniquement à partir de vos expériences réelles, puis exportable en PDF et Word.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleGeneratePackLetter()}
                              disabled={packLetterGenerating}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-[#C9A24D] disabled:opacity-60"
                            >
                              {packLetterGenerating ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5" />
                              )}
                              {coverLetter.trim() ? 'Régénérer avec l’IA' : 'Rédiger avec l’IA'}
                            </button>
                          </div>

                          {packLetterError && (
                            <p className="text-xs font-medium text-rose-700">{packLetterError}</p>
                          )}

                          <textarea
                            rows={6}
                            value={coverLetter}
                            onChange={(e) => setCoverLetter(e.target.value)}
                            placeholder="Cliquez sur « Rédiger avec l’IA » ou écrivez votre lettre ici..."
                            className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs leading-relaxed text-[#0F172A] focus:bg-white focus:border-[#C9A24D] outline-none"
                          />

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1.5">
                              {COVER_LETTER_TEMPLATES.map((tpl) => (
                                <button
                                  key={tpl.id}
                                  type="button"
                                  onClick={() => setPackLetterLayout(tpl.id)}
                                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                                    packLetterLayout === tpl.id
                                      ? 'border-[#C9A24D] bg-[#C9A24D]/15 text-[#0F172A]'
                                      : 'border-slate-200 text-[#64748B]'
                                  }`}
                                >
                                  {tpl.name}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleDownloadPackLetterPdf()}
                                disabled={packLetterExporting !== null}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3 py-2 text-xs font-bold text-[#0F172A]"
                              >
                                <Download className="w-3.5 h-3.5" />
                                Lettre PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadPackLetterWord()}
                                disabled={packLetterExporting !== null}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2 text-xs font-bold text-white"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                Lettre Word
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {isFullPackSelected && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-emerald-900">
                              Pack complet débloqué — Entretien & Adaptations inclus
                            </p>
                            <p className="text-[11px] text-emerald-800 mt-0.5 leading-relaxed">
                              Votre fiche de préparation à l’entretien ({interviewSettings.includedEvaluations} évaluations
                              de réponses) et vos {activeSavedCvDoc?.adaptationsRemaining ?? adaptationSettings.includedAdaptations}{' '}
                              adaptations à une offre sont prêtes.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setShowAiSuite(true);
                              setAiTab('interview');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2 text-xs font-bold text-[#C9A24D] shrink-0"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            Préparer l’entretien
                          </button>
                        </div>
                      )}

                      {/* Community Invitation on Unlocked CV Page */}
                      <div className="rounded-xl border border-[#C9A24D]/45 bg-[#0F172A] text-white p-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#E2C275]">
                            Rejoignez la communauté Elite CV
                          </p>
                          <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                            Conseils carrière, astuces CV et opportunités partagés entre membres.
                          </p>
                        </div>
                        {safeCommunityUrl && (
                          <a
                            href={safeCommunityUrl}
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
                  ) : (
                    <>
                      {/* Offer Picker */}
                      <div className="space-y-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                          Choisissez votre formule de téléchargement
                        </h3>
                        <div className="space-y-2">
                          {fallbackOfferList.map((offer) => {
                            const active = offer.id === chosenOffer?.id;
                            const fullPack = isFullPackOffer(offer);
                            const badgeLabel = getOfferBadgeLabel(offer);
                            const packPricing = computePackPricing(
                              offers.length > 0 ? offers : fallbackOfferList,
                              offer,
                              interviewSettings
                            );
                            const offerQuote =
                              promoQuote?.valid && promoQuote.offerPrices?.[offer.id]?.applicable
                                ? promoQuote.offerPrices[offer.id]
                                : null;
                            const effectiveAmount = offerQuote
                              ? offerQuote.appliedPriceAmount
                              : offer.priceAmount;
                            const offerDiscounted = Boolean(
                              offerQuote &&
                                offerQuote.appliedPriceAmount < offerQuote.normalPriceAmount
                            );
                            const packSavingsAmount = packPricing.isPack
                              ? Math.max(0, Math.round(packPricing.normalPriceAmount - effectiveAmount))
                              : 0;
                            const showPackSavings =
                              packPricing.isPack &&
                              packPricing.savingsAmount > 0 &&
                              packSavingsAmount > 0;
                            const showCrossedOut =
                              showPackSavings || (!packPricing.isPack && offerDiscounted);
                            const normalDisp = getOfferPriceDisplay(
                              showPackSavings
                                ? packPricing.normalPriceAmount
                                : offerQuote?.normalPriceAmount ?? offer.priceAmount,
                              commerce
                            );
                            const effectiveDisp = getOfferPriceDisplay(effectiveAmount, commerce);
                            return (
                              <button
                                key={offer.id}
                                type="button"
                                onClick={() => {
                                  setSelectedOfferId(offer.id);
                                  setShowPaymentBox(true);
                                  setCreatedOrderLink(null);
                                }}
                                className={`w-full rounded-xl border p-3.5 text-left flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3 transition-all duration-200 min-h-[56px] ${
                                  active
                                    ? 'border-[#C9A24D] bg-[#C9A24D]/12 ring-1 ring-[#C9A24D]/40'
                                    : fullPack
                                    ? 'border-[#C9A24D]/60 bg-[#FFFDF7] hover:border-[#C9A24D]'
                                    : 'border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                <div className="w-full sm:w-auto sm:min-w-0 sm:flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="text-xs sm:text-sm font-bold text-[#0F172A] break-words">
                                      {offer.title}
                                    </p>
                                    {badgeLabel && (
                                      <span className="inline-flex items-center gap-1 rounded-md bg-[#0F172A] px-1.5 py-0.5 text-[10px] font-bold text-[#E2C275]">
                                        <Sparkles className="w-2.5 h-2.5" />
                                        {badgeLabel}
                                      </span>
                                    )}
                                    {showPackSavings && (
                                      <span className="rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 font-mono-tabular">
                                        Économisez {formatCurrencyAmount(packSavingsAmount, commerce.primaryCurrency)}
                                      </span>
                                    )}
                                  </div>
                                  {offer.description && (
                                    <p className="text-[11px] text-[#64748B] line-clamp-2 mt-0.5">
                                      {offer.description}
                                    </p>
                                  )}
                                </div>
                                <div className="w-full sm:w-auto text-left sm:text-right sm:shrink-0">
                                  {showCrossedOut && (
                                    <span className="block text-[11px] text-[#64748B] line-through font-mono-tabular">
                                      {normalDisp.primaryText}
                                    </span>
                                  )}
                                  <span className="block text-sm font-extrabold text-[#0F172A] font-mono-tabular">
                                    {effectiveDisp.primaryText}
                                  </span>
                                  {effectiveDisp.secondaryText && (
                                    <span className="block text-[10px] text-[#64748B] font-mono-tabular">
                                      {effectiveDisp.secondaryText}
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {isFullPackSelected && (
                        <div className="rounded-xl border border-[#C9A24D]/60 bg-[#FFFDF7] p-3.5 space-y-1.5">
                          <p className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[#9A7420]" />
                            Inclus dans votre Pack complet (débloqués ensemble après paiement) :
                          </p>
                          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-[#334155]">
                            <li>• CV sans filigrane (PDF & Word)</li>
                            <li>• Lettre de motivation (PDF & Word)</li>
                            <li>
                              • Fiche entretien + {interviewSettings.includedEvaluations} évaluations
                              de réponses
                            </li>
                            <li>• 1 adaptation à une offre d’emploi</li>
                          </ul>
                        </div>
                      )}

                      {isPackSelected && (
                        <div className="rounded-xl border border-[#C9A24D]/40 bg-[#FFFDF7] p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[#0F172A]">
                              Lettre de motivation incluse dans votre Pack
                            </p>
                            <button
                              type="button"
                              onClick={() => setShowPackLetterCard((v) => !v)}
                              className="text-xs font-semibold text-[#8A661A] hover:underline"
                            >
                              {showPackLetterCard ? 'Masquer' : 'Préparer ma lettre'}
                            </button>
                          </div>
                          {showPackLetterCard && (
                            <div className="space-y-2 pt-1">
                              <button
                                type="button"
                                onClick={() => void handleGeneratePackLetter()}
                                disabled={packLetterGenerating}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11px] font-semibold text-[#C9A24D] disabled:opacity-60"
                              >
                                {packLetterGenerating ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5" />
                                )}
                                Rédiger la lettre avec l’IA
                              </button>
                              {packLetterError && (
                                <p className="text-[11px] text-rose-700">{packLetterError}</p>
                              )}
                              <textarea
                                rows={4}
                                value={coverLetter}
                                onChange={(e) => setCoverLetter(e.target.value)}
                                placeholder="Votre lettre s'affichera ici. Elle sera téléchargeable en PDF et Word après déblocage."
                                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#0F172A]"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Primary Download / Unlock Button */}
                      <button
                        type="button"
                        onClick={handleUnlockRequestClick}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-3 text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[48px]"
                      >
                        <Lock className="w-4 h-4" />
                        <span>Télécharger : {priceDisplay.primaryText}</span>
                      </button>

                      {/* Manual Payment Box: Comment payer */}
                      <div
                        ref={paymentBoxRef}
                        className={`rounded-2xl border p-4 space-y-3 transition-colors duration-200 ${
                          showPaymentBox
                            ? 'border-[#C9A24D] bg-[#C9A24D]/10'
                            : 'border-slate-200 bg-[#F8FAFC]/80'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                          <div className="w-full sm:w-auto sm:min-w-0 sm:flex-1">
                            <h3 className="text-sm font-bold text-[#0F172A] font-display">
                              Comment payer
                            </h3>
                            <p className="text-xs text-[#64748B] mt-0.5">
                              Règlement hors application puis déblocage rapide par notre équipe.
                            </p>
                          </div>
                          <div className="w-full sm:w-auto text-left sm:text-right sm:shrink-0">
                            {hasPromoDiscount && (
                              <span className="block text-[11px] text-[#64748B] line-through font-mono-tabular">
                                {normalPriceDisplay.primaryText}
                              </span>
                            )}
                            <span className="block text-sm font-extrabold text-[#0F172A] font-mono-tabular">
                              {priceDisplay.primaryText}
                            </span>
                            {priceDisplay.secondaryText && (
                              <span className="block text-[10px] text-[#64748B] font-mono-tabular">
                                {priceDisplay.secondaryText}
                              </span>
                            )}
                          </div>
                        </div>

                        <PromoCodeInput
                          offer={chosenOffer}
                          commerce={commerce}
                          activePromoCode={activePromoCode}
                          promoQuote={promoQuote}
                          onQuoteChange={(c, q) => {
                            setCreatedOrderLink(null);
                            onPromoChange?.(c, q);
                          }}
                          user={user}
                        />

                        <div className="rounded-xl bg-white border border-slate-200 p-3 text-xs text-[#0F172A] whitespace-pre-line leading-relaxed">
                          {commerce.paymentMethodsText}
                        </div>

                        {commerce.paymentNote && (
                          <p className="text-xs text-[#64748B] leading-relaxed">
                            {commerce.paymentNote}
                          </p>
                        )}

                        {checkoutError && (
                          <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                            {checkoutError}
                          </p>
                        )}

                        {createdOrderLink && (
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2 text-xs text-emerald-900">
                            <p className="font-semibold">
                              Commande {createdOrderLink.orderId} enregistrée ({createdOrderLink.appliedPriceText}).
                            </p>
                            <a
                              href={createdOrderLink.whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-bold text-emerald-800 underline"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              Ouvrir WhatsApp avec ma preuve de paiement
                            </a>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCheckoutAndOpenWhatsapp()}
                            disabled={checkoutBusy}
                            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-3 text-xs sm:text-sm font-semibold text-white shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px] disabled:opacity-60"
                          >
                            {checkoutBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            ) : (
                              <MessageCircle className="w-4 h-4 shrink-0" />
                            )}
                            Envoyer la preuve sur WhatsApp ({priceDisplay.primaryText})
                          </button>

                          {user ? (
                            <button
                              type="button"
                              onClick={() => void handleSaveToAccount(true)}
                              disabled={saving}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                            >
                              <Save className="w-4 h-4" />
                              {currentCvId ? 'CV enregistré' : 'Enregistrer pour déblocage'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={onOpenAccount}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                            >
                              Créer un compte (facultatif)
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )}

                  {/* Optional AI & ATS Booster Accordion */}
                  <div className="border-t border-slate-200 pt-4">
                    <button
                      type="button"
                      onClick={() => setShowAiSuite((v) => !v)}
                      className="w-full flex items-center justify-between rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 text-left hover:bg-slate-100/80 transition-colors duration-200 min-h-[44px]"
                    >
                      <span className="inline-flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                        <Sparkles className="w-4 h-4 text-[#9A7420]" />
                        Outils IA : Adapter à une offre, Score ATS & Entretien
                      </span>
                      <span className="text-xs font-semibold text-[#8A661A]">
                        {showAiSuite ? 'Masquer' : 'Ouvrir'}
                      </span>
                    </button>

                    {showAiSuite && (
                      <div className="mt-3 space-y-4 rounded-xl border border-slate-200 p-3.5 bg-white">
                        <div className="flex gap-1.5 bg-[#F8FAFC] border border-slate-200/80 p-1 rounded-xl">
                          {[
                            { id: 'adapt', label: 'Adapter à l’offre', icon: Sparkles },
                            { id: 'ats', label: 'Score ATS', icon: Award },
                            { id: 'interview', label: 'Entretien IA', icon: MessageSquare },
                          ].map((s) => {
                            const Icon = s.icon;
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => setAiTab(s.id as AiSubTab)}
                                className={`flex-1 flex items-center justify-center gap-1 py-2 text-xs font-semibold rounded-xl transition-all duration-200 ${
                                  aiTab === s.id
                                    ? 'bg-[#0F172A] text-[#C9A24D] shadow-xs'
                                    : 'text-[#64748B] hover:text-[#0F172A]'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                                <span className="truncate">{s.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {aiTab !== 'adapt' && (
                          <div>
                            <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                              Offre d’emploi ciblée (collez le texte de l’annonce)
                            </label>
                            <textarea
                              rows={3}
                              value={jobOffer}
                              onChange={(e) => setJobOffer(e.target.value)}
                              placeholder="Collez ici la description du poste, les missions et les compétences demandées..."
                              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                            />
                          </div>
                        )}

                        {aiError && aiTab !== 'adapt' && (
                          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0 flex-1">
                              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                              <p className="text-xs font-medium text-rose-800">{aiError}</p>
                            </div>
                            {aiTab === 'interview' && (
                              <button
                                type="button"
                                disabled={aiLoading}
                                onClick={() => void handleGenerateInterview()}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-700 hover:bg-rose-800 px-3 py-1.5 text-[11px] font-bold text-white shrink-0"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Réessayer
                              </button>
                            )}
                          </div>
                        )}

                        {aiTab === 'adapt' && (
                          <div className="space-y-3">
                            <JobAdaptationPanel
                              cvData={cv}
                              cvTitle={cv.fullName ? `CV — ${cv.fullName}` : 'Mon CV Elite'}
                              cvRef={{ kind: 'userCv', id: currentCvId }}
                              quota={{
                                adaptationsRemaining:
                                  activeSavedCvDoc?.status !== 'unlocked' &&
                                  chosenOffer &&
                                  (isFullPackOffer(chosenOffer) || isCvAdaptationOffer(chosenOffer))
                                    ? 1
                                    : typeof activeSavedCvDoc?.adaptationsRemaining === 'number'
                                    ? activeSavedCvDoc.adaptationsRemaining
                                    : chosenOffer &&
                                      (isFullPackOffer(chosenOffer) || isCvAdaptationOffer(chosenOffer))
                                    ? 1
                                    : adaptationSettings.includedAdaptations,
                                rechargesUsed:
                                  typeof activeSavedCvDoc?.rechargesUsed === 'number'
                                    ? activeSavedCvDoc.rechargesUsed
                                    : 0,
                                unlimitedAdaptations: Boolean(
                                  activeSavedCvDoc?.unlimitedAdaptations
                                ),
                                rechargeRequested: Boolean(activeSavedCvDoc?.rechargeRequested),
                              }}
                              adaptationSettings={adaptationSettings}
                              interviewSettings={interviewSettings}
                              commerce={commerce}
                              user={user}
                              onRequireAuth={onOpenAccount}
                              onEnsureUserCvId={() => handleSaveToAccount(true)}
                              onAdaptationApplied={onAdaptationApplied}
                              onApplyAcceptedChanges={async ({ cvPatch, coverLetter: nextLetter }) => {
                                const mergedCv: CvData = {
                                  ...cv,
                                  ...cvPatch,
                                  photoDataUrl: cv.photoDataUrl,
                                  fontFamily: cv.fontFamily,
                                  projects: cv.projects,
                                  interests: cv.interests,
                                };
                                setCv(mergedCv);
                                if (typeof nextLetter === 'string') setCoverLetter(nextLetter);
                                if (currentCvId && user) {
                                  await onSaveUserCv({
                                    id: currentCvId,
                                    title: mergedCv.fullName
                                      ? `CV — ${mergedCv.fullName}`
                                      : 'Mon CV Elite',
                                    templateId,
                                    accentColor,
                                    cvData: sanitizeCvForFirestore(mergedCv),
                                    coverLetter: nextLetter ?? coverLetter,
                                    atsScore: atsReport?.overallScore,
                                    offerId: chosenOffer?.id,
                                  });
                                }
                              }}
                            />

                            {coverLetter && (
                              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                <div className="flex items-center justify-between">
                                  <label className="text-xs font-bold text-[#0F172A]">
                                    Lettre de motivation générée
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => navigator.clipboard.writeText(coverLetter)}
                                    className="text-xs font-semibold text-[#8A661A] hover:underline"
                                  >
                                    Copier le texte
                                  </button>
                                </div>
                                <textarea
                                  rows={6}
                                  value={coverLetter}
                                  onChange={(e) => setCoverLetter(e.target.value)}
                                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs leading-relaxed focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {aiTab === 'ats' && (
                          <div className="space-y-3">
                            <button
                              type="button"
                              onClick={handleComputeAts}
                              disabled={aiLoading}
                              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 disabled:opacity-50 min-h-[44px]"
                            >
                              {aiLoading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Award className="w-4 h-4" />
                              )}
                              Calculer mon score ATS
                            </button>

                            {atsReport && (
                              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                  <div>
                                    <p className="text-xs text-[#64748B]">Score global ATS</p>
                                    <p className="text-2xl font-extrabold text-[#0F172A] font-mono-tabular">
                                      {atsReport.overallScore} / 100
                                    </p>
                                  </div>
                                  <div className="grid grid-cols-3 gap-3 text-center">
                                    <div>
                                      <p className="text-[10px] text-[#64748B]">Lisibilité</p>
                                      <p className="text-sm font-bold text-[#0F172A] font-mono-tabular">
                                        {atsReport.readabilityScore}%
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-[#64748B]">Mots-clés</p>
                                      <p className="text-sm font-bold text-[#0F172A] font-mono-tabular">
                                        {atsReport.keywordScore}%
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-[#64748B]">Impact</p>
                                      <p className="text-sm font-bold text-[#0F172A] font-mono-tabular">
                                        {atsReport.impactScore}%
                                      </p>
                                    </div>
                                  </div>
                                </div>
                                <p className="text-xs font-medium text-[#0F172A]">
                                  {atsReport.verdict}
                                </p>
                                {atsReport.checklist?.length > 0 && (
                                  <div className="space-y-1 border-t border-slate-100 pt-2">
                                    {atsReport.checklist.map((item, i) => (
                                      <div key={i} className="flex items-center gap-2 text-xs">
                                        <CheckCircle2
                                          className={`w-3.5 h-3.5 shrink-0 ${
                                            item.passed ? 'text-emerald-600' : 'text-amber-500'
                                          }`}
                                        />
                                        <span className="text-[#0F172A]">{item.label}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {aiTab === 'interview' && (
                          <div className="space-y-4">
                            <button
                              type="button"
                              onClick={() => void handleGenerateInterview()}
                              disabled={aiLoading}
                              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 disabled:opacity-50 min-h-[44px]"
                            >
                              {aiLoading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <MessageSquare className="w-4 h-4" />
                              )}
                              Préparer l’entretien
                            </button>

                            {(interviewSession || interviewDraft) && (
                              <InterviewCoachPanel
                                user={user}
                                cvData={cv}
                                commerce={commerce}
                                interviewSettings={interviewSettings}
                                session={interviewSession}
                                draft={interviewDraft}
                                onRequireAuth={onOpenAccount}
                                onSaveDraftToSpace={
                                  user && interviewDraft
                                    ? async () => {
                                        const saved = await persistInterviewSession({
                                          user,
                                          interviewSettings,
                                          ...interviewDraft,
                                        });
                                        setInterviewSession(saved);
                                        setInterviewDraft(null);
                                        return saved;
                                      }
                                    : undefined
                                }
                                onSessionUpdated={(patch) =>
                                  setInterviewSession((prev) => (prev ? { ...prev, ...patch } : prev))
                                }
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Step Footer Navigation */}
            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 bg-[#F8FAFC]/80 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={stepIndex === 0}
                onClick={() => goToStep(stepIndex - 1)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] shadow-2xs active:scale-[0.98] transition-all duration-200 disabled:opacity-40 min-h-[44px]"
              >
                <ChevronLeft className="w-4 h-4" />
                Précédent
              </button>

              <button
                type="button"
                onClick={() => setPreviewModalOpen(true)}
                className="lg:hidden inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#C9A24D]/60 bg-[#C9A24D]/12 px-3.5 py-2.5 text-xs font-semibold text-[#0F172A] active:scale-[0.98] transition-all duration-200 min-h-[44px]"
              >
                <Eye className="w-4 h-4 text-[#9A7420]" />
                Aperçu
              </button>

              {stepIndex < STEP_TITLES.length - 1 ? (
                <button
                  type="button"
                  onClick={() => goToStep(stepIndex + 1)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-5 py-2.5 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                >
                  Suivant
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={effectiveUnlocked ? handleDownloadPdf : handleUnlockRequestClick}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                >
                  <Download className="w-4 h-4" />
                  {effectiveUnlocked
                    ? isViewingEnglishVersion
                      ? 'Télécharger PDF (EN)'
                      : 'Télécharger PDF'
                    : `Télécharger : ${
                        isViewingEnglishVersion && englishOfferPriceText
                          ? englishOfferPriceText
                          : priceDisplay.primaryText
                      }`}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: LIVE CV PREVIEW (first on mobile at Step 12, always visible on desktop) */}
        <div
          className={`lg:col-span-6 lg:order-last space-y-3 ${
            stepIndex === STEP_TITLES.length - 1 ? 'block order-first' : 'hidden lg:block'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-xs font-semibold text-[#64748B]">
              Modèle : <span className="text-[#0F172A]">{activeTemplate.name}</span> · Texte{' '}
              <span className="text-[#0F172A] font-mono-tabular">
                {normalizeCvFontSize(renderedCv.fontSize, renderedCv)} pt
              </span>
              {' · '}
              <span className="text-[#0F172A]">
                {normalizeCvFormat(renderedCv).pageFormat === 'letter' ? 'Letter' : 'A4'}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {englishCv && (
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setDisplayLang('fr')}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      displayLang === 'fr' ? 'bg-[#0F172A] text-[#C9A24D]' : 'text-[#64748B]'
                    }`}
                  >
                    FR
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisplayLang('en')}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      displayLang === 'en' ? 'bg-[#0F172A] text-[#C9A24D]' : 'text-[#64748B]'
                    }`}
                  >
                    EN
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setEnglishModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#C9A24D]/60 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-[#FFFDF7]"
              >
                <Languages className="w-3 h-3 text-[#9A7420]" />
                {englishCv ? 'Version EN' : 'Traduire en anglais'}
              </button>
              <p className="text-xs font-medium text-[#64748B]">
                {effectiveUnlocked ? 'Débloqué · Sans filigrane' : 'Aperçu avec filigrane Elite CV'}
              </p>
            </div>
          </div>

          {isViewingEnglishVersion && !englishCvUnlocked && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                Aperçu de la version anglaise avec filigrane. Débloquez l’offre CV en anglais pour télécharger sans filigrane.
              </span>
              {englishCvOffer && (
                <button
                  type="button"
                  onClick={() => void handleUnlockRequestClick()}
                  className="font-bold text-[#0F172A] underline hover:no-underline"
                >
                  Payer ({englishOfferPriceText})
                </button>
              )}
            </div>
          )}

          <CvRenderer
            cv={renderedCv}
            layout={activeTemplate.layout}
            accentColor={accentColor}
            hasPhoto={activeTemplate.hasPhoto || Boolean(renderedCv.photoDataUrl)}
            showWatermark={!effectiveUnlocked}
            cvRef={previewRef}
            onPageCountChange={setCvPageCount}
            onLayoutSettled={handleCvLayoutSettled}
          />
        </div>
      </div>

      {/* FULL PREVIEW MODAL ("Voir l'aperçu" at any time) */}
      {previewModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/75 backdrop-blur-xs p-3 sm:p-5">
          <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-white border border-slate-200/90 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-white">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-[#0F172A] font-display">
                  Aperçu de votre CV — {activeTemplate.name}
                </h2>
                <p className="text-xs text-[#64748B]">
                  {effectiveUnlocked ? 'Débloqué · Sans filigrane' : 'Aperçu protégé avec filigrane Elite CV'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!effectiveUnlocked && (
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewModalOpen(false);
                      void handleUnlockRequestClick();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 py-2 text-xs font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[40px]"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Télécharger :{' '}
                    {isViewingEnglishVersion && englishOfferPriceText
                      ? englishOfferPriceText
                      : priceDisplay.primaryText}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewModalOpen(false)}
                  className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200 min-w-[40px] min-h-[40px] flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto bg-[#F8FAFC] p-3 sm:p-6">
              <div className="max-w-[680px] mx-auto">
                <CvRenderer
                  cv={renderedCv}
                  layout={activeTemplate.layout}
                  accentColor={accentColor}
                  hasPhoto={activeTemplate.hasPhoto || Boolean(renderedCv.photoDataUrl)}
                  showWatermark={!effectiveUnlocked}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Offscreen Pack Cover Letter Renderer for PDF export */}
      <div
        ref={packLetterRef}
        style={{
          position: 'fixed',
          left: '-12000px',
          top: '0',
          width: '794px',
          pointerEvents: 'none',
          zIndex: -1,
        }}
      >
        <CoverLetterRenderer
          formData={packLetterFormData}
          layout={packLetterLayout}
          accentColor={accentColor}
          fontFamily={cv.fontFamily || 'sans'}
          showWatermark={!isUnlocked}
        />
      </div>

      {/* Interactive Photo Cropper Modal */}
      <PhotoCropModal
        open={Boolean(rawPhotoForCrop)}
        imageSrc={rawPhotoForCrop || ''}
        shape={getTemplatePhotoShape(activeTemplate.layout)}
        onClose={() => setRawPhotoForCrop(null)}
        onConfirm={(croppedDataUrl) => {
          setCv((prev) => ({ ...prev, photoDataUrl: croppedDataUrl }));
          setRawPhotoForCrop(null);
        }}
      />

      {/* AI English Translation Modal */}
      <EnglishTranslationModal
        open={englishModalOpen}
        sourceCv={cv}
        existingEnglishCv={englishCv}
        priceLabelText={englishOfferPriceText}
        englishUnlocked={englishCvUnlocked}
        onClose={() => setEnglishModalOpen(false)}
        onApplyEnglishCv={(translatedCv) => {
          const sanitized = sanitizeCvForFirestore(translatedCv);
          setEnglishCv(sanitized);
          setDisplayLang('en');
          setStepIndex(STEP_TITLES.length - 1);
          if (englishCvOffer && !englishCvUnlocked) {
            setSelectedOfferId(englishCvOffer.id);
          }
          if (user && currentCvId) {
            void onSaveUserCv({
              id: currentCvId,
              title: cv.fullName ? `CV — ${cv.fullName}` : 'Mon CV Elite',
              templateId,
              accentColor,
              cvData: sanitizeCvForFirestore(cv),
              englishCvData: sanitized,
              activeDisplayLang: 'en',
              coverLetter,
              atsScore: atsReport?.overallScore,
              offerId: englishCvOffer && !englishCvUnlocked ? englishCvOffer.id : chosenOffer?.id,
            });
          }
        }}
      />
    </div>
  );
};
