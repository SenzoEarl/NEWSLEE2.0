'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Plus, RefreshCw } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { AdminSourceViewerModal } from '@/components/AdminSourceViewerModal';
import { DestructiveDialog } from '@/components/DestructiveDialog';
import { adminFetch } from '@/lib/admin-client';
import { COUNTRIES } from '@/lib/constants';
import { formatRelativeTime, formatTierLabel } from '@/lib/format';
import type { SourceRecord } from '@/lib/schemas';
import { getSourceTypeBehavior } from '@/lib/source-links';

interface AdminSourcesContentProps {
  csrfToken: string;
  showCreate: boolean;
  onCloseCreate: () => void;
}

function AdminSourcesContent({ csrfToken, showCreate, onCloseCreate }: AdminSourcesContentProps) {
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [fullDetailId, setFullDetailId] = useState<string | null>(null);
  const [viewingSource, setViewingSource] = useState<SourceRecord | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [type, setType] = useState<'rss' | 'json' | 'provider'>('rss');
  const [tier, setTier] = useState<'tier1' | 'tier2' | 'tier3'>('tier1');
  const [category, setCategory] = useState('breaking');
  const [country, setCountry] = useState('global');
  const [scheduleMinutes, setScheduleMinutes] = useState(15);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);

  const loadSources = useCallback(async () => {
    const res = await adminFetch('/api/admin/sources');
    const json = (await res.json()) as { data?: { sources: SourceRecord[] } };
    if (json.data) setSources(json.data.sources);
  }, []);

  useEffect(() => {
    let active = true;
    adminFetch('/api/admin/sources')
      .then((res) => res.json())
      .then((json: { data?: { sources: SourceRecord[] } }) => {
        if (active && json.data) setSources(json.data.sources);
      })
      .catch(() => {
        if (active) setError('Unable to load sources.');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminFetch(
        '/api/admin/sources',
        {
          method: 'POST',
          body: JSON.stringify({
            name,
            url,
            type,
            tier,
            category,
            language: 'en',
            country,
            scheduleMinutes,
            enabled: true,
            headers: {},
          }),
        },
        csrfToken
      );
      const json = (await res.json()) as {
        data?: { source: SourceRecord };
        error?: { message: string; correlationId: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? 'Failed to add source.');
      }
      setName('');
      setUrl('');
      setCountry('global');
      onCloseCreate();
      setNotice(`Registered "${json.data?.source.name}".`);
      await loadSources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create source.');
    } finally {
      setBusy(false);
    }
  };

  const toggleEnabled = async (src: SourceRecord) => {
    setError(null);
    const res = await adminFetch(
      `/api/admin/sources/${src.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !src.enabled }),
      },
      csrfToken
    );
    if (res.ok) {
      await loadSources();
    }
  };

  const triggerIngest = async (sourceId: string) => {
    setNotice(null);
    setError(null);
    const res = await adminFetch(
      '/api/internal/ingest/run',
      {
        method: 'POST',
        body: JSON.stringify({ sourceId }),
      },
      csrfToken
    );
    const json = (await res.json()) as {
      data?: { results: Array<{ status: string; isStale: boolean }> };
      error?: { message: string };
    };
    if (!res.ok) {
      setError(json.error?.message ?? 'Ingestion run failed.');
      return;
    }
    const first = json.data?.results[0];
    setNotice(`Sync completed: ${first?.status ?? 'done'}${first?.isStale ? ' (serving stale)' : ''}.`);
    await loadSources();
  };

  const triggerSyncAll = async () => {
    setSyncingAll(true);
    setNotice(null);
    setError(null);
    try {
      const res = await adminFetch(
        '/api/internal/ingest/run',
        {
          method: 'POST',
          body: JSON.stringify({ force: true }),
        },
        csrfToken
      );
      const json = (await res.json()) as {
        data?: { results: Array<{ status: string; newCount?: number }> };
        error?: { message: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? 'Bulk sync failed.');
      }
      const count = json.data?.results.length ?? 0;
      const newItems = json.data?.results.reduce((acc, r) => acc + (r.newCount ?? 0), 0) ?? 0;
      setNotice(`Synced ${count} sources (${newItems} new dispatches ingested).`);
      await loadSources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk sync failed.');
    } finally {
      setSyncingAll(false);
    }
  };

  const deleteSource = async (
    src: SourceRecord,
    payload: { confirmation: string; auditNote: string }
  ) => {
    const res = await adminFetch(
      `/api/admin/sources/${src.id}`,
      {
        method: 'DELETE',
        body: JSON.stringify(payload),
      },
      csrfToken
    );
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) throw new Error(json.error?.message ?? 'Delete failed.');
    setNotice(`Removed "${src.name}".`);
    await loadSources();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[#e2e8f0] bg-white px-4 py-3 text-xs text-[#475569]">
        <span>
          <strong className="font-mono text-[#0f172a]">{sources.length}</strong> registered feeds across{' '}
          <strong className="font-mono text-[#0f172a]">
            {new Set(sources.map((s) => s.country)).size}
          </strong>{' '}
          countries
        </span>
        <button
          type="button"
          onClick={() => void triggerSyncAll()}
          disabled={syncingAll}
          className="inline-flex items-center gap-1.5 border border-[#cbd5e1] bg-[#f8fafc] px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#e2e8f0] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
          {syncingAll ? 'Syncing all feeds...' : 'Sync all feeds now'}
        </button>
      </div>

      {notice && (
        <div className="border border-[#86efac] bg-[#f0fdf4] px-4 py-3 text-xs text-[#166534]">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="border border-[#fca5a5] bg-[#fef2f2] px-4 py-3 text-xs text-[#991b1b]">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="border border-[#e2e8f0] bg-white p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0f172a]">Register a news source</h2>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#64748b]">Quick template:</span>
              <button
                type="button"
                onClick={() => {
                  setName('NewsAPI Top Headlines');
                  setUrl('https://newsapi.org/v2/top-headlines?country=us&pageSize=20');
                  setType('provider');
                  setTier('tier1');
                  setCategory('markets');
                  setCountry('us');
                  setScheduleMinutes(30);
                }}
                className="border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1 text-xs font-medium text-[#0f172a] hover:bg-[#e2e8f0]"
              >
                NewsAPI Top Headlines
              </button>
              <button
                type="button"
                onClick={() => {
                  setName('Mediastack Global News');
                  setUrl('https://api.mediastack.com/v1/news?languages=en&limit=25');
                  setType('provider');
                  setTier('tier1');
                  setCategory('world');
                  setCountry('global');
                  setScheduleMinutes(30);
                }}
                className="border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1 text-xs font-medium text-[#0f172a] hover:bg-[#e2e8f0]"
              >
                Mediastack Global News
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Name</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Global Policy Feed"
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs sm:col-span-2">
              <span className="mb-1 block font-medium text-[#334155]">HTTPS Feed URL</span>
              <input
                required
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.org/feed.xml"
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Adapter type</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as 'rss' | 'json' | 'provider')}
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
              >
                <option value="rss">RSS / Atom</option>
                <option value="json">JSON Feed</option>
                <option value="provider">Provider API</option>
              </select>
            </label>
            <label className="text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Tier</span>
              <select
                value={tier}
                onChange={(e) => setTier(e.target.value as 'tier1' | 'tier2' | 'tier3')}
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
              >
                <option value="tier1">Primary Wire (Tier 1)</option>
                <option value="tier2">Verified Dispatch (Tier 2)</option>
                <option value="tier3">Specialist Feed (Tier 3)</option>
              </select>
            </label>
            <label className="text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
              >
                <option value="markets">Markets</option>
                <option value="law">Law</option>
                <option value="technology">Technology</option>
                <option value="energy">Energy</option>
                <option value="world">World</option>
                <option value="science">Science</option>
              </select>
            </label>
            <label className="text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Country</span>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Schedule (minutes)</span>
              <input
                type="number"
                min={5}
                max={1440}
                value={scheduleMinutes}
                onChange={(e) => setScheduleMinutes(Number(e.target.value))}
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="bg-[#0f172a] px-4 py-2 text-xs font-medium text-white hover:bg-[#1e3a8a] disabled:opacity-50"
            >
              {busy ? 'Validating...' : 'Save source'}
            </button>
            <button
              type="button"
              onClick={onCloseCreate}
              className="border border-[#cbd5e1] px-4 py-2 text-xs font-medium text-[#334155]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* 3-level progressive disclosure source rows */}
      <div className="divide-y divide-[#e2e8f0] border border-[#e2e8f0] bg-white">
        {sources.map((src) => {
          const isExpanded = expandedId === src.id;
          const isFull = fullDetailId === src.id;
          const behavior = getSourceTypeBehavior(src.type);
          return (
            <div key={src.id} className="p-4">
              {/* Level 1: name and status */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setViewingSource(src)}
                    className="text-left font-medium text-sm text-[#0f172a] hover:text-[#1e3a8a] hover:underline"
                  >
                    {src.name}
                  </button>
                  <p className="text-xs text-[#64748b]">
                    {behavior.label} · <span className="font-mono uppercase">{src.country}</span> ·{' '}
                    {src.enabled ? 'Enabled' : 'Paused'} · Status: {src.lastStatus} ·{' '}
                    <span className="font-mono tabular-nums">{src.articleCount}</span> cached
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewingSource(src)}
                    className="inline-flex items-center gap-1 border border-[#0f172a] px-2.5 py-1 text-xs font-medium text-[#0f172a] hover:bg-[#0f172a] hover:text-white"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {behavior.shortAction}
                  </button>
                  <button
                    type="button"
                    onClick={() => void triggerIngest(src.id)}
                    className="inline-flex items-center gap-1 border border-[#cbd5e1] px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Sync
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleEnabled(src)}
                    className="border border-[#cbd5e1] px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9]"
                  >
                    {src.enabled ? 'Pause' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : src.id)}
                    aria-expanded={isExpanded}
                    className="inline-flex items-center gap-1 border border-[#e2e8f0] px-2.5 py-1 text-xs font-medium text-[#475569]"
                  >
                    Details
                    {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                </div>
              </div>

              {/* Level 2: URL, tier, last fetch */}
              {isExpanded && (
                <div className="mt-4 border-t border-[#f1f5f9] pt-4 text-xs space-y-3">
                  <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <dt className="text-[#64748b]">Endpoint URL</dt>
                      <dd className="mt-0.5 break-all font-mono text-[#1e3a8a]">
                        <button
                          type="button"
                          onClick={() => setViewingSource(src)}
                          className="text-left hover:underline"
                        >
                          {src.url}
                        </button>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#64748b]">Tier / Last fetch</dt>
                      <dd className="mt-0.5 text-[#0f172a]">
                        {formatTierLabel(src.tier)} ·{' '}
                        {src.lastFetchAt ? formatRelativeTime(src.lastFetchAt) : 'Never'}
                      </dd>
                    </div>
                  </dl>

                  <button
                    type="button"
                    onClick={() => setFullDetailId(isFull ? null : src.id)}
                    className="text-xs font-medium text-[#1e3a8a] hover:underline"
                  >
                    {isFull ? 'Hide advanced configuration' : 'Show adapter, schedule & headers'}
                  </button>

                  {/* Level 3: headers, adapter, schedule, destructive delete */}
                  {isFull && (
                    <div className="space-y-3 border-t border-[#f1f5f9] pt-3">
                      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div>
                          <dt className="text-[#64748b]">Adapter</dt>
                          <dd className="font-mono uppercase text-[#0f172a]">{src.type}</dd>
                        </div>
                        <div>
                          <dt className="text-[#64748b]">Schedule</dt>
                          <dd className="font-mono tabular-nums text-[#0f172a]">
                            Every {src.scheduleMinutes}m
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#64748b]">Language</dt>
                          <dd className="font-mono uppercase text-[#0f172a]">{src.language}</dd>
                        </div>
                        <div>
                          <dt className="text-[#64748b]">Custom headers</dt>
                          <dd className="font-mono tabular-nums text-[#0f172a]">
                            {Object.keys(src.headers).length}
                          </dd>
                        </div>
                      </dl>
                      {src.lastError && (
                        <p className="text-[#991b1b]">Last error: {src.lastError}</p>
                      )}
                      <DestructiveDialog
                        buttonLabel="Remove source"
                        targetName={src.name}
                        description={`Removing "${src.name}" stops future ingestion runs. Existing articles expire naturally from cache.`}
                        onConfirm={(payload) => deleteSource(src, payload)}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {viewingSource && (
        <AdminSourceViewerModal
          source={viewingSource}
          onClose={() => setViewingSource(null)}
        />
      )}
    </div>
  );
}

export default function AdminSourcesPage() {
  const [showCreate, setShowCreate] = useState(false);

  return (
    <AdminShell
      title="Sources"
      subtitle="Validated outbound endpoints (SSRF-guarded HTTPS only)"
      actions={
        <button
          type="button"
          onClick={() => setShowCreate((prev) => !prev)}
          className="inline-flex items-center gap-1.5 bg-[#0f172a] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1e3a8a] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Add source
        </button>
      }
    >
      {({ csrfToken }) => (
        <AdminSourcesContent
          csrfToken={csrfToken}
          showCreate={showCreate}
          onCloseCreate={() => setShowCreate(false)}
        />
      )}
    </AdminShell>
  );
}
