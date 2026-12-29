import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, HeartPulse, MailWarning } from 'lucide-react';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, ThemeToggle } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const { verifyEmailToken, resendVerification } = useAuth();
  const { addToast } = useToast();

  const [status, setStatus] = useState(token ? 'verifying' : 'missing');
  const [message, setMessage] = useState('');
  const [resendEmail, setResendEmail] = useState('');
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;

    verifyEmailToken(token)
      .then((data) => {
        if (!active) return;
        setStatus('verified');
        setMessage(data.message || 'Email verified successfully! You can now sign in.');
      })
      .catch((err) => {
        if (!active) return;
        setStatus('error');
        setMessage(err.message || 'Verification link is invalid or expired.');
      });

    return () => {
      active = false;
    };
  }, [token, verifyEmailToken]);

  const handleResend = async (e) => {
    e.preventDefault();
    setResending(true);
    try {
      const data = await resendVerification(resendEmail);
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
            <CardTitle as="h1">Email Verification</CardTitle>
            <CardDescription>
              {status === 'verifying' && 'Verifying your email address...'}
              {status === 'verified' && 'Your email has been verified.'}
              {(status === 'error' || status === 'missing') && 'Unable to verify email automatically.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {status === 'verifying' && <p>Please wait a moment while we confirm your link.</p>}

            {status === 'verified' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--mf-success, #16a34a)' }}>
                  <CheckCircle2 size={20} />
                  <span>{message}</span>
                </div>
                <Link to="/login" style={{ textDecoration: 'none' }}>
                  <Button variant="primary" fullWidth>
                    Go to Sign in
                  </Button>
                </Link>
              </div>
            )}

            {(status === 'error' || status === 'missing') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--mf-danger, #dc2626)' }}>
                  <MailWarning size={20} />
                  <span>{message || 'No verification token found in the URL.'}</span>
                </div>
                <form onSubmit={handleResend} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <Input
                    label="Resend verification link"
                    type="email"
                    placeholder="Enter your registered email"
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    required
                  />
                  <Button type="submit" variant="primary" fullWidth disabled={resending}>
                    {resending ? 'Sending...' : 'Resend verification email'}
                  </Button>
                </form>
                <Link to="/login" style={{ fontSize: 'var(--mf-text-sm)' }}>
                  Back to Sign in
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
