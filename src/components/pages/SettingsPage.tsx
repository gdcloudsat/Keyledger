import React, { useEffect, useState } from 'react';
import { authFetch } from '../../lib/firebase.ts';
import type { SystemSetting } from '../../types.ts';

interface SettingsPageProps {
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const DEFAULT_SETTINGS = [
  { key: 'hmac_clock_skew_seconds', value: 300, category: 'security', description: 'Maximum allowed timestamp skew (seconds) for HMAC-signed requests.' },
  { key: 'rate_limit_per_minute', value: 60, category: 'security', description: 'Maximum REST API requests allowed per minute per API key or IP.' },
  { key: 'enforce_https_only', value: true, category: 'security', description: 'Require HTTPS-only production origin configuration.' },
  { key: 'default_grace_period_days', value: 7, category: 'licensing', description: 'Default grace period granted after expiration before hard block.' },
  { key: 'default_key_prefix', value: 'KLDG', category: 'licensing', description: 'Default prefix applied to newly generated license keys.' },
  { key: 'outage_fallback_hours', value: 72, category: 'reliability', description: 'Recommended temporary outage window for network errors on client apps.' },
];

export function SettingsPage({ onNotify }: SettingsPageProps) {
  const [settings, setSettings] = useState<SystemSetting[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/settings');
      const json = await res.json();
      const loaded: SystemSetting[] = json.success && json.data.length > 0
        ? json.data
        : DEFAULT_SETTINGS.map((s) => ({ ...s, updatedBy: 'default', updatedAt: new Date().toISOString() }));
      setSettings(loaded);
      const map: Record<string, string> = {};
      for (const s of loaded) {
        map[s.key] = typeof s.value === 'string' ? s.value : JSON.stringify(s.value);
      }
      setDrafts(map);
    } catch {
      onNotify('Failed to load system settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = settings.map((s) => {
        const raw = drafts[s.key] ?? '';
        let parsed: unknown = raw;
        if (raw === 'true') parsed = true;
        else if (raw === 'false') parsed = false;
        else if (/^-?\d+(\.\d+)?$/.test(raw.trim())) parsed = Number(raw.trim());
        return {
          key: s.key,
          value: parsed,
          category: s.category,
          description: s.description,
        };
      });
      const res = await authFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: payload }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Save failed');
      onNotify('System settings saved to PostgreSQL.', 'success');
      await loadSettings();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">System Settings</h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Global security, licensing policy, and reliability parameters stored in <span className="font-mono text-[#0F172A]">system_settings</span>.
        </p>
      </div>

      <form onSubmit={handleSave} className="rounded-lg border border-[#E2E8F0] bg-white">
        {loading ? (
          <div className="px-6 py-10 text-center text-sm text-[#64748B]">Loading settings...</div>
        ) : (
          <div className="divide-y divide-[#F1F5F9]">
            {settings.map((s) => (
              <div key={s.key} className="grid grid-cols-1 gap-4 px-6 py-4 md:grid-cols-3 md:items-center">
                <div className="md:col-span-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#0F172A]">{s.key}</span>
                    <span className="text-[#CBD5E1]">·</span>
                    <span className="text-xs capitalize text-[#64748B]">{s.category}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#64748B]">{s.description}</p>
                </div>
                <div>
                  <input
                    value={drafts[s.key] ?? ''}
                    onChange={(e) => setDrafts((d) => ({ ...d, [s.key]: e.target.value }))}
                    className="w-full rounded-md border border-[#CBD5E1] px-3 py-2 font-mono text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-end border-t border-[#E2E8F0] bg-[#F8FAFC] px-6 py-3.5">
          <button
            type="submit"
            disabled={saving || loading}
            className="rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
