import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from './Button';

const TOAST_ICONS = {
  success: { Icon: CheckCircle2, color: 'var(--mf-success-text)' },
  warning: { Icon: AlertTriangle, color: 'var(--mf-warning-text)' },
  danger: { Icon: XCircle, color: 'var(--mf-danger-text)' },
  info: { Icon: Info, color: 'var(--mf-info-text)' },
};

export function ToastItem({ toast, onDismiss }) {
  const { Icon, color } = TOAST_ICONS[toast.variant] || TOAST_ICONS.info;

  return (
    <div role="status" className={`mf-toast mf-toast--${toast.variant || 'info'}`}>
      <Icon size={18} style={{ color, flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
      <div className="mf-toast__content">
        <div className="mf-toast__title">{toast.title}</div>
        {toast.description && <div className="mf-toast__desc">{toast.description}</div>}
      </div>
      {onDismiss && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onDismiss(toast.id)}
          aria-label="Dismiss notification"
        >
          <X size={16} />
        </Button>
      )}
    </div>
  );
}

export function ToastContainer({ toasts = [], onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div className="mf-toast-region" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
