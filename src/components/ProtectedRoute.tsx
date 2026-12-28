import { Fragment } from "react";
import { Navigate } from "react-router-dom";
import { isAdmin, useAuth } from "@/contexts/AuthContext";

const ProtectedRoute = ({ children, adminOnly = false }: { children: React.ReactNode; adminOnly?: boolean }) => {
  const { user, loading } = useAuth();
  if (loading) return <div role="status">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && !isAdmin(user)) return <Navigate to="/dashboard" replace />;
  // Remount user-specific state on identity changes.
  return <Fragment key={user.id}>{children}</Fragment>;
};
export default ProtectedRoute;
