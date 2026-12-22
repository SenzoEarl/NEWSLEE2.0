'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, Code2, Copy, ExternalLink, Rss, Server } from 'lucide-react';
import type { SourceRecord } from '@/lib/schemas';
import {
  classifyLinkKind,
  getSourceTypeBehavior,
  isPlaceholderHost,
  safeExternalHref,
} from '@/lib/source-links';

interface ArticleSourceActionsProps {
  sourceId: string;
  sourceType: SourceRecord['type'];
  canonicalUrl: string;
}

export function ArticleSourceActions({
  sourceId,
  sourceType,
  canonicalUrl,
}: ArticleSourceActionsProps) {
  const [copied, setCopied] = useState(false);

  const behavior = getSourceTypeBehavior(sourceType);
  const linkKind = classifyLinkKind(canonicalUrl);
  const isExample = isPlaceholderHost(canonicalUrl);
  const safeHref = safeExternalHref(canonicalUrl);
  const TypeIcon =
    sourceType === 'rss' ? Rss : sourceType === 'json' ? Code2 : Server;

  const copyCanonical = async () => {
    try {
      await navigator.clipboard.writeText(canonicalUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href={`/sources/${sourceId}`}
          className="inline-flex items-center gap-2 border border-[#1c1917] bg-[#1c1917] px-4 py-2 text-xs font-medium text-[#fbf9f5] transition-colors hover:bg-[#1e3a8a] hover:border-[#1e3a8a]"
        >
          <TypeIcon className="h-3.5 w-3.5" />
          {behavior.primaryAction}
        </Link>

        {linkKind !== 'web' ? (
          <Link
            href={`/sources/${sourceId}?view=inspect`}
            className="inline-flex items-center gap-2 border border-[#1c1917] px-4 py-2 text-xs font-medium text-[#1c1917] transition-colors hover:bg-[#f4f0e8]"
          >
            {behavior.previewTabLabel}
          </Link>
        ) : safeHref && !isExample ? (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 border border-[#1c1917] px-4 py-2 text-xs font-medium text-[#1c1917] transition-colors hover:bg-[#f4f0e8]"
          >
            Read original article
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        ) : (
          <button
            type="button"
            onClick={() => void copyCanonical()}
            className="inline-flex items-center gap-2 border border-[#d6d3d1] px-4 py-2 text-xs font-medium text-[#44403c] transition-colors hover:bg-[#f4f0e8]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied reference URL' : 'Copy source reference'}
          </button>
        )}
      </div>

      {isExample && (
        <p className="text-xs text-[#78716c]">
          This preview dispatch references a non-routable example domain (
          <span className="font-mono">{canonicalUrl}</span>). Open the source screen above to
          browse all cached dispatches or inspect its structured feed.
        </p>
      )}
    </div>
  );
}
