import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ESPERA_DO_CLIQUE_FORA_MS, JanelaDoNegocio } from "./JanelaDoNegocio";

const consulta: { data: unknown; isLoading: boolean; error: unknown } = { data: null, isLoading: false, error: null };

const D1 = "11111111-1111-4111-8111-111111111111";
const APAGADO = "22222222-2222-4222-8222-222222222222";

const negocio = {
  id: D1,
  title: "Contrato Acme",
  value: 12500,
  currency: "BRL",
  status: "open",
  probability: 40,
  close_date: null,
  owner_id: null,
  stage_id: "s1",
  contact_id: null,
  stage: { id: "s1", name: "Proposta", color: "#000", order: 1, pipeline_id: "p1" },
  contact: null,
  company: null,
};

vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMemberNames: () => new Map() }));
vi.mock("@/hooks/usePipelines", () => ({ usePipelines: () => ({ data: [] }) }));
vi.mock("@/hooks/useDeals", async (original) => {
  const real = await original<typeof import("@/hooks/useDeals")>();
  const mut = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
  return {
    ...real,
    useDeal: () => consulta,
    useStages: () => ({ data: [] }),
    useLossReasons: () => ({ data: [] }),
    useMoveDealStage: () => mut,
    useUpdateDeal: () => mut,
  };
});
vi.mock("@/components/deals/DealPredictionCard", () => ({ DealPredictionCard: () => null }));
vi.mock("@/components/deals/DealProductsSection", () => ({ DealProductsSection: () => null }));
vi.mock("@/components/deals/DealActivitiesSection", () => ({ DealActivitiesSection: () => null }));
vi.mock("@/components/deals/DealQualification", () => ({ DealQualification: () => null }));
vi.mock("@/components/deals/DealTimeline", () => ({ DealTimeline: () => null }));
vi.mock("@/components/deals/DealFormDialog", () => ({ DealFormDialog: () => null }));
// As partes com consultas próprias; aqui só importa a janela.
vi.mock("@/components/deals/negocio/DadosDoNegocio", () => ({ DadosDoNegocio: () => null }));
vi.mock("@/components/deals/negocio/VisaoGeral", () => ({ VisaoGeral: () => null }));
vi.mock("@/components/deals/negocio/ConversaDoNegocio", () => ({ ConversaDoNegocio: () => null }));
vi.mock("@/components/deals/negocio/useResumoDoNegocio", async () => {
  const { montarResumo } = await import("@/components/deals/negocio/resumo");
  return {
    useResumoDoNegocio: (deal: import("@/hooks/useDeals").Deal) => ({
      resumo: montarResumo({
        deal, contato: null, etapas: [], conversas: [], atividades: [], entradaNaEtapa: null,
        ultimoEmail: null, ultimaLigacao: null, registroCompleto: true, hoje: "2026-11-20",
      }),
      contato: null,
      etapas: [],
      estadoDasEtapas: "pronto",
      pronto: true,
      falhou: false,
      carregandoConversas: false,
      erroDasConversas: false,
    }),
  };
});

// O Radix só passa a ouvir o clique fora um instante depois de abrir.
const esperarOuvinteDoCliqueFora = () => act(() => new Promise((r) => setTimeout(r, 0)));

function abrir(id: string | null) {
  const aoFechar = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <JanelaDoNegocio id={id} aoFechar={aoFechar} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return aoFechar;
}

beforeEach(() => {
  consulta.data = negocio;
  consulta.isLoading = false;
  consulta.error = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("JanelaDoNegocio", () => {
  it("sem negócio, não mostra nada", () => {
    abrir(null);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("é um dialog com o nome do negócio e o conteúdo completo", () => {
    abrir(D1);
    const janela = screen.getByRole("dialog", { name: "Contrato Acme" });
    expect(janela).toBeInTheDocument();
    expect(screen.getByTestId("deal-value")).toHaveTextContent(/12\.500,00/);
    // O X do shadcn diz "Close": a janela tem o próprio, em português.
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("o foco vai para dentro da janela ao abrir", () => {
    abrir(D1);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
  });

  it("fecha no X", () => {
    const aoFechar = abrir(D1);
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("fecha no Esc", () => {
    const aoFechar = abrir(D1);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("Esc num diálogo de dentro fecha só ele", () => {
    const aoFechar = abrir(D1);
    fireEvent.click(screen.getByTestId("deal-mark-lost"));
    const perda = screen.getByRole("dialog", { name: "Marcar como perdido" });

    fireEvent.keyDown(perda, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "Marcar como perdido" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Contrato Acme" })).toBeInTheDocument();
    expect(aoFechar).not.toHaveBeenCalled();
  });

  it("fecha no clique fora", async () => {
    const agora = Date.now();
    const relogio = vi.spyOn(Date, "now").mockReturnValue(agora);
    const aoFechar = abrir(D1);
    await esperarOuvinteDoCliqueFora();

    relogio.mockReturnValue(agora + ESPERA_DO_CLIQUE_FORA_MS + 1);
    fireEvent.pointerDown(screen.getByTestId("janela-negocio-fundo"));

    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("clique duplo no cartão: o segundo clique no fundo não fecha a janela", async () => {
    const agora = Date.now();
    const relogio = vi.spyOn(Date, "now").mockReturnValue(agora);
    const aoFechar = abrir(D1);
    await esperarOuvinteDoCliqueFora();

    relogio.mockReturnValue(agora + 150);
    fireEvent.pointerDown(screen.getByTestId("janela-negocio-fundo"));

    expect(aoFechar).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("clicar num aviso (toast), depois da espera, não fecha a janela", async () => {
    const agora = Date.now();
    const relogio = vi.spyOn(Date, "now").mockReturnValue(agora);
    const aoFechar = abrir(D1);
    await esperarOuvinteDoCliqueFora();
    // O sonner desenha os avisos fora da janela, numa lista com este atributo.
    const lista = document.createElement("ol");
    lista.setAttribute("data-sonner-toaster", "");
    const aviso = document.createElement("button");
    aviso.textContent = "Negócio marcado como ganho.";
    lista.appendChild(aviso);
    document.body.appendChild(lista);

    relogio.mockReturnValue(agora + ESPERA_DO_CLIQUE_FORA_MS + 1);
    fireEvent.pointerDown(aviso);

    expect(aoFechar).not.toHaveBeenCalled();
    lista.remove();
  });

  it("abaixo de 768 px ocupa a tela; a partir dele, presa à direita com margem e canto", () => {
    abrir(D1);
    const classes = screen.getByTestId("janela-negocio").className.split(/\s+/);
    // Sem prefixo, vale para o celular: tela cheia, sem margem e sem canto.
    expect(classes).toContain("inset-0");
    expect(classes.filter((c) => !c.includes(":")).some((c) => /^(rounded|m[trblxy]?-|w-)/.test(c))).toBe(false);
    expect(classes).toEqual(expect.arrayContaining([
      "md:inset-y-4", "md:right-4", "md:left-auto", "md:w-[min(70vw,1400px)]", "md:min-w-[720px]",
      "md:rounded-[var(--via-radius-lg)]",
    ]));
  });

  it("a fila do X tem 8 px de respiro antes do conteúdo (o X não encosta no \"···\" do topo)", () => {
    abrir(D1);
    const fila = screen.getByTestId("janela-negocio-fechar");
    expect(fila).toContainElement(screen.getByRole("button", { name: "Fechar" }));
    expect(fila.className.split(/\s+/)).toContain("pb-2");
  });

  it("diz ao negócio quanto da tela fica acima da área que rola (a coluna de dados cabe no resto)", () => {
    abrir(D1);
    expect(screen.getByTestId("janela-negocio-rolagem").style.getPropertyValue("--negocio-topo")).toBe("88px");
  });

  it("negócio que não existe mais: avisa e o Fechar fecha", () => {
    consulta.data = null;
    const aoFechar = abrir(APAGADO);
    expect(screen.getByRole("dialog", { name: "Este negócio não existe mais." })).toBeInTheDocument();
    // Dois botões Fechar: o X e o do aviso. O do aviso é o de texto.
    fireEvent.click(screen.getByText("Fechar"));
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });
});
