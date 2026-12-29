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
import { useAuth } from '../context/AuthContext';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import { useToast } from '../context/ToastContext';

export function RegisterPage() {
  const navigate = useNavigate();
  const { register, resendVerification } = useAuth();
  const { addToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('customer');
  const [submitting, setSubmitting] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [resending, setResending] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const data = await register({ fullName, email, password, role });
      if (data.requiresEmailVerification) {
        setPendingVerificationEmail(data.user.email);
        addToast({
          title: 'Verify your email',
          description: data.message || `Verification link sent to ${data.user.email}.`,
          variant: 'success',
        });
        return;
      }
      addToast({
        title: 'Account created',
        description:
          data.user.status === 'pending'
            ? `Registered ${data.user.fullName} as ${data.user.role}. Account is pending admin approval.`
            : `Registered ${data.user.fullName}. You can now sign in.`,
        variant: 'success',
      });
      navigate('/login');
    } catch (err) {
      addToast({
        title: 'Registration failed',
        description: err.message || 'Could not create account.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!pendingVerificationEmail) return;
    setResending(true);
    try {
      const data = await resendVerification(pendingVerificationEmail);
      addToast({ title: 'Verification email sent', description: data.message, variant: 'success' });
    } catch (err) {
      addToast({ title: 'Could not resend', description: err.message, variant: 'error' });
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
            {pendingVerificationEmail ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <p style={{ margin: 0, lineHeight: 1.6 }}>
                  We sent a verification link to <strong>{pendingVerificationEmail}</strong>. Please open your inbox and
                  click the link to verify your email before signing in.
                </p>
                <Button type="button" variant="outline" fullWidth onClick={handleResend} disabled={resending}>
                  {resending ? 'Sending link...' : 'Resend verification email'}
                </Button>
                <Link to="/login" style={{ textDecoration: 'none' }}>
                  <Button type="button" variant="primary" fullWidth>
                    Go to Sign in
                  </Button>
                </Link>
              </div>
            ) : (
              <>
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
                    label="Verified email address"
                    type="email"
                    placeholder="you@gmail.com"
                    leftIcon={<Mail size={16} />}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                  <Input
                    label="Password"
                    type="password"
                    placeholder="Minimum 8 chars (A-z, 0-9, symbol)"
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
                  <Button type="submit" variant="primary" fullWidth disabled={submitting}>
                    {submitting ? 'Creating account...' : 'Create account'}
                  </Button>
                </form>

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

                <GoogleSignInButton label="Sign up with Google" />
              </>
            )}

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
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
