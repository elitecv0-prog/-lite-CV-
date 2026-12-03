/**
 * URL publique de l'application déployée.
 * Modifiez cette constante avec votre adresse publique finale (ex. 'https://elite-cv.com')
 * si vous souhaitez forcer une URL précise. Laissez vide ('') pour utiliser automatiquement
 * l'URL publique du déploiement (window.location.origin), sans jamais utiliser d'URL de
 * prévisualisation privée (ais-dev / ais-pre).
 */
export const PUBLIC_APP_URL = 'https://elitecvapp.ai.studio';

export function isPrivatePreviewUrl(rawUrl: string): boolean {
  const lower = rawUrl.trim().toLowerCase();
  if (!lower) return false;
  return lower.includes('ais-dev-') || lower.includes('ais-pre-');
}

export function normalizePublicHttpsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (
    trimmed.startsWith('http://') &&
    !trimmed.includes('localhost') &&
    !trimmed.includes('127.0.0.1')
  ) {
    return trimmed.replace(/^http:\/\//, 'https://');
  }
  return trimmed;
}

export function resolvePublicAppUrl(options: {
  adminConfiguredUrl?: string;
  serverPublicUrl?: string;
} = {}): string {
  const explicitConstant = normalizePublicHttpsUrl(PUBLIC_APP_URL);
  if (explicitConstant && !isPrivatePreviewUrl(explicitConstant)) {
    return explicitConstant;
  }

  const envUrl = normalizePublicHttpsUrl(
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_APP_URL || ''
  );
  if (envUrl && !isPrivatePreviewUrl(envUrl)) {
    return envUrl;
  }

  const adminUrl = normalizePublicHttpsUrl(options.adminConfiguredUrl || '');
  if (adminUrl && !isPrivatePreviewUrl(adminUrl)) {
    return adminUrl;
  }

  const serverUrl = normalizePublicHttpsUrl(options.serverPublicUrl || '');
  if (serverUrl && !isPrivatePreviewUrl(serverUrl)) {
    return serverUrl;
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = normalizePublicHttpsUrl(window.location.origin);
    if (origin) {
      return origin;
    }
  }

  return '';
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}
