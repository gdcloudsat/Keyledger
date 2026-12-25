import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatDateTime, statusColorClass, statusLabel } from '../../lib/format.ts';
import type { LicenseActivation } from '../../types.ts';

interface ActivationsPageProps {
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function ActivationsPage({ onNotify }: ActivationsPageProps) {
  const [rows, setRows] = useState<LicenseActivation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'deactivated'>('all');

  const loadActivations = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const res = await authFetch(`/api/admin/activations?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to load activations');
      setRows(json.data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load activations', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadActivations, 150);
    return () => clearTimeout(timer);
  }, [search, statusFilter]);

  const handleDeactivate = async (id: number, domain: string) => {
    try {
      const res = await authFetch(`/api/admin/activations/${id}/deactivate`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to deactivate');
      onNotify(`Deactivated ${domain}.`, 'success');
      await loadActivations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Deactivation failed', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Domain Activations</h1>
        <p className="mt-1 text-sm text-[#64748B]">
          All normalized domain and installation bindings across issued licenses. Protocol, www prefixes, and trailing slashes are normalized automatically.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search domain, installation ID, email..."
            className="w-full rounded-md border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-sm focus:border-[#0284C7] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F1F5F9] p-1">
          {(['all', 'active', 'deactivated'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`rounded px-3 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === s
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
        <table className="w-full min-w-[960px] text-left text-sm">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
              <th className="px-5 py-3">Normalized Domain</th>
              <th className="px-4 py-3">Installation ID</th>
              <th className="px-4 py-3">License / Product</th>
              <th className="px-4 py-3">Environment</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Seen</th>
              <th className="px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center text-sm text-[#64748B]">Loading activations...</td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-12 text-center text-sm text-[#64748B]">
                  No domain activations registered yet.
                </td>
              </tr>
            ) : (
              rows.map((act) => (
                <tr key={act.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-5 py-3.5">
                    <div className="font-mono text-xs font-medium text-[#0F172A]">{act.domain}</div>
                    {act.rawDomain && act.rawDomain !== act.domain && (
                      <div className="text-[11px] text-[#94A3B8]">Input: {act.rawDomain}</div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-[#475569]">{act.installationId}</td>
                  <td className="px-4 py-3.5">
                    <div className="font-mono text-xs text-[#0F172A]">{act.maskedKey}</div>
                    <div className="text-[11px] text-[#64748B]">{act.productName} · {act.customerEmail}</div>
                  </td>
                  <td className="px-4 py-3.5 text-xs capitalize text-[#475569]">
                    {act.environment}{act.appVersion ? ` · v${act.appVersion}` : ''}
                  </td>
                  <td className={`px-4 py-3.5 text-xs ${statusColorClass(act.status)}`}>
                    {statusLabel(act.status)}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-[#64748B]">
                    {formatDateTime(act.lastSeenAt)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {act.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => handleDeactivate(act.id, act.domain)}
                        className="text-xs font-medium text-[#B91C1C] hover:underline whitespace-nowrap"
                      >
                        Deactivate
                      </button>
                    ) : (
                      <span className="text-xs text-[#94A3B8]">Released</span>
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
