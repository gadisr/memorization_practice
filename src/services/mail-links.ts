/**
 * Allowlisted mail links. Only https URLs on the public site are accepted.
 */

export const SAFE_ORIGIN = 'https://blindfoldcubing.com';

const LESSON_PATHS: Record<number, string> = {
  1: '/intro.html',
  2: '/lettering-system.html',
  3: '/guides/tracing-edges.html',
  4: '/guides/tracing-corners.html',
  5: '/guides/improve-visualization-memory.html',
  6: '/guides/solving-edges.html',
  7: '/guides/solving-corners.html',
  8: '/guides/parity.html',
  9: '/guides/first-blind-solve.html',
  10: '/guides/practice-and-troubleshooting.html'
};

export function speffzSheetUrl(): string {
  return `${SAFE_ORIGIN}/guides/speffz-notation.html`;
}

export function lessonUrl(lesson: number): string {
  const path = LESSON_PATHS[lesson] ?? LESSON_PATHS[1];
  return `${SAFE_ORIGIN}${path}`;
}

export function unsubscribeUrl(token: string): string {
  return `${SAFE_ORIGIN}/unsubscribe.html?token=${encodeURIComponent(token)}`;
}

export function isSafeMailLink(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    if (url.username || url.password) return false;
    if (url.hostname !== 'blindfoldcubing.com') return false;
    if (url.port) return false;
    return url.pathname.startsWith('/');
  } catch {
    return false;
  }
}
