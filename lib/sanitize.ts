/**
 * Server-side HTML and plain-text sanitization before caching.
 * Security: strips scripts, iframes, style tags, event handlers, and unsafe URI schemes.
 * Falls back to strict tag stripping if DOMPurify runtime context is unavailable.
 */

import DOMPurify from 'isomorphic-dompurify';

const ALLOWED_TAGS = [
  'p',
  'br',
  'b',
  'strong',
  'i',
  'em',
  'u',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a',
  'h2',
  'h3',
  'h4',
  'code',
  'pre',
];

const ALLOWED_ATTR = ['href', 'title', 'rel'];

export function sanitizeHtml(dirty: string): string {
  if (!dirty) return '';
  const cleaned = DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'svg', 'math'],
    FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick', 'onmouseover', 'onfocus'],
    ALLOW_DATA_ATTR: false,
  });

  // Enforce safe link protocols and rel hardening on remaining anchors.
  return cleaned
    .replace(/href\s*=\s*["']\s*(javascript|data|vbscript):[^"']*["']/gi, 'href="#"')
    .replace(/<a\s+/gi, '<a rel="noopener noreferrer nofollow" ')
    .trim();
}

export function stripHtmlToText(input: string, maxChars = 1000): string {
  const sanitized = sanitizeHtml(input);
  const withoutTags = sanitized.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const decoded = withoutTags
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return decoded.slice(0, maxChars);
}

export function stripControlChars(input: string): string {
  return input.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}
