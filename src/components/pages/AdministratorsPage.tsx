import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatDateTime } from '../../lib/format.ts';
import { Modal } from '../ui/Modal.tsx';
import type { AdminUser } from '../../types.ts';

interface AdministratorsPageProps {
  currentUser: AdminUser;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function AdministratorsPage({ currentUser, onNotify }: AdministratorsPageProps) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ email: '', name: '', role: 'admin' as 'super_admin' | 'admin' | 'support' });

  const isSuperAdmin = currentUser.role === 'super_admin';

  const loadUsers = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/users');
      const json = await res.json();
      if (json.success) setUsers(json.data);
    } catch {
      onNotify('Failed to load administrators', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/users', { method: 'POST', body: JSON.stringify(form) });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to add administrator');
      onNotify(`Pre-authorized ${form.email}.`, 'success');
      setShowInvite(false);
      setForm({ email: '', name: '', role: 'admin' });
      await loadUsers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invite failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRoleUpdate = async (id: number, role: string) => {
    try {
      const res = await authFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Role update failed');
      onNotify('Administrator role updated.', 'success');
      await loadUsers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleToggleActive = async (user: AdminUser) => {
    try {
      const res = await authFetch(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !user.active }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Update failed');
      onNotify(`${user.email} ${!user.active ? 'activated' : 'deactivated'}.`, 'success');
      await loadUsers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Administrators</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Role-based access control for super admins, administrators, and read-only support operators.
          </p>
        </div>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setShowInvite(true)}
            className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Administrator
          </button>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
              <th className="px-5 py-3">Administrator</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Sign In</th>
              <th className="px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {loading ? (
              <tr><td colSpan={5} className="px-5 py-10 text-center text-sm text-[#64748B]">Loading administrators...</td></tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[#0F172A]">{u.name || u.email}</div>
                    <div className="text-xs text-[#64748B]">{u.email}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    {isSuperAdmin && u.id !== currentUser.id ? (
                      <select
                        value={u.role}
                        onChange={(e) => handleRoleUpdate(u.id, e.target.value)}
                        className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-xs"
                      >
                        <option value="super_admin">Super Admin</option>
                        <option value="admin">Admin</option>
                        <option value="support">Support</option>
                      </select>
                    ) : (
                      <span className="text-xs capitalize text-[#0F172A]">{u.role.replace('_', ' ')}</span>
                    )}
                  </td>
                  <td className={`px-4 py-3.5 text-xs font-medium ${u.active ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
                    {u.active ? 'Active' : 'Disabled'}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-[#64748B]">
                    {formatDateTime(u.lastLoginAt)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {isSuperAdmin && u.id !== currentUser.id ? (
                      <button
                        type="button"
                        onClick={() => handleToggleActive(u)}
                        className={`text-xs font-medium hover:underline ${u.active ? 'text-[#B91C1C]' : 'text-[#15803D]'}`}
                      >
                        {u.active ? 'Disable' : 'Enable'}
                      </button>
                    ) : (
                      <span className="text-xs text-[#94A3B8]">{u.id === currentUser.id ? 'Current Session' : '—'}</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={showInvite} title="Pre-Authorize Administrator" onClose={() => setShowInvite(false)}>
        <form onSubmit={handleInvite} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#334155]">Full Name</label>
            <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#334155]">Google Account Email</label>
            <input required type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#334155]">Role</label>
            <select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as 'super_admin' | 'admin' | 'support' }))} className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm">
              <option value="admin">Admin — Manage products, customers, licenses, and API keys</option>
              <option value="support">Support — Read-only access to dashboards and logs</option>
              <option value="super_admin">Super Admin — Full access including administrators</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-4">
            <button type="button" onClick={() => setShowInvite(false)} className="rounded-md border border-[#CBD5E1] px-4 py-2 text-sm font-medium text-[#0F172A]">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
              {saving ? 'Adding...' : 'Pre-Authorize'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
