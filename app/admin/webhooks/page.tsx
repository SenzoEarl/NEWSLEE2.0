'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { DestructiveDialog } from '@/components/DestructiveDialog';
import { adminFetch } from '@/lib/admin-client';
import { formatUtcDate } from '@/lib/format';

interface WebhookEndpoint {
  id: string;
  name: string;
  url: string;
  events: string[];
  maskedSecretHint: string;
  enabled: boolean;
}

interface DeliveryRow {
  id: string;
  endpointName: string;
  event: string;
  status: string;
  statusCode: number;
  latencyMs: number;
  payloadHash: string;
  deliveredAt: string;
}

function AdminWebhooksContent({ csrfToken }: { csrfToken: string }) {
  const [endpoints, setEndpoints] = useState<WebhookEndpoint[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [shownSecret, setShownSecret] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await adminFetch('/api/admin/webhooks');
    const json = (await res.json()) as {
      data?: { endpoints: WebhookEndpoint[]; deliveries: DeliveryRow[] };
    };
    if (json.data) {
      setEndpoints(json.data.endpoints);
      setDeliveries(json.data.deliveries);
    }
  }, []);

  useEffect(() => {
    let active = true;
    adminFetch('/api/admin/webhooks')
      .then((res) => res.json())
      .then((json: { data?: { endpoints: WebhookEndpoint[]; deliveries: DeliveryRow[] } }) => {
        if (active && json.data) {
          setEndpoints(json.data.endpoints);
          setDeliveries(json.data.deliveries);
        }
      })
      .catch(() => {
        if (active) setError('Unable to load webhooks.');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setShownSecret(null);
    const res = await adminFetch(
      '/api/admin/webhooks',
      {
        method: 'POST',
        body: JSON.stringify({
          name,
          url,
          events: ['news.batch', 'source.degraded'],
          enabled: true,
        }),
      },
      csrfToken
    );
    const json = (await res.json()) as {
      data?: { signingSecret: string };
      error?: { message: string };
    };
    if (!res.ok || !json.data) {
      setError(json.error?.message ?? 'Failed to register webhook.');
      return;
    }
    setName('');
    setUrl('');
    setShownSecret(json.data.signingSecret);
    setNotice('Webhook endpoint registered. Copy the signing secret once.');
    await load();
  };

  const patchWebhook = async (
    id: string,
    body: Record<string, unknown>,
    successMsg: string
  ) => {
    setError(null);
    setNotice(null);
    const res = await adminFetch(
      `/api/admin/webhooks/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
      csrfToken
    );
    const json = (await res.json()) as { data?: { rotatedSecret?: string | null }; error?: { message: string } };
    if (!res.ok) {
      setError(json.error?.message ?? 'Webhook update failed.');
      return;
    }
    if (json.data?.rotatedSecret) setShownSecret(json.data.rotatedSecret);
    setNotice(successMsg);
    await load();
  };

  const deleteWebhook = async (
    ep: WebhookEndpoint,
    payload: { confirmation: string; auditNote: string }
  ) => {
    const res = await adminFetch(
      `/api/admin/webhooks/${ep.id}`,
      {
        method: 'DELETE',
        body: JSON.stringify(payload),
      },
      csrfToken
    );
    if (!res.ok) throw new Error('Delete failed.');
    setNotice(`Deleted webhook "${ep.name}".`);
    await load();
  };

  return (
    <div className="space-y-6">
      {notice && <div className="border border-[#86efac] bg-[#f0fdf4] px-4 py-3 text-xs text-[#166534]">{notice}</div>}
      {error && <div role="alert" className="border border-[#fca5a5] bg-[#fef2f2] px-4 py-3 text-xs text-[#991b1b]">{error}</div>}

      {shownSecret && (
        <div className="border border-[#1e3a8a]/40 bg-[#eff6ff] p-4 space-y-1.5">
          <p className="text-xs font-semibold text-[#1e3a8a]">Signing secret (shown once):</p>
          <code className="block overflow-x-auto border border-[#bfdbfe] bg-white px-3 py-2 font-mono text-xs">
            {shownSecret}
          </code>
        </div>
      )}

      <form
        onSubmit={(e) => void handleCreate(e)}
        className="border border-[#e2e8f0] bg-white p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-[#0f172a]">Register signed webhook endpoint</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="text-xs">
            <span className="mb-1 block font-medium text-[#334155]">Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Market Analyzer Hook"
              className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs sm:col-span-2">
            <span className="mb-1 block font-medium text-[#334155]">HTTPS Endpoint URL</span>
            <input
              required
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://sibling.example.org/webhooks/newslee"
              className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
            />
          </label>
        </div>
        <button
          type="submit"
          className="bg-[#0f172a] px-4 py-2 text-xs font-medium text-white hover:bg-[#1e3a8a]"
        >
          Register endpoint
        </button>
      </form>

      <div className="divide-y divide-[#e2e8f0] border border-[#e2e8f0] bg-white">
        {endpoints.length === 0 ? (
          <p className="p-8 text-center text-xs text-[#64748b]">No webhook endpoints configured yet.</p>
        ) : (
          endpoints.map((ep) => (
            <div key={ep.id} className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-[#0f172a]">{ep.name}</p>
                  <p className="font-mono text-xs text-[#64748b]">
                    {ep.url} · secret {ep.maskedSecretHint}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void patchWebhook(ep.id, { sendTest: true }, 'Signed test event dispatched.')
                    }
                    className="border border-[#cbd5e1] px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9]"
                  >
                    Send test
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void patchWebhook(ep.id, { rotateSecret: true }, 'Signing secret rotated.')
                    }
                    className="border border-[#cbd5e1] px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9]"
                  >
                    Rotate secret
                  </button>
                </div>
              </div>
              <DestructiveDialog
                buttonLabel="Delete endpoint"
                targetName={ep.name}
                description={`Deleting "${ep.name}" halts signed event delivery to this URL.`}
                onConfirm={(payload) => deleteWebhook(ep, payload)}
              />
            </div>
          ))
        )}
      </div>

      <section className="border border-[#e2e8f0] bg-white">
        <div className="border-b border-[#e2e8f0] px-4 py-3">
          <h2 className="text-sm font-semibold text-[#0f172a]">Delivery Log (Hash Only)</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]">
                <th className="px-4 py-2.5 font-medium">Endpoint</th>
                <th className="px-4 py-2.5 font-medium">Event</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Payload SHA-256</th>
                <th className="px-4 py-2.5 text-right font-medium">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9]">
              {deliveries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#64748b]">
                    No deliveries recorded yet.
                  </td>
                </tr>
              ) : (
                deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-2.5 font-medium text-[#0f172a]">{d.endpointName}</td>
                    <td className="px-4 py-2.5 font-mono text-[#475569]">{d.event}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-[#0f172a]">
                      {d.status} ({d.statusCode})
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#64748b]">
                      {d.payloadHash.slice(0, 16)}…
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#64748b]">
                      {formatUtcDate(d.deliveredAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function AdminWebhooksPage() {
  return (
    <AdminShell
      title="Webhooks"
      subtitle="HMAC-SHA256 signed push endpoints; delivery logs record payload SHA-256 hash only"
    >
      {({ csrfToken }) => <AdminWebhooksContent csrfToken={csrfToken} />}
    </AdminShell>
  );
}
