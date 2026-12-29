import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';

function renderAtRoute(initialRoute = '/', authSession = null) {
  if (authSession) {
    window.localStorage.setItem('medifind-auth', JSON.stringify(authSession));
  } else {
    window.localStorage.removeItem('medifind-auth');
  }

  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('MediFind Design System & Pages', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('renders the /design-system page with all component sections', () => {
    renderAtRoute('/design-system');
    expect(screen.getByText('MediFind Design System')).toBeInTheDocument();
    expect(screen.getByText('1. Colour Palette & Per-User Theme')).toBeInTheDocument();
    expect(screen.getByText('2. Typography (Inter + Noto Sans Tamil)')).toBeInTheDocument();
    expect(screen.getByText('3. Buttons, Badges & Chips')).toBeInTheDocument();
    expect(screen.getByText('6. Sortable Inventory Table')).toBeInTheDocument();
    expect(screen.getByText('7. File Upload with Preview')).toBeInTheDocument();
    expect(screen.getByText('8. Camera Capture')).toBeInTheDocument();
    expect(screen.getByText('9. Modal, Drawer & Toasts')).toBeInTheDocument();
  });

  it('toggles dark mode and persists preference per user', () => {
    renderAtRoute('/design-system');
    const toggleBtn = screen.getByRole('button', { name: /switch to dark mode/i });
    fireEvent.click(toggleBtn);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem('medifind-theme:guest')).toBe('dark');

    const userSelect = screen.getByLabelText(/remember theme for user/i);
    fireEvent.change(userSelect, { target: { value: 'owner-kavitha' } });
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('opens and closes modal on /design-system', () => {
    renderAtRoute('/design-system');
    fireEvent.click(screen.getByRole('button', { name: 'Open Modal' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders public pages and role-restricted dashboards for matching roles', () => {
    const publicRoutes = [
      { path: '/', heading: 'Sign in to MediFind', auth: null },
      {
        path: '/search',
        heading: 'Find medicines nearby',
        auth: { token: 't', user: { id: 10, role: 'customer', fullName: 'Customer' } },
      },
      { path: '/login', heading: 'Sign in to MediFind', auth: null },
      { path: '/register', heading: 'Create your account', auth: null },
      {
        path: '/owner',
        heading: 'Owner Dashboard',
        auth: { token: 't', user: { id: 1, role: 'owner', fullName: 'Owner' } },
      },
      {
        path: '/supplier',
        heading: 'Supplier Dashboard',
        auth: { token: 't', user: { id: 2, role: 'supplier', fullName: 'Supplier' } },
      },
      {
        path: '/admin',
        heading: 'Admin Dashboard',
        auth: { token: 't', user: { id: 3, role: 'admin', fullName: 'Admin' } },
      },
    ];

    for (const route of publicRoutes) {
      const { unmount } = renderAtRoute(route.path, route.auth);
      expect(screen.getByRole('heading', { name: route.heading })).toBeInTheDocument();
      unmount();
    }
  });

  it('redirects each role away from other roles dashboards and renders supplier empty cards', () => {
    // Customer trying to visit /owner gets redirected to /
    const { unmount: u1 } = renderAtRoute('/owner', {
      token: 't',
      user: { id: 10, role: 'customer', fullName: 'Customer' },
    });
    expect(screen.getByRole('heading', { name: 'Find medicines nearby' })).toBeInTheDocument();
    u1();

    // Owner trying to visit /admin gets redirected to /owner
    const { unmount: u2 } = renderAtRoute('/admin', {
      token: 't',
      user: { id: 11, role: 'owner', fullName: 'Owner' },
    });
    expect(screen.getByRole('heading', { name: 'Owner Dashboard' })).toBeInTheDocument();
    u2();

    // Supplier sees Catalogue, Incoming Orders, and Deliveries empty cards
    const { unmount: u3 } = renderAtRoute('/supplier', {
      token: 't',
      user: { id: 12, role: 'supplier', fullName: 'Supplier' },
    });
    expect(screen.getByRole('heading', { name: 'Catalogue' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Incoming Orders' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Deliveries' })).toBeInTheDocument();
    u3();
  });

  it('allows adding multiple medicine chips with quantities on CustomerSearchPage', () => {
    renderAtRoute('/search', { token: 't', user: { id: 10, role: 'customer', fullName: 'Customer' } });
    const input = screen.getByLabelText('Add medicine');
    const qtyInput = screen.getByLabelText('Qty');
    const addBtn = screen.getByRole('button', { name: 'Add' });

    fireEvent.change(input, { target: { value: 'Paracetamol' } });
    fireEvent.change(qtyInput, { target: { value: '2' } });
    fireEvent.click(addBtn);

    fireEvent.change(input, { target: { value: 'Amoxicillin' } });
    fireEvent.change(qtyInput, { target: { value: '1' } });
    fireEvent.click(addBtn);

    expect(screen.getByText('Paracetamol')).toBeInTheDocument();
    expect(screen.getByText('×2')).toBeInTheDocument();
    expect(screen.getByText('Amoxicillin')).toBeInTheDocument();
    expect(screen.getByText('×1')).toBeInTheDocument();
    expect(screen.getByLabelText('Sort by')).toBeInTheDocument();
  });

  it('opens the Scan Prescription modal with pharmacist disclaimer', () => {
    renderAtRoute('/search', { token: 't', user: { id: 10, role: 'customer', fullName: 'Customer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Scan Rx' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/extraction can be wrong/i)).toBeInTheDocument();
  });

  it('toggles Tamil UI labels on CustomerSearchPage', () => {
    renderAtRoute('/search', { token: 't', user: { id: 10, role: 'customer', fullName: 'Customer' } });
    fireEvent.click(screen.getByRole('button', { name: 'தமிழ்' }));
    expect(screen.getByRole('heading', { name: 'அருகிலுள்ள மருந்துகளைத் தேடுங்கள்' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'தேடு' })).toBeInTheDocument();
  });
});
