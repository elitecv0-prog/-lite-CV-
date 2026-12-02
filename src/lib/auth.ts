import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { auth } from './firebase';

export const ADMIN_EMAIL = (
  import.meta.env.VITE_ADMIN_EMAIL || 'elitecv0@gmail.com'
)
  .trim()
  .toLowerCase();

export function isAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === ADMIN_EMAIL;
}

export function isAdminUser(user: User | null): boolean {
  return Boolean(user && user.emailVerified && isAdminEmail(user.email));
}

export function translateAuthErrorFr(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const message = err instanceof Error ? err.message : String(err || '');

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou mot de passe incorrect.';
    case 'auth/invalid-email':
      return 'Adresse e-mail invalide.';
    case 'auth/email-already-in-use':
      return 'Un compte existe déjà avec cette adresse e-mail.';
    case 'auth/weak-password':
      return 'Le mot de passe doit contenir au moins 6 caractères.';
    case 'auth/missing-password':
      return 'Veuillez saisir votre mot de passe.';
    case 'auth/too-many-requests':
      return 'Trop de tentatives. Patientez quelques instants avant de réessayer.';
    case 'auth/user-disabled':
      return 'Ce compte a été désactivé.';
    case 'auth/operation-not-allowed':
      return 'Ce mode de connexion n’est pas encore activé dans Firebase Console (Authentication > Sign-in method).';
    case 'auth/unauthorized-domain':
      return 'Ce domaine n’est pas encore autorisé dans Firebase Console (Authentication > Paramètres > Domaines autorisés).';
    case 'auth/popup-blocked':
      return 'La fenêtre Google a été bloquée par le navigateur. Redirection vers Google en cours...';
    case 'auth/popup-closed-by-user':
      return 'La fenêtre de connexion Google a été fermée avant la fin.';
    case 'auth/cancelled-popup-request':
      return 'Connexion Google interrompue. Redirection en cours...';
    case 'auth/account-exists-with-different-credential':
      return 'Un compte existe déjà avec cet e-mail via une autre méthode de connexion.';
    case 'auth/network-request-failed':
      return 'Erreur réseau. Vérifiez votre connexion Internet et réessayez.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'Ce lien de réinitialisation ou de vérification a expiré.';
    default:
      if (message.includes('invalid-credential') || message.includes('wrong-password')) {
        return 'E-mail ou mot de passe incorrect.';
      }
      if (message.includes('email-already-in-use')) {
        return 'Un compte existe déjà avec cette adresse e-mail.';
      }
      if (message.includes('operation-not-allowed')) {
        return 'Ce mode de connexion n’est pas encore activé dans Firebase Console (Authentication > Sign-in method).';
      }
      return 'Impossible de finaliser l’authentification. Veuillez réessayer.';
  }
}

function shouldFallbackToRedirect(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();

  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported' ||
    (code === 'auth/internal-error' &&
      (msg.includes('popup') || msg.includes('window') || msg.includes('blocked'))) ||
    msg.includes('popup-blocked') ||
    msg.includes('unable to open a popup')
  );
}

export async function signInWithGoogleSmart(): Promise<{
  redirected: boolean;
  user?: User;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const cred = await signInWithPopup(auth, provider);
    return { redirected: false, user: cred.user };
  } catch (err) {
    if (shouldFallbackToRedirect(err)) {
      await signInWithRedirect(auth, provider);
      return { redirected: true };
    }
    throw err;
  }
}

export async function consumeGoogleRedirectResult(): Promise<{
  user: User | null;
  error: string | null;
}> {
  try {
    const result = await getRedirectResult(auth);
    return { user: result?.user || null, error: null };
  } catch (err) {
    return { user: null, error: translateAuthErrorFr(err) };
  }
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function registerWithEmail(email: string, password: string): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Non-blocking if verification email throttled
  }
  return cred.user;
}

export async function sendPasswordResetFr(email: string): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail) {
    throw new Error('Veuillez saisir votre adresse e-mail.');
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

export async function resendVerificationFr(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export async function verifyAdminWithServer(user: User): Promise<{
  ok: boolean;
  isAdmin: boolean;
  emailVerified: boolean;
  error?: string;
}> {
  try {
    const token = await user.getIdToken(true);
    const res = await fetch('/api/auth/verify-admin', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const data = (await res.json()) as {
      ok?: boolean;
      isAdmin?: boolean;
      emailVerified?: boolean;
      error?: string;
    };
    return {
      ok: Boolean(res.ok && data.ok),
      isAdmin: Boolean(data.isAdmin),
      emailVerified: Boolean(data.emailVerified),
      error: data.error,
    };
  } catch {
    return {
      ok: false,
      isAdmin: false,
      emailVerified: user.emailVerified,
      error: 'Impossible de vérifier les droits administrateur côté serveur.',
    };
  }
}
