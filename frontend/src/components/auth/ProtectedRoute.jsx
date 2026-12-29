import { Navigate } from 'react-router-dom';
import { getDashboardPath, useAuth } from '../../context/AuthContext';

export function ProtectedRoute({ allowedRoles, children }) {
  const { isAuthenticated, isHydrating, user } = useAuth();

  if (isHydrating) {
    return null;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getDashboardPath(user.role)} replace />;
  }

  return children;
}

export function CustomerOnlyRoute({ children }) {
  return <ProtectedRoute allowedRoles={['customer']}>{children}</ProtectedRoute>;
}
