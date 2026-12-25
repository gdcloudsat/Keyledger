import type { Request, Response, NextFunction } from 'express';
import { eq, lt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { apiCredentials, apiNonces } from '../db/schema.ts';
import { computeHmacSignature, constantTimeEqual, decryptSecret, hashValue } from '../lib/crypto.ts';
import { extractClientIp } from '../lib/domain.ts';

export interface ApiClientRequest extends Request {
  rawBody?: string;
  apiCredential?: {
    id: number;
    keyId: string;
    name: string;
    productId: number | null;
    scopes: string[];
    requireHmac: boolean;
  };
  signatureValid?: boolean;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

// Clean expired rate-limit entries periodically without keeping event loop alive
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets.entries()) {
    if (bucket.resetAt <= now) {
      rateBuckets.delete(key);
    }
  }
}, 60_000);
cleanupInterval.unref?.();

export function createRateLimiter(options: { windowMs: number; max: number; prefix: string }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = extractClientIp(req);
    const keyHeader = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].slice(0, 48) : '';
    const bucketKey = `${options.prefix}:${keyHeader || ip}`;
    const now = Date.now();

    let bucket = rateBuckets.get(bucketKey);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 1, resetAt: now + options.windowMs };
      rateBuckets.set(bucketKey, bucket);
    } else {
      bucket.count += 1;
    }

    const remaining = Math.max(0, options.max - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        success: false,
        status: 'rate_limited',
        message: `Too many requests. Retry after ${retryAfter} seconds.`,
        data: null,
      });
      return;
    }

    next();
  };
}

const MAX_CLOCK_SKEW_SECONDS = 300; // 5 minutes

export function verifyApiClient(requiredScope: string) {
  return async (req: ApiClientRequest, res: Response, next: NextFunction): Promise<void> => {
    const keyId = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
    const signature = typeof req.headers['x-signature'] === 'string' ? req.headers['x-signature'].trim().toLowerCase() : '';
    const timestampStr = typeof req.headers['x-timestamp'] === 'string' ? req.headers['x-timestamp'].trim() : '';
    const nonce = typeof req.headers['x-nonce'] === 'string' ? req.headers['x-nonce'].trim() : '';
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';

    if (!keyId) {
      res.status(401).json({
        success: false,
        status: 'missing_api_key',
        message: 'X-API-Key header is required.',
        data: null,
      });
      return;
    }

    try {
      const creds = await db
        .select()
        .from(apiCredentials)
        .where(eq(apiCredentials.keyId, keyId))
        .limit(1);

      if (creds.length === 0) {
        res.status(401).json({
          success: false,
          status: 'invalid_api_key',
          message: 'API credential was not recognized.',
          data: null,
        });
        return;
      }

      const cred = creds[0];

      if (cred.status !== 'active') {
        res.status(401).json({
          success: false,
          status: 'revoked_api_key',
          message: 'This API credential has been revoked.',
          data: null,
        });
        return;
      }

      if (cred.expiresAt && new Date(cred.expiresAt).getTime() < Date.now()) {
        res.status(401).json({
          success: false,
          status: 'expired_api_key',
          message: 'This API credential has expired.',
          data: null,
        });
        return;
      }

      const scopes = Array.isArray(cred.scopes) ? cred.scopes : [];
      if (!scopes.includes('*') && !scopes.includes(requiredScope)) {
        res.status(403).json({
          success: false,
          status: 'insufficient_scope',
          message: `API credential does not include the '${requiredScope}' scope.`,
          data: null,
        });
        return;
      }

      let signatureValid = false;

      if (cred.requireHmac) {
        if (!signature || !timestampStr || !nonce) {
          res.status(401).json({
            success: false,
            status: 'missing_signature',
            message: 'HMAC headers X-Signature, X-Timestamp, and X-Nonce are required.',
            data: null,
          });
          return;
        }

        if (!/^\d+$/.test(timestampStr)) {
          res.status(401).json({
            success: false,
            status: 'invalid_timestamp',
            message: 'X-Timestamp must be a Unix timestamp in seconds.',
            data: null,
          });
          return;
        }

        if (nonce.length < 8 || nonce.length > 128) {
          res.status(401).json({
            success: false,
            status: 'invalid_nonce',
            message: 'X-Nonce must be between 8 and 128 characters.',
            data: null,
          });
          return;
        }

        const nowSeconds = Math.floor(Date.now() / 1000);
        const reqTimestamp = Number(timestampStr);
        if (Math.abs(nowSeconds - reqTimestamp) > MAX_CLOCK_SKEW_SECONDS) {
          res.status(401).json({
            success: false,
            status: 'timestamp_expired',
            message: `Request timestamp outside acceptable ${MAX_CLOCK_SKEW_SECONDS}s window.`,
            data: null,
          });
          return;
        }

        const secret = decryptSecret(cred.secretCipher);
        if (!secret) {
          res.status(503).json({
            success: false,
            status: 'credential_rotation_required',
            message: 'Signing secret is unavailable on this server instance. Rotate the API credential or configure APP_ENCRYPTION_KEY.',
            data: null,
          });
          return;
        }

        const canonicalPath = req.originalUrl.split('?')[0];
        const expectedSignature = computeHmacSignature({
          secret,
          method: req.method,
          path: canonicalPath,
          timestamp: timestampStr,
          nonce,
          rawBody: req.rawBody ?? '',
        });

        if (!constantTimeEqual(expectedSignature, signature)) {
          res.status(401).json({
            success: false,
            status: 'invalid_signature',
            message: 'HMAC-SHA256 signature verification failed.',
            data: null,
          });
          return;
        }

        // Replay attack protection: atomically store nonce in PostgreSQL
        try {
          // Best-effort purge of expired nonces
          await db.delete(apiNonces).where(lt(apiNonces.expiresAt, new Date()));
          await db.insert(apiNonces).values({
            nonce: `${cred.keyId}:${nonce}`,
            keyId: cred.keyId,
            expiresAt: new Date(Date.now() + (MAX_CLOCK_SKEW_SECONDS + 60) * 1000),
          });
        } catch (nonceErr: unknown) {
          const code =
            (nonceErr as { code?: string; cause?: { code?: string } })?.code ||
            (nonceErr as { cause?: { code?: string } })?.cause?.code;
          if (code === '23505') {
            res.status(401).json({
              success: false,
              status: 'replay_detected',
              message: 'This request nonce has already been used.',
              data: null,
            });
            return;
          }
          throw nonceErr;
        }

        signatureValid = true;
      } else {
        // Optional bearer token verification for non-HMAC credentials
        const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
        if (!bearerSecret || !constantTimeEqual(hashValue(bearerSecret), cred.secretHash)) {
          res.status(401).json({
            success: false,
            status: 'invalid_secret',
            message: 'Valid Authorization Bearer API secret is required.',
            data: null,
          });
          return;
        }
        signatureValid = true;
      }

      // Update lastUsedAt asynchronously (non-blocking)
      db.update(apiCredentials)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiCredentials.id, cred.id))
        .catch(() => {});

      req.apiCredential = {
        id: cred.id,
        keyId: cred.keyId,
        name: cred.name,
        productId: cred.productId,
        scopes,
        requireHmac: cred.requireHmac,
      };
      req.signatureValid = signatureValid;
      next();
    } catch (error) {
      console.error('API authentication error:', error);
      res.status(500).json({
        success: false,
        status: 'server_error',
        message: 'Unable to authenticate request.',
        data: null,
      });
    }
  };
}
