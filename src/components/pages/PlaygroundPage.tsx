import React, { useEffect, useState } from 'react';
import { Play, RotateCcw } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { ApiCredential, NavSection, Product } from '../../types.ts';

interface PlaygroundPageProps {
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  onNavigate: (section: NavSection) => void;
}

type EndpointKey = 'activate' | 'verify' | 'deactivate' | 'details' | 'renew' | 'product';

const ENDPOINTS: Record<EndpointKey, { method: 'GET' | 'POST'; label: string; path: string }> = {
  activate: { method: 'POST', label: 'Activate License', path: '/api/v1/licenses/activate' },
  verify: { method: 'POST', label: 'Verify License', path: '/api/v1/licenses/verify' },
  deactivate: { method: 'POST', label: 'Deactivate License', path: '/api/v1/licenses/deactivate' },
  details: { method: 'POST', label: 'License Details', path: '/api/v1/licenses/details' },
  renew: { method: 'POST', label: 'Renew License', path: '/api/v1/licenses/renew' },
  product: { method: 'GET', label: 'Product Info', path: '/api/v1/products/' },
};

export function PlaygroundPage({ onNotify, onNavigate }: PlaygroundPageProps) {
  const [credentials, setCredentials] = useState<ApiCredential[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedKeyId, setSelectedKeyId] = useState('');
  const [endpoint, setEndpoint] = useState<EndpointKey>('verify');
  const [productSlug, setProductSlug] = useState('ledgerflow-erp');
  const [payloadText, setPayloadText] = useState('');
  const [sending, setSending] = useState(false);

  const [lastHeaders, setLastHeaders] = useState<{ timestamp: string; nonce: string; signature: string; path: string; rawBody: string } | null>(null);
  const [responseState, setResponseState] = useState<{ status: number; latencyMs: number; body: string } | null>(null);

  useEffect(() => {
    const load = async () => {
      const [cRes, pRes] = await Promise.all([
        authFetch('/api/admin/api-credentials'),
        authFetch('/api/admin/products'),
      ]);
      const [cJson, pJson] = await Promise.all([cRes.json(), pRes.json()]);
      if (cJson.success) {
        const active = (cJson.data as ApiCredential[]).filter((c) => c.status === 'active' && c.requireHmac);
        setCredentials(active);
        if (active[0]) setSelectedKeyId(active[0].keyId);
      }
      if (pJson.success && pJson.data.length > 0) {
        setProducts(pJson.data);
        setProductSlug(pJson.data[0].identifier);
      }
    };
    load();
  }, []);

  useEffect(() => {
    const slug = productSlug || 'ledgerflow-erp';
    if (endpoint === 'activate') {
      setPayloadText(JSON.stringify({
        license_key: 'KLDG-XXXX-XXXX-XXXX-XXXX',
        product_identifier: slug,
        domain: 'https://www.example.com/',
        installation_id: 'inst-playground-01',
        app_version: '1.0.0',
        environment: 'production',
      }, null, 2));
    } else if (endpoint === 'verify') {
      setPayloadText(JSON.stringify({
        license_key: 'KLDG-XXXX-XXXX-XXXX-XXXX',
        product_identifier: slug,
        domain: 'example.com',
        installation_id: 'inst-playground-01',
      }, null, 2));
    } else if (endpoint === 'deactivate') {
      setPayloadText(JSON.stringify({
        license_key: 'KLDG-XXXX-XXXX-XXXX-XXXX',
        product_identifier: slug,
        domain: 'example.com',
        installation_id: 'inst-playground-01',
      }, null, 2));
    } else if (endpoint === 'details') {
      setPayloadText(JSON.stringify({
        license_key: 'KLDG-XXXX-XXXX-XXXX-XXXX',
        product_identifier: slug,
      }, null, 2));
    } else if (endpoint === 'renew') {
      setPayloadText(JSON.stringify({
        license_key: 'KLDG-XXXX-XXXX-XXXX-XXXX',
        product_identifier: slug,
        duration_days: 365,
        reference: 'PLAYGROUND-TEST',
      }, null, 2));
    } else {
      setPayloadText('');
    }
  }, [endpoint, productSlug]);

  const sendRequest = async (replayPrevious = false) => {
    if (!selectedKeyId) {
      onNotify('Create an active HMAC API credential first.', 'error');
      return;
    }

    setSending(true);
    try {
      const def = ENDPOINTS[endpoint];
      const path = endpoint === 'product' ? `${def.path}${productSlug}` : def.path;
      const rawBody = def.method === 'GET' ? '' : payloadText;

      let signedHeaders = lastHeaders;
      if (!replayPrevious || !signedHeaders) {
        const signRes = await authFetch('/api/admin/playground/sign', {
          method: 'POST',
          body: JSON.stringify({
            keyId: selectedKeyId,
            method: def.method,
            path,
            rawBody,
          }),
        });
        const signJson = await signRes.json();
        if (!signRes.ok || !signJson.success) {
          throw new Error(signJson.message || 'Unable to compute HMAC signature');
        }
        signedHeaders = {
          ...signJson.data,
          path,
          rawBody,
        };
        setLastHeaders(signedHeaders);
      }

      const start = performance.now();
      const apiRes = await fetch(signedHeaders!.path, {
        method: def.method,
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': selectedKeyId,
          'X-Timestamp': signedHeaders!.timestamp,
          'X-Nonce': signedHeaders!.nonce,
          'X-Signature': signedHeaders!.signature,
        },
        body: def.method === 'GET' ? undefined : signedHeaders!.rawBody,
      });
      const latencyMs = Math.round(performance.now() - start);
      const data = await apiRes.json().catch(() => ({}));
      setResponseState({
        status: apiRes.status,
        latencyMs,
        body: JSON.stringify(data, null, 2),
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Request failed', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">REST API Playground</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Execute real HMAC-SHA256 signed requests against the live PostgreSQL-backed <span className="font-mono text-[#0F172A]">/api/v1/*</span> endpoints.
          </p>
        </div>
        {credentials.length === 0 && (
          <button
            type="button"
            onClick={() => onNavigate('credentials')}
            className="rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B]"
          >
            Create API Credential
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Request panel */}
        <div className="space-y-4 rounded-lg border border-[#E2E8F0] bg-white p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#334155]">HMAC API Credential</label>
              <select
                value={selectedKeyId}
                onChange={(e) => setSelectedKeyId(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-xs"
              >
                {credentials.length === 0 ? (
                  <option value="">No active HMAC credentials</option>
                ) : (
                  credentials.map((c) => (
                    <option key={c.id} value={c.keyId}>{c.name} ({c.keyId.slice(0, 14)}...)</option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Endpoint</label>
              <select
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value as EndpointKey)}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs"
              >
                {Object.entries(ENDPOINTS).map(([key, def]) => (
                  <option key={key} value={key}>{def.method} {def.label}</option>
                ))}
              </select>
            </div>
          </div>

          {endpoint === 'product' ? (
            <div>
              <label className="block text-xs font-medium text-[#334155]">Product Identifier</label>
              <select
                value={productSlug}
                onChange={(e) => setProductSlug(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-xs"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.identifier}>{p.identifier} — {p.name}</option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-[#334155]">JSON Request Body</label>
              <textarea
                rows={11}
                value={payloadText}
                onChange={(e) => setPayloadText(e.target.value)}
                spellCheck={false}
                className="mt-1 w-full rounded-md border border-[#CBD5E1] bg-[#0F172A] p-3.5 font-mono text-xs leading-relaxed text-[#E2E8F0] focus:border-[#0284C7] focus:outline-none"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={sending || !selectedKeyId}
              onClick={() => sendRequest(false)}
              className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {sending ? 'Sending...' : 'Sign & Send Request'}
            </button>
            <button
              type="button"
              disabled={sending || !lastHeaders}
              onClick={() => sendRequest(true)}
              className="inline-flex items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Replay Same Nonce (Test 401)
            </button>
          </div>
        </div>

        {/* Response panel */}
        <div className="space-y-4 rounded-lg border border-[#E2E8F0] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
            <h2 className="text-sm font-semibold text-[#0F172A]">Response</h2>
            {responseState && (
              <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                <span className={responseState.status < 300 ? 'font-semibold text-[#15803D]' : 'font-semibold text-[#B91C1C]'}>
                  HTTP {responseState.status}
                </span>
                <span className="text-[#64748B]">{responseState.latencyMs}ms</span>
              </div>
            )}
          </div>

          {responseState ? (
            <pre className="max-h-72 overflow-auto rounded-md bg-[#0F172A] p-4 font-mono text-xs leading-relaxed text-[#E2E8F0]">
              {responseState.body}
            </pre>
          ) : (
            <div className="flex h-44 items-center justify-center rounded-md border border-dashed border-[#CBD5E1] text-sm text-[#64748B]">
              Execute a signed request to inspect the live response.
            </div>
          )}

          {lastHeaders && (
            <div className="space-y-2 border-t border-[#E2E8F0] pt-4 text-xs">
              <div className="font-semibold text-[#0F172A]">Computed HMAC Headers Sent</div>
              <div className="space-y-1 font-mono text-[11px] text-[#475569]">
                <div className="truncate"><span className="text-[#94A3B8]">X-Timestamp:</span> {lastHeaders.timestamp}</div>
                <div className="truncate"><span className="text-[#94A3B8]">X-Nonce:</span> {lastHeaders.nonce}</div>
                <div className="truncate"><span className="text-[#94A3B8]">X-Signature:</span> {lastHeaders.signature}</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
