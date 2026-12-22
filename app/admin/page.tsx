'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminShell } from '@/components/AdminShell';
import { adminFetch } from '@/lib/admin-client';
import { formatRelativeTime, formatTierLabel } from '@/lib/format';

interface OverviewData {
  counts: {
    sources: number;
    healthySources: number;
    cachedArticles: number;
    providerKeys: number;
    activeClients: number;
    webhooks: number;
    auditEvents: number;
  };
  feedSeq: number;
  recentAudit: Array<{
    id: string;
    actor: string;
    action: string;
    target: string;
    correlationId: string;
    createdAt: string;
  }>;
  sources: Array<{
    id: string;
    name: string;
    type: string;
    tier: 'tier1' | 'tier2' | 'tier3';
    lastStatus: string;
    lastFetchAt: string | null;
    articleCount: number;
  }>;
}

function AdminOverviewContent() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    adminFetch('/api/admin/overview')
      .then((res) => res.json())
      .then((json: { data?: OverviewData; error?: { message: string } }) => {
        if (!active) return;
        if (json.data) setData(json.data);
        else setError(json.error?.message ?? 'Unable to load dashboard.');
      })
      .catch(() => {
        if (active) setError('Unable to load dashboard.');
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-8">
      {error && (
        <div role="alert" className="border border-[#fca5a5] bg-[#fef2f2] px-4 py-3 text-xs text-[#991b1b]">
          {error}
        </div>
      )}

      {!data ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-24 animate-pulse border border-[#e2e8f0] bg-white" />
          ))}
        </div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="border border-[#e2e8f0] bg-white p-5">
              <p className="text-xs text-[#64748b]">Active Sources</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0f172a]">
                {data.counts.healthySources}/{data.counts.sources}
              </p>
            </div>
            <div className="border border-[#e2e8f0] bg-white p-5">
              <p className="text-xs text-[#64748b]">Cached Dispatches</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0f172a]">
                {data.counts.cachedArticles}
              </p>
            </div>
            <div className="border border-[#e2e8f0] bg-white p-5">
              <p className="text-xs text-[#64748b]">Active API Keys</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0f172a]">
                {data.counts.activeClients}
              </p>
            </div>
            <div className="border border-[#e2e8f0] bg-white p-5">
              <p className="text-xs text-[#64748b]">Webhook Endpoints</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0f172a]">
                {data.counts.webhooks}
              </p>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="border border-[#e2e8f0] bg-white lg:col-span-7">
              <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
                <h2 className="text-sm font-semibold text-[#0f172a]">Registered Sources</h2>
                <Link href="/admin/sources" className="text-xs text-[#1e3a8a] hover:underline">
                  View all
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]">
                      <th className="px-4 py-2.5 font-medium">Name</th>
                      <th className="px-4 py-2.5 font-medium">Tier</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 text-right font-medium">Items</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f5f9]">
                    {data.sources.map((src) => (
                      <tr key={src.id}>
                        <td className="px-4 py-3 font-medium text-[#0f172a]">{src.name}</td>
                        <td className="px-4 py-3 text-[#475569]">{formatTierLabel(src.tier)}</td>
                        <td className="px-4 py-3 text-[#0f172a] capitalize">{src.lastStatus}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#475569]">
                          {src.articleCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="border border-[#e2e8f0] bg-white lg:col-span-5">
              <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
                <h2 className="text-sm font-semibold text-[#0f172a]">Recent Audit Events</h2>
                <Link href="/admin/audit" className="text-xs text-[#1e3a8a] hover:underline">
                  Full log
                </Link>
              </div>
              <ul className="divide-y divide-[#f1f5f9]">
                {data.recentAudit.map((ev) => (
                  <li key={ev.id} className="px-5 py-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-[#0f172a]">{ev.action}</span>
                      <span className="font-mono tabular-nums text-[#64748b]">
                        {formatRelativeTime(ev.createdAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[#64748b]">
                      {ev.actor} · target {ev.target}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

export default function AdminDashboardPage() {
  return (
    <AdminShell
      title="Operations Overview"
      subtitle="Configuration-only registry and ephemeral cache status"
      actions={
        <Link
          href="/admin/sources"
          className="border border-[#0f172a] bg-[#0f172a] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1e3a8a] hover:border-[#1e3a8a] whitespace-nowrap"
        >
          Manage sources
        </Link>
      }
    >
      {() => <AdminOverviewContent />}
    </AdminShell>
  );
}
