/**
 * Admin Help & Documentation section providing complete instructions, examples,
 * and correct values for every aspect of NEWSLEE 2.0 configuration and usage.
 */

'use client';

import { AdminShell } from '@/components/AdminShell';
import {
  BookOpen,
  CheckCircle2,
  Code2,
  Database,
  KeyRound,
  Radio,
  ShieldCheck,
  Webhook,
  Zap,
} from 'lucide-react';

export default function AdminHelpPage() {
  return (
    <AdminShell
      title="Admin Guide & Documentation"
      subtitle="Comprehensive reference for sources, provider keys, API access, webhooks, and security"
    >
      {() => (
        <div className="space-y-8 text-sm text-[#334155]">
          {/* Quick Nav Banner */}
          <div className="border border-[#e2e8f0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center bg-[#1e3a8a]/10 text-[#1e3a8a]">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#0f172a]">NEWSLEE 2.0 Operator Manual</h2>
                <p className="text-xs text-[#64748b]">
                  Learn how to configure sources, encrypt API credentials, integrate sibling apps via public API and SSE, and maintain strict zero-news storage security.
                </p>
              </div>
            </div>
          </div>

          {/* Section 1: Architecture & Invariants */}
          <section className="space-y-4 border border-[#e2e8f0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-3">
              <Database className="h-5 w-5 text-[#1e3a8a]" />
              <h3 className="font-serif text-lg font-medium text-[#0f172a]">1. Core Invariants & Ephemeral Storage</h3>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 border border-[#f1f5f9] bg-[#f8fafc] p-4">
                <h4 className="font-semibold text-[#0f172a]">Zero News Storage Invariant</h4>
                <p className="text-xs text-[#475569]">
                  News content (articles, titles, summaries, bodies, and URLs) is <strong>never</strong> written to Postgres, disk, or logs. Postgres stores configuration only (sources, audit logs, encrypted keys, settings).
                </p>
              </div>
              <div className="space-y-2 border border-[#f1f5f9] bg-[#f8fafc] p-4">
                <h4 className="font-semibold text-[#0f172a]">30-Minute Ephemeral Cache</h4>
                <p className="text-xs text-[#475569]">
                  Upstash Redis holds normalized articles for 30 minutes fresh + 30 minutes stale-while-revalidate (60-minute absolute TTL), after which they are automatically purged.
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Sources Configuration */}
          <section className="space-y-4 border border-[#e2e8f0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-3">
              <Radio className="h-5 w-5 text-[#1e3a8a]" />
              <h3 className="font-serif text-lg font-medium text-[#0f172a]">2. Managing Ingestion Sources</h3>
            </div>
            <p className="text-xs text-[#475569]">
              Sources pull dispatches into the ephemeral cache via SafeFetcher (SSR-guarded, 5MB limit, 10s timeout, max 3 redirects).
            </p>
            <div className="space-y-3">
              <h4 className="font-medium text-[#0f172a]">Source Types & Correct Values:</h4>
              <div className="grid gap-3 md:grid-cols-3">
                <div className="border border-[#e2e8f0] p-3">
                  <span className="inline-block bg-[#1e3a8a]/10 px-2 py-0.5 text-xs font-semibold text-[#1e3a8a]">rss</span>
                  <p className="mt-1.5 text-xs text-[#64748b]">Standard RSS 2.0 or Atom XML feeds. Parsed securely with DTD and external entities disabled.</p>
                </div>
                <div className="border border-[#e2e8f0] p-3">
                  <span className="inline-block bg-[#1e3a8a]/10 px-2 py-0.5 text-xs font-semibold text-[#1e3a8a]">json</span>
                  <p className="mt-1.5 text-xs text-[#64748b]">Structured JSON endpoints returning articles array with title, link, publishedAt, and summary.</p>
                </div>
                <div className="border border-[#e2e8f0] p-3">
                  <span className="inline-block bg-[#1e3a8a]/10 px-2 py-0.5 text-xs font-semibold text-[#1e3a8a]">provider</span>
                  <p className="mt-1.5 text-xs text-[#64748b]">Upstream provider APIs (e.g., NewsAPI) requiring API keys injected via headers.</p>
                </div>
              </div>
            </div>
            <div className="rounded border border-[#cbd5e1] bg-[#0f172a] p-4 text-[#f8fafc]">
              <p className="mb-2 text-xs font-mono text-[#94a3b8]"># Example NewsAPI Source Configuration</p>
              <pre className="overflow-x-auto font-mono text-xs text-[#e2e8f0]">
{`{
  "name": "NewsAPI Top Headlines",
  "type": "provider",
  "url": "https://newsapi.org/v2/top-headlines?country=us&pageSize=20",
  "category": "world",
  "tier": "tier1",
  "language": "en",
  "schedule": "30m"
}`}
              </pre>
            </div>
          </section>

          {/* Section 3: Provider Keys & NewsAPI */}
          <section className="space-y-4 border border-[#e2e8f0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-3">
              <KeyRound className="h-5 w-5 text-[#1e3a8a]" />
              <h3 className="font-serif text-lg font-medium text-[#0f172a]">3. Provider Keys & NewsAPI Integration</h3>
            </div>
            <p className="text-xs text-[#475569]">
              Provider keys are encrypted at rest using AES-256-GCM with your `APP_ENCRYPTION_KEY`. The database only stores masked hints (e.g. `news...1234`).
            </p>
            <div className="space-y-2">
              <h4 className="font-medium text-[#0f172a]">How to add a NewsAPI key:</h4>
              <ol className="list-inside list-decimal space-y-1 text-xs text-[#475569]">
                <li>Register a free developer account at <code className="bg-[#f1f5f9] px-1 py-0.5">newsapi.org/register</code>.</li>
                <li>Go to <strong>Provider Keys</strong> in the Admin Console and click <strong>&quot;NewsAPI Preset&quot;</strong>.</li>
                <li>Paste your 32-character API key. It will be encrypted securely.</li>
                <li>Alternatively, set environment variable <code className="bg-[#f1f5f9] px-1 py-0.5">NEWSAPI_API_KEY</code>.</li>
              </ol>
            </div>
          </section>

          {/* Section 4: Public API & Client API Keys */}
          <section className="space-y-4 border border-[#e2e8f0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-3">
              <ShieldCheck className="h-5 w-5 text-[#1e3a8a]" />
              <h3 className="font-serif text-lg font-medium text-[#0f172a]">4. Public API & Sibling App Integration</h3>
            </div>
            <p className="text-xs text-[#475569]">
              Sibling apps (such as Law Tracker and Market Analyzer) pull dispatches via versioned API endpoints (`/api/v1/...`) using scoped API keys.
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 border border-[#f1f5f9] bg-[#f8fafc] p-4">
                <h4 className="font-semibold text-[#0f172a]">Supported Scopes</h4>
                <ul className="list-inside list-disc space-y-1 text-xs text-[#475569]">
                  <li><code className="text-[#1e3a8a]">news:read</code> — Access public news dispatches</li>
                  <li><code className="text-[#1e3a8a]">sources:read</code> — Access active source registry</li>
                  <li><code className="text-[#1e3a8a]">ai:recommend</code> — Request AI article recommendations</li>
                </ul>
              </div>
              <div className="space-y-2 border border-[#f1f5f9] bg-[#f8fafc] p-4">
                <h4 className="font-semibold text-[#0f172a]">Authentication Header</h4>
                <p className="text-xs text-[#475569]">
                  Pass the API key in the header of every request:
                </p>
                <code className="block bg-white p-2 font-mono text-xs text-[#0f172a] border border-[#e2e8f0]">
                  Authorization: Bearer nsk_live_...
                </code>
              </div>
            </div>
            <div className="rounded border border-[#cbd5e1] bg-[#0f172a] p-4 text-[#f8fafc]">
              <p className="mb-2 text-xs font-mono text-[#94a3b8]"># Example cURL Request to Public API</p>
              <pre className="overflow-x-auto font-mono text-xs text-[#e2e8f0]">
{`curl -X GET "https://newslee.example.com/api/v1/news?category=markets&limit=10" \\
  -H "Authorization: Bearer nsk_live_abc123..."`}
              </pre>
            </div>
          </section>

          {/* Section 5: Signed Webhooks */}
          <section className="space-y-4 border border-[#e2e8f0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-3">
              <Webhook className="h-5 w-5 text-[#1e3a8a]" />
              <h3 className="font-serif text-lg font-medium text-[#0f172a]">5. Signed Outbound Webhooks</h3>
            </div>
            <p className="text-xs text-[#475569]">
              Outbound webhooks deliver real-time batch events (`news.batch`, `source.degraded`) signed with HMAC-SHA256. Consumers must verify the signature within a 5-minute timestamp window.
            </p>
            <div className="border border-[#e2e8f0] p-4 bg-[#f8fafc]">
              <h4 className="font-medium text-[#0f172a]">Required Headers Sent on Webhooks:</h4>
              <ul className="list-inside list-disc space-y-1 text-xs text-[#475569] mt-2">
                <li><code className="font-mono">X-Newslee-Signature: sha256=...</code> (HMAC signature)</li>
                <li><code className="font-mono">X-Newslee-Timestamp: 1734892800</code> (Epoch timestamp)</li>
                <li><code className="font-mono">X-Newslee-Event: news.batch</code></li>
              </ul>
            </div>
          </section>

          {/* Section 6: Real-time SSE Stream */}
          <section className="space-y-4 border border-[#e2e8f0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-3">
              <Zap className="h-5 w-5 text-[#1e3a8a]" />
              <h3 className="font-serif text-lg font-medium text-[#0f172a]">6. Real-Time SSE Stream Endpoint</h3>
            </div>
            <p className="text-xs text-[#475569]">
              Clients and browser dashboards can connect to the Server-Sent Events stream for live updates without polling:
            </p>
            <code className="block bg-[#f8fafc] p-3 font-mono text-xs text-[#0f172a] border border-[#e2e8f0]">
              GET /api/v1/news/stream?cursor=1
            </code>
          </section>
        </div>
      )}
    </AdminShell>
  );
}
