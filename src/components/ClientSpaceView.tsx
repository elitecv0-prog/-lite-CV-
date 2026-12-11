import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  Coins,
  Copy,
  CreditCard,
  Download,
  Edit3,
  FileText,
  FileUp,
  HelpCircle,
  Languages,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  deleteUser,
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { BrandLogo } from './BrandLogo';
import { DRAFT_STORAGE_KEY } from './CvWorkspace';
import { CoverLetterRenderer } from './CoverLetterRenderer';
import { CvRenderer } from './CvRenderer';
import { InterviewCoachPanel } from './InterviewCoachPanel';
import {
  loginWithEmail,
  logoutUser,
  registerWithEmail,
  sendPasswordResetFr,
  signInWithGoogleSmart,
  translateAuthErrorFr,
} from '../lib/auth';
import { layoutToDocxMeta, normalizeCvFontSize } from '../lib/cvDensity';
import { formatCvFormatBadgeLabel, normalizeCvFormat } from '../lib/cvFormat';
import {
  downloadCoverLetterAsPdf,
  downloadCoverLetterAsWord,
} from '../lib/exportCoverLetter';
import {
  downloadBase64File,
  downloadCvAsPdf,
  downloadServerProtectedWord,
  fileToBase64,
  triggerBlobDownload,
  verifyServerCvExport,
} from '../lib/exportCv';
import { db } from '../lib/firebase';
import {
  generateInterviewPrepFromServer,
  persistInterviewSession,
} from '../lib/interviewSessions';
import {
  buildWhatsAppUrl,
  findOfferByIdOrAlias,
  formatCurrencyAmount,
  isCvAdaptationOffer,
  isFullPackOffer,
} from '../lib/pricing';
import { isPrivateLinkInvalidOrExpired, parseTimestampMs } from '../lib/privateLinks';
import {
  AdaptationLogEntry,
  AdaptationSettings,
  AdaptedOfferDoc,
  CommerceSettings,
  CoverLetterDoc,
  CvData,
  CvTemplate,
  InterviewSessionDoc,
  InterviewSettings,
  OfferItem,
  PaymentOrderDoc,
  PrivateLinkDoc,
  UnlockedFileDoc,
  UserCvDoc,
} from '../types/cv';

type ClientSpaceTab =
  | 'cvs'
  | 'adaptations'
  | 'offers'
  | 'interview'
  | 'payments'
  | 'support'
  | 'account';

interface ClientSpaceViewProps {
  user: User | null;
  templates: CvTemplate[];
  offers: OfferItem[];
  commerce: CommerceSettings;
  adaptationSettings: AdaptationSettings;
  interviewSettings: InterviewSettings;
  savedCvs: UserCvDoc[];
  coverLetters?: CoverLetterDoc[];
  ownedPrivateLinks: PrivateLinkDoc[];
  adaptedOffers: AdaptedOfferDoc[];
  interviewSessions: InterviewSessionDoc[];
  orders: PaymentOrderDoc[];
  onBackHome: () => void;
  onOpenSavedCv: (cvDoc: UserCvDoc, openAdapt?: boolean) => void;
  onOpenPrivateLink: (token: string, openAdapt?: boolean) => void;
  onOpenCoverLetter?: (letterId?: string) => void;
  onDeleteSavedCv: (id: string) => Promise<void>;
  onDeleteCoverLetter?: (id: string) => Promise<void>;
  onAccountDeleted: () => void;
}

type UnifiedClientCv =
  | {
      kind: 'userCv';
      id: string;
      title: string;
      status: 'locked' | 'unlocked';
      templateId: string;
      accentColor: string;
      cvData: CvData;
      offerLabel: string;
      priceLabel: string;
      adaptationsRemaining: number;
      rechargesUsed: number;
      unlimitedAdaptations: boolean;
      rechargeRequested: boolean;
      includedCoverLetterUnlocked: boolean;
      interviewUnlocked: boolean;
      englishCvData: CvData | null;
      englishCvUnlocked: boolean;
      updatedAtMs: number;
      raw: UserCvDoc;
    }
  | {
      kind: 'privateLink';
      id: string;
      title: string;
      status: 'locked' | 'unlocked';
      templateId: string;
      accentColor: string;
      cvData: CvData;
      offerLabel: string;
      priceLabel: string;
      adaptationsRemaining: number;
      rechargesUsed: number;
      unlimitedAdaptations: boolean;
      rechargeRequested: boolean;
      includedCoverLetterUnlocked: boolean;
      interviewUnlocked: boolean;
      englishCvData: CvData | null;
      englishCvUnlocked: boolean;
      updatedAtMs: number;
      raw: PrivateLinkDoc;
    };

interface UnifiedPaymentLog {
  id: string;
  cvTitle: string;
  action: AdaptationLogEntry['action'];
  note: string;
  createdAtMs: number;
}

const SUPPORT_EMAIL = 'elitecv0@gmail.com';

function formatFrDate(raw: unknown): string {
  const ms = parseTimestampMs(raw);
  if (ms === null) return 'Récemment';
  return new Date(ms).toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export const ClientSpaceView: React.FC<ClientSpaceViewProps> = ({
  user,
  templates,
  offers,
  commerce,
  adaptationSettings,
  interviewSettings,
  savedCvs,
  coverLetters = [],
  ownedPrivateLinks,
  adaptedOffers,
  interviewSessions,
  orders,
  onBackHome,
  onOpenSavedCv,
  onOpenPrivateLink,
  onOpenCoverLetter,
  onDeleteSavedCv,
  onDeleteCoverLetter,
  onAccountDeleted,
}) => {
  const [activeTab, setActiveTab] = useState<ClientSpaceTab>('cvs');

  // Sign-in gate state when user === null
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');

  // Offscreen CV & Cover Letter renderers for PDF export
  const [offscreenTarget, setOffscreenTarget] = useState<{
    cv: CvData;
    template: CvTemplate;
    accentColor: string;
    verified: boolean;
  } | null>(null);
  const offscreenRef = useRef<HTMLDivElement | null>(null);
  const [offscreenLetterTarget, setOffscreenLetterTarget] = useState<CoverLetterDoc | null>(null);
  const offscreenLetterRef = useRef<HTMLDivElement | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState('');

  // Recharge UI state
  const [openRechargeKey, setOpenRechargeKey] = useState<string | null>(null);
  const [requestingRechargeKey, setRequestingRechargeKey] = useState<string | null>(null);

  // Expanded adapted offer cover letter
  const [expandedOfferId, setExpandedOfferId] = useState<string | null>(null);

  // Interview training state
  const [interviewCvKey, setInterviewCvKey] = useState<string>('');
  const [interviewOfferText, setInterviewOfferText] = useState<string>('');
  const [selectedAdaptedOfferId, setSelectedAdaptedOfferId] = useState<string>('');
  const [extractingOfferFile, setExtractingOfferFile] = useState(false);
  const [interviewLoading, setInterviewLoading] = useState(false);
  const [interviewError, setInterviewError] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [optimisticSessions, setOptimisticSessions] = useState<Record<string, InterviewSessionDoc>>({});

  // Payment logs fetched across user's CVs
  const [paymentLogs, setPaymentLogs] = useState<UnifiedPaymentLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Account deletion state
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [needsReauthPassword, setNeedsReauthPassword] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');

  // Merge userCvs and valid ownedPrivateLinks
  const activePrivateLinks = useMemo(
    () => ownedPrivateLinks.filter((l) => !isPrivateLinkInvalidOrExpired(l)),
    [ownedPrivateLinks]
  );

  const activeTokenSet = useMemo(
    () => new Set(activePrivateLinks.map((l) => l.token)),
    [activePrivateLinks]
  );

  const expiredOrRevokedLinksCount = ownedPrivateLinks.filter(
    (l) =>
      isPrivateLinkInvalidOrExpired(l) &&
      !(l.replacedByToken && activeTokenSet.has(l.replacedByToken))
  ).length;

  const allCvs: UnifiedClientCv[] = useMemo(() => {
    const list: UnifiedClientCv[] = [
      ...savedCvs.map((cvDoc) => {
        const matchedOffer = findOfferByIdOrAlias(offers, cvDoc.offerId) || null;
        return {
          kind: 'userCv' as const,
          id: cvDoc.id,
          title: cvDoc.title || cvDoc.cvData?.fullName || 'Mon CV',
          status: cvDoc.status,
          templateId: cvDoc.templateId,
          accentColor: cvDoc.accentColor,
          cvData: {
            ...cvDoc.cvData,
            fontSize: normalizeCvFontSize(cvDoc.fontSize ?? cvDoc.cvData?.fontSize, cvDoc.cvData),
          },
          offerLabel: matchedOffer?.title || 'CV sur la plateforme',
          priceLabel: matchedOffer?.priceLabel || '',
          adaptationsRemaining:
            typeof cvDoc.adaptationsRemaining === 'number'
              ? cvDoc.adaptationsRemaining
              : matchedOffer && (isFullPackOffer(matchedOffer) || isCvAdaptationOffer(matchedOffer))
              ? 1
              : adaptationSettings.includedAdaptations,
          rechargesUsed: typeof cvDoc.rechargesUsed === 'number' ? cvDoc.rechargesUsed : 0,
          unlimitedAdaptations: Boolean(cvDoc.unlimitedAdaptations),
          rechargeRequested: Boolean(cvDoc.rechargeRequested),
          includedCoverLetterUnlocked: Boolean(cvDoc.includedCoverLetterUnlocked),
          interviewUnlocked: Boolean(cvDoc.interviewUnlocked),
          englishCvData: cvDoc.englishCvData || null,
          englishCvUnlocked: Boolean(cvDoc.englishCvUnlocked),
          updatedAtMs: parseTimestampMs(cvDoc.updatedAt) || parseTimestampMs(cvDoc.createdAt) || 0,
          raw: cvDoc,
        };
      }),
      ...activePrivateLinks.map((link) => ({
        kind: 'privateLink' as const,
        id: link.token,
        title: link.title || link.clientName || 'Mon CV',
        status: link.status,
        templateId: link.templateId,
        accentColor: link.accentColor,
        cvData: {
          ...link.cvData,
          fontSize: normalizeCvFontSize(link.fontSize ?? link.cvData?.fontSize, link.cvData),
        },
        offerLabel: link.offerLabel || 'Lien privé personnalisé',
        priceLabel: link.priceLabel || '',
        adaptationsRemaining:
          typeof link.adaptationsRemaining === 'number'
            ? link.adaptationsRemaining
            : adaptationSettings.includedAdaptations,
        rechargesUsed: typeof link.rechargesUsed === 'number' ? link.rechargesUsed : 0,
        unlimitedAdaptations: Boolean(link.unlimitedAdaptations),
        rechargeRequested: Boolean(link.rechargeRequested),
        includedCoverLetterUnlocked: Boolean(link.includedCoverLetterUnlocked),
        interviewUnlocked: Boolean(link.interviewUnlocked),
        englishCvData: link.englishCvData || null,
        englishCvUnlocked: Boolean(link.englishCvUnlocked),
        updatedAtMs: parseTimestampMs(link.updatedAt) || parseTimestampMs(link.createdAt) || 0,
        raw: link,
      })),
    ];
    return list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [savedCvs, activePrivateLinks, offers, adaptationSettings.includedAdaptations]);

  useEffect(() => {
    if (!interviewCvKey && allCvs.length > 0) {
      setInterviewCvKey(`${allCvs[0].kind}:${allCvs[0].id}`);
    }
  }, [allCvs, interviewCvKey]);

  const mergedInterviewSessions: InterviewSessionDoc[] = useMemo(() => {
    const byId = new Map<string, InterviewSessionDoc>();
    for (const s of interviewSessions) {
      byId.set(s.id, { ...s, ...(optimisticSessions[s.id] || {}) });
    }
    for (const [id, opt] of Object.entries(optimisticSessions)) {
      if (!byId.has(id)) {
        byId.set(id, opt);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) =>
        (parseTimestampMs(b.updatedAt) || parseTimestampMs(b.createdAt) || 0) -
        (parseTimestampMs(a.updatedAt) || parseTimestampMs(a.createdAt) || 0)
    );
  }, [interviewSessions, optimisticSessions]);

  const activeInterviewSession = useMemo(() => {
    if (selectedSessionId) {
      return mergedInterviewSessions.find((s) => s.id === selectedSessionId) || null;
    }
    return mergedInterviewSessions[0] || null;
  }, [mergedInterviewSessions, selectedSessionId]);

  // Load adaptation & recharge logs when viewing Paiements tab
  useEffect(() => {
    if (!user || activeTab !== 'payments' || allCvs.length === 0) return;
    let cancelled = false;
    setLoadingLogs(true);

    const loadAllLogs = async () => {
      const collected: UnifiedPaymentLog[] = [];
      await Promise.all(
        allCvs.map(async (item) => {
          const colName = item.kind === 'privateLink' ? 'privateLinks' : 'userCvs';
          try {
            const snap = await getDocs(
              query(
                collection(db, colName, item.id, 'adaptationLogs'),
                orderBy('createdAt', 'desc')
              )
            );
            snap.docs.forEach((d) => {
              const entry = d.data() as AdaptationLogEntry;
              collected.push({
                id: `${colName}:${item.id}:${d.id}`,
                cvTitle: item.title,
                action: entry.action,
                note: entry.note,
                createdAtMs: parseTimestampMs(entry.createdAt) || 0,
              });
            });
          } catch {
            // Ignore unreadable subcollection on locked private link
          }
        })
      );
      if (!cancelled) {
        collected.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setPaymentLogs(collected);
        setLoadingLogs(false);
      }
    };

    void loadAllLogs();
    return () => {
      cancelled = true;
    };
  }, [user, activeTab, allCvs]);

  const rechargePriceLabel = formatCurrencyAmount(
    adaptationSettings.rechargePriceAmount,
    commerce.primaryCurrency
  );

  // Auth Gate (sign-in required for Mon espace)
  if (!user) {
    const handleEmailAuth = async (e: React.FormEvent) => {
      e.preventDefault();
      setAuthError('');
      setAuthInfo('');
      setAuthBusy(true);
      try {
        if (authMode === 'reset') {
          await sendPasswordResetFr(email);
          setAuthInfo('Un e-mail de réinitialisation a été envoyé à votre adresse.');
        } else if (authMode === 'register') {
          await registerWithEmail(email, password);
          setAuthInfo('Compte créé ! Bienvenue dans votre espace client.');
        } else {
          await loginWithEmail(email, password);
        }
      } catch (err) {
        setAuthError(translateAuthErrorFr(err));
      } finally {
        setAuthBusy(false);
      }
    };

    const handleGoogle = async () => {
      setAuthError('');
      setAuthInfo('');
      setAuthBusy(true);
      try {
        const res = await signInWithGoogleSmart();
        if (res.redirected) {
          setAuthInfo('Redirection vers Google en cours...');
        }
      } catch (err) {
        setAuthError(translateAuthErrorFr(err));
      } finally {
        setAuthBusy(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
        <header className="bg-white border-b border-slate-200/85 px-4 py-3">
          <div className="max-w-5xl mx-auto flex items-center justify-between">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              <ArrowLeft className="w-4 h-4" />
              Retour à l’accueil
            </button>
            <div className="flex items-center gap-2.5">
              <BrandLogo size="md" />
              <span className="text-base font-bold text-[#0F172A] font-display">
                Elite CV · Mon espace
              </span>
            </div>
          </div>
        </header>

        <div className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200/90 p-6 sm:p-7 shadow-lg space-y-5">
            <div className="text-center space-y-2">
              <BrandLogo size="xl" className="mx-auto" />
              <h1 className="text-xl font-bold text-[#0F172A] font-display">Mon espace client</h1>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Connectez-vous pour accéder à vos CV, téléchargements PDF/Word, adaptations aux
                offres, entraînements aux entretiens et suivi de paiements.
              </p>
            </div>

            <button
              type="button"
              onClick={handleGoogle}
              disabled={authBusy}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs transition-all disabled:opacity-50 min-h-[44px]"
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

            <div className="relative flex items-center justify-center">
              <div className="border-t border-slate-200 w-full" />
              <span className="bg-white px-2 text-[11px] text-[#64748B] uppercase">ou par e-mail</span>
              <div className="border-t border-slate-200 w-full" />
            </div>

            {authMode !== 'reset' && (
              <div className="flex rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError('');
                    setAuthInfo('');
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all ${
                    authMode === 'login'
                      ? 'bg-[#0F172A] text-[#C9A24D] shadow-xs'
                      : 'text-[#64748B]'
                  }`}
                >
                  Connexion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError('');
                    setAuthInfo('');
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all ${
                    authMode === 'register'
                      ? 'bg-[#0F172A] text-[#C9A24D] shadow-xs'
                      : 'text-[#64748B]'
                  }`}
                >
                  Créer un compte
                </button>
              </div>
            )}

            <form onSubmit={handleEmailAuth} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">E-mail</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="vous@exemple.fr"
                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] outline-none focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35"
                />
              </div>

              {authMode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#0F172A]">
                      Mot de passe
                    </label>
                    {authMode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('reset');
                          setAuthError('');
                          setAuthInfo('');
                        }}
                        className="text-[11px] font-semibold text-[#8A661A] hover:underline"
                      >
                        Mot de passe oublié ?
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="6 caractères minimum"
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] outline-none focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-sm font-bold text-[#0F172A] shadow-sm transition-all disabled:opacity-50 min-h-[44px]"
              >
                {authBusy
                  ? 'Chargement...'
                  : authMode === 'reset'
                  ? 'Envoyer le lien de réinitialisation'
                  : authMode === 'register'
                  ? 'Créer mon compte'
                  : 'Se connecter'}
              </button>

              {authMode === 'reset' && (
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className="w-full text-center text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
                >
                  Retour à la connexion
                </button>
              )}
            </form>

            {authInfo && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                {authInfo}
              </p>
            )}
            {authError && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                {authError}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Signed-in actions
  const handleDownloadPdf = async (
    item: UnifiedClientCv,
    variant: 'primary' | 'english' = 'primary'
  ) => {
    const isEn = variant === 'english';
    if (!user) return;
    if (isEn ? !item.englishCvUnlocked || !item.englishCvData : item.status !== 'unlocked') return;
    const key = `${isEn ? 'pdf-en' : 'pdf'}:${item.kind}:${item.id}`;
    setDownloadingKey(key);
    try {
      const idToken = await user.getIdToken();
      await verifyServerCvExport(
        { targetType: item.kind, targetId: item.id, idToken, variant },
        'pdf'
      );
      const targetCv = isEn && item.englishCvData ? item.englishCvData : item.cvData;
      const slug = `${item.title || 'mon-cv'}${isEn ? '-EN' : ''}.pdf`;
      const fontSizeChanged =
        item.kind === 'privateLink' &&
        normalizeCvFontSize(item.raw.fontSize ?? item.raw.cvData?.fontSize, item.raw.cvData) !==
          normalizeCvFontSize(item.cvData.fontSize, item.cvData);
      if (
        !isEn &&
        item.kind === 'privateLink' &&
        item.raw.hasPdfFile &&
        !item.raw.clientEditedAt &&
        !fontSizeChanged
      ) {
        try {
          const snap = await getDoc(doc(db, 'privateLinks', item.id, 'unlockedFiles', 'pdf'));
          if (snap.exists()) {
            const fileDoc = snap.data() as UnlockedFileDoc;
            if (fileDoc.storageUrl) {
              const resp = await fetch(fileDoc.storageUrl);
              if (resp.ok) {
                triggerBlobDownload(await resp.blob(), fileDoc.fileName);
                return;
              }
            } else if (fileDoc.base64Data) {
              downloadBase64File(fileDoc.base64Data, fileDoc.mimeType, fileDoc.fileName);
              return;
            }
          }
        } catch {
          // Fallback to live export below
        }
      }

      const tpl = templates.find((t) => t.id === item.templateId) || templates[0];
      setOffscreenTarget({
        cv: targetCv,
        template: tpl,
        accentColor: item.accentColor || tpl.accentColor,
        verified: true,
      });
      await new Promise((r) => setTimeout(r, 150));
      if (offscreenRef.current) {
        await downloadCvAsPdf(offscreenRef.current, slug);
      }
    } catch (err) {
      setActionNotice(
        err instanceof Error ? err.message : 'Téléchargement PDF refusé côté serveur.'
      );
      window.setTimeout(() => setActionNotice(''), 4000);
    } finally {
      setOffscreenTarget(null);
      setDownloadingKey(null);
    }
  };

  const handleDownloadWord = async (
    item: UnifiedClientCv,
    variant: 'primary' | 'english' = 'primary'
  ) => {
    const isEn = variant === 'english';
    if (!user) return;
    if (isEn ? !item.englishCvUnlocked || !item.englishCvData : item.status !== 'unlocked') return;
    const key = `${isEn ? 'word-en' : 'word'}:${item.kind}:${item.id}`;
    setDownloadingKey(key);
    try {
      const idToken = await user.getIdToken();
      await verifyServerCvExport(
        { targetType: item.kind, targetId: item.id, idToken, variant },
        'word'
      );
      const targetCv = isEn && item.englishCvData ? item.englishCvData : item.cvData;
      const slug = `${item.title || 'mon-cv'}${isEn ? '-EN' : ''}.docx`;
      const fontSizeChanged =
        item.kind === 'privateLink' &&
        normalizeCvFontSize(item.raw.fontSize ?? item.raw.cvData?.fontSize, item.raw.cvData) !==
          normalizeCvFontSize(item.cvData.fontSize, item.cvData);
      if (
        !isEn &&
        item.kind === 'privateLink' &&
        item.raw.hasWordFile &&
        !item.raw.clientEditedAt &&
        !fontSizeChanged
      ) {
        try {
          const snap = await getDoc(doc(db, 'privateLinks', item.id, 'unlockedFiles', 'word'));
          if (snap.exists()) {
            const fileDoc = snap.data() as UnlockedFileDoc;
            if (fileDoc.storageUrl) {
              const resp = await fetch(fileDoc.storageUrl);
              if (resp.ok) {
                triggerBlobDownload(await resp.blob(), fileDoc.fileName);
                return;
              }
            } else if (fileDoc.base64Data) {
              downloadBase64File(fileDoc.base64Data, fileDoc.mimeType, fileDoc.fileName);
              return;
            }
          }
        } catch {
          // Fallback to server-generated DOCX export below
        }
      }

      const tpl = templates.find((t) => t.id === item.templateId) || templates[0];
      await downloadServerProtectedWord({
        target: {
          targetType: item.kind,
          targetId: item.id,
          idToken,
          variant,
        },
        cv: targetCv,
        accentHex: item.accentColor || tpl.accentColor,
        fileName: slug,
        layoutMeta: layoutToDocxMeta(tpl.layout, item.accentColor || tpl.accentColor, targetCv),
      });
    } catch (err) {
      setActionNotice(
        err instanceof Error ? err.message : 'Téléchargement Word refusé côté serveur.'
      );
      window.setTimeout(() => setActionNotice(''), 4000);
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDownloadLetterPdf = async (letter: CoverLetterDoc) => {
    if (letter.status !== 'unlocked') return;
    const key = `letter-pdf:${letter.id}`;
    setDownloadingKey(key);
    try {
      setOffscreenLetterTarget(letter);
      await new Promise((r) => setTimeout(r, 150));
      if (offscreenLetterRef.current) {
        const slug = `${letter.title || 'lettre-motivation'}.pdf`;
        await downloadCoverLetterAsPdf(offscreenLetterRef.current, slug);
      }
    } finally {
      setOffscreenLetterTarget(null);
      setDownloadingKey(null);
    }
  };

  const handleDownloadLetterWord = async (letter: CoverLetterDoc) => {
    if (letter.status !== 'unlocked') return;
    const key = `letter-word:${letter.id}`;
    setDownloadingKey(key);
    try {
      const slug = `${letter.title || 'lettre-motivation'}.docx`;
      await downloadCoverLetterAsWord({
        formData: letter.formData,
        layout: letter.layout || 'classic',
        accentColor: letter.accentColor || '#0F172A',
        fontFamily: letter.fontFamily || 'sans',
        fileName: slug,
      });
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleRequestRecharge = async (item: UnifiedClientCv) => {
    const key = `${item.kind}:${item.id}`;
    if (
      item.rechargeRequested ||
      item.unlimitedAdaptations ||
      item.adaptationsRemaining > 0 ||
      item.rechargesUsed >= adaptationSettings.maxRecharges
    ) {
      return;
    }

    setRequestingRechargeKey(key);
    const colName = item.kind === 'privateLink' ? 'privateLinks' : 'userCvs';
    try {
      await updateDoc(doc(db, colName, item.id), {
        rechargeRequested: true,
        rechargeRequestedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, colName, item.id, 'adaptationLogs'), {
        action: 'client_recharge_request',
        delta: 0,
        balanceAfter: 0,
        note: `Demande de recharge depuis Mon espace (${rechargePriceLabel})`,
        userId: user.uid,
        createdAt: serverTimestamp(),
      });
      setActionNotice('Demande enregistrée ! Envoyez votre preuve de paiement sur WhatsApp.');
      setTimeout(() => setActionNotice(''), 4000);
    } catch {
      setActionNotice('Impossible d’enregistrer la demande. Contactez l’assistance sur WhatsApp.');
    } finally {
      setRequestingRechargeKey(null);
    }
  };

  const handleImportInterviewOfferFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setInterviewError('');
    setExtractingOfferFile(true);
    try {
      const base64Data = await fileToBase64(file);
      const res = await fetch('/api/ai/extract-job-offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          base64Data,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        jobOfferText?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'Impossible de lire ce fichier d’offre.');
      }
      setInterviewOfferText(json.jobOfferText || '');
      setSelectedAdaptedOfferId('');
    } catch (err) {
      setInterviewError(
        err instanceof Error ? err.message : 'Erreur lors de l’import de l’offre d’emploi.'
      );
    } finally {
      setExtractingOfferFile(false);
    }
  };

  const handleGenerateInterview = async (overrideParams?: {
    cvKey?: string;
    offerText?: string;
    adaptedOfferId?: string;
    jobTitleHint?: string;
  }) => {
    const targetCvKey = overrideParams?.cvKey || interviewCvKey;
    const selectedCv = allCvs.find((c) => `${c.kind}:${c.id}` === targetCvKey) || allCvs[0];
    if (!selectedCv) {
      setInterviewError('Créez ou rattachez d’abord un CV dans « Mes CV ».');
      return;
    }
    const rawOffer = (overrideParams?.offerText ?? interviewOfferText).trim();
    const effectiveOfferText =
      rawOffer.length > 0
        ? rawOffer
        : `Entretien général basé sur le profil du CV : ${selectedCv.cvData.headline || selectedCv.title}`;

    setInterviewError('');
    setInterviewLoading(true);
    try {
      const generated = await generateInterviewPrepFromServer({
        cvData: selectedCv.cvData,
        jobOffer: effectiveOfferText,
      });

      const firstLine = rawOffer.split('\n').map((s) => s.trim()).find(Boolean) || '';
      const derivedJobTitle =
        overrideParams?.jobTitleHint ||
        (firstLine.length >= 3
          ? firstLine.slice(0, 120)
          : selectedCv.cvData.headline || selectedCv.title || 'Entretien ciblé');

      const createdSession = await persistInterviewSession({
        user,
        interviewSettings,
        cvKind: selectedCv.kind,
        cvId: selectedCv.id,
        cvTitle: selectedCv.title,
        adaptedOfferId: overrideParams?.adaptedOfferId || selectedAdaptedOfferId || undefined,
        jobTitle: derivedJobTitle,
        jobOfferText: effectiveOfferText,
        pitch60s: generated.pitch60s,
        questions: generated.questions,
        questionsForRecruiter: generated.questionsForRecruiter,
        practicalTips: generated.practicalTips,
      });

      setOptimisticSessions((prev) => ({
        ...prev,
        [createdSession.id]: createdSession,
      }));
      setSelectedSessionId(createdSession.id);
    } catch (err) {
      setInterviewError(
        err instanceof Error
          ? err.message
          : "Le service de préparation à l'entretien est très sollicité en ce moment. Réessayez dans un instant."
      );
    } finally {
      setInterviewLoading(false);
    }
  };

  const handlePrepareFromAdaptedOffer = (offer: AdaptedOfferDoc) => {
    const targetKey = `${offer.cvKind}:${offer.cvId}`;
    const hasMatchingCv = allCvs.some((c) => `${c.kind}:${c.id}` === targetKey);
    const resolvedCvKey = hasMatchingCv
      ? targetKey
      : allCvs[0]
      ? `${allCvs[0].kind}:${allCvs[0].id}`
      : '';

    if (resolvedCvKey) setInterviewCvKey(resolvedCvKey);
    setInterviewOfferText(offer.jobOfferText);
    setSelectedAdaptedOfferId(offer.id);
    setActiveTab('interview');

    const existingSession = mergedInterviewSessions.find(
      (s) =>
        s.adaptedOfferId === offer.id ||
        (s.jobOfferText && s.jobOfferText.trim() === offer.jobOfferText.trim())
    );
    if (existingSession) {
      setSelectedSessionId(existingSession.id);
      setInterviewError('');
      return;
    }

    void handleGenerateInterview({
      cvKey: resolvedCvKey,
      offerText: offer.jobOfferText,
      adaptedOfferId: offer.id,
      jobTitleHint: offer.jobTitle,
    });
  };

  const handleDeleteAccountAndData = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'SUPPRIMER') {
      setDeleteError('Tapez exactement SUPPRIMER pour confirmer.');
      return;
    }

    setDeleteError('');
    setDeletingAccount(true);

    const runCleanup = async () => {
      // 1. Delete adaptedOffers
      const adaptedSnap = await getDocs(collection(db, 'users', user.uid, 'adaptedOffers'));
      await Promise.all(adaptedSnap.docs.map((d) => deleteDoc(d.ref)));

      // 2. Delete interviewSessions
      const interviewSnap = await getDocs(collection(db, 'users', user.uid, 'interviewSessions'));
      await Promise.all(interviewSnap.docs.map((d) => deleteDoc(d.ref)));

      // 3. Delete userCvs + their adaptationLogs
      for (const cvDoc of savedCvs) {
        const logsSnap = await getDocs(collection(db, 'userCvs', cvDoc.id, 'adaptationLogs'));
        await Promise.all(logsSnap.docs.map((d) => deleteDoc(d.ref)));
        await deleteDoc(doc(db, 'userCvs', cvDoc.id));
      }

      // 4. Detach ownerUid on active owned privateLinks (leave private link intact)
      for (const link of activePrivateLinks) {
        await updateDoc(doc(db, 'privateLinks', link.token), {
          ownerUid: '',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      // 5. Clear local draft
      try {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // ignore
      }
    };

    try {
      // Re-authenticate if requested explicitly first
      if (needsReauthPassword && user.email) {
        if (reauthPassword) {
          const cred = EmailAuthProvider.credential(user.email, reauthPassword);
          await reauthenticateWithCredential(user, cred);
        } else {
          await reauthenticateWithPopup(user, new GoogleAuthProvider());
        }
      }

      await runCleanup();
      await deleteUser(user);
      onAccountDeleted();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/requires-recent-login') {
        const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
        setNeedsReauthPassword(true);
        setDeleteError(
          hasPasswordProvider
            ? 'Pour votre sécurité, saisissez votre mot de passe ci-dessous puis cliquez à nouveau sur Supprimer.'
            : 'Pour votre sécurité, reconnectez-vous avec Google puis cliquez à nouveau sur Supprimer.'
        );
      } else {
        setDeleteError(translateAuthErrorFr(err));
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  const tabs: { id: ClientSpaceTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'cvs', label: `Mes CV (${allCvs.length})`, icon: FileText },
    { id: 'adaptations', label: 'Adaptations', icon: Sparkles },
    { id: 'offers', label: `Mes offres adaptées (${adaptedOffers.length})`, icon: Briefcase },
    { id: 'interview', label: 'Entretien', icon: MessageSquare },
    { id: 'payments', label: 'Paiements', icon: CreditCard },
    { id: 'support', label: 'Assistance', icon: HelpCircle },
    { id: 'account', label: 'Supprimer mon compte', icon: ShieldAlert },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] pb-14">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200/90 shadow-[0_1px_12px_rgba(15,23,42,0.04)]">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] shadow-2xs transition-all"
            >
              <ArrowLeft className="w-4 h-4 text-[#9A7420]" />
              Accueil
            </button>
            <BrandLogo size="md" />
            <div>
              <h1 className="text-base sm:text-lg font-bold text-[#0F172A] font-display">
                Mon espace client
              </h1>
              <p className="text-xs text-[#64748B] truncate max-w-[240px] sm:max-w-none">
                {user.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => logoutUser()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] transition-all"
          >
            <LogOut className="w-4 h-4 text-[#64748B]" />
            Se déconnecter
          </button>
        </div>

        {/* Navigation Tabs */}
        <nav className="max-w-7xl mx-auto px-4 flex gap-2 overflow-x-auto no-scrollbar border-t border-slate-100">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-semibold border-b-2 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'border-[#C9A24D] text-[#0F172A]'
                    : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#9A7420]' : ''}`} />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <div className="max-w-7xl mx-auto px-4 pt-6 space-y-5">
        {actionNotice && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-900">
            {actionNotice}
          </div>
        )}

        {/* TAB 1: MES CV */}
        {activeTab === 'cvs' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#0F172A] font-display">Mes CV</h2>
                <p className="text-xs text-[#64748B]">
                  Retrouvez vos CV créés sur la plateforme et ceux rattachés par lien privé.
                </p>
              </div>
              <button
                type="button"
                onClick={onBackHome}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2.5 text-xs font-bold text-[#C9A24D] shadow-sm transition-all"
              >
                + Créer un nouveau CV
              </button>
            </div>

            {expiredOrRevokedLinksCount > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                <span>
                  {expiredOrRevokedLinksCount} lien(s) privé(s) rattaché(s) ont été révoqué(s) ou
                  ont expiré et ne sont plus accessibles.
                </span>
                <a
                  href={buildWhatsAppUrl(
                    commerce.whatsappNumber,
                    'Bonjour Elite CV, un de mes liens privés n’est plus valide. Pouvez-vous me renvoyer un accès ?'
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-emerald-800 underline"
                >
                  Contacter mon conseiller sur WhatsApp
                </a>
              </div>
            )}

            {allCvs.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-[#0F172A]">
                  Aucun CV dans votre espace pour le moment.
                </p>
                <p className="text-xs text-[#64748B] max-w-md mx-auto">
                  Créez un CV depuis un modèle, importez un CV existant ou ouvrez votre lien privé
                  en étant connecté(e) pour l’ajouter ici automatiquement.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {allCvs.map((item) => {
                  const unlocked = item.status === 'unlocked';
                  const pdfBusy = downloadingKey === `pdf:${item.kind}:${item.id}`;
                  const wordBusy = downloadingKey === `word:${item.kind}:${item.id}`;
                  return (
                    <div
                      key={`${item.kind}:${item.id}`}
                      className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs space-y-4 flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-[#0F172A] font-display">
                              {item.title}
                            </h3>
                            <p className="text-xs text-[#64748B] mt-0.5">
                              {item.offerLabel}
                              {item.priceLabel ? ` · ${item.priceLabel}` : ''}
                            </p>
                          </div>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                              unlocked
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {unlocked ? 'Débloqué' : 'En attente de paiement'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
                          <span className="rounded-md bg-[#F8FAFC] border border-slate-200 px-2 py-0.5 font-medium">
                            {item.kind === 'privateLink' ? 'Lien privé permanent' : 'CV compte'}
                          </span>
                          <span className="rounded-md bg-[#F8FAFC] border border-slate-200 px-2 py-0.5 font-medium">
                            {formatCvFormatBadgeLabel(item.cvData)}
                          </span>
                          <span className="rounded-md bg-[#F8FAFC] border border-slate-200 px-2 py-0.5 font-medium font-mono-tabular">
                            {normalizeCvFontSize(item.cvData.fontSize, item.cvData)} pt
                          </span>
                          {item.englishCvData && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${
                                item.englishCvUnlocked
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-amber-50 border-amber-200 text-amber-800'
                              }`}
                            >
                              <Languages className="w-3 h-3" />
                              {item.englishCvUnlocked ? 'Version EN débloquée' : 'Version EN (à débloquer)'}
                            </span>
                          )}
                          {unlocked && item.includedCoverLetterUnlocked && (
                            <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-800">
                              Lettre incluse
                            </span>
                          )}
                          {unlocked && item.interviewUnlocked && (
                            <button
                              type="button"
                              onClick={() => {
                                setInterviewCvKey(`${item.kind}:${item.id}`);
                                setActiveTab('interview');
                              }}
                              className="rounded-md bg-[#0F172A] px-2 py-0.5 font-semibold text-[#C9A24D] hover:bg-[#1E293B]"
                            >
                              Entretien ({interviewSettings.includedEvaluations} éval.)
                            </button>
                          )}
                          <span>
                            {item.unlimitedAdaptations
                              ? 'Adaptations illimitées'
                              : `Adaptations restantes : ${item.adaptationsRemaining}`}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2 pt-3 border-t border-slate-100">
                        {unlocked ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => handleDownloadPdf(item, 'primary')}
                                disabled={downloadingKey !== null}
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3 py-2.5 text-xs font-bold text-[#0F172A] shadow-2xs transition-all"
                              >
                                {pdfBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                                PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadWord(item, 'primary')}
                                disabled={downloadingKey !== null}
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2.5 text-xs font-bold text-white shadow-2xs transition-all"
                              >
                                {wordBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <FileText className="w-3.5 h-3.5" />
                                )}
                                Word
                              </button>
                            </div>
                            {item.englishCvData && item.englishCvUnlocked && (
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleDownloadPdf(item, 'english')}
                                  disabled={downloadingKey !== null}
                                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#C9A24D] bg-[#FFFDF7] hover:bg-[#C9A24D]/15 px-3 py-2 text-xs font-bold text-[#0F172A] transition-all"
                                >
                                  {downloadingKey === `pdf-en:${item.kind}:${item.id}` ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Download className="w-3.5 h-3.5 text-[#9A7420]" />
                                  )}
                                  PDF (EN)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDownloadWord(item, 'english')}
                                  disabled={downloadingKey !== null}
                                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#0F172A]/25 bg-white hover:bg-[#F8FAFC] px-3 py-2 text-xs font-bold text-[#0F172A] transition-all"
                                >
                                  {downloadingKey === `word-en:${item.kind}:${item.id}` ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <FileText className="w-3.5 h-3.5 text-[#0F172A]" />
                                  )}
                                  Word (EN)
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] text-[#64748B] bg-[#F8FAFC] border border-slate-200 rounded-xl p-2.5">
                            Téléchargement PDF et Word débloqué dès validation du paiement par
                            l’administrateur.
                          </p>
                        )}

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              item.kind === 'privateLink'
                                ? onOpenPrivateLink(item.id)
                                : onOpenSavedCv(item.raw)
                            }
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 px-3 py-2 text-xs font-semibold text-[#0F172A] transition-all"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-[#9A7420]" />
                            {unlocked ? 'Modifier / Mettre en forme' : 'Consulter / Payer'}
                          </button>
                          {item.kind === 'userCv' && (
                            <button
                              type="button"
                              onClick={() => onDeleteSavedCv(item.id)}
                              title="Supprimer ce CV"
                              className="p-2 rounded-xl border border-slate-200 text-[#64748B] hover:text-rose-600 hover:border-rose-200 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Standalone Cover Letters Section */}
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] font-display">
                    Mes lettres de motivation ({coverLetters.length})
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Lettres rédigées avec le studio Lettre de motivation.
                  </p>
                </div>
                {onOpenCoverLetter && (
                  <button
                    type="button"
                    onClick={() => onOpenCoverLetter()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3.5 py-2 text-xs font-bold text-[#C9A24D] shadow-2xs transition-all"
                  >
                    + Nouvelle lettre
                  </button>
                )}
              </div>

              {coverLetters.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-[#64748B]">
                  Aucune lettre de motivation enregistrée pour le moment.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {coverLetters.map((letter) => {
                    const unlocked = letter.status === 'unlocked';
                    const pdfBusy = downloadingKey === `letter-pdf:${letter.id}`;
                    const wordBusy = downloadingKey === `letter-word:${letter.id}`;
                    return (
                      <div
                        key={letter.id}
                        className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs space-y-3 flex flex-col justify-between"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-[#0F172A] font-display truncate">
                              {letter.title || letter.formData?.targetJobTitle || 'Lettre de motivation'}
                            </h4>
                            <p className="text-xs text-[#64748B] truncate mt-0.5">
                              {letter.formData?.companyName || 'Entreprise ciblée'}
                            </p>
                          </div>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                              unlocked
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {unlocked ? 'Débloquée' : 'En attente de paiement'}
                          </span>
                        </div>

                        <div className="space-y-2 pt-2 border-t border-slate-100">
                          {unlocked && (
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => void handleDownloadLetterPdf(letter)}
                                disabled={downloadingKey !== null}
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3 py-2 text-xs font-bold text-[#0F172A]"
                              >
                                {pdfBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                                PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadLetterWord(letter)}
                                disabled={downloadingKey !== null}
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3 py-2 text-xs font-bold text-white"
                              >
                                {wordBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <FileText className="w-3.5 h-3.5" />
                                )}
                                Word
                              </button>
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            {onOpenCoverLetter && (
                              <button
                                type="button"
                                onClick={() => onOpenCoverLetter(letter.id)}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#0F172A]"
                              >
                                <Edit3 className="w-3.5 h-3.5 text-[#9A7420]" />
                                {unlocked ? 'Modifier / Télécharger' : 'Ouvrir / Payer'}
                              </button>
                            )}
                            {onDeleteCoverLetter && (
                              <button
                                type="button"
                                onClick={() => void onDeleteCoverLetter(letter.id)}
                                title="Supprimer cette lettre"
                                className="p-2 rounded-xl border border-slate-200 text-[#64748B] hover:text-rose-600 hover:border-rose-200 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: ADAPTATIONS & RECHARGES */}
        {activeTab === 'adaptations' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-white border border-slate-200/90 p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#0F172A] font-display">
                  Adaptations aux offres d’emploi
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Chaque CV inclut {adaptationSettings.includedAdaptations} adaptation(s). Tarif
                  d’une recharge : <strong>{rechargePriceLabel}</strong> (jusqu’à{' '}
                  {adaptationSettings.maxRecharges} recharges par CV).
                </p>
              </div>
            </div>

            {allCvs.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-[#64748B]">
                Aucun CV disponible pour le moment.
              </div>
            ) : (
              <div className="space-y-3">
                {allCvs.map((item) => {
                  const key = `${item.kind}:${item.id}`;
                  const unlocked = item.status === 'unlocked';
                  const exhausted = !item.unlimitedAdaptations && item.adaptationsRemaining <= 0;
                  const maxReached =
                    !item.unlimitedAdaptations &&
                    item.rechargesUsed >= adaptationSettings.maxRecharges;
                  const showRechargeBox = openRechargeKey === key;
                  const whatsappMsg = `Bonjour Elite CV, je souhaite recharger les adaptations pour mon CV « ${item.title} » (Réf : ${item.id}). Tarif recharge : ${rechargePriceLabel}. Voici ma preuve de paiement.`;

                  return (
                    <div
                      key={key}
                      className="rounded-2xl bg-white border border-slate-200/90 p-5 space-y-3 shadow-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-bold text-[#0F172A]">{item.title}</h3>
                          <p className="text-xs text-[#64748B] mt-0.5">
                            {item.unlimitedAdaptations ? (
                              <span className="font-semibold text-emerald-700">
                                Adaptations illimitées
                              </span>
                            ) : (
                              <>
                                Adaptations restantes :{' '}
                                <strong className="text-[#0F172A]">
                                  {item.adaptationsRemaining}
                                </strong>{' '}
                                · Recharges :{' '}
                                <strong className="text-[#0F172A]">
                                  {item.rechargesUsed}/{adaptationSettings.maxRecharges}
                                </strong>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {unlocked ? (
                            <button
                              type="button"
                              onClick={() =>
                                item.kind === 'privateLink'
                                  ? onOpenPrivateLink(item.id, true)
                                  : onOpenSavedCv(item.raw, true)
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3.5 py-2 text-xs font-bold text-[#C9A24D] transition-all"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              Adapter à une offre
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
                              <Lock className="w-3.5 h-3.5" />
                              Débloquez ce CV d’abord
                            </span>
                          )}

                          {unlocked && !item.unlimitedAdaptations && !maxReached && (
                            <button
                              type="button"
                              onClick={() =>
                                setOpenRechargeKey(showRechargeBox ? null : key)
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3.5 py-2 text-xs font-bold text-[#0F172A] transition-all"
                            >
                              <Coins className="w-3.5 h-3.5" />
                              Recharger ({rechargePriceLabel})
                            </button>
                          )}
                        </div>
                      </div>

                      {exhausted && !maxReached && (
                        <p className="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                          Vos adaptations incluses sont utilisées. Rechargez pour{' '}
                          <strong>{rechargePriceLabel}</strong>.
                        </p>
                      )}

                      {maxReached && (
                        <p className="text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                          Limite de {adaptationSettings.maxRecharges} recharges atteinte pour ce CV.
                          Contactez votre conseiller sur WhatsApp.
                        </p>
                      )}

                      {showRechargeBox && (
                        <div className="rounded-xl border border-[#C9A24D]/55 bg-[#C9A24D]/8 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-bold text-[#0F172A]">
                              Comment payer la recharge ({rechargePriceLabel})
                            </p>
                            {item.rechargeRequested && (
                              <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 border border-amber-300 rounded-lg px-2 py-0.5">
                                Demande envoyée
                              </span>
                            )}
                          </div>
                          <div className="rounded-xl bg-white border border-slate-200 p-3 text-xs text-[#0F172A] whitespace-pre-line leading-relaxed">
                            {commerce.paymentMethodsText}
                          </div>
                          {commerce.paymentNote && (
                            <p className="text-[11px] text-[#64748B]">{commerce.paymentNote}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            <a
                              href={buildWhatsAppUrl(commerce.whatsappNumber, whatsappMsg)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition-all"
                            >
                              <MessageCircle className="w-4 h-4" />
                              Envoyer la preuve sur WhatsApp
                            </a>
                            {exhausted && !item.rechargeRequested && !maxReached && (
                              <button
                                type="button"
                                disabled={requestingRechargeKey === key}
                                onClick={() => handleRequestRecharge(item)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3.5 py-2.5 text-xs font-bold text-white transition-all"
                              >
                                {requestingRechargeKey === key && (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                )}
                                J’ai payé (notifier l’administrateur)
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: MES OFFRES ADAPTÉES */}
        {activeTab === 'offers' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold text-[#0F172A] font-display">
                Mes offres adaptées
              </h2>
              <p className="text-xs text-[#64748B]">
                Historique des offres pour lesquelles vous avez adapté votre CV, avec mots-clés et
                lettre de motivation générée.
              </p>
            </div>

            {adaptedOffers.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-[#64748B]">
                Aucune offre adaptée enregistrée pour le moment. Ouvrez un CV débloqué et cliquez
                sur « Adapter à une offre » pour enregistrer vos candidatures ciblées ici.
              </div>
            ) : (
              <div className="space-y-3">
                {adaptedOffers.map((offer) => {
                  const isOpen = expandedOfferId === offer.id;
                  return (
                    <div
                      key={offer.id}
                      className="rounded-2xl bg-white border border-slate-200/90 p-5 space-y-3 shadow-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                            {offer.jobTitle}
                          </h3>
                          <p className="text-xs text-[#64748B] mt-0.5">
                            CV utilisé : <strong>{offer.cvTitle}</strong> ·{' '}
                            {formatFrDate(offer.createdAt)} · {offer.appliedChangesCount} section(s)
                            appliquée(s)
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handlePrepareFromAdaptedOffer(offer)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3 py-1.5 text-xs font-semibold text-[#C9A24D]"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            Préparer l’entretien
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              deleteDoc(doc(db, 'users', user.uid, 'adaptedOffers', offer.id))
                            }
                            className="p-2 rounded-xl border border-slate-200 text-[#64748B] hover:text-rose-600"
                            title="Supprimer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {offer.adaptationSummary && (
                        <p className="text-xs text-[#0F172A] leading-relaxed bg-[#F8FAFC] border border-slate-200/70 rounded-xl p-3">
                          {offer.adaptationSummary}
                        </p>
                      )}

                      {offer.matchedKeywords.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-emerald-800">
                            Mots-clés alignés :
                          </span>
                          {offer.matchedKeywords.map((kw, i) => (
                            <span
                              key={i}
                              className="text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md px-2 py-0.5"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}

                      {offer.missingKeywords.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-amber-800">
                            Mots-clés absents de votre parcours :
                          </span>
                          {offer.missingKeywords.map((kw, i) => (
                            <span
                              key={i}
                              className="text-[11px] bg-amber-50 text-amber-800 border border-amber-200 rounded-md px-2 py-0.5"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}

                      {offer.coverLetter && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setExpandedOfferId(isOpen ? null : offer.id)}
                            className="text-xs font-semibold text-[#8A661A] hover:underline"
                          >
                            {isOpen
                              ? 'Masquer la lettre de motivation'
                              : 'Voir la lettre de motivation'}
                          </button>
                          {isOpen && (
                            <div className="mt-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2">
                              <p className="text-xs text-[#0F172A] whitespace-pre-line leading-relaxed">
                                {offer.coverLetter}
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(offer.coverLetter || '');
                                  setActionNotice('Lettre de motivation copiée.');
                                  setTimeout(() => setActionNotice(''), 2500);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F172A] hover:underline"
                              >
                                <Copy className="w-3.5 h-3.5 text-[#9A7420]" />
                                Copier la lettre
                              </button>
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
        )}

        {/* TAB 4: ENTRAÎNEMENT AUX ENTRETIENS */}
        {activeTab === 'interview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* New Preparation Form */}
              <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200/90 p-5 space-y-4 shadow-xs">
                <div>
                  <h2 className="text-lg font-bold text-[#0F172A] font-display">
                    Préparation et entraînement aux entretiens
                  </h2>
                  <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                    Générez gratuitement votre fiche complète (présentation 60s, 10 questions
                    probables avec méthode STAR, 5 questions au recruteur, conseils pratiques et PDF),
                    puis entraînez-vous avec {interviewSettings.includedEvaluations} évaluations
                    incluses par offre.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    CV utilisé pour l’entretien
                  </label>
                  <select
                    value={interviewCvKey}
                    onChange={(e) => setInterviewCvKey(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#0F172A]"
                  >
                    {allCvs.length === 0 ? (
                      <option value="">Aucun CV disponible</option>
                    ) : (
                      allCvs.map((c) => (
                        <option key={`${c.kind}:${c.id}`} value={`${c.kind}:${c.id}`}>
                          {c.title}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {adaptedOffers.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                      Choisir une offre déjà adaptée (facultatif)
                    </label>
                    <select
                      value={selectedAdaptedOfferId}
                      onChange={(e) => {
                        const found = adaptedOffers.find((o) => o.id === e.target.value);
                        setSelectedAdaptedOfferId(e.target.value);
                        if (found) {
                          setInterviewOfferText(found.jobOfferText);
                          const matchCv = `${found.cvKind}:${found.cvId}`;
                          if (allCvs.some((c) => `${c.kind}:${c.id}` === matchCv)) {
                            setInterviewCvKey(matchCv);
                          }
                        }
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
                    >
                      <option value="">— Saisir ou importer une autre offre —</option>
                      {adaptedOffers.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.jobTitle} ({o.cvTitle})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-[#0F172A]">
                      Offre d’emploi ciblée (collez le texte ou importez un fichier)
                    </label>
                    <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:border-[#C9A24D]">
                      {extractingOfferFile ? (
                        <Loader2 className="w-3 h-3 animate-spin text-[#9A7420]" />
                      ) : (
                        <FileUp className="w-3 h-3 text-[#9A7420]" />
                      )}
                      Importer une offre
                      <input
                        type="file"
                        accept=".pdf,.docx,.txt,image/*"
                        onChange={handleImportInterviewOfferFile}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={4}
                    value={interviewOfferText}
                    onChange={(e) => {
                      setInterviewOfferText(e.target.value);
                      if (selectedAdaptedOfferId) setSelectedAdaptedOfferId('');
                    }}
                    placeholder="Collez l’annonce complète ou précisez le poste visé..."
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>

                {interviewError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                      <p className="text-xs font-medium text-rose-800">{interviewError}</p>
                    </div>
                    <button
                      type="button"
                      disabled={interviewLoading}
                      onClick={() => void handleGenerateInterview()}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-700 hover:bg-rose-800 px-3 py-1.5 text-[11px] font-bold text-white shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Réessayer
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={interviewLoading || extractingOfferFile || allCvs.length === 0}
                  onClick={() => void handleGenerateInterview()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-3 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm disabled:opacity-50 transition-all"
                >
                  {interviewLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Préparation de votre fiche en cours...
                    </>
                  ) : (
                    <>
                      <MessageSquare className="w-4 h-4" />
                      Préparer l’entretien
                    </>
                  )}
                </button>
              </div>

              {/* Saved Interview Sessions History per Offer */}
              <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200/90 p-5 space-y-3 shadow-xs">
                <h3 className="text-sm font-bold text-[#0F172A] font-display">
                  Mes préparations enregistrées ({mergedInterviewSessions.length})
                </h3>
                {mergedInterviewSessions.length === 0 ? (
                  <p className="text-xs text-[#64748B] py-4 text-center">
                    Vos fiches de préparation et vos réponses évaluées apparaîtront ici par offre.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                    {mergedInterviewSessions.map((sess) => {
                      const isSelected = activeInterviewSession?.id === sess.id;
                      const evalCount = sess.evaluations
                        ? Object.keys(sess.evaluations).length
                        : 0;
                      const remaining =
                        typeof sess.evaluationsRemaining === 'number'
                          ? sess.evaluationsRemaining
                          : interviewSettings.includedEvaluations;
                      return (
                        <div
                          key={sess.id}
                          className={`rounded-xl border p-3 flex items-start justify-between gap-2 transition-colors ${
                            isSelected
                              ? 'border-[#C9A24D] bg-[#C9A24D]/8'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSessionId(sess.id);
                              setInterviewError('');
                            }}
                            className="flex-1 text-left min-w-0"
                          >
                            <p className="text-xs font-bold text-[#0F172A] truncate">
                              {sess.jobTitle}
                            </p>
                            <p className="text-[11px] text-[#64748B] mt-0.5 truncate">
                              {sess.cvTitle} · {sess.questions?.length || 0} questions ·{' '}
                              {evalCount} évaluée(s)
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="text-[10px] font-semibold text-[#0F172A] bg-white border border-slate-200 rounded px-1.5 py-0.5 font-mono-tabular">
                                {sess.unlimitedEvaluations
                                  ? 'Évaluations illimitées'
                                  : `${remaining} éval. restante(s)`}
                              </span>
                              <span className="text-[10px] text-[#64748B]">
                                {formatFrDate(sess.createdAt)}
                              </span>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOptimisticSessions((prev) => {
                                const copy = { ...prev };
                                delete copy[sess.id];
                                return copy;
                              });
                              if (selectedSessionId === sess.id) {
                                setSelectedSessionId(null);
                              }
                              void deleteDoc(
                                doc(db, 'users', user.uid, 'interviewSessions', sess.id)
                              );
                            }}
                            className="p-1.5 rounded-lg text-[#64748B] hover:text-rose-600 shrink-0"
                            title="Supprimer cette préparation"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Active Coach Panel */}
            {activeInterviewSession && (() => {
              const matchedCv =
                allCvs.find(
                  (c) =>
                    activeInterviewSession.cvKind &&
                    activeInterviewSession.cvId &&
                    `${c.kind}:${c.id}` ===
                      `${activeInterviewSession.cvKind}:${activeInterviewSession.cvId}`
                ) ||
                allCvs.find((c) => `${c.kind}:${c.id}` === interviewCvKey) ||
                allCvs[0];

              return (
                <InterviewCoachPanel
                  user={user}
                  cvData={matchedCv?.cvData || ({} as CvData)}
                  commerce={commerce}
                  interviewSettings={interviewSettings}
                  session={activeInterviewSession}
                  onSessionUpdated={(patch) => {
                    setOptimisticSessions((prev) => ({
                      ...prev,
                      [activeInterviewSession.id]: {
                        ...(prev[activeInterviewSession.id] || activeInterviewSession),
                        ...patch,
                      },
                    }));
                  }}
                />
              );
            })()}
          </div>
        )}

        {/* TAB 5: PAIEMENTS */}
        {activeTab === 'payments' && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold text-[#0F172A] font-display">
                Paiements & Statut de mes CV
              </h2>
              <p className="text-xs text-[#64748B]">
                Suivez le statut de déblocage de vos CV et vos demandes de recharges.
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200/90 p-5 space-y-3 shadow-xs">
              <h3 className="text-sm font-bold text-[#0F172A]">Statut de chaque CV</h3>
              {allCvs.length === 0 ? (
                <p className="text-xs text-[#64748B]">Aucun CV enregistré pour le moment.</p>
              ) : (
                <div className="space-y-2.5">
                  {allCvs.map((item) => {
                    const unlocked = item.status === 'unlocked';
                    return (
                      <div
                        key={`pay:${item.kind}:${item.id}`}
                        className="rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-xs font-bold text-[#0F172A]">{item.title}</p>
                          <p className="text-[11px] text-[#64748B] mt-0.5">
                            {item.offerLabel}
                            {item.priceLabel ? ` · ${item.priceLabel}` : ''}
                            {item.rechargeRequested ? ' · Recharge en attente de validation' : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                              unlocked
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {unlocked ? 'Payé / Débloqué' : 'En attente de paiement'}
                          </span>
                          {!unlocked && (
                            <a
                              href={buildWhatsAppUrl(
                                commerce.whatsappNumber,
                                `Bonjour Elite CV, voici ma preuve de paiement pour débloquer mon CV « ${item.title} » (Réf : ${item.id}).`
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              Envoyer preuve
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {orders.length > 0 && (
              <div className="rounded-2xl bg-white border border-slate-200/90 p-5 space-y-3 shadow-xs">
                <h3 className="text-sm font-bold text-[#0F172A]">Commandes enregistrées</h3>
                <div className="space-y-2">
                  {orders.map((ord) => {
                    const hasDiscount =
                      typeof ord.normalPriceAmount === 'number' &&
                      typeof ord.appliedPriceAmount === 'number' &&
                      ord.appliedPriceAmount < ord.normalPriceAmount;
                    return (
                      <div
                        key={ord.id}
                        className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-[#0F172A]">{ord.offerTitle}</p>
                            {ord.promoCode && (
                              <span className="rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                Code {ord.promoCode}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#64748B]">
                            {ord.method} · {formatFrDate(ord.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="text-right font-mono-tabular">
                            {hasDiscount && (
                              <span className="line-through text-[#64748B] mr-1.5">
                                {formatCurrencyAmount(
                                  ord.normalPriceAmount!,
                                  commerce.primaryCurrency
                                )}
                              </span>
                            )}
                            <span className="font-bold text-[#0F172A]">{ord.priceLabel}</span>
                          </div>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                              ord.status === 'unlocked'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {ord.status === 'unlocked' ? 'Débloquée' : 'En attente'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-white border border-slate-200/90 p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0F172A]">
                  Historique des recharges et mouvements d’adaptations
                </h3>
                {loadingLogs && <Loader2 className="w-4 h-4 animate-spin text-[#9A7420]" />}
              </div>
              {paymentLogs.length === 0 ? (
                <p className="text-xs text-[#64748B]">
                  Aucun mouvement de recharge enregistré pour le moment.
                </p>
              ) : (
                <div className="space-y-2">
                  {paymentLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#0F172A]">
                          {log.cvTitle} — {log.note}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {log.createdAtMs
                            ? new Date(log.createdAtMs).toLocaleString('fr-FR', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })
                            : 'Récent'}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          log.action === 'client_recharge_request'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : log.action === 'admin_add' || log.action === 'admin_unlimited'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {log.action === 'client_recharge_request'
                          ? 'En attente'
                          : log.action === 'admin_add' || log.action === 'admin_unlimited'
                          ? 'Validé'
                          : 'Utilisé'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 6: ASSISTANCE */}
        {activeTab === 'support' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-white border border-slate-200/90 p-6 space-y-4 shadow-xs">
              <h2 className="text-lg font-bold text-[#0F172A] font-display">
                Assistance directe
              </h2>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Un conseiller Elite CV vous répond sur WhatsApp ou par e-mail pour vos paiements,
                modifications de CV ou nouveaux liens privés.
              </p>
              <div className="space-y-2.5">
                <a
                  href={buildWhatsAppUrl(
                    commerce.whatsappNumber,
                    `Bonjour Elite CV, je vous contacte depuis mon espace client (${user.email}).`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition-all"
                >
                  <MessageCircle className="w-4 h-4" />
                  Contacter sur WhatsApp ({commerce.whatsappNumber})
                </a>
                <a
                  href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
                    'Assistance Elite CV — Espace client'
                  )}`}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-3 text-sm font-bold text-[#C9A24D] shadow-sm transition-all"
                >
                  <Mail className="w-4 h-4" />
                  Envoyer un e-mail ({SUPPORT_EMAIL})
                </a>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200/90 p-6 space-y-3 shadow-xs">
              <h3 className="text-base font-bold text-[#0F172A] font-display">
                Moyens de paiement acceptés
              </h3>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3.5 text-xs text-[#0F172A] whitespace-pre-line leading-relaxed">
                {commerce.paymentMethodsText}
              </div>
              {commerce.paymentNote && (
                <p className="text-xs text-[#64748B] leading-relaxed">{commerce.paymentNote}</p>
              )}
            </div>
          </div>
        )}

        {/* TAB 7: SUPPRIMER MON COMPTE ET MES DONNÉES */}
        {activeTab === 'account' && (
          <div className="max-w-xl rounded-2xl bg-white border border-rose-200 p-6 space-y-4 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#0F172A] font-display">
                  Supprimer mon compte et mes données
                </h2>
                <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                  Cette action est irréversible. Tous vos CV enregistrés sur ce compte, vos offres
                  adaptées, vos sessions d’entretien et votre compte d’accès seront définitivement
                  supprimés.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#0F172A]">
                Tapez <strong>SUPPRIMER</strong> pour confirmer :
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="SUPPRIMER"
                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A]"
              />
            </div>

            {needsReauthPassword &&
              user.providerData.some((p) => p.providerId === 'password') && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0F172A]">
                    Confirmez votre mot de passe actuel :
                  </label>
                  <input
                    type="password"
                    value={reauthPassword}
                    onChange={(e) => setReauthPassword(e.target.value)}
                    placeholder="Mot de passe"
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A]"
                  />
                </div>
              )}

            {deleteError && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                {deleteError}
              </p>
            )}

            <button
              type="button"
              disabled={deletingAccount}
              onClick={handleDeleteAccountAndData}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-sm disabled:opacity-50 transition-all"
            >
              {deletingAccount ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
              Supprimer définitivement mon compte et mes données
            </button>
          </div>
        )}
      </div>

      {/* Offscreen A4 / US Letter Renderer for clean PDF exports from Client Space */}
      {offscreenTarget && (
        <div
          style={{
            position: 'fixed',
            left: '-12000px',
            top: '0',
            width: normalizeCvFormat(offscreenTarget.cv).pageFormat === 'letter' ? '816px' : '794px',
            pointerEvents: 'none',
            zIndex: -1,
          }}
        >
          <CvRenderer
            cv={offscreenTarget.cv}
            layout={offscreenTarget.template.layout}
            accentColor={offscreenTarget.accentColor}
            hasPhoto={
              offscreenTarget.template.hasPhoto || Boolean(offscreenTarget.cv.photoDataUrl)
            }
            showWatermark={!offscreenTarget.verified}
            fixedA4Width
            cvRef={offscreenRef}
          />
        </div>
      )}

      {/* Offscreen Cover Letter Renderer for clean PDF exports from Client Space */}
      {offscreenLetterTarget && (
        <div
          ref={offscreenLetterRef}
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
            formData={offscreenLetterTarget.formData}
            layout={offscreenLetterTarget.layout || 'classic'}
            accentColor={offscreenLetterTarget.accentColor || '#0F172A'}
            fontFamily={offscreenLetterTarget.fontFamily || 'sans'}
            showWatermark={false}
          />
        </div>
      )}
    </div>
  );
};
