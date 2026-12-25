import { count } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  customers,
  licenseActivations,
  licenseRenewals,
  licenses,
  licenseVerificationLogs,
  products,
  productVersions,
  systemSettings,
} from './schema.ts';
import { encryptSecret, generateLicenseKey, hashValue } from '../lib/crypto.ts';

export async function seedStarterData(actorEmail: string) {
  const [prodCnt] = await db.select({ total: count() }).from(products);
  if (Number(prodCnt?.total ?? 0) > 0) {
    return { seeded: false, message: 'Catalog already contains products.' };
  }

  const now = Date.now();
  const day = 86_400_000;

  const createdProducts = await db
    .insert(products)
    .values([
      {
        name: 'LedgerFlow ERP',
        identifier: 'ledgerflow-erp',
        description: 'Multi-tenant accounting and inventory suite for distributed enterprises.',
        currentVersion: '3.4.1',
        status: 'active',
        maxActivations: 5,
        licenseDurationDays: 365,
        gracePeriodDays: 14,
        allowOfflineVerification: false,
        requireHmac: true,
      },
      {
        name: 'ForgeCMS Pro',
        identifier: 'forgecms-pro',
        description: 'Headless content publishing engine with GraphQL and webhook pipelines.',
        currentVersion: '2.8.0',
        status: 'active',
        maxActivations: 3,
        licenseDurationDays: 365,
        gracePeriodDays: 7,
        allowOfflineVerification: false,
        requireHmac: true,
      },
      {
        name: 'PulseDesk Helpdesk',
        identifier: 'pulsedesk-helpdesk',
        description: 'Self-hosted SLA ticketing and customer support automation platform.',
        currentVersion: '1.9.4',
        status: 'active',
        maxActivations: 2,
        licenseDurationDays: 180,
        gracePeriodDays: 7,
        allowOfflineVerification: false,
        requireHmac: true,
      },
    ])
    .returning();

  await db.insert(productVersions).values([
    { productId: createdProducts[0].id, version: '3.4.1', releaseChannel: 'stable', releaseNotes: 'Tax engine rounding fix and faster ledger exports.', minSupported: true, releasedAt: new Date(now - 12 * day) },
    { productId: createdProducts[0].id, version: '3.3.0', releaseChannel: 'lts', releaseNotes: 'Long-term support baseline for PHP 8.3 and PostgreSQL 16.', minSupported: true, releasedAt: new Date(now - 95 * day) },
    { productId: createdProducts[1].id, version: '2.8.0', releaseChannel: 'stable', releaseNotes: 'Incremental static rebuild webhooks and role scoping.', minSupported: true, releasedAt: new Date(now - 24 * day) },
    { productId: createdProducts[2].id, version: '1.9.4', releaseChannel: 'stable', releaseNotes: 'IMAP polling stability and attachment scanning.', minSupported: true, releasedAt: new Date(now - 40 * day) },
  ]);

  const createdCustomers = await db
    .insert(customers)
    .values([
      { name: 'Priya Menon', email: 'priya.menon@northstar-ops.example', company: 'Northstar Operations', phone: '+91 80 4120 9800', country: 'India', status: 'active' },
      { name: 'Henrik Lindholm', email: 'h.lindholm@nordicgrid.example', company: 'NordicGrid Systems', phone: '+46 8 501 2240', country: 'Sweden', status: 'active' },
      { name: 'Claire Moreau', email: 'claire@atelier-digital.example', company: 'Atelier Digital SAS', phone: '+33 1 42 68 55 00', country: 'France', status: 'active' },
      { name: 'David Kowalski', email: 'dkowalski@harborfreight-it.example', company: 'Harborview Logistics', phone: '+1 415 555 0194', country: 'United States', status: 'active' },
    ])
    .returning();

  const keys = Array.from({ length: 6 }, () => generateLicenseKey('KLDG'));

  const createdLicenses = await db
    .insert(licenses)
    .values([
      {
        productId: createdProducts[0].id,
        customerId: createdCustomers[0].id,
        keyHash: hashValue(keys[0]),
        keyPrefix: keys[0].split('-')[0],
        keyLast4: keys[0].slice(-4),
        keyCipher: encryptSecret(keys[0]),
        status: 'active',
        activationLimit: 5,
        expiresAt: new Date(now + 280 * day),
        lastVerifiedAt: new Date(now - 2 * 3600_000),
      },
      {
        productId: createdProducts[0].id,
        customerId: createdCustomers[1].id,
        keyHash: hashValue(keys[1]),
        keyPrefix: keys[1].split('-')[0],
        keyLast4: keys[1].slice(-4),
        keyCipher: encryptSecret(keys[1]),
        status: 'active',
        activationLimit: 5,
        expiresAt: new Date(now + 340 * day),
        lastVerifiedAt: new Date(now - 5 * 3600_000),
      },
      {
        productId: createdProducts[1].id,
        customerId: createdCustomers[2].id,
        keyHash: hashValue(keys[2]),
        keyPrefix: keys[2].split('-')[0],
        keyLast4: keys[2].slice(-4),
        keyCipher: encryptSecret(keys[2]),
        status: 'active',
        activationLimit: 3,
        expiresAt: new Date(now + 190 * day),
        lastVerifiedAt: new Date(now - 8 * 3600_000),
      },
      {
        productId: createdProducts[2].id,
        customerId: createdCustomers[3].id,
        keyHash: hashValue(keys[3]),
        keyPrefix: keys[3].split('-')[0],
        keyLast4: keys[3].slice(-4),
        keyCipher: encryptSecret(keys[3]),
        status: 'expired',
        activationLimit: 2,
        expiresAt: new Date(now - 18 * day),
      },
      {
        productId: createdProducts[1].id,
        customerId: createdCustomers[0].id,
        keyHash: hashValue(keys[4]),
        keyPrefix: keys[4].split('-')[0],
        keyLast4: keys[4].slice(-4),
        keyCipher: encryptSecret(keys[4]),
        status: 'suspended',
        activationLimit: 3,
        expiresAt: new Date(now + 90 * day),
        suspendedReason: 'Chargeback review pending with billing team.',
      },
      {
        productId: createdProducts[2].id,
        customerId: createdCustomers[1].id,
        keyHash: hashValue(keys[5]),
        keyPrefix: keys[5].split('-')[0],
        keyLast4: keys[5].slice(-4),
        keyCipher: encryptSecret(keys[5]),
        status: 'active',
        activationLimit: 2,
        expiresAt: new Date(now + 120 * day),
        lastVerifiedAt: new Date(now - 1 * 3600_000),
      },
    ])
    .returning();

  await db.insert(licenseActivations).values([
    { licenseId: createdLicenses[0].id, domain: 'erp.northstar-ops.example', rawDomain: 'https://www.erp.northstar-ops.example/', installationId: 'inst-ns-prod-01', ipAddress: '103.21.244.14', appVersion: '3.4.1', environment: 'production', status: 'active', activatedAt: new Date(now - 60 * day), lastSeenAt: new Date(now - 2 * 3600_000) },
    { licenseId: createdLicenses[0].id, domain: 'staging.northstar-ops.example', rawDomain: 'https://staging.northstar-ops.example', installationId: 'inst-ns-stg-01', ipAddress: '103.21.244.15', appVersion: '3.4.1', environment: 'staging', status: 'active', activatedAt: new Date(now - 45 * day), lastSeenAt: new Date(now - 6 * 3600_000) },
    { licenseId: createdLicenses[1].id, domain: 'finance.nordicgrid.example', rawDomain: 'https://finance.nordicgrid.example/', installationId: 'inst-ng-se-01', ipAddress: '185.199.108.153', appVersion: '3.3.0', environment: 'production', status: 'active', activatedAt: new Date(now - 30 * day), lastSeenAt: new Date(now - 5 * 3600_000) },
    { licenseId: createdLicenses[2].id, domain: 'atelier-digital.example', rawDomain: 'https://www.atelier-digital.example', installationId: 'inst-ad-cms-01', ipAddress: '51.158.12.88', appVersion: '2.8.0', environment: 'production', status: 'active', activatedAt: new Date(now - 22 * day), lastSeenAt: new Date(now - 8 * 3600_000) },
    { licenseId: createdLicenses[5].id, domain: 'support.nordicgrid.example', rawDomain: 'https://support.nordicgrid.example', installationId: 'inst-ng-desk-01', ipAddress: '185.199.108.154', appVersion: '1.9.4', environment: 'production', status: 'active', activatedAt: new Date(now - 14 * day), lastSeenAt: new Date(now - 1 * 3600_000) },
  ]);

  await db.insert(licenseRenewals).values([
    { licenseId: createdLicenses[0].id, previousExpiresAt: new Date(now - 85 * day), newExpiresAt: new Date(now + 280 * day), durationDays: 365, source: 'billing', reference: 'INV-2026-1042', notes: 'Annual enterprise renewal', performedBy: actorEmail },
    { licenseId: createdLicenses[1].id, previousExpiresAt: new Date(now - 25 * day), newExpiresAt: new Date(now + 340 * day), durationDays: 365, source: 'billing', reference: 'INV-2026-1109', notes: 'Auto-renewed annual contract', performedBy: actorEmail },
  ]);

  await db.insert(licenseVerificationLogs).values([
    { licenseId: createdLicenses[0].id, productIdentifier: 'ledgerflow-erp', endpoint: '/api/v1/licenses/verify', method: 'POST', domain: 'erp.northstar-ops.example', installationId: 'inst-ns-prod-01', ipAddress: '103.21.244.14', userAgent: 'Keyledger-PHP-SDK/1.2', httpStatus: 200, resultStatus: 'active', success: true, signatureValid: true, message: 'License verified successfully.', latencyMs: 18, createdAt: new Date(now - 2 * 3600_000) },
    { licenseId: createdLicenses[5].id, productIdentifier: 'pulsedesk-helpdesk', endpoint: '/api/v1/licenses/verify', method: 'POST', domain: 'support.nordicgrid.example', installationId: 'inst-ng-desk-01', ipAddress: '185.199.108.154', userAgent: 'Keyledger-Laravel/1.1', httpStatus: 200, resultStatus: 'active', success: true, signatureValid: true, message: 'License verified successfully.', latencyMs: 14, createdAt: new Date(now - 1 * 3600_000) },
    { licenseId: createdLicenses[3].id, productIdentifier: 'pulsedesk-helpdesk', endpoint: '/api/v1/licenses/verify', method: 'POST', domain: 'desk.harborview.example', installationId: 'inst-hv-01', ipAddress: '198.51.100.42', userAgent: 'Keyledger-PHP-SDK/1.2', httpStatus: 403, resultStatus: 'expired', success: false, signatureValid: true, message: 'The license has expired.', latencyMs: 16, createdAt: new Date(now - 26 * 3600_000) },
    { licenseId: createdLicenses[4].id, productIdentifier: 'forgecms-pro', endpoint: '/api/v1/licenses/verify', method: 'POST', domain: 'cms.northstar-ops.example', installationId: 'inst-ns-cms-01', ipAddress: '103.21.244.14', userAgent: 'Keyledger-Node/1.0', httpStatus: 403, resultStatus: 'suspended', success: false, signatureValid: true, message: 'The license is currently suspended.', latencyMs: 12, createdAt: new Date(now - 48 * 3600_000) },
    { licenseId: createdLicenses[2].id, productIdentifier: 'forgecms-pro', endpoint: '/api/v1/licenses/activate', method: 'POST', domain: 'atelier-digital.example', installationId: 'inst-ad-cms-01', ipAddress: '51.158.12.88', userAgent: 'Keyledger-Laravel/1.1', httpStatus: 200, resultStatus: 'active', success: true, signatureValid: true, message: 'License activated successfully.', latencyMs: 24, createdAt: new Date(now - 72 * 3600_000) },
  ]);

  await db
    .insert(systemSettings)
    .values([
      { key: 'hmac_clock_skew_seconds', value: 300, category: 'security', description: 'Maximum allowed timestamp skew in seconds for HMAC-signed requests.', updatedBy: actorEmail },
      { key: 'rate_limit_per_minute', value: 60, category: 'security', description: 'Maximum REST API requests allowed per minute per API key or IP.', updatedBy: actorEmail },
      { key: 'enforce_https_only', value: true, category: 'security', description: 'Reject non-HTTPS client origins in production deployment configs.', updatedBy: actorEmail },
      { key: 'default_grace_period_days', value: 7, category: 'licensing', description: 'Default grace period granted after expiration before blocking verification.', updatedBy: actorEmail },
      { key: 'default_key_prefix', value: 'KLDG', category: 'licensing', description: 'Default prefix prepended to newly generated license keys.', updatedBy: actorEmail },
      { key: 'outage_fallback_hours', value: 72, category: 'reliability', description: 'Recommended client-side temporary outage tolerance window for network errors only.', updatedBy: actorEmail },
    ])
    .onConflictDoNothing();

  await db.insert(auditLogs).values({
    actorEmail,
    action: 'catalog.initialized',
    entityType: 'system',
    entityId: 'starter',
    description: 'Initialized starter products, versions, customers, licenses, and default system settings.',
  });

  return { seeded: true, message: 'Starter catalog initialized.' };
}
