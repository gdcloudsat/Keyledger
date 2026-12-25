export interface EndpointDoc {
  method: 'GET' | 'POST';
  path: string;
  title: string;
  scope: string;
  description: string;
  requestExample?: string;
  successExample: string;
  errorExample: string;
}

export const ENDPOINT_DOCS: EndpointDoc[] = [
  {
    method: 'POST',
    path: '/api/v1/licenses/activate',
    title: 'Activate License',
    scope: 'activate',
    description:
      'Binds a license key to a normalized domain and unique installation ID inside a row-locked transaction. Enforces status, expiration, and activation limits.',
    requestExample: `{
  "license_key": "KLDG-8F4K-2M9P-7Q3R-5X2W",
  "product_identifier": "ledgerflow-erp",
  "domain": "https://www.app.customer.com/",
  "installation_id": "inst-prod-01",
  "app_version": "3.4.1",
  "environment": "production"
}`,
    successExample: `{
  "success": true,
  "status": "active",
  "message": "License activated successfully.",
  "data": {
    "product": "LedgerFlow ERP",
    "product_identifier": "ledgerflow-erp",
    "license_status": "active",
    "domain": "app.customer.com",
    "installation_id": "inst-prod-01",
    "expires_at": "2027-12-31T23:59:59.000Z",
    "activation_limit": 5,
    "activations_used": 1
  }
}`,
    errorExample: `{
  "success": false,
  "status": "activation_limit_reached",
  "message": "Maximum activation limit (5) has been reached.",
  "data": {
    "activation_limit": 5,
    "activations_used": 5
  }
}`,
  },
  {
    method: 'POST',
    path: '/api/v1/licenses/verify',
    title: 'Verify License',
    scope: 'verify',
    description:
      'Performs a live database verification (never stale-cached) for license validity, expiration, grace period, and domain binding.',
    requestExample: `{
  "license_key": "KLDG-8F4K-2M9P-7Q3R-5X2W",
  "product_identifier": "ledgerflow-erp",
  "domain": "app.customer.com",
  "installation_id": "inst-prod-01",
  "app_version": "3.4.1"
}`,
    successExample: `{
  "success": true,
  "status": "active",
  "message": "License verified successfully.",
  "data": {
    "product": "LedgerFlow ERP",
    "product_identifier": "ledgerflow-erp",
    "license_status": "active",
    "domain": "app.customer.com",
    "expires_at": "2027-12-31T23:59:59.000Z",
    "activation_limit": 5,
    "activations_used": 1,
    "in_grace_period": false
  }
}`,
    errorExample: `{
  "success": false,
  "status": "expired",
  "message": "The license has expired.",
  "data": null
}`,
  },
  {
    method: 'POST',
    path: '/api/v1/licenses/deactivate',
    title: 'Deactivate License',
    scope: 'deactivate',
    description:
      'Releases an active domain/installation binding so the seat can be re-assigned to another deployment.',
    requestExample: `{
  "license_key": "KLDG-8F4K-2M9P-7Q3R-5X2W",
  "product_identifier": "ledgerflow-erp",
  "domain": "app.customer.com",
  "installation_id": "inst-prod-01"
}`,
    successExample: `{
  "success": true,
  "status": "deactivated",
  "message": "License deactivated successfully for the specified domain.",
  "data": {
    "product": "LedgerFlow ERP",
    "domain": "app.customer.com",
    "deactivated_count": 1,
    "activation_limit": 5,
    "activations_used": 0
  }
}`,
    errorExample: `{
  "success": false,
  "status": "activation_not_found",
  "message": "No active binding found for this domain and installation.",
  "data": null
}`,
  },
  {
    method: 'POST',
    path: '/api/v1/licenses/details',
    title: 'License Details',
    scope: 'details',
    description:
      'Returns non-sensitive license metadata, masked key, registered domain activations, and recent renewals.',
    requestExample: `{
  "license_key": "KLDG-8F4K-2M9P-7Q3R-5X2W",
  "product_identifier": "ledgerflow-erp"
}`,
    successExample: `{
  "success": true,
  "status": "active",
  "message": "License details retrieved successfully.",
  "data": {
    "license_key_masked": "KLDG-••••-••••-••••-5X2W",
    "product": "LedgerFlow ERP",
    "license_status": "active",
    "activation_limit": 5,
    "activations_used": 1,
    "activations": [],
    "recent_renewals": []
  }
}`,
    errorExample: `{
  "success": false,
  "status": "invalid_license",
  "message": "License key was not found for this product.",
  "data": null
}`,
  },
  {
    method: 'POST',
    path: '/api/v1/licenses/renew',
    title: 'Renew License',
    scope: 'renew',
    description:
      'Extends a non-revoked license by the specified duration in days and records an entry in license_renewals.',
    requestExample: `{
  "license_key": "KLDG-8F4K-2M9P-7Q3R-5X2W",
  "product_identifier": "ledgerflow-erp",
  "duration_days": 365,
  "reference": "INV-2026-4410"
}`,
    successExample: `{
  "success": true,
  "status": "active",
  "message": "License renewed for 365 days.",
  "data": {
    "product": "LedgerFlow ERP",
    "license_status": "active",
    "previous_expires_at": "2027-01-15T00:00:00.000Z",
    "expires_at": "2028-01-15T00:00:00.000Z",
    "duration_days": 365
  }
}`,
    errorExample: `{
  "success": false,
  "status": "revoked",
  "message": "Revoked licenses cannot be renewed.",
  "data": null
}`,
  },
  {
    method: 'GET',
    path: '/api/v1/products/{identifier}',
    title: 'Product Information',
    scope: 'products',
    description:
      'Returns public product metadata, licensing policy defaults, and published release versions.',
    successExample: `{
  "success": true,
  "status": "active",
  "message": "Product information retrieved successfully.",
  "data": {
    "name": "LedgerFlow ERP",
    "identifier": "ledgerflow-erp",
    "current_version": "3.4.1",
    "max_activations": 5,
    "license_duration_days": 365,
    "grace_period_days": 14,
    "versions": []
  }
}`,
    errorExample: `{
  "success": false,
  "status": "product_not_found",
  "message": "Product identifier was not found.",
  "data": null
}`,
  },
];

export const ERROR_CODES = [
  { code: '401', status: 'missing_api_key', meaning: 'X-API-Key header omitted from request.' },
  { code: '401', status: 'invalid_signature', meaning: 'HMAC-SHA256 signature did not match canonical payload.' },
  { code: '401', status: 'timestamp_expired', meaning: 'X-Timestamp drifted outside the ±300 second window.' },
  { code: '401', status: 'replay_detected', meaning: 'X-Nonce was already consumed for this API credential.' },
  { code: '403', status: 'insufficient_scope', meaning: 'API credential lacks required endpoint scope.' },
  { code: '403', status: 'suspended', meaning: 'License is temporarily suspended by an administrator.' },
  { code: '403', status: 'revoked', meaning: 'License has been permanently revoked.' },
  { code: '403', status: 'expired', meaning: 'License expiration date and grace period have elapsed.' },
  { code: '403', status: 'activation_limit_reached', meaning: 'Active domain bindings equal activation_limit.' },
  { code: '403', status: 'domain_not_activated', meaning: 'License is valid but not bound to this domain.' },
  { code: '422', status: 'invalid_domain', meaning: 'Domain failed normalization (wildcards, malformed URL, credentials).' },
  { code: '429', status: 'rate_limited', meaning: 'Per-key or per-IP rate limit exceeded. Honor Retry-After.' },
];

export const PHP_SNIPPET = `<?php
// Plain PHP 8.3+ — HMAC-SHA256 signed license verification client
function keyledgerRequest(string $method, string $path, array $payload = []): array
{
    $baseUrl = rtrim(getenv('KEYLEDGER_BASE_URL'), '/');
    $keyId   = getenv('KEYLEDGER_API_KEY');
    $secret  = getenv('KEYLEDGER_API_SECRET');

    $rawBody   = $method === 'GET' ? '' : json_encode($payload, JSON_UNESCAPED_SLASHES);
    $timestamp = (string) time();
    $nonce     = bin2hex(random_bytes(16));
    $bodyHash  = hash('sha256', $rawBody);

    $canonical = implode("\\n", [
        strtoupper($method),
        $path,
        $timestamp,
        $nonce,
        $bodyHash,
    ]);

    $signature = hash_hmac('sha256', $canonical, $secret);

    $ch = curl_init($baseUrl . $path);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 10,
        CURLOPT_POSTFIELDS     => $method === 'GET' ? null : $rawBody,
        CURLOPT_HTTPHEADER     => [
            'Content-Type: application/json',
            'Accept: application/json',
            'X-API-Key: ' . $keyId,
            'X-Timestamp: ' . $timestamp,
            'X-Nonce: ' . $nonce,
            'X-Signature: ' . $signature,
        ],
    ]);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    return [
        'http_code' => $httpCode,
        'body'      => json_decode($response ?: '{}', true),
    ];
}

// Verify a license
$result = keyledgerRequest('POST', '/api/v1/licenses/verify', [
    'license_key'        => 'KLDG-XXXX-XXXX-XXXX-XXXX',
    'product_identifier' => 'ledgerflow-erp',
    'domain'             => $_SERVER['HTTP_HOST'],
    'installation_id'    => 'inst-prod-01',
]);`;

export const LARAVEL_SNIPPET = `<?php
// app/Services/LicenseClient.php — Laravel 12 Integration Service
namespace App\\Services;

use Illuminate\\Support\\Facades\\Http;
use Illuminate\\Support\\Str;

class LicenseClient
{
    public function verify(string $licenseKey, string $domain, string $installationId): array
    {
        return $this->send('POST', '/api/v1/licenses/verify', [
            'license_key'        => $licenseKey,
            'product_identifier' => config('licensing.product_identifier'),
            'domain'             => $domain,
            'installation_id'    => $installationId,
            'app_version'        => config('app.version'),
        ]);
    }

    public function activate(string $licenseKey, string $domain, string $installationId): array
    {
        return $this->send('POST', '/api/v1/licenses/activate', [
            'license_key'        => $licenseKey,
            'product_identifier' => config('licensing.product_identifier'),
            'domain'             => $domain,
            'installation_id'    => $installationId,
        ]);
    }

    private function send(string $method, string $path, array $payload): array
    {
        $rawBody   = json_encode($payload, JSON_UNESCAPED_SLASHES);
        $timestamp = (string) now()->timestamp;
        $nonce     = Str::random(32);
        $canonical = strtoupper($method) . "\\n{$path}\\n{$timestamp}\\n{$nonce}\\n" . hash('sha256', $rawBody);
        $signature = hash_hmac('sha256', $canonical, config('licensing.api_secret'));

        $response = Http::timeout(10)
            ->withHeaders([
                'X-API-Key'   => config('licensing.api_key'),
                'X-Timestamp' => $timestamp,
                'X-Nonce'     => $nonce,
                'X-Signature' => $signature,
            ])
            ->withBody($rawBody, 'application/json')
            ->send($method, rtrim(config('licensing.base_url'), '/') . $path);

        return $response->json() ?? ['success' => false, 'status' => 'network_error'];
    }
}`;

export const NODE_SNIPPET = `import crypto from 'node:crypto';

export async function verifyLicense({ licenseKey, productIdentifier, domain, installationId }) {
  const baseUrl = process.env.KEYLEDGER_BASE_URL.replace(/\\/$/, '');
  const path = '/api/v1/licenses/verify';
  const rawBody = JSON.stringify({
    license_key: licenseKey,
    product_identifier: productIdentifier,
    domain,
    installation_id: installationId,
  });

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = crypto.randomBytes(16).toString('hex');
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const canonical = ['POST', path, timestamp, nonce, bodyHash].join('\\n');
  const signature = crypto
    .createHmac('sha256', process.env.KEYLEDGER_API_SECRET)
    .update(canonical)
    .digest('hex');

  const res = await fetch(baseUrl + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': process.env.KEYLEDGER_API_KEY,
      'X-Timestamp': timestamp,
      'X-Nonce': nonce,
      'X-Signature': signature,
    },
    body: rawBody,
  });

  return res.json();
}`;

export const LARAVEL_DEPLOYMENT_SNIPPET = `# Ubuntu 24.04 + Nginx + PHP 8.3-FPM + MySQL 8+ Reference Server Block
server {
    listen 443 ssl http2;
    server_name licensing.yourdomain.com;
    root /var/www/keyledger/public;
    index index.php;

    ssl_certificate     /etc/letsencrypt/live/licensing.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/licensing.yourdomain.com/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;

    location / {
        try_files $uri $uri/ /index.php?$query_string;
    }

    location ~ \\.php$ {
        fastcgi_pass unix:/run/php/php8.3-fpm.sock;
        fastcgi_param SCRIPT_FILENAME $realpath_root$fastcgi_script_name;
        include fastcgi_params;
    }

    location ~ /\\.(?!well-known).* { deny all; }
}

# Supervisor Queue Worker (/etc/supervisor/conf.d/keyledger-worker.conf)
# [program:keyledger-worker]
# command=php /var/www/keyledger/artisan queue:work redis --sleep=3 --tries=3 --max-time=3600
# autostart=true
# autorestart=true
# numprocs=2`;
