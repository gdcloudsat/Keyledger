import React, { useEffect, useState } from 'react';
import { Check, Copy, Plus } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { copyText, formatDateTime, statusColorClass, statusLabel } from '../../lib/format.ts';
import { Modal } from '../ui/Modal.tsx';
import type { ApiCredential, Product } from '../../types.ts';

interface ApiCredentialsPageProps {
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const ALL_SCOPES = ['activate', 'verify', 'deactivate', 'details', 'renew', 'products'];

export function ApiCredentialsPage({ onNotify }: ApiCredentialsPageProps) {
  const [credentials, setCredentials] = useState<ApiCredential[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newSecretBanner, setNewSecretBanner] = useState<{ keyId: string; secret: string; name: string } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: '',
    productId: '',
    requireHmac: true,
    scopes: [...ALL_SCOPES],
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [cRes, pRes] = await Promise.all([
        authFetch('/api/admin/api-credentials'),
        authFetch('/api/admin/products'),
      ]);
      const [cJson, pJson] = await Promise.all([cRes.json(), pRes.json()]);
      if (cJson.success) setCredentials(cJson.data);
      if (pJson.success) setProducts(pJson.data);
    } catch {
      onNotify('Failed to load API credentials', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const toggleScope = (scope: string) => {
    setForm((f) => ({
      ...f,
      scopes: f.scopes.includes(scope)
        ? f.scopes.filter((s) => s !== scope)
        : [...f.scopes, scope],
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.scopes.length === 0) {
      onNotify('Select at least one API scope.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/api-credentials', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          productId: form.productId ? Number(form.productId) : null,
          requireHmac: form.requireHmac,
          scopes: form.scopes,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to create credential');
      setNewSecretBanner({
        keyId: json.data.keyId,
        secret: json.data.secret,
        name: json.data.name,
      });
      setShowCreate(false);
      setForm({ name: '', productId: '', requireHmac: true, scopes: [...ALL_SCOPES] });
      onNotify('API credential created. Copy the signing secret now.', 'success');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Creation failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = async (id: number, keyId: string) => {
    try {
      const res = await authFetch(`/api/admin/api-credentials/${id}/revoke`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Revoke failed');
      onNotify(`Revoked credential ${keyId}.`, 'success');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Revoke failed', 'error');
    }
  };

  const handleCopy = async (label: string, val: string) => {
    const ok = await copyText(val);
    if (ok) {
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1800);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">API Credentials</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Provision HMAC-SHA256 signing keys for external applications authenticating against <span className="font-mono text-[#0F172A]">/api/v1/*</span>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          New Credential
        </button>
      </div>

      {newSecretBanner && (
        <div className="rounded-lg border border-[#15803D]/30 bg-[#F0FDF4] p-5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#15803D]">Save your API signing secret ({newSecretBanner.name})</h2>
              <p className="text-xs text-[#166534]">For security, this plaintext secret is only displayed once after creation.</p>
            </div>
            <button
              type="button"
              onClick={() => setNewSecretBanner(null)}
              className="text-xs font-medium text-[#475569] hover:text-[#0F172A]"
            >
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex items-center justify-between gap-2 rounded border border-[#15803D]/20 bg-white px-3 py-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[#64748B]">X-API-Key</div>
                <div className="truncate font-mono text-xs text-[#0F172A]">{newSecretBanner.keyId}</div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('key', newSecretBanner.keyId)}
                className="p-1 text-[#475569] hover:text-[#0F172A]"
                aria-label="Copy API key ID"
              >
                {copiedField === 'key' ? <Check className="h-4 w-4 text-[#15803D]" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded border border-[#15803D]/20 bg-white px-3 py-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[#64748B]">HMAC Signing Secret</div>
                <div className="truncate font-mono text-xs text-[#0F172A]">{newSecretBanner.secret}</div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('secret', newSecretBanner.secret)}
                className="p-1 text-[#475569] hover:text-[#0F172A]"
                aria-label="Copy HMAC signing secret"
              >
                {copiedField === 'secret' ? <Check className="h-4 w-4 text-[#15803D]" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
        <table className="w-full min-w-[880px] text-left text-sm">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
              <th className="px-5 py-3">Name / Key ID</th>
              <th className="px-4 py-3">Scope Restriction</th>
              <th className="px-4 py-3">Auth Mode</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Used</th>
              <th className="px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {loading ? (
              <tr><td colSpan={6} className="px-5 py-10 text-center text-sm text-[#64748B]">Loading credentials...</td></tr>
            ) : credentials.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-12 text-center text-sm text-[#64748B]">
                  No API credentials created yet. Generate one to test signed REST API requests in the Playground.
                </td>
              </tr>
            ) : (
              credentials.map((cred) => (
                <tr key={cred.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[#0F172A]">{cred.name}</div>
                    <div className="flex items-center gap-2 font-mono text-xs text-[#64748B]">
                      <span>{cred.keyId}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(cred.keyId, cred.keyId)}
                        className="text-[#94A3B8] hover:text-[#0F172A]"
                        aria-label="Copy key ID"
                      >
                        {copiedField === cred.keyId ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3" />}
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#475569]">
                    <div>{cred.productName || 'All Products'}</div>
                    <div className="font-mono text-[11px] text-[#64748B]">{(cred.scopes || []).join(', ')}</div>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#0F172A]">
                    {cred.requireHmac ? 'HMAC-SHA256 + Nonce' : 'Bearer Secret'}
                  </td>
                  <td className={`px-4 py-3.5 text-xs ${statusColorClass(cred.status)}`}>
                    {statusLabel(cred.status)}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-[#64748B]">
                    {formatDateTime(cred.lastUsedAt)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {cred.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => handleRevoke(cred.id, cred.keyId)}
                        className="text-xs font-medium text-[#B91C1C] hover:underline whitespace-nowrap"
                      >
                        Revoke
                      </button>
                    ) : (
                      <span className="text-xs text-[#94A3B8]">Revoked</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={showCreate}
        title="Create API Credential"
        subtitle="Signing secrets are encrypted with AES-256-GCM at rest and hashed for verification."
        onClose={() => setShowCreate(false)}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#334155]">Credential Label</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Production Billing Service"
              className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#334155]">Product Scope (optional)</label>
            <select
              value={form.productId}
              onChange={(e) => setForm((f) => ({ ...f, productId: e.target.value }))}
              className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm"
            >
              <option value="">All Products</option>
              {products.map((p) => (
                <option key={p.id} value={String(p.id)}>{p.name} ({p.identifier})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#334155]">Allowed Endpoint Scopes</label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {ALL_SCOPES.map((s) => (
                <label key={s} className="flex items-center gap-2 text-xs text-[#334155]">
                  <input
                    type="checkbox"
                    checked={form.scopes.includes(s)}
                    onChange={() => toggleScope(s)}
                  />
                  <span className="font-mono">{s}</span>
                </label>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-[#334155]">
            <input
              type="checkbox"
              checked={form.requireHmac}
              onChange={(e) => setForm((f) => ({ ...f, requireHmac: e.target.checked }))}
            />
            Require HMAC-SHA256 request signing & replay protection
          </label>
          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-4">
            <button type="button" onClick={() => setShowCreate(false)} className="rounded-md border border-[#CBD5E1] px-4 py-2 text-sm font-medium text-[#0F172A]">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
              {saving ? 'Creating...' : 'Create Credential'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
