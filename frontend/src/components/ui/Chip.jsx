import { X } from 'lucide-react';

export function Chip({
  children,
  selected = false,
  touch = false,
  onClick,
  onRemove,
  icon = null,
  className = '',
  ...props
}) {
  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-pressed={onClick ? selected : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick(e);
        }
      }}
      className={[
        'mf-chip',
        selected ? 'mf-chip--selected' : '',
        touch ? 'mf-chip--touch' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {icon && <span aria-hidden="true">{icon}</span>}
      <span>{children}</span>
      {onRemove && (
        <button
          type="button"
          className="mf-chip__remove"
          aria-label={`Remove ${typeof children === 'string' ? children : 'item'}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
