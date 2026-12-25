import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Activity,
  BookOpen,
  FileKey2,
  Globe,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShieldCheck,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import type { AdminUser, NavSection } from './types.ts';
import { DashboardPage } from './components/pages/DashboardPage.tsx';
import { ProductsPage } from './components/pages/ProductsPage.tsx';
import { CustomersPage } from './components/pages/CustomersPage.tsx';
import { LicensesPage } from './components/pages/LicensesPage.tsx';
import { ActivationsPage } from './components/pages/ActivationsPage.tsx';
import { ApiCredentialsPage } from './components/pages/ApiCredentialsPage.tsx';
import { PlaygroundPage } from './components/pages/PlaygroundPage.tsx';
import { LogsPage } from './components/pages/LogsPage.tsx';
import { AdministratorsPage } from './components/pages/AdministratorsPage.tsx';
import { SettingsPage } from './components/pages/SettingsPage.tsx';
import { DocsPage } from './components/pages/DocsPage.tsx';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Platform' },
  { id: 'products', label: 'Products', icon: Package, group: 'Platform' },
  { id: 'licenses', label: 'Licenses', icon: FileKey2, group: 'Platform' },
  { id: 'customers', label: 'Customers', icon: Users, group: 'Platform' },
  { id: 'activations', label: 'Activations', icon: Globe, group: 'Platform' },
  { id: 'credentials', label: 'API Credentials', icon: KeyRound, group: 'Security & API' },
  { id: 'playground', label: 'API Playground', icon: Terminal, group: 'Security & API' },
  { id: 'docs', label: 'API Docs', icon: BookOpen, group: 'Security & API' },
  { id: 'logs', label: 'Logs & Audit', icon: Activity, group: 'Governance' },
  { id: 'administrators', label: 'Administrators', icon: ShieldCheck, group: 'Governance' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'Governance' },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [section, setSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const notify = (message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((current) => (current?.message === message ? null : current));
    }, 3500);
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setAdminUser(null);
        setAuthReady(true);
        return;
      }
      try {
        const res = await authFetch('/api/admin/me');
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.message || 'Unable to verify administrator session.');
        }
        setAdminUser(json.data);
        setAuthError(null);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Sign-in verification failed.');
        setAdminUser(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsubscribe();
  }, []);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setAdminUser(null);
    setSection('dashboard');
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === section) ?? NAV_ITEMS[0];

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-sm text-[#64748B]">
        Loading Keyledger Console...
      </div>
    );
  }

  if (!adminUser) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
        {/* Clean 3-zone top bar */}
        <header className="flex items-center justify-between gap-8 border-b border-[#E2E8F0] bg-white px-6 py-4 lg:px-10">
          <span className="font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0">
            Keyledger
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#64748B]">
            <span className="whitespace-nowrap shrink-0">Product Catalog</span>
            <span className="whitespace-nowrap shrink-0">Domain Binding</span>
            <span className="whitespace-nowrap shrink-0">HMAC REST API</span>
            <span className="whitespace-nowrap shrink-0">Audit Trail</span>
          </nav>
          <button
            type="button"
            onClick={handleSignIn}
            disabled={signingIn}
            className="rounded-md bg-[#0F172A] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E293B] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {signingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </header>

        <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-12 lg:px-10">
          <div className="grid w-full grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-7">
              <div className="text-xs font-medium text-[#0284C7]">
                Centralized Software Licensing Server
              </div>
              <h1 className="mt-3 max-w-xl font-display text-4xl font-semibold tracking-tight text-[#0F172A] sm:text-[44px] sm:leading-[1.12]">
                Independent licensing and activation control for your software products.
              </h1>
              <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-[#475569]">
                Issue cryptographically secure license keys, bind normalized customer domains, verify requests with HMAC-SHA256 signatures and nonce replay protection, and audit every API decision from one console.
              </p>

              {authError && (
                <div className="mt-5 max-w-md rounded-md border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
                  {authError}
                </div>
              )}

              <div className="mt-7 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E293B] disabled:opacity-60"
                >
                  {signingIn ? 'Signing in...' : 'Sign In with Google'}
                </button>
                <span className="text-xs text-[#64748B]">
                  First authenticated account becomes Super Admin
                </span>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[#E2E8F0] bg-white p-6 lg:col-span-5">
              <div>
                <div className="text-xs font-medium text-[#64748B]">REST API Architecture</div>
                <div className="mt-3 space-y-2.5 font-mono text-xs text-[#0F172A]">
                  <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-2">
                    <span className="text-[#0284C7]">POST</span>
                    <span>/api/v1/licenses/activate</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-2">
                    <span className="text-[#0284C7]">POST</span>
                    <span>/api/v1/licenses/verify</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-2">
                    <span className="text-[#0284C7]">POST</span>
                    <span>/api/v1/licenses/deactivate</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-2">
                    <span className="text-[#0284C7]">POST</span>
                    <span>/api/v1/licenses/details</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-2">
                    <span className="text-[#0284C7]">POST</span>
                    <span>/api/v1/licenses/renew</span>
                  </div>
                  <div className="flex items-center justify-between pb-1">
                    <span className="text-[#15803D]">GET</span>
                    <span>/api/v1/products/:identifier</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#E2E8F0] pt-5 text-xs">
                <div>
                  <div className="font-semibold text-[#0F172A]">Request Signing</div>
                  <div className="mt-0.5 text-[#64748B]">HMAC-SHA256 with ±300s clock skew and nonce replay table</div>
                </div>
                <div>
                  <div className="font-semibold text-[#0F172A]">Live Database</div>
                  <div className="mt-0.5 text-[#64748B]">PostgreSQL transactions with zero stale license caches</div>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const groups = ['Platform', 'Security & API', 'Governance'];

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Mobile sidebar backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-[#E2E8F0] bg-white transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#E2E8F0] px-5">
          <button
            type="button"
            onClick={() => {
              setSection('dashboard');
              setMobileMenuOpen(false);
            }}
            className="font-display text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap"
          >
            Keyledger
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
            className="rounded p-1 text-[#64748B] hover:bg-[#F1F5F9] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {groups.map((group) => (
            <div key={group}>
              <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#94A3B8]">{group}</div>
              <div className="space-y-0.5">
                {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSection(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#F1F5F9] text-[#0F172A]'
                          : 'text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#0284C7]' : 'text-[#94A3B8]'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-[#E2E8F0] p-4">
          <div className="truncate text-xs font-medium text-[#0F172A]">{adminUser.name || adminUser.email}</div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="truncate text-[11px] capitalize text-[#64748B]">
              {adminUser.role.replace('_', ' ')}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#475569] hover:text-[#B91C1C]"
            >
              <LogOut className="h-3 w-3" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white px-4 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="rounded p-1.5 text-[#475569] hover:bg-[#F1F5F9] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#64748B] whitespace-nowrap">{activeNav.group}</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">/</span>
              <span className="truncate font-medium text-[#0F172A]">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => setSection('playground')}
              className="text-xs font-medium text-[#0284C7] hover:underline whitespace-nowrap shrink-0"
            >
              Test REST API
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1380px] flex-1 p-5 lg:p-8">
          {section === 'dashboard' && <DashboardPage onNavigate={setSection} onNotify={notify} />}
          {section === 'products' && <ProductsPage onNotify={notify} />}
          {section === 'licenses' && <LicensesPage onNotify={notify} />}
          {section === 'customers' && <CustomersPage onNotify={notify} />}
          {section === 'activations' && <ActivationsPage onNotify={notify} />}
          {section === 'credentials' && <ApiCredentialsPage onNotify={notify} />}
          {section === 'playground' && <PlaygroundPage onNotify={notify} onNavigate={setSection} />}
          {section === 'logs' && <LogsPage onNotify={notify} />}
          {section === 'administrators' && <AdministratorsPage currentUser={adminUser} onNotify={notify} />}
          {section === 'settings' && <SettingsPage onNotify={notify} />}
          {section === 'docs' && <DocsPage />}
        </main>
      </div>

      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 rounded-md border px-4 py-2.5 text-sm font-medium shadow-lg ${
            toast.tone === 'error'
              ? 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]'
              : 'border-[#0F172A] bg-[#0F172A] text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
