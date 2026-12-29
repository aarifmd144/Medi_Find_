import { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from './Button';

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}) {
  const titleId = useId();
  const descId = useId();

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

  return createPortal(
    <div
      className="mf-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        className={`mf-modal ${size === 'lg' ? 'mf-modal--lg' : ''}`}
      >
        <div className="mf-modal__header">
          <div>
            {title && (
              <h2 id={titleId} style={{ fontSize: 'var(--mf-text-lg)' }}>
                {title}
              </h2>
            )}
            {description && (
              <p
                id={descId}
                style={{
                  fontSize: 'var(--mf-text-sm)',
                  color: 'var(--mf-text-muted)',
                  marginTop: '4px',
                }}
              >
                {description}
              </p>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} />
          </Button>
        </div>
        <div>{children}</div>
        {footer && <div className="mf-modal__footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}
