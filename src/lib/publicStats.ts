import { PublicStatsDoc } from '../types/cv';

export const DEFAULT_PUBLIC_STATS: PublicStatsDoc = {
  startingCvCount: 0,
  realCvCount: 0,
  whatsappCommunityUrl: '',
};

/**
 * Validates that a community URL uses http: or https: only.
 * Returns '' for empty, malformed, or unsafe (e.g. javascript:, data:) values.
 */
export function sanitizeCommunityUrl(raw: string | undefined | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Returns the exact integer total of CV créés (starting offset + real unlocked CVs).
 * Never rounded up.
 */
export function getExactTotalCvCount(
  stats?: Pick<PublicStatsDoc, 'startingCvCount' | 'realCvCount'> | null
): number {
  const start = Math.max(0, Math.floor(Number(stats?.startingCvCount) || 0));
  const real = Math.max(0, Math.floor(Number(stats?.realCvCount) || 0));
  return start + real;
}

/**
 * Returns the nearest lower milestone (<= totalCreated) starting from 50:
 * 50, 100, 250, 500, 1000, then multiples of 500.
 * Returns null when totalCreated < 50.
 */
export function getSocialProofMilestone(totalCreated: number): number | null {
  const exact = Math.max(0, Math.floor(totalCreated));
  if (exact < 50) return null;
  if (exact < 100) return 50;
  if (exact < 250) return 100;
  if (exact < 500) return 250;
  if (exact < 1000) return 500;
  return Math.floor(exact / 500) * 500;
}

/**
 * Social proof message for Elite CV:
 * - < 50: "Nouveau · Rejoignez les premiers utilisateurs d'Elite CV"
 * - >= 50: "Plus de X CV créés avec Elite CV" with X = nearest lower milestone (never exceeds total)
 */
export function getSocialProofCopy(totalCreated: number): string {
  const milestone = getSocialProofMilestone(totalCreated);
  if (milestone === null) {
    return "Nouveau · Rejoignez les premiers utilisateurs d'Elite CV";
  }
  return `Plus de ${milestone.toLocaleString('fr-FR')} CV créés avec Elite CV`;
}
