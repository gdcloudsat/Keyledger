import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import {
  ENDPOINT_DOCS,
  ERROR_CODES,
  LARAVEL_DEPLOYMENT_SNIPPET,
  LARAVEL_SNIPPET,
  NODE_SNIPPET,
  PHP_SNIPPET,
} from '../../data/docsData.ts';
import { copyText } from '../../lib/format.ts';

function CodeBlock({ id, code, copiedId, onCopy }: { id: string; code: string; copiedId: string | null; onCopy: (id: string, val: string) => void }) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => onCopy(id, code)}
        className="absolute right-3 top-3 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
      >
        {copiedId === id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
        {copiedId === id ? 'Copied' : 'Copy'}
      </button>
      <pre className="overflow-x-auto rounded-md bg-[#0F172A] p-4 pr-20 font-mono text-xs leading-relaxed text-[#E2E8F0]">
        {code}
      </pre>
    </div>
  );
}

export function DocsPage() {
  const [sdkTab, setSdkTab] = useState<'laravel' | 'php' | 'node' | 'deploy'>('laravel');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, value: string) => {
    const ok = await copyText(value);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    }
  };

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://licensing.yourdomain.com';

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Developer API Documentation</h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Integration reference for HMAC-authenticated REST endpoints, domain normalization, error handling, and Laravel 12 / PHP / Node.js clients.
        </p>
      </div>

      {/* Base URL & Authentication */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-6 space-y-4">
        <h2 className="text-base font-semibold text-[#0F172A]">01. Authentication &amp; HMAC-SHA256 Signing</h2>
        <div className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
          <div>
            <div className="text-xs font-medium text-[#64748B]">Base URL</div>
            <div className="mt-1 rounded border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-[#0F172A]">
              {baseUrl}/api/v1
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-[#64748B]">Required Request Headers</div>
            <div className="mt-1 rounded border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-[#0F172A]">
              X-API-Key · X-Timestamp · X-Nonce · X-Signature
            </div>
          </div>
        </div>
        <p className="text-sm leading-relaxed text-[#475569]">
          Compute <span className="font-mono text-xs text-[#0F172A]">HMAC-SHA256</span> using your API credential secret over the newline-delimited canonical string:
          <span className="ml-1 font-mono text-xs text-[#0F172A]">METHOD\nPATH\nTIMESTAMP\nNONCE\nSHA256(RAW_BODY)</span>.
          Timestamps must fall within ±300 seconds of server UTC time. Each <span className="font-mono text-xs">X-Nonce</span> is atomically recorded in PostgreSQL and rejected on replay with HTTP 401.
        </p>
      </section>

      {/* Endpoints */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-[#0F172A]">02. REST API Endpoints</h2>
        <div className="space-y-4">
          {ENDPOINT_DOCS.map((ep) => (
            <div key={ep.path} className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] pb-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-xs font-bold text-[#0284C7]">{ep.method}</span>
                  <span className="font-mono text-sm font-semibold text-[#0F172A]">{ep.path}</span>
                </div>
                <span className="text-xs text-[#64748B]">Scope: <span className="font-mono text-[#0F172A]">{ep.scope}</span></span>
              </div>
              <p className="text-sm text-[#475569]">{ep.description}</p>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {ep.requestExample && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[#64748B]">Request Payload</div>
                    <CodeBlock id={`${ep.path}-req`} code={ep.requestExample} copiedId={copiedId} onCopy={handleCopy} />
                  </div>
                )}
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[#15803D]">Success Response (200)</div>
                  <CodeBlock id={`${ep.path}-ok`} code={ep.successExample} copiedId={copiedId} onCopy={handleCopy} />
                </div>
                <div className={`space-y-1.5 ${ep.requestExample ? 'lg:col-span-2' : ''}`}>
                  <div className="text-xs font-medium text-[#B91C1C]">Error Response Example</div>
                  <CodeBlock id={`${ep.path}-err`} code={ep.errorExample} copiedId={copiedId} onCopy={handleCopy} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Integration SDK Examples */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-[#0F172A]">03. Client Integration &amp; Production Deployment</h2>
          <div className="flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F1F5F9] p-1">
            {[
              { id: 'laravel', label: 'Laravel 12' },
              { id: 'php', label: 'Plain PHP' },
              { id: 'node', label: 'Node.js' },
              { id: 'deploy', label: 'Ubuntu / Nginx' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSdkTab(t.id as 'laravel' | 'php' | 'node' | 'deploy')}
                className={`rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  sdkTab === t.id ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {sdkTab === 'laravel' && <CodeBlock id="sdk-laravel" code={LARAVEL_SNIPPET} copiedId={copiedId} onCopy={handleCopy} />}
        {sdkTab === 'php' && <CodeBlock id="sdk-php" code={PHP_SNIPPET} copiedId={copiedId} onCopy={handleCopy} />}
        {sdkTab === 'node' && <CodeBlock id="sdk-node" code={NODE_SNIPPET} copiedId={copiedId} onCopy={handleCopy} />}
        {sdkTab === 'deploy' && <CodeBlock id="sdk-deploy" code={LARAVEL_DEPLOYMENT_SNIPPET} copiedId={copiedId} onCopy={handleCopy} />}
      </section>

      {/* Error codes matrix */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
        <div className="border-b border-[#E2E8F0] px-6 py-4">
          <h2 className="text-base font-semibold text-[#0F172A]">04. Standardized Error Codes</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                <th className="px-6 py-2.5">HTTP</th>
                <th className="px-4 py-2.5">Status Code</th>
                <th className="px-6 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {ERROR_CODES.map((err) => (
                <tr key={err.status}>
                  <td className="px-6 py-2.5 font-mono text-xs tabular-nums text-[#475569]">{err.code}</td>
                  <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#B91C1C]">{err.status}</td>
                  <td className="px-6 py-2.5 text-xs text-[#475569]">{err.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Outage & Reliability Policy */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-6 space-y-2">
        <h2 className="text-base font-semibold text-[#0F172A]">05. Temporary Outage &amp; Freshness Policy</h2>
        <p className="text-sm leading-relaxed text-[#475569]">
          Server-side verification queries PostgreSQL directly on every request so revoked or suspended licenses take effect immediately with zero stale cache risk.
          For client applications experiencing transient DNS or network failures (not HTTP 403 rejections), allow a bounded fallback window (default 72 hours) based on the last verified timestamp while alerting operators.
        </p>
      </section>
    </div>
  );
}
