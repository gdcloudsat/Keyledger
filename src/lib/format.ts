export function formatDate(value: string | null | undefined): string {
  if (!value) return 'Never';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function statusColorClass(status: string): string {
  switch (status.toLowerCase()) {
    case 'active':
    case 'healthy':
    case 'grace_period':
      return 'text-[#15803D] font-medium';
    case 'inactive':
    case 'deactivated':
    case 'beta':
      return 'text-[#B45309] font-medium';
    case 'expired':
    case 'suspended':
    case 'revoked':
    case 'failed':
      return 'text-[#B91C1C] font-medium';
    default:
      return 'text-[#475569] font-medium';
  }
}

export function statusLabel(status: string): string {
  return status
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function copyText(text: string): Promise<boolean> {
  if (!navigator.clipboard) return Promise.resolve(false);
  return navigator.clipboard
    .writeText(text)
    .then(() => true)
    .catch(() => false);
}
