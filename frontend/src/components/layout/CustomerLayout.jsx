import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlarmClock,
  Bot,
  CalendarClock,
  HeartPulse,
  Home,
  Menu,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { API_BASE_URL, apiFetch } from '../../utils/api';
import { Badge, Button, Drawer, NotificationBell, ThemeToggle } from '../ui';

function formatNotifTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function showDesktopNotification(title, body, tag) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title || 'MediFind', {
      body: body || '',
      icon: '/favicon.svg',
      tag: tag || undefined,
    });
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus errors
      }
      n.close();
    };
  } catch {
    if (navigator.serviceWorker?.ready) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title || 'MediFind', { body: body || '', icon: '/favicon.svg', tag }))
        .catch(() => {});
    }
  }
}

export function CustomerLayout({
  activeTab = 'search',
  onTabChange,
  onOpenReminders,
  reminderCount = 0,
  children,
}) {
  const { token, user } = useAuth();
  const { addToast } = useToast();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const isSecure = typeof window === 'undefined' ? true : Boolean(window.isSecureContext);
  const [desktopPermission, setDesktopPermission] = useState(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    if (!window.isSecureContext) return 'insecure_origin';
    return Notification.permission;
  });
  const seenIdsRef = useRef(new Set());
  const initializedRef = useRef(false);

  const loadNotifications = useCallback(async () => {
    if (!token) {
      setNotifications([]);
      return;
    }
    try {
      const res = await apiFetch(`${API_BASE_URL}/api/notifications`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      const rows = Array.isArray(data.notifications) ? data.notifications : [];

      if (!initializedRef.current) {
        rows.forEach((r) => seenIdsRef.current.add(r.id));
        initializedRef.current = true;
      } else {
        for (const r of rows) {
          if (!seenIdsRef.current.has(r.id)) {
            seenIdsRef.current.add(r.id);
            if (!r.is_read) {
              addToast({
                title: r.title || 'MediFind Notification',
                description: r.message || '',
                variant: 'info',
              });
              if (isSecure) {
                showDesktopNotification(r.title, r.message, `medifind-notif-${r.id}`);
              }
            }
          }
        }
      }

      setNotifications(
        rows.map((r) => ({
          id: r.id,
          title: r.title,
          message: r.message,
          time: formatNotifTime(r.created_at),
          read: Boolean(r.is_read),
        }))
      );
    } catch {
      // ignore network/offline errors
    }
  }, [token, addToast, isSecure]);

  const subscribeWebPush = useCallback(async () => {
    if (!token || !isSecure) return;
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      await navigator.serviceWorker.register('/sw.js');
      const reg = await navigator.serviceWorker.ready;
      const keyRes = await apiFetch(`${API_BASE_URL}/api/notifications/push-key`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!keyRes.ok) return;
      const { publicKey } = await keyRes.json();
      if (!publicKey) return;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }
      await apiFetch(`${API_BASE_URL}/api/notifications/push-subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
    } catch {
      // ignore push subscription errors
    }
  }, [token, isSecure]);

  useEffect(() => {
    initializedRef.current = false;
    seenIdsRef.current = new Set();
    loadNotifications();
    subscribeWebPush();
    if (!token) return undefined;
    const timer = setInterval(loadNotifications, 15000);
    return () => clearInterval(timer);
  }, [token, loadNotifications, subscribeWebPush]);

  const handleEnableDesktopAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setDesktopPermission(perm);
      if (perm === 'granted') {
        await subscribeWebPush();
        showDesktopNotification(
          'MediFind Desktop Alerts Enabled',
          'You will now receive popup notifications even when the MediFind tab is closed.',
          'medifind-test-enabled'
        );
      }
    } catch {
      // ignore
    }
  };

  const navItems = [
    { id: 'search', label: 'Home', icon: Home },
    { id: 'reservations', label: 'Reservations', icon: CalendarClock },
    { id: 'reminders', label: 'Reminders', icon: AlarmClock },
    { id: 'assistant', label: 'Assistant', icon: Bot },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (!token || unread.length === 0) return;
    await Promise.allSettled(
      unread.map((n) =>
        apiFetch(`${API_BASE_URL}/api/notifications/${n.id}/read`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}` },
        })
      )
    );
  };

  const handleClearAllNotifications = async () => {
    setNotifications([]);
    if (!token) return;
    try {
      await apiFetch(`${API_BASE_URL}/api/notifications`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // ignore
    }
  };

  const handleClearOneNotification = async (id) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (!token) return;
    try {
      await apiFetch(`${API_BASE_URL}/api/notifications/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // ignore
    }
  };

  const renderSidebarContent = (onSelect) => (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '24px' }}>
      <div>
        <Link
          to="/search"
          onClick={() => {
            onTabChange?.('search');
            onSelect?.();
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '10px',
            color: 'var(--mf-text)',
            fontWeight: 700,
            fontSize: 'var(--mf-text-lg)',
            textDecoration: 'none',
            padding: '0 8px',
          }}
        >
          <span
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '10px',
              backgroundColor: 'var(--mf-primary)',
              color: '#ffffff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            aria-hidden="true"
          >
            <HeartPulse size={18} />
          </span>
          <span>MediFind</span>
        </Link>
        <div style={{ marginTop: '10px', paddingLeft: '8px' }}>
          <Badge variant="verified" showIcon={false}>
            Patient
          </Badge>
        </div>
      </div>

      <nav aria-label="Customer navigation" style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onTabChange?.(item.id);
                onSelect?.();
              }}
              className={`mf-dash-nav-item ${isActive ? 'mf-dash-nav-item--active' : ''}`}
              style={{
                border: 'none',
                background: isActive ? undefined : 'transparent',
                cursor: 'pointer',
                width: '100%',
                textAlign: 'left',
              }}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {user && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--mf-radius-md)',
            border: '1px solid var(--mf-border)',
            fontSize: 'var(--mf-text-xs)',
            color: 'var(--mf-text-muted)',
          }}
        >
          <div style={{ fontWeight: 600, color: 'var(--mf-text)' }}>{user.fullName}</div>
          <div>{user.uniqueId || user.email}</div>
        </div>
      )}
    </div>
  );

  return (
    <div className="mf-dash-shell">
      <div className="mf-dash-main-wrap">
        <header className="mf-dash-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              style={{ minHeight: '44px', minWidth: '44px' }}
            >
              <Menu size={20} />
            </Button>
            <Link
              to="/search"
              onClick={() => onTabChange?.('search')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                color: 'var(--mf-text)',
                fontWeight: 700,
                fontSize: 'var(--mf-text-base)',
                textDecoration: 'none',
              }}
            >
              <span
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--mf-primary)',
                  color: '#ffffff',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                aria-hidden="true"
              >
                <HeartPulse size={16} />
              </span>
              <span>MediFind</span>
            </Link>
            <Badge variant="verified" showIcon={false}>
              Patient
            </Badge>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {onOpenReminders && (
              <button
                type="button"
                onClick={onOpenReminders}
                className="mf-btn mf-btn--secondary mf-btn--sm"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                aria-label="Open saved reminders sidebar"
              >
                <CalendarClock size={16} aria-hidden="true" />
                <span>Reminders</span>
                {reminderCount > 0 && (
                  <span
                    style={{
                      minWidth: '18px',
                      height: '18px',
                      padding: '0 5px',
                      borderRadius: '999px',
                      backgroundColor: 'var(--mf-primary)',
                      color: '#ffffff',
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {reminderCount}
                  </span>
                )}
              </button>
            )}
            <NotificationBell
              notifications={notifications}
              onMarkAllRead={handleMarkAllRead}
              onClearAll={handleClearAllNotifications}
              onClearOne={handleClearOneNotification}
              desktopPermission={desktopPermission}
              onEnableDesktopAlerts={handleEnableDesktopAlerts}
            />
            <ThemeToggle />
          </div>
        </header>

        <main className="mf-customer-main mf-page-enter" style={{ width: '100%' }}>
          {children}
        </main>
      </div>

      <Drawer
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        title="Navigation"
        side="left"
      >
        {renderSidebarContent(() => setMobileNavOpen(false))}
      </Drawer>
    </div>
  );
}
