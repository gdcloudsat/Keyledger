import React, { useEffect, useState } from 'react';
import { Check, Copy, Plus, Search } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { copyText, formatDate, formatDateTime, statusColorClass, statusLabel } from '../../lib/format.ts';
import { Modal } from '../ui/Modal.tsx';
import type { Customer, LicenseDetail, LicenseRow, Product } from '../../types.ts';

interface LicensesPageProps {
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function LicensesPage({ onNotify }: LicensesPageProps) {
  const [licenses, setLicenses] = useState<LicenseRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [issuedKeyBanner, setIssuedKeyBanner] = useState<{ key: string; product: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    productId: '',
    customerId: '',
    activationLimit: 3,
    durationDays: 365,
    lifetime: false,
    keyPrefix: 'KLDG',
    notes: '',
  });

  const [detail, setDetail] = useState<LicenseDetail | null>(null);
  const [renewDays, setRenewDays] = useState(365);
  const [manualDomain, setManualDomain] = useState('');
  const [manualInstallId, setManualInstallId] = useState('manual-admin-01');
  const [statusReason, setStatusReason] = useState('');

  const loadLookups = async () => {
    const [pRes, cRes] = await Promise.all([
      authFetch('/api/admin/products'),
      authFetch('/api/admin/customers'),
    ]);
    const [pJson, cJson] = await Promise.all([pRes.json(), cRes.json()]);
    if (pJson.success) setProducts(pJson.data);
    if (cJson.success) setCustomers(cJson.data);
  };

  const loadLicenses = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (productFilter) qs.set('productId', productFilter);
      const res = await authFetch(`/api/admin/licenses?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to load licenses');
      setLicenses(json.data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load licenses', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLookups();
  }, []);

  useEffect(() => {
    const timer = setTimeout(loadLicenses, 150);
    return () => clearTimeout(timer);
  }, [search, statusFilter, productFilter]);

  const openCreate = () => {
    setForm({
      productId: products[0] ? String(products[0].id) : '',
      customerId: customers[0] ? String(customers[0].id) : '',
      activationLimit: products[0]?.maxActivations ?? 3,
      durationDays: products[0]?.licenseDurationDays ?? 365,
      lifetime: false,
      keyPrefix: 'KLDG',
      notes: '',
    });
    setShowCreate(true);
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/licenses', {
        method: 'POST',
        body: JSON.stringify({
          productId: Number(form.productId),
          customerId: Number(form.customerId),
          activationLimit: Number(form.activationLimit),
          durationDays: Number(form.durationDays),
          lifetime: form.lifetime,
          keyPrefix: form.keyPrefix,
          notes: form.notes,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to issue license');
      setIssuedKeyBanner({ key: json.data.licenseKey, product: json.data.productName });
      setCopied(false);
      setShowCreate(false);
      onNotify('Cryptographic license key generated.', 'success');
      await loadLicenses();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to issue license', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await authFetch(`/api/admin/licenses/${id}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to load license');
      setDetail(json.data);
      setStatusReason('');
      setManualDomain('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load license detail', 'error');
    }
  };

  const handleStatusChange = async (newStatus: 'active' | 'inactive' | 'suspended' | 'revoked') => {
    if (!detail) return;
    try {
      const res = await authFetch(`/api/admin/licenses/${detail.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: newStatus, reason: statusReason }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Status update failed');
      onNotify(`License status updated to ${newStatus}.`, 'success');
      await openDetail(detail.id);
      await loadLicenses();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleRenew = async () => {
    if (!detail) return;
    try {
      const res = await authFetch(`/api/admin/licenses/${detail.id}/renew`, {
        method: 'POST',
        body: JSON.stringify({ durationDays: Number(renewDays), notes: 'Admin console renewal' }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Renewal failed');
      onNotify(`Renewed for ${renewDays} days.`, 'success');
      await openDetail(detail.id);
      await loadLicenses();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Renewal failed', 'error');
    }
  };

  const handleManualActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      const res = await authFetch(`/api/admin/licenses/${detail.id}/activations`, {
        method: 'POST',
        body: JSON.stringify({ domain: manualDomain, installationId: manualInstallId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Manual activation failed');
      onNotify('Domain bound successfully.', 'success');
      setManualDomain('');
      await openDetail(detail.id);
      await loadLicenses();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Activation failed', 'error');
    }
  };

  const handleDeactivateBinding = async (activationId: number) => {
    if (!detail) return;
    try {
      const res = await authFetch(`/api/admin/activations/${activationId}/deactivate`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Deactivation failed');
      onNotify('Domain binding deactivated.', 'success');
      await openDetail(detail.id);
      await loadLicenses();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Deactivation failed', 'error');
    }
  };

  const copyValue = async (val: string) => {
    const ok = await copyText(val);
    if (ok) {
      setCopied(true);
      onNotify('Copied to clipboard.', 'success');
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Licenses</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Generate cryptographically secure keys, manage lifecycle states, renewals, and domain bindings.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          disabled={products.length === 0 || customers.length === 0}
          className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          Issue License
        </button>
      </div>

      {issuedKeyBanner && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#15803D]/30 bg-[#F0FDF4] px-5 py-4">
          <div>
            <div className="text-xs font-medium text-[#15803D]">
              New license issued for {issuedKeyBanner.product}
            </div>
            <div className="mt-1 font-mono text-base font-semibold tracking-wide text-[#0F172A]">
              {issuedKeyBanner.key}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyValue(issuedKeyBanner.key)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#15803D]/40 bg-white px-3 py-1.5 text-xs font-medium text-[#15803D] hover:bg-[#F0FDF4]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Key'}
            </button>
            <button
              type="button"
              onClick={() => setIssuedKeyBanner(null)}
              className="px-2 py-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Search & filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search key suffix, customer, product..."
            className="w-full rounded-md border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-sm focus:border-[#0284C7] focus:outline-none"
          />
        </div>
        <select
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
        >
          <option value="">All Products</option>
          {products.map((p) => (
            <option key={p.id} value={String(p.id)}>{p.name}</option>
          ))}
        </select>
        <div className="flex items-center gap-1 overflow-x-auto rounded-md border border-[#E2E8F0] bg-[#F1F5F9] p-1">
          {['all', 'active', 'inactive', 'expired', 'suspended', 'revoked'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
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

      {/* Data table */}
      <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
              <th className="px-5 py-3">License Key</th>
              <th className="px-4 py-3">Product</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3 text-right">Activations</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Expires</th>
              <th className="px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center text-sm text-[#64748B]">Loading licenses...</td>
              </tr>
            ) : licenses.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-12 text-center text-sm text-[#64748B]">
                  No licenses match your current filters.
                </td>
              </tr>
            ) : (
              licenses.map((lic) => (
                <tr key={lic.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-5 py-3.5 font-mono text-xs font-medium text-[#0F172A]">
                    {lic.maskedKey}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="text-xs font-medium text-[#0F172A]">{lic.productName}</div>
                    <div className="font-mono text-[11px] text-[#64748B]">{lic.productIdentifier}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="text-xs font-medium text-[#0F172A]">{lic.customerName}</div>
                    <div className="text-[11px] text-[#64748B]">{lic.customerEmail}</div>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#0F172A]">
                    {lic.activationsUsed} / {lic.activationLimit}
                  </td>
                  <td className={`px-4 py-3.5 text-xs ${statusColorClass(lic.status)}`}>
                    {statusLabel(lic.status)}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-[#475569]">
                    {lic.expiresAt ? formatDate(lic.expiresAt) : 'Lifetime'}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => openDetail(lic.id)}
                      className="text-xs font-medium text-[#0284C7] hover:underline whitespace-nowrap"
                    >
                      Manage
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create License Modal */}
      <Modal
        open={showCreate}
        title="Issue New License"
        subtitle="Generates a cryptographically random key stored as a SHA-256 verification digest."
        onClose={() => setShowCreate(false)}
      >
        <form onSubmit={handleIssue} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#334155]">Product</label>
            <select
              required
              value={form.productId}
              onChange={(e) => {
                const pid = e.target.value;
                const found = products.find((p) => String(p.id) === pid);
                setForm((f) => ({
                  ...f,
                  productId: pid,
                  activationLimit: found?.maxActivations ?? f.activationLimit,
                  durationDays: found?.licenseDurationDays ?? f.durationDays,
                }));
              }}
              className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm"
            >
              {products.map((p) => (
                <option key={p.id} value={String(p.id)}>{p.name} ({p.identifier})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#334155]">Customer</label>
            <select
              required
              value={form.customerId}
              onChange={(e) => setForm((f) => ({ ...f, customerId: e.target.value }))}
              className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm"
            >
              {customers.map((c) => (
                <option key={c.id} value={String(c.id)}>{c.name} — {c.email}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155]">Key Prefix</label>
              <input
                value={form.keyPrefix}
                maxLength={6}
                onChange={(e) => setForm((f) => ({ ...f, keyPrefix: e.target.value.toUpperCase() }))}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Activation Limit</label>
              <input
                type="number"
                min={1}
                max={1000}
                value={form.activationLimit}
                onChange={(e) => setForm((f) => ({ ...f, activationLimit: Number(e.target.value) }))}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Duration (days)</label>
              <input
                type="number"
                min={1}
                disabled={form.lifetime}
                value={form.durationDays}
                onChange={(e) => setForm((f) => ({ ...f, durationDays: Number(e.target.value) }))}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-sm tabular-nums disabled:bg-[#F8FAFC]"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-[#334155]">
            <input
              type="checkbox"
              checked={form.lifetime}
              onChange={(e) => setForm((f) => ({ ...f, lifetime: e.target.checked }))}
            />
            Lifetime license (no expiration date)
          </label>
          <div>
            <label className="block text-xs font-medium text-[#334155]">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-4">
            <button type="button" onClick={() => setShowCreate(false)} className="rounded-md border border-[#CBD5E1] px-4 py-2 text-sm font-medium text-[#0F172A]">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
              {saving ? 'Generating...' : 'Generate License'}
            </button>
          </div>
        </form>
      </Modal>

      {/* License Detail Modal */}
      <Modal
        open={Boolean(detail)}
        title={detail ? detail.maskedKey : 'License Detail'}
        subtitle={detail ? `${detail.productName} · ${detail.customerName} (${detail.customerEmail})` : ''}
        onClose={() => setDetail(null)}
        size="xl"
      >
        {detail && (
          <div className="space-y-6">
            {/* Key & overview */}
            <div className="grid grid-cols-2 gap-4 border-b border-[#E2E8F0] pb-5 sm:grid-cols-4">
              <div>
                <div className="text-xs text-[#64748B]">Status</div>
                <div className={`mt-1 text-sm ${statusColorClass(detail.status)}`}>{statusLabel(detail.status)}</div>
              </div>
              <div>
                <div className="text-xs text-[#64748B]">Activations</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                  {detail.activations.filter((a) => a.status === 'active').length} / {detail.activationLimit}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#64748B]">Expires</div>
                <div className="mt-1 font-mono text-sm tabular-nums text-[#0F172A]">
                  {detail.expiresAt ? formatDate(detail.expiresAt) : 'Lifetime'}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#64748B]">Last Verified</div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#475569]">
                  {formatDateTime(detail.lastVerifiedAt)}
                </div>
              </div>
            </div>

            {detail.licenseKey && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
                <div>
                  <div className="text-xs text-[#64748B]">Full License Key</div>
                  <div className="font-mono text-sm font-semibold text-[#0F172A]">{detail.licenseKey}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue(detail.licenseKey!)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Key
                </button>
              </div>
            )}

            {/* Lifecycle controls & Renewal */}
            <div className="grid grid-cols-1 gap-6 border-b border-[#E2E8F0] pb-6 md:grid-cols-2">
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-[#0F172A]">Status Control</h3>
                <input
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Optional reason for audit log..."
                  className="w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => handleStatusChange('active')} className="rounded border border-[#15803D]/30 px-3 py-1.5 text-xs font-medium text-[#15803D] hover:bg-[#F0FDF4]">Set Active</button>
                  <button type="button" onClick={() => handleStatusChange('suspended')} className="rounded border border-[#B45309]/30 px-3 py-1.5 text-xs font-medium text-[#B45309] hover:bg-[#FFFBEB]">Suspend</button>
                  <button type="button" onClick={() => handleStatusChange('revoked')} className="rounded border border-[#B91C1C]/30 px-3 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]">Revoke</button>
                </div>
              </div>
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-[#0F172A]">Renew License</h3>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={renewDays}
                    onChange={(e) => setRenewDays(Number(e.target.value))}
                    className="w-28 rounded-md border border-[#CBD5E1] px-3 py-1.5 font-mono text-sm tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={detail.status === 'revoked'}
                    onClick={handleRenew}
                    className="rounded-md bg-[#0F172A] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#1E293B] disabled:opacity-50"
                  >
                    Extend Duration (Days)
                  </button>
                </div>
                <p className="text-xs text-[#64748B]">Adds days to the current expiry date or today if already expired.</p>
              </div>
            </div>

            {/* Domain activations */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#0F172A]">Registered Domain Activations</h3>
              </div>
              <form onSubmit={handleManualActivate} className="flex flex-wrap gap-2">
                <input
                  required
                  value={manualDomain}
                  onChange={(e) => setManualDomain(e.target.value)}
                  placeholder="https://www.customer-site.com/"
                  className="flex-1 min-w-[200px] rounded-md border border-[#CBD5E1] px-3 py-1.5 text-xs"
                />
                <input
                  required
                  value={manualInstallId}
                  onChange={(e) => setManualInstallId(e.target.value)}
                  placeholder="installation-id"
                  className="w-44 rounded-md border border-[#CBD5E1] px-3 py-1.5 font-mono text-xs"
                />
                <button type="submit" className="rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]">
                  Add Activation
                </button>
              </form>
              <div className="divide-y divide-[#F1F5F9] rounded-md border border-[#E2E8F0]">
                {detail.activations.length === 0 ? (
                  <p className="py-5 text-center text-xs text-[#64748B]">No domains bound to this license yet.</p>
                ) : (
                  detail.activations.map((act) => (
                    <div key={act.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
                      <div>
                        <div className="font-mono font-medium text-[#0F172A]">{act.domain}</div>
                        <div className="text-[#64748B]">
                          ID: {act.installationId} · {act.environment} · Last seen {formatDateTime(act.lastSeenAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={statusColorClass(act.status)}>{statusLabel(act.status)}</span>
                        {act.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => handleDeactivateBinding(act.id)}
                            className="font-medium text-[#B91C1C] hover:underline"
                          >
                            Deactivate
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Renewal history */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-[#0F172A]">Renewal History ({detail.renewals.length})</h3>
              <div className="divide-y divide-[#F1F5F9] rounded-md border border-[#E2E8F0]">
                {detail.renewals.length === 0 ? (
                  <p className="py-4 text-center text-xs text-[#64748B]">No renewals recorded.</p>
                ) : (
                  detail.renewals.map((r) => (
                    <div key={r.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                      <div>
                        <span className="font-medium text-[#0F172A]">+{r.durationDays} days</span>
                        <span className="mx-1.5 text-[#CBD5E1]">·</span>
                        <span className="text-[#64748B] capitalize">{r.source}</span>
                        {r.reference && <span className="ml-2 font-mono text-[#475569]">{r.reference}</span>}
                      </div>
                      <span className="font-mono tabular-nums text-[#475569]">New expiry {formatDate(r.newExpiresAt)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
