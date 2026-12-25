export interface AdminUser {
  id: number;
  uid?: string;
  email: string;
  name: string;
  role: 'super_admin' | 'admin' | 'support' | string;
  active: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface Product {
  id: number;
  name: string;
  identifier: string;
  description: string;
  currentVersion: string;
  status: 'active' | 'inactive';
  maxActivations: number;
  licenseDurationDays: number;
  gracePeriodDays: number;
  allowOfflineVerification: boolean;
  requireHmac: boolean;
  licenseCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductVersion {
  id: number;
  productId: number;
  version: string;
  releaseChannel: 'stable' | 'beta' | 'lts';
  releaseNotes: string;
  minSupported: boolean;
  releasedAt: string;
}

export interface Customer {
  id: number;
  name: string;
  email: string;
  company: string;
  phone: string;
  country: string;
  status: 'active' | 'inactive';
  notes: string;
  licenseCount: number;
  createdAt: string;
}

export interface CustomerProfile extends Omit<Customer, 'licenseCount'> {
  licenses: Array<{
    id: number;
    maskedKey: string;
    status: string;
    activationLimit: number;
    expiresAt: string | null;
    productName: string;
    productIdentifier: string;
  }>;
}

export interface LicenseRow {
  id: number;
  productId: number;
  productName: string;
  productIdentifier: string;
  customerId: number;
  customerName: string;
  customerEmail: string;
  maskedKey: string;
  status: 'active' | 'inactive' | 'expired' | 'suspended' | 'revoked';
  activationLimit: number;
  activationsUsed: number;
  expiresAt: string | null;
  notes: string;
  lastVerifiedAt: string | null;
  createdAt: string;
}

export interface LicenseActivation {
  id: number;
  licenseId: number;
  domain: string;
  rawDomain: string;
  installationId: string;
  ipAddress: string;
  appVersion: string;
  environment: string;
  status: 'active' | 'deactivated';
  activatedAt: string;
  lastSeenAt: string;
  deactivatedAt: string | null;
  maskedKey?: string;
  productName?: string;
  customerEmail?: string;
}

export interface LicenseRenewal {
  id: number;
  licenseId: number;
  previousExpiresAt: string | null;
  newExpiresAt: string;
  durationDays: number;
  source: string;
  reference: string;
  notes: string;
  performedBy: string;
  createdAt: string;
}

export interface VerificationLog {
  id: number;
  licenseId?: number | null;
  productIdentifier: string;
  endpoint: string;
  method?: string;
  domain: string;
  installationId?: string;
  ipAddress?: string;
  userAgent?: string;
  httpStatus: number;
  resultStatus: string;
  success: boolean;
  signatureValid: boolean;
  message: string;
  latencyMs: number;
  createdAt: string;
}

export interface AuditLog {
  id: number;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  ipAddress: string;
  createdAt: string;
}

export interface LicenseDetail {
  id: number;
  productId: number;
  productName: string;
  productIdentifier: string;
  customerId: number;
  customerName: string;
  customerEmail: string;
  maskedKey: string;
  licenseKey: string | null;
  status: 'active' | 'inactive' | 'expired' | 'suspended' | 'revoked';
  activationLimit: number;
  expiresAt: string | null;
  notes: string;
  suspendedReason: string | null;
  revokedReason: string | null;
  lastVerifiedAt: string | null;
  createdAt: string;
  activations: LicenseActivation[];
  renewals: LicenseRenewal[];
  verificationLogs: VerificationLog[];
}

export interface ApiCredential {
  id: number;
  name: string;
  productId: number | null;
  productName: string | null;
  keyId: string;
  secretPrefix: string;
  scopes: string[];
  requireHmac: boolean;
  status: 'active' | 'revoked';
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdBy: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface SystemSetting {
  key: string;
  value: unknown;
  category: string;
  description: string;
  updatedBy: string;
  updatedAt: string;
}

export interface DashboardData {
  stats: {
    totalProducts: number;
    totalCustomers: number;
    totalLicenses: number;
    activeLicenses: number;
    expiredLicenses: number;
    suspendedLicenses: number;
    revokedLicenses: number;
    activeActivations: number;
  };
  recentVerifications: VerificationLog[];
  productBreakdown: Array<{
    id: number;
    name: string;
    identifier: string;
    status: string;
    currentVersion: string;
    licenseCount: number;
  }>;
  dailyActivity: Array<{
    day: string;
    total: number;
    successful: number;
  }>;
}

export type NavSection =
  | 'dashboard'
  | 'products'
  | 'licenses'
  | 'customers'
  | 'activations'
  | 'credentials'
  | 'playground'
  | 'logs'
  | 'administrators'
  | 'settings'
  | 'docs';
