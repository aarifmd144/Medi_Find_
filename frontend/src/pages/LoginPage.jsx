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
  ThemeToggle,
} from '../components/ui';
import { getDashboardPath, useAuth } from '../context/AuthContext';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';

export function LoginPage() {
  const navigate = useNavigate();
  const { login, resendVerification } = useAuth();
  const { setUserKey } = useTheme();
  const { addToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState('');
  const [resending, setResending] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setUnverifiedEmail('');
    try {
      const data = await login({ email, password });
      setUserKey(data.user.email);
      addToast({
        title: 'Signed in',
        description: `Welcome back, ${data.user.fullName}.`,
        variant: 'success',
      });
      navigate(getDashboardPath(data.user.role), { replace: true });
    } catch (err) {
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(err.email || email);
      }
      addToast({
        title: 'Sign in failed',
        description: err.message || 'Check your email and password.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedEmail) return;
    setResending(true);
    try {
      const data = await resendVerification(unverifiedEmail);
      addToast({
        title: 'Verification email sent',
        description: data.message,
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Could not resend',
        description: err.message,
        variant: 'error',
      });
    } finally {
      setResending(false);
    }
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
              <Button type="submit" variant="primary" fullWidth disabled={submitting}>
                {submitting ? 'Signing in...' : 'Sign in'}
              </Button>
            </form>

            {unverifiedEmail && (
              <div
                style={{
                  marginTop: '14px',
                  padding: '12px',
                  borderRadius: '10px',
                  border: '1px solid var(--mf-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <span style={{ fontSize: 'var(--mf-text-sm)' }}>
                  Your email <strong>{unverifiedEmail}</strong> is not verified yet.
                </span>
                <Button type="button" variant="outline" onClick={handleResendVerification} disabled={resending}>
                  {resending ? 'Sending link...' : 'Resend verification email'}
                </Button>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                margin: '18px 0',
                color: 'var(--mf-text-muted, #64748b)',
                fontSize: 'var(--mf-text-xs, 12px)',
              }}
            >
              <span style={{ flex: 1, height: '1px', backgroundColor: 'var(--mf-border)' }} />
              <span>OR</span>
              <span style={{ flex: 1, height: '1px', backgroundColor: 'var(--mf-border)' }} />
            </div>

            <GoogleSignInButton label="Continue with Google" />

            <div
              style={{
                marginTop: '20px',
                paddingTop: '16px',
                borderTop: '1px solid var(--mf-border)',
                display: 'flex',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
                fontSize: 'var(--mf-text-sm)',
              }}
            >
              <Link to="/register">Create an account</Link>
              <Link to="/forgot-password">Forgot password?</Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
