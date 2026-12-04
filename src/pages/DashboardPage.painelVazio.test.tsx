import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "./DashboardPage";

const auth = { profile: { full_name: "Ana" }, role: "admin" as string };
const imports = { data: [] as unknown[] | undefined, isLoading: false, error: null as Error | null };
const motor = { estado: { fase: "parada" } as { fase: string } };

vi.mock("@/components/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMembers: () => ({ data: [] }), useOrgMemberNames: () => ({}) }));
vi.mock("@/hooks/useActiveChannels", () => ({ useActiveChannels: () => ({ channels: [] }) }));
vi.mock("@/hooks/useSlaReport", () => ({ useSlaReport: () => ({ data: undefined }) }));
vi.mock("@/hooks/useDealPrediction", () => ({ useAiForecast: () => ({ data: undefined }) }));
vi.mock("@/hooks/useNps", () => ({ useNpsReport: () => ({ data: undefined }) }));
// Empresa sem nada cadastrado: o painel vazio aparece.
vi.mock("@/hooks/useReports", () => ({
  useReports: () => ({
    isLoading: false,
    error: null,
    data: {
      leads: { total: 0 },
      deals: { open: 0, forecast: 0, wonValue: 0, won: 0, byStage: [] },
      conversations: { total: 0 },
    },
  }),
}));
vi.mock("@/hooks/useImportacao", () => ({ useImports: () => imports }));
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({ useImportacaoEmSegundoPlano: () => motor }));

const importacaoValida = { status: "done", stats: { created: 3, updated: 0 } };

function renderizar() {
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
}

describe("DashboardPage: painel vazio", () => {
  beforeEach(() => {
    auth.role = "admin";
    imports.data = [];
    imports.isLoading = false;
    imports.error = null;
    motor.estado = { fase: "parada" };
  });

  it("empresa vazia: só o painel vazio, sem os indicadores zerados", () => {
    renderizar();
    expect(screen.getByText("Ainda não há dados por aqui")).toBeInTheDocument();
    expect(screen.queryByTestId("quadro-evolucao")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("empresa vazia: sem filtros e sem Exportar", () => {
    renderizar();
    expect(screen.queryByRole("radiogroup", { name: "Período" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Filtrar por canal")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Filtrar por responsável")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Exportar" })).not.toBeInTheDocument();
  });

  it("membro: o texto de hoje, sem trazer dados nem exemplo", () => {
    auth.role = "member";
    renderizar();
    expect(screen.getByText(/ou carregue dados de exemplo em\s+Configurações → Demonstração/)).toBeInTheDocument();
    expect(screen.queryByTestId("painel-trazer-dados")).not.toBeInTheDocument();
    expect(screen.queryByText("Carregar dados de exemplo")).not.toBeInTheDocument();
    expect(screen.getByText("Adicionar contato")).toBeInTheDocument();
  });

  it("admin sem importação: oferece trazer os dados e o exemplo", () => {
    renderizar();
    expect(
      screen.getByText(
        "Cadastre seus primeiros contatos e negócios, traga os que você já tem ou carregue dados de exemplo para ver o painel completo.",
      ),
    ).toBeInTheDocument();
    const trazer = screen.getByTestId("painel-trazer-dados");
    expect(trazer).toHaveTextContent("Trazer meus dados");
    expect(trazer).toHaveAttribute("href", "/settings/importacao");
    expect(screen.getByText("Carregar dados de exemplo")).toBeInTheDocument();
  });

  it("admin com importação desfeita conta como sem importação", () => {
    imports.data = [{ status: "undone", stats: { created: 5 } }];
    renderizar();
    expect(screen.getByTestId("painel-trazer-dados")).toBeInTheDocument();
  });

  it("admin com importação: aponta para a Importação, sem trazer dados nem exemplo", () => {
    imports.data = [importacaoValida];
    renderizar();
    expect(screen.getByText("Ainda não há dados por aqui. Veja o que entrou em Configurações › Importação.")).toBeInTheDocument();
    expect(screen.queryByTestId("painel-trazer-dados")).not.toBeInTheDocument();
    expect(screen.queryByText("Carregar dados de exemplo")).not.toBeInTheDocument();
  });

  it("admin com importação rodando nesta aba, antes de algo entrar no banco", () => {
    motor.estado = { fase: "rodando" };
    imports.isLoading = true;
    renderizar();
    expect(screen.getByText("Ainda não há dados por aqui. Veja o que entrou em Configurações › Importação.")).toBeInTheDocument();
    expect(screen.queryByTestId("painel-trazer-dados")).not.toBeInTheDocument();
  });

  it("admin enquanto as importações carregam: sem os botões de importação e de exemplo", () => {
    imports.data = undefined;
    imports.isLoading = true;
    renderizar();
    expect(screen.queryByTestId("painel-trazer-dados")).not.toBeInTheDocument();
    expect(screen.queryByText("Carregar dados de exemplo")).not.toBeInTheDocument();
    expect(screen.getByText("Adicionar contato")).toBeInTheDocument();
  });

  it("admin com erro ao ler as importações: sem a oferta de exemplo", () => {
    imports.data = undefined;
    imports.error = new Error("sem rede");
    renderizar();
    expect(screen.queryByText("Carregar dados de exemplo")).not.toBeInTheDocument();
    expect(screen.getByTestId("painel-trazer-dados")).toBeInTheDocument();
  });
});
