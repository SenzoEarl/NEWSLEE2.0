'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { adminFetch } from '@/lib/admin-client';
import { formatUtcDate } from '@/lib/format';

interface ClientKeyRow {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

function AdminClientsContent({ csrfToken }: { csrfToken: string }) {
  const [clients, setClients] = useState<ClientKeyRow[]>([]);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['news:read', 'sources:read']);
  const [expiresInDays, setExpiresInDays] = useState(90);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadClients = useCallback(async () => {
    const res = await adminFetch('/api/admin/clients');
    const json = (await res.json()) as { data?: { clients: ClientKeyRow[] } };
    if (json.data) setClients(json.data.clients);
  }, []);

  useEffect(() => {
    let active = true;
    adminFetch('/api/admin/clients')
      .then((res) => res.json())
      .then((json: { data?: { clients: ClientKeyRow[] } }) => {
        if (active && json.data) setClients(json.data.clients);
      })
      .catch(() => {
        if (active) setError('Unable to load API keys.');
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleScope = (scope: string) => {
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreatedKey(null);
    setNotice(null);
    if (scopes.length === 0) {
      setError('Select at least one scope.');
      return;
    }
    const res = await adminFetch(
      '/api/admin/clients',
      {
        method: 'POST',
        body: JSON.stringify({ name, scopes, expiresInDays }),
      },
      csrfToken
    );
    const json = (await res.json()) as {
      data?: { apiKey: string };
      error?: { message: string };
    };
    if (!res.ok || !json.data) {
      setError(json.error?.message ?? 'Unable to create API key.');
      return;
    }
    setName('');
    setCreatedKey(json.data.apiKey);
    setNotice('API key issued. Copy it now — it cannot be retrieved again.');
    await loadClients();
  };

  const handleRevoke = async (id: string) => {
    const res = await adminFetch(
      `/api/admin/clients/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ action: 'revoke', auditNote: 'Revoked via admin console' }),
      },
      csrfToken
    );
    if (res.ok) {
      setNotice('Client API key revoked.');
      await loadClients();
    }
  };

  return (
    <div className="space-y-6">
      {notice && <div className="border border-[#86efac] bg-[#f0fdf4] px-4 py-3 text-xs text-[#166534]">{notice}</div>}
      {error && <div role="alert" className="border border-[#fca5a5] bg-[#fef2f2] px-4 py-3 text-xs text-[#991b1b]">{error}</div>}

      {createdKey && (
        <div className="border border-[#1e3a8a]/40 bg-[#eff6ff] p-4 space-y-2">
          <p className="text-xs font-semibold text-[#1e3a8a]">Copy this key now (shown once):</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto border border-[#bfdbfe] bg-white px-3 py-2 font-mono text-xs text-[#0f172a]">
              {createdKey}
            </code>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(createdKey)}
              className="inline-flex items-center gap-1 border border-[#1e3a8a] bg-white px-3 py-2 text-xs font-medium text-[#1e3a8a]"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => void handleCreate(e)}
        className="border border-[#e2e8f0] bg-white p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-[#0f172a]">Issue sibling app key</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="text-xs">
            <span className="mb-1 block font-medium text-[#334155]">Client name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Law Tracker Production"
              className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium text-[#334155]">Expires in (days)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(Number(e.target.value))}
              className="w-full border border-[#cbd5e1] px-3 py-2 text-sm font-mono tabular-nums"
            />
          </label>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-[#334155]">Scopes</legend>
          <div className="flex flex-wrap gap-4 text-xs">
            {['news:read', 'sources:read', 'ai:recommend'].map((scope) => (
              <label key={scope} className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={scopes.includes(scope)}
                  onChange={() => toggleScope(scope)}
                />
                <span className="font-mono">{scope}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <button
          type="submit"
          className="bg-[#0f172a] px-4 py-2 text-xs font-medium text-white hover:bg-[#1e3a8a]"
        >
          Generate API key
        </button>
      </form>

      <div className="overflow-x-auto border border-[#e2e8f0] bg-white">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]">
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Prefix</th>
              <th className="px-4 py-3 font-medium">Scopes</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Expires</th>
              <th className="px-4 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f1f5f9]">
            {clients.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[#64748b]">
                  No inter-app API keys created yet.
                </td>
              </tr>
            ) : (
              clients.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-medium text-[#0f172a]">{c.name}</td>
                  <td className="px-4 py-3 font-mono text-[#475569]">{c.prefix}…</td>
                  <td className="px-4 py-3 font-mono text-[#475569]">{c.scopes.join(', ')}</td>
                  <td className="px-4 py-3 text-[#0f172a]">
                    {c.revokedAt ? 'Revoked' : 'Active'}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-[#64748b]">
                    {c.expiresAt ? formatUtcDate(c.expiresAt) : 'Never'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {!c.revokedAt && (
                      <button
                        type="button"
                        onClick={() => void handleRevoke(c.id)}
                        className="border border-[#e2e8f0] px-2.5 py-1 text-xs text-[#991b1b] hover:bg-[#fef2f2]"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function AdminClientsPage() {
  return (
    <AdminShell
      title="Inter-App API Keys"
      subtitle="Scoped bearer credentials stored as salted SHA-256 hashes (shown once at creation)"
    >
      {({ csrfToken }) => <AdminClientsContent csrfToken={csrfToken} />}
    </AdminShell>
  );
}
