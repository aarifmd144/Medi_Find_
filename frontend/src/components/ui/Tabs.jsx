import { useId, useState } from 'react';

export function Tabs({ tabs = [], defaultTab, value, onChange, className = '' }) {
  const baseId = useId();
  const [internalTab, setInternalTab] = useState(defaultTab || tabs[0]?.id);
  const activeTab = value !== undefined ? value : internalTab;

  const selectTab = (id) => {
    if (value === undefined) setInternalTab(id);
    onChange?.(id);
  };

  const handleKeyDown = (e, index) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = tabs[(index + 1) % tabs.length];
      if (next) selectTab(next.id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = tabs[(index - 1 + tabs.length) % tabs.length];
      if (prev) selectTab(prev.id);
    }
  };

  const current = tabs.find((t) => t.id === activeTab) || tabs[0];

  return (
    <div className={className}>
      <div className="mf-tabs__list" role="tablist">
        {tabs.map((tab, idx) => {
          const isSelected = tab.id === current?.id;
          return (
            <button
              key={tab.id}
              id={`${baseId}-tab-${tab.id}`}
              role="tab"
              type="button"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={`mf-tabs__tab ${isSelected ? 'mf-tabs__tab--active' : ''}`}
            >
              {tab.icon && <span aria-hidden="true">{tab.icon}</span>}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
      {current && (
        <div
          id={`${baseId}-panel-${current.id}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${current.id}`}
          className="mf-tabs__panel"
        >
          {current.content}
        </div>
      )}
    </div>
  );
}
