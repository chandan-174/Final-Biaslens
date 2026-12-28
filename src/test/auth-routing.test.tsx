import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Session, User } from "@supabase/supabase-js";

const state = vi.hoisted(() => ({ callback: null as ((event: string, session: Session | null) => void) | null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { onAuthStateChange: (cb: typeof state.callback) => {
    state.callback = cb; return { data: { subscription: { unsubscribe: () => { state.callback = null; } } } };
  } } },
}));
import { AuthProvider, isAdmin } from "@/contexts/AuthContext";
import ProtectedRoute from "@/components/ProtectedRoute";

const user = (role?: string) => ({ id: "test", aud: "authenticated", created_at: "2026-12-28T00:00:00Z", app_metadata: role ? { role } : {}, user_metadata: { role: "admin" } }) as User;
const session = (role?: string) => ({ user: user(role) }) as Session;

function renderRoutes() {
  render(<MemoryRouter initialEntries={["/admin"]}><AuthProvider><Routes>
    <Route path="/admin" element={<ProtectedRoute adminOnly><div>Admin page</div></ProtectedRoute>} />
    <Route path="/dashboard" element={<ProtectedRoute><div>User dashboard</div></ProtectedRoute>} />
    <Route path="/login" element={<div>Login page</div>} />
  </Routes></AuthProvider></MemoryRouter>);
}
describe("role-aware protected routes", () => {
  afterEach(cleanup);
  it("rejects anonymous access", () => {
    renderRoutes(); act(() => state.callback?.("INITIAL_SESSION", null));
    expect(screen.getByText("Login page")).toBeInTheDocument();
  });
  it("rejects self-assigned user_metadata admin roles", () => {
    expect(isAdmin(user())).toBe(false);
    renderRoutes(); act(() => state.callback?.("INITIAL_SESSION", session()));
    expect(screen.getByText("User dashboard")).toBeInTheDocument();
  });
  it("permits server-assigned admins and redirects on sign-out", () => {
    renderRoutes(); act(() => state.callback?.("INITIAL_SESSION", session("admin")));
    expect(screen.getByText("Admin page")).toBeInTheDocument();
    act(() => state.callback?.("SIGNED_OUT", null));
    expect(screen.getByText("Login page")).toBeInTheDocument();
  });
});
