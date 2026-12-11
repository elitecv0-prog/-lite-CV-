import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Ban,
  Calendar,
  Check,
  Coins,
  Copy,
  FileText,
  FileUp,
  History,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShoppingBag,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { BrandLogo } from './BrandLogo';
import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  ACCENT_PALETTE,
  DEFAULT_ADAPTATION_SETTINGS,
  DEFAULT_INTERVIEW_SETTINGS,
  DEFAULT_OFFERS,
  EMPTY_CV_DATA,
} from '../data/templates';
import {
  ADMIN_EMAIL,
  isAdminEmail,
  isAdminUser,
  loginWithEmail,
  logoutUser,
  resendVerificationFr,
  sendPasswordResetFr,
  signInWithGoogleSmart,
  translateAuthErrorFr,
  verifyAdminWithServer,
} from '../lib/auth';
import {
  base64ToFile,
  buildWordFileFromCv,
  convertDocxFileToPdfFile,
  fileToBase64,
  renderCvElementToPdfFile,
  sanitizeCvForFirestore,
} from '../lib/exportCv';
import { layoutToDocxMeta, normalizeCvFontSize } from '../lib/cvDensity';
import { type DocxLayoutMeta } from '../lib/docxLayoutBuilder';
import { CvRenderer } from './CvRenderer';
import { FontSizeSelector } from './FontSizeSelector';
import {
  db,
  generateUnguessableToken,
  handleFirestoreError,
  OperationType,
  tryUploadToFirebaseStorage,
} from '../lib/firebase';
import {
  arePotentialDuplicateOffers,
  buildWhatsAppUrl,
  computePackPricing,
  detectPotentialDuplicateOffers,
  findOfferByIdOrAlias,
  formatCurrencyAmount,
  getDefaultCvOffer,
  getEquivalentOfferIds,
  getMissingDefaultOffersForRecovery,
  getOfferBadgeLabel,
  getOfferPriceDisplay,
  isCvAdaptationOffer,
  isFullPackOffer,
  isPackOffer,
  isPackWithCoverLetter,
  isStandaloneAdaptationOffer,
  isStandaloneInterviewOffer,
  isValidPromoCodeFormat,
  normalizePromoCode,
  resolveOfferKind,
  sanitizeOfferRecord,
  sanitizePromoDisplayCode,
} from '../lib/pricing';
import {
  formatDatetimeLocalValue,
  isPrivateLinkExpired,
  parseTimestampMs,
} from '../lib/privateLinks';
import { resolvePublicAppUrl } from '../lib/publicUrl';
import {
  DEFAULT_PUBLIC_STATS,
  getExactTotalCvCount,
  getSocialProofCopy,
  sanitizeCommunityUrl,
} from '../lib/publicStats';
import {
  AdaptationLogEntry,
  AdaptationSettings,
  CommerceSettings,
  CoverLetterDoc,
  CurrencyCode,
  CvData,
  CvFontSize,
  CvTemplate,
  HomeSettings,
  InterviewSessionDoc,
  InterviewSettings,
  OfferBackupDoc,
  OfferBackupSnapshotItem,
  OfferItem,
  OfferKind,
  OffersMetaDoc,
  PaymentOrderDoc,
  PrivateLinkDoc,
  PromoCodeDoc,
  PromoPricingMode,
  PublicStatsDoc,
  SlideItem,
  TemplateCategory,
  TemplateLayout,
  UnlockedClientDoc,
  UserCvDoc,
} from '../types/cv';

interface AdminDashboardProps {
  user: User | null;
  publicAppUrl: string;
  settings: HomeSettings;
  commerce: CommerceSettings;
  adaptationSettings: AdaptationSettings;
  interviewSettings?: InterviewSettings;
  templates: CvTemplate[];
  offers: OfferItem[];
  onBackPublic: () => void;
}

type AdminTab =
  | 'links'
  | 'orders'
  | 'promos'
  | 'clients'
  | 'adaptations'
  | 'interviews'
  | 'offers'
  | 'commerce'
  | 'templates'
  | 'home';

const LAYOUT_OPTIONS: { value: TemplateLayout; label: string }[] = [
  { value: 'classic-serif', label: 'Classique Serif' },
  { value: 'ats-clean', label: 'ATS Direct 1 Colonne' },
  { value: 'two-col-left', label: '2 Colonnes (Gauche)' },
  { value: 'two-col-right', label: '2 Colonnes (Droite)' },
  { value: 'top-banner', label: 'Bannière Sombre' },
  { value: 'split-header', label: 'En-tête Bicolore' },
  { value: 'photo-circle-left', label: 'Photo Ronde + Colonne' },
  { value: 'photo-square-top', label: 'Photo Carrée Moderne' },
  { value: 'timeline-pro', label: 'Chronologie Pro' },
  { value: 'swiss-grid', label: 'Grille Suisse' },
  { value: 'card-sections', label: 'Blocs Structurés' },
  { value: 'creative-ribbon', label: 'Ruban Créatif' },
];

const CATEGORIES: TemplateCategory[] = [
  'Standards',
  'Ultra pro',
  'Recommandés',
  'Demandés',
  'Tendances',
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  publicAppUrl,
  settings,
  commerce,
  adaptationSettings,
  interviewSettings = DEFAULT_INTERVIEW_SETTINGS,
  templates,
  offers,
  onBackPublic,
}) => {
  // Single verified-email Admin Auth State
  const [isVerifiedAdmin, setIsVerifiedAdmin] = useState<boolean>(false);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(true);
  const [authMode, setAuthMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');

  const [activeTab, setActiveTab] = useState<AdminTab>('links');
  const [privateLinks, setPrivateLinks] = useState<PrivateLinkDoc[]>([]);
  const [clientCvs, setClientCvs] = useState<UserCvDoc[]>([]);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // New Private Link Form
  const defaultCvOffer = getDefaultCvOffer(offers);
  const [clientName, setClientName] = useState('');
  const [cvTitle, setCvTitle] = useState('');
  const [selectedLinkOfferId, setSelectedLinkOfferId] = useState<string>(
    defaultCvOffer?.id || ''
  );
  const [offerLabel, setOfferLabel] = useState<string>(defaultCvOffer?.title || 'CV seul');
  const [priceLabel, setPriceLabel] = useState<string>(() =>
    formatCurrencyAmount(defaultCvOffer?.priceAmount ?? 0, commerce.primaryCurrency)
  );
  const linkOfferTouchedRef = useRef(false);
  const [tplId, setTplId] = useState(templates[0]?.id || 'tpl-01');
  const [accentColor, setAccentColor] = useState('#1D4ED8');
  const [linkFontSize, setLinkFontSize] = useState<CvFontSize>(12);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [wordFile, setWordFile] = useState<File | null>(null);
  const [expiresAtInput, setExpiresAtInput] = useState('');
  const [creatingLink, setCreatingLink] = useState(false);
  const [linkStatusMsg, setLinkStatusMsg] = useState('');
  const [linkActionNotice, setLinkActionNotice] = useState('');
  const [linkBusyToken, setLinkBusyToken] = useState<string | null>(null);
  const [expiryDrafts, setExpiryDrafts] = useState<Record<string, string>>({});
  const [offscreenPdfCv, setOffscreenPdfCv] = useState<CvData | null>(null);
  const offscreenPdfRef = useRef<HTMLDivElement | null>(null);

  // Offer Form & Safe Persistence State
  const [persistedOffers, setPersistedOffers] = useState<OfferItem[]>([]);
  const [persistedOffersLoaded, setPersistedOffersLoaded] = useState(false);
  const [offersMeta, setOffersMeta] = useState<OffersMetaDoc>({ deletedDefaultIds: [] });
  const [offerBackups, setOfferBackups] = useState<OfferBackupDoc[]>([]);
  const [offerFilterMode, setOfferFilterMode] = useState<'current' | 'archived'>('current');
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [offerTitle, setOfferTitle] = useState('');
  const [offerDesc, setOfferDesc] = useState('');
  const [offerPriceAmount, setOfferPriceAmount] = useState<number>(
    defaultCvOffer?.priceAmount ?? 0
  );
  const [offerKindInput, setOfferKindInput] = useState<OfferKind>('cv');
  const [offerFeatures, setOfferFeatures] = useState('');
  const [offerIncludeWord, setOfferIncludeWord] = useState(true);
  const [offerIncludeLetter, setOfferIncludeLetter] = useState(false);
  const [offerIncludeInterview, setOfferIncludeInterview] = useState(false);
  const [offerIncludeAdaptations, setOfferIncludeAdaptations] = useState(true);
  const [offerIncludeEnglishCv, setOfferIncludeEnglishCv] = useState(false);
  const [offerBadgeLabel, setOfferBadgeLabel] = useState('');
  const [savingOffer, setSavingOffer] = useState(false);
  const [resettingOffers, setResettingOffers] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [offerNotice, setOfferNotice] = useState('');
  const [offerErrorMsg, setOfferErrorMsg] = useState('');
  const [pendingDeleteOffer, setPendingDeleteOffer] = useState<OfferItem | null>(null);
  const [pendingRestoreBackup, setPendingRestoreBackup] = useState<OfferBackupDoc | null>(null);
  const autoSeedOffersRef = useRef(false);

  // Promo Codes Management State
  const [promoCodesList, setPromoCodesList] = useState<PromoCodeDoc[]>([]);
  const [editingPromoId, setEditingPromoId] = useState<string | null>(null);
  const [editingPromoCode, setEditingPromoCode] = useState<string | null>(null);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoActiveInput, setPromoActiveInput] = useState(true);
  const [promoStartInput, setPromoStartInput] = useState('');
  const [promoEndInput, setPromoEndInput] = useState('');
  const [promoMaxTotalInput, setPromoMaxTotalInput] = useState('');
  const [promoMaxClientInput, setPromoMaxClientInput] = useState('');
  const [promoPricingMode, setPromoPricingMode] = useState<PromoPricingMode>('fixed_prices');
  const [promoFixedOfferPrices, setPromoFixedOfferPrices] = useState<Record<string, string>>({});
  const [promoPercentInput, setPromoPercentInput] = useState('20');
  const [promoFixedDiscountInput, setPromoFixedDiscountInput] = useState('500');
  const [promoAppliesToIds, setPromoAppliesToIds] = useState<string[]>([]);
  const [promoDescInput, setPromoDescInput] = useState('');
  const [savingPromo, setSavingPromo] = useState(false);
  const [promoError, setPromoError] = useState('');
  const [promoNotice, setPromoNotice] = useState('');
  const [copiedPromoCode, setCopiedPromoCode] = useState<string | null>(null);
  const [expandedPromoOrders, setExpandedPromoOrders] = useState<string | null>(null);

  // Orders & Standalone Cover Letters Management State
  const [adminOrders, setAdminOrders] = useState<PaymentOrderDoc[]>([]);
  const [adminCoverLetters, setAdminCoverLetters] = useState<CoverLetterDoc[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | 'pending' | 'unlocked'>('all');
  const [orderUnlockBusyId, setOrderUnlockBusyId] = useState<string | null>(null);
  const [orderNotice, setOrderNotice] = useState('');
  const [tamperedOrderIds, setTamperedOrderIds] = useState<Record<string, boolean>>({});

  // Commerce (Devises & Paiement) Form
  const [primaryCurrency, setPrimaryCurrency] = useState<CurrencyCode>(commerce.primaryCurrency);
  const [secondaryCurrencies, setSecondaryCurrencies] = useState<CurrencyCode[]>(
    commerce.secondaryCurrencies || []
  );
  const [fcfaPerEur, setFcfaPerEur] = useState<number>(commerce.fcfaPerEur || 655.957);
  const [fcfaPerUsd, setFcfaPerUsd] = useState<number>(commerce.fcfaPerUsd || 600);
  const [paymentMethodsText, setPaymentMethodsText] = useState<string>(
    commerce.paymentMethodsText || ''
  );
  const [whatsappNumber, setWhatsappNumber] = useState<string>(commerce.whatsappNumber || '+229 0154115223');
  const [paymentNote, setPaymentNote] = useState<string>(commerce.paymentNote || '');
  const [savingCommerce, setSavingCommerce] = useState(false);
  const [commerceSavedMsg, setCommerceSavedMsg] = useState('');

  // Template Form
  const [newTplName, setNewTplName] = useState('');
  const [newTplCat, setNewTplCat] = useState<TemplateCategory>('Ultra pro');
  const [newTplTag, setNewTplTag] = useState('Sur mesure');
  const [newTplLayout, setNewTplLayout] = useState<TemplateLayout>('two-col-left');
  const [newTplColor, setNewTplColor] = useState('#1D4ED8');
  const [newTplPhoto, setNewTplPhoto] = useState(false);
  const [newTplAts, setNewTplAts] = useState(true);
  const [savingTpl, setSavingTpl] = useState(false);

  // Home Settings Form
  const [heroTitle, setHeroTitle] = useState(settings.heroTitle);
  const [heroSubtitle, setHeroSubtitle] = useState(settings.heroSubtitle);
  const [helpTitle, setHelpTitle] = useState(settings.helpTitle);
  const [helpContent, setHelpContent] = useState(settings.helpContent);
  const [customPublicUrl, setCustomPublicUrl] = useState(settings.publicAppUrl || '');
  const [slides, setSlides] = useState<SlideItem[]>(settings.slides || []);
  const [savingHome, setSavingHome] = useState(false);
  const [homeSavedMsg, setHomeSavedMsg] = useState('');

  // Adaptations & Quota Management State
  const [includedAdaptations, setIncludedAdaptations] = useState<number>(
    adaptationSettings?.includedAdaptations ?? DEFAULT_ADAPTATION_SETTINGS.includedAdaptations
  );
  const [rechargePriceAmount, setRechargePriceAmount] = useState<number>(
    adaptationSettings?.rechargePriceAmount ?? DEFAULT_ADAPTATION_SETTINGS.rechargePriceAmount
  );
  const [maxRecharges, setMaxRecharges] = useState<number>(
    adaptationSettings?.maxRecharges ?? DEFAULT_ADAPTATION_SETTINGS.maxRecharges
  );
  const [savingAdaptSettings, setSavingAdaptSettings] = useState(false);
  const [adaptSavedMsg, setAdaptSavedMsg] = useState('');
  const [adaptSearch, setAdaptSearch] = useState('');
  const [customDeltas, setCustomDeltas] = useState<Record<string, number>>({});
  const [countAsRechargeMap, setCountAsRechargeMap] = useState<Record<string, boolean>>({});
  const [adaptActionKey, setAdaptActionKey] = useState<string | null>(null);
  const [openLogsKey, setOpenLogsKey] = useState<string | null>(null);
  const [loadingLogsKey, setLoadingLogsKey] = useState<string | null>(null);
  const [logsByTarget, setLogsByTarget] = useState<Record<string, AdaptationLogEntry[]>>({});

  // Interview Settings & Sessions Management State
  const [interviewSessionsList, setInterviewSessionsList] = useState<InterviewSessionDoc[]>([]);
  const [includedEvaluationsInput, setIncludedEvaluationsInput] = useState<number>(
    interviewSettings?.includedEvaluations ?? DEFAULT_INTERVIEW_SETTINGS.includedEvaluations
  );
  const [evalRechargePriceInput, setEvalRechargePriceInput] = useState<number>(
    interviewSettings?.rechargePriceAmount ?? DEFAULT_INTERVIEW_SETTINGS.rechargePriceAmount
  );
  const [evaluationsPerRechargeInput, setEvaluationsPerRechargeInput] = useState<number>(
    interviewSettings?.evaluationsPerRecharge ?? DEFAULT_INTERVIEW_SETTINGS.evaluationsPerRecharge
  );
  const [savingInterviewSettings, setSavingInterviewSettings] = useState(false);
  const [interviewSavedMsg, setInterviewSavedMsg] = useState('');
  const [evalSearch, setEvalSearch] = useState('');
  const [evalCustomDeltas, setEvalCustomDeltas] = useState<Record<string, number>>({});
  const [evalActionKey, setEvalActionKey] = useState<string | null>(null);

  // Public Counter, Community URL & Admin Client List
  const [publicStats, setPublicStats] = useState<PublicStatsDoc>(DEFAULT_PUBLIC_STATS);
  const [unlockedClients, setUnlockedClients] = useState<UnlockedClientDoc[]>([]);
  const [startingCvCountInput, setStartingCvCountInput] = useState<number>(0);
  const [whatsappCommunityUrlInput, setWhatsappCommunityUrlInput] = useState<string>('');
  const [savingPublicStats, setSavingPublicStats] = useState<boolean>(false);
  const [publicStatsSavedMsg, setPublicStatsSavedMsg] = useState<string>('');
  const [publicStatsErrorMsg, setPublicStatsErrorMsg] = useState<string>('');
  const [clientSearch, setClientSearch] = useState<string>('');
  const [syncingLegacyClients, setSyncingLegacyClients] = useState<boolean>(false);

  useEffect(() => {
    setHeroTitle(settings.heroTitle);
    setHeroSubtitle(settings.heroSubtitle);
    setHelpTitle(settings.helpTitle);
    setHelpContent(settings.helpContent);
    setCustomPublicUrl(settings.publicAppUrl || '');
    setSlides(settings.slides || []);
  }, [settings]);

  useEffect(() => {
    setPrimaryCurrency(commerce.primaryCurrency);
    setSecondaryCurrencies(commerce.secondaryCurrencies || []);
    setFcfaPerEur(commerce.fcfaPerEur || 655.957);
    setFcfaPerUsd(commerce.fcfaPerUsd || 600);
    setPaymentMethodsText(commerce.paymentMethodsText || '');
    setWhatsappNumber(commerce.whatsappNumber || '+229 0154115223');
    setPaymentNote(commerce.paymentNote || '');
  }, [commerce]);

  useEffect(() => {
    setIncludedAdaptations(
      adaptationSettings?.includedAdaptations ?? DEFAULT_ADAPTATION_SETTINGS.includedAdaptations
    );
    setRechargePriceAmount(
      adaptationSettings?.rechargePriceAmount ?? DEFAULT_ADAPTATION_SETTINGS.rechargePriceAmount
    );
    setMaxRecharges(
      adaptationSettings?.maxRecharges ?? DEFAULT_ADAPTATION_SETTINGS.maxRecharges
    );
  }, [adaptationSettings]);

  useEffect(() => {
    setIncludedEvaluationsInput(
      interviewSettings?.includedEvaluations ?? DEFAULT_INTERVIEW_SETTINGS.includedEvaluations
    );
    setEvalRechargePriceInput(
      interviewSettings?.rechargePriceAmount ?? DEFAULT_INTERVIEW_SETTINGS.rechargePriceAmount
    );
    setEvaluationsPerRechargeInput(
      interviewSettings?.evaluationsPerRecharge ?? DEFAULT_INTERVIEW_SETTINGS.evaluationsPerRecharge
    );
  }, [interviewSettings]);

  const adminOffersList: OfferItem[] = persistedOffersLoaded ? persistedOffers : offers;

  useEffect(() => {
    if (linkOfferTouchedRef.current) return;
    const picked =
      (selectedLinkOfferId
        ? adminOffersList.find((o) => o.id === selectedLinkOfferId && !o.archived)
        : undefined) || getDefaultCvOffer(adminOffersList);
    if (picked) {
      setSelectedLinkOfferId(picked.id);
      setOfferLabel(picked.title);
      setPriceLabel(formatCurrencyAmount(picked.priceAmount, commerce.primaryCurrency));
    }
  }, [adminOffersList, commerce.primaryCurrency, selectedLinkOfferId]);

  // Verify single admin identity (client + server-side ID token check)
  useEffect(() => {
    let active = true;
    const verify = async () => {
      setCheckingAuth(true);
      if (!user) {
        if (active) {
          setIsVerifiedAdmin(false);
          setCheckingAuth(false);
        }
        return;
      }

      if (!isAdminUser(user)) {
        if (active) {
          setIsVerifiedAdmin(false);
          setCheckingAuth(false);
        }
        return;
      }

      const serverCheck = await verifyAdminWithServer(user);
      if (!active) return;
      setIsVerifiedAdmin(serverCheck.ok && serverCheck.isAdmin);
      if (!serverCheck.ok && serverCheck.error) {
        setAuthError(serverCheck.error);
      }
      setCheckingAuth(false);
    };
    void verify();
    return () => {
      active = false;
    };
  }, [user]);

  // Subscribe to privateLinks, offers, backups & client userCvs when verified admin
  useEffect(() => {
    if (!isVerifiedAdmin) {
      setPrivateLinks([]);
      setClientCvs([]);
      setPersistedOffers([]);
      setPersistedOffersLoaded(false);
      setOfferBackups([]);
      autoSeedOffersRef.current = false;
      return;
    }

    const unsubPersistedOffers = onSnapshot(
      collection(db, 'offers'),
      (snap) => {
        const list: OfferItem[] = snap.docs
          .map((d) =>
            sanitizeOfferRecord({
              ...(d.data() as Omit<OfferItem, 'id'>),
              id: d.id,
            })
          )
          .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
        setPersistedOffers(list);
        setPersistedOffersLoaded(true);
      },
      () => {}
    );

    const unsubOffersMeta = onSnapshot(
      doc(db, 'settings', 'offersMeta'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<OffersMetaDoc>;
          setOffersMeta({
            deletedDefaultIds: Array.isArray(data.deletedDefaultIds)
              ? data.deletedDefaultIds.map((id) => String(id || '')).filter(Boolean)
              : [],
            seededDefaultsOnce: Boolean(data.seededDefaultsOnce),
            updatedAt: data.updatedAt,
          });
        } else {
          setOffersMeta({ deletedDefaultIds: [], seededDefaultsOnce: false });
        }
      },
      () => {}
    );

    const unsubOfferBackups = onSnapshot(
      query(collection(db, 'offerBackups'), orderBy('createdAt', 'desc'), limit(15)),
      (snap) => {
        const rows: OfferBackupDoc[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<OfferBackupDoc, 'id'>),
          id: d.id,
        }));
        setOfferBackups(rows);
      },
      () => {}
    );

    // Non-destructive seeding of missing non-deleted canonical offers (and Pack complet legacy copy update)
    if (!autoSeedOffersRef.current) {
      autoSeedOffersRef.current = true;
      void (async () => {
        try {
          const [metaSnap, existingOffersSnap] = await Promise.all([
            getDoc(doc(db, 'settings', 'offersMeta')),
            getDocs(collection(db, 'offers')),
          ]);
          const metaData = metaSnap.exists() ? (metaSnap.data() as Partial<OffersMetaDoc>) : null;
          const deletedSet = new Set<string>();
          if (Array.isArray(metaData?.deletedDefaultIds)) {
            metaData.deletedDefaultIds.forEach((raw) => {
              getEquivalentOfferIds(String(raw || '')).forEach((eq) => deletedSet.add(eq));
            });
          }
          const existingDocs: OfferItem[] = existingOffersSnap.docs.map((d) => ({
            ...(d.data() as Omit<OfferItem, 'id'>),
            id: d.id,
          }));
          const existingIdSet = new Set(existingDocs.map((o) => o.id));

          // Always ensure Pack complet legacy copy ("2 adaptations incluses") is updated once to "1 adaptation incluse" without altering price/status/other offers
          const legacyFullPackDocs = existingDocs.filter((o) => {
            if (!getEquivalentOfferIds('pack_complet').includes(o.id)) return false;
            const desc = String(o.description || '');
            const feats = Array.isArray(o.features) ? o.features : [];
            return (
              desc.includes('2 adaptations incluses') ||
              feats.some((f) => f.includes('2 adaptations à une offre'))
            );
          });
          if (legacyFullPackDocs.length > 0) {
            await Promise.all(
              legacyFullPackDocs.map((docItem) => {
                const nextDesc = String(docItem.description || '').replace(
                  /2\s+adaptations?\s+incluses?/gi,
                  '1 adaptation incluse'
                );
                const nextFeatures = (Array.isArray(docItem.features) ? docItem.features : []).map(
                  (f) =>
                    f.replace(
                      /2\s+adaptations?\s+à\s+une\s+offre\s+d[’']emploi\s+incluses?/gi,
                      '1 adaptation à une offre d’emploi incluse'
                    )
                );
                return updateDoc(doc(db, 'offers', docItem.id), {
                  description: nextDesc,
                  features: nextFeatures,
                  updatedAt: serverTimestamp(),
                });
              })
            );
          }

          // Clean up any legacy reference-price / mistaken pack/cover-letter/savings-badge fields on simple offers (e.g. "Adaptation")
          const LEGACY_REF_KEYS = [
            'normalPriceAmount',
            'referencePriceAmount',
            'referencePrice',
            'oldPrice',
            'oldPriceAmount',
            'compareAtPrice',
            'prixNormal',
            'prixReference',
            'savingsAmount',
            'economie',
          ] as const;
          const dirtySimpleDocs = existingDocs.filter((docItem) => {
            const raw = docItem as OfferItem & Record<string, unknown>;
            const hasLegacyRef = LEGACY_REF_KEYS.some((k) => k in raw);
            const standaloneAdapt = isStandaloneAdaptationOffer(docItem);
            const isPack = isPackOffer(docItem);
            const resolvedKind = resolveOfferKind(docItem);
            const wrongCoverFlag =
              standaloneAdapt && Boolean(docItem.includeCoverLetter);
            const wrongPackKind =
              !isPack && (docItem.offerKind === 'pack' || docItem.offerKind === 'full_pack');
            const missingAdaptKind = standaloneAdapt && docItem.offerKind !== 'other';
            const badgeText = String(docItem.badgeLabel || '').trim();
            const badgeNorm = badgeText
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase();
            const invalidBadge =
              Boolean(badgeText) && (!isPack || badgeNorm.includes('economis'));
            return (
              hasLegacyRef ||
              wrongCoverFlag ||
              wrongPackKind ||
              missingAdaptKind ||
              invalidBadge ||
              (resolvedKind !== 'pack' &&
                resolvedKind !== 'full_pack' &&
                resolvedKind !== 'cover_letter' &&
                Boolean(docItem.includeCoverLetter))
            );
          });
          if (dirtySimpleDocs.length > 0) {
            await Promise.all(
              dirtySimpleDocs.map((docItem) => {
                const raw = docItem as OfferItem & Record<string, unknown>;
                const resolvedKind = resolveOfferKind(docItem);
                const isPack = isPackOffer(docItem);
                const standaloneAdapt = isStandaloneAdaptationOffer(docItem);
                const patch: Record<string, unknown> = {
                  updatedAt: serverTimestamp(),
                };
                for (const k of LEGACY_REF_KEYS) {
                  if (k in raw) patch[k] = deleteField();
                }
                if (standaloneAdapt) {
                  patch.offerKind = 'other';
                  patch.includeCoverLetter = false;
                  patch.includeInterviewPrep = false;
                  patch.includeAdaptations = true;
                  if ('badgeLabel' in raw) patch.badgeLabel = deleteField();
                } else if (!isPack) {
                  patch.offerKind = resolvedKind;
                  if (resolvedKind !== 'cover_letter') {
                    patch.includeCoverLetter = false;
                  }
                  if ('badgeLabel' in raw) patch.badgeLabel = deleteField();
                } else if (typeof docItem.badgeLabel === 'string') {
                  const badgeNorm = docItem.badgeLabel
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLowerCase();
                  if (!docItem.badgeLabel.trim() || badgeNorm.includes('economis')) {
                    patch.badgeLabel = deleteField();
                  }
                }
                return updateDoc(doc(db, 'offers', docItem.id), patch);
              })
            );
          }

          // After initial seeding, only seed brand-new canonical offers if not existing and never deleted
          const candidateDefaults = metaData?.seededDefaultsOnce
            ? DEFAULT_OFFERS.filter(
                (def) => def.id === 'preparation_entretien' || def.id === 'cv_adaptation'
              )
            : DEFAULT_OFFERS;

          const missingDefaults = candidateDefaults.filter((def) => {
            const equiv = getEquivalentOfferIds(def.id);
            if (equiv.some((id) => existingIdSet.has(id))) return false;
            if (equiv.some((id) => deletedSet.has(id))) return false;
            return true;
          });

          if (missingDefaults.length > 0 && existingDocs.length > 0 && !metaData?.seededDefaultsOnce) {
            const backupId = `bkp_${Date.now()}`;
            await setDoc(doc(db, 'offerBackups', backupId), {
              reason: 'Sauvegarde automatique avant création des offres manquantes',
              offerCount: existingDocs.length,
              offersSnapshot: existingDocs.map((o) => ({
                id: o.id,
                title: String(o.title || ''),
                description: String(o.description || ''),
                priceLabel: String(o.priceLabel || ''),
                priceAmount: Number(o.priceAmount || 0),
                features: Array.isArray(o.features) ? o.features.slice(0, 8) : [],
                active: o.active !== false,
                archived: Boolean(o.archived),
                includeWord: o.includeWord !== false,
                includeCoverLetter: Boolean(o.includeCoverLetter),
                includeInterviewPrep: Boolean(o.includeInterviewPrep),
                includeAdaptations:
                  typeof o.includeAdaptations === 'boolean' ? o.includeAdaptations : false,
                ...(o.badgeLabel ? { badgeLabel: o.badgeLabel } : {}),
                offerKind: o.offerKind || resolveOfferKind(o),
                sortOrder: Number(o.sortOrder || 0),
              })),
              deletedDefaultIds: Array.from(deletedSet).slice(0, 50),
              createdByEmail: user?.email || '',
              createdAt: serverTimestamp(),
            });
          }

          if (missingDefaults.length > 0) {
            await Promise.all(
              missingDefaults.map((o) =>
                setDoc(
                  doc(db, 'offers', o.id),
                  {
                    title: o.title,
                    description: o.description,
                    priceLabel: formatCurrencyAmount(o.priceAmount, commerce.primaryCurrency),
                    priceAmount: o.priceAmount,
                    features: o.features.slice(0, 8),
                    active: true,
                    archived: false,
                    includeWord: o.includeWord,
                    includeCoverLetter: o.includeCoverLetter,
                    includeInterviewPrep: Boolean(o.includeInterviewPrep),
                    includeAdaptations: Boolean(o.includeAdaptations),
                    ...(o.includeEnglishCv ? { includeEnglishCv: true } : {}),
                    ...(o.badgeLabel ? { badgeLabel: o.badgeLabel } : {}),
                    offerKind: o.offerKind || resolveOfferKind(o),
                    sortOrder: o.sortOrder,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  },
                  { merge: true }
                )
              )
            );
          }

          if (!metaData?.seededDefaultsOnce) {
            await setDoc(
              doc(db, 'settings', 'offersMeta'),
              {
                deletedDefaultIds: Array.isArray(metaData?.deletedDefaultIds)
                  ? metaData.deletedDefaultIds.slice(0, 50)
                  : [],
                seededDefaultsOnce: true,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          }
        } catch (err) {
          console.error('[admin-offers-init] Erreur initialisation offres manquantes:', err);
        }
      })();
    }
    const unsubLinks = onSnapshot(
      collection(db, 'privateLinks'),
      (snap) => {
        const rows: PrivateLinkDoc[] = snap.docs
          .map((d) => ({
            ...(d.data() as PrivateLinkDoc),
            token: (d.data() as Partial<PrivateLinkDoc>).token || d.id,
          }))
          .sort((a, b) => (parseTimestampMs(b.createdAt) || 0) - (parseTimestampMs(a.createdAt) || 0));
        setPrivateLinks(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'privateLinks');
      }
    );

    const unsubCvs = onSnapshot(
      collection(db, 'userCvs'),
      (snap) => {
        const rows: UserCvDoc[] = snap.docs
          .map((d) => ({
            ...(d.data() as Omit<UserCvDoc, 'id'>),
            id: d.id,
          }))
          .sort(
            (a, b) =>
              (parseTimestampMs(b.updatedAt) || parseTimestampMs(b.createdAt) || 0) -
              (parseTimestampMs(a.updatedAt) || parseTimestampMs(a.createdAt) || 0)
          );
        setClientCvs(rows);
      },
      () => {}
    );

    const unsubPublicStats = onSnapshot(
      doc(db, 'stats', 'public'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<PublicStatsDoc>;
          const normalized: PublicStatsDoc = {
            startingCvCount:
              typeof data.startingCvCount === 'number'
                ? Math.max(0, Math.floor(data.startingCvCount))
                : 0,
            realCvCount:
              typeof data.realCvCount === 'number'
                ? Math.max(0, Math.floor(data.realCvCount))
                : 0,
            whatsappCommunityUrl:
              typeof data.whatsappCommunityUrl === 'string' ? data.whatsappCommunityUrl : '',
            updatedAt: data.updatedAt,
          };
          setPublicStats(normalized);
          setStartingCvCountInput(normalized.startingCvCount);
          setWhatsappCommunityUrlInput(normalized.whatsappCommunityUrl);
        }
      },
      () => {}
    );

    const qClients = query(collection(db, 'clients'), orderBy('unlockedAt', 'desc'));
    const unsubClients = onSnapshot(
      qClients,
      (snap) => {
        const rows: UnlockedClientDoc[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<UnlockedClientDoc, 'id'>),
          id: d.id,
        }));
        setUnlockedClients(rows);
      },
      () => {}
    );

    const unsubInterviewSessions = onSnapshot(
      collectionGroup(db, 'interviewSessions'),
      (snap) => {
        const rows: InterviewSessionDoc[] = snap.docs
          .map((d) => {
            const raw = d.data() as Partial<InterviewSessionDoc>;
            return {
              ...(raw as InterviewSessionDoc),
              id: d.id,
              userId: raw.userId || d.ref.parent.parent?.id || '',
            };
          })
          .filter((row) => Boolean(row.userId))
          .sort(
            (a, b) =>
              (parseTimestampMs(b.updatedAt) || parseTimestampMs(b.createdAt) || 0) -
              (parseTimestampMs(a.updatedAt) || parseTimestampMs(a.createdAt) || 0)
          );
        setInterviewSessionsList(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'interviewSessions');
      }
    );

    const unsubOrders = onSnapshot(
      collection(db, 'orders'),
      (snap) => {
        const rows: PaymentOrderDoc[] = snap.docs
          .map((d) => ({
            ...(d.data() as Omit<PaymentOrderDoc, 'id'>),
            id: d.id,
          }))
          .sort(
            (a, b) =>
              (parseTimestampMs(b.createdAt) || 0) - (parseTimestampMs(a.createdAt) || 0)
          );
        setAdminOrders(rows);
      },
      () => {}
    );

    const unsubPromos = onSnapshot(
      collection(db, 'promoCodes'),
      (snap) => {
        const rows: PromoCodeDoc[] = snap.docs
          .map((d) => ({
            ...(d.data() as Omit<PromoCodeDoc, 'id'>),
            id: d.id,
            code: (d.data() as Partial<PromoCodeDoc>).code || d.id,
          }))
          .sort(
            (a, b) =>
              (parseTimestampMs(b.createdAt) || 0) - (parseTimestampMs(a.createdAt) || 0)
          );
        setPromoCodesList(rows);
      },
      () => {}
    );

    const unsubLetters = onSnapshot(
      collection(db, 'coverLetters'),
      (snap) => {
        const rows: CoverLetterDoc[] = snap.docs
          .map((d) => ({
            ...(d.data() as Omit<CoverLetterDoc, 'id'>),
            id: d.id,
          }))
          .sort(
            (a, b) =>
              (parseTimestampMs(b.updatedAt) || parseTimestampMs(b.createdAt) || 0) -
              (parseTimestampMs(a.updatedAt) || parseTimestampMs(a.createdAt) || 0)
          );
        setAdminCoverLetters(rows);
      },
      () => {}
    );

    return () => {
      unsubPersistedOffers();
      unsubOffersMeta();
      unsubOfferBackups();
      unsubLinks();
      unsubCvs();
      unsubPublicStats();
      unsubClients();
      unsubInterviewSessions();
      unsubOrders();
      unsubPromos();
      unsubLetters();
    };
  }, [isVerifiedAdmin]);

  // Verify order server seals whenever orders change
  useEffect(() => {
    if (!isVerifiedAdmin || !user || adminOrders.length === 0) {
      setTamperedOrderIds({});
      return;
    }
    const sealedOrders = adminOrders.filter((o) => Boolean(o.serverSeal));
    if (sealedOrders.length === 0) return;
    let cancelled = false;
    const verify = async () => {
      try {
        const token = await user.getIdToken();
        const resp = await fetch('/api/admin/verify-orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            orders: sealedOrders.slice(0, 60).map((o) => ({
              id: o.id,
              offerId: o.offerId,
              normalPriceAmount: o.normalPriceAmount ?? o.appliedPriceAmount ?? 0,
              appliedPriceAmount: o.appliedPriceAmount ?? 0,
              promoCode: o.promoCode || '',
              serverSeal: o.serverSeal,
            })),
          }),
        });
        if (!resp.ok) return;
        const json = (await resp.json()) as {
          verified?: Record<string, boolean>;
        };
        if (!cancelled && json.verified) {
          const flagged: Record<string, boolean> = {};
          Object.entries(json.verified).forEach(([oid, valid]) => {
            if (!valid) flagged[oid] = true;
          });
          setTamperedOrderIds(flagged);
        }
      } catch {
        // Ignore network errors
      }
    };
    void verify();
    return () => {
      cancelled = true;
    };
  }, [isVerifiedAdmin, user, adminOrders]);

  const handleAdminEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthInfo('');
    setAuthLoading(true);
    try {
      if (authMode === 'reset') {
        await sendPasswordResetFr(email);
        setAuthInfo(
          'Un e-mail de réinitialisation a été envoyé si ce compte existe (vérifiez aussi vos spams).'
        );
      } else {
        const signedInUser = await loginWithEmail(email, password);
        if (!isAdminEmail(signedInUser.email)) {
          setAuthError('Accès refusé : ce compte n’est pas l’administrateur autorisé.');
        } else if (!signedInUser.emailVerified) {
          setAuthError(
            'Votre adresse e-mail doit être vérifiée pour accéder à l’administration. Vérifiez votre boîte mail ou connectez-vous avec Google.'
          );
        }
      }
    } catch (err) {
      setAuthError(translateAuthErrorFr(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminGoogleAuth = async () => {
    setAuthError('');
    setAuthInfo('');
    setAuthLoading(true);
    try {
      const res = await signInWithGoogleSmart();
      if (res.redirected) {
        setAuthInfo('Redirection vers Google en cours...');
        return;
      }
      if (res.user && !isAdminEmail(res.user.email)) {
        setAuthError('Accès refusé : ce compte Google n’est pas l’administrateur autorisé.');
      }
    } catch (err) {
      setAuthError(translateAuthErrorFr(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResendAdminVerification = async () => {
    if (!user) return;
    setAuthError('');
    setAuthInfo('');
    setAuthLoading(true);
    try {
      await resendVerificationFr(user);
      setAuthInfo('E-mail de vérification envoyé. Cliquez sur le lien reçu puis rechargez cette page.');
    } catch (err) {
      setAuthError(translateAuthErrorFr(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const effectivePublicBase = resolvePublicAppUrl({
    adminConfiguredUrl: settings.publicAppUrl,
    serverPublicUrl: publicAppUrl,
  });

  const buildPrivateUrl = (token: string) => `${effectivePublicBase}/?cv=${token}`;

  const handleCreatePrivateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim() || (!pdfFile && !wordFile)) {
      setLinkStatusMsg('Indiquez le nom du client et importez au moins un fichier (PDF ou Word).');
      return;
    }

    setCreatingLink(true);
    setLinkStatusMsg('Analyse du CV et conversion automatique PDF / Word...');

    try {
      const token = generateUnguessableToken(32);

      let parsedCv: CvData = {
        ...EMPTY_CV_DATA,
        fullName: clientName.trim(),
        headline: cvTitle.trim() || 'Professionnel(le)',
        fontSize: linkFontSize,
      };
      let layoutMeta: DocxLayoutMeta | undefined;
      let finalPdfFile: File | null = pdfFile;
      let finalWordFile: File | null = wordFile;

      const idToken = user ? await user.getIdToken() : '';

      const mergeParsedCv = (incoming?: Partial<CvData>) => {
        if (!incoming) return;
        parsedCv = {
          fullName: incoming.fullName || clientName.trim(),
          headline: incoming.headline || cvTitle.trim(),
          email: incoming.email || '',
          phone: incoming.phone || '',
          location: incoming.location || '',
          website: incoming.website || '',
          summary: incoming.summary || '',
          experiences: Array.isArray(incoming.experiences) ? incoming.experiences : [],
          education: Array.isArray(incoming.education) ? incoming.education : [],
          skills: Array.isArray(incoming.skills) ? incoming.skills : [],
          ...(Array.isArray(incoming.skillLevels) && incoming.skillLevels.length > 0
            ? { skillLevels: incoming.skillLevels }
            : {}),
          qualities: Array.isArray(incoming.qualities) ? incoming.qualities : [],
          languages: Array.isArray(incoming.languages) ? incoming.languages : [],
          certifications: Array.isArray(incoming.certifications) ? incoming.certifications : [],
          projects: Array.isArray(incoming.projects) ? incoming.projects : [],
          interests: Array.isArray(incoming.interests) ? incoming.interests : [],
          fontSize: linkFontSize,
        };
      };

      const parseCvWithAiFallback = async (file: File) => {
        try {
          const b64 = await fileToBase64(file);
          const res = await fetch('/api/ai/parse-cv', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName: file.name,
              mimeType: file.type,
              base64Data: b64,
            }),
          });
          if (res.ok) {
            const json = await res.json();
            mergeParsedCv(json.cvData);
          }
        } catch {
          // Keep empty parsedCv rather than sample data
        }
      };

      // 1. PDF imported without Word -> automatically generate Word (.docx)
      if (pdfFile && !wordFile) {
        setLinkStatusMsg('Conversion automatique du PDF vers Word (.docx)...');
        const baseName = pdfFile.name.replace(/\.[^.]+$/, '') || 'cv-client';
        try {
          const pdfB64 = await fileToBase64(pdfFile);
          const convRes = await fetch('/api/convert/cv', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({
              sourceFormat: 'pdf',
              targetFormat: 'docx',
              fileName: pdfFile.name,
              mimeType: pdfFile.type || 'application/pdf',
              base64Data: pdfB64,
            }),
          });

          if (convRes.ok) {
            const convJson = await convRes.json();
            if (convJson.cvData) {
              mergeParsedCv(convJson.cvData);
            } else {
              await parseCvWithAiFallback(pdfFile);
            }
            if (convJson.layoutMeta) {
              layoutMeta = convJson.layoutMeta as DocxLayoutMeta;
            }
            if (convJson.convertedBase64) {
              finalWordFile = base64ToFile(
                convJson.convertedBase64,
                convJson.mimeType ||
                  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                convJson.fileName || `${baseName}.docx`
              );
            }
          }
        } catch {
          // Will fall back cleanly below
        }

        if (!finalWordFile) {
          await parseCvWithAiFallback(pdfFile);
          const fallbackLayout = (templates.find((t) => t.id === tplId) || templates[0])?.layout;
          finalWordFile = await buildWordFileFromCv(
            parsedCv,
            accentColor,
            `${baseName}.docx`,
            layoutMeta || layoutToDocxMeta(fallbackLayout, accentColor, parsedCv)
          );
        }
      } else if (wordFile && !pdfFile) {
        // 2. Word imported without PDF -> automatically generate PDF (.pdf)
        setLinkStatusMsg('Conversion automatique du fichier Word vers PDF...');
        const baseName = wordFile.name.replace(/\.[^.]+$/, '') || 'cv-client';
        const isLegacyDoc = wordFile.name.toLowerCase().endsWith('.doc');

        try {
          const wordB64 = await fileToBase64(wordFile);
          const convRes = await fetch('/api/convert/cv', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({
              sourceFormat: isLegacyDoc ? 'doc' : 'docx',
              targetFormat: 'pdf',
              fileName: wordFile.name,
              mimeType:
                wordFile.type ||
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              base64Data: wordB64,
            }),
          });

          if (convRes.ok) {
            const convJson = await convRes.json();
            if (convJson.cvData) {
              mergeParsedCv(convJson.cvData);
            }
            if (convJson.convertedBase64) {
              finalPdfFile = base64ToFile(
                convJson.convertedBase64,
                'application/pdf',
                convJson.fileName || `${baseName}.pdf`
              );
            }
          }
        } catch {
          // Proceed with browser docx-preview conversion
        }

        if (!finalPdfFile) {
          finalPdfFile = await convertDocxFileToPdfFile(wordFile);
        }

        if (!finalPdfFile) {
          if (parsedCv.experiences.length === 0) {
            await parseCvWithAiFallback(wordFile);
          }
          setOffscreenPdfCv(parsedCv);
          await new Promise((r) => setTimeout(r, 120));
          if (offscreenPdfRef.current) {
            finalPdfFile = await renderCvElementToPdfFile(
              offscreenPdfRef.current,
              `${baseName}.pdf`
            );
          }
          setOffscreenPdfCv(null);
        }
      } else {
        const fileForAi = pdfFile || wordFile;
        if (fileForAi) {
          await parseCvWithAiFallback(fileForAi);
        }
      }

      setLinkStatusMsg('Enregistrement sécurisé des fichiers PDF et Word...');

      const parsedExpiryMs = expiresAtInput ? Date.parse(expiresAtInput) : NaN;
      const expiresAtVal = Number.isFinite(parsedExpiryMs)
        ? Timestamp.fromDate(new Date(parsedExpiryMs))
        : null;

      // Create main privateLinks/{token} document
      const fallbackLinkOffer =
        (selectedLinkOfferId ? offers.find((o) => o.id === selectedLinkOfferId) : undefined) ||
        getDefaultCvOffer(offers);
      await setDoc(doc(db, 'privateLinks', token), {
        token,
        clientName: clientName.trim(),
        title: cvTitle.trim() || `CV — ${clientName.trim()}`,
        status: 'locked',
        templateId: tplId,
        accentColor,
        fontSize: linkFontSize,
        ...(selectedLinkOfferId ? { offerId: selectedLinkOfferId } : {}),
        offerLabel: offerLabel.trim() || fallbackLinkOffer?.title || 'CV seul',
        priceLabel:
          priceLabel.trim() ||
          formatCurrencyAmount(fallbackLinkOffer?.priceAmount ?? 0, commerce.primaryCurrency),
        cvData: sanitizeCvForFirestore({ ...parsedCv, fontSize: linkFontSize }),
        hasPdfFile: Boolean(finalPdfFile),
        hasWordFile: Boolean(finalWordFile),
        pdfFileName: finalPdfFile?.name || '',
        wordFileName: finalWordFile?.name || '',
        adaptationsRemaining:
          fallbackLinkOffer &&
          (isFullPackOffer(fallbackLinkOffer) || isCvAdaptationOffer(fallbackLinkOffer))
            ? 1
            : Math.max(0, Math.round(adaptationSettings?.includedAdaptations ?? 2)),
        rechargesUsed: 0,
        unlimitedAdaptations: false,
        rechargeRequested: false,
        revoked: false,
        expiresAt: expiresAtVal,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Store protected PDF & Word files behind status == 'unlocked'
      if (finalPdfFile) {
        const storageUrl = await tryUploadToFirebaseStorage(
          `private-cvs/${token}/${finalPdfFile.name}`,
          finalPdfFile
        );
        const b64 = !storageUrl ? await fileToBase64(finalPdfFile) : '';
        await setDoc(doc(db, 'privateLinks', token, 'unlockedFiles', 'pdf'), {
          fileType: 'pdf',
          fileName: finalPdfFile.name,
          mimeType: finalPdfFile.type || 'application/pdf',
          ...(storageUrl ? { storageUrl } : {}),
          ...(b64 && b64.length <= 700000 ? { base64Data: b64 } : {}),
          updatedAt: serverTimestamp(),
        });
      }

      if (finalWordFile) {
        const storageUrl = await tryUploadToFirebaseStorage(
          `private-cvs/${token}/${finalWordFile.name}`,
          finalWordFile
        );
        const b64 = !storageUrl ? await fileToBase64(finalWordFile) : '';
        await setDoc(doc(db, 'privateLinks', token, 'unlockedFiles', 'word'), {
          fileType: 'word',
          fileName: finalWordFile.name,
          mimeType:
            finalWordFile.type ||
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          ...(storageUrl ? { storageUrl } : {}),
          ...(b64 && b64.length <= 700000 ? { base64Data: b64 } : {}),
          updatedAt: serverTimestamp(),
        });
      }

      setClientName('');
      setCvTitle('');
      setPdfFile(null);
      setWordFile(null);
      setExpiresAtInput('');
      setLinkFontSize(12);
      setLinkStatusMsg('Lien privé généré avec versions PDF et Word prêtes.');
      setTimeout(() => setLinkStatusMsg(''), 4000);
    } catch (err) {
      setOffscreenPdfCv(null);
      handleFirestoreError(err, OperationType.WRITE, 'privateLinks');
    } finally {
      setCreatingLink(false);
    }
  };

  const resolveTemplateDisplayName = (templateId: string): string => {
    const found = templates.find((t) => t.id === templateId);
    return (found?.name || templateId || 'Modèle Elite CV').slice(0, 100);
  };

  const resolveOfferForUnlock = (offerId?: string, label?: string): OfferItem | undefined => {
    const allPool = [...adminOffersList, ...DEFAULT_OFFERS];
    if (offerId) {
      const byId = findOfferByIdOrAlias(allPool, offerId);
      if (byId) return byId;
    }
    const clean = (label || '').trim().toLowerCase();
    if (clean) {
      const exact = allPool.find((o) => o.title.trim().toLowerCase() === clean);
      if (exact) return exact;
      if (clean.includes('complet')) {
        return allPool.find((o) => isFullPackOffer(o));
      }
      if (clean.includes('pack')) {
        return (
          allPool.find((o) => isPackWithCoverLetter(o) && !isFullPackOffer(o)) ||
          allPool.find((o) => isPackWithCoverLetter(o))
        );
      }
      if (clean.includes('cv') && clean.includes('adaptation') && !clean.includes('lettre')) {
        return allPool.find((o) => isCvAdaptationOffer(o));
      }
    }
    return undefined;
  };

  const unlockCvAtomically = async (params: {
    sourceType: 'privateLink' | 'userCv';
    sourceId: string;
    clientName: string;
    clientEmail: string;
    templateId: string;
    offerId?: string;
    offerLabel?: string;
    userId?: string;
  }) => {
    const colName = params.sourceType === 'privateLink' ? 'privateLinks' : 'userCvs';
    const prefix = params.sourceType === 'privateLink' ? 'pl_' : 'ucv_';
    const clientDocId = `${prefix}${params.sourceId}`.slice(0, 128);
    const safeName = (params.clientName || 'Client').trim().slice(0, 140) || 'Client';
    const safeEmail = (params.clientEmail || '').trim().slice(0, 180);
    const safeTemplateId = params.templateId || 'tpl-01';
    const safeTemplateName = resolveTemplateDisplayName(safeTemplateId);

    const targetRef = doc(db, colName, params.sourceId);
    const clientRef = doc(db, 'clients', clientDocId);
    const statsRef = doc(db, 'stats', 'public');

    let unlockedFullPack = false;
    let resolvedOwnerUid = params.userId || '';

    await runTransaction(db, async (tx) => {
      const [targetSnap, clientSnap, statsSnap] = await Promise.all([
        tx.get(targetRef),
        tx.get(clientRef),
        tx.get(statsRef),
      ]);

      const targetData = targetSnap.exists() ? (targetSnap.data() as Record<string, unknown>) : {};
      const alreadyCounted =
        Boolean(targetData?.countedInStats) || clientSnap.exists();

      const effectiveOfferId =
        params.offerId || (typeof targetData?.offerId === 'string' ? targetData.offerId : '');
      const effectiveOfferLabel =
        params.offerLabel ||
        (typeof targetData?.offerLabel === 'string' ? targetData.offerLabel : '');
      const matchedOffer = resolveOfferForUnlock(effectiveOfferId, effectiveOfferLabel);
      const cleanLabelLower = effectiveOfferLabel.toLowerCase();

      const unlockCoverLetter =
        Boolean(matchedOffer && isPackWithCoverLetter(matchedOffer)) ||
        cleanLabelLower.includes('pack');
      const unlockInterview =
        Boolean(matchedOffer && isFullPackOffer(matchedOffer)) ||
        cleanLabelLower.includes('complet');
      const unlockEnglishCv =
        Boolean(
          matchedOffer &&
            (resolveOfferKind(matchedOffer) === 'english_cv' || matchedOffer.includeEnglishCv)
        ) || cleanLabelLower.includes('anglais');
      const isSingleAdaptationCv =
        Boolean(matchedOffer && isCvAdaptationOffer(matchedOffer)) ||
        (cleanLabelLower.includes('cv') &&
          cleanLabelLower.includes('adaptation') &&
          !cleanLabelLower.includes('lettre'));
      const singleAdaptationOnly = unlockInterview || isSingleAdaptationCv;
      unlockedFullPack = unlockInterview;

      if (!resolvedOwnerUid) {
        resolvedOwnerUid =
          typeof targetData?.userId === 'string'
            ? targetData.userId
            : typeof targetData?.ownerUid === 'string'
            ? targetData.ownerUid
            : '';
      }

      const includedAdaptCount = singleAdaptationOnly
        ? 1
        : Math.max(
            0,
            Math.round(
              adaptationSettings?.includedAdaptations ??
                DEFAULT_ADAPTATION_SETTINGS.includedAdaptations
            )
          );
      const currentAdaptRemaining =
        typeof targetData?.adaptationsRemaining === 'number'
          ? targetData.adaptationsRemaining
          : includedAdaptCount;
      const shouldEnsureAdaptations = matchedOffer ? matchedOffer.includeAdaptations !== false : true;
      const wasAlreadyUnlocked = targetData?.status === 'unlocked';
      const hasRechargesOrUnlimited =
        Boolean(targetData?.unlimitedAdaptations) ||
        (typeof targetData?.rechargesUsed === 'number' && targetData.rechargesUsed > 0);
      const nextAdaptationsRemaining =
        singleAdaptationOnly && !wasAlreadyUnlocked && !hasRechargesOrUnlimited
          ? 1
          : Math.max(currentAdaptRemaining, includedAdaptCount);

      tx.update(targetRef, {
        status: 'unlocked',
        countedInStats: true,
        ...(effectiveOfferId ? { offerId: effectiveOfferId } : {}),
        ...(shouldEnsureAdaptations
          ? { adaptationsRemaining: nextAdaptationsRemaining }
          : {}),
        ...(unlockCoverLetter ? { includedCoverLetterUnlocked: true } : {}),
        ...(unlockInterview ? { interviewUnlocked: true } : {}),
        ...(unlockEnglishCv ? { englishCvUnlocked: true } : {}),
        updatedAt: serverTimestamp(),
      });

      if (!alreadyCounted) {
        tx.set(clientRef, {
          sourceType: params.sourceType,
          sourceId: params.sourceId.slice(0, 128),
          clientName: safeName,
          clientEmail: safeEmail,
          templateId: safeTemplateId.slice(0, 64),
          templateName: safeTemplateName,
          unlockedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const prevStart = statsSnap.exists()
          ? Math.max(0, Math.floor(Number(statsSnap.data()?.startingCvCount) || 0))
          : 0;
        const prevReal = statsSnap.exists()
          ? Math.max(0, Math.floor(Number(statsSnap.data()?.realCvCount) || 0))
          : 0;
        const prevUrl =
          statsSnap.exists() && typeof statsSnap.data()?.whatsappCommunityUrl === 'string'
            ? statsSnap.data().whatsappCommunityUrl
            : '';

        tx.set(statsRef, {
          startingCvCount: prevStart,
          realCvCount: prevReal + 1,
          whatsappCommunityUrl: prevUrl,
          updatedAt: serverTimestamp(),
        });
      }
    });

    // When Pack complet is unlocked, also guarantee included interview evaluations on linked interview sessions
    if (unlockedFullPack) {
      const targetEvalQuota = Math.max(
        1,
        Math.round(
          interviewSettings?.includedEvaluations ??
            DEFAULT_INTERVIEW_SETTINGS.includedEvaluations
        )
      );
      const matchingSessions = interviewSessionsList.filter(
        (sess) =>
          sess.cvId === params.sourceId ||
          (resolvedOwnerUid && sess.userId === resolvedOwnerUid && !sess.cvId)
      );
      await Promise.all(
        matchingSessions.map(async (sess) => {
          const curRemaining =
            typeof sess.evaluationsRemaining === 'number' ? sess.evaluationsRemaining : 0;
          if (!sess.unlimitedEvaluations && curRemaining < targetEvalQuota && sess.userId) {
            await updateDoc(doc(db, 'users', sess.userId, 'interviewSessions', sess.id), {
              evaluationsRemaining: targetEvalQuota,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        })
      );
    }
  };

  const handleToggleLock = async (link: PrivateLinkDoc) => {
    const nextStatus = link.status === 'unlocked' ? 'locked' : 'unlocked';
    try {
      if (nextStatus === 'unlocked') {
        await unlockCvAtomically({
          sourceType: 'privateLink',
          sourceId: link.token,
          clientName: link.clientName || link.cvData?.fullName || link.title || 'Client',
          clientEmail: link.cvData?.email || '',
          templateId: link.templateId,
          offerId: link.offerId,
          offerLabel: link.offerLabel,
          userId: link.ownerUid,
        });
      } else {
        await updateDoc(doc(db, 'privateLinks', link.token), {
          status: 'locked',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `privateLinks/${link.token}`);
    }
  };

  const handleRevokeLink = async (link: PrivateLinkDoc) => {
    setLinkBusyToken(link.token);
    try {
      await updateDoc(doc(db, 'privateLinks', link.token), {
        revoked: true,
        revokedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setLinkActionNotice(`Lien de ${link.clientName} révoqué.`);
      setTimeout(() => setLinkActionNotice(''), 3500);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `privateLinks/${link.token}`);
    } finally {
      setLinkBusyToken(null);
    }
  };

  const handleRegenerateLink = async (link: PrivateLinkDoc) => {
    setLinkBusyToken(link.token);
    try {
      const newToken = generateUnguessableToken(32);
      const draftExpiry = expiryDrafts[link.token];
      let nextExpiresAt: Timestamp | null = null;
      if (draftExpiry) {
        const ms = Date.parse(draftExpiry);
        if (Number.isFinite(ms)) nextExpiresAt = Timestamp.fromDate(new Date(ms));
      } else {
        const existingMs = parseTimestampMs(link.expiresAt);
        if (existingMs !== null && existingMs > Date.now()) {
          nextExpiresAt = Timestamp.fromDate(new Date(existingMs));
        }
      }

      await setDoc(doc(db, 'privateLinks', newToken), {
        token: newToken,
        clientName: link.clientName,
        title: link.title,
        status: link.status,
        templateId: link.templateId,
        accentColor: link.accentColor,
        fontSize: normalizeCvFontSize(link.fontSize ?? link.cvData?.fontSize, link.cvData),
        offerLabel: link.offerLabel || 'CV Professionnel',
        priceLabel: link.priceLabel || '',
        cvData: sanitizeCvForFirestore({
          ...(link.cvData || EMPTY_CV_DATA),
          fontSize: normalizeCvFontSize(link.fontSize ?? link.cvData?.fontSize, link.cvData),
        }),
        ...(link.coverLetter ? { coverLetter: link.coverLetter } : {}),
        hasPdfFile: Boolean(link.hasPdfFile),
        hasWordFile: Boolean(link.hasWordFile),
        pdfFileName: link.pdfFileName || '',
        wordFileName: link.wordFileName || '',
        ...(link.ownerUid ? { ownerUid: link.ownerUid } : {}),
        adaptationsRemaining:
          typeof link.adaptationsRemaining === 'number'
            ? link.adaptationsRemaining
            : Math.max(0, Math.round(adaptationSettings?.includedAdaptations ?? 2)),
        rechargesUsed: typeof link.rechargesUsed === 'number' ? link.rechargesUsed : 0,
        unlimitedAdaptations: Boolean(link.unlimitedAdaptations),
        rechargeRequested: Boolean(link.rechargeRequested),
        revoked: false,
        expiresAt: nextExpiresAt,
        replacedFromToken: link.token,
        countedInStats: Boolean(link.countedInStats) || link.status === 'unlocked',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (link.hasPdfFile) {
        const pdfSnap = await getDoc(
          doc(db, 'privateLinks', link.token, 'unlockedFiles', 'pdf')
        ).catch(() => null);
        if (pdfSnap && pdfSnap.exists()) {
          const pdfData = pdfSnap.data() as Record<string, unknown>;
          await setDoc(doc(db, 'privateLinks', newToken, 'unlockedFiles', 'pdf'), {
            fileType: 'pdf',
            fileName: String(pdfData.fileName || link.pdfFileName || 'cv.pdf'),
            mimeType: String(pdfData.mimeType || 'application/pdf'),
            ...(pdfData.storageUrl ? { storageUrl: String(pdfData.storageUrl) } : {}),
            ...(pdfData.base64Data ? { base64Data: String(pdfData.base64Data) } : {}),
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (link.hasWordFile) {
        const wordSnap = await getDoc(
          doc(db, 'privateLinks', link.token, 'unlockedFiles', 'word')
        ).catch(() => null);
        if (wordSnap && wordSnap.exists()) {
          const wordData = wordSnap.data() as Record<string, unknown>;
          await setDoc(doc(db, 'privateLinks', newToken, 'unlockedFiles', 'word'), {
            fileType: 'word',
            fileName: String(wordData.fileName || link.wordFileName || 'cv.docx'),
            mimeType: String(
              wordData.mimeType ||
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            ),
            ...(wordData.storageUrl ? { storageUrl: String(wordData.storageUrl) } : {}),
            ...(wordData.base64Data ? { base64Data: String(wordData.base64Data) } : {}),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await updateDoc(doc(db, 'privateLinks', link.token), {
        revoked: true,
        revokedAt: serverTimestamp(),
        replacedByToken: newToken,
        updatedAt: serverTimestamp(),
      });

      const nextUrl = buildPrivateUrl(newToken);
      try {
        await navigator.clipboard.writeText(nextUrl);
      } catch {
        // Ignore clipboard errors in restricted browsers
      }
      setCopiedToken(newToken);
      setTimeout(() => setCopiedToken(null), 2500);
      setLinkActionNotice(
        `Nouveau lien généré et copié pour ${link.clientName}. L’ancien lien est révoqué.`
      );
      setTimeout(() => setLinkActionNotice(''), 5000);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'privateLinks');
    } finally {
      setLinkBusyToken(null);
    }
  };

  const handleUpdateLinkExpiry = async (link: PrivateLinkDoc, rawDatetimeLocal: string) => {
    setLinkBusyToken(link.token);
    try {
      const parsedMs = rawDatetimeLocal ? Date.parse(rawDatetimeLocal) : NaN;
      const nextExpiresAt = Number.isFinite(parsedMs)
        ? Timestamp.fromDate(new Date(parsedMs))
        : null;
      await updateDoc(doc(db, 'privateLinks', link.token), {
        expiresAt: nextExpiresAt,
        updatedAt: serverTimestamp(),
      });
      setExpiryDrafts((prev) => ({
        ...prev,
        [link.token]: rawDatetimeLocal,
      }));
      setLinkActionNotice(
        nextExpiresAt
          ? `Expiration mise à jour pour ${link.clientName}.`
          : `Lien de ${link.clientName} défini comme permanent (aucune expiration).`
      );
      setTimeout(() => setLinkActionNotice(''), 3500);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `privateLinks/${link.token}`);
    } finally {
      setLinkBusyToken(null);
    }
  };

  const handleToggleUserCvLock = async (cvDoc: UserCvDoc) => {
    const nextStatus = cvDoc.status === 'unlocked' ? 'locked' : 'unlocked';
    try {
      if (nextStatus === 'unlocked') {
        await unlockCvAtomically({
          sourceType: 'userCv',
          sourceId: cvDoc.id,
          clientName: cvDoc.cvData?.fullName || cvDoc.title || 'Client',
          clientEmail: cvDoc.cvData?.email || cvDoc.userEmail || '',
          templateId: cvDoc.templateId,
          offerId: cvDoc.offerId,
          userId: cvDoc.userId,
        });
      } else {
        await updateDoc(doc(db, 'userCvs', cvDoc.id), {
          status: 'locked',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `userCvs/${cvDoc.id}`);
    }
  };

  const handleSavePublicStats = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublicStatsSavedMsg('');
    setPublicStatsErrorMsg('');

    const rawUrl = whatsappCommunityUrlInput.trim();
    const cleanedUrl = rawUrl ? sanitizeCommunityUrl(rawUrl) : '';
    if (rawUrl && !cleanedUrl) {
      setPublicStatsErrorMsg(
        'Le lien WhatsApp doit commencer par https:// (ex : https://chat.whatsapp.com/...).'
      );
      return;
    }

    const nextStarting = Math.max(
      0,
      Math.min(10000000, Math.floor(Number(startingCvCountInput) || 0))
    );

    setSavingPublicStats(true);
    try {
      const statsRef = doc(db, 'stats', 'public');
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(statsRef);
        const currentReal = snap.exists()
          ? Math.max(0, Math.floor(Number(snap.data()?.realCvCount) || 0))
          : 0;
        tx.set(
          statsRef,
          {
            startingCvCount: nextStarting,
            realCvCount: currentReal,
            whatsappCommunityUrl: cleanedUrl.slice(0, 500),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      });
      setPublicStatsSavedMsg('Compteur et lien communauté enregistrés.');
      setTimeout(() => setPublicStatsSavedMsg(''), 3000);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'stats/public');
    } finally {
      setSavingPublicStats(false);
    }
  };

  const handleSyncLegacyUnlockedClients = async () => {
    setSyncingLegacyClients(true);
    try {
      const uncountedLinks = privateLinks.filter(
        (l) => l.status === 'unlocked' && !l.countedInStats
      );
      const uncountedUserCvs = clientCvs.filter(
        (c) => c.status === 'unlocked' && !c.countedInStats
      );
      for (const link of uncountedLinks) {
        await unlockCvAtomically({
          sourceType: 'privateLink',
          sourceId: link.token,
          clientName: link.clientName || link.cvData?.fullName || link.title || 'Client',
          clientEmail: link.cvData?.email || '',
          templateId: link.templateId,
        });
      }
      for (const cvDoc of uncountedUserCvs) {
        await unlockCvAtomically({
          sourceType: 'userCv',
          sourceId: cvDoc.id,
          clientName: cvDoc.cvData?.fullName || cvDoc.title || 'Client',
          clientEmail: cvDoc.cvData?.email || cvDoc.userEmail || '',
          templateId: cvDoc.templateId,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'clients');
    } finally {
      setSyncingLegacyClients(false);
    }
  };

  const handleDeleteLink = async (token: string) => {
    try {
      await deleteDoc(doc(db, 'privateLinks', token));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `privateLinks/${token}`);
    }
  };

  const buildOfferSnapshotItem = (rawOffer: OfferItem): OfferBackupSnapshotItem => {
    const o = sanitizeOfferRecord(rawOffer);
    return {
      id: o.id,
      title: String(o.title || ''),
      description: String(o.description || ''),
      priceLabel: String(
        o.priceLabel || formatCurrencyAmount(Number(o.priceAmount || 0), commerce.primaryCurrency)
      ),
      priceAmount: Math.max(0, Number(o.priceAmount || 0)),
      features: Array.isArray(o.features) ? o.features.slice(0, 8) : [],
      active: o.active !== false,
      archived: Boolean(o.archived),
      includeWord: o.includeWord !== false,
      includeCoverLetter: Boolean(o.includeCoverLetter),
      includeInterviewPrep: Boolean(o.includeInterviewPrep),
      includeAdaptations:
        typeof o.includeAdaptations === 'boolean' ? o.includeAdaptations : false,
      includeEnglishCv: Boolean(o.includeEnglishCv) || resolveOfferKind(o) === 'english_cv',
      ...(o.badgeLabel && o.badgeLabel.trim() ? { badgeLabel: o.badgeLabel.trim() } : {}),
      offerKind: o.offerKind || resolveOfferKind(o),
      sortOrder: Number(o.sortOrder || 0),
    };
  };

  const createOffersBackupSnapshot = async (reason: string) => {
    const [existingSnap, metaSnap] = await Promise.all([
      getDocs(collection(db, 'offers')),
      getDoc(doc(db, 'settings', 'offersMeta')),
    ]);
    const currentDocs: OfferItem[] = existingSnap.docs
      .map((d) => ({
        ...(d.data() as Omit<OfferItem, 'id'>),
        id: d.id,
      }))
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    const metaData = metaSnap.exists() ? (metaSnap.data() as Partial<OffersMetaDoc>) : null;
    const deletedIds = Array.isArray(metaData?.deletedDefaultIds)
      ? metaData.deletedDefaultIds.map((x) => String(x || '')).filter(Boolean).slice(0, 50)
      : [];
    const backupId = `bkp_${Date.now()}`;
    await setDoc(doc(db, 'offerBackups', backupId), {
      reason: reason.slice(0, 180),
      offerCount: currentDocs.length,
      offersSnapshot: currentDocs.map(buildOfferSnapshotItem),
      deletedDefaultIds: deletedIds,
      createdByEmail: user?.email || '',
      createdAt: serverTimestamp(),
    });
    return { backupId, currentDocs, deletedIds };
  };

  const buildStableCustomOfferId = (title: string, existingIds: Set<string>): string => {
    const slug = title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 42);
    const base = slug || `offre_${Date.now()}`;
    if (!existingIds.has(base)) return base;
    return `${base}_${Date.now().toString(36)}`.slice(0, 64);
  };

  const showOfferNotice = (msg: string) => {
    setOfferErrorMsg('');
    setOfferNotice(msg);
    setTimeout(() => setOfferNotice(''), 4000);
  };

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerTitle.trim()) return;
    setSavingOffer(true);
    setOfferErrorMsg('');
    try {
      const existingIds = new Set(adminOffersList.map((o) => o.id));
      const id = editingOfferId || buildStableCustomOfferId(offerTitle.trim(), existingIds);
      const numAmount = Math.max(0, Number(offerPriceAmount) || 0);
      const formattedLabel = formatCurrencyAmount(numAmount, commerce.primaryCurrency);
      const cleanedTitle = offerTitle.trim().slice(0, 100);
      const draftCheckOffer: OfferItem = {
        id,
        title: cleanedTitle,
        description: offerDesc.trim().slice(0, 300),
        priceLabel: formattedLabel,
        priceAmount: numAmount,
        features: [],
        active: true,
        includeWord: offerIncludeWord,
        includeCoverLetter: offerIncludeLetter || offerKindInput === 'cover_letter' || offerKindInput === 'pack' || offerKindInput === 'full_pack',
        includeInterviewPrep: offerIncludeInterview || offerKindInput === 'full_pack',
        includeAdaptations: offerIncludeAdaptations || offerKindInput === 'cv' || offerKindInput === 'pack' || offerKindInput === 'full_pack',
        includeEnglishCv: offerIncludeEnglishCv || offerKindInput === 'english_cv',
        offerKind: offerKindInput,
        sortOrder: 0,
      };
      const effectiveKind = resolveOfferKind(draftCheckOffer);
      const effectiveIsPack = isPackOffer({ ...draftCheckOffer, offerKind: effectiveKind });
      const effectiveIncludeCoverLetter =
        effectiveKind === 'cover_letter' || effectiveIsPack
          ? offerIncludeLetter || effectiveKind === 'cover_letter' || effectiveIsPack
          : false;
      const cleanedFeatures = offerFeatures
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8);
      const rawBadge = offerBadgeLabel.trim().slice(0, 40);
      const rawBadgeNorm = rawBadge
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      const cleanedBadge =
        effectiveIsPack && rawBadge && !rawBadgeNorm.includes('economis') ? rawBadge : '';

      if (editingOfferId) {
        const ref = doc(db, 'offers', id);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          // Targeted single-document partial update: never touches other offers, never alters ID/active/archived/createdAt
          await updateDoc(ref, {
            title: cleanedTitle,
            description: offerDesc.trim().slice(0, 300),
            priceLabel: formattedLabel,
            priceAmount: numAmount,
            features: cleanedFeatures,
            includeWord: offerIncludeWord,
            includeCoverLetter: effectiveIncludeCoverLetter,
            includeInterviewPrep: offerIncludeInterview || effectiveKind === 'full_pack',
            includeAdaptations:
              offerIncludeAdaptations ||
              effectiveKind === 'cv' ||
              effectiveIsPack ||
              isStandaloneAdaptationOffer(draftCheckOffer),
            includeEnglishCv: offerIncludeEnglishCv || effectiveKind === 'english_cv',
            badgeLabel: cleanedBadge ? cleanedBadge : deleteField(),
            offerKind: effectiveKind,
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingOffer = adminOffersList.find((o) => o.id === id);
          await setDoc(
            ref,
            {
              title: cleanedTitle,
              description: offerDesc.trim().slice(0, 300),
              priceLabel: formattedLabel,
              priceAmount: numAmount,
              features: cleanedFeatures,
              active: existingOffer ? existingOffer.active !== false : true,
              archived: Boolean(existingOffer?.archived),
              includeWord: offerIncludeWord,
              includeCoverLetter: effectiveIncludeCoverLetter,
              includeInterviewPrep: offerIncludeInterview || effectiveKind === 'full_pack',
              includeAdaptations:
                offerIncludeAdaptations ||
                effectiveKind === 'cv' ||
                effectiveIsPack ||
                isStandaloneAdaptationOffer(draftCheckOffer),
              includeEnglishCv: offerIncludeEnglishCv || effectiveKind === 'english_cv',
              ...(cleanedBadge ? { badgeLabel: cleanedBadge } : {}),
              offerKind: effectiveKind,
              sortOrder: existingOffer?.sortOrder || adminOffersList.length + 1,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
        showOfferNotice(`Offre « ${cleanedTitle} » mise à jour (ID ${id} conservé).`);
      } else {
        const maxSort = adminOffersList.reduce(
          (acc, o) => Math.max(acc, Number(o.sortOrder || 0)),
          0
        );
        await setDoc(
          doc(db, 'offers', id),
          {
            title: cleanedTitle,
            description: offerDesc.trim().slice(0, 300),
            priceLabel: formattedLabel,
            priceAmount: numAmount,
            features: cleanedFeatures,
            active: true,
            archived: false,
            includeWord: offerIncludeWord,
            includeCoverLetter: effectiveIncludeCoverLetter,
            includeInterviewPrep: offerIncludeInterview || effectiveKind === 'full_pack',
            includeAdaptations:
              offerIncludeAdaptations ||
              effectiveKind === 'cv' ||
              effectiveIsPack ||
              isStandaloneAdaptationOffer(draftCheckOffer),
            includeEnglishCv: offerIncludeEnglishCv || effectiveKind === 'english_cv',
            ...(cleanedBadge ? { badgeLabel: cleanedBadge } : {}),
            offerKind: effectiveKind,
            sortOrder: Math.min(1000, maxSort + 1),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        showOfferNotice(`Nouvelle offre « ${cleanedTitle} » ajoutée (ID ${id}).`);
      }

      setEditingOfferId(null);
      setOfferTitle('');
      setOfferDesc('');
      setOfferPriceAmount(getDefaultCvOffer(adminOffersList)?.priceAmount ?? 0);
      setOfferKindInput('cv');
      setOfferFeatures('');
      setOfferIncludeWord(true);
      setOfferIncludeLetter(false);
      setOfferIncludeInterview(false);
      setOfferIncludeAdaptations(true);
      setOfferIncludeEnglishCv(false);
      setOfferBadgeLabel('');
    } catch (err) {
      setOfferErrorMsg('Impossible d’enregistrer cette offre. Vérifiez vos droits administrateur.');
      handleFirestoreError(err, OperationType.WRITE, 'offers');
    } finally {
      setSavingOffer(false);
    }
  };

  const handleRecoverMissingDefaultOffers = async () => {
    setResettingOffers(true);
    setOfferErrorMsg('');
    try {
      const { currentDocs, deletedIds } = await createOffersBackupSnapshot(
        'Sauvegarde automatique avant récupération des offres manquantes'
      );
      const missingDefaults = getMissingDefaultOffersForRecovery(currentDocs, DEFAULT_OFFERS);
      if (missingDefaults.length === 0) {
        showOfferNotice('Toutes les offres par défaut sont déjà présentes (aucune offre existante modifiée).');
        return;
      }

      await Promise.all(
        missingDefaults.map((o) =>
          setDoc(
            doc(db, 'offers', o.id),
            {
              title: o.title,
              description: o.description,
              priceLabel: formatCurrencyAmount(o.priceAmount, commerce.primaryCurrency),
              priceAmount: o.priceAmount,
              features: o.features.slice(0, 8),
              active: true,
              archived: false,
              includeWord: o.includeWord,
              includeCoverLetter: o.includeCoverLetter,
              includeInterviewPrep: Boolean(o.includeInterviewPrep),
              includeAdaptations: Boolean(o.includeAdaptations),
              includeEnglishCv: Boolean(o.includeEnglishCv) || resolveOfferKind(o) === 'english_cv',
              ...(o.badgeLabel ? { badgeLabel: o.badgeLabel } : {}),
              offerKind: o.offerKind || resolveOfferKind(o),
              sortOrder: o.sortOrder,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          )
        )
      );

      const restoredEquivSet = new Set<string>();
      missingDefaults.forEach((o) => {
        getEquivalentOfferIds(o.id).forEach((eq) => restoredEquivSet.add(eq));
      });
      const remainingDeleted = deletedIds.filter((id) => !restoredEquivSet.has(id));
      await setDoc(
        doc(db, 'settings', 'offersMeta'),
        {
          deletedDefaultIds: remainingDeleted.slice(0, 50),
          seededDefaultsOnce: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      showOfferNotice(
        `${missingDefaults.length} offre(s) manquante(s) recréée(s). Vos offres existantes n’ont pas été modifiées.`
      );
    } catch (err) {
      setOfferErrorMsg('Impossible de recréer les offres manquantes.');
      handleFirestoreError(err, OperationType.WRITE, 'offers');
    } finally {
      setResettingOffers(false);
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!pendingRestoreBackup) return;
    const backupToRestore = pendingRestoreBackup;
    setRestoringBackup(true);
    setOfferErrorMsg('');
    try {
      const { currentDocs } = await createOffersBackupSnapshot(
        `Sauvegarde automatique avant restauration (${backupToRestore.reason})`
      );
      const snapshotList = Array.isArray(backupToRestore.offersSnapshot)
        ? backupToRestore.offersSnapshot
        : [];
      const snapshotIds = new Set(snapshotList.map((o) => o.id));

      // Remove offers added after this backup snapshot so the backup state is faithfully restored
      await Promise.all(
        currentDocs
          .filter((d) => !snapshotIds.has(d.id))
          .map((d) => deleteDoc(doc(db, 'offers', d.id)))
      );

      const currentIdsSet = new Set(currentDocs.map((d) => d.id));
      await Promise.all(
        snapshotList.map((rawO) => {
          const o = sanitizeOfferRecord(rawO as OfferItem);
          const existsInDb = currentIdsSet.has(o.id);
          return setDoc(
            doc(db, 'offers', o.id),
            {
              title: String(o.title || ''),
              description: String(o.description || ''),
              priceLabel: String(
                o.priceLabel ||
                  formatCurrencyAmount(Number(o.priceAmount || 0), commerce.primaryCurrency)
              ),
              priceAmount: Math.max(0, Number(o.priceAmount || 0)),
              features: Array.isArray(o.features) ? o.features.slice(0, 8) : [],
              active: o.active !== false,
              archived: Boolean(o.archived),
              includeWord: o.includeWord !== false,
              includeCoverLetter: Boolean(o.includeCoverLetter),
              includeInterviewPrep: Boolean(o.includeInterviewPrep),
              includeAdaptations:
                typeof o.includeAdaptations === 'boolean' ? o.includeAdaptations : false,
              includeEnglishCv: Boolean(o.includeEnglishCv) || resolveOfferKind(o) === 'english_cv',
              ...(o.badgeLabel ? { badgeLabel: o.badgeLabel } : existsInDb ? { badgeLabel: deleteField() } : {}),
              offerKind: o.offerKind || resolveOfferKind(o),
              sortOrder: Number(o.sortOrder || 0),
              ...(existsInDb ? {} : { createdAt: serverTimestamp() }),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        })
      );

      await setDoc(
        doc(db, 'settings', 'offersMeta'),
        {
          deletedDefaultIds: Array.isArray(backupToRestore.deletedDefaultIds)
            ? backupToRestore.deletedDefaultIds.slice(0, 50)
            : [],
          seededDefaultsOnce: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setPendingRestoreBackup(null);
      showOfferNotice(`Sauvegarde restaurée (${snapshotList.length} offre(s)).`);
    } catch (err) {
      setOfferErrorMsg('Impossible de restaurer cette sauvegarde.');
      handleFirestoreError(err, OperationType.WRITE, 'offers');
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleSavePromoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setPromoError('');
    setPromoNotice('');

    const displayCode = sanitizePromoDisplayCode(promoCodeInput);
    const canonicalCode = normalizePromoCode(displayCode);
    if (!isValidPromoCodeFormat(displayCode) || !canonicalCode) {
      setPromoError('Le code promo doit contenir entre 1 et 60 caractères.');
      return;
    }

    const duplicatePromo = promoCodesList.find(
      (p) =>
        normalizePromoCode(p.code) === canonicalCode &&
        (!editingPromoId || p.id !== editingPromoId)
    );
    if (duplicatePromo) {
      setPromoError('Ce code existe déjà, choisissez un autre mot');
      return;
    }

    const fixedOfferPrices: Record<string, number> = {};
    if (promoPricingMode === 'fixed_prices') {
      Object.entries(promoFixedOfferPrices).forEach(([oid, val]) => {
        const trimmed = String(val || '').trim();
        if (trimmed !== '') {
          const parsed = Number(trimmed);
          if (Number.isFinite(parsed) && parsed >= 0) {
            fixedOfferPrices[oid] = Math.round(parsed);
          }
        }
      });
      if (Object.keys(fixedOfferPrices).length === 0) {
        setPromoError('Indiquez un prix promo pour au moins une offre.');
        return;
      }
    }

    const discountValue =
      promoPricingMode === 'percent_discount'
        ? Math.max(0, Math.min(100, Number(promoPercentInput) || 0))
        : promoPricingMode === 'fixed_discount'
        ? Math.max(0, Math.round(Number(promoFixedDiscountInput) || 0))
        : 0;

    const maxTotalNum = promoMaxTotalInput.trim()
      ? Math.max(1, Math.floor(Number(promoMaxTotalInput) || 0))
      : null;
    const maxClientNum = promoMaxClientInput.trim()
      ? Math.max(1, Math.floor(Number(promoMaxClientInput) || 0))
      : null;

    const startIso = promoStartInput ? new Date(promoStartInput).toISOString() : null;
    const endIso = promoEndInput ? new Date(promoEndInput).toISOString() : null;

    setSavingPromo(true);
    try {
      const token = await user.getIdToken();
      const hashResp = await fetch('/api/admin/promo-hash', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ codes: [displayCode] }),
      });
      const hashJson = (await hashResp.json()) as {
        hashes?: Record<string, string>;
        error?: string;
      };
      const hmacHex = hashJson.hashes?.[displayCode] || hashJson.hashes?.[canonicalCode];
      if (!hashResp.ok || !hmacHex) {
        throw new Error(hashJson.error || 'Impossible de sécuriser le code promo.');
      }
      const existingPromo = editingPromoId
        ? promoCodesList.find((p) => p.id === editingPromoId)
        : undefined;
      const appliesList =
        promoPricingMode === 'fixed_prices'
          ? Object.keys(fixedOfferPrices)
          : promoAppliesToIds;

      const promoPayload = {
        code: displayCode,
        hmacHex,
        active: promoActiveInput,
        startAt: startIso,
        endAt: endIso,
        maxTotalUses: maxTotalNum,
        maxUsesPerClient: maxClientNum,
        pricingMode: promoPricingMode,
        fixedOfferPrices,
        discountValue,
        applicableOfferIds: appliesList,
        description: promoDescInput.trim().slice(0, 240),
        usedCount: existingPromo?.usedCount || 0,
        createdAt: existingPromo?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const targetDocId = hmacHex;
      await setDoc(doc(db, 'promoCodes', targetDocId), promoPayload, { merge: true });
      await setDoc(
        doc(db, 'promoLookups', hmacHex),
        {
          hmacHex,
          code: displayCode,
          active: promoActiveInput,
          startAt: startIso,
          endAt: endIso,
          maxTotalUses: maxTotalNum,
          maxUsesPerClient: maxClientNum,
          pricingMode: promoPricingMode,
          fixedOfferPrices,
          discountValue,
          applicableOfferIds: appliesList,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      if (existingPromo && existingPromo.id !== targetDocId) {
        await deleteDoc(doc(db, 'promoCodes', existingPromo.id)).catch(() => {});
      }
      if (existingPromo?.hmacHex && existingPromo.hmacHex !== hmacHex) {
        await deleteDoc(doc(db, 'promoLookups', existingPromo.hmacHex)).catch(() => {});
      }

      setPromoNotice(`Code ${displayCode} enregistré !`);
      setTimeout(() => setPromoNotice(''), 3000);
      setEditingPromoId(null);
      setEditingPromoCode(null);
      setPromoCodeInput('');
      setPromoActiveInput(true);
      setPromoStartInput('');
      setPromoEndInput('');
      setPromoMaxTotalInput('');
      setPromoMaxClientInput('');
      setPromoPricingMode('fixed_prices');
      setPromoFixedOfferPrices({});
      setPromoAppliesToIds([]);
      setPromoDescInput('');
    } catch (err) {
      setPromoError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSavingPromo(false);
    }
  };

  const handleTogglePromoActive = async (promo: PromoCodeDoc) => {
    const nextActive = !promo.active;
    const docId = promo.id || promo.code;
    try {
      await updateDoc(doc(db, 'promoCodes', docId), {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
      if (promo.hmacHex) {
        await updateDoc(doc(db, 'promoLookups', promo.hmacHex), {
          active: nextActive,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `promoCodes/${docId}`);
    }
  };

  const handleDeletePromo = async (promo: PromoCodeDoc) => {
    const docId = promo.id || promo.code;
    try {
      await deleteDoc(doc(db, 'promoCodes', docId));
      if (promo.hmacHex) {
        await deleteDoc(doc(db, 'promoLookups', promo.hmacHex)).catch(() => {});
      }
      if (editingPromoId === docId) {
        setEditingPromoId(null);
        setEditingPromoCode(null);
        setPromoCodeInput('');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `promoCodes/${docId}`);
    }
  };

  const handleUnlockOrder = async (ord: PaymentOrderDoc) => {
    setOrderUnlockBusyId(ord.id);
    setOrderNotice('');
    try {
      await updateDoc(doc(db, 'orders', ord.id), {
        status: 'unlocked',
        unlockedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const matchedOrderOffer = resolveOfferForUnlock(ord.offerId, ord.offerTitle);
      const isStandaloneInterview = Boolean(
        matchedOrderOffer && isStandaloneInterviewOffer(matchedOrderOffer)
      );

      if (isStandaloneInterview) {
        if (ord.targetType === 'userCv' && ord.cvId) {
          await updateDoc(doc(db, 'userCvs', ord.cvId), {
            interviewUnlocked: true,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        } else if (ord.targetType === 'privateLink' && ord.cvId) {
          await updateDoc(doc(db, 'privateLinks', ord.cvId), {
            interviewUnlocked: true,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }

        const targetEvalQuota = Math.max(
          1,
          Math.round(
            interviewSettings?.includedEvaluations ??
              DEFAULT_INTERVIEW_SETTINGS.includedEvaluations
          )
        );
        if (ord.userId && ord.userId !== 'guest') {
          const matchingSessions = interviewSessionsList.filter(
            (sess) =>
              sess.userId === ord.userId &&
              (!ord.cvId || ord.targetType === 'other' || sess.cvId === ord.cvId || !sess.cvId)
          );
          await Promise.all(
            matchingSessions.map(async (sess) => {
              const curRemaining =
                typeof sess.evaluationsRemaining === 'number' ? sess.evaluationsRemaining : 0;
              if (!sess.unlimitedEvaluations && curRemaining < targetEvalQuota) {
                await updateDoc(doc(db, 'users', sess.userId, 'interviewSessions', sess.id), {
                  evaluationsRemaining: targetEvalQuota,
                  updatedAt: serverTimestamp(),
                }).catch(() => {});
              }
            })
          );
        }

        setOrderNotice(
          `Préparation à l’entretien débloquée pour la commande ${ord.id} (${targetEvalQuota} évaluations activées).`
        );
        setTimeout(() => setOrderNotice(''), 3500);
        return;
      }

      if (ord.coverLetterId) {
        await updateDoc(doc(db, 'coverLetters', ord.coverLetterId), {
          status: 'unlocked',
          unlockedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      if (ord.targetType === 'coverLetter') {
        const lid = ord.coverLetterId || ord.cvId;
        if (lid) {
          await updateDoc(doc(db, 'coverLetters', lid), {
            status: 'unlocked',
            unlockedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      } else if (ord.targetType === 'privateLink' && ord.cvId) {
        const matchedLink = privateLinks.find((l) => l.token === ord.cvId);
        if (matchedLink) {
          await unlockCvAtomically({
            sourceType: 'privateLink',
            sourceId: matchedLink.token,
            clientName: matchedLink.clientName || ord.clientName || 'Client',
            clientEmail: matchedLink.cvData?.email || ord.userEmail || '',
            templateId: matchedLink.templateId,
            offerId: ord.offerId || matchedLink.offerId,
            offerLabel: ord.offerTitle || matchedLink.offerLabel,
            userId: matchedLink.ownerUid || ord.userId,
          });
        }
      } else if (ord.targetType === 'userCv' && ord.cvId) {
        const matchedCv = clientCvs.find((c) => c.id === ord.cvId);
        if (matchedCv) {
          await unlockCvAtomically({
            sourceType: 'userCv',
            sourceId: matchedCv.id,
            clientName: matchedCv.cvData?.fullName || ord.clientName || matchedCv.title || 'Client',
            clientEmail: matchedCv.cvData?.email || matchedCv.userEmail || ord.userEmail || '',
            templateId: matchedCv.templateId,
            offerId: ord.offerId || matchedCv.offerId,
            offerLabel: ord.offerTitle,
            userId: matchedCv.userId || ord.userId,
          });
        }
      }

      setOrderNotice(`Commande ${ord.id} débloquée avec succès !`);
      setTimeout(() => setOrderNotice(''), 3500);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${ord.id}`);
    } finally {
      setOrderUnlockBusyId(null);
    }
  };

  const handleToggleCoverLetterLock = async (letter: CoverLetterDoc) => {
    const nextStatus = letter.status === 'unlocked' ? 'locked' : 'unlocked';
    try {
      await updateDoc(doc(db, 'coverLetters', letter.id), {
        status: nextStatus,
        ...(nextStatus === 'unlocked' ? { unlockedAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `coverLetters/${letter.id}`);
    }
  };

  const handleSaveCommerce = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCommerce(true);
    setCommerceSavedMsg('');
    try {
      await setDoc(
        doc(db, 'settings', 'commerce'),
        {
          primaryCurrency,
          secondaryCurrencies: secondaryCurrencies.filter((c) => c !== primaryCurrency),
          fcfaPerEur: Number(fcfaPerEur) > 0 ? Number(fcfaPerEur) : 655.957,
          fcfaPerUsd: Number(fcfaPerUsd) > 0 ? Number(fcfaPerUsd) : 600,
          paymentMethodsText: paymentMethodsText.trim(),
          whatsappNumber: whatsappNumber.trim() || '+229 0154115223',
          paymentNote: paymentNote.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setCommerceSavedMsg('Devises et moyens de paiement enregistrés');
      setTimeout(() => setCommerceSavedMsg(''), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/commerce');
    } finally {
      setSavingCommerce(false);
    }
  };

  const handleToggleOfferActive = async (offer: OfferItem) => {
    try {
      await updateDoc(doc(db, 'offers', offer.id), {
        active: !offer.active,
        updatedAt: serverTimestamp(),
      });
      showOfferNotice(
        !offer.active
          ? `Offre « ${offer.title} » activée.`
          : `Offre « ${offer.title} » désactivée (masquée aux clients, non supprimée).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `offers/${offer.id}`);
    }
  };

  const handleToggleOfferArchive = async (offer: OfferItem) => {
    const nextArchived = !offer.archived;
    try {
      await updateDoc(doc(db, 'offers', offer.id), {
        archived: nextArchived,
        archivedAt: nextArchived ? serverTimestamp() : null,
        active: nextArchived ? false : true,
        updatedAt: serverTimestamp(),
      });
      if (nextArchived) {
        showOfferNotice(`Offre « ${offer.title} » archivée (récupérable à tout moment).`);
      } else {
        setOfferFilterMode('current');
        showOfferNotice(`Offre « ${offer.title} » restaurée depuis les archives.`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `offers/${offer.id}`);
    }
  };

  const handleConfirmDeleteOffer = async () => {
    if (!pendingDeleteOffer) return;
    const target = pendingDeleteOffer;
    setOfferErrorMsg('');
    try {
      const metaSnap = await getDoc(doc(db, 'settings', 'offersMeta'));
      const existingDeleted = metaSnap.exists()
        ? (metaSnap.data() as Partial<OffersMetaDoc>).deletedDefaultIds || []
        : [];
      const nextDeleted = Array.from(
        new Set([
          ...existingDeleted.map((x) => String(x || '')).filter(Boolean),
          ...getEquivalentOfferIds(target.id),
        ])
      ).slice(0, 50);

      await setDoc(
        doc(db, 'settings', 'offersMeta'),
        {
          deletedDefaultIds: nextDeleted,
          seededDefaultsOnce: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await deleteDoc(doc(db, 'offers', target.id));

      if (editingOfferId === target.id) {
        setEditingOfferId(null);
        setOfferTitle('');
        setOfferDesc('');
        setOfferPriceAmount(getDefaultCvOffer(adminOffersList)?.priceAmount ?? 0);
        setOfferKindInput('cv');
        setOfferFeatures('');
        setOfferIncludeWord(true);
        setOfferIncludeLetter(false);
        setOfferIncludeInterview(false);
        setOfferIncludeAdaptations(true);
        setOfferIncludeEnglishCv(false);
        setOfferBadgeLabel('');
      }
      setPendingDeleteOffer(null);
      showOfferNotice(`Offre « ${target.title} » supprimée.`);
    } catch (err) {
      setOfferErrorMsg('Impossible de supprimer cette offre.');
      handleFirestoreError(err, OperationType.DELETE, `offers/${target.id}`);
    }
  };

  const handleAddTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTplName.trim()) return;
    setSavingTpl(true);
    try {
      const id = `custom-${Date.now()}`;
      await setDoc(doc(db, 'templates', id), {
        name: newTplName.trim(),
        category: newTplCat,
        tag: newTplTag.trim() || 'Personnalisé',
        layout: newTplLayout,
        accentColor: newTplColor,
        hasPhoto: newTplPhoto,
        isAts: newTplAts,
        isCustom: true,
        active: true,
        updatedAt: serverTimestamp(),
      });
      setNewTplName('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'templates');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleUpdateTemplateLabel = async (tpl: CvTemplate, nextCategory: TemplateCategory, nextTag: string) => {
    try {
      await setDoc(
        doc(db, 'templates', tpl.id),
        {
          name: tpl.name,
          category: nextCategory,
          tag: nextTag,
          layout: tpl.layout,
          accentColor: tpl.accentColor,
          hasPhoto: tpl.hasPhoto,
          isAts: tpl.isAts,
          isCustom: Boolean(tpl.isCustom),
          active: tpl.active !== false,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `templates/${tpl.id}`);
    }
  };

  const handleSlideImageUpload = (idx: number, file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 960;
        const scale = Math.min(maxW / img.width, 1);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
          setSlides((prev) =>
            prev.map((s, i) => (i === idx ? { ...s, imageUrl: dataUrl } : s))
          );
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveHomeSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHome(true);
    setHomeSavedMsg('');
    try {
      await setDoc(
        doc(db, 'settings', 'home'),
        {
          heroTitle: heroTitle.trim() || 'Choisis ton CV, remplis, télécharge',
          heroSubtitle: heroSubtitle.trim(),
          helpTitle: helpTitle.trim() || 'Aide Elite CV',
          helpContent: helpContent.trim(),
          publicAppUrl: customPublicUrl.trim(),
          slides: slides.slice(0, 6),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setHomeSavedMsg('Paramètres d’accueil enregistrés');
      setTimeout(() => setHomeSavedMsg(''), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/home');
    } finally {
      setSavingHome(false);
    }
  };

  const handleSaveAdaptationSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAdaptSettings(true);
    setAdaptSavedMsg('');
    try {
      const nextIncluded = Math.max(0, Math.min(100, Math.round(Number(includedAdaptations) || 0)));
      const nextPrice = Math.max(0, Math.min(1000000, Number(rechargePriceAmount) || 0));
      const nextMax = Math.max(0, Math.min(50, Math.round(Number(maxRecharges) || 0)));
      await setDoc(
        doc(db, 'settings', 'adaptations'),
        {
          includedAdaptations: nextIncluded,
          rechargePriceAmount: nextPrice,
          maxRecharges: nextMax,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setAdaptSavedMsg('Réglages enregistrés et appliqués immédiatement.');
      setTimeout(() => setAdaptSavedMsg(''), 3000);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/adaptations');
    } finally {
      setSavingAdaptSettings(false);
    }
  };

  const loadLogsForTarget = async (colName: 'privateLinks' | 'userCvs', docId: string) => {
    const key = `${colName}:${docId}`;
    setLoadingLogsKey(key);
    try {
      const qLogs = query(
        collection(db, colName, docId, 'adaptationLogs'),
        orderBy('createdAt', 'desc')
      );
      const snap = await getDocs(qLogs);
      const entries: AdaptationLogEntry[] = snap.docs.map((d) => ({
        ...(d.data() as AdaptationLogEntry),
        id: d.id,
      }));
      setLogsByTarget((prev) => ({ ...prev, [key]: entries }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `${colName}/${docId}/adaptationLogs`);
    } finally {
      setLoadingLogsKey(null);
    }
  };

  const handleToggleLogs = (colName: 'privateLinks' | 'userCvs', docId: string) => {
    const key = `${colName}:${docId}`;
    if (openLogsKey === key) {
      setOpenLogsKey(null);
      return;
    }
    setOpenLogsKey(key);
    void loadLogsForTarget(colName, docId);
  };

  const handleAdjustAdaptations = async (params: {
    colName: 'privateLinks' | 'userCvs';
    docId: string;
    currentRemaining: number;
    currentRecharges: number;
    delta: number;
    incrementRecharge: boolean;
    note?: string;
  }) => {
    const key = `${params.colName}:${params.docId}`;
    setAdaptActionKey(key);
    try {
      const nextRemaining = Math.max(0, Math.min(500, params.currentRemaining + params.delta));
      const actualDelta = nextRemaining - params.currentRemaining;
      const nextRecharges = params.incrementRecharge
        ? Math.min(100, params.currentRecharges + 1)
        : params.currentRecharges;

      await updateDoc(doc(db, params.colName, params.docId), {
        adaptationsRemaining: nextRemaining,
        rechargesUsed: nextRecharges,
        rechargeRequested: false,
        updatedAt: serverTimestamp(),
      });

      const defaultNote =
        params.delta >= 0
          ? params.incrementRecharge
            ? `Recharge validée par l'admin (+${Math.abs(actualDelta)} adaptation${Math.abs(actualDelta) > 1 ? 's' : ''})`
            : `Ajout manuel par l'admin (+${Math.abs(actualDelta)} adaptation${Math.abs(actualDelta) > 1 ? 's' : ''})`
          : `Retrait manuel par l'admin (${actualDelta} adaptation${Math.abs(actualDelta) > 1 ? 's' : ''})`;

      await addDoc(collection(db, params.colName, params.docId, 'adaptationLogs'), {
        action: params.delta >= 0 ? 'admin_add' : 'admin_remove',
        delta: actualDelta,
        balanceAfter: nextRemaining,
        note: params.note || defaultNote,
        createdAt: serverTimestamp(),
      });

      if (openLogsKey === key || logsByTarget[key]) {
        await loadLogsForTarget(params.colName, params.docId);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${params.colName}/${params.docId}`);
    } finally {
      setAdaptActionKey(null);
    }
  };

  const handleDismissRechargeRequest = async (colName: 'privateLinks' | 'userCvs', docId: string) => {
    const key = `${colName}:${docId}`;
    setAdaptActionKey(key);
    try {
      await updateDoc(doc(db, colName, docId), {
        rechargeRequested: false,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${colName}/${docId}`);
    } finally {
      setAdaptActionKey(null);
    }
  };

  const handleToggleUnlimited = async (
    colName: 'privateLinks' | 'userCvs',
    docId: string,
    currentUnlimited: boolean,
    currentRemaining: number
  ) => {
    const key = `${colName}:${docId}`;
    setAdaptActionKey(key);
    try {
      const nextUnlimited = !currentUnlimited;
      await updateDoc(doc(db, colName, docId), {
        unlimitedAdaptations: nextUnlimited,
        rechargeRequested: false,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, colName, docId, 'adaptationLogs'), {
        action: 'admin_unlimited',
        delta: 0,
        balanceAfter: nextUnlimited ? -1 : currentRemaining,
        note: nextUnlimited
          ? 'Déblocage exceptionnel au-delà de la limite activé par l’admin'
          : 'Déblocage exceptionnel désactivé par l’admin',
        createdAt: serverTimestamp(),
      });
      if (openLogsKey === key || logsByTarget[key]) {
        await loadLogsForTarget(colName, docId);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${colName}/${docId}`);
    } finally {
      setAdaptActionKey(null);
    }
  };

  const handleSaveInterviewSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInterviewSettings(true);
    setInterviewSavedMsg('');
    try {
      const nextIncluded = Math.max(
        0,
        Math.min(100, Math.round(Number(includedEvaluationsInput) || 0))
      );
      const nextPrice = Math.max(0, Math.min(1000000, Number(evalRechargePriceInput) || 0));
      const nextPerRecharge = Math.max(
        1,
        Math.min(100, Math.round(Number(evaluationsPerRechargeInput) || 1))
      );
      await setDoc(
        doc(db, 'settings', 'interview'),
        {
          includedEvaluations: nextIncluded,
          rechargePriceAmount: nextPrice,
          evaluationsPerRecharge: nextPerRecharge,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setInterviewSavedMsg('Réglages des entretiens enregistrés et appliqués immédiatement.');
      setTimeout(() => setInterviewSavedMsg(''), 3000);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/interview');
    } finally {
      setSavingInterviewSettings(false);
    }
  };

  const handleAdjustInterviewEvaluations = async (params: {
    userId: string;
    sessionId: string;
    currentRemaining: number;
    delta: number;
  }) => {
    if (!params.userId || !params.sessionId) return;
    const key = `${params.userId}:${params.sessionId}`;
    setEvalActionKey(key);
    try {
      const nextRemaining = Math.max(0, Math.min(500, params.currentRemaining + params.delta));
      await updateDoc(doc(db, 'users', params.userId, 'interviewSessions', params.sessionId), {
        evaluationsRemaining: nextRemaining,
        rechargeRequested: false,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `users/${params.userId}/interviewSessions/${params.sessionId}`
      );
    } finally {
      setEvalActionKey(null);
    }
  };

  const handleDismissInterviewRecharge = async (userId: string, sessionId: string) => {
    if (!userId || !sessionId) return;
    const key = `${userId}:${sessionId}`;
    setEvalActionKey(key);
    try {
      await updateDoc(doc(db, 'users', userId, 'interviewSessions', sessionId), {
        rechargeRequested: false,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `users/${userId}/interviewSessions/${sessionId}`
      );
    } finally {
      setEvalActionKey(null);
    }
  };

  const handleToggleInterviewUnlimited = async (
    userId: string,
    sessionId: string,
    currentUnlimited: boolean
  ) => {
    if (!userId || !sessionId) return;
    const key = `${userId}:${sessionId}`;
    setEvalActionKey(key);
    try {
      await updateDoc(doc(db, 'users', userId, 'interviewSessions', sessionId), {
        unlimitedEvaluations: !currentUnlimited,
        rechargeRequested: false,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `users/${userId}/interviewSessions/${sessionId}`
      );
    } finally {
      setEvalActionKey(null);
    }
  };

  // --- SINGLE ADMIN LOGIN / ACCESS DENIED GATE ---
  if (checkingAuth) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-50 p-6">
        <BrandLogo size="xl" />
        <div className="flex items-center gap-2 text-slate-600 text-sm font-medium">
          <Loader2 className="w-4 h-4 text-blue-700 animate-spin" />
          <span>Chargement de l’administration...</span>
        </div>
      </div>
    );
  }

  if (!isVerifiedAdmin) {
    const signedInWrongAccount = Boolean(user && !isAdminEmail(user.email));
    const signedInUnverifiedAdmin = Boolean(user && isAdminEmail(user.email) && !user.emailVerified);

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <BrandLogo size="md" />
              <div>
                <h1 className="text-lg font-bold text-slate-900 font-display leading-tight">
                  Connexion Administrateur
                </h1>
                <p className="text-[11px] text-slate-500 font-medium">Elite CV</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onBackPublic}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              Retour
            </button>
          </div>

          {signedInWrongAccount ? (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-900 space-y-1.5">
                <p className="font-bold text-sm text-rose-800">Accès refusé</p>
                <p>
                  Le compte connecté (<span className="font-semibold">{user?.email}</span>) n’est
                  pas autorisé à accéder à l’espace administrateur.
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => logoutUser()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Changer de compte
                </button>
                <button
                  type="button"
                  onClick={onBackPublic}
                  className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Retour au site
                </button>
              </div>
            </div>
          ) : signedInUnverifiedAdmin ? (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 space-y-1.5">
                <p className="font-bold text-sm">Vérification d’e-mail requise</p>
                <p>
                  Vous êtes connecté avec <span className="font-semibold">{user?.email}</span>, mais
                  cette adresse e-mail n’est pas encore vérifiée.
                </p>
              </div>
              <button
                type="button"
                disabled={authLoading}
                onClick={handleResendAdminVerification}
                className="w-full rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                Renvoyer l’e-mail de vérification
              </button>
              <button
                type="button"
                disabled={authLoading}
                onClick={handleAdminGoogleAuth}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                Continuer avec Google ({ADMIN_EMAIL})
              </button>
              <button
                type="button"
                onClick={() => logoutUser()}
                className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Se déconnecter
              </button>
            </div>
          ) : (
            <>
              <p className="mt-3 text-xs text-slate-600 leading-relaxed">
                Espace réservé exclusivement au compte administrateur autorisé. Connectez-vous avec
                Google ou par e-mail et mot de passe.
              </p>

              <button
                type="button"
                onClick={handleAdminGoogleAuth}
                disabled={authLoading}
                className="mt-4 w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                Continuer avec Google
              </button>

              <div className="relative flex items-center justify-center my-4">
                <div className="border-t border-slate-200 w-full" />
                <span className="bg-white px-2 text-[11px] text-slate-400 uppercase">ou par e-mail</span>
                <div className="border-t border-slate-200 w-full" />
              </div>

              <form onSubmit={handleAdminEmailAuth} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    E-mail administrateur
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@exemple.com"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                {authMode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700">
                        Mot de passe
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('reset');
                          setAuthError('');
                          setAuthInfo('');
                        }}
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        Mot de passe oublié ?
                      </button>
                    </div>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {authLoading
                    ? 'Vérification...'
                    : authMode === 'reset'
                    ? 'Envoyer le lien de réinitialisation'
                    : 'Se connecter'}
                </button>

                {authMode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setAuthError('');
                      setAuthInfo('');
                    }}
                    className="w-full text-center text-xs font-semibold text-slate-600 hover:text-slate-900"
                  >
                    Retour à la connexion
                  </button>
                )}
              </form>
            </>
          )}

          {authInfo && (
            <p className="mt-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
              {authInfo}
            </p>
          )}

          {authError && (
            <p className="mt-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
              {authError}
            </p>
          )}
        </div>
      </div>
    );
  }

  // --- VERIFIED ADMIN DASHBOARD ---
  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <header className="bg-white border-b border-slate-200 px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackPublic}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="w-4 h-4" />
              Site public
            </button>
            <BrandLogo size="md" />
            <div>
              <h1 className="text-base font-bold text-slate-900 font-display">
                Espace Administration — Elite CV
              </h1>
              <p className="text-xs text-slate-500">{user?.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => logoutUser()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="w-4 h-4" />
            Déconnexion
          </button>
        </div>
      </header>

      {/* Admin Navigation Tabs */}
      {(() => {
        const pendingRechargeCount =
          privateLinks.filter((l) => l.rechargeRequested).length +
          clientCvs.filter((c) => c.rechargeRequested).length;
        const pendingEvalCount = interviewSessionsList.filter((s) => s.rechargeRequested).length;
        const pendingOrdersCount = adminOrders.filter((o) => o.status !== 'unlocked').length;
        return (
          <div className="bg-white border-b border-slate-200 px-4">
            <div className="max-w-7xl mx-auto flex gap-2 overflow-x-auto no-scrollbar">
              {[
                { id: 'links', label: `Liens privés (${privateLinks.length})`, icon: Link2 },
                {
                  id: 'orders',
                  label:
                    pendingOrdersCount > 0
                      ? `Commandes (${pendingOrdersCount} à débloquer)`
                      : `Commandes (${adminOrders.length})`,
                  icon: ShoppingBag,
                },
                { id: 'promos', label: `Codes promo (${promoCodesList.length})`, icon: Ticket },
                { id: 'clients', label: `Clients & Communauté (${unlockedClients.length})`, icon: Users },
                {
                  id: 'adaptations',
                  label:
                    pendingRechargeCount > 0
                      ? `Adaptations (${pendingRechargeCount} en attente)`
                      : 'Adaptations',
                  icon: Sparkles,
                },
                {
                  id: 'interviews',
                  label:
                    pendingEvalCount > 0
                      ? `Entretiens (${pendingEvalCount} en attente)`
                      : 'Entretiens',
                  icon: MessageSquare,
                },
                {
                  id: 'offers',
                  label: `Tarifs (${adminOffersList.filter((o) => !o.archived).length})`,
                  icon: Tag,
                },
                { id: 'commerce', label: 'Devises & Paiement', icon: Coins },
                { id: 'templates', label: `Modèles (${templates.length})`, icon: LayoutGrid },
                { id: 'home', label: 'Accueil & Diaporama', icon: ImageIcon },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id as AdminTab)}
                    className={`inline-flex items-center gap-1.5 px-4 py-3 text-xs font-semibold border-b-2 whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'border-blue-700 text-blue-700'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      <div className="max-w-7xl mx-auto px-4 pt-6">
        {/* TAB 1: PRIVATE LINKS & CLIENT CVS */}
        {activeTab === 'links' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleCreatePrivateLink}
              className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3.5"
            >
              <h2 className="text-base font-bold text-slate-900 font-display">
                Importer un CV client & Générer un lien privé
              </h2>
              <p className="text-xs text-slate-500">
                Adresse publique utilisée : <span className="font-mono-tabular">{effectivePublicBase}</span>
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nom du client *
                </label>
                <input
                  type="text"
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Ex: Moussa Diallo"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Intitulé du CV
                </label>
                <input
                  type="text"
                  value={cvTitle}
                  onChange={(e) => setCvTitle(e.target.value)}
                  placeholder="Ex: Comptable Senior"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Formule tarifaire (préremplit l’offre et le tarif)
                </label>
                <select
                  value={selectedLinkOfferId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    linkOfferTouchedRef.current = true;
                    setSelectedLinkOfferId(nextId);
                    const picked = adminOffersList.find((o) => o.id === nextId);
                    if (picked) {
                      setOfferLabel(picked.title);
                      setPriceLabel(
                        formatCurrencyAmount(picked.priceAmount, commerce.primaryCurrency)
                      );
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  {adminOffersList
                    .filter((o) => o.active !== false && !o.archived)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.title} — {formatCurrencyAmount(o.priceAmount, commerce.primaryCurrency)}
                      </option>
                    ))}
                  <option value="">Personnalisée (saisie libre)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Offre</label>
                  <input
                    type="text"
                    value={offerLabel}
                    onChange={(e) => {
                      linkOfferTouchedRef.current = true;
                      setOfferLabel(e.target.value);
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tarif</label>
                  <input
                    type="text"
                    value={priceLabel}
                    onChange={(e) => {
                      linkOfferTouchedRef.current = true;
                      setPriceLabel(e.target.value);
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Modèle aperçu
                  </label>
                  <select
                    value={tplId}
                    onChange={(e) => setTplId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                  >
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Couleur
                  </label>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {ACCENT_PALETTE.slice(0, 5).map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setAccentColor(c.hex)}
                        className={`w-6 h-6 rounded-md border ${
                          accentColor === c.hex ? 'border-slate-900 scale-110' : 'border-white'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <FontSizeSelector
                value={linkFontSize}
                onChange={setLinkFontSize}
                compact
              />

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 p-3 cursor-pointer hover:bg-slate-50 text-center">
                  <FileUp className="w-4 h-4 text-blue-700" />
                  <span className="mt-1 text-xs font-semibold text-slate-800 truncate max-w-full">
                    {pdfFile ? pdfFile.name : 'Importer PDF'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf"
                    onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>

                <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 p-3 cursor-pointer hover:bg-slate-50 text-center">
                  <FileText className="w-4 h-4 text-slate-700" />
                  <span className="mt-1 text-xs font-semibold text-slate-800 truncate max-w-full">
                    {wordFile ? wordFile.name : 'Importer Word'}
                  </span>
                  <input
                    type="file"
                    accept=".docx,.doc"
                    onChange={(e) => setWordFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">
                Importez un PDF ou un Word : l’autre format (.docx ou .pdf) est généré
                automatiquement et prêt au téléchargement dès l’envoi.
              </p>

              <div className="pt-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Date d’expiration (facultative — vide = permanent)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="datetime-local"
                    value={expiresAtInput}
                    onChange={(e) => setExpiresAtInput(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700"
                  />
                  {expiresAtInput && (
                    <button
                      type="button"
                      onClick={() => setExpiresAtInput('')}
                      className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Effacer
                    </button>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={creatingLink}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {creatingLink && <Loader2 className="w-4 h-4 animate-spin" />}
                Générer le lien privé unique
              </button>

              {linkStatusMsg && (
                <p className="text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-xl p-2.5">
                  {linkStatusMsg}
                </p>
              )}
            </form>

            {/* Existing Private Links */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 font-display">
                  Tableau de bord des CV & Liens générés
                </h2>
                {linkActionNotice && (
                  <span className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1">
                    {linkActionNotice}
                  </span>
                )}
              </div>
              {privateLinks.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
                  Aucun lien privé généré pour le moment.
                </div>
              ) : (
                privateLinks.map((link) => {
                  const fullUrl = buildPrivateUrl(link.token);
                  const unlocked = link.status === 'unlocked';
                  const isRevoked = link.revoked === true;
                  const isExpired = isPrivateLinkExpired(link);
                  const expiryMs = parseTimestampMs(link.expiresAt);
                  const draftExpiryValue =
                    expiryDrafts[link.token] ?? formatDatetimeLocalValue(link.expiresAt);
                  const busy = linkBusyToken === link.token;
                  return (
                    <div
                      key={link.token}
                      className={`rounded-2xl bg-white border p-4 space-y-3 ${
                        isRevoked || isExpired
                          ? 'border-rose-200 bg-rose-50/20'
                          : 'border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-slate-900">{link.clientName}</p>
                            <span className="text-xs text-slate-400">·</span>
                            <span
                              className={`text-xs font-semibold ${
                                unlocked ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {unlocked ? 'Déverrouillé' : 'En attente de paiement'}
                            </span>
                            {isRevoked ? (
                              <span className="text-[11px] font-bold text-rose-700 bg-rose-100 border border-rose-200 rounded-md px-2 py-0.5">
                                Révoqué
                              </span>
                            ) : isExpired ? (
                              <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 rounded-md px-2 py-0.5">
                                Expiré
                              </span>
                            ) : expiryMs !== null ? (
                              <span className="text-[11px] font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-md px-2 py-0.5">
                                Expire le{' '}
                                {new Date(expiryMs).toLocaleString('fr-FR', {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })}
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-0.5">
                                Permanent
                              </span>
                            )}
                            {link.ownerUid && (
                              <span className="text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md px-2 py-0.5">
                                Espace client lié
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5">
                            {link.title} · {link.offerLabel || 'Offre'} ({link.priceLabel || '—'})
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Fichiers : {link.hasPdfFile ? 'PDF' : ''}
                            {link.hasPdfFile && link.hasWordFile ? ' + ' : ''}
                            {link.hasWordFile ? 'Word' : ''} · Texte{' '}
                            {normalizeCvFontSize(link.fontSize ?? link.cvData?.fontSize, link.cvData)} pt
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleLock(link)}
                            disabled={busy}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white transition-colors ${
                              unlocked
                                ? 'bg-amber-600 hover:bg-amber-700'
                                : 'bg-emerald-600 hover:bg-emerald-700'
                            }`}
                          >
                            {unlocked ? (
                              <>
                                <Lock className="w-3.5 h-3.5" />
                                Reverrouiller
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3.5 h-3.5" />
                                Déverrouiller
                              </>
                            )}
                          </button>

                          {!isRevoked && (
                            <button
                              type="button"
                              onClick={() => handleRevokeLink(link)}
                              disabled={busy}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-700 transition-colors"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              Révoquer
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRegenerateLink(link)}
                            disabled={busy}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors"
                          >
                            {busy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5 text-blue-700" />
                            )}
                            Générer un nouveau lien
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteLink(link.token)}
                            className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600"
                            title="Supprimer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Optional Expiration Date Editor */}
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                          <Calendar className="w-3.5 h-3.5 text-slate-500" />
                          Expiration :
                        </span>
                        <input
                          type="datetime-local"
                          value={draftExpiryValue}
                          onChange={(e) =>
                            setExpiryDrafts((prev) => ({
                              ...prev,
                              [link.token]: e.target.value,
                            }))
                          }
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleUpdateLinkExpiry(link, draftExpiryValue)}
                          className="rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          Appliquer
                        </button>
                        {(expiryMs !== null || draftExpiryValue) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleUpdateLinkExpiry(link, '')}
                            className="rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700"
                          >
                            Rendre permanent
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        <input
                          type="text"
                          readOnly
                          value={fullUrl}
                          className="flex-1 min-w-[200px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 font-mono-tabular"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(fullUrl);
                            setCopiedToken(link.token);
                            setTimeout(() => setCopiedToken(null), 2000);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {copiedToken === link.token ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          Copier
                        </button>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(
                            `Bonjour ${link.clientName}, voici le lien privé pour consulter et télécharger votre CV : ${fullUrl}`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                        <a
                          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(fullUrl)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          Facebook
                        </a>
                      </div>
                    </div>
                  );
                })
              )}

              {/* Client Account CVs waiting for unlock */}
              {clientCvs.length > 0 && (
                <div className="pt-4 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 font-display">
                    CV clients créés sur la plateforme ({clientCvs.length})
                  </h3>
                  {clientCvs.map((cvDoc) => {
                    const unlocked = cvDoc.status === 'unlocked';
                    return (
                      <div
                        key={cvDoc.id}
                        className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold text-slate-900">{cvDoc.title}</p>
                            <span
                              className={`text-xs font-semibold ${
                                unlocked ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {unlocked ? 'Déverrouillé' : 'En attente de paiement'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 font-mono-tabular mt-0.5">
                            Réf : {cvDoc.id}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleToggleUserCvLock(cvDoc)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white transition-colors ${
                            unlocked
                              ? 'bg-amber-600 hover:bg-amber-700'
                              : 'bg-emerald-600 hover:bg-emerald-700'
                          }`}
                        >
                          {unlocked ? (
                            <>
                              <Lock className="w-3.5 h-3.5" />
                              Reverrouiller
                            </>
                          ) : (
                            <>
                              <Unlock className="w-3.5 h-3.5" />
                              Déverrouiller
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: CLIENTS & COMMUNITY SOCIAL PROOF */}
        {activeTab === 'clients' && (() => {
          const previewTotal =
            Math.max(0, Math.floor(Number(startingCvCountInput) || 0)) +
            publicStats.realCvCount;
          const previewText = getSocialProofCopy(previewTotal);
          const term = clientSearch.trim().toLowerCase();
          const filteredClients = term
            ? unlockedClients.filter(
                (c) =>
                  c.clientName.toLowerCase().includes(term) ||
                  c.clientEmail.toLowerCase().includes(term) ||
                  c.templateName.toLowerCase().includes(term)
              )
            : unlockedClients;

          const uncountedLegacyCount =
            privateLinks.filter((l) => l.status === 'unlocked' && !l.countedInStats).length +
            clientCvs.filter((c) => c.status === 'unlocked' && !c.countedInStats).length;

          const formatClientDate = (raw: unknown): string => {
            const ms = parseTimestampMs(raw);
            if (ms === null) return 'À l’instant';
            return new Date(ms).toLocaleString('fr-FR', {
              dateStyle: 'short',
              timeStyle: 'short',
            });
          };

          return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Settings Form: Starting Counter & WhatsApp Community Link */}
              <form
                onSubmit={handleSavePublicStats}
                className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-blue-700" />
                  <h2 className="text-base font-bold text-slate-900 font-display">
                    Compteur public & Communauté WhatsApp
                  </h2>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                  <div>
                    <p className="text-[11px] text-slate-500">Avant l’app</p>
                    <p className="text-base font-bold text-slate-900 font-mono-tabular">
                      {Math.max(0, Math.floor(Number(startingCvCountInput) || 0))}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Déverrouillés</p>
                    <p className="text-base font-bold text-emerald-700 font-mono-tabular">
                      {publicStats.realCvCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Total affiché</p>
                    <p className="text-base font-extrabold text-blue-700 font-mono-tabular">
                      {getExactTotalCvCount({
                        startingCvCount: Number(startingCvCountInput) || 0,
                        realCvCount: publicStats.realCvCount,
                      })}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    CV réalisés avant l’application (réels uniquement)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10000000}
                    step={1}
                    value={startingCvCountInput}
                    onChange={(e) => setStartingCvCountInput(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Nombre de départ exact ajouté aux CV déverrouillés sur la plateforme.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Lien du groupe ou de la chaîne WhatsApp de la communauté
                  </label>
                  <input
                    type="url"
                    value={whatsappCommunityUrlInput}
                    onChange={(e) => setWhatsappCommunityUrlInput(e.target.value)}
                    placeholder="https://chat.whatsapp.com/... ou https://whatsapp.com/channel/..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Si ce champ est vide, le bouton « Rejoindre la communauté » est masqué partout.
                  </p>
                </div>

                <div className="rounded-xl bg-[#0F172A] text-white p-3 space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#C9A24D]">
                    Aperçu du bandeau public
                  </p>
                  <p className="text-xs font-medium">{previewText}</p>
                </div>

                <button
                  type="submit"
                  disabled={savingPublicStats}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {savingPublicStats && <Loader2 className="w-4 h-4 animate-spin" />}
                  Enregistrer le compteur et le lien
                </button>

                {publicStatsSavedMsg && (
                  <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                    {publicStatsSavedMsg}
                  </p>
                )}
                {publicStatsErrorMsg && (
                  <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                    {publicStatsErrorMsg}
                  </p>
                )}
              </form>

              {/* Right Column: Private Admin Client List */}
              <div className="lg:col-span-7 space-y-3">
                <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 font-display">
                        Liste des clients déverrouillés ({filteredClients.length})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Visible uniquement par l’administrateur. Aucun nom n’est affiché publiquement.
                      </p>
                    </div>
                    <div className="relative w-full sm:w-64">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={clientSearch}
                        onChange={(e) => setClientSearch(e.target.value)}
                        placeholder="Nom, e-mail ou modèle..."
                        className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  {uncountedLegacyCount > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-amber-900">
                        {uncountedLegacyCount} CV déjà déverrouillé(s) avant la mise en place du compteur ne figure(nt) pas encore dans cette liste.
                      </p>
                      <button
                        type="button"
                        disabled={syncingLegacyClients}
                        onClick={() => void handleSyncLegacyUnlockedClients()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {syncingLegacyClients && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Synchroniser maintenant
                      </button>
                    </div>
                  )}

                  {filteredClients.length === 0 ? (
                    <p className="text-xs text-slate-500 py-8 text-center">
                      Aucun client déverrouillé enregistré pour le moment.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            <th className="py-2 pr-3">Nom</th>
                            <th className="py-2 pr-3">E-mail</th>
                            <th className="py-2 pr-3">Date</th>
                            <th className="py-2">Modèle</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredClients.map((client) => (
                            <tr key={client.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 pr-3 font-semibold text-slate-900">
                                {client.clientName}
                              </td>
                              <td className="py-2.5 pr-3 text-slate-600">
                                {client.clientEmail || '—'}
                              </td>
                              <td className="py-2.5 pr-3 text-slate-600 font-mono-tabular whitespace-nowrap">
                                {formatClientDate(client.unlockedAt)}
                              </td>
                              <td className="py-2.5 text-slate-800 font-medium">
                                {client.templateName}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB: ADAPTATIONS & QUOTA MANAGEMENT */}
        {activeTab === 'adaptations' && (() => {
          const defaultIncluded =
            adaptationSettings?.includedAdaptations ?? DEFAULT_ADAPTATION_SETTINGS.includedAdaptations;
          const defaultMaxRecharges =
            adaptationSettings?.maxRecharges ?? DEFAULT_ADAPTATION_SETTINGS.maxRecharges;

          type UnifiedCvTarget = {
            colName: 'privateLinks' | 'userCvs';
            id: string;
            key: string;
            displayClientName: string;
            cvTitle: string;
            status: 'locked' | 'unlocked';
            adaptationsRemaining: number;
            rechargesUsed: number;
            unlimitedAdaptations: boolean;
            rechargeRequested: boolean;
          };

          const allTargets: UnifiedCvTarget[] = [
            ...privateLinks.map((link) => ({
              colName: 'privateLinks' as const,
              id: link.token,
              key: `privateLinks:${link.token}`,
              displayClientName: link.clientName || link.cvData?.fullName || 'Client lien privé',
              cvTitle: link.title || link.cvData?.headline || 'CV',
              status: link.status,
              adaptationsRemaining:
                typeof link.adaptationsRemaining === 'number'
                  ? link.adaptationsRemaining
                  : defaultIncluded,
              rechargesUsed: typeof link.rechargesUsed === 'number' ? link.rechargesUsed : 0,
              unlimitedAdaptations: Boolean(link.unlimitedAdaptations),
              rechargeRequested: Boolean(link.rechargeRequested),
            })),
            ...clientCvs.map((cvDoc) => ({
              colName: 'userCvs' as const,
              id: cvDoc.id,
              key: `userCvs:${cvDoc.id}`,
              displayClientName: cvDoc.cvData?.fullName || cvDoc.title || 'Client compte',
              cvTitle: cvDoc.title || cvDoc.cvData?.headline || 'CV',
              status: cvDoc.status,
              adaptationsRemaining:
                typeof cvDoc.adaptationsRemaining === 'number'
                  ? cvDoc.adaptationsRemaining
                  : defaultIncluded,
              rechargesUsed: typeof cvDoc.rechargesUsed === 'number' ? cvDoc.rechargesUsed : 0,
              unlimitedAdaptations: Boolean(cvDoc.unlimitedAdaptations),
              rechargeRequested: Boolean(cvDoc.rechargeRequested),
            })),
          ];

          const pendingTargets = allTargets.filter((item) => item.rechargeRequested);
          const term = adaptSearch.trim().toLowerCase();
          const filteredTargets = term
            ? allTargets.filter(
                (item) =>
                  item.displayClientName.toLowerCase().includes(term) ||
                  item.cvTitle.toLowerCase().includes(term) ||
                  item.id.toLowerCase().includes(term)
              )
            : allTargets;

          const formatLogDate = (raw: unknown): string => {
            if (!raw) return 'À l’instant';
            if (typeof raw === 'object' && raw !== null && 'toDate' in raw) {
              const fn = (raw as { toDate?: () => Date }).toDate;
              if (typeof fn === 'function') {
                return fn().toLocaleString('fr-FR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                });
              }
            }
            if (typeof raw === 'string' || typeof raw === 'number') {
              const d = new Date(raw);
              if (!Number.isNaN(d.getTime())) {
                return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
              }
            }
            return 'Horodatage serveur';
          };

          return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Settings Form */}
              <form
                onSubmit={handleSaveAdaptationSettings}
                className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-blue-700" />
                  <h2 className="text-base font-bold text-slate-900 font-display">
                    Réglages des adaptations
                  </h2>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Modifiez le quota inclus, le tarif de recharge et le plafond. Tout changement
                  s’applique immédiatement sans modifier le code.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Adaptations incluses par CV
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={includedAdaptations}
                    onChange={(e) => setIncludedAdaptations(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Prix d’une recharge ({commerce.primaryCurrency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step="any"
                    required
                    value={rechargePriceAmount}
                    onChange={(e) => setRechargePriceAmount(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Affiché aux clients :{' '}
                    <span className="font-semibold text-slate-800">
                      {formatCurrencyAmount(Number(rechargePriceAmount) || 0, commerce.primaryCurrency)}
                    </span>
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre maximal de recharges par CV
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    required
                    value={maxRecharges}
                    onChange={(e) => setMaxRecharges(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingAdaptSettings}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {savingAdaptSettings && <Loader2 className="w-4 h-4 animate-spin" />}
                  Enregistrer les réglages
                </button>

                {adaptSavedMsg && (
                  <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                    {adaptSavedMsg}
                  </p>
                )}
              </form>

              {/* Right Column: Pending Requests + Searchable CV List */}
              <div className="lg:col-span-8 space-y-5">
                {pendingTargets.length > 0 && (
                  <div className="rounded-2xl bg-amber-50/90 border border-amber-200 p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-700" />
                      <h3 className="text-sm font-bold text-amber-950 font-display">
                        Recharges en attente de validation ({pendingTargets.length})
                      </h3>
                    </div>
                    <div className="space-y-2.5">
                      {pendingTargets.map((item) => {
                        const qty = Math.max(1, customDeltas[item.key] ?? 1);
                        const busy = adaptActionKey === item.key;
                        return (
                          <div
                            key={`pending-${item.key}`}
                            className="rounded-xl bg-white border border-amber-200 p-3 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div>
                              <p className="text-xs font-bold text-slate-900">
                                {item.displayClientName} — {item.cvTitle}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5 font-mono-tabular">
                                Restantes : {item.adaptationsRemaining} · Recharges :{' '}
                                {item.rechargesUsed}/{defaultMaxRecharges}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="text-[11px] font-semibold text-slate-600">
                                Créditer :
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={qty}
                                onChange={(e) =>
                                  setCustomDeltas((prev) => ({
                                    ...prev,
                                    [item.key]: Math.max(1, Number(e.target.value) || 1),
                                  }))
                                }
                                className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-xs font-mono-tabular text-center"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleAdjustAdaptations({
                                    colName: item.colName,
                                    docId: item.id,
                                    currentRemaining: item.adaptationsRemaining,
                                    currentRecharges: item.rechargesUsed,
                                    delta: qty,
                                    incrementRecharge: true,
                                    note: `Recharge validée (+${qty} adaptation${qty > 1 ? 's' : ''})`,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Valider (+{qty})
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleDismissRechargeRequest(item.colName, item.id)
                                }
                                className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                              >
                                Ignorer
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Search Box */}
                <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 font-display">
                      Suivi des CV et quotas ({filteredTargets.length})
                    </h3>
                    <div className="relative w-full sm:w-72">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={adaptSearch}
                        onChange={(e) => setAdaptSearch(e.target.value)}
                        placeholder="Rechercher par nom du client..."
                        className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  {filteredTargets.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      Aucun CV trouvé pour cette recherche.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {filteredTargets.map((item) => {
                        const qty = Math.max(1, customDeltas[item.key] ?? 1);
                        const asRecharge = Boolean(countAsRechargeMap[item.key]);
                        const busy = adaptActionKey === item.key;
                        const isLogsOpen = openLogsKey === item.key;
                        const logs = logsByTarget[item.key] || [];
                        const loadingLogs = loadingLogsKey === item.key;

                        return (
                          <div
                            key={item.key}
                            className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-bold text-slate-900">
                                    {item.displayClientName}
                                  </p>
                                  <span className="text-[11px] font-semibold text-slate-500 bg-white border border-slate-200 rounded-md px-2 py-0.5">
                                    {item.colName === 'privateLinks' ? 'Lien privé' : 'Compte client'}
                                  </span>
                                  {item.unlimitedAdaptations && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md px-2 py-0.5">
                                      <InfinityIcon className="w-3 h-3" />
                                      Illimité exceptionnel
                                    </span>
                                  )}
                                  {item.rechargeRequested && (
                                    <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-300 rounded-md px-2 py-0.5">
                                      Paiement signalé
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-600 mt-0.5">{item.cvTitle}</p>
                              </div>

                              <div className="text-right font-mono-tabular">
                                <p className="text-xs font-bold text-slate-900">
                                  {item.unlimitedAdaptations
                                    ? 'Adaptations : Illimité'
                                    : `Adaptations restantes : ${item.adaptationsRemaining}`}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  Recharges : {item.rechargesUsed}/{defaultMaxRecharges}
                                </p>
                              </div>
                            </div>

                            {/* Action Controls */}
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80">
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={qty}
                                onChange={(e) =>
                                  setCustomDeltas((prev) => ({
                                    ...prev,
                                    [item.key]: Math.max(1, Number(e.target.value) || 1),
                                  }))
                                }
                                aria-label="Nombre d'adaptations"
                                className="w-16 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono-tabular text-center"
                              />

                              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 mr-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={asRecharge}
                                  onChange={(e) =>
                                    setCountAsRechargeMap((prev) => ({
                                      ...prev,
                                      [item.key]: e.target.checked,
                                    }))
                                  }
                                />
                                Compter comme recharge
                              </label>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleAdjustAdaptations({
                                    colName: item.colName,
                                    docId: item.id,
                                    currentRemaining: item.adaptationsRemaining,
                                    currentRecharges: item.rechargesUsed,
                                    delta: qty,
                                    incrementRecharge: asRecharge,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-xl bg-blue-700 hover:bg-blue-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Ajouter des adaptations
                              </button>

                              <button
                                type="button"
                                disabled={busy || item.adaptationsRemaining <= 0}
                                onClick={() =>
                                  void handleAdjustAdaptations({
                                    colName: item.colName,
                                    docId: item.id,
                                    currentRemaining: item.adaptationsRemaining,
                                    currentRecharges: item.rechargesUsed,
                                    delta: -qty,
                                    incrementRecharge: false,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40"
                              >
                                <Minus className="w-3.5 h-3.5" />
                                Retirer
                              </button>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleToggleUnlimited(
                                    item.colName,
                                    item.id,
                                    item.unlimitedAdaptations,
                                    item.adaptationsRemaining
                                  )
                                }
                                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold border transition-colors ${
                                  item.unlimitedAdaptations
                                    ? 'bg-indigo-700 border-indigo-700 text-white hover:bg-indigo-800'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <InfinityIcon className="w-3.5 h-3.5" />
                                {item.unlimitedAdaptations
                                  ? 'Désactiver l’illimité'
                                  : 'Débloquer au-delà de la limite'}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleToggleLogs(item.colName, item.id)}
                                className="ml-auto inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <History className="w-3.5 h-3.5" />
                                {isLogsOpen ? 'Masquer l’historique' : 'Historique'}
                              </button>
                            </div>

                            {/* Expandable Dated Logs */}
                            {isLogsOpen && (
                              <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                  Historique des adaptations et crédits
                                </p>
                                {loadingLogs ? (
                                  <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    Chargement de l’historique...
                                  </div>
                                ) : logs.length === 0 ? (
                                  <p className="text-xs text-slate-500 py-1">
                                    Aucun mouvement enregistré pour le moment.
                                  </p>
                                ) : (
                                  <div className="divide-y divide-slate-100">
                                    {logs.map((entry, idx) => (
                                      <div
                                        key={entry.id || idx}
                                        className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                                      >
                                        <div>
                                          <p className="font-medium text-slate-800">{entry.note}</p>
                                          <p className="text-[11px] text-slate-400">
                                            {formatLogDate(entry.createdAt)}
                                          </p>
                                        </div>
                                        <div className="text-right font-mono-tabular">
                                          <span
                                            className={`font-bold ${
                                              entry.delta > 0
                                                ? 'text-emerald-700'
                                                : entry.delta < 0
                                                ? 'text-rose-700'
                                                : 'text-indigo-700'
                                            }`}
                                          >
                                            {entry.delta > 0
                                              ? `+${entry.delta}`
                                              : entry.delta < 0
                                              ? `${entry.delta}`
                                              : '0'}
                                          </span>
                                          <span className="text-[11px] text-slate-500 ml-2">
                                            {entry.balanceAfter === -1
                                              ? 'Solde : Illimité'
                                              : `Solde : ${entry.balanceAfter}`}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB: INTERVIEWS & EVALUATION QUOTAS */}
        {activeTab === 'interviews' && (() => {
          const defaultPerRecharge = Math.max(
            1,
            interviewSettings?.evaluationsPerRecharge ??
              DEFAULT_INTERVIEW_SETTINGS.evaluationsPerRecharge
          );
          const pendingEvalSessions = interviewSessionsList.filter((s) => s.rechargeRequested);
          const evalTerm = evalSearch.trim().toLowerCase();
          const filteredEvalSessions = evalTerm
            ? interviewSessionsList.filter(
                (s) =>
                  (s.clientName || '').toLowerCase().includes(evalTerm) ||
                  (s.userEmail || '').toLowerCase().includes(evalTerm) ||
                  (s.jobTitle || '').toLowerCase().includes(evalTerm) ||
                  (s.cvTitle || '').toLowerCase().includes(evalTerm)
              )
            : interviewSessionsList;

          return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Settings Form */}
              <form
                onSubmit={handleSaveInterviewSettings}
                className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-blue-700" />
                  <h2 className="text-base font-bold text-slate-900 font-display">
                    Réglages des entretiens
                  </h2>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Configurez le nombre d’évaluations incluses par offre, le tarif d’une recharge et
                  le nombre d’évaluations ajoutées lors d’une recharge.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Évaluations incluses par offre
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={includedEvaluationsInput}
                    onChange={(e) => setIncludedEvaluationsInput(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Prix d’une recharge d’évaluations ({commerce.primaryCurrency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step="any"
                    required
                    value={evalRechargePriceInput}
                    onChange={(e) => setEvalRechargePriceInput(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Affiché aux clients :{' '}
                    <span className="font-semibold text-slate-800">
                      {formatCurrencyAmount(
                        Number(evalRechargePriceInput) || 0,
                        commerce.primaryCurrency
                      )}
                    </span>
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Évaluations ajoutées par recharge
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={evaluationsPerRechargeInput}
                    onChange={(e) => setEvaluationsPerRechargeInput(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingInterviewSettings}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {savingInterviewSettings && <Loader2 className="w-4 h-4 animate-spin" />}
                  Enregistrer les réglages
                </button>

                {interviewSavedMsg && (
                  <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                    {interviewSavedMsg}
                  </p>
                )}
              </form>

              {/* Right Column: Pending Requests + Searchable Interview Sessions */}
              <div className="lg:col-span-8 space-y-5">
                {pendingEvalSessions.length > 0 && (
                  <div className="rounded-2xl bg-amber-50/90 border border-amber-200 p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-700" />
                      <h3 className="text-sm font-bold text-amber-950 font-display">
                        Recharges d’évaluations en attente ({pendingEvalSessions.length})
                      </h3>
                    </div>
                    <div className="space-y-2.5">
                      {pendingEvalSessions.map((session) => {
                        const rowKey = `${session.userId}:${session.id}`;
                        const qty = Math.max(1, evalCustomDeltas[rowKey] ?? defaultPerRecharge);
                        const busy = evalActionKey === rowKey;
                        const currentRem =
                          typeof session.evaluationsRemaining === 'number'
                            ? session.evaluationsRemaining
                            : 0;
                        return (
                          <div
                            key={`pending-eval-${rowKey}`}
                            className="rounded-xl bg-white border border-amber-200 p-3 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div>
                              <p className="text-xs font-bold text-slate-900">
                                {session.clientName || session.userEmail || 'Client'} —{' '}
                                {session.jobTitle}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5 font-mono-tabular">
                                CV : {session.cvTitle || 'CV'} · Restantes : {currentRem} ·
                                Utilisées : {session.evaluationsUsed || 0}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="text-[11px] font-semibold text-slate-600">
                                Créditer :
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={100}
                                value={qty}
                                onChange={(e) =>
                                  setEvalCustomDeltas((prev) => ({
                                    ...prev,
                                    [rowKey]: Math.max(1, Number(e.target.value) || 1),
                                  }))
                                }
                                className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-xs font-mono-tabular text-center"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleAdjustInterviewEvaluations({
                                    userId: session.userId,
                                    sessionId: session.id,
                                    currentRemaining: currentRem,
                                    delta: qty,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Valider (+{qty})
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleDismissInterviewRecharge(session.userId, session.id)
                                }
                                className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                              >
                                Ignorer
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 font-display">
                      Préparations et quotas d’entretien ({filteredEvalSessions.length})
                    </h3>
                    <div className="relative w-full sm:w-72">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={evalSearch}
                        onChange={(e) => setEvalSearch(e.target.value)}
                        placeholder="Rechercher par client, offre ou e-mail..."
                        className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  {filteredEvalSessions.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      Aucune préparation d’entretien trouvée.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {filteredEvalSessions.map((session) => {
                        const rowKey = `${session.userId}:${session.id}`;
                        const qty = Math.max(1, evalCustomDeltas[rowKey] ?? defaultPerRecharge);
                        const busy = evalActionKey === rowKey;
                        const currentRem =
                          typeof session.evaluationsRemaining === 'number'
                            ? session.evaluationsRemaining
                            : 0;
                        const evaluatedCount = Object.keys(session.evaluations || {}).length;
                        const unlimited = Boolean(session.unlimitedEvaluations);

                        return (
                          <div
                            key={rowKey}
                            className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-bold text-slate-900">
                                    {session.clientName || session.userEmail || 'Client'}
                                  </p>
                                  {session.userEmail && (
                                    <span className="text-[11px] text-slate-500 bg-white border border-slate-200 rounded-md px-2 py-0.5">
                                      {session.userEmail}
                                    </span>
                                  )}
                                  {unlimited && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md px-2 py-0.5">
                                      <InfinityIcon className="w-3 h-3" />
                                      Illimité
                                    </span>
                                  )}
                                  {session.rechargeRequested && (
                                    <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-300 rounded-md px-2 py-0.5">
                                      Paiement signalé
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs font-semibold text-slate-700 mt-0.5">
                                  Offre : {session.jobTitle}
                                  {session.cvTitle ? ` · CV : ${session.cvTitle}` : ''}
                                </p>
                              </div>

                              <div className="text-right font-mono-tabular">
                                <p className="text-xs font-bold text-slate-900">
                                  {unlimited
                                    ? 'Évaluations : Illimité'
                                    : `Évaluations restantes : ${currentRem}`}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  Utilisées : {session.evaluationsUsed || 0} · Réponses évaluées :{' '}
                                  {evaluatedCount}/{session.questions?.length || 0}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80">
                              <input
                                type="number"
                                min={1}
                                max={100}
                                value={qty}
                                onChange={(e) =>
                                  setEvalCustomDeltas((prev) => ({
                                    ...prev,
                                    [rowKey]: Math.max(1, Number(e.target.value) || 1),
                                  }))
                                }
                                aria-label="Nombre d'évaluations"
                                className="w-16 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono-tabular text-center"
                              />

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleAdjustInterviewEvaluations({
                                    userId: session.userId,
                                    sessionId: session.id,
                                    currentRemaining: currentRem,
                                    delta: qty,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-xl bg-blue-700 hover:bg-blue-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Ajouter (+{qty})
                              </button>

                              <button
                                type="button"
                                disabled={busy || currentRem <= 0}
                                onClick={() =>
                                  void handleAdjustInterviewEvaluations({
                                    userId: session.userId,
                                    sessionId: session.id,
                                    currentRemaining: currentRem,
                                    delta: -qty,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40"
                              >
                                <Minus className="w-3.5 h-3.5" />
                                Retirer
                              </button>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleToggleInterviewUnlimited(
                                    session.userId,
                                    session.id,
                                    unlimited
                                  )
                                }
                                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold border transition-colors ${
                                  unlimited
                                    ? 'bg-indigo-700 border-indigo-700 text-white hover:bg-indigo-800'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <InfinityIcon className="w-3.5 h-3.5" />
                                {unlimited ? 'Désactiver l’illimité' : 'Illimité exceptionnel'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB: COMMANDES & DÉBLOCAGE */}
        {activeTab === 'orders' && (() => {
          const term = orderSearch.trim().toLowerCase();
          const filteredOrders = adminOrders.filter((ord) => {
            if (orderStatusFilter === 'pending' && ord.status === 'unlocked') return false;
            if (orderStatusFilter === 'unlocked' && ord.status !== 'unlocked') return false;
            if (!term) return true;
            return (
              (ord.clientName || '').toLowerCase().includes(term) ||
              (ord.userEmail || '').toLowerCase().includes(term) ||
              (ord.clientContact || '').toLowerCase().includes(term) ||
              (ord.offerTitle || '').toLowerCase().includes(term) ||
              (ord.promoCode || '').toLowerCase().includes(term) ||
              ord.id.toLowerCase().includes(term)
            );
          });

          return (
            <div className="space-y-6">
              <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 font-display">
                      Commandes clients & validation des paiements
                    </h2>
                    <p className="text-xs text-slate-500">
                      Vérifiez le montant exact calculé côté serveur, le code promo éventuel, puis débloquez en un clic.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="Rechercher nom, code, e-mail..."
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                    />
                    <select
                      value={orderStatusFilter}
                      onChange={(e) =>
                        setOrderStatusFilter(e.target.value as 'all' | 'pending' | 'unlocked')
                      }
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold"
                    >
                      <option value="all">Toutes ({adminOrders.length})</option>
                      <option value="pending">
                        En attente ({adminOrders.filter((o) => o.status !== 'unlocked').length})
                      </option>
                      <option value="unlocked">
                        Débloquées ({adminOrders.filter((o) => o.status === 'unlocked').length})
                      </option>
                    </select>
                  </div>
                </div>

                {orderNotice && (
                  <p className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                    {orderNotice}
                  </p>
                )}

                {filteredOrders.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Aucune commande trouvée.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {filteredOrders.map((ord) => {
                      const isUnlocked = ord.status === 'unlocked';
                      const appliedAmt =
                        typeof ord.appliedPriceAmount === 'number' ? ord.appliedPriceAmount : 0;
                      const normalAmt =
                        typeof ord.normalPriceAmount === 'number'
                          ? ord.normalPriceAmount
                          : appliedAmt;
                      const hasPromo = Boolean(ord.promoCode) || appliedAmt < normalAmt;
                      const tampered = Boolean(tamperedOrderIds[ord.id]);
                      return (
                        <div
                          key={ord.id}
                          className="rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900">
                                {ord.clientName || 'Client Elite CV'}
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="font-semibold text-blue-700">
                                {ord.offerTitle}
                              </span>
                              {ord.promoCode && (
                                <span className="rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                  Code {ord.promoCode}
                                </span>
                              )}
                              {tampered && (
                                <span className="rounded-md bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                  Sceau serveur invalide
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {ord.userEmail || ord.clientContact || 'Contact non précisé'} ·{' '}
                              Réf : <span className="font-mono-tabular">{ord.id}</span>
                              {ord.targetType ? ` · Cible : ${ord.targetType}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <div className="text-right font-mono-tabular">
                              {hasPromo && (
                                <div className="text-[10px] text-slate-400 line-through">
                                  Normal : {formatCurrencyAmount(normalAmt, commerce.primaryCurrency)}
                                </div>
                              )}
                              <div className="font-bold text-slate-900">
                                À encaisser :{' '}
                                {formatCurrencyAmount(appliedAmt, commerce.primaryCurrency)}
                              </div>
                            </div>

                            {isUnlocked ? (
                              <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 font-bold text-emerald-800">
                                <Check className="w-3.5 h-3.5" />
                                Débloquée
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleUnlockOrder(ord)}
                                disabled={orderUnlockBusyId === ord.id}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 font-bold text-white shadow-xs disabled:opacity-50"
                              >
                                {orderUnlockBusyId === ord.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Unlock className="w-3.5 h-3.5" />
                                )}
                                Débloquer
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Standalone Cover Letters direct lock/unlock control */}
              <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 font-display">
                  Lettres de motivation seules enregistrées ({adminCoverLetters.length})
                </h3>
                {adminCoverLetters.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucune lettre enregistrée.</p>
                ) : (
                  <div className="space-y-2">
                    {adminCoverLetters.map((letter) => {
                      const unlocked = letter.status === 'unlocked';
                      return (
                        <div
                          key={letter.id}
                          className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <p className="font-bold text-slate-900">
                              {letter.formData?.fullName || letter.title} —{' '}
                              {letter.formData?.targetJobTitle || 'Lettre'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {letter.formData?.companyName || 'Entreprise'} ·{' '}
                              {letter.userEmail || letter.id}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleCoverLetterLock(letter)}
                            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 font-bold border ${
                              unlocked
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                            }`}
                          >
                            {unlocked ? (
                              <>
                                <Unlock className="w-3.5 h-3.5" />
                                Débloquée
                              </>
                            ) : (
                              <>
                                <Lock className="w-3.5 h-3.5" />
                                Débloquer
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* TAB: CODES PROMO */}
        {activeTab === 'promos' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleSavePromoCode}
              className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 font-display">
                  {editingPromoCode ? `Modifier ${editingPromoCode}` : 'Créer un code promo'}
                </h2>
                {editingPromoId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPromoId(null);
                      setEditingPromoCode(null);
                      setPromoCodeInput('');
                      setPromoFixedOfferPrices({});
                      setPromoAppliesToIds([]);
                      setPromoError('');
                    }}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-900"
                  >
                    Nouveau
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Code promo *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={promoCodeInput}
                    onChange={(e) => {
                      setPromoCodeInput(e.target.value);
                      if (promoError) setPromoError('');
                    }}
                    placeholder="Écrivez le mot de votre choix"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold tracking-wide"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={promoActiveInput}
                      onChange={(e) => setPromoActiveInput(e.target.checked)}
                    />
                    Code actif
                  </label>
                </div>
              </div>

              <input
                type="text"
                value={promoDescInput}
                onChange={(e) => setPromoDescInput(e.target.value)}
                placeholder="Note affichée (facultatif)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Début (facultatif)
                  </label>
                  <input
                    type="datetime-local"
                    value={promoStartInput}
                    onChange={(e) => setPromoStartInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Fin / Expiration (facultatif)
                  </label>
                  <input
                    type="datetime-local"
                    value={promoEndInput}
                    onChange={(e) => setPromoEndInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Max utilisations totales
                  </label>
                  <input
                    type="number"
                    min={1}
                    placeholder="Illimité"
                    value={promoMaxTotalInput}
                    onChange={(e) => setPromoMaxTotalInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Max par client
                  </label>
                  <input
                    type="number"
                    min={1}
                    placeholder="Illimité"
                    value={promoMaxClientInput}
                    onChange={(e) => setPromoMaxClientInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-mono-tabular"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mode de tarification promo
                </label>
                <select
                  value={promoPricingMode}
                  onChange={(e) => setPromoPricingMode(e.target.value as PromoPricingMode)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
                >
                  <option value="fixed_prices">
                    Prix promo exact par offre (Recommandé)
                  </option>
                  <option value="fixed_discount">Réduction fixe en {commerce.primaryCurrency}</option>
                  <option value="percent_discount">Réduction en pourcentage (%)</option>
                </select>
              </div>

              {promoPricingMode === 'fixed_prices' ? (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold text-slate-700">
                    Saisissez le prix promo pour les offres concernées (laissez vide si non concernée) :
                  </p>
                  {adminOffersList
                    .filter((o) => !o.archived)
                    .map((o) => (
                    <div key={o.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-slate-800">
                        {o.title} ({formatCurrencyAmount(o.priceAmount, commerce.primaryCurrency)})
                      </span>
                      <input
                        type="number"
                        min={0}
                        placeholder="Prix promo"
                        value={promoFixedOfferPrices[o.id] ?? ''}
                        onChange={(e) =>
                          setPromoFixedOfferPrices((prev) => ({
                            ...prev,
                            [o.id]: e.target.value,
                          }))
                        }
                        className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono-tabular"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {promoPricingMode === 'percent_discount' ? (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Réduction (%)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={promoPercentInput}
                        onChange={(e) => setPromoPercentInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Réduction fixe ({commerce.primaryCurrency})
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={promoFixedDiscountInput}
                        onChange={(e) => setPromoFixedDiscountInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-slate-700">
                      Offres ciblées (aucune cochée = toutes les offres) :
                    </p>
                    {adminOffersList
                      .filter((o) => !o.archived)
                      .map((o) => {
                      const checked = promoAppliesToIds.includes(o.id);
                      return (
                        <label key={o.id} className="flex items-center gap-2 text-xs text-slate-800">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setPromoAppliesToIds((prev) => [...prev, o.id]);
                              } else {
                                setPromoAppliesToIds((prev) => prev.filter((id) => id !== o.id));
                              }
                            }}
                          />
                          {o.title}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {promoError && (
                <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                  {promoError}
                </p>
              )}
              {promoNotice && (
                <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                  {promoNotice}
                </p>
              )}

              <button
                type="submit"
                disabled={savingPromo}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-60"
              >
                {savingPromo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingPromoCode ? 'Mettre à jour le code' : 'Enregistrer le code promo'}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {promoCodesList.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
                  Aucun code promo créé pour le moment.
                </div>
              ) : (
                promoCodesList.map((promo) => {
                  const promoKey = promo.id || promo.code;
                  const cleanBase = effectivePublicBase.replace(/\/+$/, '');
                  const promoUrl = `${cleanBase}/?promo=${encodeURIComponent(promo.code)}`;
                  const ordersForCode = adminOrders.filter(
                    (o) => normalizePromoCode(o.promoCode || '') === normalizePromoCode(promo.code)
                  );
                  const totalSaved = ordersForCode.reduce(
                    (acc, o) => acc + (typeof o.discountAmount === 'number' ? o.discountAmount : 0),
                    0
                  );
                  const isExpanded = expandedPromoOrders === promoKey;

                  return (
                    <div
                      key={promoKey}
                      className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-extrabold tracking-wide text-slate-900 font-mono-tabular">
                              {promo.code}
                            </span>
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                                promo.active
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {promo.active ? 'Actif' : 'Inactif'}
                            </span>
                            <span className="text-xs text-slate-500 font-mono-tabular">
                              {ordersForCode.length} commande(s)
                              {promo.maxTotalUses ? ` / max ${promo.maxTotalUses}` : ''}
                            </span>
                          </div>
                          {promo.description && (
                            <p className="text-xs text-slate-600 mt-0.5">{promo.description}</p>
                          )}
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {promo.pricingMode === 'fixed_prices'
                              ? `Prix fixes sur ${Object.keys(promo.fixedOfferPrices || {}).length} offre(s)`
                              : promo.pricingMode === 'percent_discount'
                              ? `-${promo.discountValue || 0}%`
                              : `-${formatCurrencyAmount(
                                  promo.discountValue || 0,
                                  commerce.primaryCurrency
                                )}`}
                            {totalSaved > 0
                              ? ` · Remises accordées : ${formatCurrencyAmount(
                                  totalSaved,
                                  commerce.primaryCurrency
                                )}`
                              : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(promoUrl);
                              setCopiedPromoCode(promoKey);
                              setTimeout(() => setCopiedPromoCode(null), 2000);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            {copiedPromoCode === promoKey ? 'Lien copié !' : 'Copier'}
                          </button>
                          <a
                            href={buildWhatsAppUrl(
                              '',
                              `Profitez de notre offre spéciale avec le code promo ${promo.code} sur Elite CV : ${promoUrl}`
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            Envoyer sur WhatsApp
                          </a>
                        </div>
                      </div>

                      <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-[11px] font-mono-tabular text-slate-600 truncate">
                        {promoUrl}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleTogglePromoActive(promo)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {promo.active ? 'Désactiver' : 'Activer'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPromoId(promoKey);
                              setEditingPromoCode(promo.code);
                              setPromoCodeInput(promo.code);
                              setPromoActiveInput(promo.active);
                              setPromoStartInput(
                                promo.startAt
                                  ? formatDatetimeLocalValue(
                                      (typeof promo.startAt === 'string'
                                        ? Date.parse(promo.startAt)
                                        : parseTimestampMs(promo.startAt)) || Date.now()
                                    )
                                  : ''
                              );
                              setPromoEndInput(
                                promo.endAt
                                  ? formatDatetimeLocalValue(
                                      (typeof promo.endAt === 'string'
                                        ? Date.parse(promo.endAt)
                                        : parseTimestampMs(promo.endAt)) || Date.now()
                                    )
                                  : ''
                              );
                              setPromoMaxTotalInput(
                                promo.maxTotalUses ? String(promo.maxTotalUses) : ''
                              );
                              setPromoMaxClientInput(
                                promo.maxUsesPerClient ? String(promo.maxUsesPerClient) : ''
                              );
                              setPromoPricingMode(promo.pricingMode || 'fixed_prices');
                              const strPrices: Record<string, string> = {};
                              Object.entries(promo.fixedOfferPrices || {}).forEach(([k, v]) => {
                                strPrices[k] = String(v);
                              });
                              setPromoFixedOfferPrices(strPrices);
                              setPromoPercentInput(
                                promo.pricingMode === 'percent_discount'
                                  ? String(promo.discountValue || 0)
                                  : '0'
                              );
                              setPromoFixedDiscountInput(
                                promo.pricingMode === 'fixed_discount'
                                  ? String(promo.discountValue || 0)
                                  : '0'
                              );
                              setPromoAppliesToIds(promo.applicableOfferIds || []);
                              setPromoDescInput(promo.description || '');
                            }}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Modifier
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPromoOrders(isExpanded ? null : promoKey)
                            }
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                          >
                            {isExpanded
                              ? 'Masquer les commandes'
                              : `Voir les commandes (${ordersForCode.length})`}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeletePromo(promo)}
                          className="p-1.5 text-slate-400 hover:text-rose-600"
                          title="Supprimer ce code"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-xs">
                          {ordersForCode.length === 0 ? (
                            <p className="text-slate-500">Aucune commande n’a encore utilisé ce code.</p>
                          ) : (
                            ordersForCode.map((ord) => (
                              <div
                                key={ord.id}
                                className="flex items-center justify-between gap-2 bg-white rounded-lg border border-slate-200 px-2.5 py-1.5"
                              >
                                <span className="truncate font-medium text-slate-800">
                                  {ord.clientName || 'Client'} · {ord.offerTitle}
                                </span>
                                <span className="font-mono-tabular font-bold text-slate-900 shrink-0">
                                  {ord.priceLabel} ({ord.status === 'unlocked' ? 'Débloquée' : 'En attente'})
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 2: OFFERS / PRICING */}
        {activeTab === 'offers' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleSaveOffer}
              className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 font-display">
                  {editingOfferId ? 'Modifier cette offre' : 'Ajouter une offre tarifaire'}
                </h2>
                {editingOfferId && (
                  <span className="text-[11px] font-mono-tabular px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                    ID : {editingOfferId}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {editingOfferId
                  ? 'La mise à jour modifie uniquement cette offre. Toutes les autres offres restent intactes.'
                  : `Saisissez le prix en devise principale (${commerce.primaryCurrency}).`}
              </p>
              <input
                type="text"
                required
                placeholder="Titre (ex: Pack CV + lettre de motivation)"
                value={offerTitle}
                onChange={(e) => setOfferTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Description courte"
                value={offerDesc}
                onChange={(e) => setOfferDesc(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catégorie d’offre
                </label>
                <select
                  value={offerKindInput}
                  onChange={(e) => {
                    const nextKind = e.target.value as OfferKind;
                    setOfferKindInput(nextKind);
                    if (nextKind === 'full_pack') {
                      setOfferIncludeWord(true);
                      setOfferIncludeLetter(true);
                      setOfferIncludeInterview(true);
                      setOfferIncludeAdaptations(true);
                      if (!offerBadgeLabel.trim()) setOfferBadgeLabel('Le plus complet');
                    } else if (nextKind === 'pack') {
                      setOfferIncludeWord(true);
                      setOfferIncludeLetter(true);
                      setOfferIncludeInterview(false);
                      setOfferIncludeAdaptations(true);
                    } else if (nextKind === 'cv') {
                      setOfferIncludeWord(true);
                      setOfferIncludeLetter(false);
                      setOfferIncludeInterview(false);
                      setOfferIncludeAdaptations(true);
                    } else if (nextKind === 'cover_letter') {
                      setOfferIncludeWord(true);
                      setOfferIncludeLetter(true);
                      setOfferIncludeInterview(false);
                      setOfferIncludeAdaptations(false);
                      setOfferIncludeEnglishCv(false);
                    } else if (nextKind === 'english_cv') {
                      setOfferIncludeWord(true);
                      setOfferIncludeLetter(false);
                      setOfferIncludeInterview(false);
                      setOfferIncludeAdaptations(false);
                      setOfferIncludeEnglishCv(true);
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
                >
                  <option value="cover_letter">Lettre de motivation seule</option>
                  <option value="cv">CV seul / CV + adaptation</option>
                  <option value="english_cv">CV en anglais (Traduction IA)</option>
                  <option value="pack">Pack CV + lettre de motivation</option>
                  <option value="full_pack">
                    Pack complet (CV + Lettre + Entretien + Adaptations)
                  </option>
                  <option value="other">Autre offre (entretien, recharge...)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Montant ({commerce.primaryCurrency})
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={0}
                    required
                    placeholder={`Ex: ${defaultCvOffer?.priceAmount ?? 0}`}
                    value={offerPriceAmount}
                    onChange={(e) => setOfferPriceAmount(Number(e.target.value))}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                  <span className="text-xs font-bold text-blue-700 font-mono-tabular whitespace-nowrap">
                    {formatCurrencyAmount(offerPriceAmount, commerce.primaryCurrency)}
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Étiquette de mise en avant (facultative)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Le plus complet"
                  value={offerBadgeLabel}
                  onChange={(e) => setOfferBadgeLabel(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <textarea
                rows={3}
                placeholder="Avantages inclus (un par ligne)"
                value={offerFeatures}
                onChange={(e) => setOfferFeatures(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={offerIncludeWord}
                    onChange={(e) => setOfferIncludeWord(e.target.checked)}
                  />
                  Word (.docx) inclus
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={offerIncludeLetter}
                    onChange={(e) => setOfferIncludeLetter(e.target.checked)}
                  />
                  Lettre incluse
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={offerIncludeInterview}
                    onChange={(e) => setOfferIncludeInterview(e.target.checked)}
                  />
                  Entretien inclus
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={offerIncludeAdaptations}
                    onChange={(e) => setOfferIncludeAdaptations(e.target.checked)}
                  />
                  Adaptations incluses
                </label>
                <label className="flex items-center gap-1.5 col-span-2">
                  <input
                    type="checkbox"
                    checked={offerIncludeEnglishCv}
                    onChange={(e) => setOfferIncludeEnglishCv(e.target.checked)}
                  />
                  CV en anglais inclus (traduction IA + export EN)
                </label>
              </div>
                {offerTitle.trim() && (() => {
                  const formDupes = adminOffersList.filter(
                    (existing) =>
                      !existing.archived &&
                      existing.id !== editingOfferId &&
                      arePotentialDuplicateOffers(
                        {
                          ...existing,
                          id: editingOfferId || '__draft_offer__',
                          title: offerTitle,
                          priceAmount: Number(offerPriceAmount) || 0,
                        },
                        existing
                      )
                  );
                  if (formDupes.length === 0) return null;
                  return (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                      Doublon potentiel : une offre proche au même tarif existe déjà (
                      {formDupes.map((d) => `« ${d.title} »`).join(', ')}).
                    </div>
                  );
                })()}
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={savingOffer}
                  className="flex-1 rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {savingOffer
                    ? 'Enregistrement...'
                    : editingOfferId
                    ? 'Enregistrer les modifications'
                    : 'Ajouter l’offre'}
                </button>
                {editingOfferId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingOfferId(null);
                      setOfferTitle('');
                      setOfferDesc('');
                      setOfferPriceAmount(defaultCvOffer?.priceAmount ?? 0);
                      setOfferKindInput('cv');
                      setOfferFeatures('');
                      setOfferIncludeWord(true);
                      setOfferIncludeLetter(false);
                      setOfferIncludeInterview(false);
                      setOfferIncludeAdaptations(true);
                      setOfferIncludeEnglishCv(false);
                      setOfferBadgeLabel('');
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
                  >
                    Annuler
                  </button>
                )}
              </div>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {offerNotice && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                  {offerNotice}
                </div>
              )}
              {offerErrorMsg && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                  {offerErrorMsg}
                </div>
              )}

              {(() => {
                const visibleOffers = adminOffersList.filter((o) => !o.archived);
                const archivedOffers = adminOffersList.filter((o) => Boolean(o.archived));
                const missingDefaults = getMissingDefaultOffersForRecovery(
                  adminOffersList,
                  DEFAULT_OFFERS
                );
                const latestBackup = offerBackups[0] || null;
                const latestBackupMs = latestBackup ? parseTimestampMs(latestBackup.createdAt) : 0;
                const latestBackupDateText = latestBackupMs
                  ? new Date(latestBackupMs).toLocaleString('fr-FR', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })
                  : 'Date récente';

                const simplePackOffer = visibleOffers.find((o) => resolveOfferKind(o) === 'pack');
                const fullPackOffer = visibleOffers.find((o) => isFullPackOffer(o));
                const simplePackPricing = simplePackOffer
                  ? computePackPricing(visibleOffers, simplePackOffer, interviewSettings)
                  : computePackPricing(visibleOffers, undefined, interviewSettings);
                const fullPackPricing = fullPackOffer
                  ? computePackPricing(visibleOffers, fullPackOffer, interviewSettings)
                  : { isPack: true, normalPriceAmount: 0, packPriceAmount: 0, savingsAmount: 0 };
                const duplicateAnalysis = detectPotentialDuplicateOffers(visibleOffers);
                const displayedList =
                  offerFilterMode === 'archived' ? archivedOffers : visibleOffers;

                return (
                  <>
                    {duplicateAnalysis.groups.length > 0 && (
                      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-2.5 text-xs text-amber-950">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          <div className="space-y-1 flex-1 min-w-0">
                            <p className="font-bold text-amber-950">
                              Doublons potentiels détectés ({duplicateAnalysis.groups.length})
                            </p>
                            <p className="text-[11px] text-amber-900">
                              Ces offres ont le même prix et un nom très proche. Rien n’est supprimé
                              automatiquement : vérifiez et supprimez manuellement si besoin.
                            </p>
                          </div>
                        </div>
                        <div className="space-y-2">
                          {duplicateAnalysis.groups.map((grp) => (
                            <div
                              key={grp.key}
                              className="rounded-xl border border-amber-200 bg-white/85 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <p className="text-[11px] font-bold text-slate-900">
                                  {grp.offers.map((item) => `« ${item.title} »`).join(' · ')}
                                </p>
                                <p className="text-[11px] text-slate-600 font-mono-tabular">
                                  Même tarif :{' '}
                                  {formatCurrencyAmount(grp.priceAmount, commerce.primaryCurrency)}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {grp.offers.map((item) => (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setPendingDeleteOffer(item)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[11px] font-semibold text-rose-800"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    Supprimer « {item.title} »
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <p className="font-bold text-slate-900">
                            Économie Pack CV + lettre :{' '}
                            <span className="font-mono-tabular text-emerald-700">
                              {formatCurrencyAmount(
                                simplePackPricing.savingsAmount,
                                commerce.primaryCurrency
                              )}
                            </span>
                            {fullPackOffer && (
                              <>
                                {' · '}Pack complet :{' '}
                                <span className="font-mono-tabular text-emerald-700">
                                  {formatCurrencyAmount(
                                    fullPackPricing.savingsAmount,
                                    commerce.primaryCurrency
                                  )}
                                </span>
                              </>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Calculée automatiquement : valeur des éléments séparés − prix du pack
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {missingDefaults.length > 0 && (
                            <button
                              type="button"
                              onClick={() => void handleRecoverMissingDefaultOffers()}
                              disabled={resettingOffers}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 text-xs font-semibold text-blue-800"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${resettingOffers ? 'animate-spin' : ''}`}
                              />
                              Recréer uniquement les {missingDefaults.length} offre(s) manquante(s)
                            </button>
                          )}
                          {latestBackup && (
                            <button
                              type="button"
                              onClick={() => setPendingRestoreBackup(latestBackup)}
                              disabled={restoringBackup}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Restaurer la dernière sauvegarde
                            </button>
                          )}
                        </div>
                      </div>

                      {latestBackup && (
                        <p className="text-[11px] text-slate-500 border-t border-slate-200/80 pt-2">
                          Dernière sauvegarde automatique :{' '}
                          <span className="font-semibold text-slate-700">{latestBackupDateText}</span>{' '}
                          ({latestBackup.offerCount} offre(s) · {latestBackup.reason})
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setOfferFilterMode('current')}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition-colors ${
                          offerFilterMode === 'current'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Actives & désactivées ({visibleOffers.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setOfferFilterMode('archived')}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold border transition-colors ${
                          offerFilterMode === 'archived'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Archivées ({archivedOffers.length})
                      </button>
                    </div>

                    {displayedList.length === 0 ? (
                      <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
                        {offerFilterMode === 'archived'
                          ? 'Aucune offre archivée.'
                          : 'Aucune offre active ou désactivée pour le moment.'}
                      </div>
                    ) : (
                      displayedList.map((o) => {
                        const disp = getOfferPriceDisplay(o.priceAmount, commerce);
                        const kind = resolveOfferKind(o);
                        const fullPack = isFullPackOffer(o);
                        const badge = getOfferBadgeLabel(o);
                        const packPricing = computePackPricing(visibleOffers, o, interviewSettings);
                        const showPackSavings =
                          packPricing.isPack && packPricing.savingsAmount > 0;
                        const isSuspectedDuplicate = duplicateAnalysis.duplicateOfferIds.has(o.id);
                        return (
                          <div
                            key={o.id}
                            className={`rounded-2xl bg-white border p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                              o.archived
                                ? 'border-slate-200 bg-slate-50/70'
                                : isSuspectedDuplicate
                                ? 'border-amber-300 bg-amber-50/20'
                                : fullPack
                                ? 'border-[#C9A24D] ring-1 ring-[#C9A24D]/35'
                                : 'border-slate-200'
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="w-full sm:w-auto text-sm font-bold text-slate-900 break-words">
                                  {o.title}
                                </p>
                                {badge && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#0F172A] text-[#E2C275]">
                                    {badge}
                                  </span>
                                )}
                                {isSuspectedDuplicate && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900">
                                    Doublon potentiel
                                  </span>
                                )}
                                {showPackSavings && (
                                  <span className="text-xs line-through text-slate-400 font-mono-tabular">
                                    {formatCurrencyAmount(
                                      packPricing.normalPriceAmount,
                                      commerce.primaryCurrency
                                    )}
                                  </span>
                                )}
                                <span className="text-xs font-bold text-blue-700 font-mono-tabular">
                                  {disp.primaryText}
                                </span>
                                {disp.secondaryText && (
                                  <span className="text-[11px] text-slate-500 font-mono-tabular">
                                    ({disp.secondaryText})
                                  </span>
                                )}
                                {showPackSavings && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 font-mono-tabular">
                                    Économisez{' '}
                                    {formatCurrencyAmount(
                                      packPricing.savingsAmount,
                                      commerce.primaryCurrency
                                    )}
                                  </span>
                                )}
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                                  {kind === 'cover_letter'
                                    ? 'Lettre seule'
                                    : kind === 'full_pack'
                                    ? 'Pack complet'
                                    : kind === 'pack'
                                    ? 'Pack'
                                    : kind === 'english_cv'
                                    ? 'CV anglais'
                                    : kind === 'cv'
                                    ? 'CV'
                                    : 'Autre'}
                                </span>
                                {o.includeEnglishCv && kind !== 'english_cv' && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700">
                                    EN inclus
                                  </span>
                                )}
                                <span className="text-[10px] font-mono-tabular text-slate-400">
                                  #{o.id}
                                </span>
                                <span className="text-xs text-slate-400">·</span>
                                <span
                                  className={`text-xs font-semibold ${
                                    o.archived
                                      ? 'text-amber-700'
                                      : o.active
                                      ? 'text-emerald-700'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {o.archived ? 'Archivée' : o.active ? 'Active' : 'Désactivée'}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500">{o.description}</p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  const resolvedKind = resolveOfferKind(o);
                                  setEditingOfferId(o.id);
                                  setOfferTitle(o.title);
                                  setOfferDesc(o.description);
                                  setOfferPriceAmount(o.priceAmount);
                                  setOfferKindInput(resolvedKind);
                                  setOfferFeatures((o.features || []).join('\n'));
                                  setOfferIncludeWord(o.includeWord);
                                  setOfferIncludeLetter(o.includeCoverLetter);
                                  setOfferIncludeInterview(
                                    Boolean(o.includeInterviewPrep) || resolvedKind === 'full_pack'
                                  );
                                  setOfferIncludeAdaptations(
                                    o.includeAdaptations !== undefined
                                      ? o.includeAdaptations
                                      : resolvedKind === 'cv' ||
                                          resolvedKind === 'pack' ||
                                          resolvedKind === 'full_pack'
                                  );
                                  setOfferIncludeEnglishCv(
                                    Boolean(o.includeEnglishCv) || resolvedKind === 'english_cv'
                                  );
                                  setOfferBadgeLabel(o.badgeLabel || '');
                                }}
                                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Modifier
                              </button>
                              {!o.archived && (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleOfferActive(o)}
                                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  {o.active ? 'Désactiver' : 'Activer'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleToggleOfferArchive(o)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                {o.archived ? (
                                  <>
                                    <ArchiveRestore className="w-3.5 h-3.5" />
                                    Restaurer
                                  </>
                                ) : (
                                  <>
                                    <Archive className="w-3.5 h-3.5" />
                                    Archiver
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                title="Supprimer définitivement"
                                onClick={() => setPendingDeleteOffer(o)}
                                className="p-1.5 text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* TAB: DEVISES & PAIEMENT */}
        {activeTab === 'commerce' && (
          <form
            onSubmit={handleSaveCommerce}
            className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
          >
            <div className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 font-display">
                Devises & Taux de conversion manuels
              </h2>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Devise principale
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['FCFA', 'EUR', 'USD'] as CurrencyCode[]).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setPrimaryCurrency(code)}
                      className={`py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                        primaryCurrency === code
                          ? 'border-blue-700 bg-blue-50 text-blue-800'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {code === 'EUR' ? 'EUR (€)' : code === 'USD' ? 'USD ($)' : 'FCFA'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Devises secondaires à afficher en petit sous le prix
                </label>
                <div className="flex flex-wrap gap-3">
                  {(['FCFA', 'EUR', 'USD'] as CurrencyCode[])
                    .filter((c) => c !== primaryCurrency)
                    .map((code) => {
                      const checked = secondaryCurrencies.includes(code);
                      return (
                        <label key={code} className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSecondaryCurrencies([...secondaryCurrencies, code]);
                              } else {
                                setSecondaryCurrencies(secondaryCurrencies.filter((c) => c !== code));
                              }
                            }}
                          />
                          Afficher {code}
                        </label>
                      );
                    })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Taux manuel : 1 € = … FCFA
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="1"
                    value={fcfaPerEur}
                    onChange={(e) => setFcfaPerEur(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Taux manuel : 1 $ = … FCFA
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={fcfaPerUsd}
                    onChange={(e) => setFcfaPerUsd(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                </div>
              </div>

              {/* Live client display preview */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
                <p className="text-xs font-bold text-slate-700">
                  Aperçu côté client :
                </p>
                <div className="space-y-1.5">
                  {offers
                    .filter((o) => o.active)
                    .slice(0, 4)
                    .map((o) => {
                      const previewDisp = getOfferPriceDisplay(o.priceAmount, {
                        primaryCurrency,
                        secondaryCurrencies,
                        fcfaPerEur,
                        fcfaPerUsd,
                        paymentMethodsText,
                        whatsappNumber,
                        paymentNote,
                      });
                      return (
                        <div key={o.id} className="flex items-baseline justify-between text-xs">
                          <span className="text-slate-700">{o.title}</span>
                          <div className="text-right">
                            <span className="font-bold text-blue-700 font-mono-tabular">
                              {previewDisp.primaryText}
                            </span>
                            {previewDisp.secondaryText && (
                              <span className="ml-1.5 text-[11px] text-slate-500 font-mono-tabular">
                                · {previewDisp.secondaryText}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 font-display">
                Paiement manuel & WhatsApp
              </h2>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Instructions de paiement (Mobile Money, dépôt, bénéficiaire…)
                </label>
                <textarea
                  rows={4}
                  value={paymentMethodsText}
                  onChange={(e) => setPaymentMethodsText(e.target.value)}
                  placeholder="Ex : Mobile Money (MTN / Moov) : +229 0154115223&#10;Nom du bénéficiaire : Elite CV"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Numéro WhatsApp pour recevoir les preuves de paiement
                </label>
                <input
                  type="text"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="+229 0154115223"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Note affichée sous les instructions
                </label>
                <textarea
                  rows={2}
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder="Ex : Envoyez la capture sur WhatsApp pour le déblocage immédiat."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={savingCommerce}
                  className="rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {savingCommerce ? 'Enregistrement...' : 'Enregistrer Devises & Paiement'}
                </button>
                {commerceSavedMsg && (
                  <span className="text-xs font-semibold text-emerald-700">{commerceSavedMsg}</span>
                )}
              </div>
            </div>
          </form>
        )}

        {/* TAB 3: TEMPLATES */}
        {activeTab === 'templates' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleAddTemplate}
              className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
            >
              <h2 className="text-base font-bold text-slate-900 font-display">
                Ajouter un modèle de CV
              </h2>
              <input
                type="text"
                required
                placeholder="Nom du modèle"
                value={newTplName}
                onChange={(e) => setNewTplName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <select
                value={newTplCat}
                onChange={(e) => setNewTplCat(e.target.value as TemplateCategory)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Étiquette (ex: Ultra pro · ATS)"
                value={newTplTag}
                onChange={(e) => setNewTplTag(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <select
                value={newTplLayout}
                onChange={(e) => setNewTplLayout(e.target.value as TemplateLayout)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              >
                {LAYOUT_OPTIONS.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
              <div className="flex items-center justify-between text-xs">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={newTplPhoto}
                    onChange={(e) => setNewTplPhoto(e.target.checked)}
                  />
                  Avec photo
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={newTplAts}
                    onChange={(e) => setNewTplAts(e.target.checked)}
                  />
                  Compatible ATS
                </label>
                <input
                  type="color"
                  value={newTplColor}
                  onChange={(e) => setNewTplColor(e.target.value)}
                  className="w-8 h-8 rounded cursor-pointer"
                />
              </div>
              <button
                type="submit"
                disabled={savingTpl}
                className="w-full rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Ajouter ce modèle
              </button>
            </form>

            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="rounded-xl bg-white border border-slate-200 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900 truncate">{tpl.name}</p>
                    <span className="text-[11px] text-slate-500">{tpl.layout}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={tpl.category}
                      onChange={(e) =>
                        handleUpdateTemplateLabel(tpl, e.target.value as TemplateCategory, tpl.tag)
                      }
                      className="rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      defaultValue={tpl.tag}
                      onBlur={(e) => {
                        if (e.target.value !== tpl.tag) {
                          void handleUpdateTemplateLabel(tpl, tpl.category, e.target.value);
                        }
                      }}
                      className="flex-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: HOME & SLIDESHOW */}
        {activeTab === 'home' && (
          <form
            onSubmit={handleSaveHomeSettings}
            className="max-w-3xl rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900 font-display">
              Textes d’accueil, Lien public & Diaporama
            </h2>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Titre court du diaporama
              </label>
              <input
                type="text"
                value={heroTitle}
                onChange={(e) => setHeroTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Sous-titre d’accueil
              </label>
              <input
                type="text"
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Adresse publique HTTPS (pour les liens privés et le partage)
              </label>
              <input
                type="url"
                value={customPublicUrl}
                onChange={(e) => setCustomPublicUrl(e.target.value)}
                placeholder={publicAppUrl}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Diapositives ({slides.length})
                </h3>
                {slides.length < 5 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSlides([
                        ...slides,
                        {
                          id: `slide-${Date.now()}`,
                          imageUrl: slides[0]?.imageUrl || '',
                          stepLabel: `0${slides.length + 1} · Nouvelle étape`,
                          caption: 'Texte de la diapositive',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter une diapo
                  </button>
                )}
              </div>

              {slides.map((s, idx) => (
                <div key={s.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={s.stepLabel}
                      onChange={(e) =>
                        setSlides(
                          slides.map((item, i) =>
                            i === idx ? { ...item, stepLabel: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Étiquette (ex: 01 · Postuler)"
                      className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                    />
                    {slides.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSlides(slides.filter((_, i) => i !== idx))}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={s.caption}
                    onChange={(e) =>
                      setSlides(
                        slides.map((item, i) =>
                          i === idx ? { ...item, caption: e.target.value } : item
                        )
                      )
                    }
                    placeholder="Texte affiché sur la diapo"
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={s.imageUrl}
                      onChange={(e) =>
                        setSlides(
                          slides.map((item, i) =>
                            i === idx ? { ...item, imageUrl: e.target.value } : item
                          )
                        )
                      }
                      placeholder="URL de l'image"
                      className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                    <label className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50 whitespace-nowrap">
                      Changer photo
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleSlideImageUpload(idx, f);
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <label className="block text-xs font-semibold text-slate-700">Titre de l’aide</label>
              <input
                type="text"
                value={helpTitle}
                onChange={(e) => setHelpTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <label className="block text-xs font-semibold text-slate-700">Contenu de l’aide</label>
              <textarea
                rows={4}
                value={helpContent}
                onChange={(e) => setHelpContent(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={savingHome}
                className="rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
              >
                {savingHome ? 'Enregistrement...' : 'Enregistrer tout'}
              </button>
              {homeSavedMsg && <span className="text-xs font-semibold text-emerald-700">{homeSavedMsg}</span>}
            </div>
          </form>
        )}
      </div>

      {/* Offscreen A4 renderer used only as fallback if legacy .doc needs PDF synthesis */}
      {offscreenPdfCv && (
        <div
          aria-hidden="true"
          className="fixed -left-[12000px] top-0 pointer-events-none opacity-0"
        >
          <CvRenderer
            cv={offscreenPdfCv}
            layout={(templates.find((t) => t.id === tplId) || templates[0])?.layout || 'classic-serif'}
            accentColor={accentColor}
            hasPhoto={Boolean(offscreenPdfCv.photoDataUrl)}
            fixedA4Width
            cvRef={offscreenPdfRef}
          />
        </div>
      )}

      {/* Explicit Delete Offer Confirmation Modal */}
      {pendingDeleteOffer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 shadow-2xl space-y-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-rose-50 text-rose-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900 font-display">
                  Supprimer l’offre « {pendingDeleteOffer.title} » ?
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Cette offre sera supprimée et ne sera pas recréée automatiquement au rechargement.
                  Si vous souhaitez simplement la masquer aux clients tout en la conservant, utilisez
                  plutôt « Désactiver » ou « Archiver ».
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteOffer(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteOffer()}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white"
              >
                Supprimer l’offre
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Restore Offer Backup Modal */}
      {pendingRestoreBackup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 shadow-2xl space-y-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-blue-50 text-blue-700 shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900 font-display">
                  Restaurer la dernière sauvegarde ?
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Cette sauvegarde contient{' '}
                  <strong>{pendingRestoreBackup.offerCount} offre(s)</strong> ({pendingRestoreBackup.reason}).
                  L’état actuel sera d’abord sauvegardé automatiquement avant la restauration.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingRestoreBackup(null)}
                disabled={restoringBackup}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRestoreBackup()}
                disabled={restoringBackup}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {restoringBackup && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Restaurer maintenant
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
