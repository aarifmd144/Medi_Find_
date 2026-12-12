# MediFind — AI-Powered Smart Pharmacy Availability Checker

MediFind helps patients locate verified nearby pharmacies with real-time medicine stock and helps pharmacies manage inventory, batch expiries, demand forecasts, and supplier restock orders.

## Project Structure

```text
med/
├── frontend/          # React.js (Vite) application & MediFind Design System
│   ├── .env.example   # Frontend environment variables template
│   └── src/
│       ├── components/
│       │   ├── layout/ # CustomerLayout (mobile-first) & DashboardLayout
│       │   └── ui/     # Reusable healthcare UI components
│       ├── context/    # ThemeContext (per-user dark mode) & ToastContext
│       ├── pages/      # DesignSystem, Login, Register, Search, Owner, Supplier, Admin
│       ├── styles/     # Design tokens (CSS variables) & global styles
│       └── test/       # Vitest + React Testing Library suite
└── README.md
```

## Frontend Setup & Commands

1. **Configure environment**:
   ```bash
   cp frontend/.env.example frontend/.env
   ```

2. **Install dependencies**:
   ```bash
   cd frontend
   npm install
   ```

3. **Run development server**:
   ```bash
   npm run dev
   ```
   - Design System showcase: `http://localhost:5173/design-system`
   - Customer Search: `http://localhost:5173/`
   - Login / Register: `http://localhost:5173/login`, `http://localhost:5173/register`
   - Dashboards: `http://localhost:5173/owner`, `http://localhost:5173/supplier`, `http://localhost:5173/admin`

4. **Run automated tests**:
   ```bash
   npm test
   ```

5. **Build for production**:
   ```bash
   npm run build
   ```
