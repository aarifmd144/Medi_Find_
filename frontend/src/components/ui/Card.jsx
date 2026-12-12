export function Card({
  children,
  compact = false,
  interactive = false,
  className = '',
  ...props
}) {
  return (
    <section
      className={[
        'mf-card',
        compact ? 'mf-card--compact' : '',
        interactive ? 'mf-card--interactive' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </section>
  );
}

export function CardHeader({ children, className = '' }) {
  return <div className={`mf-card__header ${className}`.trim()}>{children}</div>;
}

export function CardTitle({ children, as: Component = 'h3', className = '' }) {
  return <Component className={`mf-card__title ${className}`.trim()}>{children}</Component>;
}

export function CardDescription({ children, className = '' }) {
  return <p className={`mf-card__description ${className}`.trim()}>{children}</p>;
}

export function CardContent({ children, className = '' }) {
  return <div className={className}>{children}</div>;
}

export function CardFooter({ children, className = '' }) {
  return <div className={`mf-card__footer ${className}`.trim()}>{children}</div>;
}
