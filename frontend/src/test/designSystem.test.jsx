import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';

function renderAtRoute(initialRoute = '/') {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <ThemeProvider>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </ThemeProvider>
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

  it('renders all placeholder pages without errors', () => {
    const routes = [
      { path: '/', heading: 'Find medicines nearby' },
      { path: '/login', heading: 'Sign in to MediFind' },
      { path: '/register', heading: 'Create your account' },
      { path: '/owner', heading: 'Owner Dashboard' },
      { path: '/supplier', heading: 'Supplier Dashboard' },
      { path: '/admin', heading: 'Admin Dashboard' },
    ];

    for (const route of routes) {
      const { unmount } = renderAtRoute(route.path);
      expect(screen.getByRole('heading', { name: route.heading })).toBeInTheDocument();
      unmount();
    }
  });
});
