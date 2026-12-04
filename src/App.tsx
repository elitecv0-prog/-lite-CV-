import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Menu,
  MessageCircle,
  Search,
  Shield,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { AdminDashboard } from './components/AdminDashboard';
import { ClientSpaceView } from './components/ClientSpaceView';
import { CvWorkspace, DRAFT_STORAGE_KEY } from './components/CvWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeView } from './components/HomeView';
import {
  AccountModal,
  HelpModal,
  ImportCvModal,
  InstallModal,
  PricingModal,
  ShareAppModal,
} from './components/Modals';
import { PrivateLinkView } from './components/PrivateLinkView';
import { PwaUpdateBanner } from './components/PwaUpdateBanner';
import {
  BUILTIN_TEMPLATES,
  DEFAULT_ADAPTATION_SETTINGS,
  DEFAULT_COMMERCE_SETTINGS,
  DEFAULT_HOME_SETTINGS,
  DEFAULT_INTERVIEW_SETTINGS,
  DEFAULT_OFFERS,
  EMPTY_CV_DATA,
} from './data/templates';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { usePWAUpdate } from './hooks/usePWAUpdate';
import { consumeGoogleRedirectResult } from './lib/auth';
import { sanitizePrivateToken } from './lib/privateLinks';
import { copyTextToClipboard, PUBLIC_APP_URL, resolvePublicAppUrl } from './lib/publicUrl';
import {
  DEFAULT_PUBLIC_STATS,
  getExactTotalCvCount,
  getSocialProofCopy,
  sanitizeCommunityUrl,
} from './lib/publicStats';
import { sanitizeCvForFirestore } from './lib/exportCv';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  AdaptationSettings,
  AdaptedOfferDoc,
  CommerceSettings,
  CvData,
  CvTemplate,
  HomeSettings,
  InterviewSessionDoc,
  InterviewSettings,
  JobAdaptationProposal,
  OfferItem,
  PaymentOrderDoc,
  PrivateLinkDoc,
  PublicStatsDoc,
  UserCvDoc,
} from './types/cv';

function getInitialRoute(): {
  privateToken: string | null;
  isAdminRoute: boolean;
  isClientSpaceRoute: boolean;
} {
  const params = new URLSearchParams(window.location.search);
  let rawCv = params.get('cv') || '';
  if (!rawCv && window.location.hash.includes('?')) {
    const hashQuery = window.location.hash.slice(window.location.hash.indexOf('?') + 1);
    rawCv = new URLSearchParams(hashQuery).get('cv') || '';
  }
  const cv = sanitizePrivateToken(rawCv);
  const adminParam = params.get('admin');
  const hashAdmin = window.location.hash === '#/admin';
  const espaceParam = params.get('espace');
  const hashEspace = window.location.hash === '#/espace';
  return {
    privateToken: cv.length > 0 ? cv : null,
    isAdminRoute: adminParam === '1' || hashAdmin,
    isClientSpaceRoute: espaceParam === '1' || hashEspace,
  };
}

const RESUME_AFTER_UPDATE_KEY = 'elite_cv_resume_after_update_v1';

interface RestoredWorkspaceDraft {
  cv: CvData;
  templateId: string;
  accentColor?: string;
  stepIndex: number;
  savedId: string | null;
  unlocked: boolean;
  coverLetter: string;
}

function consumeRestoredWorkspaceSession(): RestoredWorkspaceDraft | null {
  try {
    const resumeRaw = sessionStorage.getItem(RESUME_AFTER_UPDATE_KEY);
    if (!resumeRaw) return null;
    sessionStorage.removeItem(RESUME_AFTER_UPDATE_KEY);
    const meta = JSON.parse(resumeRaw) as {
      savedId?: string | null;
      unlocked?: boolean;
      coverLetter?: string;
    };
    const draftRaw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!draftRaw) return null;
    const draft = JSON.parse(draftRaw) as {
      cv?: CvData;
      templateId?: string;
      accentColor?: string;
      stepIndex?: number;
    };
    if (!draft?.cv) return null;
    return {
      cv: draft.cv,
      templateId: draft.templateId || BUILTIN_TEMPLATES[0].id,
      accentColor: draft.accentColor,
      stepIndex: typeof draft.stepIndex === 'number' ? draft.stepIndex : 0,
      savedId: meta.savedId || null,
      unlocked: Boolean(meta.unlocked),
      coverLetter: meta.coverLetter || '',
    };
  } catch {
    return null;
  }
}

export default function App() {
  const initialRoute = useMemo(() => getInitialRoute(), []);
  const restoredSession = useMemo(() => consumeRestoredWorkspaceSession(), []);
  const [activePrivateToken, setActivePrivateToken] = useState<string | null>(
    initialRoute.privateToken
  );
  const [privateLinkInitialTab, setPrivateLinkInitialTab] = useState<'edit' | 'design' | 'adapt'>(
    'edit'
  );
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(initialRoute.isAdminRoute);
  const [clientSpaceOpen, setClientSpaceOpen] = useState<boolean>(
    initialRoute.isClientSpaceRoute
  );

  const [user, setUser] = useState<User | null>(null);
  const [authRedirectError, setAuthRedirectError] = useState<string>('');
  const [publicAppUrl, setPublicAppUrl] = useState<string>('');
  const [shareCopied, setShareCopied] = useState(false);

  const [homeSettings, setHomeSettings] = useState<HomeSettings>(DEFAULT_HOME_SETTINGS);
  const [commerceSettings, setCommerceSettings] = useState<CommerceSettings>(
    DEFAULT_COMMERCE_SETTINGS
  );
  const [adaptationSettings, setAdaptationSettings] = useState<AdaptationSettings>(
    DEFAULT_ADAPTATION_SETTINGS
  );
  const [interviewSettings, setInterviewSettings] = useState<InterviewSettings>(
    DEFAULT_INTERVIEW_SETTINGS
  );
  const [publicStats, setPublicStats] = useState<PublicStatsDoc>(DEFAULT_PUBLIC_STATS);
  const [socialBannerDismissed, setSocialBannerDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('elite_cv_social_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [offers, setOffers] = useState<OfferItem[]>(DEFAULT_OFFERS);
  const [customTemplatesMap, setCustomTemplatesMap] = useState<Record<string, CvTemplate>>({});
  const [savedCvs, setSavedCvs] = useState<UserCvDoc[]>([]);
  const [ownedPrivateLinks, setOwnedPrivateLinks] = useState<PrivateLinkDoc[]>([]);
  const [adaptedOffers, setAdaptedOffers] = useState<AdaptedOfferDoc[]>([]);
  const [interviewSessions, setInterviewSessions] = useState<InterviewSessionDoc[]>([]);
  const [orders, setOrders] = useState<PaymentOrderDoc[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    restoredSession?.templateId || BUILTIN_TEMPLATES[0].id
  );

  // Active client CV workspace state
  const [workspaceOpen, setWorkspaceOpen] = useState(Boolean(restoredSession));
  const [workspaceCvData, setWorkspaceCvData] = useState<CvData>(
    restoredSession?.cv || EMPTY_CV_DATA
  );
  const [workspaceSavedId, setWorkspaceSavedId] = useState<string | null>(
    restoredSession?.savedId || null
  );
  const [workspaceUnlocked, setWorkspaceUnlocked] = useState(
    Boolean(restoredSession?.unlocked)
  );
  const [workspaceCoverLetter, setWorkspaceCoverLetter] = useState(
    restoredSession?.coverLetter || ''
  );
  const [workspaceAccentColor, setWorkspaceAccentColor] = useState<string | undefined>(
    restoredSession?.accentColor
  );
  const [workspaceStepIndex, setWorkspaceStepIndex] = useState<number>(
    restoredSession?.stepIndex || 0
  );
  const [workspaceOpenAdapt, setWorkspaceOpenAdapt] = useState<boolean>(false);
  const [workspaceSessionKey, setWorkspaceSessionKey] = useState<number>(0);

  // Modals & Menu
  const [menuOpen, setMenuOpen] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountModalMode, setAccountModalMode] = useState<'login' | 'register'>('login');
  const [shareOpen, setShareOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { updateAvailable, isUpdating, applyUpdate } = usePWAUpdate();
  const isOnline = useOnlineStatus();

  // Merge built-in templates with Firestore overrides / custom templates
  const allTemplates: CvTemplate[] = useMemo(() => {
    const mergedBuiltins = BUILTIN_TEMPLATES.map((tpl) =>
      customTemplatesMap[tpl.id] ? { ...tpl, ...customTemplatesMap[tpl.id] } : tpl
    );
    const builtinIds = new Set(BUILTIN_TEMPLATES.map((t) => t.id));
    const extras = Object.values(customTemplatesMap).filter((t) => !builtinIds.has(t.id));
    return [...extras, ...mergedBuiltins];
  }, [customTemplatesMap]);

  // Listen to URL hash & history changes (#/admin, #/espace, ?cv=, ?espace=1)
  useEffect(() => {
    const syncRoute = () => {
      const route = getInitialRoute();
      setIsAdminRoute(route.isAdminRoute);
      setClientSpaceOpen(route.isClientSpaceRoute);
      setActivePrivateToken(route.privateToken);
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  // Fetch public HTTPS URL from server
  useEffect(() => {
    fetch('/api/config/public-url')
      .then((r) => r.json())
      .then((d) => {
        if (d.publicUrl) setPublicAppUrl(d.publicUrl);
      })
      .catch(() => {});
  }, []);

  // Auth listener & Google redirect result handler
  useEffect(() => {
    void consumeGoogleRedirectResult().then(({ error }) => {
      if (error) {
        setAuthRedirectError(error);
      }
    });
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) setAuthRedirectError('');
    });
    return () => unsub();
  }, []);

  // Public Firestore listeners: homeSettings, offers, templates
  useEffect(() => {
    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'home'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<HomeSettings>;
          setHomeSettings({
            ...DEFAULT_HOME_SETTINGS,
            ...data,
            slides:
              Array.isArray(data.slides) && data.slides.length > 0
                ? data.slides
                : DEFAULT_HOME_SETTINGS.slides,
          });
        }
      },
      () => {}
    );

    const unsubCommerce = onSnapshot(
      doc(db, 'settings', 'commerce'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<CommerceSettings>;
          setCommerceSettings({
            ...DEFAULT_COMMERCE_SETTINGS,
            ...data,
            secondaryCurrencies: Array.isArray(data.secondaryCurrencies)
              ? data.secondaryCurrencies
              : [],
          });
        }
      },
      () => {}
    );

    const unsubAdaptations = onSnapshot(
      doc(db, 'settings', 'adaptations'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<AdaptationSettings>;
          setAdaptationSettings({
            includedAdaptations:
              typeof data.includedAdaptations === 'number'
                ? data.includedAdaptations
                : DEFAULT_ADAPTATION_SETTINGS.includedAdaptations,
            rechargePriceAmount:
              typeof data.rechargePriceAmount === 'number'
                ? data.rechargePriceAmount
                : DEFAULT_ADAPTATION_SETTINGS.rechargePriceAmount,
            maxRecharges:
              typeof data.maxRecharges === 'number'
                ? data.maxRecharges
                : DEFAULT_ADAPTATION_SETTINGS.maxRecharges,
          });
        }
      },
      () => {}
    );

    const unsubOffers = onSnapshot(
      collection(db, 'offers'),
      (snap) => {
        if (!snap.empty) {
          const list = snap.docs
            .map((d) => ({ ...(d.data() as Omit<OfferItem, 'id'>), id: d.id }))
            .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
          setOffers(list);
        }
      },
      () => {}
    );

    const unsubTemplates = onSnapshot(
      collection(db, 'templates'),
      (snap) => {
        const map: Record<string, CvTemplate> = {};
        snap.docs.forEach((d) => {
          map[d.id] = { ...(d.data() as Omit<CvTemplate, 'id'>), id: d.id };
        });
        setCustomTemplatesMap(map);
      },
      () => {}
    );

    const unsubPublicStats = onSnapshot(
      doc(db, 'stats', 'public'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<PublicStatsDoc>;
          setPublicStats({
            startingCvCount:
              typeof data.startingCvCount === 'number' ? Math.max(0, Math.floor(data.startingCvCount)) : 0,
            realCvCount:
              typeof data.realCvCount === 'number' ? Math.max(0, Math.floor(data.realCvCount)) : 0,
            whatsappCommunityUrl:
              typeof data.whatsappCommunityUrl === 'string' ? data.whatsappCommunityUrl : '',
            updatedAt: data.updatedAt,
          });
        }
      },
      () => {}
    );

    const unsubInterviewSettings = onSnapshot(
      doc(db, 'settings', 'interview'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<InterviewSettings>;
          setInterviewSettings({
            includedEvaluations:
              typeof data.includedEvaluations === 'number'
                ? data.includedEvaluations
                : DEFAULT_INTERVIEW_SETTINGS.includedEvaluations,
            rechargePriceAmount:
              typeof data.rechargePriceAmount === 'number'
                ? data.rechargePriceAmount
                : DEFAULT_INTERVIEW_SETTINGS.rechargePriceAmount,
            evaluationsPerRecharge:
              typeof data.evaluationsPerRecharge === 'number'
                ? data.evaluationsPerRecharge
                : DEFAULT_INTERVIEW_SETTINGS.evaluationsPerRecharge,
          });
        }
      },
      () => {}
    );

    return () => {
      unsubSettings();
      unsubCommerce();
      unsubAdaptations();
      unsubInterviewSettings();
      unsubOffers();
      unsubTemplates();
      unsubPublicStats();
    };
  }, []);

  // Signed-in user's saved CVs, attached private links, adapted offers, interviews & orders
  useEffect(() => {
    if (!user) {
      setSavedCvs([]);
      setOwnedPrivateLinks([]);
      setAdaptedOffers([]);
      setInterviewSessions([]);
      setOrders([]);
      return;
    }

    const unsubUserCvs = onSnapshot(
      query(collection(db, 'userCvs'), where('userId', '==', user.uid)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as Omit<UserCvDoc, 'id'>),
          id: d.id,
        }));
        setSavedCvs(list);
        if (workspaceSavedId) {
          const activeDoc = list.find((d) => d.id === workspaceSavedId);
          if (activeDoc) {
            setWorkspaceUnlocked(activeDoc.status === 'unlocked');
          }
        }
      },
      () => {}
    );

    const unsubOwnedLinks = onSnapshot(
      query(collection(db, 'privateLinks'), where('ownerUid', '==', user.uid)),
      (snap) => {
        setOwnedPrivateLinks(snap.docs.map((d) => d.data() as PrivateLinkDoc));
      },
      () => {}
    );

    const unsubAdaptedOffers = onSnapshot(
      query(
        collection(db, 'users', user.uid, 'adaptedOffers'),
        orderBy('createdAt', 'desc')
      ),
      (snap) => {
        setAdaptedOffers(
          snap.docs.map((d) => ({
            ...(d.data() as Omit<AdaptedOfferDoc, 'id'>),
            id: d.id,
          }))
        );
      },
      () => {}
    );

    const unsubInterviewSessions = onSnapshot(
      query(
        collection(db, 'users', user.uid, 'interviewSessions'),
        orderBy('createdAt', 'desc')
      ),
      (snap) => {
        setInterviewSessions(
          snap.docs.map((d) => ({
            ...(d.data() as Omit<InterviewSessionDoc, 'id'>),
            id: d.id,
          }))
        );
      },
      () => {}
    );

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), where('userId', '==', user.uid)),
      (snap) => {
        setOrders(
          snap.docs.map((d) => ({
            ...(d.data() as Omit<PaymentOrderDoc, 'id'>),
            id: d.id,
          }))
        );
      },
      () => {}
    );

    return () => {
      unsubUserCvs();
      unsubOwnedLinks();
      unsubAdaptedOffers();
      unsubInterviewSessions();
      unsubOrders();
    };
  }, [user, workspaceSavedId]);

  const handleRecordAdaptedOffer = async (info: {
    cvKind: 'userCv' | 'privateLink';
    cvId: string;
    cvTitle: string;
    jobOfferText: string;
    proposal: JobAdaptationProposal;
    appliedChangesCount: number;
  }): Promise<string | undefined> => {
    if (!user) return undefined;
    const rawOffer = info.jobOfferText.trim();
    if (rawOffer.length < 10) return undefined;
    const firstLine = rawOffer.split('\n').map((s) => s.trim()).find(Boolean) || '';
    const derivedJobTitle =
      info.proposal.proposedHeadline?.after ||
      (firstLine.length >= 3 ? firstLine : 'Offre adaptée');

    const created = await addDoc(collection(db, 'users', user.uid, 'adaptedOffers'), {
      userId: user.uid,
      cvKind: info.cvKind,
      cvId: info.cvId.slice(0, 128),
      cvTitle: (info.cvTitle || 'Mon CV').slice(0, 140),
      jobTitle: derivedJobTitle.slice(0, 140),
      jobOfferText: rawOffer.slice(0, 12000),
      adaptationSummary: (info.proposal.adaptationSummary || '').slice(0, 1000),
      matchedKeywords: (info.proposal.matchedKeywords || []).slice(0, 40),
      missingKeywords: (info.proposal.missingKeywords || []).slice(0, 40),
      ...(info.proposal.coverLetter
        ? { coverLetter: info.proposal.coverLetter.slice(0, 15000) }
        : {}),
      appliedChangesCount: Math.max(0, Math.min(50, info.appliedChangesCount)),
      createdAt: serverTimestamp(),
    });
    return created.id;
  };

  const handleSaveUserCv = async (payload: {
    id?: string | null;
    title: string;
    templateId: string;
    accentColor: string;
    cvData: CvData;
    coverLetter?: string;
    atsScore?: number;
    offerId?: string;
  }): Promise<string | null> => {
    if (!user) return null;
    const cleanCv = sanitizeCvForFirestore(payload.cvData);
    const safeUserEmail = user.email ? user.email.trim().slice(0, 180) : '';
    try {
      if (payload.id) {
        await updateDoc(doc(db, 'userCvs', payload.id), {
          title: payload.title,
          templateId: payload.templateId,
          accentColor: payload.accentColor,
          cvData: cleanCv,
          ...(safeUserEmail ? { userEmail: safeUserEmail } : {}),
          ...(payload.coverLetter ? { coverLetter: payload.coverLetter } : {}),
          ...(typeof payload.atsScore === 'number' ? { atsScore: payload.atsScore } : {}),
          ...(payload.offerId ? { offerId: payload.offerId } : {}),
          updatedAt: serverTimestamp(),
        });
        return payload.id;
      }
      const created = await addDoc(collection(db, 'userCvs'), {
        userId: user.uid,
        title: payload.title,
        templateId: payload.templateId,
        accentColor: payload.accentColor,
        status: 'locked',
        cvData: cleanCv,
        ...(safeUserEmail ? { userEmail: safeUserEmail } : {}),
        adaptationsRemaining: adaptationSettings.includedAdaptations,
        rechargesUsed: 0,
        unlimitedAdaptations: false,
        rechargeRequested: false,
        countedInStats: false,
        ...(payload.coverLetter ? { coverLetter: payload.coverLetter } : {}),
        ...(typeof payload.atsScore === 'number' ? { atsScore: payload.atsScore } : {}),
        ...(payload.offerId ? { offerId: payload.offerId } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return created.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'userCvs');
    }
  };

  const handleDeleteSavedCv = async (id: string) => {
    try {
      const logsSnap = await getDocs(collection(db, 'userCvs', id, 'adaptationLogs'));
      await Promise.all(logsSnap.docs.map((d) => deleteDoc(d.ref)));
      await deleteDoc(doc(db, 'userCvs', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `userCvs/${id}`);
    }
  };

  const handleOpenTemplate = (tpl: CvTemplate) => {
    setSelectedTemplateId(tpl.id);
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setWorkspaceCvData({ ...EMPTY_CV_DATA });
    setWorkspaceSavedId(null);
    setWorkspaceUnlocked(false);
    setWorkspaceCoverLetter('');
    setWorkspaceAccentColor(undefined);
    setWorkspaceStepIndex(0);
    setWorkspaceOpenAdapt(false);
    setWorkspaceSessionKey((k) => k + 1);
    setWorkspaceOpen(true);
  };

  const handleImportedCv = (importedData: CvData) => {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setWorkspaceCvData(importedData);
    setWorkspaceSavedId(null);
    setWorkspaceUnlocked(false);
    setWorkspaceCoverLetter('');
    setWorkspaceAccentColor(undefined);
    setWorkspaceStepIndex(10);
    setWorkspaceOpenAdapt(false);
    setWorkspaceSessionKey((k) => k + 1);
    setWorkspaceOpen(true);
  };

  const handleOpenSavedCv = (cvDoc: UserCvDoc, openAdapt = false) => {
    setSelectedTemplateId(cvDoc.templateId);
    setWorkspaceCvData(cvDoc.cvData);
    setWorkspaceSavedId(cvDoc.id);
    setWorkspaceUnlocked(cvDoc.status === 'unlocked');
    setWorkspaceCoverLetter(cvDoc.coverLetter || '');
    setWorkspaceAccentColor(cvDoc.accentColor);
    setWorkspaceStepIndex(openAdapt ? 10 : 0);
    setWorkspaceOpenAdapt(openAdapt);
    setWorkspaceSessionKey((k) => k + 1);
    setWorkspaceOpen(true);
  };

  const effectivePublicUrl = resolvePublicAppUrl({
    adminConfiguredUrl: homeSettings.publicAppUrl,
    serverPublicUrl: publicAppUrl,
  });

  const shareHomeUrl = PUBLIC_APP_URL;

  const triggerShareFeedback = () => {
    setShareCopied(true);
    window.setTimeout(() => {
      setShareCopied(false);
    }, 2800);
  };

  const handleShareApp = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Elite CV',
          text: 'Créez, importez et téléchargez votre CV professionnel en français avec Elite CV :',
          url: shareHomeUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // Fallback to clipboard copy if native share is blocked or unavailable in context
      }
    }

    const copied = await copyTextToClipboard(shareHomeUrl);
    if (copied) {
      triggerShareFeedback();
    } else {
      setShareOpen(true);
    }
  };

  const handleApplyPwaUpdate = () => {
    void applyUpdate(() => {
      if (workspaceOpen) {
        sessionStorage.setItem(
          RESUME_AFTER_UPDATE_KEY,
          JSON.stringify({
            savedId: workspaceSavedId,
            unlocked: workspaceUnlocked,
            coverLetter: workspaceCoverLetter,
          })
        );
      }
    });
  };

  const openClientSpaceRoute = () => {
    window.history.replaceState({}, '', `${window.location.pathname}?espace=1`);
    setActivePrivateToken(null);
    setClientSpaceOpen(true);
  };

  const openHomeRoute = () => {
    window.history.replaceState({}, '', window.location.pathname);
    setActivePrivateToken(null);
    setClientSpaceOpen(false);
  };

  const openPrivateLinkRoute = (token: string, openAdapt = false) => {
    const cleanToken = sanitizePrivateToken(token);
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}?cv=${encodeURIComponent(cleanToken)}`
    );
    setClientSpaceOpen(false);
    setPrivateLinkInitialTab(openAdapt ? 'adapt' : 'edit');
    setActivePrivateToken(cleanToken);
  };

  // 1. PRIVATE LINK DIRECT ROUTE (?cv=token)
  if (activePrivateToken) {
    return (
      <ErrorBoundary>
        <PrivateLinkView
          token={activePrivateToken}
          templates={allTemplates}
          commerce={commerceSettings}
          adaptationSettings={adaptationSettings}
          interviewSettings={interviewSettings}
          whatsappCommunityUrl={publicStats.whatsappCommunityUrl}
          user={user}
          authRedirectError={authRedirectError}
          initialTab={privateLinkInitialTab}
          onOpenAccount={(mode = 'login') => {
            setAccountModalMode(mode);
            setAccountOpen(true);
          }}
          onOpenClientSpace={openClientSpaceRoute}
          onReturnHome={openHomeRoute}
          onAdaptationApplied={handleRecordAdaptedOffer}
        />
        <AccountModal
          open={accountOpen}
          user={user}
          savedCvs={savedCvs}
          ownedPrivateLinks={ownedPrivateLinks}
          initialMode={accountModalMode}
          initialAuthError={authRedirectError}
          autoCloseOnAuth={true}
          onClose={() => setAccountOpen(false)}
          onOpenClientSpace={openClientSpaceRoute}
          onOpenSavedCv={handleOpenSavedCv}
          onOpenPrivateLink={(tok) => openPrivateLinkRoute(tok, false)}
          onDeleteSavedCv={handleDeleteSavedCv}
        />
        <PwaUpdateBanner
          visible={updateAvailable}
          isUpdating={isUpdating}
          onUpdate={handleApplyPwaUpdate}
        />
      </ErrorBoundary>
    );
  }

  // 2. ADMIN ROUTE (#/admin or ?admin=1)
  if (isAdminRoute) {
    return (
      <ErrorBoundary>
        <AdminDashboard
          user={user}
          publicAppUrl={effectivePublicUrl}
          settings={homeSettings}
          commerce={commerceSettings}
          adaptationSettings={adaptationSettings}
          interviewSettings={interviewSettings}
          templates={allTemplates}
          offers={offers}
          onBackPublic={() => {
            window.location.hash = '';
            setIsAdminRoute(false);
          }}
        />
        <PwaUpdateBanner
          visible={updateAvailable}
          isUpdating={isUpdating}
          onUpdate={handleApplyPwaUpdate}
        />
      </ErrorBoundary>
    );
  }

  // 3. CLIENT SPACE ROUTE (Mon espace)
  if (clientSpaceOpen) {
    return (
      <ErrorBoundary>
        <ClientSpaceView
          user={user}
          templates={allTemplates}
          offers={offers}
          commerce={commerceSettings}
          adaptationSettings={adaptationSettings}
          interviewSettings={interviewSettings}
          savedCvs={savedCvs}
          ownedPrivateLinks={ownedPrivateLinks}
          adaptedOffers={adaptedOffers}
          interviewSessions={interviewSessions}
          orders={orders}
          onBackHome={openHomeRoute}
          onOpenSavedCv={(cvDoc, openAdapt) => {
            openHomeRoute();
            handleOpenSavedCv(cvDoc, openAdapt);
          }}
          onOpenPrivateLink={(token, openAdapt) => {
            openPrivateLinkRoute(token, openAdapt);
          }}
          onDeleteSavedCv={handleDeleteSavedCv}
          onAccountDeleted={() => {
            openHomeRoute();
            setWorkspaceOpen(false);
          }}
        />
        <PwaUpdateBanner
          visible={updateAvailable}
          isUpdating={isUpdating}
          onUpdate={handleApplyPwaUpdate}
        />
      </ErrorBoundary>
    );
  }

  const activeTemplate =
    allTemplates.find((t) => t.id === selectedTemplateId) || allTemplates[0];
  const activeSavedCvDoc = workspaceSavedId
    ? savedCvs.find((d) => d.id === workspaceSavedId) || null
    : null;
  const totalCreatedCvs = getExactTotalCvCount(publicStats);
  const socialProofMessage = getSocialProofCopy(totalCreatedCvs);
  const safeCommunityUrl = sanitizeCommunityUrl(publicStats.whatsappCommunityUrl);

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] overflow-x-clip">
        {/* TOP HEADER (Logo, Search, Account, Menu + always-visible nav bar) */}
        <header className="bg-white border-b border-slate-200/85 shadow-[0_1px_12px_rgba(15,23,42,0.04)]">
          <div className="max-w-[1200px] mx-auto px-4 pt-2.5 pb-2 flex items-center justify-between gap-3">
            {/* Logo */}
            <button
              type="button"
              onClick={() => setWorkspaceOpen(false)}
              className="text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 font-display flex items-center gap-2.5 transition-opacity duration-200 hover:opacity-90"
            >
              <span className="w-8 h-8 rounded-xl bg-[#0F172A] border border-[#C9A24D]/50 text-[#C9A24D] text-xs font-bold flex items-center justify-center shadow-xs">
                EC
              </span>
              <span>Elite CV</span>
            </button>

            {/* Search */}
            <div className="flex-1 min-w-0 max-w-md relative">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (workspaceOpen) setWorkspaceOpen(false);
                }}
                placeholder="Rechercher un modèle (ATS, photo...)"
                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] pl-9 pr-3 py-2 text-xs sm:text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]/35 transition-all duration-200"
              />
            </div>

            {/* Account & Menu */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (user) {
                    openClientSpaceRoute();
                  } else {
                    setAccountModalMode('login');
                    setAccountOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
              >
                <UserIcon className="w-4 h-4 text-[#C9A24D]" />
                <span className="hidden sm:inline">{user ? 'Mon espace' : 'Compte'}</span>
              </button>

              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Menu"
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs active:scale-[0.98] transition-all duration-200 min-w-[40px] min-h-[40px]"
              >
                <Menu className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Always-visible links bar: Modèles, Tarifs, Importer mon CV, Mon espace, Aide */}
          <nav className="max-w-[1200px] mx-auto px-4 pb-2 flex items-center gap-5 overflow-x-auto no-scrollbar border-t border-slate-100 pt-1.5 text-xs font-semibold text-[#64748B]">
            <button
              type="button"
              onClick={() => setWorkspaceOpen(false)}
              className={`whitespace-nowrap shrink-0 py-0.5 border-b-2 transition-all duration-200 ${
                !workspaceOpen
                  ? 'text-[#0F172A] border-[#C9A24D]'
                  : 'border-transparent hover:text-[#0F172A]'
              }`}
            >
              Modèles
            </button>
            <button
              type="button"
              onClick={() => setPricingOpen(true)}
              className="whitespace-nowrap shrink-0 py-0.5 border-b-2 border-transparent hover:text-[#0F172A] transition-all duration-200"
            >
              Tarifs
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="whitespace-nowrap shrink-0 py-0.5 border-b-2 border-transparent hover:text-[#0F172A] transition-all duration-200"
            >
              Importer mon CV
            </button>
            <button
              type="button"
              onClick={openClientSpaceRoute}
              className="whitespace-nowrap shrink-0 py-0.5 border-b-2 border-transparent hover:text-[#0F172A] transition-all duration-200"
            >
              Mon espace
            </button>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="whitespace-nowrap shrink-0 py-0.5 border-b-2 border-transparent hover:text-[#0F172A] transition-all duration-200"
            >
              Aide
            </button>
          </nav>
        </header>

        {/* THIN DISMISSIBLE SOCIAL PROOF BANNER (below home menu only) */}
        {!workspaceOpen && !socialBannerDismissed && (
          <div className="bg-[#0F172A] text-slate-100 border-b border-[#C9A24D]/35">
            <div className="max-w-[1200px] mx-auto px-3 sm:px-4 py-1.5 sm:py-2 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Sparkles className="w-3.5 h-3.5 text-[#C9A24D] shrink-0" />
                <p className="text-[11px] sm:text-xs font-medium text-slate-100 truncate">
                  {socialProofMessage}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {safeCommunityUrl && (
                  <a
                    href={safeCommunityUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-bold text-[#0F172A] shadow-2xs active:scale-[0.98] transition-all duration-200 whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    Rejoindre la communauté
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSocialBannerDismissed(true);
                    try {
                      sessionStorage.setItem('elite_cv_social_banner_dismissed', '1');
                    } catch {
                      // ignore
                    }
                  }}
                  aria-label="Fermer le bandeau"
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#1E293B] transition-colors duration-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MAIN CONTENT: HOME OR CV WORKSPACE */}
        {workspaceOpen ? (
          <CvWorkspace
            key={workspaceSessionKey}
            initialCv={workspaceCvData}
            initialTemplate={activeTemplate}
            templates={allTemplates}
            offers={offers}
            commerce={commerceSettings}
            adaptationSettings={adaptationSettings}
            interviewSettings={interviewSettings}
            whatsappCommunityUrl={publicStats.whatsappCommunityUrl}
            activeSavedCvDoc={activeSavedCvDoc}
            user={user}
            savedCvId={workspaceSavedId}
            initialUnlocked={workspaceUnlocked}
            initialCoverLetter={workspaceCoverLetter}
            initialAccentColor={workspaceAccentColor}
            initialStepIndex={workspaceStepIndex}
            initialOpenAdapt={workspaceOpenAdapt}
            onBackHome={() => setWorkspaceOpen(false)}
            onOpenImport={() => setImportOpen(true)}
            onOpenAccount={() => {
              setAccountModalMode('login');
              setAccountOpen(true);
            }}
            onSaveUserCv={handleSaveUserCv}
            onAdaptationApplied={handleRecordAdaptedOffer}
          />
        ) : (
          <HomeView
            settings={homeSettings}
            templates={allTemplates}
            selectedTemplateId={selectedTemplateId}
            searchQuery={searchQuery}
            publicAppUrl={effectivePublicUrl}
            whatsappNumber={commerceSettings.whatsappNumber}
            socialProofMessage={socialProofMessage}
            communityUrl={safeCommunityUrl}
            onSelectTemplate={(id) => setSelectedTemplateId(id)}
            onStartWithTemplate={handleOpenTemplate}
            onOpenPricing={() => setPricingOpen(true)}
            onOpenImport={() => setImportOpen(true)}
            onOpenHelp={() => setHelpOpen(true)}
            onOpenShare={() => {
              void handleShareApp();
            }}
            shareCopied={shareCopied}
            onOpenInstall={() => {
              if (isInstallable || window.__pwaInstallPrompt) {
                void install();
              } else {
                setInstallOpen(true);
              }
            }}
            showInstallButton={!isInstalled}
          />
        )}

        {/* MENU DRAWER */}
        {menuOpen && (
          <div className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/60 backdrop-blur-xs">
            <div className="w-72 sm:w-80 bg-white border-l border-slate-200 h-full p-5 flex flex-col justify-between shadow-2xl">
              <div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-[#0F172A] text-[#C9A24D] text-[10px] font-bold flex items-center justify-center font-display">
                      EC
                    </span>
                    <span className="font-bold text-[#0F172A] font-display text-base">
                      Menu Elite CV
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMenuOpen(false)}
                    className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="mt-4 space-y-1.5 text-sm font-medium text-[#0F172A]">
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceOpen(false);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl hover:bg-[#F8FAFC] active:scale-[0.98] transition-all duration-200"
                  >
                    Modèles de CV ({allTemplates.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportOpen(true);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl hover:bg-[#F8FAFC] active:scale-[0.98] transition-all duration-200"
                  >
                    Importer mon CV
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPricingOpen(true);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl hover:bg-[#F8FAFC] active:scale-[0.98] transition-all duration-200"
                  >
                    Tarifs & Offres
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      openClientSpaceRoute();
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#0F172A]/5 hover:bg-[#0F172A]/10 text-[#0F172A] font-semibold active:scale-[0.98] transition-all duration-200"
                  >
                    Mon espace client
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountModalMode('login');
                      setAccountOpen(true);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl hover:bg-[#F8FAFC] active:scale-[0.98] transition-all duration-200"
                  >
                    {user ? 'Mon compte & Mes CV' : 'Connexion client'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void handleShareApp();
                    }}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl hover:bg-[#F8FAFC] active:scale-[0.98] transition-all duration-200"
                  >
                    Partager l’application
                  </button>
                  {!isInstalled && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        if (isInstallable || window.__pwaInstallPrompt) {
                          void install();
                        } else {
                          setInstallOpen(true);
                        }
                      }}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#C9A24D]/15 border border-[#C9A24D]/40 text-[#0F172A] font-semibold hover:bg-[#C9A24D]/25 active:scale-[0.98] transition-all duration-200"
                    >
                      Installer l’application
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setHelpOpen(true);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl hover:bg-[#F8FAFC] active:scale-[0.98] transition-all duration-200"
                  >
                    Aide
                  </button>
                </div>
              </div>

              {/* Discreet Admin Login Entry only */}
              <div className="border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    window.location.hash = '#/admin';
                    setIsAdminRoute(true);
                  }}
                  className="w-full inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Connexion Administration
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODALS */}
        <PricingModal
          open={pricingOpen}
          offers={offers}
          commerce={commerceSettings}
          onClose={() => setPricingOpen(false)}
          onChooseOffer={() => handleOpenTemplate(activeTemplate)}
        />

        <HelpModal
          open={helpOpen}
          settings={homeSettings}
          onClose={() => setHelpOpen(false)}
        />

        <ImportCvModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={handleImportedCv}
          onStartManual={() => handleOpenTemplate(activeTemplate)}
        />

        <AccountModal
          open={accountOpen}
          user={user}
          savedCvs={savedCvs}
          ownedPrivateLinks={ownedPrivateLinks}
          initialMode={accountModalMode}
          initialAuthError={authRedirectError}
          onClose={() => setAccountOpen(false)}
          onOpenClientSpace={openClientSpaceRoute}
          onOpenSavedCv={(cvDoc) => handleOpenSavedCv(cvDoc)}
          onOpenPrivateLink={(tok) => openPrivateLinkRoute(tok, false)}
          onDeleteSavedCv={handleDeleteSavedCv}
        />

        <ShareAppModal
          open={shareOpen}
          publicUrl={shareHomeUrl}
          onClose={() => setShareOpen(false)}
        />

        <InstallModal
          open={installOpen}
          isIOS={isIOS}
          isInstallable={isInstallable}
          onTriggerNativeInstall={install}
          onClose={() => setInstallOpen(false)}
        />

        {/* SHARE COPIED TOAST */}
        {shareCopied && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-2 rounded-xl bg-[#0F172A] border border-[#C9A24D]/60 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-xl"
          >
            <Check className="w-4 h-4 shrink-0 text-[#C9A24D]" />
            Lien copié
          </div>
        )}

        {/* PWA UPDATE BANNER */}
        <PwaUpdateBanner
          visible={updateAvailable}
          isUpdating={isUpdating}
          onUpdate={handleApplyPwaUpdate}
        />

        {/* OFFLINE BANNER */}
        {!isOnline && (
          <div className="fixed top-3 right-3 z-50 rounded-xl bg-[#1E293B] border border-[#C9A24D]/50 px-3 py-1.5 text-xs font-semibold text-white shadow-md">
            Mode hors ligne — Données en cache
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}
