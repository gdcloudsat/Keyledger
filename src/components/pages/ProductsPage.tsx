import React, { useEffect, useState } from 'react';
import { Plus, Search, Tag } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatDate, statusColorClass, statusLabel } from '../../lib/format.ts';
import { Modal } from '../ui/Modal.tsx';
import type { Product, ProductVersion } from '../../types.ts';

interface ProductsPageProps {
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function ProductsPage({ onNotify }: ProductsPageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState({
    name: '',
    identifier: '',
    description: '',
    currentVersion: '1.0.0',
    status: 'active' as 'active' | 'inactive',
    maxActivations: 3,
    licenseDurationDays: 365,
    gracePeriodDays: 7,
    requireHmac: true,
  });
  const [saving, setSaving] = useState(false);

  const [versionProduct, setVersionProduct] = useState<Product | null>(null);
  const [versions, setVersions] = useState<ProductVersion[]>([]);
  const [newVersion, setNewVersion] = useState({
    version: '',
    releaseChannel: 'stable' as 'stable' | 'beta' | 'lts',
    releaseNotes: '',
    setAsCurrent: true,
  });

  const loadProducts = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const res = await authFetch(`/api/admin/products?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to load products');
      setProducts(json.data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load products', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadProducts, 150);
    return () => clearTimeout(timer);
  }, [search, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      identifier: '',
      description: '',
      currentVersion: '1.0.0',
      status: 'active',
      maxActivations: 3,
      licenseDurationDays: 365,
      gracePeriodDays: 7,
      requireHmac: true,
    });
    setShowCreate(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      name: p.name,
      identifier: p.identifier,
      description: p.description,
      currentVersion: p.currentVersion,
      status: p.status,
      maxActivations: p.maxActivations,
      licenseDurationDays: p.licenseDurationDays,
      gracePeriodDays: p.gracePeriodDays,
      requireHmac: p.requireHmac,
    });
    setShowCreate(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const url = editing ? `/api/admin/products/${editing.id}` : '/api/admin/products';
      const method = editing ? 'PATCH' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to save product');
      onNotify(editing ? 'Product updated.' : 'Product created.', 'success');
      setShowCreate(false);
      await loadProducts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openVersions = async (p: Product) => {
    setVersionProduct(p);
    setNewVersion({ version: '', releaseChannel: 'stable', releaseNotes: '', setAsCurrent: true });
    try {
      const res = await authFetch(`/api/admin/products/${p.id}/versions`);
      const json = await res.json();
      if (json.success) setVersions(json.data);
    } catch {
      onNotify('Failed to load product versions', 'error');
    }
  };

  const handleAddVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!versionProduct) return;
    try {
      const res = await authFetch(`/api/admin/products/${versionProduct.id}/versions`, {
        method: 'POST',
        body: JSON.stringify(newVersion),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to publish version');
      onNotify(`Version ${newVersion.version} published.`, 'success');
      setNewVersion({ version: '', releaseChannel: 'stable', releaseNotes: '', setAsCurrent: true });
      await openVersions(versionProduct);
      await loadProducts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Publish failed', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Products</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Configure software products, unique identifiers, version releases, and default licensing policies.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          New Product
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or identifier..."
            className="w-full rounded-md border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
          />
        </div>
        <div className="flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F1F5F9] p-1">
          {(['all', 'active', 'inactive'] as const).map((s) => (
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

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
              <th className="px-5 py-3">Product</th>
              <th className="px-4 py-3">Identifier</th>
              <th className="px-4 py-3">Version</th>
              <th className="px-4 py-3 text-right">Max Seats</th>
              <th className="px-4 py-3 text-right">Duration</th>
              <th className="px-4 py-3 text-right">Licenses</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-5 py-10 text-center text-sm text-[#64748B]">Loading products...</td>
              </tr>
            ) : products.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-5 py-12 text-center text-sm text-[#64748B]">
                  No products found. Create your first software product to begin issuing licenses.
                </td>
              </tr>
            ) : (
              products.map((p) => (
                <tr key={p.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[#0F172A]">{p.name}</div>
                    <div className="max-w-xs truncate text-xs text-[#64748B]">{p.description || '—'}</div>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-[#475569]">{p.identifier}</td>
                  <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-[#0F172A]">v{p.currentVersion}</td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#0F172A]">{p.maxActivations}</td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#475569]">{p.licenseDurationDays}d</td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs font-medium tabular-nums text-[#0F172A]">{p.licenseCount}</td>
                  <td className={`px-4 py-3.5 text-xs ${statusColorClass(p.status)}`}>{statusLabel(p.status)}</td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-3 text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => openVersions(p)}
                        className="inline-flex items-center gap-1 text-[#0284C7] hover:underline whitespace-nowrap"
                      >
                        <Tag className="h-3 w-3" />
                        Versions
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="text-[#475569] hover:text-[#0F172A] hover:underline whitespace-nowrap"
                      >
                        Edit
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={showCreate}
        title={editing ? `Edit ${editing.name}` : 'Create Software Product'}
        subtitle="Define the product identifier used across all REST API verification calls."
        onClose={() => setShowCreate(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#334155]">Product Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => {
                const name = e.target.value;
                setForm((f) => ({
                  ...f,
                  name,
                  identifier: editing
                    ? f.identifier
                    : name
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-|-$/g, ''),
                }));
              }}
              placeholder="LedgerFlow ERP"
              className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0284C7] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155]">Product Identifier</label>
              <input
                required
                disabled={Boolean(editing)}
                value={form.identifier}
                onChange={(e) => setForm((f) => ({ ...f, identifier: e.target.value.toLowerCase() }))}
                placeholder="ledgerflow-erp"
                className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-sm disabled:bg-[#F8FAFC] disabled:text-[#64748B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Current Version</label>
              <input
                required
                value={form.currentVersion}
                onChange={(e) => setForm((f) => ({ ...f, currentVersion: e.target.value }))}
                placeholder="1.0.0"
                className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#334155]">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155]">Max Activations</label>
              <input
                type="number"
                min={1}
                max={1000}
                value={form.maxActivations}
                onChange={(e) => setForm((f) => ({ ...f, maxActivations: Number(e.target.value) }))}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Duration (days)</label>
              <input
                type="number"
                min={1}
                max={36500}
                value={form.licenseDurationDays}
                onChange={(e) => setForm((f) => ({ ...f, licenseDurationDays: Number(e.target.value) }))}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Grace Period (days)</label>
              <input
                type="number"
                min={0}
                max={90}
                value={form.gracePeriodDays}
                onChange={(e) => setForm((f) => ({ ...f, gracePeriodDays: Number(e.target.value) }))}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155]">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as 'active' | 'inactive' }))}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <label className="mt-6 flex items-center gap-2 text-sm text-[#334155]">
              <input
                type="checkbox"
                checked={form.requireHmac}
                onChange={(e) => setForm((f) => ({ ...f, requireHmac: e.target.checked }))}
                className="rounded border-[#CBD5E1]"
              />
              Enforce HMAC signing
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-4">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-md border border-[#CBD5E1] px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Product'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Versions Modal */}
      <Modal
        open={Boolean(versionProduct)}
        title={versionProduct ? `${versionProduct.name} Releases` : 'Releases'}
        subtitle="Manage semantic release history served by GET /api/v1/products/{identifier}."
        onClose={() => setVersionProduct(null)}
        size="lg"
      >
        <form onSubmit={handleAddVersion} className="space-y-3 border-b border-[#E2E8F0] pb-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              required
              placeholder="e.g. 3.5.0"
              value={newVersion.version}
              onChange={(e) => setNewVersion((v) => ({ ...v, version: e.target.value }))}
              className="rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-sm"
            />
            <select
              value={newVersion.releaseChannel}
              onChange={(e) => setNewVersion((v) => ({ ...v, releaseChannel: e.target.value as 'stable' | 'beta' | 'lts' }))}
              className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm"
            >
              <option value="stable">Stable</option>
              <option value="lts">LTS</option>
              <option value="beta">Beta</option>
            </select>
            <button
              type="submit"
              className="rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B]"
            >
              Publish Release
            </button>
          </div>
          <input
            placeholder="Release notes summary..."
            value={newVersion.releaseNotes}
            onChange={(e) => setNewVersion((v) => ({ ...v, releaseNotes: e.target.value }))}
            className="w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm"
          />
          <label className="flex items-center gap-2 text-xs text-[#475569]">
            <input
              type="checkbox"
              checked={newVersion.setAsCurrent}
              onChange={(e) => setNewVersion((v) => ({ ...v, setAsCurrent: e.target.checked }))}
            />
            Promote as current product version
          </label>
        </form>

        <div className="mt-4 divide-y divide-[#F1F5F9]">
          {versions.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#64748B]">No releases published yet.</p>
          ) : (
            versions.map((v) => (
              <div key={v.id} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-mono font-semibold text-[#0F172A]">v{v.version}</span>
                    <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                    <span className={`text-xs capitalize ${statusColorClass(v.releaseChannel)}`}>{v.releaseChannel}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#64748B]">{v.releaseNotes || 'No release notes provided.'}</p>
                </div>
                <span className="font-mono text-xs tabular-nums text-[#64748B] shrink-0">
                  {formatDate(v.releasedAt)}
                </span>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
