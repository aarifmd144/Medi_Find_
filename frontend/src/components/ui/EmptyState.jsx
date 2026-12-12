import { SearchX } from 'lucide-react';

export function EmptyState({
  icon = <SearchX size={22} />,
  title = 'Nothing here yet',
  description = 'Try adjusting your search or filters.',
  action = null,
}) {
  return (
    <div className="mf-empty">
      <div className="mf-empty__icon" aria-hidden="true">
        {icon}
      </div>
      <h3 className="mf-empty__title">{title}</h3>
      {description && <p className="mf-empty__desc">{description}</p>}
      {action && <div className="mf-empty__action">{action}</div>}
    </div>
  );
}
