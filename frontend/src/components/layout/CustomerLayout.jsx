import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  CalendarClock,
  HeartPulse,
  Search,
  User,
} from 'lucide-react';
import { NotificationBell, ThemeToggle } from '../ui';

const INITIAL_NOTIFICATIONS = [
  {
    id: 'c1',
    title: 'Reservation #MF-2041 confirmed for 24 hours',
    time: '12 mins ago',
    read: false,
  },
  {
    id: 'c2',
    title: 'Apollo Care Pharmacy is now open nearby',
    time: '1 hour ago',
    read: true,
  },
];

export function CustomerLayout({
  activeTab = 'search',
  onTabChange,
  children,
}) {
  const [notifications, setNotifications] = useState(INITIAL_NOTIFICATIONS);

  const navItems = [
    { id: 'search', label: 'Search', icon: Search, to: '/' },
    { id: 'reservations', label: 'Reservations', icon: CalendarClock, to: '/?tab=reservations' },
    { id: 'assistant', label: 'Assistant', icon: Bot, to: '/?tab=assistant' },
    { id: 'profile', label: 'Profile', icon: User, to: '/?tab=profile' },
  ];

  const handleMarkAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  return (
    <div className="mf-customer-shell">
      <header className="mf-customer-topbar">
        <Link
          to="/"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            color: 'var(--mf-text)',
            fontWeight: 700,
            fontSize: 'var(--mf-text-lg)',
            textDecoration: 'none',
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

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <Link
            to="/design-system"
            className="mf-btn mf-btn--ghost mf-btn--sm"
            style={{ minHeight: '44px' }}
          >
            Design System
          </Link>
          <NotificationBell
            notifications={notifications}
            onMarkAllRead={handleMarkAllRead}
          />
          <ThemeToggle />
        </div>
      </header>

      <main className="mf-customer-main mf-page-enter">{children}</main>

      <nav className="mf-bottom-nav" aria-label="Customer navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange?.(item.id)}
              className={`mf-bottom-nav__item ${
                isActive ? 'mf-bottom-nav__item--active' : ''
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={20} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
