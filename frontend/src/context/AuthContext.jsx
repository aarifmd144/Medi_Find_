import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { API_BASE_URL } from '../utils/api';

const ROLE_DASHBOARDS = {
  customer: '/search',
  owner: '/owner',
  supplier: '/supplier',
  admin: '/admin',
};

export function getDashboardPath(role) {
  return ROLE_DASHBOARDS[role] || '/login';
}

function readInitialTestUser() {
  if (import.meta.env.MODE !== 'test') return { user: null, token: null };
  try {
    const raw = window.localStorage.getItem('medifind-auth');
    if (!raw) return { user: null, token: null };
    const parsed = JSON.parse(raw);
    return { user: parsed?.user || null, token: parsed?.token || null };
  } catch {
    return { user: null, token: null };
  }
}

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(readInitialTestUser);
  const [isHydrating, setIsHydrating] = useState(import.meta.env.MODE !== 'test');

  const setSession = (nextAuth) => {
    setAuth({
      user: nextAuth?.user || null,
      token: nextAuth?.token || null,
    });
  };

  useEffect(() => {
    if (import.meta.env.MODE === 'test') return undefined;
    let active = true;

    async function hydrateFromCookies() {
      try {
        let res = await fetch(`${API_BASE_URL}/api/auth/me`, { credentials: 'include' });
        if (res.status === 401) {
          const refRes = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
            method: 'POST',
            credentials: 'include',
          });
          if (refRes.ok) {
            res = await fetch(`${API_BASE_URL}/api/auth/me`, { credentials: 'include' });
          }
        }
        if (res.ok && active) {
          const data = await res.json();
          setSession({ user: data.user, token: 'cookie-session' });
        }
      } catch {
        // Offline or backend unavailable
      } finally {
        if (active) {
          setIsHydrating(false);
        }
      }
    }

    hydrateFromCookies();
    return () => {
      active = false;
    };
  }, []);

  const login = async ({ email, password }) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || 'Login failed');
      err.code = data.code;
      err.email = data.email;
      throw err;
    }
    setSession({ user: data.user, token: 'cookie-session' });
    return data;
  };

  const loginWithGoogle = async (credential, role) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(role ? { credential, role } : { credential }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Google sign-in failed');
    }
    if (!data.requiresRoleSelection && data.user) {
      setSession({ user: data.user, token: 'cookie-session' });
    }
    return data;
  };

  const register = async ({ fullName, email, password, role }) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ fullName, email, password, role }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Registration failed');
    }
    return data;
  };

  const verifyEmailToken = async (token) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ token }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Email verification failed');
    }
    return data;
  };

  const resendVerification = async (email) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not resend verification email');
    }
    return data;
  };

  const forgotPassword = async (email) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || 'Could not send reset link');
      err.code = data.code;
      err.email = data.email;
      throw err;
    }
    return data;
  };

  const resetPassword = async ({ token, password }) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ token, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Password reset failed');
    }
    return data;
  };

  const logout = async () => {
    try {
      await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Ignore network errors on logout
    }
    setSession({ user: null, token: null });
  };

  const value = useMemo(
    () => ({
      user: auth.user,
      token: auth.token,
      isAuthenticated: Boolean(auth.user),
      isHydrating,
      login,
      loginWithGoogle,
      register,
      verifyEmailToken,
      resendVerification,
      forgotPassword,
      resetPassword,
      logout,
      setSession,
    }),
    [auth, isHydrating]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
