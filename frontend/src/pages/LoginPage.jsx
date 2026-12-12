import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HeartPulse, Lock, Mail } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
  ThemeToggle,
} from '../components/ui';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';

const ROLE_ROUTES = {
  customer: '/',
  owner: '/owner',
  supplier: '/supplier',
  admin: '/admin',
};

export function LoginPage() {
  const navigate = useNavigate();
  const { setUserKey } = useTheme();
  const { addToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('customer');

  const handleSubmit = (e) => {
    e.preventDefault();
    setUserKey(email || `${role}-demo`);
    addToast({
      title: 'Signed in (Demo Preview)',
      description: `Navigated to ${role} workspace.`,
      variant: 'success',
    });
    navigate(ROLE_ROUTES[role] || '/');
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
        backgroundColor: 'var(--mf-bg)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '440px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
        className="mf-page-enter"
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Link
            to="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '10px',
              color: 'var(--mf-text)',
              fontWeight: 700,
              fontSize: 'var(--mf-text-xl)',
              textDecoration: 'none',
            }}
          >
            <span
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '12px',
                backgroundColor: 'var(--mf-primary)',
                color: '#ffffff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              aria-hidden="true"
            >
              <HeartPulse size={20} />
            </span>
            <span>MediFind</span>
          </Link>
          <ThemeToggle />
        </div>

        <Card>
          <CardHeader>
            <div>
              <CardTitle as="h1" style={{ fontSize: 'var(--mf-text-2xl)' }}>
                Sign in to MediFind
              </CardTitle>
              <CardDescription>
                Access real-time pharmacy stock, reservations, and supply management.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <Input
                label="Email address"
                type="email"
                placeholder="you@pharmacy.org"
                leftIcon={<Mail size={16} />}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <Input
                label="Password"
                type="password"
                placeholder="Enter your password"
                leftIcon={<Lock size={16} />}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <Select
                label="Preview workspace role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                options={[
                  { value: 'customer', label: 'Customer' },
                  { value: 'owner', label: 'Pharmacy Owner' },
                  { value: 'supplier', label: 'Supplier' },
                  { value: 'admin', label: 'Admin' },
                ]}
              />
              <Button type="submit" variant="primary" fullWidth>
                Sign in
              </Button>
            </form>

            <div
              style={{
                marginTop: '20px',
                paddingTop: '16px',
                borderTop: '1px solid var(--mf-border)',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 'var(--mf-text-sm)',
              }}
            >
              <Link to="/register">Create an account</Link>
              <Link to="/design-system">View Design System</Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
