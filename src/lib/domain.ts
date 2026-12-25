export interface NormalizedDomainResult {
  valid: boolean;
  normalized: string;
  raw: string;
  isLocal: boolean;
  error?: string;
}

const DOMAIN_LABEL_REGEX = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * Normalizes a domain or URL string consistently:
 * - Trims whitespace and lowercases
 * - Strips http://, https://, and protocol-relative // prefixes
 * - Removes paths, query strings, fragments, and trailing slashes
 * - Strips leading "www." only when at least two labels remain (so "www.example.com" -> "example.com")
 * - Strips default ports (:80, :443)
 * - Rejects wildcards, spaces, credentials, or malformed labels so unrelated domains never collide
 */
export function normalizeDomain(input: string): NormalizedDomainResult {
  const raw = String(input ?? '').trim();
  if (!raw) {
    return { valid: false, normalized: '', raw, isLocal: false, error: 'Domain is required' };
  }

  if (raw.includes('*')) {
    return { valid: false, normalized: '', raw, isLocal: false, error: 'Wildcard domains are not permitted' };
  }

  if (/\s/.test(raw)) {
    return { valid: false, normalized: '', raw, isLocal: false, error: 'Domain must not contain whitespace' };
  }

  // Reject embedded userinfo like user:pass@evil.com
  const candidateWithScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
    ? raw
    : raw.startsWith('//')
      ? `https:${raw}`
      : `https://${raw}`;

  let parsed: URL;
  try {
    parsed = new URL(candidateWithScheme);
  } catch {
    return { valid: false, normalized: '', raw, isLocal: false, error: 'Invalid domain or URL format' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, normalized: '', raw, isLocal: false, error: 'Only HTTP and HTTPS origins are allowed' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, normalized: '', raw, isLocal: false, error: 'Credentials are not allowed in domain' };
  }

  let hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!hostname) {
    return { valid: false, normalized: '', raw, isLocal: false, error: 'Hostname could not be extracted' };
  }

  // Strip a single leading "www." only if the remainder still has a dot (e.g. www.example.com -> example.com)
  if (hostname.startsWith('www.')) {
    const withoutWww = hostname.slice(4);
    if (withoutWww.includes('.')) {
      hostname = withoutWww;
    }
  }

  const isLocal =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.test');

  // Validate IPv4 or hostname labels
  const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
  if (isIpv4) {
    const octets = hostname.split('.').map(Number);
    if (octets.some((o) => o < 0 || o > 255)) {
      return { valid: false, normalized: '', raw, isLocal: false, error: 'Invalid IPv4 address' };
    }
  } else if (hostname !== 'localhost' && hostname !== '::1') {
    const labels = hostname.split('.');
    if (labels.length < 2) {
      return { valid: false, normalized: '', raw, isLocal: false, error: 'Please provide a fully qualified domain name' };
    }
    for (const label of labels) {
      if (!DOMAIN_LABEL_REGEX.test(label)) {
        return { valid: false, normalized: '', raw, isLocal: false, error: 'Domain contains invalid characters' };
      }
    }
    if (hostname.length > 253) {
      return { valid: false, normalized: '', raw, isLocal: false, error: 'Domain exceeds maximum length' };
    }
  }

  // Preserve non-standard ports if provided (e.g. localhost:3000)
  const port = parsed.port && parsed.port !== '80' && parsed.port !== '443' ? `:${parsed.port}` : '';
  return {
    valid: true,
    normalized: `${hostname}${port}`,
    raw,
    isLocal,
  };
}

export function extractClientIp(req: { headers: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}
