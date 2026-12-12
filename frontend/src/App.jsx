import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { CustomerSearchPage } from './pages/CustomerSearchPage';
import { DesignSystemPage } from './pages/DesignSystemPage';
import { LoginPage } from './pages/LoginPage';
import { OwnerDashboardPage } from './pages/OwnerDashboardPage';
import { RegisterPage } from './pages/RegisterPage';
import { SupplierDashboardPage } from './pages/SupplierDashboardPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<CustomerSearchPage />} />
      <Route path="/search" element={<CustomerSearchPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/owner" element={<OwnerDashboardPage />} />
      <Route path="/supplier" element={<SupplierDashboardPage />} />
      <Route path="/admin" element={<AdminDashboardPage />} />
      <Route path="/design-system" element={<DesignSystemPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default AppRoutes;
