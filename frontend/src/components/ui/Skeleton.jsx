export function Skeleton({
  width = '100%',
  height = '16px',
  borderRadius,
  className = '',
  style = {},
}) {
  return (
    <div
      aria-hidden="true"
      className={`mf-skeleton ${className}`.trim()}
      style={{
        width,
        height,
        borderRadius: borderRadius || 'var(--mf-radius-sm)',
        ...style,
      }}
    />
  );
}

export function SkeletonCard() {
  return (
    <div className="mf-card" aria-busy="true" aria-label="Loading content">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <Skeleton width="45%" height="20px" />
        <Skeleton width="85%" height="14px" />
        <Skeleton width="70%" height="14px" />
        <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
          <Skeleton width="88px" height="32px" borderRadius="9999px" />
          <Skeleton width="88px" height="32px" borderRadius="9999px" />
        </div>
      </div>
    </div>
  );
}
