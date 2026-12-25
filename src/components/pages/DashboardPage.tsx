import React, { useEffect, useState } from 'react';
import { ArrowRight, Plus, RefreshCw } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatDateTime, statusColorClass, statusLabel } from '../../lib/format.ts';
import type { DashboardData, NavSection } from '../../types.ts';

interface DashboardPageProps {
  onNavigate: (section: NavSection) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function DashboardPage({ onNavigate, onNotify }: DashboardPageProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootstrapping, setBootstrapping] = useState(false);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/dashboard');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to load dashboard');
      setData(json.data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load dashboard', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleBootstrap = async () => {
    setBootstrapping(true);
    try {
      const res = await authFetch('/api/admin/bootstrap-catalog', { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to initialize catalog');
      onNotify('Starter catalog initialized in PostgreSQL.', 'success');
      await loadDashboard();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Initialization failed', 'error');
    } finally {
      setBootstrapping(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-[#E2E8F0] bg-white" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-lg border border-[#E2E8F0] bg-white" />
      </div>
    );
  }

  const stats = data?.stats;
  const isEmpty = (stats?.totalProducts ?? 0) === 0 && (stats?.totalLicenses ?? 0) === 0;

  const metricItems = [
    { label: 'Total Products', value: stats?.totalProducts ?? 0, target: 'products' as NavSection },
    { label: 'Total Customers', value: stats?.totalCustomers ?? 0, target: 'customers' as NavSection },
    { label: 'Total Licenses', value: stats?.totalLicenses ?? 0, target: 'licenses' as NavSection },
    { label: 'Active Licenses', value: stats?.activeLicenses ?? 0, target: 'licenses' as NavSection, accent: 'text-[#15803D]' },
    { label: 'Expired Licenses', value: stats?.expiredLicenses ?? 0, target: 'licenses' as NavSection, accent: 'text-[#B91C1C]' },
    { label: 'Suspended Licenses', value: stats?.suspendedLicenses ?? 0, target: 'licenses' as NavSection, accent: 'text-[#B45309]' },
    { label: 'Revoked Licenses', value: stats?.revokedLicenses ?? 0, target: 'licenses' as NavSection, accent: 'text-[#B91C1C]' },
    { label: 'Active Activations', value: stats?.activeActivations ?? 0, target: 'activations' as NavSection },
  ];

  // Build clean 14-day SVG bar chart series
  const activity = data?.dailyActivity ?? [];
  const maxTotal = Math.max(1, ...activity.map((d) => d.total));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Platform Overview</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Real-time counts across products, issued licenses, domain bindings, and verification API requests.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('licenses')}
            className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1E293B] whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Issue License
          </button>
        </div>
      </div>

      {isEmpty && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#CBD5E1] bg-white p-6">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Database is ready for your catalog</h2>
            <p className="mt-1 text-sm text-[#64748B]">
              Populate starter products, versions, customers, licenses, and default system settings, or create your first product manually.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleBootstrap}
              disabled={bootstrapping}
              className="rounded-md bg-[#0284C7] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0369A1] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {bootstrapping ? 'Initializing...' : 'Populate Starter Catalog'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
            >
              Add Product
            </button>
          </div>
        </div>
      )}

      {/* 8-metric grid with hairline dividers */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#E2E8F0] lg:grid-cols-4">
        {metricItems.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onNavigate(item.target)}
            className="flex flex-col items-start justify-between bg-white px-5 py-4 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <span className="text-xs font-medium text-[#64748B]">{item.label}</span>
            <span className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${item.accent ?? 'text-[#0F172A]'}`}>
              {item.value.toLocaleString()}
            </span>
          </button>
        ))}
      </div>

      {/* Verification volume + Product breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-4 border-b border-[#E2E8F0] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">Verification Requests (Last 14 Days)</h2>
              <p className="text-xs text-[#64748B]">Successful verifications vs. total API calls recorded in database.</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[#64748B]">
              <span>Successful</span>
              <span aria-hidden="true">·</span>
              <span>Total</span>
            </div>
          </div>

          {activity.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-sm text-[#64748B]">
              No verification activity recorded yet. Test an endpoint in the API Playground.
            </div>
          ) : (
            <div className="mt-5 flex h-48 items-end gap-2 px-1">
              {activity.map((point) => {
                const totalHeight = Math.max(8, Math.round((point.total / maxTotal) * 100));
                const okHeight = point.total > 0 ? Math.round((point.successful / point.total) * totalHeight) : 0;
                return (
                  <div key={point.day} className="group flex flex-1 flex-col items-center gap-2">
                    <div className="relative flex h-36 w-full max-w-[36px] items-end justify-center overflow-hidden rounded-t bg-[#F1F5F9]">
                      <div
                        className="w-full rounded-t bg-[#CBD5E1] transition-opacity"
                        style={{ height: `${totalHeight}%` }}
                        title={`${point.day}: ${point.successful} successful / ${point.total} total`}
                      >
                        <div
                          className="absolute bottom-0 left-0 right-0 rounded-t bg-[#0284C7]"
                          style={{ height: `${okHeight}%` }}
                        />
                      </div>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-[#64748B]">
                      {point.day.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
            <h2 className="text-sm font-semibold text-[#0F172A]">Licenses by Product</h2>
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0284C7] hover:underline whitespace-nowrap shrink-0"
            >
              Manage
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {(data?.productBreakdown ?? []).length === 0 ? (
            <p className="py-10 text-center text-sm text-[#64748B]">No products configured.</p>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {(data?.productBreakdown ?? []).map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#0F172A]">{p.name}</div>
                    <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
                      <span className="font-mono">{p.identifier}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">v{p.currentVersion}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-sm font-semibold tabular-nums text-[#0F172A]">{p.licenseCount}</div>
                    <div className={`text-xs ${statusColorClass(p.status)}`}>{statusLabel(p.status)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent verification requests */}
      <div className="rounded-lg border border-[#E2E8F0] bg-white">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#0F172A]">Recent Verification Requests</h2>
          <button
            type="button"
            onClick={() => onNavigate('logs')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0284C7] hover:underline whitespace-nowrap shrink-0"
          >
            View All Logs
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                <th className="px-5 py-2.5">Endpoint</th>
                <th className="px-4 py-2.5">Product</th>
                <th className="px-4 py-2.5">Domain</th>
                <th className="px-4 py-2.5">Result</th>
                <th className="px-4 py-2.5 text-right">HTTP</th>
                <th className="px-4 py-2.5 text-right">Latency</th>
                <th className="px-5 py-2.5 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {(data?.recentVerifications ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-[#64748B]">
                    No REST API calls logged yet.
                  </td>
                </tr>
              ) : (
                (data?.recentVerifications ?? []).map((log) => (
                  <tr key={log.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-5 py-3 font-mono text-xs text-[#0F172A]">{log.endpoint}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#475569]">{log.productIdentifier || '—'}</td>
                    <td className="px-4 py-3 text-xs text-[#0F172A]">{log.domain || '—'}</td>
                    <td className={`px-4 py-3 text-xs ${statusColorClass(log.resultStatus)}`}>
                      {statusLabel(log.resultStatus)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#475569]">{log.httpStatus}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#64748B]">{log.latencyMs}ms</td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#64748B]">
                      {formatDateTime(log.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
