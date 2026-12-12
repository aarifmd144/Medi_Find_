import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HeartPulse, Lock, Mail, User } from 'lucide-react';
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
import { useToast } from '../context/ToastContext';

export function RegisterPage() {
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('customer');

  const handleSubmit = (e) => {
    e.preventDefault();
    addToast({
      title: 'Account preview created',
      description: `Registered ${fullName || 'user'} as ${role}.`,
      variant: 'success',
    });
    navigate('/login');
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
          maxWidth: '460px',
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
                Create your account
              </CardTitle>
              <CardDescription>
                Join MediFind as a patient, verified pharmacy owner, or supplier.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <Input
                label="Full name"
                placeholder="Anand Sundaram"
                leftIcon={<User size={16} />}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
              <Input
                label="Email address"
                type="email"
                placeholder="anand@example.com"
                leftIcon={<Mail size={16} />}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <Input
                label="Password"
                type="password"
                placeholder="Minimum 8 characters"
                leftIcon={<Lock size={16} />}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <Select
                label="Role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                options={[
                  { value: 'customer', label: 'Customer (Patient)' },
                  { value: 'owner', label: 'Pharmacy Owner' },
                  { value: 'supplier', label: 'Medicine Supplier' },
                ]}
              />
              <Button type="submit" variant="primary" fullWidth>
                Create account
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
              <Link to="/login">Already have an account? Sign in</Link>
              <Link to="/design-system">Design System</Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
