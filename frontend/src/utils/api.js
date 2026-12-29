export const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  (typeof window !== 'undefined' && window.location?.hostname
    ? window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      ? `${window.location.protocol}//${window.location.hostname}:5000`
      : window.location.origin
    : 'http://localhost:5000');

function cleanHeaders(headers) {
  if (!headers) return undefined;
  const next = { ...headers };
  if (next.Authorization === 'Bearer cookie-session' || next.Authorization === 'Bearer null' || next.Authorization === 'Bearer undefined') {
    delete next.Authorization;
  }
  return next;
}

export async function apiFetch(input, init = {}) {
  const nextInit = {
    ...init,
    credentials: 'include',
    headers: cleanHeaders(init.headers),
  };

  let res = await globalThis.fetch(input, nextInit);

  if (
    res.status === 401 &&
    typeof input === 'string' &&
    input.startsWith(API_BASE_URL) &&
    !input.includes('/api/auth/')
  ) {
    try {
      const refreshRes = await globalThis.fetch(`${API_BASE_URL}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (refreshRes.ok) {
        res = await globalThis.fetch(input, nextInit);
      }
    } catch {
      // Ignore refresh network error
    }
  }

  return res;
}
