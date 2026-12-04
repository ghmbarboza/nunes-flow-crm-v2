import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider, useParams } from "react-router-dom";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DealsPage from "./DealsPage";

function negocio(id: string, title: string) {
  return {
    id,
    title,
    value: 1000,
    currency: "BRL",
    status: "open",
    probability: 10,
    close_date: null,
    owner_id: null,
    stage_id: "s1",
    contact_id: null,
    stage: { id: "s1", name: "Proposta", color: "#000", order: 1, pipeline_id: "p1" },
    contact: null,
    company: null,
  };
}

const D1 = "11111111-1111-4111-8111-111111111111";
const D2 = "22222222-2222-4222-8222-222222222222";
const negocios = [negocio(D1, "Contrato Acme"), negocio(D2, "Renovação Beta")];
const etapas = [{ id: "s1", name: "Proposta", color: "#000", order: 1, pipeline_id: "p1", required_fields: [] }];

vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useOrgMembers", () => ({
  useOrgMembers: () => ({ data: [] }),
  useOrgMemberNames: () => new Map(),
}));
vi.mock("@/hooks/usePipelines", () => ({
  usePipelines: () => ({ data: [] }),
  useFunilAtivo: () => ({ funis: [], funilId: null, funil: null, padraoId: null, escolher: vi.fn(), isLoading: false }),
}));
vi.mock("@/hooks/useDeals", async (original) => {
  const real = await original<typeof import("@/hooks/useDeals")>();
  const mut = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
  return {
    ...real,
    useDeals: () => ({ data: negocios, isLoading: false, error: null, dataUpdatedAt: 1 }),
    // A janela lê o negócio pelo id; "sumiu" é um link velho.
    useDeal: (id: string | null) => ({
      data: negocios.find((d) => d.id === id) ?? null,
      isLoading: false,
      error: null,
    }),
    useStages: () => ({ data: etapas, isLoading: false }),
    useLossReasons: () => ({ data: [] }),
    useMoveDealStage: () => mut,
    useUpdateDeal: () => mut,
    useDeleteDeal: () => mut,
  };
});
// O quadro lê cada coluna e os totais no servidor (teste próprio em DealsKanban.test.tsx):
// aqui, a única coluna (Proposta) devolve os negócios acima, sempre o mesmo objeto.
vi.mock("@/components/deals/funil/useFunil", async (original) => {
  const real = await original<typeof import("@/components/deals/funil/useFunil")>();
  const { somarTotais } = await import("@/components/deals/funil/quadro");
  // Montados na primeira chamada: a fábrica do mock roda antes de `negocios` existir.
  let coluna: unknown;
  let totais: unknown;
  return {
    ...real,
    useColunaDoFunil: () =>
      (coluna ??= {
        data: { pages: [negocios], pageParams: [null] },
        isPending: false, isError: false, isFetching: false, isFetchingNextPage: false, isFetchNextPageError: false,
        hasNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(),
      }),
    useTotaisDoFunil: () => (totais ??= { data: somarTotais(negocios), isError: false, refetch: vi.fn() }),
    useFunilAoVivo: () => {},
  };
});
vi.mock("@/components/deals/DealPredictionCard", () => ({ DealPredictionCard: () => null }));
vi.mock("@/components/deals/DealProductsSection", () => ({ DealProductsSection: () => null }));
vi.mock("@/components/deals/DealActivitiesSection", () => ({ DealActivitiesSection: () => null }));
vi.mock("@/components/deals/DealQualification", () => ({ DealQualification: () => null }));
vi.mock("@/components/deals/DealTimeline", () => ({ DealTimeline: () => null }));
vi.mock("@/components/deals/DealFormDialog", () => ({ DealFormDialog: () => null }));
// O miolo do negócio completo tem teste próprio; aqui só importa a janela.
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
      pronto: true,
      falhou: false,
      carregandoConversas: false,
    }),
  };
});

function PaginaDoNegocio() {
  const { id } = useParams();
  return <p data-testid="pagina-negocio">{id}</p>;
}

function abrirEm(url: string) {
  const router = createMemoryRouter(
    [
      { path: "/deals", element: <DealsPage /> },
      { path: "/deals/:id", element: <PaginaDoNegocio /> },
    ],
    { initialEntries: [url] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const busca = () => new URLSearchParams(router.state.location.search);
  return { router, busca };
}

const cartao = (titulo: string) =>
  screen.getAllByTestId("deal-card").find((el) => el.textContent?.includes(titulo)) as HTMLElement;

const linhaDe = (titulo: string) =>
  screen.getAllByTestId("deal-row").find((el) => el.textContent?.includes(titulo)) as HTMLElement;

/** A vista é um seletor à vista (Kanban ou Lista), não mais abas. */
function irParaLista() {
  fireEvent.click(screen.getByRole("radio", { name: "Lista" }));
}

beforeEach(() => {
  vi.useRealTimers();
});

describe("DealsPage: o negócio abre grande", () => {
  it("tocar no cartão abre a janela com ?negocio=<id> e preserva o funil", () => {
    const { busca } = abrirEm("/deals?funil=p1");
    fireEvent.click(cartao("Contrato Acme"));

    expect(busca().get("negocio")).toBe(D1);
    expect(busca().get("funil")).toBe("p1");
    expect(screen.getByRole("dialog", { name: "Contrato Acme" })).toBeInTheDocument();
    // O painel pequeno saiu.
    expect(screen.queryByText("Abrir negócio completo")).toBeNull();
  });

  it("Esc fecha a janela e tira o parâmetro, sem desmontar o Kanban", () => {
    const { router, busca } = abrirEm("/deals?funil=p1");
    const antes = cartao("Contrato Acme");
    fireEvent.click(antes);

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(busca().get("negocio")).toBeNull();
    expect(router.state.location.search).toBe("?funil=p1");
    // Mesmo elemento: a página não desmontou, então a rolagem do Kanban fica onde estava.
    expect(cartao("Contrato Acme")).toBe(antes);
  });

  it("ao fechar, o foco volta para o cartão", async () => {
    abrirEm("/deals");
    const alvo = cartao("Contrato Acme");
    alvo.focus();
    fireEvent.click(alvo);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));

    await waitFor(() => expect(document.activeElement).toBe(alvo));
  });

  it("o link ?negocio=<id> aberto direto abre a janela; fechar tira o parâmetro", () => {
    const { router, busca } = abrirEm(`/deals?negocio=${D2}`);
    expect(screen.getByRole("dialog", { name: "Renovação Beta" })).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(busca().get("negocio")).toBeNull();
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("link velho: a janela avisa que o negócio não existe mais", () => {
    abrirEm("/deals?negocio=sumiu");
    expect(screen.getByRole("dialog", { name: "Este negócio não existe mais." })).toBeInTheDocument();
  });

  it("o voltar do navegador fecha a janela", async () => {
    const { router } = abrirEm("/deals");
    fireEvent.click(cartao("Contrato Acme"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await act(() => router.navigate(-1));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("tocar na linha da Lista abre a janela", () => {
    const { busca } = abrirEm("/deals");
    irParaLista();
    const linha = screen.getAllByTestId("deal-row").find((el) => el.textContent?.includes("Renovação Beta"))!;

    fireEvent.click(linha);

    expect(busca().get("negocio")).toBe(D2);
    expect(screen.getByRole("dialog", { name: "Renovação Beta" })).toBeInTheDocument();
  });

  it("o cartão é um botão com o título do negócio", () => {
    abrirEm("/deals");
    const botao = screen.getByRole("button", { name: "Contrato Acme" });
    expect(botao).toHaveAttribute("data-testid", "deal-card");
    expect(botao).toHaveAttribute("tabindex", "0");
    // O resto do cartão (valor, contato, empresa) chega ao leitor de tela como descrição.
    expect(botao).toHaveAccessibleDescription(/R\$\s?1\.000,00/);
  });

  it("o título da linha é um botão: pelo teclado, ele abre a janela", () => {
    const { busca } = abrirEm("/deals");
    irParaLista();
    const botao = within(linhaDe("Renovação Beta")).getByRole("button", { name: /^Renovação Beta/ });
    botao.focus();

    // Enter e espaço num <button> viram clique no navegador.
    fireEvent.click(botao);

    expect(busca().get("negocio")).toBe(D2);
  });

  it("ao fechar, o foco volta para a linha da Lista", async () => {
    abrirEm("/deals");
    irParaLista();
    const botao = within(linhaDe("Contrato Acme")).getByRole("button", { name: /^Contrato Acme/ });
    botao.focus();
    fireEvent.click(botao);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    await waitFor(() => expect(document.activeElement).toBe(botao));
  });

  it("Enter no cartão focado abre a janela", () => {
    const { busca } = abrirEm("/deals");
    fireEvent.keyDown(cartao("Renovação Beta"), { key: "Enter" });
    expect(busca().get("negocio")).toBe(D2);
  });

  it("o Abrir do menu da linha abre a janela, como o clique na linha", async () => {
    const { router, busca } = abrirEm("/deals");
    irParaLista();
    const menu = screen.getByRole("button", { name: "Ações para Contrato Acme" });

    // Enter no menu não abre a janela da linha.
    fireEvent.keyDown(menu, { key: "Enter" });
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(await screen.findByRole("menuitem", { name: /Abrir/ }));

    // A lista e os filtros ficam atrás: não sai para a página do negócio.
    expect(router.state.location.pathname).toBe("/deals");
    expect(busca().get("negocio")).toBe(D1);
    expect(screen.queryByTestId("pagina-negocio")).toBeNull();
  });
});
