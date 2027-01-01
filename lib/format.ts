/**
 * Display formatting helpers for editorial timestamps, labels, and client CSRF token reads.
 */

export function getRenderTimestampMs(): number {
  return Date.now();
}

export function formatRelativeTime(isoString: string, nowMs = Date.now()): string {
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatUtcDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  });
}

export function formatTierLabel(tier: 'tier1' | 'tier2' | 'tier3'): string {
  if (tier === 'tier1') return 'Primary Wire';
  if (tier === 'tier2') return 'Verified Dispatch';
  return 'Specialist Feed';
}

export function readCsrfCookieClient(): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('newslee_csrf='));
  return match ? decodeURIComponent(match.slice('newslee_csrf='.length)) : '';
}
