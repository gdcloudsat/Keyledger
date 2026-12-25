import React, { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatDate, statusColorClass, statusLabel } from '../../lib/format.ts';
import { Modal } from '../ui/Modal.tsx';
import type { Customer, CustomerProfile } from '../../types.ts';

interface CustomersPageProps {
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function CustomersPage({ onNotify }: CustomersPageProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    email: '',
    company: '',
    phone: '',
    country: '',
    status: 'active' as 'active' | 'inactive',
    notes: '',
  });

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await authFetch(`/api/admin/customers${qs}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to load customers');
      setCustomers(json.data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load customers', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadCustomers, 150);
    return () => clearTimeout(timer);
  }, [search]);

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', email: '', company: '', phone: '', country: '', status: 'active', notes: '' });
    setShowCreate(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setForm({
      name: c.name,
      email: c.email,
      company: c.company,
      phone: c.phone,
      country: c.country,
      status: c.status,
      notes: c.notes,
    });
    setShowCreate(true);
  };

  const openProfile = async (c: Customer) => {
    try {
      const res = await authFetch(`/api/admin/customers/${c.id}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to load profile');
      setProfile(json.data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load customer profile', 'error');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const url = editing ? `/api/admin/customers/${editing.id}` : '/api/admin/customers';
      const method = editing ? 'PATCH' : 'POST';
      const res = await authFetch(url, { method, body: JSON.stringify(form) });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to save customer');
      onNotify(editing ? 'Customer updated.' : 'Customer registered.', 'success');
      setShowCreate(false);
      await loadCustomers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Customers</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Directory of registered license holders, contact records, and associated software licenses.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Customer
        </button>
      </div>

      <div className="relative w-full max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, or company..."
          className="w-full rounded-md border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-sm focus:border-[#0284C7] focus:outline-none"
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
        <table className="w-full min-w-[780px] text-left text-sm">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
              <th className="px-5 py-3">Customer</th>
              <th className="px-4 py-3">Company</th>
              <th className="px-4 py-3">Country</th>
              <th className="px-4 py-3 text-right">Licenses</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center text-sm text-[#64748B]">Loading customers...</td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-12 text-center text-sm text-[#64748B]">
                  No customers found. Register a customer before issuing licenses.
                </td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr key={c.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[#0F172A]">{c.name}</div>
                    <div className="text-xs text-[#64748B]">{c.email}</div>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#475569]">{c.company || '—'}</td>
                  <td className="px-4 py-3.5 text-xs text-[#475569]">{c.country || '—'}</td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs font-medium tabular-nums text-[#0F172A]">{c.licenseCount}</td>
                  <td className={`px-4 py-3.5 text-xs ${statusColorClass(c.status)}`}>{statusLabel(c.status)}</td>
                  <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-[#64748B]">{formatDate(c.createdAt)}</td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-3 text-xs font-medium">
                      <button type="button" onClick={() => openProfile(c)} className="text-[#0284C7] hover:underline">
                        Profile
                      </button>
                      <button type="button" onClick={() => openEdit(c)} className="text-[#475569] hover:text-[#0F172A] hover:underline">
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

      <Modal
        open={showCreate}
        title={editing ? `Edit ${editing.name}` : 'Register Customer'}
        onClose={() => setShowCreate(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155]">Full Name</label>
              <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Email Address</label>
              <input required type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155]">Company</label>
              <input value={form.company} onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Country</label>
              <input value={form.country} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155]">Phone</label>
              <input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Status</label>
              <select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as 'active' | 'inactive' }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm">
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#334155]">Notes</label>
            <textarea rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-4">
            <button type="button" onClick={() => setShowCreate(false)} className="rounded-md border border-[#CBD5E1] px-4 py-2 text-sm font-medium text-[#0F172A]">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Register Customer'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(profile)}
        title={profile?.name || 'Customer Profile'}
        subtitle={profile ? `${profile.email}${profile.company ? ` · ${profile.company}` : ''}` : ''}
        onClose={() => setProfile(null)}
        size="lg"
      >
        {profile && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-4 border-b border-[#E2E8F0] pb-4 text-xs">
              <div>
                <div className="text-[#64748B]">Phone</div>
                <div className="mt-1 font-medium text-[#0F172A]">{profile.phone || '—'}</div>
              </div>
              <div>
                <div className="text-[#64748B]">Country</div>
                <div className="mt-1 font-medium text-[#0F172A]">{profile.country || '—'}</div>
              </div>
              <div>
                <div className="text-[#64748B]">Account Status</div>
                <div className={`mt-1 ${statusColorClass(profile.status)}`}>{statusLabel(profile.status)}</div>
              </div>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A]">Purchased Licenses ({profile.licenses.length})</h3>
              <div className="mt-2 divide-y divide-[#F1F5F9] rounded-md border border-[#E2E8F0]">
                {profile.licenses.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[#64748B]">No licenses assigned to this customer.</p>
                ) : (
                  profile.licenses.map((l) => (
                    <div key={l.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                      <div>
                        <div className="font-mono text-xs font-medium text-[#0F172A]">{l.maskedKey}</div>
                        <div className="text-xs text-[#64748B]">{l.productName} · Limit {l.activationLimit}</div>
                      </div>
                      <div className="text-right">
                        <div className={`text-xs ${statusColorClass(l.status)}`}>{statusLabel(l.status)}</div>
                        <div className="font-mono text-xs tabular-nums text-[#64748B]">
                          {l.expiresAt ? formatDate(l.expiresAt) : 'Lifetime'}
                        </div>
                      </div>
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
