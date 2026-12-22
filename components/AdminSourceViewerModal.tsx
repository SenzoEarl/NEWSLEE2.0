'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  RefreshCw,
  Rss,
  Server,
  X,
} from 'lucide-react';
import { adminFetch } from '@/lib/admin-client';
import { formatUtcDate } from '@/lib/format';
import type { Article, SourceRecord } from '@/lib/schemas';
import {
  buildJsonFeedPreview,
  buildRssPreviewXml,
  getSourceTypeBehavior,
  safeExternalHref,
} from '@/lib/source-links';

interface PreviewPayload {
  source: Pick<
    SourceRecord,
    | 'id'
    | 'name'
    | 'url'
    | 'type'
    | 'tier'
    | 'category'
    | 'language'
    | 'scheduleMinutes'
    | 'enabled'
    | 'lastFetchAt'
    | 'lastStatus'
    | 'articleCount'
  >;
  mode: 'cache' | 'live';
  items: Article[];
  feedMeta: {
    linkKind: 'rss' | 'json' | 'provider' | 'web';
    isPlaceholderHost: boolean;
    headerNames: string[];
    hasProviderKey: boolean;
  };
  liveError: string | null;
}

interface AdminSourceViewerModalProps {
  source: SourceRecord;
  onClose: () => void;
}

export function AdminSourceViewerModal({
  source,
  onClose,
}: AdminSourceViewerModalProps) {
  const [data, setData] = useState<PreviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'reader' | 'inspect'>('reader');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    adminFetch(`/api/admin/sources/${encodeURIComponent(source.id)}/preview`)
      .then((res) => res.json())
      .then((json: { data?: PreviewPayload; error?: { message: string } }) => {
        if (!active) return;
        if (json.data) {
          setData(json.data);
        } else {
          setError(json.error?.message ?? 'Unable to load source preview.');
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setError('Unable to load source preview.');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [source.id]);

  const runLiveFetch = async () => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await adminFetch(
        `/api/admin/sources/${encodeURIComponent(source.id)}/preview?live=1`
      );
      const json = (await res.json()) as {
        data?: PreviewPayload;
        error?: { message: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? 'Live fetch failed.');
        return;
      }
      setData(json.data);
    } catch {
      setError('Live fetch failed.');
    } finally {
      setRefreshing(false);
    }
  };

  const behavior = getSourceTypeBehavior(source.type);
  const TypeIcon =
    source.type === 'rss' ? Rss : source.type === 'json' ? Code2 : Server;
  const safeHref = safeExternalHref(source.url);

  const formattedInspect = data
    ? source.type === 'rss'
      ? buildRssPreviewXml(source, data.items)
      : source.type === 'json'
        ? buildJsonFeedPreview(source, data.items)
        : ''
    : '';

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-viewer-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-4xl flex-col border border-[#cbd5e1] bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#e2e8f0] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-[#1e3a8a]">
              <TypeIcon className="h-3.5 w-3.5 shrink-0" />
              <span>{behavior.label}</span>
              {data && (
                <>
                  <span className="text-[#94a3b8]">·</span>
                  <span className="text-[#475569] font-normal">
                    Showing {data.mode === 'live' ? 'live SafeFetcher result' : 'cached dispatches'}
                  </span>
                </>
              )}
            </div>
            <h2
              id="source-viewer-title"
              className="mt-1 truncate text-base font-semibold text-[#0f172a]"
            >
              {source.name}
            </h2>
            <p className="mt-0.5 break-all font-mono text-[11px] text-[#64748b]">{source.url}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close source viewer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center border border-[#e2e8f0] text-[#475569] hover:bg-[#f1f5f9]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] bg-[#f8fafc] px-5">
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setTab('reader')}
              className={`border-b-2 py-2.5 text-xs font-medium ${
                tab === 'reader'
                  ? 'border-[#0f172a] text-[#0f172a]'
                  : 'border-transparent text-[#64748b] hover:text-[#0f172a]'
              }`}
            >
              Readable Feed ({data?.items.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setTab('inspect')}
              className={`border-b-2 py-2.5 text-xs font-medium ${
                tab === 'inspect'
                  ? 'border-[#0f172a] text-[#0f172a]'
                  : 'border-transparent text-[#64748b] hover:text-[#0f172a]'
              }`}
            >
              {behavior.previewTabLabel}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 py-2">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void runLiveFetch()}
              className="inline-flex items-center gap-1 border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9] disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Fetching...' : 'Test live fetch'}
            </button>
            <Link
              href={`/sources/${source.id}`}
              className="border border-[#0f172a] bg-[#0f172a] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1e3a8a]"
            >
              Open public screen
            </Link>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div role="alert" className="border border-[#fca5a5] bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b]">
              {error}
            </div>
          )}

          {data?.liveError && (
            <div className="border border-[#fcd34d] bg-[#fffbeb] px-3.5 py-2.5 text-xs text-[#92400e]">
              {data.liveError}
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((k) => (
                <div key={k} className="h-16 animate-pulse border border-[#e2e8f0] bg-[#f8fafc]" />
              ))}
            </div>
          ) : tab === 'reader' ? (
            !data || data.items.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#64748b]">
                No items available for this source in the ephemeral cache.
              </p>
            ) : (
              <ul className="divide-y divide-[#e2e8f0] border border-[#e2e8f0]">
                {data.items.map((item) => (
                  <li key={item.id} className="p-4 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 text-[#64748b]">
                      <span className="font-mono tabular-nums">{formatUtcDate(item.publishedAt)}</span>
                      <span>·</span>
                      <span>{item.author ?? source.name}</span>
                      {item.isStale && (
                        <>
                          <span>·</span>
                          <span className="text-[#92400e]">Stale</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-medium text-[#0f172a]">
                      <Link href={`/article/${item.id}`} className="hover:text-[#1e3a8a] hover:underline">
                        {item.title}
                      </Link>
                    </p>
                    <p className="leading-relaxed text-[#475569]">{item.summary}</p>
                  </li>
                ))}
              </ul>
            )
          ) : source.type === 'provider' ? (
            <dl className="divide-y divide-[#e2e8f0] border border-[#e2e8f0] text-xs">
              <div className="grid grid-cols-1 gap-1 p-3.5 sm:grid-cols-3">
                <dt className="text-[#64748b]">Endpoint</dt>
                <dd className="break-all font-mono text-[#0f172a] sm:col-span-2">{source.url}</dd>
              </div>
              <div className="grid grid-cols-1 gap-1 p-3.5 sm:grid-cols-3">
                <dt className="text-[#64748b]">Provider key linked</dt>
                <dd className="text-[#0f172a] sm:col-span-2">
                  {data?.feedMeta.hasProviderKey ? 'Yes (encrypted write-only)' : 'None matched'}
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-1 p-3.5 sm:grid-cols-3">
                <dt className="text-[#64748b]">Custom header names</dt>
                <dd className="font-mono text-[#0f172a] sm:col-span-2">
                  {data && data.feedMeta.headerNames.length > 0
                    ? data.feedMeta.headerNames.join(', ')
                    : 'None'}
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-1 p-3.5 sm:grid-cols-3">
                <dt className="text-[#64748b]">Schedule</dt>
                <dd className="font-mono text-[#0f172a] sm:col-span-2">
                  Every {source.scheduleMinutes} minutes
                </dd>
              </div>
            </dl>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-[#64748b]">
                  {source.type === 'rss'
                    ? 'Normalized RSS 2.0 XML preview'
                    : 'Normalized JSON Feed 1.1 preview'}
                </p>
                <button
                  type="button"
                  onClick={() => void copyText(formattedInspect)}
                  className="inline-flex items-center gap-1 border border-[#cbd5e1] px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9]"
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="max-h-[360px] overflow-y-auto whitespace-pre-wrap break-words border border-[#e2e8f0] bg-[#f8fafc] p-3.5 font-mono text-[11px] leading-relaxed text-[#0f172a]">
                {formattedInspect}
              </pre>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3 text-xs">
          <span className="text-[#64748b]">
            {data?.feedMeta.isPlaceholderHost
              ? 'Reserved example host — external raw link disabled.'
              : 'All live fetches pass through SafeFetcher SSRF & sanitization guards.'}
          </span>
          {safeHref && data && !data.feedMeta.isPlaceholderHost && (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#1e3a8a] hover:underline"
            >
              Open raw endpoint
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
