import { useId, useState } from 'react';

export function Tabs({ tabs = [], defaultTab, value, onChange, className = '' }) {
  const baseId = useId();
  const getTabId = (tab) => tab?.id ?? tab?.value;
  const [internalTab, setInternalTab] = useState(defaultTab || getTabId(tabs[0]));
  const activeTab = value !== undefined ? value : internalTab;

  const selectTab = (id) => {
    if (value === undefined) setInternalTab(id);
    onChange?.(id);
  };

  const handleKeyDown = (e, index) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = tabs[(index + 1) % tabs.length];
      if (next) selectTab(getTabId(next));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = tabs[(index - 1 + tabs.length) % tabs.length];
      if (prev) selectTab(getTabId(prev));
    }
  };

  const current = tabs.find((t) => getTabId(t) === activeTab) || tabs[0];

  return (
    <div className={className}>
      <div className="mf-tabs__list" role="tablist">
        {tabs.map((tab, idx) => {
          const tabId = getTabId(tab);
          const isSelected = tabId === getTabId(current);
          return (
            <button
              key={tabId}
              id={`${baseId}-tab-${tabId}`}
              role="tab"
              type="button"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${tabId}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectTab(tabId)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={`mf-tabs__tab ${isSelected ? 'mf-tabs__tab--active' : ''}`}
            >
              {tab.icon && <span aria-hidden="true">{tab.icon}</span>}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
      {current?.content !== undefined && (
        <div
          id={`${baseId}-panel-${getTabId(current)}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${getTabId(current)}`}
          className="mf-tabs__panel"
        >
          {current.content}
        </div>
      )}
    </div>
  );
}
