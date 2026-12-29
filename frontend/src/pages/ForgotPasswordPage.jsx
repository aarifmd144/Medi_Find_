import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HeartPulse, Mail } from 'lucide-react';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, ThemeToggle } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function ForgotPasswordPage() {
  const { forgotPassword, resendVerification } = useAuth();
  const { addToast } = useToast();

  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentMessage, setSentMessage] = useState('');
  const [unverifiedEmail, setUnverifiedEmail] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setSentMessage('');
    setUnverifiedEmail('');
    try {
      const data = await forgotPassword(email);
      setSentMessage(data.message || 'If a verified account exists, a password reset link has been sent.');
      addToast({
        title: 'Reset link sent',
        description: 'Check your verified email inbox for the password reset link.',
        variant: 'success',
      });
    } catch (err) {
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(err.email || email);
      }
      addToast({
        title: 'Could not send reset link',
        description: err.message,
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    try {
      const data = await resendVerification(unverifiedEmail);
      addToast({ title: 'Verification email sent', description: data.message, variant: 'success' });
    } catch (err) {
      addToast({ title: 'Failed', description: err.message, variant: 'error' });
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
      <div style={{ width: '100%', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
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
            >
              <HeartPulse size={20} />
            </span>
            <span>MediFind</span>
          </Link>
          <ThemeToggle />
        </div>

        <Card>
          <CardHeader>
            <CardTitle as="h1">Forgot password</CardTitle>
            <CardDescription>
              Enter your verified email address and we will send you a password reset link.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <Input
                label="Verified email address"
                type="email"
                placeholder="you@gmail.com"
                leftIcon={<Mail size={16} />}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <Button type="submit" variant="primary" fullWidth disabled={submitting}>
                {submitting ? 'Sending reset link...' : 'Send password reset link'}
              </Button>
            </form>

            {sentMessage && (
              <p style={{ marginTop: '14px', fontSize: 'var(--mf-text-sm)', color: 'var(--mf-success, #16a34a)' }}>
                {sentMessage}
              </p>
            )}

            {unverifiedEmail && (
              <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-danger, #dc2626)', margin: 0 }}>
                  This email is not verified yet. Verify it first to reset your password.
                </p>
                <Button type="button" variant="outline" onClick={handleResendVerification}>
                  Resend verification email
                </Button>
              </div>
            )}

            <div
              style={{
                marginTop: '20px',
                paddingTop: '16px',
                borderTop: '1px solid var(--mf-border)',
                fontSize: 'var(--mf-text-sm)',
              }}
            >
              <Link to="/login">Back to Sign in</Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
