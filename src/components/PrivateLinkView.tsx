import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Home,
  LayoutDashboard,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Palette,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { ACCENT_PALETTE, EMPTY_CV_DATA } from '../data/templates';
import { isAdminEmail, signInWithGoogleSmart, translateAuthErrorFr } from '../lib/auth';
import { layoutToDocxMeta } from '../lib/cvDensity';
import {
  downloadBase64File,
  downloadCvAsPdf,
  downloadCvAsWord,
  sanitizeCvForFirestore,
  triggerBlobDownload,
} from '../lib/exportCv';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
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
  findOfferByIdOrAlias,
  formatCurrencyAmount,
  getDefaultCvOffer,
  isFullPackOffer,
  isPackWithCoverLetter,
} from '../lib/pricing';
import {
  isPrivateLinkInvalidOrExpired,
  isValidPrivateTokenFormat,
  sanitizePrivateToken,
} from '../lib/privateLinks';
import { sanitizeCommunityUrl } from '../lib/publicStats';
import {
  AdaptationSettings,
  CommerceSettings,
  CoverLetterLayout,
  CvData,
  CvFontFamily,
  CvTemplate,
  InterviewSettings,
  JobAdaptationProposal,
  OfferItem,
  PrivateLinkDoc,
  PromoQuoteResult,
  UnlockedFileDoc,
} from '../types/cv';
import { COVER_LETTER_TEMPLATES, CoverLetterRenderer } from './CoverLetterRenderer';
import { CvRenderer } from './CvRenderer';
import { JobAdaptationPanel } from './JobAdaptationPanel';
import { PhotoCropModal, getTemplatePhotoShape } from './PhotoCropModal';
import { getOrCreateGuestKey, PromoCodeInput } from './PromoCodeInput';

interface PrivateLinkViewProps {
  token: string;
  templates: CvTemplate[];
  offers?: OfferItem[];
  commerce: CommerceSettings;
  adaptationSettings: AdaptationSettings;
  interviewSettings?: InterviewSettings;
  whatsappCommunityUrl?: string;
  user: User | null;
  authRedirectError?: string;
  initialTab?: UnlockedPanelTab;
  activePromoCode?: string;
  promoQuote?: PromoQuoteResult | null;
  onPromoChange?: (code: string, quote: PromoQuoteResult | null) => void;
  onOpenAccount: (initialMode?: 'login' | 'register') => void;
  onOpenClientSpace?: () => void;
  onReturnHome?: () => void;
  onAdaptationApplied?: (info: {
    cvKind: 'userCv' | 'privateLink';
    cvId: string;
    cvTitle: string;
    jobOfferText: string;
    proposal: JobAdaptationProposal;
    appliedChangesCount: number;
  }) => Promise<string | void>;
}

type UnlockedPanelTab = 'edit' | 'design' | 'adapt';

const FONT_OPTIONS: { id: CvFontFamily; label: string; hint: string }[] = [
  { id: 'sans', label: 'Moderne Sans', hint: 'Claire et lisible (ATS)' },
  { id: 'serif', label: 'Classique Serif', hint: 'Élégante et éditoriale' },
  { id: 'display', label: 'Structurée Pro', hint: 'Titres affirmés' },
];

export const PrivateLinkView: React.FC<PrivateLinkViewProps> = ({
  token,
  templates,
  offers = [],
  commerce,
  adaptationSettings,
  interviewSettings,
  whatsappCommunityUrl = '',
  user,
  authRedirectError = '',
  initialTab = 'edit',
  activePromoCode = '',
  promoQuote = null,
  onPromoChange,
  onOpenAccount,
  onOpenClientSpace,
  onReturnHome,
  onAdaptationApplied,
}) => {
  const safeCommunityUrl = sanitizeCommunityUrl(whatsappCommunityUrl);
  const normalizedToken = sanitizePrivateToken(token);
  const [linkDoc, setLinkDoc] = useState<PrivateLinkDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [invalidLink, setInvalidLink] = useState(false);

  const [pdfFile, setPdfFile] = useState<UnlockedFileDoc | null>(null);
  const [wordFile, setWordFile] = useState<UnlockedFileDoc | null>(null);

  // Editable draft state when unlocked
  const [activeTab, setActiveTab] = useState<UnlockedPanelTab>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [draftCv, setDraftCv] = useState<CvData>(EMPTY_CV_DATA);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftTemplateId, setDraftTemplateId] = useState(templates[0]?.id || 'tpl-01');
  const [draftAccentColor, setDraftAccentColor] = useState('#1D4ED8');
  const [draftCoverLetter, setDraftCoverLetter] = useState('');
  const [languageRows, setLanguageRows] = useState<LanguageEntry[]>([{ name: '', level: '' }]);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);

  // Invitation banner state
  const [inviteDismissed, setInviteDismissed] = useState(false);
  const [inviteGoogleBusy, setInviteGoogleBusy] = useState(false);
  const [inviteError, setInviteError] = useState('');

  // Photo Cropper modal state
  const [rawPhotoForCrop, setRawPhotoForCrop] = useState<string | null>(null);

  const [exporting, setExporting] = useState<'pdf' | 'word' | null>(null);
  const [savingEdits, setSavingEdits] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [lockedNotice, setLockedNotice] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  // Promo & checkout state
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [createdOrderLink, setCreatedOrderLink] = useState<{
    orderId: string;
    whatsappUrl: string;
    appliedPriceText: string;
  } | null>(null);

  // Cover letter state (when pack / cover letter present)
  const [letterLayout, setLetterLayout] = useState<CoverLetterLayout>('classic');
  const [letterGenerating, setLetterGenerating] = useState(false);
  const [letterExporting, setLetterExporting] = useState<'pdf' | 'word' | null>(null);
  const [letterError, setLetterError] = useState('');

  const cvRef = useRef<HTMLDivElement | null>(null);
  const letterRef = useRef<HTMLDivElement | null>(null);
  const paymentBoxRef = useRef<HTMLDivElement | null>(null);
  const initializedFromDocRef = useRef(false);
  const hasUnsavedEditsRef = useRef(false);
  const attachingUidRef = useRef<string | null>(null);

  useEffect(() => {
    hasUnsavedEditsRef.current = hasUnsavedEdits;
  }, [hasUnsavedEdits]);

  useEffect(() => {
    initializedFromDocRef.current = false;
    setHasUnsavedEdits(false);
    hasUnsavedEditsRef.current = false;

    if (!isValidPrivateTokenFormat(normalizedToken)) {
      setInvalidLink(true);
      setLinkDoc(null);
      setLoading(false);
      return;
    }

    setInvalidLink(false);
    setLoading(true);
    const refDoc = doc(db, 'privateLinks', normalizedToken);
    const unsub = onSnapshot(
      refDoc,
      (snap) => {
        if (!snap.exists()) {
          setInvalidLink(true);
          setLinkDoc(null);
        } else {
          const data = snap.data() as PrivateLinkDoc;
          if (isPrivateLinkInvalidOrExpired(data)) {
            setInvalidLink(true);
            setLinkDoc(null);
          } else {
            setInvalidLink(false);
            setLinkDoc(data);
            if (!initializedFromDocRef.current || !hasUnsavedEditsRef.current) {
              initializedFromDocRef.current = true;
              setDraftCv(data.cvData || EMPTY_CV_DATA);
              setDraftTitle(data.title || '');
              setDraftTemplateId(data.templateId || templates[0]?.id || 'tpl-01');
              setDraftAccentColor(data.accentColor || '#1D4ED8');
              setDraftCoverLetter(data.coverLetter || '');
              setLetterLayout(data.coverLetterLayout || 'classic');
              setLanguageRows(buildLanguageRowsFromCv(data.cvData?.languages || []));
            }
          }
        }
        setLoading(false);
      },
      () => {
        // Firestore returns permission-denied when the link is revoked/expired or malformed
        setInvalidLink(true);
        setLinkDoc(null);
        setLoading(false);
      }
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedToken, refreshTick]);

  // Automatically attach private link to signed-in client's account while keeping link active
  useEffect(() => {
    if (!user || isAdminEmail(user.email)) return;
    if (!linkDoc || isPrivateLinkInvalidOrExpired(linkDoc)) return;
    if (linkDoc.ownerUid) return;
    if (attachingUidRef.current === `${normalizedToken}:${user.uid}`) return;

    attachingUidRef.current = `${normalizedToken}:${user.uid}`;
    void updateDoc(doc(db, 'privateLinks', normalizedToken), {
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    })
      .then(() => {
        setSavedNotice('CV rattaché à votre espace client');
        setTimeout(() => setSavedNotice(''), 3500);
      })
      .catch(() => {
        attachingUidRef.current = null;
      });
  }, [user, linkDoc, normalizedToken]);

  // Fetch protected original PDF & Word files only when unlocked
  useEffect(() => {
    if (!linkDoc || linkDoc.status !== 'unlocked' || isPrivateLinkInvalidOrExpired(linkDoc)) {
      setPdfFile(null);
      setWordFile(null);
      return;
    }

    const loadFiles = async () => {
      if (linkDoc.hasPdfFile) {
        try {
          const snap = await getDoc(doc(db, 'privateLinks', normalizedToken, 'unlockedFiles', 'pdf'));
          if (snap.exists()) setPdfFile(snap.data() as UnlockedFileDoc);
        } catch {
          // Ignore if link was revoked/expired concurrently
        }
      }
      if (linkDoc.hasWordFile) {
        try {
          const snap = await getDoc(doc(db, 'privateLinks', normalizedToken, 'unlockedFiles', 'word'));
          if (snap.exists()) setWordFile(snap.data() as UnlockedFileDoc);
        } catch {
          // Ignore if link was revoked/expired concurrently
        }
      }
    };

    void loadFiles();
  }, [linkDoc, normalizedToken]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAFC] p-6">
        <Loader2 className="w-8 h-8 text-[#9A7420] animate-spin" />
        <p className="mt-3 text-sm font-medium text-[#64748B]">Chargement de votre CV...</p>
      </div>
    );
  }

  if (invalidLink || !linkDoc || isPrivateLinkInvalidOrExpired(linkDoc)) {
    const whatsappHref = buildWhatsAppUrl(
      commerce.whatsappNumber,
      'Bonjour Elite CV, mon lien privé de CV ne semble plus valide. Pouvez-vous m’aider à y accéder ?'
    );
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-6">
        <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200/90 p-6 sm:p-7 text-center shadow-lg space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#0F172A] text-[#C9A24D] flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-[#0F172A] font-display">
              Ce lien n’est plus valide
            </h1>
            <p className="text-sm text-[#64748B] leading-relaxed">
              Ce lien n’est plus valide. Contactez votre conseiller sur WhatsApp.
            </p>
          </div>
          <div className="space-y-2.5 pt-1">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition-all duration-200"
            >
              <MessageCircle className="w-4 h-4" />
              Contacter mon conseiller sur WhatsApp
            </a>
            <button
              type="button"
              onClick={() => {
                if (onReturnHome) {
                  onReturnHome();
                } else {
                  window.location.href = '/';
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-[#F8FAFC] px-4 py-2.5 text-xs font-semibold text-[#0F172A] transition-all duration-200"
            >
              <Home className="w-4 h-4 text-[#9A7420]" />
              Retour à l’accueil
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isUnlocked = linkDoc.status === 'unlocked';
  const displayedCv = isUnlocked ? draftCv : linkDoc.cvData;
  const displayedTemplateId = isUnlocked ? draftTemplateId : linkDoc.templateId;
  const displayedAccentColor = isUnlocked ? draftAccentColor : linkDoc.accentColor;
  const activeTemplate =
    templates.find((t) => t.id === displayedTemplateId) || templates[0];
  const activePhotoShape = getTemplatePhotoShape(activeTemplate.layout);

  const updateDraftCv = (updater: (prev: CvData) => CvData) => {
    setDraftCv((prev) => updater(prev));
    setHasUnsavedEdits(true);
  };

  const persistUnlockedChanges = async (
    nextCv: CvData,
    nextTitle: string,
    nextTemplateId: string,
    nextAccentColor: string,
    nextCoverLetter?: string
  ) => {
    if (!isUnlocked) return;
    setSavingEdits(true);
    try {
      await updateDoc(doc(db, 'privateLinks', normalizedToken), {
        title: (nextTitle || linkDoc.title || `CV — ${linkDoc.clientName}`).trim(),
        templateId: nextTemplateId,
        accentColor: nextAccentColor,
        cvData: sanitizeCvForFirestore(nextCv),
        ...(typeof nextCoverLetter === 'string' && nextCoverLetter
          ? { coverLetter: nextCoverLetter }
          : {}),
        clientEditedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setHasUnsavedEdits(false);
      setSavedNotice('Modifications enregistrées');
      setTimeout(() => setSavedNotice(''), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `privateLinks/${normalizedToken}`);
    } finally {
      setSavingEdits(false);
    }
  };

  const handleSaveAllEdits = async () => {
    await persistUnlockedChanges(
      draftCv,
      draftTitle,
      draftTemplateId,
      draftAccentColor,
      draftCoverLetter
    );
  };

  const handleUpdateAppearance = async (
    nextTemplateId: string,
    nextColor: string,
    nextFont?: CvFontFamily
  ) => {
    if (!isUnlocked) return;
    const nextCv = nextFont ? { ...draftCv, fontFamily: nextFont } : draftCv;
    setDraftTemplateId(nextTemplateId);
    setDraftAccentColor(nextColor);
    if (nextFont) setDraftCv(nextCv);
    await persistUnlockedChanges(nextCv, draftTitle, nextTemplateId, nextColor, draftCoverLetter);
  };

  const handleSelectPhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const handleSaveToMyAccount = async () => {
    if (!user) {
      onOpenAccount('register');
      return;
    }
    setSavingEdits(true);
    try {
      await addDoc(collection(db, 'userCvs'), {
        userId: user.uid,
        title: draftTitle || linkDoc.title || `CV — ${linkDoc.clientName}`,
        templateId: displayedTemplateId,
        accentColor: displayedAccentColor,
        status: 'locked',
        cvData: sanitizeCvForFirestore(displayedCv),
        ...(draftCoverLetter ? { coverLetter: draftCoverLetter } : {}),
        adaptationsRemaining: adaptationSettings.includedAdaptations,
        rechargesUsed: 0,
        unlimitedAdaptations: false,
        rechargeRequested: false,
        countedInStats: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!linkDoc.ownerUid && !isAdminEmail(user.email)) {
        await updateDoc(doc(db, 'privateLinks', normalizedToken), {
          ownerUid: user.uid,
          updatedAt: serverTimestamp(),
        });
      }
      setSavedNotice('Copie ajoutée à votre compte');
      setTimeout(() => setSavedNotice(''), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'userCvs');
    } finally {
      setSavingEdits(false);
    }
  };

  const handleInviteGoogle = async () => {
    setInviteError('');
    setInviteGoogleBusy(true);
    try {
      await signInWithGoogleSmart();
    } catch (err) {
      setInviteError(translateAuthErrorFr(err));
    } finally {
      setInviteGoogleBusy(false);
    }
  };

  const downloadFromStoredDoc = async (fileDoc: UnlockedFileDoc) => {
    if (fileDoc.storageUrl) {
      try {
        const resp = await fetch(fileDoc.storageUrl);
        if (resp.ok) {
          const blob = await resp.blob();
          triggerBlobDownload(blob, fileDoc.fileName);
          return;
        }
      } catch {
        // Fallback to direct anchor download if CORS prevents fetch
      }
      const a = document.createElement('a');
      a.href = fileDoc.storageUrl;
      a.download = fileDoc.fileName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } else if (fileDoc.base64Data) {
      downloadBase64File(fileDoc.base64Data, fileDoc.mimeType, fileDoc.fileName);
    }
  };

  // Unlimited free re-downloads reflecting latest edits once unlocked
  const shouldUseLiveExport = Boolean(linkDoc.clientEditedAt) || hasUnsavedEdits;

  const handleDownloadPdf = async () => {
    if (!isUnlocked) {
      setLockedNotice(
        'Téléchargement protégé : effectuez le règlement ci-dessous puis contactez votre conseiller pour déverrouiller les versions PDF et Word sans filigrane.'
      );
      paymentBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setExporting('pdf');
    try {
      const fileSlug = `${draftTitle || linkDoc.title || 'mon-cv'}.pdf`;
      if (!shouldUseLiveExport && pdfFile && (pdfFile.storageUrl || pdfFile.base64Data)) {
        await downloadFromStoredDoc(pdfFile);
      } else if (cvRef.current) {
        await downloadCvAsPdf(cvRef.current, fileSlug);
      }
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadWord = async () => {
    if (!isUnlocked) {
      setLockedNotice(
        'Téléchargement protégé : effectuez le règlement ci-dessous puis contactez votre conseiller pour déverrouiller les versions PDF et Word sans filigrane.'
      );
      paymentBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setExporting('word');
    try {
      const fileSlug = `${draftTitle || linkDoc.title || 'mon-cv'}.docx`;
      if (!shouldUseLiveExport && wordFile && (wordFile.storageUrl || wordFile.base64Data)) {
        await downloadFromStoredDoc(wordFile);
      } else {
        await downloadCvAsWord(
          displayedCv,
          displayedAccentColor,
          fileSlug,
          layoutToDocxMeta(activeTemplate.layout, displayedAccentColor, displayedCv)
        );
      }
    } finally {
      setExporting(null);
    }
  };

  const normalizedOfferLabel = (linkDoc.offerLabel || '').trim().toLowerCase();
  const nonArchivedOffers = offers.filter((o) => !o.archived);
  const matchedOffer =
    findOfferByIdOrAlias(nonArchivedOffers, linkDoc.offerId) ||
    nonArchivedOffers.find((o) => o.title.trim().toLowerCase() === normalizedOfferLabel) ||
    (normalizedOfferLabel.includes('complet')
      ? nonArchivedOffers.find((o) => isFullPackOffer(o))
      : normalizedOfferLabel.includes('pack')
      ? nonArchivedOffers.find((o) => isPackWithCoverLetter(o) && !isFullPackOffer(o)) ||
        nonArchivedOffers.find((o) => isPackWithCoverLetter(o))
      : getDefaultCvOffer(nonArchivedOffers)) ||
    nonArchivedOffers[0];

  const activeOfferQuote =
    promoQuote?.valid && matchedOffer && promoQuote.offerPrices?.[matchedOffer.id]?.applicable
      ? promoQuote.offerPrices[matchedOffer.id]
      : null;
  const hasPromoDiscount = Boolean(
    activeOfferQuote && activeOfferQuote.appliedPriceAmount < activeOfferQuote.normalPriceAmount
  );
  const effectivePriceLabel = activeOfferQuote
    ? formatCurrencyAmount(activeOfferQuote.appliedPriceAmount, commerce.primaryCurrency)
    : linkDoc.priceLabel ||
      (matchedOffer
        ? formatCurrencyAmount(matchedOffer.priceAmount, commerce.primaryCurrency)
        : '');

  const handleCheckoutPrivateLink = async () => {
    if (!matchedOffer) return;
    setCheckoutError('');
    setCheckoutBusy(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        headers.Authorization = `Bearer ${await user.getIdToken()}`;
      }
      const guestKey = getOrCreateGuestKey();
      const resp = await fetch('/api/orders/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          targetType: 'privateLink',
          targetId: normalizedToken,
          offerId: matchedOffer.id,
          promoCode: promoQuote?.valid ? promoQuote.code : undefined,
          guestKey,
          clientName: linkDoc.clientName || 'Client Elite CV',
          clientContact: linkDoc.cvData?.phone || linkDoc.cvData?.email || '',
          userEmail: user?.email || linkDoc.cvData?.email || '',
          method: 'WhatsApp / Mobile Money',
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        order?: {
          id: string;
          appliedPriceAmount?: number;
          promoCode?: string;
        };
        error?: string;
      };
      const createdOrder = data.order;
      if (!resp.ok || !createdOrder?.id) {
        setCheckoutError(data.error || 'Impossible de valider la commande.');
        return;
      }
      const appliedText = formatCurrencyAmount(
        typeof createdOrder.appliedPriceAmount === 'number'
          ? createdOrder.appliedPriceAmount
          : activeOfferQuote?.appliedPriceAmount ?? matchedOffer.priceAmount,
        commerce.primaryCurrency
      );
      const promoLine = createdOrder.promoCode ? `\nCode promo : ${createdOrder.promoCode}` : '';
      const msg = `Bonjour Elite CV, je suis ${linkDoc.clientName}. Voici la preuve de paiement pour débloquer mon CV « ${linkDoc.title} ».\nMontant à régler : ${appliedText}${promoLine}\nCommande : ${createdOrder.id}`;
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

  const letterFormData = {
    ...buildEmptyCoverLetterForm(),
    ...parsePlainCoverLetterText(draftCoverLetter || '', {
      fullName: displayedCv.fullName || linkDoc.clientName,
      email: displayedCv.email,
      phone: displayedCv.phone,
      location: displayedCv.location,
      targetJobTitle: displayedCv.headline || '',
    }),
  };

  const handleGeneratePrivateLinkLetter = async () => {
    setLetterError('');
    setLetterGenerating(true);
    try {
      const resp = await fetch('/api/ai/cover-letter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: displayedCv.fullName || linkDoc.clientName,
          email: displayedCv.email,
          phone: displayedCv.phone,
          location: displayedCv.location,
          targetJobTitle: displayedCv.headline || 'Poste ciblé',
          companyName: '',
          recipientName: '',
          jobOfferText: '',
          clientBackground: [
            displayedCv.summary,
            displayedCv.experiences
              .map((e) => `${e.role} chez ${e.company}: ${(e.highlights || []).join(' · ')}`)
              .join('\n'),
            displayedCv.skills.join(', '),
          ]
            .filter(Boolean)
            .join('\n\n'),
          cvData: displayedCv,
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
        throw new Error(json.error || 'Génération impossible pour le moment.');
      }
      const nextText = stringifyCoverLetterFormData({
        ...letterFormData,
        subjectLine: json.subjectLine || letterFormData.subjectLine,
        salutation: json.salutation || letterFormData.salutation,
        bodyParagraphs: json.bodyParagraphs,
        closingFormula: json.closingFormula || letterFormData.closingFormula,
      });
      setDraftCoverLetter(nextText);
      await persistUnlockedChanges(
        draftCv,
        draftTitle,
        draftTemplateId,
        draftAccentColor,
        nextText
      );
    } catch (err) {
      setLetterError(err instanceof Error ? err.message : 'Erreur lors de la génération.');
    } finally {
      setLetterGenerating(false);
    }
  };

  const handleDownloadLetterPdf = async () => {
    if (!isUnlocked || !letterRef.current) return;
    setLetterExporting('pdf');
    try {
      const slug = `${draftTitle || linkDoc.clientName || 'lettre'}-lettre.pdf`;
      await downloadCoverLetterAsPdf(letterRef.current, slug);
    } finally {
      setLetterExporting(null);
    }
  };

  const handleDownloadLetterWord = async () => {
    if (!isUnlocked) return;
    setLetterExporting('word');
    try {
      const slug = `${draftTitle || linkDoc.clientName || 'lettre'}-lettre.docx`;
      await downloadCoverLetterAsWord({
        formData: letterFormData,
        layout: letterLayout,
        accentColor: displayedAccentColor,
        fontFamily: displayedCv.fontFamily || 'sans',
        fileName: slug,
      });
    } finally {
      setLetterExporting(null);
    }
  };

  const hasPackOrCoverLetter = Boolean(
    draftCoverLetter.trim() ||
      linkDoc.includedCoverLetterUnlocked ||
      (matchedOffer && isPackWithCoverLetter(matchedOffer)) ||
      normalizedOfferLabel.includes('pack')
  );
  const hasFullPackUnlocked = Boolean(
    isUnlocked &&
      (linkDoc.interviewUnlocked ||
        (matchedOffer && isFullPackOffer(matchedOffer)) ||
        normalizedOfferLabel.includes('complet'))
  );

  const quotaView = {
    adaptationsRemaining:
      typeof linkDoc.adaptationsRemaining === 'number'
        ? linkDoc.adaptationsRemaining
        : adaptationSettings.includedAdaptations,
    rechargesUsed: typeof linkDoc.rechargesUsed === 'number' ? linkDoc.rechargesUsed : 0,
    unlimitedAdaptations: Boolean(linkDoc.unlimitedAdaptations),
    rechargeRequested: Boolean(linkDoc.rechargeRequested),
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-12">
      {/* Focused Private Client Header */}
      <header className="bg-white border-b border-slate-200/90 shadow-[0_1px_12px_rgba(15,23,42,0.04)] px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-lg font-bold tracking-tight text-[#0F172A] font-display">
              Elite CV
            </span>
            <p className="text-xs text-[#64748B]">
              Espace privé de <strong className="text-[#0F172A]">{linkDoc.clientName}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user && onOpenClientSpace && (
              <button
                type="button"
                onClick={onOpenClientSpace}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2 text-xs font-bold text-[#C9A24D] shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                Mon espace
              </button>
            )}
            {isUnlocked ? (
              <>
                <button
                  type="button"
                  onClick={handleSaveAllEdits}
                  disabled={savingEdits}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px] ${
                    hasUnsavedEdits
                      ? 'bg-[#0F172A] text-[#C9A24D] border border-[#0F172A]'
                      : 'border border-slate-200 bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
                  }`}
                >
                  {savingEdits ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{savedNotice || (hasUnsavedEdits ? 'Enregistrer' : 'Enregistré')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveToMyAccount}
                  disabled={savingEdits}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
                >
                  <UserPlus className="w-4 h-4 text-[#9A7420]" />
                  <span className="hidden sm:inline">
                    {user ? 'Dupliquer dans mon compte' : 'Créer un compte'}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setRefreshTick((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#9A7420]" />
                Actualiser le statut
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Dismissible Client Space Invitation Banner (shown on locked & unlocked views when signed out) */}
      {!user && !inviteDismissed && (
        <div className="max-w-7xl mx-auto px-4 pt-4">
          <div className="relative rounded-2xl bg-[#0F172A] text-white border border-[#C9A24D]/45 p-4 sm:p-5 shadow-md">
            <button
              type="button"
              onClick={() => setInviteDismissed(true)}
              aria-label="Fermer l’invitation"
              className="absolute top-3 right-3 p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pr-7">
              <div className="space-y-1">
                <p className="text-sm sm:text-base font-bold text-white font-display">
                  Créez votre espace client pour retrouver votre CV à tout moment
                </p>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Ce CV sera automatiquement rattaché à votre espace personnel (téléchargements,
                  adaptations aux offres, suivi des paiements), tout en conservant ce lien privé actif.
                </p>
                {(inviteError || authRedirectError) && (
                  <p className="text-xs font-medium text-rose-300 pt-1">
                    {inviteError || authRedirectError}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleInviteGoogle}
                  disabled={inviteGoogleBusy}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-white hover:bg-slate-100 text-[#0F172A] px-3.5 py-2.5 text-xs font-bold shadow-xs transition-all duration-200 min-h-[42px]"
                >
                  {inviteGoogleBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      />
                    </svg>
                  )}
                  Continuer avec Google
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAccount('register')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] text-[#0F172A] px-3.5 py-2.5 text-xs font-bold shadow-xs transition-all duration-200 min-h-[42px]"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Créer un compte e-mail
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {user && linkDoc.ownerUid === user.uid && (
        <div className="max-w-7xl mx-auto px-4 pt-3">
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              Ce CV est rattaché à votre espace client ({user.email}). Votre lien privé reste également valide.
            </span>
            {onOpenClientSpace && (
              <button
                type="button"
                onClick={onOpenClientSpace}
                className="font-bold text-[#0F172A] underline hover:no-underline"
              >
                Ouvrir Mon espace
              </button>
            )}
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 pt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Status / Controls / Full Post-Unlock Editor Panel */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200/90 p-4 sm:p-5 space-y-4 shadow-sm">
            {!isUnlocked ? (
              <>
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#C9A24D]/15 border border-[#C9A24D]/45 flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5 text-[#9A7420]" />
                  </div>
                  <div>
                    <h1 className="text-base font-bold text-[#0F172A] font-display">
                      Aperçu prêt — En attente de déverrouillage
                    </h1>
                    <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                      Votre CV « {linkDoc.title} » est prêt. Effectuez le règlement directement
                      auprès de votre conseiller ({linkDoc.priceLabel || 'selon offre convenue'}).
                      Dès validation, ce même lien se déverrouillera automatiquement pour le
                      téléchargement PDF et Word.
                    </p>
                  </div>
                </div>
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleDownloadPdf}
                      disabled={exporting !== null}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-3 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[46px] whitespace-nowrap"
                    >
                      {exporting === 'pdf' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 opacity-90 shrink-0" />
                      )}
                      Télécharger en PDF
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadWord}
                      disabled={exporting !== null}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[46px] whitespace-nowrap"
                    >
                      {exporting === 'word' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 opacity-90 shrink-0" />
                      )}
                      Télécharger en Word
                    </button>
                  </div>
                  {lockedNotice && (
                    <p className="text-xs font-medium text-[#0F172A] bg-[#C9A24D]/14 border border-[#C9A24D]/45 rounded-xl p-2.5 leading-relaxed">
                      {lockedNotice}
                    </p>
                  )}
                </div>

                {(linkDoc.offerLabel || effectivePriceLabel) && (
                  <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 flex items-center justify-between text-xs">
                    <span className="font-medium text-[#64748B]">
                      {linkDoc.offerLabel || matchedOffer?.title || 'Offre convenue'}
                    </span>
                    <div className="text-right font-mono-tabular">
                      {hasPromoDiscount && linkDoc.priceLabel && (
                        <span className="line-through text-[#64748B] mr-2">
                          {linkDoc.priceLabel}
                        </span>
                      )}
                      <span className="font-bold text-[#0F172A]">
                        {effectivePriceLabel || 'Offre convenue'}
                      </span>
                    </div>
                  </div>
                )}

                <div
                  ref={paymentBoxRef}
                  className="rounded-xl border border-[#C9A24D]/55 bg-[#C9A24D]/8 p-3.5 space-y-2.5"
                >
                  <p className="text-xs font-bold text-[#0F172A]">Comment payer</p>
                  {matchedOffer && (
                    <PromoCodeInput
                      offer={matchedOffer}
                      commerce={commerce}
                      activePromoCode={activePromoCode}
                      promoQuote={promoQuote}
                      onQuoteChange={(c, q) => {
                        setCreatedOrderLink(null);
                        onPromoChange?.(c, q);
                      }}
                      user={user}
                    />
                  )}
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5 text-xs text-[#0F172A] whitespace-pre-line leading-relaxed">
                    {commerce.paymentMethodsText}
                  </div>
                  {commerce.paymentNote && (
                    <p className="text-[11px] text-[#64748B] leading-relaxed">
                      {commerce.paymentNote}
                    </p>
                  )}
                  {checkoutError && (
                    <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2">
                      {checkoutError}
                    </p>
                  )}
                  {createdOrderLink && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900 space-y-1">
                      <p className="font-semibold">
                        Commande {createdOrderLink.orderId} enregistrée ({createdOrderLink.appliedPriceText}).
                      </p>
                      <a
                        href={createdOrderLink.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-emerald-800 underline"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Ouvrir WhatsApp avec ma preuve de paiement
                      </a>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCheckoutPrivateLink()}
                    disabled={checkoutBusy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px] disabled:opacity-60"
                  >
                    {checkoutBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <MessageCircle className="w-4 h-4" />
                    )}
                    Envoyer la preuve sur WhatsApp
                    {effectivePriceLabel ? ` (${effectivePriceLabel})` : ''}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-emerald-700">
                      CV déverrouillé · Modification et téléchargement illimités
                    </span>
                    <h1 className="mt-0.5 text-lg font-bold text-[#0F172A] font-display">
                      {draftTitle || linkDoc.title}
                    </h1>
                  </div>
                  {savedNotice && (
                    <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                      {savedNotice}
                    </span>
                  )}
                </div>

                {/* Primary Unlimited PDF & Word Download Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    disabled={exporting !== null}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-3 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[46px] whitespace-nowrap"
                  >
                    {exporting === 'pdf' ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Download className="w-4 h-4 shrink-0" />
                    )}
                    Télécharger en PDF
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadWord}
                    disabled={exporting !== null}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[46px] whitespace-nowrap"
                  >
                    {exporting === 'word' ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 shrink-0" />
                    )}
                    Télécharger en Word
                  </button>
                </div>

                {hasPackOrCoverLetter && (
                  <div className="rounded-xl border border-[#C9A24D]/45 bg-[#FFFDF7] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#0F172A]">
                          Lettre de motivation (Pack)
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Modifiez librement et téléchargez en PDF ou Word.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleGeneratePrivateLinkLetter()}
                        disabled={letterGenerating}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-semibold text-[#C9A24D]"
                      >
                        {letterGenerating ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        {draftCoverLetter.trim() ? 'Régénérer' : 'Rédiger avec l’IA'}
                      </button>
                    </div>
                    {letterError && <p className="text-xs text-rose-700">{letterError}</p>}
                    <textarea
                      rows={5}
                      value={draftCoverLetter}
                      onChange={(e) => {
                        setDraftCoverLetter(e.target.value);
                        setHasUnsavedEdits(true);
                      }}
                      placeholder="Saisissez ou générez votre lettre de motivation..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        {COVER_LETTER_TEMPLATES.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => setLetterLayout(tpl.id)}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                              letterLayout === tpl.id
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
                          onClick={() => void handleDownloadLetterPdf()}
                          disabled={letterExporting !== null}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#C9A24D] hover:bg-[#B8903D] px-3 py-1.5 text-xs font-bold text-[#0F172A]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Lettre PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadLetterWord()}
                          disabled={letterExporting !== null}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] px-3 py-1.5 text-xs font-bold text-white"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Lettre Word
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {hasFullPackUnlocked && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-emerald-900">
                        Pack complet débloqué — Entretien & Adaptations inclus
                      </p>
                      <p className="text-[11px] text-emerald-800 mt-0.5 leading-relaxed">
                        Votre fiche de préparation à l’entretien avec{' '}
                        {interviewSettings?.includedEvaluations ?? 5} évaluations de réponses et vos{' '}
                        {quotaView.adaptationsRemaining} adaptations incluses sont actives.
                      </p>
                    </div>
                    {user && onOpenClientSpace ? (
                      <button
                        type="button"
                        onClick={onOpenClientSpace}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2 text-xs font-bold text-[#C9A24D] shrink-0"
                      >
                        <LayoutDashboard className="w-3.5 h-3.5" />
                        Préparer l’entretien
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenAccount('register')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2 text-xs font-bold text-[#C9A24D] shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Ouvrir mon espace
                      </button>
                    )}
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

                {/* Mode Switch Tabs */}
                <div className="flex gap-1.5 bg-[#F8FAFC] border border-slate-200/80 p-1 rounded-xl">
                  {[
                    { id: 'edit', label: 'Modifier mon CV', icon: Edit3 },
                    { id: 'design', label: 'Design & Modèle', icon: Palette },
                    { id: 'adapt', label: 'Adapter à une offre', icon: Sparkles },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id as UnlockedPanelTab)}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-2 text-xs font-semibold rounded-xl transition-all duration-200 ${
                          active
                            ? 'bg-[#0F172A] text-[#C9A24D] shadow-xs'
                            : 'text-[#64748B] hover:text-[#0F172A]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* TAB 1: FULL POST-UNLOCK CV EDITOR */}
                {activeTab === 'edit' && (
                  <div className="space-y-5">
                    {/* Photo & Identité */}
                    <section className="space-y-3">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                        Informations personnelles & Photo
                      </h2>

                      <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          {draftCv.photoDataUrl ? (
                            <img
                              src={draftCv.photoDataUrl}
                              alt="Portrait"
                              className={`w-12 h-12 object-cover border-2 border-[#C9A24D] ${
                                activePhotoShape === 'circle' ? 'rounded-full' : 'rounded-xl'
                              }`}
                            />
                          ) : (
                            <div
                              className={`w-12 h-12 bg-slate-200 flex items-center justify-center text-slate-500 ${
                                activePhotoShape === 'circle' ? 'rounded-full' : 'rounded-xl'
                              }`}
                            >
                              <Camera className="w-5 h-5" />
                            </div>
                          )}
                          <div>
                            <p className="text-xs font-bold text-[#0F172A]">Photo de profil</p>
                            <p className="text-[11px] text-[#64748B]">
                              Recadrage {activePhotoShape === 'circle' ? 'rond' : 'carré'} selon le modèle
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <label className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:border-[#C9A24D]">
                            {draftCv.photoDataUrl ? 'Changer' : 'Ajouter photo'}
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleSelectPhotoFile}
                              className="hidden"
                            />
                          </label>
                          {draftCv.photoDataUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDraftCv((prev) => ({ ...prev, photoDataUrl: undefined }))
                              }
                              className="text-xs font-semibold text-rose-600 hover:underline px-1.5"
                            >
                              Supprimer
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={draftTitle}
                          onChange={(e) => {
                            setDraftTitle(e.target.value);
                            setHasUnsavedEdits(true);
                          }}
                          placeholder="Nom du CV (ex : CV Chef de Projet)"
                          className="sm:col-span-2 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm font-medium text-[#0F172A] focus:bg-white focus:border-[#C9A24D] outline-none"
                        />
                        <input
                          type="text"
                          value={draftCv.fullName}
                          onChange={(e) =>
                            updateDraftCv((prev) => ({ ...prev, fullName: e.target.value }))
                          }
                          placeholder="Nom complet"
                          className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A] focus:bg-white focus:border-[#C9A24D] outline-none"
                        />
                        <input
                          type="text"
                          value={draftCv.headline}
                          onChange={(e) =>
                            updateDraftCv((prev) => ({ ...prev, headline: e.target.value }))
                          }
                          placeholder="Titre / Poste visé"
                          className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A] focus:bg-white focus:border-[#C9A24D] outline-none"
                        />
                        <input
                          type="email"
                          value={draftCv.email}
                          onChange={(e) =>
                            updateDraftCv((prev) => ({ ...prev, email: e.target.value }))
                          }
                          placeholder="E-mail"
                          className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] focus:bg-white focus:border-[#C9A24D] outline-none"
                        />
                        <input
                          type="text"
                          value={draftCv.phone}
                          onChange={(e) =>
                            updateDraftCv((prev) => ({ ...prev, phone: e.target.value }))
                          }
                          placeholder="Téléphone"
                          className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] focus:bg-white focus:border-[#C9A24D] outline-none"
                        />
                        <input
                          type="text"
                          value={draftCv.location}
                          onChange={(e) =>
                            updateDraftCv((prev) => ({ ...prev, location: e.target.value }))
                          }
                          placeholder="Ville / Pays"
                          className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] focus:bg-white focus:border-[#C9A24D] outline-none"
                        />
                        <input
                          type="text"
                          value={draftCv.website}
                          onChange={(e) =>
                            updateDraftCv((prev) => ({ ...prev, website: e.target.value }))
                          }
                          placeholder="LinkedIn / Portfolio"
                          className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] focus:bg-white focus:border-[#C9A24D] outline-none"
                        />
                      </div>
                    </section>

                    {/* Résumé / Profil */}
                    <section className="space-y-2 border-t border-slate-100 pt-4">
                      <label className="block text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                        Profil professionnel
                      </label>
                      <textarea
                        rows={4}
                        value={draftCv.summary}
                        onChange={(e) =>
                          updateDraftCv((prev) => ({ ...prev, summary: e.target.value }))
                        }
                        placeholder="Votre résumé professionnel..."
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] leading-relaxed focus:bg-white focus:border-[#C9A24D] outline-none"
                      />
                    </section>

                    {/* Expériences */}
                    <section className="space-y-2.5 border-t border-slate-100 pt-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                          Expériences ({draftCv.experiences.length})
                        </h3>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraftCv((prev) => ({
                              ...prev,
                              experiences: [
                                ...prev.experiences,
                                { role: '', company: '', period: '', location: '', highlights: [''] },
                              ],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/15 border border-[#C9A24D]/55 px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Ajouter
                        </button>
                      </div>
                      <div className="space-y-2.5">
                        {draftCv.experiences.map((exp, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-bold text-[#64748B]">
                                Expérience #{idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    experiences: prev.experiences.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:underline"
                              >
                                <Trash2 className="w-3 h-3" />
                                Supprimer
                              </button>
                            </div>
                            <input
                              type="text"
                              value={exp.role}
                              placeholder="Poste"
                              onChange={(e) =>
                                updateDraftCv((prev) => ({
                                  ...prev,
                                  experiences: prev.experiences.map((item, i) =>
                                    i === idx ? { ...item, role: e.target.value } : item
                                  ),
                                }))
                              }
                              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
                            />
                            <div className="grid grid-cols-3 gap-1.5">
                              <input
                                type="text"
                                value={exp.company}
                                placeholder="Entreprise"
                                onChange={(e) =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    experiences: prev.experiences.map((item, i) =>
                                      i === idx ? { ...item, company: e.target.value } : item
                                    ),
                                  }))
                                }
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                              />
                              <input
                                type="text"
                                value={exp.period}
                                placeholder="Période"
                                onChange={(e) =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    experiences: prev.experiences.map((item, i) =>
                                      i === idx ? { ...item, period: e.target.value } : item
                                    ),
                                  }))
                                }
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                              />
                              <input
                                type="text"
                                value={exp.location}
                                placeholder="Ville"
                                onChange={(e) =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    experiences: prev.experiences.map((item, i) =>
                                      i === idx ? { ...item, location: e.target.value } : item
                                    ),
                                  }))
                                }
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <textarea
                              rows={3}
                              value={exp.highlights.join('\n')}
                              placeholder="Missions et résultats (une ligne par point)"
                              onChange={(e) =>
                                updateDraftCv((prev) => ({
                                  ...prev,
                                  experiences: prev.experiences.map((item, i) =>
                                    i === idx
                                      ? { ...item, highlights: e.target.value.split('\n') }
                                      : item
                                  ),
                                }))
                              }
                              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed"
                            />
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* Formations */}
                    <section className="space-y-2.5 border-t border-slate-100 pt-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                          Formations & Diplômes ({draftCv.education.length})
                        </h3>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraftCv((prev) => ({
                              ...prev,
                              education: [
                                ...prev.education,
                                { degree: '', school: '', period: '', details: '' },
                              ],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/15 border border-[#C9A24D]/55 px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Ajouter
                        </button>
                      </div>
                      <div className="space-y-2.5">
                        {draftCv.education.map((edu, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-bold text-[#64748B]">
                                Formation #{idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    education: prev.education.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:underline"
                              >
                                <Trash2 className="w-3 h-3" />
                                Supprimer
                              </button>
                            </div>
                            <input
                              type="text"
                              value={edu.degree}
                              placeholder="Diplôme"
                              onChange={(e) =>
                                updateDraftCv((prev) => ({
                                  ...prev,
                                  education: prev.education.map((item, i) =>
                                    i === idx ? { ...item, degree: e.target.value } : item
                                  ),
                                }))
                              }
                              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                value={edu.school}
                                placeholder="École / Université"
                                onChange={(e) =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    education: prev.education.map((item, i) =>
                                      i === idx ? { ...item, school: e.target.value } : item
                                    ),
                                  }))
                                }
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                              />
                              <input
                                type="text"
                                value={edu.period}
                                placeholder="Année(s)"
                                onChange={(e) =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    education: prev.education.map((item, i) =>
                                      i === idx ? { ...item, period: e.target.value } : item
                                    ),
                                  }))
                                }
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <input
                              type="text"
                              value={edu.details}
                              placeholder="Mention / Spécialité"
                              onChange={(e) =>
                                updateDraftCv((prev) => ({
                                  ...prev,
                                  education: prev.education.map((item, i) =>
                                    i === idx ? { ...item, details: e.target.value } : item
                                  ),
                                }))
                              }
                              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* Compétences */}
                    <section className="space-y-2 border-t border-slate-100 pt-4">
                      <label className="block text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                        Compétences (séparées par des virgules)
                      </label>
                      <textarea
                        rows={2}
                        value={draftCv.skills.join(', ')}
                        onChange={(e) =>
                          updateDraftCv((prev) => ({
                            ...prev,
                            skills: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          }))
                        }
                        placeholder="Ex : Gestion budgétaire, Excel avancé, Management..."
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
                      />
                    </section>

                    {/* Langues */}
                    <section className="space-y-2.5 border-t border-slate-100 pt-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                          Langues
                        </h3>
                        <button
                          type="button"
                          onClick={() => setLanguageRows((prev) => [...prev, { name: '', level: '' }])}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/15 border border-[#C9A24D]/55 px-2.5 py-1 text-[11px] font-semibold text-[#0F172A]"
                        >
                          + Ajouter
                        </button>
                      </div>
                      <datalist id="private-link-language-suggestions">
                        {LANGUAGE_SUGGESTIONS.map((l) => (
                          <option key={l} value={l} />
                        ))}
                      </datalist>
                      <div className="space-y-2">
                        {languageRows.map((row, idx) => {
                          const syncLangs = (nextRows: LanguageEntry[]) => {
                            const norm = nextRows.length > 0 ? nextRows : [{ name: '', level: '' }];
                            setLanguageRows(norm);
                            updateDraftCv((prev) => ({
                              ...prev,
                              languages: norm.map((item) => formatLanguageEntry(item)).filter(Boolean),
                            }));
                          };
                          return (
                            <div key={idx} className="flex items-center gap-2">
                              <input
                                type="text"
                                list="private-link-language-suggestions"
                                value={row.name}
                                placeholder="Langue"
                                onChange={(e) => {
                                  const next = [...languageRows];
                                  next[idx] = { ...row, name: e.target.value };
                                  syncLangs(next);
                                }}
                                className="flex-1 rounded-xl border border-slate-200 bg-[#F8FAFC] px-2.5 py-1.5 text-xs"
                              />
                              <select
                                value={row.level}
                                onChange={(e) => {
                                  const next = [...languageRows];
                                  next[idx] = { ...row, level: e.target.value };
                                  syncLangs(next);
                                }}
                                className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-2.5 py-1.5 text-xs"
                              >
                                <option value="">Sans niveau</option>
                                {LANGUAGE_LEVEL_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.value}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  syncLangs(
                                    languageRows.length === 1
                                      ? [{ name: '', level: '' }]
                                      : languageRows.filter((_, i) => i !== idx)
                                  )
                                }
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    {/* Certifications */}
                    <section className="space-y-2 border-t border-slate-100 pt-4">
                      <label className="block text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                        Certifications (séparées par des virgules)
                      </label>
                      <textarea
                        rows={2}
                        value={draftCv.certifications.join(', ')}
                        onChange={(e) =>
                          updateDraftCv((prev) => ({
                            ...prev,
                            certifications: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          }))
                        }
                        placeholder="Ex : Certification PMP, Google Analytics..."
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
                      />
                    </section>

                    {/* Projets */}
                    <section className="space-y-2.5 border-t border-slate-100 pt-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                          Projets ({(draftCv.projects || []).length})
                        </h3>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraftCv((prev) => ({
                              ...prev,
                              projects: [
                                ...(prev.projects || []),
                                { title: '', role: '', period: '', description: '' },
                              ],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D]/15 border border-[#C9A24D]/55 px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Ajouter
                        </button>
                      </div>
                      <div className="space-y-2.5">
                        {(draftCv.projects || []).map((proj, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-bold text-[#64748B]">
                                Projet #{idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    projects: (prev.projects || []).filter((_, i) => i !== idx),
                                  }))
                                }
                                className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:underline"
                              >
                                <Trash2 className="w-3 h-3" />
                                Supprimer
                              </button>
                            </div>
                            <input
                              type="text"
                              value={proj.title}
                              placeholder="Titre du projet"
                              onChange={(e) =>
                                updateDraftCv((prev) => ({
                                  ...prev,
                                  projects: (prev.projects || []).map((item, i) =>
                                    i === idx ? { ...item, title: e.target.value } : item
                                  ),
                                }))
                              }
                              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                value={proj.role}
                                placeholder="Rôle"
                                onChange={(e) =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    projects: (prev.projects || []).map((item, i) =>
                                      i === idx ? { ...item, role: e.target.value } : item
                                    ),
                                  }))
                                }
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                              />
                              <input
                                type="text"
                                value={proj.period}
                                placeholder="Année"
                                onChange={(e) =>
                                  updateDraftCv((prev) => ({
                                    ...prev,
                                    projects: (prev.projects || []).map((item, i) =>
                                      i === idx ? { ...item, period: e.target.value } : item
                                    ),
                                  }))
                                }
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <textarea
                              rows={2}
                              value={proj.description}
                              placeholder="Description et résultats"
                              onChange={(e) =>
                                updateDraftCv((prev) => ({
                                  ...prev,
                                  projects: (prev.projects || []).map((item, i) =>
                                    i === idx ? { ...item, description: e.target.value } : item
                                  ),
                                }))
                              }
                              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* Centres d'intérêt */}
                    <section className="space-y-2 border-t border-slate-100 pt-4">
                      <label className="block text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                        Centres d’intérêt (séparés par des virgules)
                      </label>
                      <input
                        type="text"
                        value={(draftCv.interests || []).join(', ')}
                        onChange={(e) =>
                          updateDraftCv((prev) => ({
                            ...prev,
                            interests: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          }))
                        }
                        placeholder="Ex : Veille technologique, Photographie, Bénévolat..."
                        className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
                      />
                    </section>

                    {/* Lettre de motivation associée le cas échéant */}
                    {draftCoverLetter && (
                      <section className="space-y-2 border-t border-slate-100 pt-4">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                            Lettre de motivation adaptée
                          </label>
                          <button
                            type="button"
                            onClick={() => navigator.clipboard.writeText(draftCoverLetter)}
                            className="text-xs font-semibold text-[#8A661A] hover:underline"
                          >
                            Copier
                          </button>
                        </div>
                        <textarea
                          rows={5}
                          value={draftCoverLetter}
                          onChange={(e) => {
                            setDraftCoverLetter(e.target.value);
                            setHasUnsavedEdits(true);
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs leading-relaxed"
                        />
                      </section>
                    )}

                    {/* Save Button */}
                    <div className="pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={handleSaveAllEdits}
                        disabled={savingEdits}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-3 text-xs sm:text-sm font-bold text-[#C9A24D] shadow-sm min-h-[46px]"
                      >
                        {savingEdits ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        Enregistrer mes modifications
                      </button>
                    </div>
                  </div>
                )}

                {/* TAB 2: DESIGN, COULEURS & MODÈLE */}
                {activeTab === 'design' && (
                  <div className="space-y-5">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
                        Couleur principale
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {ACCENT_PALETTE.map((c) => (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => handleUpdateAppearance(draftTemplateId, c.hex)}
                            className={`w-9 h-9 rounded-xl border-2 flex items-center justify-center transition-transform duration-200 ${
                              draftAccentColor.toLowerCase() === c.hex.toLowerCase()
                                ? 'border-[#0F172A] scale-105'
                                : 'border-white shadow-xs'
                            }`}
                            style={{ backgroundColor: c.hex }}
                            title={c.name}
                          >
                            {draftAccentColor.toLowerCase() === c.hex.toLowerCase() && (
                              <Check className="w-3.5 h-3.5 text-white" />
                            )}
                          </button>
                        ))}
                        <input
                          type="color"
                          value={draftAccentColor}
                          onChange={(e) => handleUpdateAppearance(draftTemplateId, e.target.value)}
                          title="Couleur personnalisée"
                          className="w-9 h-9 rounded-xl border border-slate-200 cursor-pointer p-0.5"
                        />
                      </div>
                    </div>

                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
                        Style de police
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {FONT_OPTIONS.map((f) => {
                          const active = (draftCv.fontFamily || 'sans') === f.id;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() =>
                                handleUpdateAppearance(draftTemplateId, draftAccentColor, f.id)
                              }
                              className={`rounded-xl border p-2.5 text-left transition-all ${
                                active
                                  ? 'border-[#C9A24D] bg-[#C9A24D]/12 ring-1 ring-[#C9A24D]/40'
                                  : 'border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <p className="text-xs font-bold text-[#0F172A]">{f.label}</p>
                              <p className="text-[11px] text-[#64748B]">{f.hint}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
                        Modèle de CV ({templates.length})
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[260px] overflow-y-auto pr-1">
                        {templates.map((tpl) => {
                          const active = tpl.id === draftTemplateId;
                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() =>
                                handleUpdateAppearance(tpl.id, draftAccentColor || tpl.accentColor)
                              }
                              className={`rounded-xl border p-2.5 text-left transition-all ${
                                active
                                  ? 'border-[#C9A24D] bg-[#C9A24D]/12 ring-1 ring-[#C9A24D]/40'
                                  : 'border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <p className="text-xs font-bold text-[#0F172A] truncate">{tpl.name}</p>
                              <p className="text-[11px] text-[#64748B] truncate mt-0.5">{tpl.tag}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 3: JOB OFFER ADAPTATION WITH QUOTA */}
                {activeTab === 'adapt' && (
                  <JobAdaptationPanel
                    cvData={draftCv}
                    cvTitle={draftTitle || linkDoc.title}
                    cvRef={{ kind: 'privateLink', id: normalizedToken }}
                    quota={quotaView}
                    adaptationSettings={adaptationSettings}
                    interviewSettings={interviewSettings}
                    commerce={commerce}
                    user={user}
                    onRequireAuth={() => onOpenAccount('login')}
                    onAdaptationApplied={onAdaptationApplied}
                    onApplyAcceptedChanges={async ({ cvPatch, coverLetter }) => {
                      const nextCv: CvData = {
                        ...draftCv,
                        ...cvPatch,
                      };
                      const nextLetter = coverLetter ?? draftCoverLetter;
                      setDraftCv(nextCv);
                      if (typeof nextLetter === 'string') setDraftCoverLetter(nextLetter);
                      await persistUnlockedChanges(
                        nextCv,
                        draftTitle,
                        draftTemplateId,
                        draftAccentColor,
                        nextLetter
                      );
                    }}
                  />
                )}
              </>
            )}
          </div>
        </div>

        {/* Live CV Preview */}
        <div className="lg:col-span-6">
          <CvRenderer
            cv={displayedCv}
            layout={activeTemplate.layout}
            accentColor={displayedAccentColor}
            hasPhoto={activeTemplate.hasPhoto || Boolean(displayedCv.photoDataUrl)}
            showWatermark={!isUnlocked}
            cvRef={cvRef}
          />
        </div>
      </div>

      {/* Offscreen Pack Cover Letter Renderer for PDF export */}
      <div
        ref={letterRef}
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
          formData={letterFormData}
          layout={letterLayout}
          accentColor={displayedAccentColor}
          fontFamily={displayedCv.fontFamily || 'sans'}
          showWatermark={!isUnlocked}
        />
      </div>

      {/* Photo Cropper Modal */}
      <PhotoCropModal
        open={Boolean(rawPhotoForCrop)}
        imageSrc={rawPhotoForCrop || ''}
        shape={activePhotoShape}
        onClose={() => setRawPhotoForCrop(null)}
        onConfirm={(croppedDataUrl) => {
          updateDraftCv((prev) => ({ ...prev, photoDataUrl: croppedDataUrl }));
          setRawPhotoForCrop(null);
        }}
      />
    </div>
  );
};
