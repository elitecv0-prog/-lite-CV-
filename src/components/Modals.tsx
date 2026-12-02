import React, { useState } from 'react';
import {
  Check,
  Copy,
  FileUp,
  Loader2,
  LogOut,
  Share2,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  loginWithEmail,
  logoutUser,
  registerWithEmail,
  sendPasswordResetFr,
  signInWithGoogleSmart,
  translateAuthErrorFr,
} from '../lib/auth';
import { fileToBase64 } from '../lib/exportCv';
import { getOfferPriceDisplay } from '../lib/pricing';
import { CommerceSettings, CvData, HomeSettings, OfferItem, UserCvDoc } from '../types/cv';

/* -------------------- PRICING MODAL -------------------- */
export const PricingModal: React.FC<{
  open: boolean;
  offers: OfferItem[];
  commerce: CommerceSettings;
  onClose: () => void;
  onChooseOffer: (offer: OfferItem) => void;
}> = ({ open, offers, commerce, onClose, onChooseOffer }) => {
  if (!open) return null;
  const activeOffers = offers.filter((o) => o.active);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 font-display">Tarifs & Offres</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Aperçu gratuit avec filigrane · Paiement uniquement au téléchargement.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {activeOffers.map((offer) => {
            const priceDisplay = getOfferPriceDisplay(offer.priceAmount, commerce);
            return (
              <div
                key={offer.id}
                className="rounded-xl border border-slate-200 p-4 flex flex-col justify-between bg-slate-50/50"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-base font-bold text-slate-900 font-display">{offer.title}</h3>
                    <div className="text-right shrink-0">
                      <span className="block text-base sm:text-lg font-extrabold text-blue-700 font-mono-tabular">
                        {priceDisplay.primaryText}
                      </span>
                      {priceDisplay.secondaryText && (
                        <span className="block text-[11px] text-slate-500 font-mono-tabular">
                          {priceDisplay.secondaryText}
                        </span>
                      )}
                    </div>
                  </div>
                  {offer.description && (
                    <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                      {offer.description}
                    </p>
                  )}
                  <ul className="mt-3 space-y-1.5">
                    {offer.features.map((f, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs text-slate-700">
                        <Check className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onChooseOffer(offer);
                    onClose();
                  }}
                  className="mt-4 w-full rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 transition-colors min-h-[44px]"
                >
                  Choisir cette offre
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* -------------------- HELP MODAL -------------------- */
export const HelpModal: React.FC<{
  open: boolean;
  settings: HomeSettings;
  onClose: () => void;
}> = ({ open, settings, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-lg font-bold text-slate-900 font-display">
            {settings.helpTitle || 'Aide Elite CV'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="mt-4 space-y-2.5 text-sm text-slate-700 leading-relaxed whitespace-pre-line">
          {settings.helpContent}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors"
        >
          Compris
        </button>
      </div>
    </div>
  );
};

/* -------------------- IMPORT CV MODAL -------------------- */
export const ImportCvModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onImported: (cvData: CvData) => void;
}> = ({ open, onClose, onImported }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pastedText, setPastedText] = useState('');

  if (!open) return null;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setLoading(true);
    try {
      const base64Data = await fileToBase64(file);
      const res = await fetch('/api/ai/parse-cv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          base64Data,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Importation impossible');
      onImported(normalizeImportedCv(json.cvData));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’analyse du fichier.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasteImport = async () => {
    if (pastedText.trim().length < 30) {
      setError('Collez au moins quelques lignes de votre CV.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/ai/parse-cv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: 'cv-texte.txt',
          rawText: pastedText,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Analyse impossible');
      onImported(normalizeImportedCv(json.cvData));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’analyse.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 font-display">Importer mon CV</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              PDF, Word (.docx) ou photo depuis téléphone ou ordinateur.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/50 p-6 cursor-pointer hover:bg-blue-50 transition-colors">
            {loading ? (
              <Loader2 className="w-7 h-7 text-blue-700 animate-spin" />
            ) : (
              <FileUp className="w-7 h-7 text-blue-700" />
            )}
            <span className="mt-2 text-sm font-semibold text-slate-900">
              {loading ? 'Extraction intelligente en cours...' : 'Sélectionner un fichier (PDF, Word, Photo)'}
            </span>
            <span className="mt-1 text-xs text-slate-500">
              Formats acceptés : .pdf, .docx, .jpg, .png
            </span>
            <input
              type="file"
              accept=".pdf,.docx,image/*"
              onChange={handleFile}
              disabled={loading}
              className="hidden"
            />
          </label>

          <div className="border-t border-slate-100 pt-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Ou collez le texte de votre CV
            </label>
            <textarea
              rows={4}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Collez ici le texte de votre CV existant..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="button"
              disabled={loading}
              onClick={handlePasteImport}
              className="mt-2 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Analyser et remplir mon CV
            </button>
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

function normalizeImportedCv(raw: Partial<CvData>): CvData {
  return {
    fullName: raw.fullName || '',
    headline: raw.headline || '',
    email: raw.email || '',
    phone: raw.phone || '',
    location: raw.location || '',
    website: raw.website || '',
    fontFamily: raw.fontFamily || 'sans',
    summary: raw.summary || '',
    experiences: Array.isArray(raw.experiences)
      ? raw.experiences.map((e) => ({
          role: e.role || '',
          company: e.company || '',
          period: e.period || '',
          location: e.location || '',
          highlights: Array.isArray(e.highlights) ? e.highlights : [],
        }))
      : [],
    education: Array.isArray(raw.education)
      ? raw.education.map((ed) => ({
          degree: ed.degree || '',
          school: ed.school || '',
          period: ed.period || '',
          details: ed.details || '',
        }))
      : [],
    skills: Array.isArray(raw.skills) ? raw.skills : [],
    languages: Array.isArray(raw.languages) ? raw.languages : [],
    certifications: Array.isArray(raw.certifications) ? raw.certifications : [],
    projects: Array.isArray(raw.projects)
      ? raw.projects.map((p) => ({
          title: p.title || '',
          role: p.role || '',
          period: p.period || '',
          description: p.description || '',
        }))
      : [],
    interests: Array.isArray(raw.interests) ? raw.interests : [],
  };
}

/* -------------------- SHARE APP MODAL -------------------- */
export const ShareAppModal: React.FC<{
  open: boolean;
  publicUrl: string;
  onClose: () => void;
}> = ({ open, publicUrl, onClose }) => {
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  const shareText = `Découvrez Elite CV pour créer et télécharger votre CV professionnel : ${publicUrl}`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-base font-bold text-slate-900 font-display">Partager Elite CV</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="mt-3 text-xs text-slate-600">
          Partagez l’application avec vos proches ou candidats :
        </p>

        <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
          <input
            type="text"
            readOnly
            value={publicUrl}
            className="flex-1 bg-transparent text-xs text-slate-700 outline-none px-1"
          />
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copié' : 'Copier'}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Share2 className="w-4 h-4" />
            WhatsApp
          </a>
          <a
            href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(publicUrl)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Share2 className="w-4 h-4" />
            Facebook
          </a>
        </div>
      </div>
    </div>
  );
};

/* -------------------- INSTALL MODAL -------------------- */
export const InstallModal: React.FC<{
  open: boolean;
  isIOS: boolean;
  isInstallable: boolean;
  onTriggerNativeInstall: () => Promise<boolean>;
  onClose: () => void;
}> = ({ open, isIOS, isInstallable, onTriggerNativeInstall, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-blue-700" />
            <h2 className="text-base font-bold text-slate-900 font-display">
              Installer Elite CV
            </h2>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-sm text-slate-700">
          {isInstallable ? (
            <>
              <p>Installez Elite CV sur votre écran d’accueil pour un accès rapide et hors ligne.</p>
              <button
                type="button"
                onClick={async () => {
                  const ok = await onTriggerNativeInstall();
                  if (ok) onClose();
                }}
                className="w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Installer maintenant
              </button>
            </>
          ) : isIOS ? (
            <div className="space-y-2 text-xs leading-relaxed">
              <p className="font-semibold text-slate-900">Sur iPhone / iPad (Safari) :</p>
              <p>1. Touchez le bouton <strong>Partager</strong> en bas de Safari.</p>
              <p>2. Faites défiler et touchez <strong>Sur l’écran d’accueil</strong>.</p>
              <p>3. Touchez <strong>Ajouter</strong> en haut à droite.</p>
            </div>
          ) : (
            <div className="space-y-2 text-xs leading-relaxed">
              <p className="font-semibold text-slate-900">Sur Android ou Ordinateur (Chrome / Edge) :</p>
              <p>
                Ouvrez le menu du navigateur (⋮) puis sélectionnez{' '}
                <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------- CLIENT ACCOUNT MODAL -------------------- */
export const AccountModal: React.FC<{
  open: boolean;
  user: User | null;
  savedCvs: UserCvDoc[];
  initialAuthError?: string;
  onClose: () => void;
  onOpenSavedCv: (doc: UserCvDoc) => void;
  onDeleteSavedCv: (id: string) => void;
}> = ({ open, user, savedCvs, initialAuthError = '', onClose, onOpenSavedCv, onDeleteSavedCv }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  if (!open) return null;

  const displayedError = error || initialAuthError;

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetFr(email);
        setInfo(
          'Un e-mail de réinitialisation vient d’être envoyé à votre adresse (pensez à vérifier vos courriers indésirables).'
        );
      } else if (mode === 'register') {
        await registerWithEmail(email, password);
        setInfo(
          'Compte créé ! Un e-mail de vérification vient de vous être envoyé.'
        );
      } else {
        await loginWithEmail(email, password);
      }
    } catch (err) {
      setError(translateAuthErrorFr(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await signInWithGoogleSmart();
      if (res.redirected) {
        setInfo('Redirection vers Google en cours...');
      }
    } catch (err) {
      setError(translateAuthErrorFr(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 font-display">
              {user ? 'Mon compte & Mes CV' : 'Compte client (facultatif)'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {user
                ? user.email
                : 'Retrouvez vos CV sur tous vos appareils ou téléchargez directement sans compte.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        {user ? (
          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Mes CV enregistrés ({savedCvs.length})
              </h3>
              {savedCvs.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center rounded-xl border border-dashed border-slate-200">
                  Aucun CV enregistré pour le moment.
                </p>
              ) : (
                <div className="space-y-2">
                  {savedCvs.map((cvDoc) => (
                    <div
                      key={cvDoc.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 hover:bg-slate-50"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onOpenSavedCv(cvDoc);
                          onClose();
                        }}
                        className="flex-1 text-left min-w-0"
                      >
                        <p className="text-sm font-bold text-slate-900 truncate">{cvDoc.title}</p>
                        <p className="text-xs text-slate-500">
                          {cvDoc.status === 'unlocked' ? 'Débloqué · PDF & Word' : 'Aperçu avec filigrane'}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedCv(cvDoc.id)}
                        className="p-2 text-slate-400 hover:text-rose-600 rounded-lg"
                        title="Supprimer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => logoutUser()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="w-4 h-4" />
              Se déconnecter
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <button
              type="button"
              onClick={handleGoogle}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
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
              <span className="bg-white px-2 text-[11px] text-slate-400 uppercase">ou par e-mail</span>
              <div className="border-t border-slate-200 w-full" />
            </div>

            {mode !== 'reset' && (
              <div className="flex rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setInfo('');
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Connexion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError('');
                    setInfo('');
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Créer un compte
                </button>
              </div>
            )}

            <form onSubmit={handleEmailAuth} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="vous@exemple.fr"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">Mot de passe</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setError('');
                          setInfo('');
                        }}
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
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
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {loading
                  ? 'Chargement...'
                  : mode === 'reset'
                  ? 'Envoyer le lien de réinitialisation'
                  : mode === 'register'
                  ? 'Créer mon compte'
                  : 'Se connecter'}
              </button>

              {mode === 'reset' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setInfo('');
                  }}
                  className="w-full text-center text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Retour à la connexion
                </button>
              )}
            </form>

            {info && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                {info}
              </p>
            )}

            {displayedError && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                {displayedError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
