import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatDateTime, statusColorClass, statusLabel } from '../../lib/format.ts';
import type { AuditLog, VerificationLog } from '../../types.ts';

interface LogsPageProps {
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function LogsPage({ onNotify }: LogsPageProps) {
  const [tab, setTab] = useState<'api' | 'audit'>('api');
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [apiLogs, setApiLogs] = useState<VerificationLog[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  const loadLogs = async () => {
    setLoading(true);
    try {
      if (tab === 'api') {
        const qs = new URLSearchParams();
        if (search.trim()) qs.set('search', search.trim());
        if (resultFilter !== 'all') qs.set('result', resultFilter);
        const res = await authFetch(`/api/admin/verification-logs?${qs.toString()}`);
        const json = await res.json();
        if (json.success) setApiLogs(json.data);
      } else {
        const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
        const res = await authFetch(`/api/admin/audit-logs${qs}`);
        const json = await res.json();
        if (json.success) setAuditLogs(json.data);
      }
    } catch {
      onNotify('Failed to load logs', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadLogs, 150);
    return () => clearTimeout(timer);
  }, [tab, search, resultFilter]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Logs &amp; Audit Trail</h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Review REST API verification calls and immutable administrative actions persisted in PostgreSQL.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F1F5F9] p-1">
          <button
            type="button"
            onClick={() => setTab('api')}
            className={`rounded px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === 'api' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            API Verification Logs
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`rounded px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === 'audit' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            Administrative Audit Logs
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tab === 'api' ? 'Search domain, endpoint...' : 'Search actor, action...'}
              className="w-full rounded-md border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-xs focus:border-[#0284C7] focus:outline-none"
            />
          </div>
          {tab === 'api' && (
            <select
              value={resultFilter}
              onChange={(e) => setResultFilter(e.target.value as 'all' | 'success' | 'failed')}
              className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
            >
              <option value="all">All Outcomes</option>
              <option value="success">Successful</option>
              <option value="failed">Rejected / Failed</option>
            </select>
          )}
        </div>
      </div>

      {tab === 'api' ? (
        <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                <th className="px-5 py-3">Endpoint</th>
                <th className="px-4 py-3">Product / Domain</th>
                <th className="px-4 py-3">Outcome</th>
                <th className="px-4 py-3">Message</th>
                <th className="px-4 py-3 text-right">HTTP</th>
                <th className="px-4 py-3 text-right">Latency</th>
                <th className="px-5 py-3 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {loading ? (
                <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-[#64748B]">Loading logs...</td></tr>
              ) : apiLogs.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-12 text-center text-sm text-[#64748B]">No API requests logged yet.</td></tr>
              ) : (
                apiLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-5 py-3 font-mono text-xs text-[#0F172A]">
                      {l.method || 'POST'} {l.endpoint}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-mono text-[#0F172A]">{l.productIdentifier || '—'}</div>
                      <div className="text-[#64748B]">{l.domain || '—'}</div>
                    </td>
                    <td className={`px-4 py-3 text-xs ${statusColorClass(l.resultStatus)}`}>
                      {statusLabel(l.resultStatus)}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-xs text-[#475569]">{l.message}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#0F172A]">{l.httpStatus}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#64748B]">{l.latencyMs}ms</td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#64748B]">
                      {formatDateTime(l.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                <th className="px-5 py-3">Action</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-5 py-3 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {loading ? (
                <tr><td colSpan={5} className="px-5 py-10 text-center text-sm text-[#64748B]">Loading audit trail...</td></tr>
              ) : auditLogs.length === 0 ? (
                <tr><td colSpan={5} className="px-5 py-12 text-center text-sm text-[#64748B]">No administrative actions recorded yet.</td></tr>
              ) : (
                auditLogs.map((a) => (
                  <tr key={a.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-5 py-3 font-mono text-xs font-medium text-[#0F172A]">{a.action}</td>
                    <td className="px-4 py-3 text-xs text-[#475569]">{a.actorEmail}</td>
                    <td className="px-4 py-3 text-xs text-[#0F172A]">{a.description}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#64748B]">
                      {a.entityType}{a.entityId ? `#${a.entityId}` : ''}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#64748B]">
                      {formatDateTime(a.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
