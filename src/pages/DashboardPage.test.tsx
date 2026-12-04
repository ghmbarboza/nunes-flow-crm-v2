import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import DashboardPage from "./DashboardPage";

vi.mock("@/components/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    profile: { full_name: "Ana" },
    role: "admin",
  }),
}));

vi.mock("@/hooks/useOnboarding", () => ({
  useOnboarding: () => {
    throw new Error("Dashboard must not depend on onboarding state");
  },
}));

/**
 * O dashboard consome useReports (react-query), então precisa do provider para
 * montar. O useAuth mockado não expõe org_id, logo useOrgId devolve null e a
 * query fica `enabled: false` — a página renderiza sem tocar na rede.
 */
function renderWithClient(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("DashboardPage", () => {
  // O aviso do onboarding consulta só para o admin (isAdmin): este useAuth não o tem,
  // então nada é consultado. O aviso tem os testes dele (DashboardPage.aviso.test.tsx).
  it("permite acessar o dashboard sem bloquear por onboarding", () => {
    renderWithClient(<DashboardPage />);

    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    // A saudação saiu: o painel começa no título e nos filtros.
    expect(screen.queryByText(/Bem-vindo/)).not.toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Período" })).toBeInTheDocument();
  });
});