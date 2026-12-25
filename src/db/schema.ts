import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Administrators & Auth Users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    name: text('name').notNull().default(''),
    role: text('role').notNull().default('admin'), // 'super_admin' | 'admin' | 'support'
    active: boolean('active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('users_email_idx').on(t.email)]
);

// 2. Software Products
export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    identifier: text('identifier').notNull().unique(),
    description: text('description').notNull().default(''),
    currentVersion: text('current_version').notNull().default('1.0.0'),
    status: text('status').notNull().default('active'), // 'active' | 'inactive'
    maxActivations: integer('max_activations').notNull().default(3),
    licenseDurationDays: integer('license_duration_days').notNull().default(365),
    gracePeriodDays: integer('grace_period_days').notNull().default(7),
    allowOfflineVerification: boolean('allow_offline_verification').notNull().default(false),
    requireHmac: boolean('require_hmac').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('products_identifier_uidx').on(t.identifier),
    index('products_status_idx').on(t.status),
  ]
);

// 3. Product Versions
export const productVersions = pgTable(
  'product_versions',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    releaseChannel: text('release_channel').notNull().default('stable'), // 'stable' | 'beta' | 'lts'
    releaseNotes: text('release_notes').notNull().default(''),
    minSupported: boolean('min_supported').notNull().default(false),
    releasedAt: timestamp('released_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('product_versions_product_version_uidx').on(t.productId, t.version),
    index('product_versions_product_idx').on(t.productId),
  ]
);

// 4. Customers
export const customers = pgTable(
  'customers',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    company: text('company').notNull().default(''),
    phone: text('phone').notNull().default(''),
    country: text('country').notNull().default(''),
    status: text('status').notNull().default('active'), // 'active' | 'inactive'
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('customers_email_uidx').on(t.email),
    index('customers_status_idx').on(t.status),
  ]
);

// 5. Licenses
export const licenses = pgTable(
  'licenses',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    keyHash: text('key_hash').notNull().unique(),
    keyPrefix: text('key_prefix').notNull(),
    keyLast4: text('key_last4').notNull(),
    keyCipher: text('key_cipher'),
    status: text('status').notNull().default('active'), // 'active' | 'inactive' | 'expired' | 'suspended' | 'revoked'
    activationLimit: integer('activation_limit').notNull().default(3),
    expiresAt: timestamp('expires_at'),
    notes: text('notes').notNull().default(''),
    suspendedReason: text('suspended_reason'),
    revokedReason: text('revoked_reason'),
    lastVerifiedAt: timestamp('last_verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('licenses_key_hash_uidx').on(t.keyHash),
    index('licenses_product_idx').on(t.productId),
    index('licenses_customer_idx').on(t.customerId),
    index('licenses_status_idx').on(t.status),
    index('licenses_expires_at_idx').on(t.expiresAt),
  ]
);

// 6. Domain Activations
export const licenseActivations = pgTable(
  'license_activations',
  {
    id: serial('id').primaryKey(),
    licenseId: integer('license_id')
      .notNull()
      .references(() => licenses.id, { onDelete: 'cascade' }),
    domain: text('domain').notNull(), // Normalized domain (lowercase, no scheme/www/trailing slash/path)
    rawDomain: text('raw_domain').notNull(),
    installationId: text('installation_id').notNull(),
    ipAddress: text('ip_address').notNull().default(''),
    appVersion: text('app_version').notNull().default(''),
    environment: text('environment').notNull().default('production'), // 'production' | 'staging' | 'local'
    status: text('status').notNull().default('active'), // 'active' | 'deactivated'
    activatedAt: timestamp('activated_at').defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    deactivatedAt: timestamp('deactivated_at'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
  },
  (t) => [
    index('license_activations_license_idx').on(t.licenseId),
    index('license_activations_domain_idx').on(t.domain),
    index('license_activations_status_idx').on(t.status),
    uniqueIndex('license_activations_unique_active_idx').on(t.licenseId, t.domain, t.installationId),
  ]
);

// 7. API Credentials (HMAC Signing Keys)
export const apiCredentials = pgTable(
  'api_credentials',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    keyId: text('key_id').notNull().unique(),
    secretHash: text('secret_hash').notNull().unique(),
    secretPrefix: text('secret_prefix').notNull(),
    secretCipher: text('secret_cipher'),
    scopes: jsonb('scopes').$type<string[]>().notNull().default(['activate', 'verify', 'deactivate', 'details', 'renew', 'products']),
    requireHmac: boolean('require_hmac').notNull().default(true),
    status: text('status').notNull().default('active'), // 'active' | 'revoked'
    lastUsedAt: timestamp('last_used_at'),
    expiresAt: timestamp('expires_at'),
    createdBy: text('created_by').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    revokedAt: timestamp('revoked_at'),
  },
  (t) => [
    uniqueIndex('api_credentials_key_id_uidx').on(t.keyId),
    index('api_credentials_status_idx').on(t.status),
  ]
);

// 8. API Nonces (Replay Attack Protection)
export const apiNonces = pgTable(
  'api_nonces',
  {
    nonce: text('nonce').primaryKey(),
    keyId: text('key_id').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('api_nonces_expires_at_idx').on(t.expiresAt)]
);

// 9. License Verification & REST API Request Logs
export const licenseVerificationLogs = pgTable(
  'license_verification_logs',
  {
    id: serial('id').primaryKey(),
    licenseId: integer('license_id').references(() => licenses.id, { onDelete: 'set null' }),
    productIdentifier: text('product_identifier').notNull().default(''),
    apiCredentialId: integer('api_credential_id').references(() => apiCredentials.id, { onDelete: 'set null' }),
    endpoint: text('endpoint').notNull(),
    method: text('method').notNull().default('POST'),
    domain: text('domain').notNull().default(''),
    installationId: text('installation_id').notNull().default(''),
    ipAddress: text('ip_address').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    httpStatus: integer('http_status').notNull(),
    resultStatus: text('result_status').notNull(),
    success: boolean('success').notNull().default(false),
    signatureValid: boolean('signature_valid').notNull().default(false),
    message: text('message').notNull().default(''),
    latencyMs: integer('latency_ms').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('verification_logs_created_at_idx').on(t.createdAt),
    index('verification_logs_license_idx').on(t.licenseId),
    index('verification_logs_result_idx').on(t.resultStatus),
  ]
);

// 10. License Renewals
export const licenseRenewals = pgTable(
  'license_renewals',
  {
    id: serial('id').primaryKey(),
    licenseId: integer('license_id')
      .notNull()
      .references(() => licenses.id, { onDelete: 'cascade' }),
    previousExpiresAt: timestamp('previous_expires_at'),
    newExpiresAt: timestamp('new_expires_at').notNull(),
    durationDays: integer('duration_days').notNull(),
    source: text('source').notNull().default('admin'), // 'api' | 'admin' | 'billing'
    reference: text('reference').notNull().default(''),
    notes: text('notes').notNull().default(''),
    performedBy: text('performed_by').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('license_renewals_license_idx').on(t.licenseId)]
);

// 11. Administrative Audit Logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default('system'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull().default(''),
    description: text('description').notNull(),
    ipAddress: text('ip_address').notNull().default(''),
    changes: jsonb('changes').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('audit_logs_created_at_idx').on(t.createdAt),
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
  ]
);

// 12. System Settings
export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  category: text('category').notNull().default('general'),
  description: text('description').notNull().default(''),
  updatedBy: text('updated_by').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Relations
export const productsRelations = relations(products, ({ many }) => ({
  versions: many(productVersions),
  licenses: many(licenses),
  apiCredentials: many(apiCredentials),
}));

export const productVersionsRelations = relations(productVersions, ({ one }) => ({
  product: one(products, { fields: [productVersions.productId], references: [products.id] }),
}));

export const customersRelations = relations(customers, ({ many }) => ({
  licenses: many(licenses),
}));

export const licensesRelations = relations(licenses, ({ one, many }) => ({
  product: one(products, { fields: [licenses.productId], references: [products.id] }),
  customer: one(customers, { fields: [licenses.customerId], references: [customers.id] }),
  activations: many(licenseActivations),
  renewals: many(licenseRenewals),
  verificationLogs: many(licenseVerificationLogs),
}));

export const licenseActivationsRelations = relations(licenseActivations, ({ one }) => ({
  license: one(licenses, { fields: [licenseActivations.licenseId], references: [licenses.id] }),
}));

export const licenseRenewalsRelations = relations(licenseRenewals, ({ one }) => ({
  license: one(licenses, { fields: [licenseRenewals.licenseId], references: [licenses.id] }),
}));

export const apiCredentialsRelations = relations(apiCredentials, ({ one }) => ({
  product: one(products, { fields: [apiCredentials.productId], references: [products.id] }),
}));
