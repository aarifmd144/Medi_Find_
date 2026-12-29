import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  HeartPulse,
  LogOut,
  Menu,
  Search,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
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
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSignOut = async (onDone) => {
    onDone?.();
    setProfileMenuOpen(false);
    await logout?.();
    navigate('/login');
  };
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState(initialNotifications);

  useEffect(() => {
    setNotifications(initialNotifications);
  }, [initialNotifications]);

  const handleMarkAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  useEffect(() => {
    if (location.hash) {
      const targetId = location.hash.slice(1);
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [location.pathname, location.hash]);

  const handleNavClick = (item, onNavigate) => {
    onNavigate?.();
    const hashIdx = item.to.indexOf('#');
    if (hashIdx !== -1) {
      const targetId = item.to.slice(hashIdx + 1);
      requestAnimationFrame(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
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
          const currentFull = `${location.pathname}${location.hash}`;
          const isActive = item.to.includes('#')
            ? currentFull === item.to
            : location.pathname === item.to && !location.hash;
          return (
            <Link
              key={item.to + item.label}
              to={item.to}
              onClick={() => handleNavClick(item, onNavigate)}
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
        <button
          type="button"
          onClick={() => handleSignOut(onNavigate)}
          className="mf-dash-nav-item"
          style={{ border: 'none', background: 'transparent', width: '100%', textAlign: 'left', cursor: 'pointer' }}
        >
          <LogOut size={18} aria-hidden="true" />
          <span>Sign out</span>
        </button>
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
                  style={{ width: '180px', padding: '8px' }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="mf-dash-nav-item"
                    style={{ border: 'none', background: 'transparent', width: '100%', textAlign: 'left', cursor: 'pointer' }}
                    onClick={() => handleSignOut()}
                  >
                    <LogOut size={16} aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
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
