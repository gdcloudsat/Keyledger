import { Router, type Response } from 'express';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { extractClientIp } from '../lib/domain.ts';
import {
  createRateLimiter,
  verifyApiClient,
  type ApiClientRequest,
} from '../middleware/apiSecurity.ts';
import {
  activateLicense,
  deactivateLicense,
  getLicenseDetails,
  getProductPublicInfo,
  renewLicense,
  verifyLicense,
  writeVerificationLog,
} from '../services/licensingService.ts';

const router = Router();

const publicLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  prefix: 'v1',
});

const activateSchema = z.object({
  license_key: z.string().min(6).max(128),
  product_identifier: z.string().min(2).max(80),
  domain: z.string().min(2).max(255),
  installation_id: z.string().min(2).max(128),
  app_version: z.string().max(40).optional(),
  environment: z.enum(['production', 'staging', 'local']).optional(),
});

const verifySchema = z.object({
  license_key: z.string().min(6).max(128),
  product_identifier: z.string().min(2).max(80),
  domain: z.string().min(2).max(255),
  installation_id: z.string().max(128).optional(),
  app_version: z.string().max(40).optional(),
});

const deactivateSchema = z.object({
  license_key: z.string().min(6).max(128),
  product_identifier: z.string().min(2).max(80),
  domain: z.string().min(2).max(255),
  installation_id: z.string().max(128).optional(),
});

const detailsSchema = z.object({
  license_key: z.string().min(6).max(128),
  product_identifier: z.string().min(2).max(80),
});

const renewSchema = z.object({
  license_key: z.string().min(6).max(128),
  product_identifier: z.string().min(2).max(80),
  duration_days: z.number().int().min(1).max(3650),
  reference: z.string().max(128).optional(),
  notes: z.string().max(500).optional(),
});

function handleValidationError(res: Response, error: z.ZodError) {
  res.status(422).json({
    success: false,
    status: 'validation_error',
    message: 'Request validation failed.',
    data: {
      errors: error.flatten().fieldErrors,
    },
  });
}

// Public health check endpoint (no secrets or internals exposed)
router.get('/health', async (_req, res) => {
  try {
    await db.execute(sql`SELECT 1`);
    res.status(200).json({
      success: true,
      status: 'healthy',
      message: 'Licensing API is operational.',
      data: {
        timestamp: new Date().toISOString(),
        api_version: 'v1',
      },
    });
  } catch {
    res.status(503).json({
      success: false,
      status: 'degraded',
      message: 'Database connectivity check failed.',
      data: null,
    });
  }
});

// Product public info
router.get(
  '/products/:identifier',
  publicLimiter,
  verifyApiClient('products'),
  async (req: ApiClientRequest, res) => {
    const startedAt = Date.now();
    try {
      const result = await getProductPublicInfo(String(req.params.identifier));
      await writeVerificationLog({
        productIdentifier: result.productIdentifier,
        apiCredentialId: req.apiCredential?.id ?? null,
        endpoint: `/api/v1/products/${req.params.identifier}`,
        method: 'GET',
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] ?? ''),
        httpStatus: result.httpStatus,
        resultStatus: result.body.status,
        success: result.body.success,
        signatureValid: Boolean(req.signatureValid),
        message: result.body.message,
        latencyMs: Date.now() - startedAt,
      });
      res.status(result.httpStatus).json(result.body);
    } catch (error) {
      console.error('GET /api/v1/products failed:', error);
      res.status(500).json({
        success: false,
        status: 'server_error',
        message: 'Failed to retrieve product information.',
        data: null,
      });
    }
  }
);

// License activation
router.post(
  '/licenses/activate',
  publicLimiter,
  verifyApiClient('activate'),
  async (req: ApiClientRequest, res) => {
    const startedAt = Date.now();
    const parsed = activateSchema.safeParse(req.body);
    if (!parsed.success) {
      handleValidationError(res, parsed.error);
      return;
    }

    try {
      const result = await activateLicense(
        {
          licenseKey: parsed.data.license_key,
          productIdentifier: parsed.data.product_identifier,
          domain: parsed.data.domain,
          installationId: parsed.data.installation_id,
          appVersion: parsed.data.app_version,
          environment: parsed.data.environment,
        },
        {
          apiCredentialId: req.apiCredential?.id ?? null,
          scopedProductId: req.apiCredential?.productId ?? null,
          ipAddress: extractClientIp(req),
          userAgent: String(req.headers['user-agent'] ?? ''),
          signatureValid: Boolean(req.signatureValid),
          endpoint: '/api/v1/licenses/activate',
          method: 'POST',
          startedAt,
        }
      );

      await writeVerificationLog({
        licenseId: result.licenseId ?? null,
        productIdentifier: result.productIdentifier ?? parsed.data.product_identifier,
        apiCredentialId: req.apiCredential?.id ?? null,
        endpoint: '/api/v1/licenses/activate',
        method: 'POST',
        domain: result.normalizedDomain ?? parsed.data.domain,
        installationId: parsed.data.installation_id,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] ?? ''),
        httpStatus: result.httpStatus,
        resultStatus: result.body.status,
        success: result.body.success,
        signatureValid: Boolean(req.signatureValid),
        message: result.body.message,
        latencyMs: Date.now() - startedAt,
      });

      res.status(result.httpStatus).json(result.body);
    } catch (error) {
      console.error('POST /api/v1/licenses/activate failed:', error);
      res.status(500).json({
        success: false,
        status: 'server_error',
        message: 'Activation request failed.',
        data: null,
      });
    }
  }
);

// License verification
router.post(
  '/licenses/verify',
  publicLimiter,
  verifyApiClient('verify'),
  async (req: ApiClientRequest, res) => {
    const startedAt = Date.now();
    const parsed = verifySchema.safeParse(req.body);
    if (!parsed.success) {
      handleValidationError(res, parsed.error);
      return;
    }

    try {
      const result = await verifyLicense(
        {
          licenseKey: parsed.data.license_key,
          productIdentifier: parsed.data.product_identifier,
          domain: parsed.data.domain,
          installationId: parsed.data.installation_id,
          appVersion: parsed.data.app_version,
        },
        {
          apiCredentialId: req.apiCredential?.id ?? null,
          scopedProductId: req.apiCredential?.productId ?? null,
          ipAddress: extractClientIp(req),
          userAgent: String(req.headers['user-agent'] ?? ''),
          signatureValid: Boolean(req.signatureValid),
          endpoint: '/api/v1/licenses/verify',
          method: 'POST',
          startedAt,
        }
      );

      await writeVerificationLog({
        licenseId: result.licenseId ?? null,
        productIdentifier: result.productIdentifier ?? parsed.data.product_identifier,
        apiCredentialId: req.apiCredential?.id ?? null,
        endpoint: '/api/v1/licenses/verify',
        method: 'POST',
        domain: result.normalizedDomain ?? parsed.data.domain,
        installationId: parsed.data.installation_id ?? '',
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] ?? ''),
        httpStatus: result.httpStatus,
        resultStatus: result.body.status,
        success: result.body.success,
        signatureValid: Boolean(req.signatureValid),
        message: result.body.message,
        latencyMs: Date.now() - startedAt,
      });

      res.status(result.httpStatus).json(result.body);
    } catch (error) {
      console.error('POST /api/v1/licenses/verify failed:', error);
      res.status(500).json({
        success: false,
        status: 'server_error',
        message: 'Verification request failed.',
        data: null,
      });
    }
  }
);

// License deactivation
router.post(
  '/licenses/deactivate',
  publicLimiter,
  verifyApiClient('deactivate'),
  async (req: ApiClientRequest, res) => {
    const startedAt = Date.now();
    const parsed = deactivateSchema.safeParse(req.body);
    if (!parsed.success) {
      handleValidationError(res, parsed.error);
      return;
    }

    try {
      const result = await deactivateLicense(
        {
          licenseKey: parsed.data.license_key,
          productIdentifier: parsed.data.product_identifier,
          domain: parsed.data.domain,
          installationId: parsed.data.installation_id,
        },
        {
          apiCredentialId: req.apiCredential?.id ?? null,
          scopedProductId: req.apiCredential?.productId ?? null,
          ipAddress: extractClientIp(req),
          userAgent: String(req.headers['user-agent'] ?? ''),
          signatureValid: Boolean(req.signatureValid),
          endpoint: '/api/v1/licenses/deactivate',
          method: 'POST',
          startedAt,
        }
      );

      await writeVerificationLog({
        licenseId: result.licenseId ?? null,
        productIdentifier: result.productIdentifier ?? parsed.data.product_identifier,
        apiCredentialId: req.apiCredential?.id ?? null,
        endpoint: '/api/v1/licenses/deactivate',
        method: 'POST',
        domain: result.normalizedDomain ?? parsed.data.domain,
        installationId: parsed.data.installation_id ?? '',
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] ?? ''),
        httpStatus: result.httpStatus,
        resultStatus: result.body.status,
        success: result.body.success,
        signatureValid: Boolean(req.signatureValid),
        message: result.body.message,
        latencyMs: Date.now() - startedAt,
      });

      res.status(result.httpStatus).json(result.body);
    } catch (error) {
      console.error('POST /api/v1/licenses/deactivate failed:', error);
      res.status(500).json({
        success: false,
        status: 'server_error',
        message: 'Deactivation request failed.',
        data: null,
      });
    }
  }
);

// License details
router.post(
  '/licenses/details',
  publicLimiter,
  verifyApiClient('details'),
  async (req: ApiClientRequest, res) => {
    const startedAt = Date.now();
    const parsed = detailsSchema.safeParse(req.body);
    if (!parsed.success) {
      handleValidationError(res, parsed.error);
      return;
    }

    try {
      const result = await getLicenseDetails(
        {
          licenseKey: parsed.data.license_key,
          productIdentifier: parsed.data.product_identifier,
        },
        {
          apiCredentialId: req.apiCredential?.id ?? null,
          scopedProductId: req.apiCredential?.productId ?? null,
          ipAddress: extractClientIp(req),
          userAgent: String(req.headers['user-agent'] ?? ''),
          signatureValid: Boolean(req.signatureValid),
          endpoint: '/api/v1/licenses/details',
          method: 'POST',
          startedAt,
        }
      );

      await writeVerificationLog({
        licenseId: result.licenseId ?? null,
        productIdentifier: result.productIdentifier ?? parsed.data.product_identifier,
        apiCredentialId: req.apiCredential?.id ?? null,
        endpoint: '/api/v1/licenses/details',
        method: 'POST',
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] ?? ''),
        httpStatus: result.httpStatus,
        resultStatus: result.body.status,
        success: result.body.success,
        signatureValid: Boolean(req.signatureValid),
        message: result.body.message,
        latencyMs: Date.now() - startedAt,
      });

      res.status(result.httpStatus).json(result.body);
    } catch (error) {
      console.error('POST /api/v1/licenses/details failed:', error);
      res.status(500).json({
        success: false,
        status: 'server_error',
        message: 'Failed to retrieve license details.',
        data: null,
      });
    }
  }
);

// License renewal
router.post(
  '/licenses/renew',
  publicLimiter,
  verifyApiClient('renew'),
  async (req: ApiClientRequest, res) => {
    const startedAt = Date.now();
    const parsed = renewSchema.safeParse(req.body);
    if (!parsed.success) {
      handleValidationError(res, parsed.error);
      return;
    }

    try {
      const result = await renewLicense(
        {
          licenseKey: parsed.data.license_key,
          productIdentifier: parsed.data.product_identifier,
          durationDays: parsed.data.duration_days,
          source: 'api',
          reference: parsed.data.reference,
          notes: parsed.data.notes,
          performedBy: req.apiCredential?.keyId ?? 'api_client',
        },
        { scopedProductId: req.apiCredential?.productId ?? null }
      );

      await writeVerificationLog({
        licenseId: result.licenseId ?? null,
        productIdentifier: result.productIdentifier ?? parsed.data.product_identifier,
        apiCredentialId: req.apiCredential?.id ?? null,
        endpoint: '/api/v1/licenses/renew',
        method: 'POST',
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] ?? ''),
        httpStatus: result.httpStatus,
        resultStatus: result.body.status,
        success: result.body.success,
        signatureValid: Boolean(req.signatureValid),
        message: result.body.message,
        latencyMs: Date.now() - startedAt,
      });

      res.status(result.httpStatus).json(result.body);
    } catch (error) {
      console.error('POST /api/v1/licenses/renew failed:', error);
      res.status(500).json({
        success: false,
        status: 'server_error',
        message: 'Renewal request failed.',
        data: null,
      });
    }
  }
);

export default router;
