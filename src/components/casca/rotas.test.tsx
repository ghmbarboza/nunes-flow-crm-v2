import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Outlet, useLocation, useNavigate, type NavigateFunction } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A rota de layout da casca (App.tsx): a casca monta uma vez e fica montada nas
 * trocas de tela, inclusive nos endereços antigos que redirecionam; Configurações
 * é só de admin, com o aviso dentro da casca.
 */

const auth = vi.hoisted(() => ({ role: "admin" as string | null }));
const contagem = vi.hoisted(() => ({ montagens: 0 }));
const leitura = vi.hoisted(() => ({ modelo: null as { areas: string[]; abre_em: string } | null, carregando: false }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/useModeloDoCRM", () => ({ useModeloDoCRM: () => leitura }));
// O guard de verdade lê a sessão; aqui ele só deixa passar.
vi.mock("@/components/auth/ProtectedRoute", () => ({
  ProtectedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/casca/CascaLayout", () => ({
  CascaLayout: function CascaFalsa() {
    useEffect(() => {
      contagem.montagens += 1;
    }, []);
    return (
      <div data-testid="casca">
        <Outlet />
      </div>
    );
  },
}));

const pagina = vi.hoisted(() => (nome: string) => ({ default: () => <h1>{nome}</h1> }));
vi.mock("@/pages/AuthPage", () => pagina("Entrar"));
vi.mock("@/pages/ResetPasswordPage", () => pagina("Nova senha"));
vi.mock("@/pages/PendingApprovalPage", () => pagina("Aguardando"));
vi.mock("@/pages/NotFound", () => pagina("Não encontrada"));
vi.mock("@/pages/DashboardPage", () => pagina("Dashboard"));
vi.mock("@/pages/TasksPage", () => pagina("Tarefas"));
vi.mock("@/pages/DealsPage", () => pagina("Negócios"));
vi.mock("@/pages/ContactsPage", () => pagina("Contatos"));
vi.mock("@/pages/StudioIntegracaoPage", () => pagina("Implementação"));
vi.mock("@/pages/SettingsPage", () => ({
  default: function Config() {
    const { pathname, search } = useLocation();
    return <h1>Configurações {pathname + search}</h1>;
  },
}));

import { RotasDoApp } from "@/App";

let navegar: NavigateFunction = () => {};
function Onde() {
  const { pathname, search } = useLocation();
  navegar = useNavigate();
  return <span data-testid="onde">{pathname + search}</span>;
}

function montar(rota: string) {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <RotasDoApp />
      <Onde />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  auth.role = "admin";
  contagem.montagens = 0;
  leitura.modelo = null;
  leitura.carregando = false;
});

describe("rotas da casca", () => {
  it("a entrada / leva ao Dashboard quando a empresa não tem modelo", async () => {
    montar("/");
    await screen.findByRole("heading", { name: "Dashboard" });
    expect(screen.getByTestId("onde")).toHaveTextContent("/dashboard");
  });

  it("a entrada / leva à tela inicial do modelo", async () => {
    leitura.modelo = { areas: ["negocios", "contatos"], abre_em: "negocios" };
    montar("/");
    await screen.findByRole("heading", { name: "Negócios" });
    expect(screen.getByTestId("onde")).toHaveTextContent("/deals");
  });

  it("Configurações abre para o admin, dentro da casca", async () => {
    montar("/settings/team");
    const titulo = await screen.findByRole("heading", { name: "Configurações /settings/team" });
    expect(screen.getByTestId("casca")).toContainElement(titulo);
  });

  it("quem é da equipe vê o aviso dentro da casca, sem a página", async () => {
    auth.role = "member";
    montar("/settings");
    const aviso = await screen.findByTestId("acesso-restrito");
    expect(screen.getByTestId("casca")).toContainElement(aviso);
    expect(aviso).toHaveTextContent("Acesso restrito");
    expect(aviso.className).not.toMatch(/min-h-screen/);
    expect(screen.queryByRole("heading", { name: /^Configurações/ })).not.toBeInTheDocument();
  });

  it("os endereços antigos redirecionam dentro da casca, sem remontá-la", async () => {
    montar("/dashboard");
    await screen.findByRole("heading", { name: "Dashboard" });
    expect(contagem.montagens).toBe(1);

    const casos: [string, string][] = [
      ["/reports", "/dashboard"],
      ["/activities", "/tasks"],
      ["/library?categoria=followup", "/settings/library?categoria=followup"],
      ["/followup", "/settings/automations?secao=cadencias"],
      ["/email-sequences", "/settings/automations?secao=cadencias"],
      ["/automations", "/settings/automations"],
      ["/campaigns", "/settings/campaigns"],
      ["/whatsapp/campaigns", "/settings/campaigns"],
      // A pontuação saiu do menu (docs/spec-ux-analises.md): Contatos na ordem da pontuação.
      ["/lead-scoring", "/contacts?ordem=pontuacao"],
      ["/team", "/settings/team"],
    ];
    for (const [de, para] of casos) {
      act(() => navegar(de));
      expect(screen.getByTestId("onde")).toHaveTextContent(para);
    }
    await screen.findByRole("heading", { name: "Configurações /settings/team" });
    expect(contagem.montagens).toBe(1);
  });

  it("o endereço antigo do Studio leva para a Implementação, com a busca, fora da casca", async () => {
    montar("/integracoes/studio?ferramenta=Bling&objetivo=x");
    await screen.findByRole("heading", { name: "Implementação" });
    expect(screen.getByTestId("onde")).toHaveTextContent("/integracoes/implementacao?ferramenta=Bling&objetivo=x");
    expect(screen.queryByTestId("casca")).not.toBeInTheDocument();
  });

  it("um endereço que não existe fica fora da casca", async () => {
    montar("/nao-existe");
    await screen.findByRole("heading", { name: "Não encontrada" });
    expect(screen.queryByTestId("casca")).not.toBeInTheDocument();
  });
});
