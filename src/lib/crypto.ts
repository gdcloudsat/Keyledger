import crypto from 'node:crypto';

const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Ambiguity-free Base32 alphabet

let cachedFallbackKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  const raw = process.env['APP_ENCRYPTION_KEY'];
  if (raw && raw.trim().length > 0) {
    // Derive a fixed 32-byte key from any configured string via SHA-256
    return crypto.createHash('sha256').update(raw.trim()).digest();
  }
  if (!cachedFallbackKey) {
    // Ephemeral process-local key when APP_ENCRYPTION_KEY is not configured.
    // Production deployments must configure APP_ENCRYPTION_KEY in Secrets.
    cachedFallbackKey = crypto.randomBytes(32);
  }
  return cachedFallbackKey;
}

export function generateLicenseKey(prefix = 'KLDG'): string {
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'KLDG';
  const groups: string[] = [];
  for (let g = 0; g < 4; g++) {
    const bytes = crypto.randomBytes(4);
    let segment = '';
    for (let i = 0; i < 4; i++) {
      segment += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
    }
    groups.push(segment);
  }
  return `${cleanPrefix}-${groups.join('-')}`;
}

export function normalizeLicenseKey(raw: string): string {
  return raw.trim().toUpperCase();
}

export function hashValue(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateApiCredentialPair() {
  const keyId = `kl_live_${crypto.randomBytes(12).toString('hex')}`;
  const secret = `ks_${crypto.randomBytes(24).toString('hex')}`;
  return {
    keyId,
    secret,
    secretHash: hashValue(secret),
    secretPrefix: secret.slice(0, 8),
    secretCipher: encryptSecret(secret),
  };
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${authTag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const parts = payload.split('.');
  if (parts.length !== 3) return null;
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(tagB64, 'base64');
    const encrypted = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function computeHmacSignature(params: {
  secret: string;
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  rawBody: string;
}): string {
  const bodyHash = hashValue(params.rawBody || '');
  const canonical = [
    params.method.toUpperCase(),
    params.path,
    params.timestamp,
    params.nonce,
    bodyHash,
  ].join('\n');
  return crypto.createHmac('sha256', params.secret).update(canonical, 'utf8').digest('hex');
}

export function generateNonce(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function maskLicenseKey(prefix: string, last4: string): string {
  return `${prefix}-••••-••••-••••-${last4}`;
}
