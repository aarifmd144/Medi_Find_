import { forwardRef, useId } from 'react';

export const Input = forwardRef(function Input(
  {
    label,
    id,
    helperText,
    error,
    required = false,
    leftIcon = null,
    trailing = null,
    className = '',
    ...props
  },
  ref
) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const helperId = helperText ? `${inputId}-helper` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`mf-field ${className}`}>
      {label && (
        <label htmlFor={inputId} className="mf-field__label">
          <span>{label}</span>
          {required && (
            <span className="mf-field__required" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <div className="mf-input-wrap">
        {leftIcon && (
          <span className="mf-input-icon" aria-hidden="true">
            {leftIcon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          className={[
            'mf-input',
            leftIcon ? 'mf-input--with-icon' : '',
            trailing ? 'mf-input--with-trailing' : '',
            error ? 'mf-input--error' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          {...props}
        />
        {trailing && <span className="mf-input-trailing">{trailing}</span>}
      </div>
      {error && (
        <span id={errorId} className="mf-field__error" role="alert">
          {error}
        </span>
      )}
      {!error && helperText && (
        <span id={helperId} className="mf-field__helper">
          {helperText}
        </span>
      )}
    </div>
  );
});
