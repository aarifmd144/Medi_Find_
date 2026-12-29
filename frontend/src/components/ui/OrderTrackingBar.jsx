import { CheckCircle2, Package, Truck, ClipboardCheck } from 'lucide-react';

const STEPS = [
  { key: 'requested', label: 'Order Placed', icon: ClipboardCheck },
  { key: 'accepted', label: 'Accepted', icon: Package },
  { key: 'dispatched', label: 'Out for Delivery', icon: Truck },
  { key: 'delivered', label: 'Delivered', icon: CheckCircle2 },
];

function getStepIndex(status, stockApplied) {
  if (stockApplied) return 4;
  if (status === 'delivered') return 3;
  if (status === 'dispatched') return 2;
  if (status === 'accepted') return 1;
  if (status === 'requested' || status === 'quoted') return 0;
  return -1;
}

export function OrderTrackingBar({ status, stockApplied = false }) {
  if (status === 'rejected' || status === 'cancelled') {
    return (
      <div
        style={{
          marginTop: '8px',
          padding: '6px 10px',
          borderRadius: 'var(--mf-radius-sm)',
          backgroundColor: 'var(--mf-surface-subtle)',
          fontSize: 'var(--mf-text-xs)',
          color: 'var(--mf-danger-text, #ef4444)',
          fontWeight: 600,
        }}
      >
        Order {status}
      </div>
    );
  }

  const activeIdx = getStepIndex(status, stockApplied);

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(4, 1fr)',
        gap: '6px',
        marginTop: '10px',
        padding: '10px',
        borderRadius: 'var(--mf-radius-md)',
        backgroundColor: 'var(--mf-surface-subtle)',
        border: '1px solid var(--mf-border)',
      }}
    >
      {STEPS.map((step, idx) => {
        const Icon = step.icon;
        const completed = activeIdx > idx || (idx === 3 && activeIdx >= 3);
        const current = activeIdx === idx;
        const color = completed
          ? 'var(--mf-primary)'
          : current
            ? 'var(--mf-text)'
            : 'var(--mf-text-muted)';

        return (
          <div
            key={step.key}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: '4px',
              opacity: completed || current ? 1 : 0.45,
            }}
          >
            <div
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: completed ? 'var(--mf-primary)' : 'var(--mf-surface)',
                color: completed ? '#ffffff' : color,
                border: `1px solid ${completed ? 'var(--mf-primary)' : 'var(--mf-border)'}`,
              }}
            >
              <Icon size={14} />
            </div>
            <span style={{ fontSize: '11px', fontWeight: completed || current ? 600 : 400, color }}>
              {step.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
