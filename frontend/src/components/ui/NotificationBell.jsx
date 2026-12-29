import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Trash2, X } from 'lucide-react';
import { Button } from './Button';

export function NotificationBell({
  notifications = [],
  onMarkAllRead,
  onClearAll,
  onClearOne,
  desktopPermission,
  onEnableDesktopAlerts,
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div className="mf-notif" ref={containerRef}>
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{ minHeight: '44px', minWidth: '44px', padding: '0 10px' }}
      >
        <Bell size={20} />
      </Button>
      {unreadCount > 0 && (
        <span className="mf-notif__count" aria-hidden="true">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}

      {open && (
        <div className="mf-notif__panel" role="region" aria-label="Notifications">
          <div className="mf-notif__header">
            <span style={{ fontSize: 'var(--mf-text-sm)', fontWeight: 600 }}>
              Notifications
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {desktopPermission === 'default' && onEnableDesktopAlerts && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onEnableDesktopAlerts}
                >
                  Enable Desktop Alerts
                </Button>
              )}
              {unreadCount > 0 && onMarkAllRead && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<CheckCheck size={14} />}
                  onClick={onMarkAllRead}
                >
                  Mark all read
                </Button>
              )}
              {notifications.length > 0 && onClearAll && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Trash2 size={14} />}
                  onClick={onClearAll}
                >
                  Clear all
                </Button>
              )}
            </div>
          </div>
          {desktopPermission === 'denied' && (
            <div
              style={{
                padding: '8px 14px',
                fontSize: 'var(--mf-text-xs)',
                color: 'var(--mf-danger, #dc2626)',
                borderBottom: '1px solid var(--mf-border)',
              }}
            >
              Desktop notifications are blocked in browser settings.
            </div>
          )}
          <div className="mf-notif__list">
            {notifications.length === 0 ? (
              <div
                style={{
                  padding: '20px 16px',
                  textAlign: 'center',
                  fontSize: 'var(--mf-text-sm)',
                  color: 'var(--mf-text-muted)',
                }}
              >
                You are all caught up.
              </div>
            ) : (
              notifications.map((item) => (
                <div
                  key={item.id}
                  className={`mf-notif__item ${!item.read ? 'mf-notif__item--unread' : ''}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 'var(--mf-text-sm)', fontWeight: 500 }}>
                      {item.title}
                    </span>
                    {item.message && (
                      <span style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                        {item.message}
                      </span>
                    )}
                    <span style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                      {item.time}
                    </span>
                  </div>
                  {onClearOne && (
                    <button
                      type="button"
                      onClick={() => onClearOne(item.id)}
                      aria-label={`Clear ${item.title}`}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        cursor: 'pointer',
                        padding: '4px',
                        color: 'var(--mf-text-muted)',
                        display: 'inline-flex',
                        flexShrink: 0,
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
