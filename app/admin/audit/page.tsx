'use client';

import { useEffect, useState } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { adminFetch } from '@/lib/admin-client';
import { formatUtcDate } from '@/lib/format';

interface AuditRow {
  id: string;
  actor: string;
  action: string;
  target: string;
  metadata: Record<string, string | number | boolean | null>;
  correlationId: string;
  createdAt: string;
}

function AdminAuditContent() {
  const [events, setEvents] = useState<AuditRow[]>([]);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    let active = true;
    adminFetch('/api/admin/audit?limit=150')
      .then((res) => res.json())
      .then((json: { data?: { events: AuditRow[] } }) => {
        if (active && json.data) setEvents(json.data.events);
      })
      .catch(() => {
        // Keep empty state on transient failure.
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = filter.trim()
    ? events.filter(
        (ev) =>
          ev.action.toLowerCase().includes(filter.toLowerCase()) ||
          ev.actor.toLowerCase().includes(filter.toLowerCase()) ||
          ev.target.toLowerCase().includes(filter.toLowerCase())
      )
    : events;

  return (
    <div className="space-y-4">
      <label className="block max-w-sm text-xs">
        <span className="sr-only">Filter audit events</span>
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by action, actor, or target..."
          className="w-full border border-[#cbd5e1] bg-white px-3 py-2 text-sm"
        />
      </label>

      <div className="overflow-x-auto border border-[#e2e8f0] bg-white">
        <table className="w-full min-w-[700px] text-left text-xs">
          <thead>
            <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]">
              <th className="px-4 py-3 font-medium">Timestamp (UTC)</th>
              <th className="px-4 py-3 font-medium">Action</th>
              <th className="px-4 py-3 font-medium">Actor</th>
              <th className="px-4 py-3 font-medium">Target</th>
              <th className="px-4 py-3 font-medium">Correlation ID</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f1f5f9]">
            {filtered.map((ev) => (
              <tr key={ev.id}>
                <td className="px-4 py-3 font-mono tabular-nums text-[#64748b]">
                  {formatUtcDate(ev.createdAt)}
                </td>
                <td className="px-4 py-3 font-mono font-medium text-[#0f172a]">{ev.action}</td>
                <td className="px-4 py-3 text-[#475569]">{ev.actor}</td>
                <td className="px-4 py-3 font-mono text-[#475569]">{ev.target}</td>
                <td className="px-4 py-3 font-mono text-[#64748b]">
                  {ev.correlationId.slice(0, 12)}…
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function AdminAuditPage() {
  return (
    <AdminShell
      title="Audit Log"
      subtitle="Immutable trail of administrative actions with correlation IDs (zero secrets or news payloads)"
    >
      {() => <AdminAuditContent />}
    </AdminShell>
  );
}
