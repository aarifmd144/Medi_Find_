import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

const VARIANT_ICONS = {
  verified: ShieldCheck,
  pending: Clock,
  rejected: XCircle,
  'low-stock': AlertTriangle,
  'near-expiry': AlertTriangle,
  neutral: CheckCircle2,
};

const VARIANT_LABELS = {
  verified: 'Verified',
  pending: 'Pending',
  rejected: 'Rejected',
  'low-stock': 'Low stock',
  'near-expiry': 'Near expiry',
};

export function Badge({
  variant = 'neutral',
  children,
  showIcon = true,
  className = '',
}) {
  const Icon = VARIANT_ICONS[variant];
  const label = children ?? VARIANT_LABELS[variant] ?? '';

  return (
    <span className={`mf-badge mf-badge--${variant} ${className}`.trim()}>
      {showIcon && Icon && <Icon size={13} aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}
