import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { montarPainel, type ReportData } from "@/lib/painel";
import DashboardPage from "./DashboardPage";

// O aviso do onboarding no topo do Dashboard (docs/spec-onboarding-aviso-e-passos.md, T2):
// o componente de verdade, com as consultas simuladas.

const auth = { profile: { full_name: "Ana" }, role: "admin" as string, isAdmin: true };
const org = { data: { setup_completed: false } as { setup_completed: boolean } };
const progresso = { data: { completed_steps: ["voce"], current_step: "empresa" }, error: null as Error | null };
const relatorio = { data: undefined as unknown, error: null as Error | null, isPlaceholderData: false };

vi.mock("@/components/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/useSetup", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => org,
  useSetupProgress: () => progresso,
}));
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMembers: () => ({ data: [] }), useOrgMemberNames: () => new Map() }));
vi.mock("@/hooks/useActiveChannels", () => ({ useActiveChannels: () => ({ channels: [] }) }));
vi.mock("@/hooks/useSlaReport", () => ({ useSlaReport: () => ({ data: undefined }) }));
vi.mock("@/hooks/useDealPrediction", () => ({ useAiForecast: () => ({ data: undefined }) }));
vi.mock("@/hooks/useNps", () => ({ useNpsReport: () => ({ data: undefined }) }));
vi.mock("@/hooks/useReports", () => ({ useReports: () => relatorio }));
vi.mock("@/hooks/useImportacao", () => ({ useImports: () => ({ data: [], isLoading: false, error: null }) }));
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({ useImportacaoEmSegundoPlano: () => ({ estado: { fase: "parada" } }) }));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const VAZIO = {
  leads: { total: 0 },
  deals: { open: 0, forecast: 0, wonValue: 0, won: 0, byStage: [] },
  conversations: { total: 0 },
};

function comDados(): ReportData {
  return montarPainel(
    {
      contatos: [{ id: "c1", source: "site", created_at: "2026-11-10T15:00:00Z" }],
      negocios: [],
      ganhos: [],
      conversas: [],
    },
    30,
    new Date("2026-11-11T15:00:00Z"),
  );
}

function renderizar() {
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
}

/** `a` vem antes de `b` no documento. */
function antes(a: Element, b: Element) {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

beforeEach(() => {
  auth.role = "admin";
  auth.isAdmin = true;
  org.data = { setup_completed: false };
  progresso.data = { completed_steps: ["voce"], current_step: "empresa" };
  progresso.error = null;
  relatorio.data = comDados();
  relatorio.error = null;
  relatorio.isPlaceholderData = false;
});

describe("DashboardPage: o aviso do onboarding", () => {
  it("admin com o onboarding aberto: o aviso vem logo depois do título e antes do painel", () => {
    renderizar();
    const aviso = screen.getByTestId("aviso-onboarding");
    expect(aviso).toHaveTextContent("Você parou no passo 2 de 7: Seu negócio.");
    expect(screen.getByRole("link", { name: "Continuar configuração" })).toHaveAttribute("href", "/setup");
    expect(antes(screen.getByRole("heading", { name: "Dashboard" }), aviso)).toBe(true);
    expect(antes(aviso, screen.getByTestId("painel-conteudo"))).toBe(true);
  });

  it("aparece com o painel vazio, antes dele", () => {
    relatorio.data = VAZIO;
    renderizar();
    const aviso = screen.getByTestId("aviso-onboarding");
    expect(antes(aviso, screen.getByText("Ainda não há dados por aqui"))).toBe(true);
  });

  it("aparece com o painel fora do ar, antes do erro", () => {
    relatorio.data = undefined;
    relatorio.error = new Error("falhou");
    renderizar();
    const aviso = screen.getByTestId("aviso-onboarding");
    expect(antes(aviso, screen.getByText("Não foi possível carregar o painel"))).toBe(true);
  });

  it("entra logo depois do cabeçalho (data-entrada, ordem 1), sem surgir seco", () => {
    renderizar();
    const aviso = screen.getByTestId("aviso-onboarding");
    expect(aviso).toHaveAttribute("data-entrada");
    expect(aviso.style.getPropertyValue("--via-ordem")).toBe("1");
  });

  it("não sai na impressão", () => {
    renderizar();
    expect(screen.getByTestId("aviso-onboarding")).toHaveAttribute("data-sem-impressao");
  });

  it("não aparece para o membro nem com o onboarding concluído", () => {
    auth.role = "member";
    auth.isAdmin = false;
    const { unmount } = renderizar();
    expect(screen.queryByTestId("aviso-onboarding")).not.toBeInTheDocument();
    unmount();

    auth.role = "admin";
    auth.isAdmin = true;
    org.data = { setup_completed: true };
    renderizar();
    expect(screen.queryByTestId("aviso-onboarding")).not.toBeInTheDocument();
    expect(screen.getByTestId("painel-conteudo")).toBeInTheDocument();
  });
});
