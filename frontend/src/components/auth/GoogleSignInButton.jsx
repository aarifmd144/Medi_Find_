import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Select } from '../ui';
import { getDashboardPath, useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { API_BASE_URL } from '../../utils/api';

let googleScriptPromise = null;

function loadGoogleGsiScript() {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.id) return Promise.resolve(true);
  if (googleScriptPromise) return googleScriptPromise;

  googleScriptPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(window.google?.accounts?.id));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return googleScriptPromise;
}

export function GoogleSignInButton({ label = 'Continue with Google' }) {
  const navigate = useNavigate();
  const { loginWithGoogle } = useAuth();
  const { setUserKey } = useTheme();
  const { addToast } = useToast();
  const containerRef = useRef(null);

  const [clientId, setClientId] = useState(import.meta.env.VITE_GOOGLE_CLIENT_ID || '');
  const [gsiReady, setGsiReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingGoogle, setPendingGoogle] = useState(null);
  const [selectedRole, setSelectedRole] = useState('customer');

  const completeGoogleSignIn = async (credential, role) => {
    setLoading(true);
    try {
      const data = await loginWithGoogle(credential, role);
      if (data.requiresRoleSelection) {
        setPendingGoogle({
          credential,
          email: data.googleProfile?.email || '',
          fullName: data.googleProfile?.fullName || '',
        });
        return;
      }
      setPendingGoogle(null);
      setUserKey(data.user.email);
      addToast({
        title: 'Signed in with Google',
        description:
          data.user.status === 'pending'
            ? `Welcome, ${data.user.fullName}. Your ${data.user.role} account is pending admin approval.`
            : `Welcome, ${data.user.fullName}.`,
        variant: 'success',
      });
      navigate(getDashboardPath(data.user.role), { replace: true });
    } catch (err) {
      addToast({
        title: 'Google sign-in failed',
        description: err.message || 'Could not sign in with Google.',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (clientId || import.meta.env.MODE === 'test') return undefined;

    fetch(`${API_BASE_URL}/api/auth/google/config`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.enabled && data?.clientId) {
          setClientId(data.clientId);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [clientId]);

  useEffect(() => {
    let active = true;
    if (!clientId || import.meta.env.MODE === 'test') return undefined;

    loadGoogleGsiScript().then((loaded) => {
      if (!active || !loaded || !containerRef.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (response) => {
          if (!response?.credential) return;
          await completeGoogleSignIn(response.credential);
        },
      });
      containerRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(containerRef.current, {
        theme: 'outline',
        size: 'large',
        width: containerRef.current.offsetWidth || 360,
        text: 'continue_with',
      });
      setGsiReady(true);
    });

    return () => {
      active = false;
    };
  }, [clientId]);

  const handleFallbackClick = () => {
    addToast({
      title: 'Google Sign-In needs Client ID',
      description: 'Add GOOGLE_CLIENT_ID in backend/.env and restart the server to enable Google login.',
      variant: 'info',
    });
  };

  if (pendingGoogle) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '14px',
          borderRadius: 'var(--mf-radius-md, 10px)',
          border: '1px solid var(--mf-border)',
          backgroundColor: 'var(--mf-surface-muted, var(--mf-bg))',
        }}
      >
        <div style={{ fontSize: 'var(--mf-text-sm, 14px)', color: 'var(--mf-text)' }}>
          <strong>Select your account role</strong>
          {pendingGoogle.email ? (
            <div style={{ fontSize: 'var(--mf-text-xs, 12px)', color: 'var(--mf-text-muted)', marginTop: '2px' }}>
              Continuing as {pendingGoogle.fullName || pendingGoogle.email} ({pendingGoogle.email})
            </div>
          ) : null}
        </div>
        <Select
          label="Role"
          value={selectedRole}
          onChange={(e) => setSelectedRole(e.target.value)}
          options={[
            { value: 'customer', label: 'Customer (Patient)' },
            { value: 'owner', label: 'Pharmacy Owner' },
            { value: 'supplier', label: 'Medicine Supplier' },
          ]}
        />
        <div style={{ display: 'flex', gap: '8px' }}>
          <Button
            type="button"
            variant="primary"
            fullWidth
            disabled={loading}
            onClick={() => completeGoogleSignIn(pendingGoogle.credential, selectedRole)}
          >
            {loading ? 'Creating account...' : 'Continue'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => setPendingGoogle(null)}
          >
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div
        ref={containerRef}
        style={{
          display: gsiReady ? 'flex' : 'none',
          justifyContent: 'center',
          minHeight: '42px',
          opacity: loading ? 0.6 : 1,
          pointerEvents: loading ? 'none' : 'auto',
        }}
      />
      {!gsiReady && (
        <Button type="button" variant="outline" fullWidth onClick={handleFallbackClick}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          <span>{label}</span>
        </Button>
      )}
    </div>
  );
}
