import { useEffect, useId } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';

export function Drawer({
  open,
  onClose,
  title,
  side = 'right',
  children,
}) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={`mf-drawer-overlay mf-drawer-overlay--${side}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        className="mf-drawer"
      >
        <div className="mf-drawer__header">
          <h2 id={titleId} style={{ fontSize: 'var(--mf-text-lg)' }}>
            {title}
          </h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Close drawer"
          >
            <X size={18} />
          </Button>
        </div>
        <div className="mf-drawer__body">{children}</div>
      </aside>
    </div>
  );
}
