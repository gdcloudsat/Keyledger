import { Router } from 'express';
import { z } from 'zod';
import { and, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  apiCredentials,
  auditLogs,
  customers,
  licenseActivations,
  licenseRenewals,
  licenses,
  licenseVerificationLogs,
  products,
  productVersions,
  systemSettings,
  users,
} from '../db/schema.ts';
import {
  computeHmacSignature,
  decryptSecret,
  encryptSecret,
  generateApiCredentialPair,
  generateLicenseKey,
  generateNonce,
  hashValue,
  maskLicenseKey,
} from '../lib/crypto.ts';
import { extractClientIp, normalizeDomain } from '../lib/domain.ts';
import { requireAdminAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { renewLicense, writeAuditLog } from '../services/licensingService.ts';
import { seedStarterData } from '../db/seed.ts';

const router = Router();

// All admin routes require verified Firebase Auth token
router.use(requireAdminAuth);

// Current admin session info
router.get('/me', (req: AuthRequest, res) => {
  res.json({ success: true, data: req.adminUser });
});

// Idempotent starter catalog initialization (only populates when empty)
router.post('/bootstrap-catalog', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  try {
    const result = await seedStarterData(req.adminUser?.email || 'admin');
    res.json({ success: true, data: result });
  } catch (error) {
    console.error('POST /api/admin/bootstrap-catalog error:', error);
    res.status(500).json({ success: false, message: 'Failed to initialize starter catalog.' });
  }
});

// Dashboard KPIs & charts
router.get('/dashboard', async (_req, res) => {
  try {
    const [
      prodCount,
      custCount,
      licTotal,
      licActive,
      licExpired,
      licSuspended,
      licRevoked,
      actTotal,
    ] = await Promise.all([
      db.select({ total: count() }).from(products),
      db.select({ total: count() }).from(customers),
      db.select({ total: count() }).from(licenses),
      db.select({ total: count() }).from(licenses).where(eq(licenses.status, 'active')),
      db.select({ total: count() }).from(licenses).where(eq(licenses.status, 'expired')),
      db.select({ total: count() }).from(licenses).where(eq(licenses.status, 'suspended')),
      db.select({ total: count() }).from(licenses).where(eq(licenses.status, 'revoked')),
      db.select({ total: count() }).from(licenseActivations).where(eq(licenseActivations.status, 'active')),
    ]);

    const recentVerifications = await db
      .select({
        id: licenseVerificationLogs.id,
        productIdentifier: licenseVerificationLogs.productIdentifier,
        endpoint: licenseVerificationLogs.endpoint,
        domain: licenseVerificationLogs.domain,
        httpStatus: licenseVerificationLogs.httpStatus,
        resultStatus: licenseVerificationLogs.resultStatus,
        success: licenseVerificationLogs.success,
        signatureValid: licenseVerificationLogs.signatureValid,
        message: licenseVerificationLogs.message,
        latencyMs: licenseVerificationLogs.latencyMs,
        createdAt: licenseVerificationLogs.createdAt,
      })
      .from(licenseVerificationLogs)
      .orderBy(desc(licenseVerificationLogs.createdAt))
      .limit(12);

    const productBreakdown = await db
      .select({
        id: products.id,
        name: products.name,
        identifier: products.identifier,
        status: products.status,
        currentVersion: products.currentVersion,
        licenseCount: count(licenses.id),
      })
      .from(products)
      .leftJoin(licenses, eq(products.id, licenses.productId))
      .groupBy(products.id)
      .orderBy(desc(count(licenses.id)));

    const dailyActivity = await db.execute<{
      day: string;
      total: string;
      successful: string;
    }>(sql`
      SELECT
        to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
        count(*)::text AS total,
        count(*) FILTER (WHERE success = true)::text AS successful
      FROM license_verification_logs
      WHERE created_at >= NOW() - INTERVAL '14 days'
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    res.json({
      success: true,
      data: {
        stats: {
          totalProducts: Number(prodCount[0]?.total ?? 0),
          totalCustomers: Number(custCount[0]?.total ?? 0),
          totalLicenses: Number(licTotal[0]?.total ?? 0),
          activeLicenses: Number(licActive[0]?.total ?? 0),
          expiredLicenses: Number(licExpired[0]?.total ?? 0),
          suspendedLicenses: Number(licSuspended[0]?.total ?? 0),
          revokedLicenses: Number(licRevoked[0]?.total ?? 0),
          activeActivations: Number(actTotal[0]?.total ?? 0),
        },
        recentVerifications,
        productBreakdown: productBreakdown.map((p) => ({
          ...p,
          licenseCount: Number(p.licenseCount),
        })),
        dailyActivity: dailyActivity.rows.map((r) => ({
          day: r.day,
          total: Number(r.total),
          successful: Number(r.successful),
        })),
      },
    });
  } catch (error) {
    console.error('GET /api/admin/dashboard error:', error);
    res.status(500).json({ success: false, message: 'Failed to load dashboard metrics.' });
  }
});

// ================= PRODUCTS =================
const productSchema = z.object({
  name: z.string().min(2).max(120),
  identifier: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Identifier must be lowercase alphanumeric with hyphens'),
  description: z.string().max(1000).optional().default(''),
  currentVersion: z.string().min(1).max(40).optional().default('1.0.0'),
  status: z.enum(['active', 'inactive']).optional().default('active'),
  maxActivations: z.number().int().min(1).max(1000).optional().default(3),
  licenseDurationDays: z.number().int().min(1).max(36500).optional().default(365),
  gracePeriodDays: z.number().int().min(0).max(90).optional().default(7),
  allowOfflineVerification: z.boolean().optional().default(false),
  requireHmac: z.boolean().optional().default(true),
});

router.get('/products', async (req, res) => {
  try {
    const search = String(req.query.search ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const conditions = [];
    if (search) {
      conditions.push(or(ilike(products.name, `%${search}%`), ilike(products.identifier, `%${search}%`)));
    }
    if (status === 'active' || status === 'inactive') {
      conditions.push(eq(products.status, status));
    }

    const rows = await db
      .select({
        id: products.id,
        name: products.name,
        identifier: products.identifier,
        description: products.description,
        currentVersion: products.currentVersion,
        status: products.status,
        maxActivations: products.maxActivations,
        licenseDurationDays: products.licenseDurationDays,
        gracePeriodDays: products.gracePeriodDays,
        allowOfflineVerification: products.allowOfflineVerification,
        requireHmac: products.requireHmac,
        createdAt: products.createdAt,
        updatedAt: products.updatedAt,
        licenseCount: count(licenses.id),
      })
      .from(products)
      .leftJoin(licenses, eq(products.id, licenses.productId))
      .where(conditions.length ? and(...conditions) : undefined)
      .groupBy(products.id)
      .orderBy(desc(products.createdAt));

    res.json({
      success: true,
      data: rows.map((r) => ({ ...r, licenseCount: Number(r.licenseCount) })),
    });
  } catch (error) {
    console.error('GET /api/admin/products error:', error);
    res.status(500).json({ success: false, message: 'Failed to load products.' });
  }
});

router.post('/products', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid product details.', errors: parsed.error.flatten().fieldErrors });
    return;
  }

  try {
    const [created] = await db.transaction(async (tx) => {
      const inserted = await tx.insert(products).values(parsed.data).returning();
      await tx.insert(productVersions).values({
        productId: inserted[0].id,
        version: parsed.data.currentVersion,
        releaseChannel: 'stable',
        releaseNotes: 'Initial release',
        minSupported: true,
      });
      return inserted;
    });

    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'product.created',
      entityType: 'product',
      entityId: created.id,
      description: `Created product ${created.name} (${created.identifier})`,
      ipAddress: extractClientIp(req),
    });

    res.status(201).json({ success: true, data: created });
  } catch (error: unknown) {
    const code = (error as { code?: string; cause?: { code?: string } })?.code || (error as { cause?: { code?: string } })?.cause?.code;
    if (code === '23505') {
      res.status(409).json({ success: false, message: 'A product with that identifier already exists.' });
      return;
    }
    console.error('POST /api/admin/products error:', error);
    res.status(500).json({ success: false, message: 'Failed to create product.' });
  }
});

router.patch('/products/:id', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ success: false, message: 'Invalid product ID.' });
    return;
  }
  const parsed = productSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid product update.', errors: parsed.error.flatten().fieldErrors });
    return;
  }
  try {
    const [updated] = await db
      .update(products)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(products.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, message: 'Product not found.' });
      return;
    }
    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'product.updated',
      entityType: 'product',
      entityId: updated.id,
      description: `Updated product ${updated.name}`,
      ipAddress: extractClientIp(req),
      changes: parsed.data,
    });
    res.json({ success: true, data: updated });
  } catch (error) {
    console.error('PATCH /api/admin/products/:id error:', error);
    res.status(500).json({ success: false, message: 'Failed to update product.' });
  }
});

router.get('/products/:id/versions', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ success: false, message: 'Invalid product ID.' });
    return;
  }
  try {
    const rows = await db
      .select()
      .from(productVersions)
      .where(eq(productVersions.productId, id))
      .orderBy(desc(productVersions.releasedAt));
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('GET /api/admin/products/:id/versions error:', error);
    res.status(500).json({ success: false, message: 'Failed to load versions.' });
  }
});

router.post('/products/:id/versions', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    version: z.string().min(1).max(40),
    releaseChannel: z.enum(['stable', 'beta', 'lts']).default('stable'),
    releaseNotes: z.string().max(1000).default(''),
    minSupported: z.boolean().default(false),
    setAsCurrent: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid version payload.' });
    return;
  }
  try {
    const created = await db.transaction(async (tx) => {
      const [ver] = await tx
        .insert(productVersions)
        .values({
          productId: id,
          version: parsed.data.version,
          releaseChannel: parsed.data.releaseChannel,
          releaseNotes: parsed.data.releaseNotes,
          minSupported: parsed.data.minSupported,
        })
        .returning();
      if (parsed.data.setAsCurrent) {
        await tx
          .update(products)
          .set({ currentVersion: parsed.data.version, updatedAt: new Date() })
          .where(eq(products.id, id));
      }
      return ver;
    });
    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'product_version.created',
      entityType: 'product_version',
      entityId: created.id,
      description: `Published version ${created.version} (${created.releaseChannel})`,
      ipAddress: extractClientIp(req),
    });
    res.status(201).json({ success: true, data: created });
  } catch (error: unknown) {
    const code = (error as { code?: string; cause?: { code?: string } })?.code || (error as { cause?: { code?: string } })?.cause?.code;
    if (code === '23505') {
      res.status(409).json({ success: false, message: 'Version already exists for this product.' });
      return;
    }
    console.error('POST /api/admin/products/:id/versions error:', error);
    res.status(500).json({ success: false, message: 'Failed to create version.' });
  }
});

// ================= CUSTOMERS =================
const customerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(180),
  company: z.string().max(140).optional().default(''),
  phone: z.string().max(40).optional().default(''),
  country: z.string().max(80).optional().default(''),
  status: z.enum(['active', 'inactive']).optional().default('active'),
  notes: z.string().max(1000).optional().default(''),
});

router.get('/customers', async (req, res) => {
  try {
    const search = String(req.query.search ?? '').trim();
    const rows = await db
      .select({
        id: customers.id,
        name: customers.name,
        email: customers.email,
        company: customers.company,
        phone: customers.phone,
        country: customers.country,
        status: customers.status,
        notes: customers.notes,
        createdAt: customers.createdAt,
        licenseCount: count(licenses.id),
      })
      .from(customers)
      .leftJoin(licenses, eq(customers.id, licenses.customerId))
      .where(
        search
          ? or(
              ilike(customers.name, `%${search}%`),
              ilike(customers.email, `%${search}%`),
              ilike(customers.company, `%${search}%`)
            )
          : undefined
      )
      .groupBy(customers.id)
      .orderBy(desc(customers.createdAt));

    res.json({
      success: true,
      data: rows.map((r) => ({ ...r, licenseCount: Number(r.licenseCount) })),
    });
  } catch (error) {
    console.error('GET /api/admin/customers error:', error);
    res.status(500).json({ success: false, message: 'Failed to load customers.' });
  }
});

router.get('/customers/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ success: false, message: 'Invalid customer ID.' });
    return;
  }
  try {
    const [customer] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
    if (!customer) {
      res.status(404).json({ success: false, message: 'Customer not found.' });
      return;
    }

    const customerLicenses = await db
      .select({
        id: licenses.id,
        keyPrefix: licenses.keyPrefix,
        keyLast4: licenses.keyLast4,
        status: licenses.status,
        activationLimit: licenses.activationLimit,
        expiresAt: licenses.expiresAt,
        productName: products.name,
        productIdentifier: products.identifier,
      })
      .from(licenses)
      .innerJoin(products, eq(licenses.productId, products.id))
      .where(eq(licenses.customerId, id))
      .orderBy(desc(licenses.createdAt));

    res.json({
      success: true,
      data: {
        ...customer,
        licenses: customerLicenses.map((l) => ({
          ...l,
          maskedKey: maskLicenseKey(l.keyPrefix, l.keyLast4),
        })),
      },
    });
  } catch (error) {
    console.error('GET /api/admin/customers/:id error:', error);
    res.status(500).json({ success: false, message: 'Failed to load customer profile.' });
  }
});

router.post('/customers', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const parsed = customerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid customer data.', errors: parsed.error.flatten().fieldErrors });
    return;
  }
  try {
    const [created] = await db
      .insert(customers)
      .values({ ...parsed.data, email: parsed.data.email.toLowerCase() })
      .returning();

    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'customer.created',
      entityType: 'customer',
      entityId: created.id,
      description: `Added customer ${created.name} (${created.email})`,
      ipAddress: extractClientIp(req),
    });

    res.status(201).json({ success: true, data: created });
  } catch (error: unknown) {
    const code = (error as { code?: string; cause?: { code?: string } })?.code || (error as { cause?: { code?: string } })?.cause?.code;
    if (code === '23505') {
      res.status(409).json({ success: false, message: 'A customer with this email already exists.' });
      return;
    }
    console.error('POST /api/admin/customers error:', error);
    res.status(500).json({ success: false, message: 'Failed to create customer.' });
  }
});

router.patch('/customers/:id', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = customerSchema.partial().safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid customer update.' });
    return;
  }
  try {
    const updatePayload = parsed.data.email
      ? { ...parsed.data, email: parsed.data.email.toLowerCase(), updatedAt: new Date() }
      : { ...parsed.data, updatedAt: new Date() };
    const [updated] = await db
      .update(customers)
      .set(updatePayload)
      .where(eq(customers.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, message: 'Customer not found.' });
      return;
    }
    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'customer.updated',
      entityType: 'customer',
      entityId: updated.id,
      description: `Updated customer ${updated.name}`,
      ipAddress: extractClientIp(req),
    });
    res.json({ success: true, data: updated });
  } catch (error) {
    console.error('PATCH /api/admin/customers/:id error:', error);
    res.status(500).json({ success: false, message: 'Failed to update customer.' });
  }
});

// ================= LICENSES =================
router.get('/licenses', async (req, res) => {
  try {
    const search = String(req.query.search ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const productIdParam = req.query.productId ? Number(req.query.productId) : null;

    const conditions = [];
    if (status && ['active', 'inactive', 'expired', 'suspended', 'revoked'].includes(status)) {
      conditions.push(eq(licenses.status, status));
    }
    if (productIdParam && Number.isInteger(productIdParam)) {
      conditions.push(eq(licenses.productId, productIdParam));
    }
    if (search) {
      conditions.push(
        or(
          ilike(licenses.keyLast4, `%${search}%`),
          ilike(licenses.keyPrefix, `%${search}%`),
          ilike(customers.name, `%${search}%`),
          ilike(customers.email, `%${search}%`),
          ilike(products.name, `%${search}%`)
        )
      );
    }

    const rows = await db
      .select({
        id: licenses.id,
        productId: licenses.productId,
        productName: products.name,
        productIdentifier: products.identifier,
        customerId: licenses.customerId,
        customerName: customers.name,
        customerEmail: customers.email,
        keyPrefix: licenses.keyPrefix,
        keyLast4: licenses.keyLast4,
        status: licenses.status,
        activationLimit: licenses.activationLimit,
        expiresAt: licenses.expiresAt,
        notes: licenses.notes,
        lastVerifiedAt: licenses.lastVerifiedAt,
        createdAt: licenses.createdAt,
        activationsUsed: sql<string>`(SELECT count(*) FROM license_activations a WHERE a.license_id = ${licenses.id} AND a.status = 'active')`,
      })
      .from(licenses)
      .innerJoin(products, eq(licenses.productId, products.id))
      .innerJoin(customers, eq(licenses.customerId, customers.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(licenses.createdAt));

    res.json({
      success: true,
      data: rows.map((r) => ({
        ...r,
        maskedKey: maskLicenseKey(r.keyPrefix, r.keyLast4),
        activationsUsed: Number(r.activationsUsed),
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/licenses error:', error);
    res.status(500).json({ success: false, message: 'Failed to load licenses.' });
  }
});

router.get('/licenses/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ success: false, message: 'Invalid license ID.' });
    return;
  }
  try {
    const [lic] = await db
      .select({
        id: licenses.id,
        productId: licenses.productId,
        productName: products.name,
        productIdentifier: products.identifier,
        customerId: licenses.customerId,
        customerName: customers.name,
        customerEmail: customers.email,
        keyPrefix: licenses.keyPrefix,
        keyLast4: licenses.keyLast4,
        keyCipher: licenses.keyCipher,
        status: licenses.status,
        activationLimit: licenses.activationLimit,
        expiresAt: licenses.expiresAt,
        notes: licenses.notes,
        suspendedReason: licenses.suspendedReason,
        revokedReason: licenses.revokedReason,
        lastVerifiedAt: licenses.lastVerifiedAt,
        createdAt: licenses.createdAt,
      })
      .from(licenses)
      .innerJoin(products, eq(licenses.productId, products.id))
      .innerJoin(customers, eq(licenses.customerId, customers.id))
      .where(eq(licenses.id, id))
      .limit(1);

    if (!lic) {
      res.status(404).json({ success: false, message: 'License not found.' });
      return;
    }

    const [activations, renewals, logs] = await Promise.all([
      db
        .select()
        .from(licenseActivations)
        .where(eq(licenseActivations.licenseId, id))
        .orderBy(desc(licenseActivations.activatedAt)),
      db
        .select()
        .from(licenseRenewals)
        .where(eq(licenseRenewals.licenseId, id))
        .orderBy(desc(licenseRenewals.createdAt)),
      db
        .select()
        .from(licenseVerificationLogs)
        .where(eq(licenseVerificationLogs.licenseId, id))
        .orderBy(desc(licenseVerificationLogs.createdAt))
        .limit(20),
    ]);

    const revealedKey = decryptSecret(lic.keyCipher);

    res.json({
      success: true,
      data: {
        id: lic.id,
        productId: lic.productId,
        productName: lic.productName,
        productIdentifier: lic.productIdentifier,
        customerId: lic.customerId,
        customerName: lic.customerName,
        customerEmail: lic.customerEmail,
        maskedKey: maskLicenseKey(lic.keyPrefix, lic.keyLast4),
        licenseKey: revealedKey,
        status: lic.status,
        activationLimit: lic.activationLimit,
        expiresAt: lic.expiresAt,
        notes: lic.notes,
        suspendedReason: lic.suspendedReason,
        revokedReason: lic.revokedReason,
        lastVerifiedAt: lic.lastVerifiedAt,
        createdAt: lic.createdAt,
        activations,
        renewals,
        verificationLogs: logs,
      },
    });
  } catch (error) {
    console.error('GET /api/admin/licenses/:id error:', error);
    res.status(500).json({ success: false, message: 'Failed to load license details.' });
  }
});

router.post('/licenses', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const schema = z.object({
    productId: z.number().int().positive(),
    customerId: z.number().int().positive(),
    activationLimit: z.number().int().min(1).max(1000).optional(),
    durationDays: z.number().int().min(1).max(36500).optional(),
    lifetime: z.boolean().optional().default(false),
    keyPrefix: z.string().min(2).max(6).optional().default('KLDG'),
    notes: z.string().max(1000).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid license payload.', errors: parsed.error.flatten().fieldErrors });
    return;
  }

  try {
    const [product] = await db.select().from(products).where(eq(products.id, parsed.data.productId)).limit(1);
    const [customer] = await db.select().from(customers).where(eq(customers.id, parsed.data.customerId)).limit(1);
    if (!product || !customer) {
      res.status(404).json({ success: false, message: 'Selected product or customer does not exist.' });
      return;
    }

    const rawKey = generateLicenseKey(parsed.data.keyPrefix);
    const keyHash = hashValue(rawKey);
    const keyPrefix = rawKey.split('-')[0];
    const keyLast4 = rawKey.slice(-4);
    const days = parsed.data.durationDays ?? product.licenseDurationDays;
    const expiresAt = parsed.data.lifetime ? null : new Date(Date.now() + days * 86_400_000);

    const [created] = await db
      .insert(licenses)
      .values({
        productId: product.id,
        customerId: customer.id,
        keyHash,
        keyPrefix,
        keyLast4,
        keyCipher: encryptSecret(rawKey),
        status: 'active',
        activationLimit: parsed.data.activationLimit ?? product.maxActivations,
        expiresAt,
        notes: parsed.data.notes,
      })
      .returning();

    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'license.created',
      entityType: 'license',
      entityId: created.id,
      description: `Issued license ${maskLicenseKey(keyPrefix, keyLast4)} for ${product.name} to ${customer.email}`,
      ipAddress: extractClientIp(req),
    });

    res.status(201).json({
      success: true,
      data: {
        id: created.id,
        licenseKey: rawKey, // Returned in full on creation so admin can deliver it securely
        maskedKey: maskLicenseKey(keyPrefix, keyLast4),
        status: created.status,
        activationLimit: created.activationLimit,
        expiresAt: created.expiresAt,
        productName: product.name,
        productIdentifier: product.identifier,
        customerName: customer.name,
      },
    });
  } catch (error) {
    console.error('POST /api/admin/licenses error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate license.' });
  }
});

router.post('/licenses/:id/renew', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    durationDays: z.number().int().min(1).max(3650),
    reference: z.string().max(128).optional(),
    notes: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid renewal payload.' });
    return;
  }

  try {
    const result = await renewLicense({
      licenseId: id,
      durationDays: parsed.data.durationDays,
      source: 'admin',
      reference: parsed.data.reference,
      notes: parsed.data.notes,
      performedBy: req.adminUser?.email || 'admin',
    });
    if (result.body.success) {
      await writeAuditLog({
        actorId: req.adminUser?.id,
        actorEmail: req.adminUser?.email || 'admin',
        action: 'license.renewed',
        entityType: 'license',
        entityId: id,
        description: `Renewed license #${id} by ${parsed.data.durationDays} days`,
        ipAddress: extractClientIp(req),
      });
    }
    res.status(result.httpStatus).json(result.body);
  } catch (error) {
    console.error('POST /api/admin/licenses/:id/renew error:', error);
    res.status(500).json({ success: false, message: 'Failed to renew license.' });
  }
});

router.post('/licenses/:id/status', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['active', 'inactive', 'suspended', 'revoked']),
    reason: z.string().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid status change.' });
    return;
  }

  try {
    const updateData: Record<string, unknown> = {
      status: parsed.data.status,
      updatedAt: new Date(),
    };
    if (parsed.data.status === 'suspended') updateData.suspendedReason = parsed.data.reason;
    if (parsed.data.status === 'revoked') updateData.revokedReason = parsed.data.reason;

    const [updated] = await db
      .update(licenses)
      .set(updateData)
      .where(eq(licenses.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ success: false, message: 'License not found.' });
      return;
    }

    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: `license.${parsed.data.status}`,
      entityType: 'license',
      entityId: id,
      description: `Set license #${id} status to ${parsed.data.status}${parsed.data.reason ? `: ${parsed.data.reason}` : ''}`,
      ipAddress: extractClientIp(req),
    });

    res.json({ success: true, data: updated });
  } catch (error) {
    console.error('POST /api/admin/licenses/:id/status error:', error);
    res.status(500).json({ success: false, message: 'Failed to update license status.' });
  }
});

// Manual domain activation from admin console
router.post('/licenses/:id/activations', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    domain: z.string().min(2).max(255),
    installationId: z.string().min(2).max(128).default('manual-admin'),
    environment: z.enum(['production', 'staging', 'local']).default('production'),
    appVersion: z.string().max(40).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid activation payload.' });
    return;
  }

  const domainRes = normalizeDomain(parsed.data.domain);
  if (!domainRes.valid) {
    res.status(422).json({ success: false, message: domainRes.error });
    return;
  }

  try {
    const created = await db.transaction(async (tx) => {
      const [lic] = await tx.select().from(licenses).where(eq(licenses.id, id)).for('update').limit(1);
      if (!lic) throw new Error('NOT_FOUND');

      const [activeCnt] = await tx
        .select({ total: count() })
        .from(licenseActivations)
        .where(and(eq(licenseActivations.licenseId, id), eq(licenseActivations.status, 'active')));

      if (Number(activeCnt?.total ?? 0) >= lic.activationLimit) {
        throw new Error('LIMIT_REACHED');
      }

      const [row] = await tx
        .insert(licenseActivations)
        .values({
          licenseId: id,
          domain: domainRes.normalized,
          rawDomain: domainRes.raw,
          installationId: parsed.data.installationId,
          environment: parsed.data.environment,
          appVersion: parsed.data.appVersion,
          ipAddress: extractClientIp(req),
          status: 'active',
        })
        .returning();
      return row;
    });

    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'activation.created_manual',
      entityType: 'license_activation',
      entityId: created.id,
      description: `Manually activated ${domainRes.normalized} on license #${id}`,
      ipAddress: extractClientIp(req),
    });

    res.status(201).json({ success: true, data: created });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      res.status(404).json({ success: false, message: 'License not found.' });
      return;
    }
    if (error instanceof Error && error.message === 'LIMIT_REACHED') {
      res.status(403).json({ success: false, message: 'License activation limit reached.' });
      return;
    }
    const code = (error as { code?: string; cause?: { code?: string } })?.code || (error as { cause?: { code?: string } })?.cause?.code;
    if (code === '23505') {
      res.status(409).json({ success: false, message: 'This domain and installation ID is already registered for this license.' });
      return;
    }
    console.error('POST /api/admin/licenses/:id/activations error:', error);
    res.status(500).json({ success: false, message: 'Failed to add manual activation.' });
  }
});

// ================= ACTIVATIONS =================
router.get('/activations', async (req, res) => {
  try {
    const search = String(req.query.search ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const conditions = [];
    if (status === 'active' || status === 'deactivated') {
      conditions.push(eq(licenseActivations.status, status));
    }
    if (search) {
      conditions.push(
        or(
          ilike(licenseActivations.domain, `%${search}%`),
          ilike(licenseActivations.installationId, `%${search}%`),
          ilike(products.name, `%${search}%`),
          ilike(customers.email, `%${search}%`)
        )
      );
    }

    const rows = await db
      .select({
        id: licenseActivations.id,
        licenseId: licenseActivations.licenseId,
        keyPrefix: licenses.keyPrefix,
        keyLast4: licenses.keyLast4,
        productName: products.name,
        customerEmail: customers.email,
        domain: licenseActivations.domain,
        rawDomain: licenseActivations.rawDomain,
        installationId: licenseActivations.installationId,
        environment: licenseActivations.environment,
        appVersion: licenseActivations.appVersion,
        ipAddress: licenseActivations.ipAddress,
        status: licenseActivations.status,
        activatedAt: licenseActivations.activatedAt,
        lastSeenAt: licenseActivations.lastSeenAt,
        deactivatedAt: licenseActivations.deactivatedAt,
      })
      .from(licenseActivations)
      .innerJoin(licenses, eq(licenseActivations.licenseId, licenses.id))
      .innerJoin(products, eq(licenses.productId, products.id))
      .innerJoin(customers, eq(licenses.customerId, customers.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(licenseActivations.activatedAt))
      .limit(200);

    res.json({
      success: true,
      data: rows.map((r) => ({ ...r, maskedKey: maskLicenseKey(r.keyPrefix, r.keyLast4) })),
    });
  } catch (error) {
    console.error('GET /api/admin/activations error:', error);
    res.status(500).json({ success: false, message: 'Failed to load activations.' });
  }
});

router.post('/activations/:id/deactivate', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ success: false, message: 'Invalid activation ID.' });
    return;
  }
  try {
    const [updated] = await db
      .update(licenseActivations)
      .set({ status: 'deactivated', deactivatedAt: new Date() })
      .where(eq(licenseActivations.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, message: 'Activation not found.' });
      return;
    }
    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'activation.deactivated_manual',
      entityType: 'license_activation',
      entityId: id,
      description: `Manually deactivated domain ${updated.domain}`,
      ipAddress: extractClientIp(req),
    });
    res.json({ success: true, data: updated });
  } catch (error) {
    console.error('POST /api/admin/activations/:id/deactivate error:', error);
    res.status(500).json({ success: false, message: 'Failed to deactivate domain.' });
  }
});

// ================= API CREDENTIALS =================
router.get('/api-credentials', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: apiCredentials.id,
        name: apiCredentials.name,
        productId: apiCredentials.productId,
        productName: products.name,
        keyId: apiCredentials.keyId,
        secretPrefix: apiCredentials.secretPrefix,
        scopes: apiCredentials.scopes,
        requireHmac: apiCredentials.requireHmac,
        status: apiCredentials.status,
        lastUsedAt: apiCredentials.lastUsedAt,
        expiresAt: apiCredentials.expiresAt,
        createdBy: apiCredentials.createdBy,
        createdAt: apiCredentials.createdAt,
        revokedAt: apiCredentials.revokedAt,
      })
      .from(apiCredentials)
      .leftJoin(products, eq(apiCredentials.productId, products.id))
      .orderBy(desc(apiCredentials.createdAt));

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('GET /api/admin/api-credentials error:', error);
    res.status(500).json({ success: false, message: 'Failed to load API credentials.' });
  }
});

router.post('/api-credentials', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(100),
    productId: z.number().int().positive().nullable().optional(),
    scopes: z.array(z.string()).min(1).default(['activate', 'verify', 'deactivate', 'details', 'renew', 'products']),
    requireHmac: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid credential payload.' });
    return;
  }
  try {
    const pair = generateApiCredentialPair();
    const [created] = await db
      .insert(apiCredentials)
      .values({
        name: parsed.data.name,
        productId: parsed.data.productId ?? null,
        keyId: pair.keyId,
        secretHash: pair.secretHash,
        secretPrefix: pair.secretPrefix,
        secretCipher: pair.secretCipher,
        scopes: parsed.data.scopes,
        requireHmac: parsed.data.requireHmac,
        status: 'active',
        createdBy: req.adminUser?.email || 'admin',
      })
      .returning();

    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'api_credential.created',
      entityType: 'api_credential',
      entityId: created.id,
      description: `Created API credential "${created.name}" (${created.keyId})`,
      ipAddress: extractClientIp(req),
    });

    res.status(201).json({
      success: true,
      data: {
        id: created.id,
        name: created.name,
        keyId: created.keyId,
        secret: pair.secret, // Show once
        secretPrefix: created.secretPrefix,
        scopes: created.scopes,
        requireHmac: created.requireHmac,
        status: created.status,
      },
    });
  } catch (error) {
    console.error('POST /api/admin/api-credentials error:', error);
    res.status(500).json({ success: false, message: 'Failed to create API credential.' });
  }
});

router.post('/api-credentials/:id/revoke', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ success: false, message: 'Invalid credential ID.' });
    return;
  }
  try {
    const [updated] = await db
      .update(apiCredentials)
      .set({ status: 'revoked', revokedAt: new Date() })
      .where(eq(apiCredentials.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, message: 'Credential not found.' });
      return;
    }
    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'api_credential.revoked',
      entityType: 'api_credential',
      entityId: id,
      description: `Revoked API credential ${updated.keyId}`,
      ipAddress: extractClientIp(req),
    });
    res.json({ success: true, data: { id: updated.id, status: updated.status } });
  } catch (error) {
    console.error('POST /api/admin/api-credentials/:id/revoke error:', error);
    res.status(500).json({ success: false, message: 'Failed to revoke API credential.' });
  }
});

// ================= PLAYGROUND HMAC SIGNING HELPER (ADMIN ONLY) =================
router.post('/playground/sign', requireRole(['super_admin', 'admin']), async (req, res) => {
  const schema = z.object({
    keyId: z.string().min(4),
    method: z.enum(['GET', 'POST']),
    path: z.string().startsWith('/api/v1/'),
    rawBody: z.string().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid sign request.' });
    return;
  }
  try {
    const [cred] = await db
      .select()
      .from(apiCredentials)
      .where(eq(apiCredentials.keyId, parsed.data.keyId))
      .limit(1);
    if (!cred || cred.status !== 'active') {
      res.status(404).json({ success: false, message: 'Active API credential not found.' });
      return;
    }
    const secret = decryptSecret(cred.secretCipher);
    if (!secret) {
      res.status(422).json({
        success: false,
        message: 'Signing secret is unavailable for this credential (rotate or create a new credential).',
      });
      return;
    }
    const timestamp = String(Math.floor(Date.now() / 1000));
    const nonce = generateNonce();
    const signature = computeHmacSignature({
      secret,
      method: parsed.data.method,
      path: parsed.data.path,
      timestamp,
      nonce,
      rawBody: parsed.data.rawBody,
    });
    res.json({
      success: true,
      data: {
        timestamp,
        nonce,
        signature,
      },
    });
  } catch (error) {
    console.error('POST /api/admin/playground/sign error:', error);
    res.status(500).json({ success: false, message: 'Failed to sign playground request.' });
  }
});

// ================= LOGS =================
router.get('/verification-logs', async (req, res) => {
  try {
    const search = String(req.query.search ?? '').trim();
    const resultFilter = String(req.query.result ?? '').trim();
    const conditions = [];
    if (resultFilter === 'success') conditions.push(eq(licenseVerificationLogs.success, true));
    if (resultFilter === 'failed') conditions.push(eq(licenseVerificationLogs.success, false));
    if (search) {
      conditions.push(
        or(
          ilike(licenseVerificationLogs.domain, `%${search}%`),
          ilike(licenseVerificationLogs.productIdentifier, `%${search}%`),
          ilike(licenseVerificationLogs.endpoint, `%${search}%`),
          ilike(licenseVerificationLogs.resultStatus, `%${search}%`)
        )
      );
    }

    const rows = await db
      .select()
      .from(licenseVerificationLogs)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(licenseVerificationLogs.createdAt))
      .limit(200);

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('GET /api/admin/verification-logs error:', error);
    res.status(500).json({ success: false, message: 'Failed to load verification logs.' });
  }
});

router.get('/audit-logs', async (req, res) => {
  try {
    const search = String(req.query.search ?? '').trim();
    const rows = await db
      .select()
      .from(auditLogs)
      .where(
        search
          ? or(
              ilike(auditLogs.action, `%${search}%`),
              ilike(auditLogs.actorEmail, `%${search}%`),
              ilike(auditLogs.description, `%${search}%`)
            )
          : undefined
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(200);
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('GET /api/admin/audit-logs error:', error);
    res.status(500).json({ success: false, message: 'Failed to load audit logs.' });
  }
});

// ================= ADMINISTRATORS =================
router.get('/users', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        active: users.active,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt));
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('GET /api/admin/users error:', error);
    res.status(500).json({ success: false, message: 'Failed to load administrators.' });
  }
});

router.post('/users', requireRole(['super_admin']), async (req: AuthRequest, res) => {
  const schema = z.object({
    email: z.string().email(),
    name: z.string().min(2).max(120),
    role: z.enum(['super_admin', 'admin', 'support']).default('admin'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid administrator invite.' });
    return;
  }
  try {
    const pendingUid = `pending:${hashValue(parsed.data.email.toLowerCase()).slice(0, 24)}`;
    const [created] = await db
      .insert(users)
      .values({
        uid: pendingUid,
        email: parsed.data.email.toLowerCase(),
        name: parsed.data.name,
        role: parsed.data.role,
        active: true,
      })
      .returning();
    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'admin_user.invited',
      entityType: 'user',
      entityId: created.id,
      description: `Pre-authorized ${created.email} with role ${created.role}`,
      ipAddress: extractClientIp(req),
    });
    res.status(201).json({ success: true, data: created });
  } catch (error: unknown) {
    const code = (error as { code?: string; cause?: { code?: string } })?.code || (error as { cause?: { code?: string } })?.cause?.code;
    if (code === '23505') {
      res.status(409).json({ success: false, message: 'An administrator with that email already exists.' });
      return;
    }
    console.error('POST /api/admin/users error:', error);
    res.status(500).json({ success: false, message: 'Failed to add administrator.' });
  }
});

router.patch('/users/:id', requireRole(['super_admin']), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    role: z.enum(['super_admin', 'admin', 'support']).optional(),
    active: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid administrator update.' });
    return;
  }
  try {
    const [updated] = await db
      .update(users)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, message: 'Administrator not found.' });
      return;
    }
    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'admin_user.updated',
      entityType: 'user',
      entityId: id,
      description: `Updated administrator ${updated.email}`,
      ipAddress: extractClientIp(req),
      changes: parsed.data,
    });
    res.json({ success: true, data: updated });
  } catch (error) {
    console.error('PATCH /api/admin/users/:id error:', error);
    res.status(500).json({ success: false, message: 'Failed to update administrator.' });
  }
});

// ================= SYSTEM SETTINGS =================
router.get('/settings', async (_req, res) => {
  try {
    const rows = await db.select().from(systemSettings);
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('GET /api/admin/settings error:', error);
    res.status(500).json({ success: false, message: 'Failed to load settings.' });
  }
});

router.put('/settings', requireRole(['super_admin', 'admin']), async (req: AuthRequest, res) => {
  const schema = z.object({
    settings: z.array(
      z.object({
        key: z.string().min(2).max(80),
        value: z.unknown(),
        category: z.string().max(40).optional().default('general'),
        description: z.string().max(300).optional().default(''),
      })
    ),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ success: false, message: 'Invalid settings payload.' });
    return;
  }
  try {
    for (const item of parsed.data.settings) {
      await db
        .insert(systemSettings)
        .values({
          key: item.key,
          value: item.value as unknown,
          category: item.category,
          description: item.description,
          updatedBy: req.adminUser?.email || 'admin',
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: systemSettings.key,
          set: {
            value: item.value as unknown,
            updatedBy: req.adminUser?.email || 'admin',
            updatedAt: new Date(),
          },
        });
    }
    await writeAuditLog({
      actorId: req.adminUser?.id,
      actorEmail: req.adminUser?.email || 'admin',
      action: 'settings.updated',
      entityType: 'system_settings',
      entityId: 'global',
      description: `Updated ${parsed.data.settings.length} system setting(s)`,
      ipAddress: extractClientIp(req),
    });
    const rows = await db.select().from(systemSettings);
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('PUT /api/admin/settings error:', error);
    res.status(500).json({ success: false, message: 'Failed to save settings.' });
  }
});

export default router;
