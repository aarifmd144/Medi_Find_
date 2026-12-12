import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  HeartPulse,
  LogOut,
  Menu,
  Search,
  UserCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Drawer,
  Input,
  NotificationBell,
  ThemeToggle,
} from '../ui';

export function DashboardLayout({
  roleLabel,
  userName = 'Dr. Kavitha',
  navItems = [],
  searchPlaceholder = 'Search medicines, batches, or orders...',
  searchValue = '',
  onSearchChange,
  notifications: initialNotifications = [],
  children,
}) {
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState(initialNotifications);

  const handleMarkAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const renderSidebarContent = (onNavigate) => (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '24px' }}>
      <div>
        <Link
          to="/"
          onClick={onNavigate}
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
            {roleLabel}
          </Badge>
        </div>
      </div>

      <nav aria-label={`${roleLabel} navigation`} style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = location.pathname === item.to;
          return (
            <Link
              key={item.to + item.label}
              to={item.to}
              onClick={onNavigate}
              className={`mf-dash-nav-item ${isActive ? 'mf-dash-nav-item--active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
            >
              {Icon && <Icon size={18} aria-hidden="true" />}
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div style={{ borderTop: '1px solid var(--mf-border)', paddingTop: '16px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <Link
          to="/design-system"
          onClick={onNavigate}
          className="mf-dash-nav-item"
        >
          <span>Design System</span>
        </Link>
        <Link
          to="/login"
          onClick={onNavigate}
          className="mf-dash-nav-item"
        >
          <LogOut size={18} aria-hidden="true" />
          <span>Sign out</span>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="mf-dash-shell">
      <aside className="mf-dash-sidebar">{renderSidebarContent()}</aside>

      <Drawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title="Menu"
        side="left"
      >
        {renderSidebarContent(() => setMobileMenuOpen(false))}
      </Drawer>

      <div className="mf-dash-main-wrap">
        <header className="mf-dash-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, maxWidth: '460px' }}>
            <Button
              variant="ghost"
              size="sm"
              className="mf-mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              style={{ minHeight: '44px', minWidth: '44px' }}
            >
              <Menu size={20} />
            </Button>
            <div style={{ flex: 1 }}>
              <Input
                aria-label="Dashboard search"
                placeholder={searchPlaceholder}
                value={searchValue}
                onChange={(e) => onSearchChange?.(e.target.value)}
                leftIcon={<Search size={16} />}
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', position: 'relative' }}>
            <NotificationBell
              notifications={notifications}
              onMarkAllRead={handleMarkAllRead}
            />
            <ThemeToggle />

            <div style={{ position: 'relative' }}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                leftIcon={<UserCheck size={16} />}
                rightIcon={<ChevronDown size={14} />}
                style={{ minHeight: '44px' }}
              >
                {userName}
              </Button>
              {profileMenuOpen && (
                <div
                  role="menu"
                  className="mf-notif__panel"
                  style={{ width: '210px', padding: '8px' }}
                >
                  <Link
                    role="menuitem"
                    to="/"
                    className="mf-dash-nav-item"
                    onClick={() => setProfileMenuOpen(false)}
                  >
                    Customer Search
                  </Link>
                  <Link
                    role="menuitem"
                    to="/owner"
                    className="mf-dash-nav-item"
                    onClick={() => setProfileMenuOpen(false)}
                  >
                    Owner Dashboard
                  </Link>
                  <Link
                    role="menuitem"
                    to="/supplier"
                    className="mf-dash-nav-item"
                    onClick={() => setProfileMenuOpen(false)}
                  >
                    Supplier Dashboard
                  </Link>
                  <Link
                    role="menuitem"
                    to="/admin"
                    className="mf-dash-nav-item"
                    onClick={() => setProfileMenuOpen(false)}
                  >
                    Admin Dashboard
                  </Link>
                  <Link
                    role="menuitem"
                    to="/login"
                    className="mf-dash-nav-item"
                    onClick={() => setProfileMenuOpen(false)}
                  >
                    Switch Account
                  </Link>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mf-dash-content mf-page-enter">{children}</main>
      </div>
    </div>
  );
}
