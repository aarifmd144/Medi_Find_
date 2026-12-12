import { forwardRef } from 'react';

export const Button = forwardRef(function Button(
  {
    children,
    variant = 'primary',
    size = 'md',
    fullWidth = false,
    loading = false,
    disabled = false,
    leftIcon = null,
    rightIcon = null,
    type = 'button',
    className = '',
    ...props
  },
  ref
) {
  const classes = [
    'mf-btn',
    `mf-btn--${variant}`,
    size !== 'md' ? `mf-btn--${size}` : '',
    fullWidth ? 'mf-btn--full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <>
          <span className="mf-btn__dots" aria-hidden="true">
            <span className="mf-btn__dot" />
            <span className="mf-btn__dot" />
            <span className="mf-btn__dot" />
          </span>
          <span>{children}</span>
        </>
      ) : (
        <>
          {leftIcon && <span aria-hidden="true">{leftIcon}</span>}
          <span>{children}</span>
          {rightIcon && <span aria-hidden="true">{rightIcon}</span>}
        </>
      )}
    </button>
  );
});
