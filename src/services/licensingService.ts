import { and, count, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  licenseActivations,
  licenseRenewals,
  licenses,
  licenseVerificationLogs,
  products,
  productVersions,
} from '../db/schema.ts';
import { hashValue, maskLicenseKey, normalizeLicenseKey } from '../lib/crypto.ts';
import { normalizeDomain } from '../lib/domain.ts';

export interface ApiResponsePayload<T = unknown> {
  success: boolean;
  status: string;
  message: string;
  data: T | null;
}

export interface ServiceResult<T = unknown> {
  httpStatus: number;
  body: ApiResponsePayload<T>;
  licenseId?: number | null;
  productIdentifier?: string;
  normalizedDomain?: string;
}

export interface RequestContext {
  apiCredentialId?: number | null;
  scopedProductId?: number | null;
  ipAddress: string;
  userAgent: string;
  signatureValid: boolean;
  endpoint: string;
  method: string;
  startedAt: number;
}

export async function writeAuditLog(entry: {
  actorId?: number | null;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId?: string | number;
  description: string;
  ipAddress?: string;
  changes?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      actorId: entry.actorId ?? null,
      actorEmail: entry.actorEmail,
      action: entry.action,
      entityType: entry.entityType,
      entityId: String(entry.entityId ?? ''),
      description: entry.description,
      ipAddress: entry.ipAddress ?? '',
      changes: entry.changes ?? null,
    });
  } catch (err) {
    console.error('Failed to persist audit log:', err);
  }
}

export async function writeVerificationLog(entry: {
  licenseId?: number | null;
  productIdentifier?: string;
  apiCredentialId?: number | null;
  endpoint: string;
  method: string;
  domain?: string;
  installationId?: string;
  ipAddress: string;
  userAgent: string;
  httpStatus: number;
  resultStatus: string;
  success: boolean;
  signatureValid: boolean;
  message: string;
  latencyMs: number;
}) {
  try {
    await db.insert(licenseVerificationLogs).values({
      licenseId: entry.licenseId ?? null,
      productIdentifier: entry.productIdentifier ?? '',
      apiCredentialId: entry.apiCredentialId ?? null,
      endpoint: entry.endpoint,
      method: entry.method,
      domain: entry.domain ?? '',
      installationId: entry.installationId ?? '',
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent.slice(0, 255),
      httpStatus: entry.httpStatus,
      resultStatus: entry.resultStatus,
      success: entry.success,
      signatureValid: entry.signatureValid,
      message: entry.message,
      latencyMs: Math.max(0, Math.round(entry.latencyMs)),
    });
  } catch (err) {
    console.error('Failed to persist verification log:', err);
  }
}

function isLicenseExpired(expiresAt: Date | null): boolean {
  if (!expiresAt) return false;
  return expiresAt.getTime() < Date.now();
}

function isInGracePeriod(expiresAt: Date | null, graceDays: number): boolean {
  if (!expiresAt || graceDays <= 0) return false;
  const now = Date.now();
  const exp = expiresAt.getTime();
  return now > exp && now <= exp + graceDays * 86_400_000;
}

export async function getProductPublicInfo(identifier: string): Promise<ServiceResult> {
  const cleanId = identifier.trim().toLowerCase();
  const rows = await db.select().from(products).where(eq(products.identifier, cleanId)).limit(1);
  if (rows.length === 0) {
    return {
      httpStatus: 404,
      productIdentifier: cleanId,
      body: {
        success: false,
        status: 'product_not_found',
        message: 'Product identifier was not found.',
        data: null,
      },
    };
  }

  const product = rows[0];
  const versions = await db
    .select({
      version: productVersions.version,
      release_channel: productVersions.releaseChannel,
      release_notes: productVersions.releaseNotes,
      min_supported: productVersions.minSupported,
      released_at: productVersions.releasedAt,
    })
    .from(productVersions)
    .where(eq(productVersions.productId, product.id))
    .orderBy(desc(productVersions.releasedAt))
    .limit(10);

  return {
    httpStatus: 200,
    productIdentifier: product.identifier,
    body: {
      success: true,
      status: product.status,
      message: 'Product information retrieved successfully.',
      data: {
        name: product.name,
        identifier: product.identifier,
        description: product.description,
        current_version: product.currentVersion,
        status: product.status,
        max_activations: product.maxActivations,
        license_duration_days: product.licenseDurationDays,
        grace_period_days: product.gracePeriodDays,
        versions: versions.map((v) => ({
          ...v,
          released_at: v.released_at.toISOString(),
        })),
      },
    },
  };
}

export async function activateLicense(
  input: {
    licenseKey: string;
    productIdentifier: string;
    domain: string;
    installationId: string;
    appVersion?: string;
    environment?: string;
  },
  ctx: RequestContext
): Promise<ServiceResult> {
  const cleanIdentifier = input.productIdentifier.trim().toLowerCase();
  const domainResult = normalizeDomain(input.domain);

  if (!domainResult.valid) {
    return {
      httpStatus: 422,
      productIdentifier: cleanIdentifier,
      body: {
        success: false,
        status: 'invalid_domain',
        message: domainResult.error || 'Invalid domain.',
        data: null,
      },
    };
  }

  const normalizedKey = normalizeLicenseKey(input.licenseKey);
  const keyHash = hashValue(normalizedKey);
  const installationId = input.installationId.trim();

  return await db.transaction(async (tx) => {
    const productRows = await tx
      .select()
      .from(products)
      .where(eq(products.identifier, cleanIdentifier))
      .limit(1);

    if (productRows.length === 0) {
      return {
        httpStatus: 404,
        productIdentifier: cleanIdentifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'product_not_found',
          message: 'Product identifier was not found.',
          data: null,
        },
      };
    }

    const product = productRows[0];

    if (ctx.scopedProductId && ctx.scopedProductId !== product.id) {
      return {
        httpStatus: 403,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'product_scope_mismatch',
          message: 'API credential is not authorized for this product.',
          data: null,
        },
      };
    }

    if (product.status !== 'active') {
      return {
        httpStatus: 403,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'product_inactive',
          message: 'This product is currently inactive for new activations.',
          data: null,
        },
      };
    }

    const licenseRows = await tx
      .select()
      .from(licenses)
      .where(and(eq(licenses.keyHash, keyHash), eq(licenses.productId, product.id)))
      .for('update')
      .limit(1);

    if (licenseRows.length === 0) {
      return {
        httpStatus: 404,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'invalid_license',
          message: 'License key was not found for this product.',
          data: null,
        },
      };
    }

    const license = licenseRows[0];

    if (license.status === 'revoked') {
      return {
        httpStatus: 403,
        licenseId: license.id,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'revoked',
          message: 'This license has been revoked.',
          data: null,
        },
      };
    }

    if (license.status === 'suspended') {
      return {
        httpStatus: 403,
        licenseId: license.id,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'suspended',
          message: 'This license is currently suspended.',
          data: null,
        },
      };
    }

    if (license.status === 'inactive') {
      return {
        httpStatus: 403,
        licenseId: license.id,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'inactive',
          message: 'This license is inactive and cannot be activated.',
          data: null,
        },
      };
    }

    if (isLicenseExpired(license.expiresAt)) {
      if (license.status === 'active') {
        await tx
          .update(licenses)
          .set({ status: 'expired', updatedAt: new Date() })
          .where(eq(licenses.id, license.id));
      }
      return {
        httpStatus: 403,
        licenseId: license.id,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'expired',
          message: 'The license has expired.',
          data: null,
        },
      };
    }

    // Check existing binding for exact (license, normalized domain, installationId)
    const existingBindings = await tx
      .select()
      .from(licenseActivations)
      .where(
        and(
          eq(licenseActivations.licenseId, license.id),
          eq(licenseActivations.domain, domainResult.normalized),
          eq(licenseActivations.installationId, installationId)
        )
      )
      .limit(1);

    const activeCountRes = await tx
      .select({ total: count() })
      .from(licenseActivations)
      .where(
        and(
          eq(licenseActivations.licenseId, license.id),
          eq(licenseActivations.status, 'active')
        )
      );
    let activeCount = Number(activeCountRes[0]?.total ?? 0);

    if (existingBindings.length > 0 && existingBindings[0].status === 'active') {
      // Idempotent re-activation: refresh lastSeenAt
      await tx
        .update(licenseActivations)
        .set({
          lastSeenAt: new Date(),
          ipAddress: ctx.ipAddress,
          appVersion: input.appVersion || existingBindings[0].appVersion,
        })
        .where(eq(licenseActivations.id, existingBindings[0].id));

      return {
        httpStatus: 200,
        licenseId: license.id,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: true,
          status: 'active',
          message: 'License is already activated on this domain and installation.',
          data: {
            product: product.name,
            product_identifier: product.identifier,
            license_status: 'active',
            domain: domainResult.normalized,
            installation_id: installationId,
            expires_at: license.expiresAt ? license.expiresAt.toISOString() : null,
            activation_limit: license.activationLimit,
            activations_used: activeCount,
          },
        },
      };
    }

    if (activeCount >= license.activationLimit) {
      return {
        httpStatus: 403,
        licenseId: license.id,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'activation_limit_reached',
          message: `Maximum activation limit (${license.activationLimit}) has been reached.`,
          data: {
            activation_limit: license.activationLimit,
            activations_used: activeCount,
          },
        },
      };
    }

    const env = ['production', 'staging', 'local'].includes(input.environment || '')
      ? (input.environment as string)
      : domainResult.isLocal
        ? 'local'
        : 'production';

    if (existingBindings.length > 0) {
      // Re-activate previously deactivated binding
      await tx
        .update(licenseActivations)
        .set({
          status: 'active',
          rawDomain: domainResult.raw,
          ipAddress: ctx.ipAddress,
          appVersion: input.appVersion || '',
          environment: env,
          lastSeenAt: new Date(),
          activatedAt: new Date(),
          deactivatedAt: null,
        })
        .where(eq(licenseActivations.id, existingBindings[0].id));
    } else {
      await tx.insert(licenseActivations).values({
        licenseId: license.id,
        domain: domainResult.normalized,
        rawDomain: domainResult.raw,
        installationId,
        ipAddress: ctx.ipAddress,
        appVersion: input.appVersion || '',
        environment: env,
        status: 'active',
      });
    }

    activeCount += 1;

    await tx
      .update(licenses)
      .set({ lastVerifiedAt: new Date(), updatedAt: new Date() })
      .where(eq(licenses.id, license.id));

    return {
      httpStatus: 200,
      licenseId: license.id,
      productIdentifier: product.identifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: true,
        status: 'active',
        message: 'License activated successfully.',
        data: {
          product: product.name,
          product_identifier: product.identifier,
          license_status: 'active',
          domain: domainResult.normalized,
          installation_id: installationId,
          expires_at: license.expiresAt ? license.expiresAt.toISOString() : null,
          activation_limit: license.activationLimit,
          activations_used: activeCount,
        },
      },
    };
  });
}

export async function verifyLicense(
  input: {
    licenseKey: string;
    productIdentifier: string;
    domain: string;
    installationId?: string;
    appVersion?: string;
  },
  ctx: RequestContext
): Promise<ServiceResult> {
  const cleanIdentifier = input.productIdentifier.trim().toLowerCase();
  const domainResult = normalizeDomain(input.domain);

  if (!domainResult.valid) {
    return {
      httpStatus: 422,
      productIdentifier: cleanIdentifier,
      body: {
        success: false,
        status: 'invalid_domain',
        message: domainResult.error || 'Invalid domain.',
        data: null,
      },
    };
  }

  const keyHash = hashValue(normalizeLicenseKey(input.licenseKey));
  const productRows = await db
    .select()
    .from(products)
    .where(eq(products.identifier, cleanIdentifier))
    .limit(1);

  if (productRows.length === 0) {
    return {
      httpStatus: 404,
      productIdentifier: cleanIdentifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: false,
        status: 'product_not_found',
        message: 'Product identifier was not found.',
        data: null,
      },
    };
  }

  const product = productRows[0];

  if (ctx.scopedProductId && ctx.scopedProductId !== product.id) {
    return {
      httpStatus: 403,
      productIdentifier: product.identifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: false,
        status: 'product_scope_mismatch',
        message: 'API credential is not authorized for this product.',
        data: null,
      },
    };
  }

  const licenseRows = await db
    .select()
    .from(licenses)
    .where(and(eq(licenses.keyHash, keyHash), eq(licenses.productId, product.id)))
    .limit(1);

  if (licenseRows.length === 0) {
    return {
      httpStatus: 404,
      productIdentifier: product.identifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: false,
        status: 'invalid_license',
        message: 'License key was not found for this product.',
        data: null,
      },
    };
  }

  const license = licenseRows[0];

  // Live status check directly against PostgreSQL — never cached
  if (license.status === 'revoked') {
    return {
      httpStatus: 403,
      licenseId: license.id,
      productIdentifier: product.identifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: false,
        status: 'revoked',
        message: 'The license has been revoked.',
        data: null,
      },
    };
  }

  if (license.status === 'suspended') {
    return {
      httpStatus: 403,
      licenseId: license.id,
      productIdentifier: product.identifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: false,
        status: 'suspended',
        message: 'The license is currently suspended.',
        data: null,
      },
    };
  }

  if (license.status === 'inactive') {
    return {
      httpStatus: 403,
      licenseId: license.id,
      productIdentifier: product.identifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: false,
        status: 'inactive',
        message: 'The license is inactive.',
        data: null,
      },
    };
  }

  const expired = isLicenseExpired(license.expiresAt);
  const inGrace = isInGracePeriod(license.expiresAt, product.gracePeriodDays);

  if (expired && !inGrace) {
    if (license.status === 'active') {
      await db
        .update(licenses)
        .set({ status: 'expired', updatedAt: new Date() })
        .where(eq(licenses.id, license.id));
    }
    return {
      httpStatus: 403,
      licenseId: license.id,
      productIdentifier: product.identifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: false,
        status: 'expired',
        message: 'The license has expired.',
        data: null,
      },
    };
  }

  // Verify domain binding exists and is active
  const bindingConditions = [
    eq(licenseActivations.licenseId, license.id),
    eq(licenseActivations.domain, domainResult.normalized),
    eq(licenseActivations.status, 'active'),
  ];
  if (input.installationId && input.installationId.trim()) {
    bindingConditions.push(eq(licenseActivations.installationId, input.installationId.trim()));
  }

  const bindings = await db
    .select()
    .from(licenseActivations)
    .where(and(...bindingConditions))
    .limit(1);

  if (bindings.length === 0) {
    return {
      httpStatus: 403,
      licenseId: license.id,
      productIdentifier: product.identifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: false,
        status: 'domain_not_activated',
        message: 'This license is not activated for the specified domain or installation.',
        data: null,
      },
    };
  }

  const activeCountRes = await db
    .select({ total: count() })
    .from(licenseActivations)
    .where(and(eq(licenseActivations.licenseId, license.id), eq(licenseActivations.status, 'active')));
  const activeCount = Number(activeCountRes[0]?.total ?? 0);

  await db
    .update(licenseActivations)
    .set({
      lastSeenAt: new Date(),
      ipAddress: ctx.ipAddress,
      appVersion: input.appVersion || bindings[0].appVersion,
    })
    .where(eq(licenseActivations.id, bindings[0].id));

  await db
    .update(licenses)
    .set({ lastVerifiedAt: new Date() })
    .where(eq(licenses.id, license.id));

  return {
    httpStatus: 200,
    licenseId: license.id,
    productIdentifier: product.identifier,
    normalizedDomain: domainResult.normalized,
    body: {
      success: true,
      status: inGrace ? 'grace_period' : 'active',
      message: inGrace
        ? 'License is in grace period and requires renewal soon.'
        : 'License verified successfully.',
      data: {
        product: product.name,
        product_identifier: product.identifier,
        license_status: inGrace ? 'grace_period' : 'active',
        domain: domainResult.normalized,
        expires_at: license.expiresAt ? license.expiresAt.toISOString() : null,
        activation_limit: license.activationLimit,
        activations_used: activeCount,
        in_grace_period: inGrace,
      },
    },
  };
}

export async function deactivateLicense(
  input: {
    licenseKey: string;
    productIdentifier: string;
    domain: string;
    installationId?: string;
  },
  ctx: RequestContext
): Promise<ServiceResult> {
  const cleanIdentifier = input.productIdentifier.trim().toLowerCase();
  const domainResult = normalizeDomain(input.domain);

  if (!domainResult.valid) {
    return {
      httpStatus: 422,
      productIdentifier: cleanIdentifier,
      body: {
        success: false,
        status: 'invalid_domain',
        message: domainResult.error || 'Invalid domain.',
        data: null,
      },
    };
  }

  const keyHash = hashValue(normalizeLicenseKey(input.licenseKey));

  return await db.transaction(async (tx) => {
    const productRows = await tx
      .select()
      .from(products)
      .where(eq(products.identifier, cleanIdentifier))
      .limit(1);

    if (productRows.length === 0) {
      return {
        httpStatus: 404,
        productIdentifier: cleanIdentifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'product_not_found',
          message: 'Product identifier was not found.',
          data: null,
        },
      };
    }

    const product = productRows[0];

    if (ctx.scopedProductId && ctx.scopedProductId !== product.id) {
      return {
        httpStatus: 403,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'product_scope_mismatch',
          message: 'API credential is not authorized for this product.',
          data: null,
        },
      };
    }

    const licenseRows = await tx
      .select()
      .from(licenses)
      .where(and(eq(licenses.keyHash, keyHash), eq(licenses.productId, product.id)))
      .for('update')
      .limit(1);

    if (licenseRows.length === 0) {
      return {
        httpStatus: 404,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'invalid_license',
          message: 'License key was not found for this product.',
          data: null,
        },
      };
    }

    const license = licenseRows[0];

    const conditions = [
      eq(licenseActivations.licenseId, license.id),
      eq(licenseActivations.domain, domainResult.normalized),
      eq(licenseActivations.status, 'active'),
    ];
    if (input.installationId && input.installationId.trim()) {
      conditions.push(eq(licenseActivations.installationId, input.installationId.trim()));
    }

    const matching = await tx
      .select()
      .from(licenseActivations)
      .where(and(...conditions));

    if (matching.length === 0) {
      return {
        httpStatus: 404,
        licenseId: license.id,
        productIdentifier: product.identifier,
        normalizedDomain: domainResult.normalized,
        body: {
          success: false,
          status: 'activation_not_found',
          message: 'No active binding found for this domain and installation.',
          data: null,
        },
      };
    }

    for (const binding of matching) {
      await tx
        .update(licenseActivations)
        .set({ status: 'deactivated', deactivatedAt: new Date() })
        .where(eq(licenseActivations.id, binding.id));
    }

    const activeCountRes = await tx
      .select({ total: count() })
      .from(licenseActivations)
      .where(and(eq(licenseActivations.licenseId, license.id), eq(licenseActivations.status, 'active')));

    return {
      httpStatus: 200,
      licenseId: license.id,
      productIdentifier: product.identifier,
      normalizedDomain: domainResult.normalized,
      body: {
        success: true,
        status: 'deactivated',
        message: 'License deactivated successfully for the specified domain.',
        data: {
          product: product.name,
          domain: domainResult.normalized,
          deactivated_count: matching.length,
          activation_limit: license.activationLimit,
          activations_used: Number(activeCountRes[0]?.total ?? 0),
        },
      },
    };
  });
}

export async function getLicenseDetails(
  input: { licenseKey: string; productIdentifier: string },
  ctx: RequestContext
): Promise<ServiceResult> {
  const cleanIdentifier = input.productIdentifier.trim().toLowerCase();
  const keyHash = hashValue(normalizeLicenseKey(input.licenseKey));

  const productRows = await db
    .select()
    .from(products)
    .where(eq(products.identifier, cleanIdentifier))
    .limit(1);

  if (productRows.length === 0) {
    return {
      httpStatus: 404,
      productIdentifier: cleanIdentifier,
      body: {
        success: false,
        status: 'product_not_found',
        message: 'Product identifier was not found.',
        data: null,
      },
    };
  }

  const product = productRows[0];

  if (ctx.scopedProductId && ctx.scopedProductId !== product.id) {
    return {
      httpStatus: 403,
      productIdentifier: product.identifier,
      body: {
        success: false,
        status: 'product_scope_mismatch',
        message: 'API credential is not authorized for this product.',
        data: null,
      },
    };
  }

  const licenseRows = await db
    .select()
    .from(licenses)
    .where(and(eq(licenses.keyHash, keyHash), eq(licenses.productId, product.id)))
    .limit(1);

  if (licenseRows.length === 0) {
    return {
      httpStatus: 404,
      productIdentifier: product.identifier,
      body: {
        success: false,
        status: 'invalid_license',
        message: 'License key was not found for this product.',
        data: null,
      },
    };
  }

  const license = licenseRows[0];
  const activations = await db
    .select({
      domain: licenseActivations.domain,
      installation_id: licenseActivations.installationId,
      environment: licenseActivations.environment,
      app_version: licenseActivations.appVersion,
      status: licenseActivations.status,
      activated_at: licenseActivations.activatedAt,
      last_seen_at: licenseActivations.lastSeenAt,
    })
    .from(licenseActivations)
    .where(eq(licenseActivations.licenseId, license.id))
    .orderBy(desc(licenseActivations.activatedAt));

  const renewals = await db
    .select({
      new_expires_at: licenseRenewals.newExpiresAt,
      duration_days: licenseRenewals.durationDays,
      source: licenseRenewals.source,
      reference: licenseRenewals.reference,
      created_at: licenseRenewals.createdAt,
    })
    .from(licenseRenewals)
    .where(eq(licenseRenewals.licenseId, license.id))
    .orderBy(desc(licenseRenewals.createdAt))
    .limit(10);

  const activeCount = activations.filter((a) => a.status === 'active').length;

  return {
    httpStatus: 200,
    licenseId: license.id,
    productIdentifier: product.identifier,
    body: {
      success: true,
      status: isLicenseExpired(license.expiresAt) && license.status === 'active' ? 'expired' : license.status,
      message: 'License details retrieved successfully.',
      data: {
        license_key_masked: maskLicenseKey(license.keyPrefix, license.keyLast4),
        product: product.name,
        product_identifier: product.identifier,
        license_status: isLicenseExpired(license.expiresAt) && license.status === 'active' ? 'expired' : license.status,
        expires_at: license.expiresAt ? license.expiresAt.toISOString() : null,
        activation_limit: license.activationLimit,
        activations_used: activeCount,
        activations: activations.map((a) => ({
          ...a,
          activated_at: a.activated_at.toISOString(),
          last_seen_at: a.last_seen_at.toISOString(),
        })),
        recent_renewals: renewals.map((r) => ({
          ...r,
          new_expires_at: r.new_expires_at.toISOString(),
          created_at: r.created_at.toISOString(),
        })),
      },
    },
  };
}

export async function renewLicense(
  input: {
    licenseId?: number;
    licenseKey?: string;
    productIdentifier?: string;
    durationDays: number;
    source: 'api' | 'admin' | 'billing';
    reference?: string;
    notes?: string;
    performedBy: string;
  },
  ctx?: { scopedProductId?: number | null }
): Promise<ServiceResult> {
  return await db.transaction(async (tx) => {
    let licenseRows;

    if (input.licenseId) {
      licenseRows = await tx
        .select()
        .from(licenses)
        .where(eq(licenses.id, input.licenseId))
        .for('update')
        .limit(1);
    } else if (input.licenseKey && input.productIdentifier) {
      const productRows = await tx
        .select()
        .from(products)
        .where(eq(products.identifier, input.productIdentifier.trim().toLowerCase()))
        .limit(1);
      if (productRows.length === 0) {
        return {
          httpStatus: 404,
          productIdentifier: input.productIdentifier,
          body: {
            success: false,
            status: 'product_not_found',
            message: 'Product identifier was not found.',
            data: null,
          },
        };
      }
      if (ctx?.scopedProductId && ctx.scopedProductId !== productRows[0].id) {
        return {
          httpStatus: 403,
          productIdentifier: productRows[0].identifier,
          body: {
            success: false,
            status: 'product_scope_mismatch',
            message: 'API credential is not authorized for this product.',
            data: null,
          },
        };
      }
      const keyHash = hashValue(normalizeLicenseKey(input.licenseKey));
      licenseRows = await tx
        .select()
        .from(licenses)
        .where(and(eq(licenses.keyHash, keyHash), eq(licenses.productId, productRows[0].id)))
        .for('update')
        .limit(1);
    } else {
      return {
        httpStatus: 422,
        body: {
          success: false,
          status: 'validation_error',
          message: 'Either license_id or license_key with product_identifier is required.',
          data: null,
        },
      };
    }

    if (!licenseRows || licenseRows.length === 0) {
      return {
        httpStatus: 404,
        body: {
          success: false,
          status: 'invalid_license',
          message: 'License was not found.',
          data: null,
        },
      };
    }

    const license = licenseRows[0];
    if (license.status === 'revoked') {
      return {
        httpStatus: 403,
        licenseId: license.id,
        body: {
          success: false,
          status: 'revoked',
          message: 'Revoked licenses cannot be renewed.',
          data: null,
        },
      };
    }

    const now = Date.now();
    const baseMs = license.expiresAt && license.expiresAt.getTime() > now
      ? license.expiresAt.getTime()
      : now;
    const newExpiresAt = new Date(baseMs + input.durationDays * 86_400_000);
    const nextStatus = license.status === 'expired' ? 'active' : license.status;

    await tx
      .update(licenses)
      .set({
        expiresAt: newExpiresAt,
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(licenses.id, license.id));

    await tx.insert(licenseRenewals).values({
      licenseId: license.id,
      previousExpiresAt: license.expiresAt,
      newExpiresAt,
      durationDays: input.durationDays,
      source: input.source,
      reference: input.reference ?? '',
      notes: input.notes ?? '',
      performedBy: input.performedBy,
    });

    const [product] = await tx.select().from(products).where(eq(products.id, license.productId)).limit(1);

    return {
      httpStatus: 200,
      licenseId: license.id,
      productIdentifier: product?.identifier ?? '',
      body: {
        success: true,
        status: nextStatus,
        message: `License renewed for ${input.durationDays} days.`,
        data: {
          product: product?.name ?? '',
          license_status: nextStatus,
          previous_expires_at: license.expiresAt ? license.expiresAt.toISOString() : null,
          expires_at: newExpiresAt.toISOString(),
          duration_days: input.durationDays,
        },
      },
    };
  });
}
