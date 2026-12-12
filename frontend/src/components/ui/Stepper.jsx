import { Check } from 'lucide-react';

export function Stepper({ steps = [], currentStep = 0 }) {
  return (
    <nav aria-label="Progress" className="mf-stepper">
      {steps.map((step, index) => {
        const isDone = index < currentStep;
        const isActive = index === currentStep;
        const statusClass = isDone
          ? 'mf-stepper__item--done'
          : isActive
            ? 'mf-stepper__item--active'
            : '';

        return (
          <div
            key={step.id || step.label || index}
            className={`mf-stepper__item ${statusClass}`.trim()}
            aria-current={isActive ? 'step' : undefined}
          >
            <span className="mf-stepper__circle">
              {isDone ? <Check size={16} aria-hidden="true" /> : index + 1}
            </span>
            <span className="mf-stepper__label">{step.label}</span>
            {index < steps.length - 1 && (
              <span className="mf-stepper__line" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </nav>
  );
}
