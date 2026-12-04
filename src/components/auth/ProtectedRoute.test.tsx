import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProtectedRoute } from "./ProtectedRoute";

const { estado } = vi.hoisted(() => ({
  estado: {
    auth: { isAdmin: true, role: "admin" as string | null },
    org: { data: { id: "org-1", setup_completed: false } as { id: string; setup_completed: boolean | null } | null, isLoading: false },
  },
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: "u1" }, isLoading: false, isApproved: true, isActive: true, role: estado.auth.role,
    profile: { id: "u1", org_id: "org-1" }, profileSettled: true, isAdmin: estado.auth.isAdmin, signOut: vi.fn(),
  }),
}));
vi.mock("@/hooks/useSetup", () => ({ useOrganization: () => estado.org }));

function montar(caminho = "/dashboard", skip = false) {
  return render(
    <MemoryRouter initialEntries={[caminho]}>
      <Routes>
        <Route path="/dashboard" element={<ProtectedRoute skipSetupGuard={skip}><p>painel</p></ProtectedRoute>} />
        <Route path="/setup" element={<p>onboarding</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  estado.auth = { isAdmin: true, role: "admin" };
  estado.org = { data: { id: "org-1", setup_completed: false }, isLoading: false };
});

describe("ProtectedRoute: o onboarding é a entrada", () => {
  it("admin com setup pendente vai para /setup em vez do app", () => {
    montar();
    expect(screen.getByText("onboarding")).toBeInTheDocument();
    expect(screen.queryByText("painel")).not.toBeInTheDocument();
  });

  it("setup concluído, membro, ou “continuar depois” nesta aba: o app abre", () => {
    estado.org.data = { id: "org-1", setup_completed: true };
    expect(montar().getByText("painel")).toBeInTheDocument();
    cleanup();

    estado.org.data = { id: "org-1", setup_completed: false };
    estado.auth = { isAdmin: false, role: "member" };
    expect(montar().getByText("painel")).toBeInTheDocument();
    cleanup();

    estado.auth = { isAdmin: true, role: "admin" };
    window.sessionStorage.setItem("via:setup-dispensado", "1");
    expect(montar().getByText("painel")).toBeInTheDocument();
  });

  it("a própria rota do onboarding passa com o guard desligado, e enquanto a org carrega nada pisca", () => {
    expect(montar("/dashboard", true).getByText("painel")).toBeInTheDocument();
    cleanup();

    estado.org = { data: null, isLoading: true };
    const { container } = montar();
    expect(container.textContent).toBe("");
  });
});
