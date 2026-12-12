import { forwardRef, useId } from 'react';
import { ChevronDown } from 'lucide-react';

export const Select = forwardRef(function Select(
  {
    label,
    id,
    options = [],
    placeholder,
    helperText,
    error,
    required = false,
    className = '',
    children,
    ...props
  },
  ref
) {
  const generatedId = useId();
  const selectId = id || generatedId;
  const helperId = helperText ? `${selectId}-helper` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`mf-field ${className}`}>
      {label && (
        <label htmlFor={selectId} className="mf-field__label">
          <span>{label}</span>
          {required && (
            <span className="mf-field__required" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <div className="mf-select-wrap">
        <select
          ref={ref}
          id={selectId}
          required={required}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          className={['mf-select', error ? 'mf-select--error' : ''].filter(Boolean).join(' ')}
          {...props}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))}
          {children}
        </select>
        <span className="mf-select__chevron" aria-hidden="true">
          <ChevronDown size={16} />
        </span>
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
