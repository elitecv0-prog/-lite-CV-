import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Coins,
  Copy,
  FileText,
  FileUp,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Plus,
  Share2,
  ShieldCheck,
  Tag,
  Trash2,
  Unlock,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { ACCENT_PALETTE, EMPTY_CV_DATA } from '../data/templates';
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
import { layoutToDocxMeta } from '../lib/cvDensity';
import { type DocxLayoutMeta } from '../lib/docxLayoutBuilder';
import { CvRenderer } from './CvRenderer';
import {
  db,
  generateUnguessableToken,
  handleFirestoreError,
  OperationType,
  tryUploadToFirebaseStorage,
} from '../lib/firebase';
import { formatCurrencyAmount, getOfferPriceDisplay } from '../lib/pricing';
import { resolvePublicAppUrl } from '../lib/publicUrl';
import {
  CommerceSettings,
  CurrencyCode,
  CvData,
  CvTemplate,
  HomeSettings,
  OfferItem,
  PrivateLinkDoc,
  SlideItem,
  TemplateCategory,
  TemplateLayout,
  UserCvDoc,
} from '../types/cv';

interface AdminDashboardProps {
  user: User | null;
  publicAppUrl: string;
  settings: HomeSettings;
  commerce: CommerceSettings;
  templates: CvTemplate[];
  offers: OfferItem[];
  onBackPublic: () => void;
}

type AdminTab = 'links' | 'offers' | 'commerce' | 'templates' | 'home';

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
  const [clientName, setClientName] = useState('');
  const [cvTitle, setCvTitle] = useState('');
  const [offerLabel, setOfferLabel] = useState('CV PDF + Word');
  const [priceLabel, setPriceLabel] = useState('2 500 FCFA');
  const [tplId, setTplId] = useState(templates[0]?.id || 'tpl-01');
  const [accentColor, setAccentColor] = useState('#1D4ED8');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [wordFile, setWordFile] = useState<File | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);
  const [linkStatusMsg, setLinkStatusMsg] = useState('');
  const [offscreenPdfCv, setOffscreenPdfCv] = useState<CvData | null>(null);
  const offscreenPdfRef = useRef<HTMLDivElement | null>(null);

  // Offer Form
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [offerTitle, setOfferTitle] = useState('');
  const [offerDesc, setOfferDesc] = useState('');
  const [offerPriceAmount, setOfferPriceAmount] = useState<number>(2500);
  const [offerFeatures, setOfferFeatures] = useState('');
  const [offerIncludeWord, setOfferIncludeWord] = useState(true);
  const [offerIncludeLetter, setOfferIncludeLetter] = useState(false);
  const [savingOffer, setSavingOffer] = useState(false);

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

  // Subscribe to privateLinks & client userCvs when verified admin
  useEffect(() => {
    if (!isVerifiedAdmin) {
      setPrivateLinks([]);
      setClientCvs([]);
      return;
    }
    const qLinks = query(collection(db, 'privateLinks'), orderBy('createdAt', 'desc'));
    const unsubLinks = onSnapshot(
      qLinks,
      (snap) => {
        const rows: PrivateLinkDoc[] = snap.docs.map((d) => d.data() as PrivateLinkDoc);
        setPrivateLinks(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'privateLinks');
      }
    );

    const qCvs = query(collection(db, 'userCvs'), orderBy('updatedAt', 'desc'));
    const unsubCvs = onSnapshot(
      qCvs,
      (snap) => {
        const rows: UserCvDoc[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<UserCvDoc, 'id'>),
          id: d.id,
        }));
        setClientCvs(rows);
      },
      () => {}
    );

    return () => {
      unsubLinks();
      unsubCvs();
    };
  }, [isVerifiedAdmin]);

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
        headline: cvTitle.trim(),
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

      // Create main privateLinks/{token} document
      await setDoc(doc(db, 'privateLinks', token), {
        token,
        clientName: clientName.trim(),
        title: cvTitle.trim() || `CV — ${clientName.trim()}`,
        status: 'locked',
        templateId: tplId,
        accentColor,
        offerLabel: offerLabel.trim() || 'CV Professionnel',
        priceLabel: priceLabel.trim() || formatCurrencyAmount(2500, commerce.primaryCurrency),
        cvData: sanitizeCvForFirestore(parsedCv),
        hasPdfFile: Boolean(finalPdfFile),
        hasWordFile: Boolean(finalWordFile),
        pdfFileName: finalPdfFile?.name || '',
        wordFileName: finalWordFile?.name || '',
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
      setLinkStatusMsg('Lien privé généré avec versions PDF et Word prêtes.');
      setTimeout(() => setLinkStatusMsg(''), 4000);
    } catch (err) {
      setOffscreenPdfCv(null);
      handleFirestoreError(err, OperationType.WRITE, 'privateLinks');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleToggleLock = async (link: PrivateLinkDoc) => {
    const nextStatus = link.status === 'unlocked' ? 'locked' : 'unlocked';
    try {
      await updateDoc(doc(db, 'privateLinks', link.token), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `privateLinks/${link.token}`);
    }
  };

  const handleToggleUserCvLock = async (cvDoc: UserCvDoc) => {
    const nextStatus = cvDoc.status === 'unlocked' ? 'locked' : 'unlocked';
    try {
      await updateDoc(doc(db, 'userCvs', cvDoc.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `userCvs/${cvDoc.id}`);
    }
  };

  const handleDeleteLink = async (token: string) => {
    try {
      await deleteDoc(doc(db, 'privateLinks', token));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `privateLinks/${token}`);
    }
  };

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerTitle.trim()) return;
    setSavingOffer(true);
    try {
      const id = editingOfferId || `offer-${Date.now()}`;
      const numAmount = Math.max(0, Number(offerPriceAmount) || 0);
      const formattedLabel = formatCurrencyAmount(numAmount, commerce.primaryCurrency);
      await setDoc(doc(db, 'offers', id), {
        title: offerTitle.trim(),
        description: offerDesc.trim(),
        priceLabel: formattedLabel,
        priceAmount: numAmount,
        features: offerFeatures
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 8),
        active: true,
        includeWord: offerIncludeWord,
        includeCoverLetter: offerIncludeLetter,
        sortOrder: editingOfferId
          ? offers.find((o) => o.id === editingOfferId)?.sortOrder || offers.length + 1
          : offers.length + 1,
        updatedAt: serverTimestamp(),
      });
      setEditingOfferId(null);
      setOfferTitle('');
      setOfferDesc('');
      setOfferPriceAmount(2500);
      setOfferFeatures('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'offers');
    } finally {
      setSavingOffer(false);
    }
  };

  const handleSaveCommerce = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCommerce(true);
    setCommerceSavedMsg('');
    try {
      await setDoc(doc(db, 'settings', 'commerce'), {
        primaryCurrency,
        secondaryCurrencies: secondaryCurrencies.filter((c) => c !== primaryCurrency),
        fcfaPerEur: Number(fcfaPerEur) > 0 ? Number(fcfaPerEur) : 655.957,
        fcfaPerUsd: Number(fcfaPerUsd) > 0 ? Number(fcfaPerUsd) : 600,
        paymentMethodsText: paymentMethodsText.trim(),
        whatsappNumber: whatsappNumber.trim() || '+229 0154115223',
        paymentNote: paymentNote.trim(),
        updatedAt: serverTimestamp(),
      });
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
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `offers/${offer.id}`);
    }
  };

  const handleDeleteOffer = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'offers', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `offers/${id}`);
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
      await setDoc(doc(db, 'templates', tpl.id), {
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
      });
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
      await setDoc(doc(db, 'settings', 'home'), {
        heroTitle: heroTitle.trim() || 'Choisis ton CV, remplis, télécharge',
        heroSubtitle: heroSubtitle.trim(),
        helpTitle: helpTitle.trim() || 'Aide Elite CV',
        helpContent: helpContent.trim(),
        publicAppUrl: customPublicUrl.trim(),
        slides: slides.slice(0, 6),
        updatedAt: serverTimestamp(),
      });
      setHomeSavedMsg('Paramètres d’accueil enregistrés');
      setTimeout(() => setHomeSavedMsg(''), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/home');
    } finally {
      setSavingHome(false);
    }
  };

  // --- SINGLE ADMIN LOGIN / ACCESS DENIED GATE ---
  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="w-7 h-7 text-blue-700 animate-spin" />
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
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-700" />
              <h1 className="text-lg font-bold text-slate-900 font-display">
                Connexion Administrateur
              </h1>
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
      <div className="bg-white border-b border-slate-200 px-4">
        <div className="max-w-7xl mx-auto flex gap-2 overflow-x-auto no-scrollbar">
          {[
            { id: 'links', label: `Liens privés (${privateLinks.length})`, icon: Link2 },
            { id: 'offers', label: `Tarifs (${offers.length})`, icon: Tag },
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

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Offre</label>
                  <input
                    type="text"
                    value={offerLabel}
                    onChange={(e) => setOfferLabel(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tarif</label>
                  <input
                    type="text"
                    value={priceLabel}
                    onChange={(e) => setPriceLabel(e.target.value)}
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
              <h2 className="text-base font-bold text-slate-900 font-display">
                Tableau de bord des CV & Liens générés
              </h2>
              {privateLinks.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
                  Aucun lien privé généré pour le moment.
                </div>
              ) : (
                privateLinks.map((link) => {
                  const fullUrl = buildPrivateUrl(link.token);
                  const unlocked = link.status === 'unlocked';
                  return (
                    <div
                      key={link.token}
                      className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold text-slate-900">{link.clientName}</p>
                            <span className="text-xs text-slate-400">·</span>
                            <span
                              className={`text-xs font-semibold ${
                                unlocked ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {unlocked ? 'Déverrouillé' : 'En attente de paiement'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5">
                            {link.title} · {link.offerLabel || 'Offre'} ({link.priceLabel || '—'})
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Fichiers : {link.hasPdfFile ? 'PDF' : ''}
                            {link.hasPdfFile && link.hasWordFile ? ' + ' : ''}
                            {link.hasWordFile ? 'Word' : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleLock(link)}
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

        {/* TAB 2: OFFERS / PRICING */}
        {activeTab === 'offers' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleSaveOffer}
              className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
            >
              <h2 className="text-base font-bold text-slate-900 font-display">
                {editingOfferId ? 'Modifier une offre' : 'Ajouter une offre tarifaire'}
              </h2>
              <p className="text-xs text-slate-500">
                Saisissez le prix en devise principale (<strong>{commerce.primaryCurrency}</strong>).
              </p>
              <input
                type="text"
                required
                placeholder="Titre (ex: CV + Lettre de motivation)"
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
                  Montant ({commerce.primaryCurrency})
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={0}
                    required
                    placeholder="Ex: 2500"
                    value={offerPriceAmount}
                    onChange={(e) => setOfferPriceAmount(Number(e.target.value))}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-tabular"
                  />
                  <span className="text-xs font-bold text-blue-700 font-mono-tabular whitespace-nowrap">
                    {formatCurrencyAmount(offerPriceAmount, commerce.primaryCurrency)}
                  </span>
                </div>
              </div>
              <textarea
                rows={3}
                placeholder="Avantages inclus (un par ligne)"
                value={offerFeatures}
                onChange={(e) => setOfferFeatures(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <div className="flex items-center gap-4 text-xs">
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
                  Lettre de motivation incluse
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={savingOffer}
                  className="flex-1 rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  {editingOfferId ? 'Enregistrer les modifications' : 'Ajouter l’offre'}
                </button>
                {editingOfferId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingOfferId(null);
                      setOfferTitle('');
                      setOfferDesc('');
                      setOfferPriceAmount(2500);
                      setOfferFeatures('');
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
                  >
                    Annuler
                  </button>
                )}
              </div>
            </form>

            <div className="lg:col-span-7 space-y-2.5">
              {offers.map((o) => {
                const disp = getOfferPriceDisplay(o.priceAmount, commerce);
                return (
                  <div
                    key={o.id}
                    className="rounded-2xl bg-white border border-slate-200 p-4 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900">{o.title}</p>
                        <span className="text-xs font-bold text-blue-700 font-mono-tabular">
                          {disp.primaryText}
                        </span>
                        {disp.secondaryText && (
                          <span className="text-[11px] text-slate-500 font-mono-tabular">
                            ({disp.secondaryText})
                          </span>
                        )}
                        <span className="text-xs text-slate-400">·</span>
                        <span
                          className={`text-xs font-semibold ${
                            o.active ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {o.active ? 'Active' : 'Désactivée'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{o.description}</p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOfferId(o.id);
                          setOfferTitle(o.title);
                          setOfferDesc(o.description);
                          setOfferPriceAmount(o.priceAmount);
                          setOfferFeatures(o.features.join('\n'));
                          setOfferIncludeWord(o.includeWord);
                          setOfferIncludeLetter(o.includeCoverLetter);
                        }}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Modifier
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleOfferActive(o)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {o.active ? 'Désactiver' : 'Activer'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOffer(o.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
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
    </div>
  );
};
