'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { adminFetch } from '@/lib/admin-client';
import { formatUtcDate } from '@/lib/format';

interface ProviderKeyRow {
  id: string;
  provider: string;
  label: string;
  maskedHint: string;
  createdAt: string;
}

function AdminProviderKeysContent({ csrfToken }: { csrfToken: string }) {
  const [keys, setKeys] = useState<ProviderKeyRow[]>([]);
  const [provider, setProvider] = useState('');
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadKeys = useCallback(async () => {
    const res = await adminFetch('/api/admin/provider-keys');
    const json = (await res.json()) as { data?: { providerKeys: ProviderKeyRow[] } };
    if (json.data) setKeys(json.data.providerKeys);
  }, []);

  useEffect(() => {
    let active = true;
    adminFetch('/api/admin/provider-keys')
      .then((res) => res.json())
      .then((json: { data?: { providerKeys: ProviderKeyRow[] } }) => {
        if (active && json.data) setKeys(json.data.providerKeys);
      })
      .catch(() => {
        if (active) setError('Unable to load provider keys.');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await adminFetch(
      '/api/admin/provider-keys',
      {
        method: 'POST',
        body: JSON.stringify({ provider, label, apiKey }),
      },
      csrfToken
    );
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) {
      setError(json.error?.message ?? 'Failed to store key.');
      return;
    }
    setProvider('');
    setLabel('');
    setApiKey('');
    setNotice('Provider key encrypted with AES-256-GCM and stored write-only.');
    await loadKeys();
  };

  const handleDelete = async (id: string) => {
    const res = await adminFetch(
      `/api/admin/provider-keys?id=${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      csrfToken
    );
    if (res.ok) {
      setNotice('Provider key deleted.');
      await loadKeys();
    }
  };

  return (
    <div className="space-y-6">
      {notice && <div className="border border-[#86efac] bg-[#f0fdf4] px-4 py-3 text-xs text-[#166534]">{notice}</div>}
      {error && <div role="alert" className="border border-[#fca5a5] bg-[#fef2f2] px-4 py-3 text-xs text-[#991b1b]">{error}</div>}

      <form
        onSubmit={(e) => void handleCreate(e)}
        className="border border-[#e2e8f0] bg-white p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#0f172a]">Store upstream provider credential</h2>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#64748b]">Quick preset:</span>
            <button
              type="button"
              onClick={() => {
                setProvider('NewsAPI');
                setLabel('NewsAPI Production Feed');
              }}
              className="border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1 text-xs font-medium text-[#0f172a] hover:bg-[#e2e8f0]"
            >
              NewsAPI (newsapi.org)
            </button>
            <button
              type="button"
              onClick={() => {
                setProvider('Mediastack');
                setLabel('Mediastack Global Wire');
              }}
              className="border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1 text-xs font-medium text-[#0f172a] hover:bg-[#e2e8f0]"
            >
              Mediastack (mediastack.com)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="text-xs">
            <span className="mb-1 block font-medium text-[#334155]">Provider identifier</span>
            <input
              required
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              placeholder="e.g. NewsAPI or Science"
              className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium text-[#334155]">Label</span>
            <input
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. NewsAPI Production Feed"
              className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium text-[#334155]">API key (write-only)</span>
            <input
              required
              type="password"
              minLength={8}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Paste credential from newsapi.org"
              className="w-full border border-[#cbd5e1] px-3 py-2 text-sm font-mono"
            />
          </label>
        </div>
        <button
          type="submit"
          className="bg-[#0f172a] px-4 py-2 text-xs font-medium text-white hover:bg-[#1e3a8a]"
        >
          Encrypt &amp; save
        </button>
      </form>

      <div className="overflow-x-auto border border-[#e2e8f0] bg-white">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]">
              <th className="px-4 py-3 font-medium">Provider</th>
              <th className="px-4 py-3 font-medium">Label</th>
              <th className="px-4 py-3 font-medium">Masked hint</th>
              <th className="px-4 py-3 font-medium">Added</th>
              <th className="px-4 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f1f5f9]">
            {keys.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-[#64748b]">
                  No upstream provider keys stored yet.
                </td>
              </tr>
            ) : (
              keys.map((k) => (
                <tr key={k.id}>
                  <td className="px-4 py-3 font-medium text-[#0f172a]">{k.provider}</td>
                  <td className="px-4 py-3 text-[#475569]">{k.label}</td>
                  <td className="px-4 py-3 font-mono text-[#0f172a]">{k.maskedHint}</td>
                  <td className="px-4 py-3 font-mono tabular-nums text-[#64748b]">
                    {formatUtcDate(k.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDelete(k.id)}
                      className="border border-[#e2e8f0] px-2.5 py-1 text-xs text-[#991b1b] hover:bg-[#fef2f2]"
                    >
                      Delete
                    </button>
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

export default function AdminProviderKeysPage() {
  return (
    <AdminShell
      title="Provider Keys"
      subtitle="Write-only secrets encrypted with AES-256-GCM; injected securely as X-Api-Key and Authorization headers for upstream providers like NewsAPI"
    >
      {({ csrfToken }) => <AdminProviderKeysContent csrfToken={csrfToken} />}
    </AdminShell>
  );
}
