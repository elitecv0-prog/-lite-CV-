import { PrivateLinkDoc } from '../types/cv';

export function parseTimestampMs(val: unknown): number | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null) {
    const maybeTs = val as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const ms = maybeTs.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof maybeTs.seconds === 'number') {
      return maybeTs.seconds * 1000;
    }
  }
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms : null;
  }
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function sanitizePrivateToken(raw: string): string {
  return (raw || '').trim().replace(/^\/+/, '').replace(/[/.,;)]+$/, '');
}

export function isValidPrivateTokenFormat(token: string): boolean {
  return /^[a-zA-Z0-9_-]{8,128}$/.test(sanitizePrivateToken(token));
}

export function isPrivateLinkExpired(link: Pick<PrivateLinkDoc, 'expiresAt'>): boolean {
  const ms = parseTimestampMs(link.expiresAt);
  return ms !== null && ms <= Date.now();
}

export function isPrivateLinkInvalidOrExpired(
  link: Pick<PrivateLinkDoc, 'revoked' | 'expiresAt'> | null | undefined
): boolean {
  if (!link) return true;
  if (link.revoked === true) return true;
  return isPrivateLinkExpired(link);
}

export function formatDatetimeLocalValue(val: unknown): string {
  const ms = parseTimestampMs(val);
  if (ms === null) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}
