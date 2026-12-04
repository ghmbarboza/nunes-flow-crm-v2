import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import DealsPage from "./DealsPage";

const { estado, formulario, mut, equipe, funil } = vi.hoisted(() => ({
  equipe: { carregando: false, escolher: vi.fn() },
  estado: { data: [] as unknown[] | undefined, dataUpdatedAt: 1, salvoLidoEm: 1 },
  /** O que a página e o quadro pediram: a lista, os totais e o negócio salvo. */
  funil: {
    lista: [] as unknown[],
    totais: [] as [string[], string | null][],
    lidoPeloId: [] as (string | null)[],
    cache: new Map<string, unknown>(),
  },
  formulario: {
    props: {} as { open?: boolean; defaultStageId?: string | null; defaultOwnerId?: string | null; aoSalvar?: (s: Salvo) => void },
  },
  mut: { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false },
}));

const ETAPAS: Record<string, { id: string; name: string; color: string; order: number; pipeline_id: string; required_fields: [] }[]> = {
  p1: [
    { id: "s1", name: "Proposta", color: "#123456", order: 1, pipeline_id: "p1", required_fields: [] },
    { id: "s2", name: "Fechamento", color: "#654321", order: 2, pipeline_id: "p1", required_fields: [] },
  ],
  p2: [{ id: "s9", name: "Conversa", color: "#999999", order: 1, pipeline_id: "p2", required_fields: [] }],
};

function negocio(id: string, title: string, owner_id: string, stage_id: string, status: string, value: number) {
  const etapa = [...ETAPAS.p1, ...ETAPAS.p2].find((e) => e.id === stage_id)!;
  return {
    id, title, value, currency: "BRL", status, probability: 10, close_date: "2026-11-12", owner_id, stage_id,
    contact_id: null, ai_close_probability: null,
    stage: { id: etapa.id, name: etapa.name, color: etapa.color, order: etapa.order, pipeline_id: etapa.pipeline_id },
    contact: { id: "c1", first_name: "Ana", last_name: "Souza", email: null, phone: null, whatsapp_phone: null },
    company: { id: "e1", name: "Acme" },
  };
}

const D1 = "11111111-1111-4111-8111-111111111111";
const D2 = "22222222-2222-4222-8222-222222222222";
const D3 = "33333333-3333-4333-8333-333333333333";
const D4 = "44444444-4444-4444-8444-444444444444";
const NEGOCIOS = [
  negocio(D1, "Contrato Acme", "u1", "s1", "open", 1000),
  negocio(D2, "Renovação Beta", "u2", "s2", "won", 2000),
  negocio(D3, "Expansão Gama", "u2", "s1", "open", 500),
  negocio(D4, "Parceria Delta", "u1", "s9", "open", 9000),
];

const MEMBROS = [
  { id: "u1", full_name: "Carla Dias" },
  { id: "u2", full_name: "Bruno Lima" },
  { id: "u3", full_name: "Ana Souza" },
];

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u2" } }) }));
vi.mock("@/hooks/useOrgMembers", () => ({
  useOrgMembers: () => ({ data: equipe.carregando ? undefined : MEMBROS }),
  useOrgMemberNames: () => new Map(MEMBROS.map((m) => [m.id, m.full_name])),
}));
vi.mock("@/hooks/usePipelines", () => ({
  usePipelines: () => ({ data: [] }),
  useFunilAtivo: () => ({
    funis: [{ id: "p1", name: "Vendas", is_default: true }, { id: "p2", name: "Parcerias", is_default: false }],
    funilId: "p1",
    funil: null,
    padraoId: "p1",
    escolher: equipe.escolher,
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useDeals", async (original) => {
  const real = await original<typeof import("@/hooks/useDeals")>();
  return {
    ...real,
    // Inativa (o Kanban), a lista não é lida.
    useDeals: (opcoes?: { ativo?: boolean }) => {
      funil.lista.push(opcoes);
      return opcoes?.ativo === false
        ? { data: undefined, isLoading: false, error: null, dataUpdatedAt: 0 }
        : { data: estado.data, isLoading: false, error: null, dataUpdatedAt: estado.dataUpdatedAt };
    },
    // O salvo pela janela, lido pelo id (no Kanban).
    useDeal: (id: string | null) => {
      funil.lidoPeloId.push(id);
      const negocio = id ? ((estado.data ?? []) as { id: string }[]).find((d) => d.id === id) ?? null : undefined;
      return { data: negocio, dataUpdatedAt: id ? estado.salvoLidoEm : 0 };
    },
    useStages: (funil: string | null) => ({ data: ETAPAS[funil ?? "p1"] ?? [], isLoading: false }),
    useMoveDealStage: () => mut,
    useDeleteDeal: () => mut,
  };
});
// O quadro lê cada coluna e os totais no servidor (com teste próprio em DealsKanban.test.tsx):
// aqui, os em aberto de `estado.data`, como o servidor devolveria. Mesma consulta, mesmo objeto.
vi.mock("@/components/deals/funil/useFunil", async (original) => {
  const real = await original<typeof import("@/components/deals/funil/useFunil")>();
  const { somarTotais } = await import("@/components/deals/funil/quadro");
  type Linha = { id: string; stage_id: string | null; status: string; owner_id: string; value: number };
  const abertos = (etapas: readonly string[], responsavel: string | null) =>
    ((estado.data ?? []) as Linha[]).filter(
      (d) => d.status === "open" && !!d.stage_id && etapas.includes(d.stage_id) && (!responsavel || d.owner_id === responsavel),
    );
  const guardado = <T,>(chave: string, criar: () => T): T => {
    if (!funil.cache.has(chave)) funil.cache.set(chave, criar());
    return funil.cache.get(chave) as T;
  };
  return {
    ...real,
    useColunaDoFunil: (etapaId: string, responsavel: string | null) =>
      guardado(`coluna:${etapaId}:${responsavel}`, () => ({
        data: { pages: [abertos([etapaId], responsavel)], pageParams: [null] },
        isPending: false, isError: false, isFetching: false, isFetchingNextPage: false, isFetchNextPageError: false,
        hasNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(),
      })),
    useTotaisDoFunil: (etapaIds: readonly string[], responsavel: string | null) => {
      funil.totais.push([[...etapaIds], responsavel]);
      return guardado(`totais:${etapaIds.join(",")}:${responsavel}`, () => ({
        data: etapaIds.length > 0 ? somarTotais(abertos(etapaIds, responsavel)) : undefined,
        isError: false,
        refetch: vi.fn(),
      }));
    },
    useFunilAoVivo: () => {},
  };
});
// A janela grande tem consultas próprias: aqui só importa o ?negocio= do endereço.
vi.mock("@/components/deals/JanelaDoNegocio", () => ({
  JanelaDoNegocio: ({ id, aoFechar }: { id: string | null; aoFechar: () => void }) =>
    id ? (
      <div role="dialog" aria-label={`Negócio ${id}`}>
        <button type="button" onClick={aoFechar}>Fechar</button>
      </div>
    ) : null,
}));
vi.mock("@/components/deals/DealFormDialog", () => ({
  DealFormDialog: (props: typeof formulario.props) => {
    formulario.props = props;
    return null;
  },
}));

function abrirEm(url: string) {
  const router = createMemoryRouter([{ path: "/deals", element: <DealsPage /> }], { initialEntries: [url] });
  const tela = render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const busca = () => new URLSearchParams(router.state.location.search);
  return { router, busca, tela };
}

const titulos = (testId: "deal-card" | "deal-row") =>
  screen.queryAllByTestId(testId).map((el) => el.getAttribute("data-deal-id"));

const seletor = (nome: string) => screen.getByRole("combobox", { name: nome }) as HTMLSelectElement;

function celularLigado(ligado: boolean) {
  window.matchMedia = ((consulta: string) => ({
    matches: ligado && consulta === CONSULTA_DO_CELULAR,
    media: consulta,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const matchMediaOriginal = window.matchMedia;
const rolarOriginal = Element.prototype.scrollIntoView;

beforeEach(() => {
  estado.data = NEGOCIOS;
  estado.dataUpdatedAt = 1;
  estado.salvoLidoEm = 1;
  funil.lista = [];
  funil.totais = [];
  funil.lidoPeloId = [];
  funil.cache.clear();
  formulario.props = {};
  equipe.carregando = false;
  equipe.escolher.mockClear();
  vi.mocked(toast.success).mockClear();
  mut.mutateAsync.mockReset().mockResolvedValue(undefined);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  window.matchMedia = matchMediaOriginal;
  Element.prototype.scrollIntoView = rolarOriginal;
});

describe("DealsPage: cabeçalho", () => {
  it("o resumo conta os em aberto do funil aberto, com o valor", () => {
    abrirEm("/deals");
    expect(screen.getByRole("heading", { level: 1, name: "Negócios" })).toBeInTheDocument();
    // D1 e D3 (em aberto no funil Vendas); D2 é ganho e D4 é de outro funil.
    expect(screen.getByText(/^2 em aberto · R\$\s?1\.500,00$/)).toBeInTheDocument();
  });

  it("no Kanban, a página não lê a lista: o resumo vem dos totais do funil, os mesmos do quadro", () => {
    abrirEm("/deals?responsavel=u2");
    expect(funil.lista.length).toBeGreaterThan(0);
    expect(funil.lista.every((o) => (o as { ativo?: boolean }).ativo === false)).toBe(true);
    // A página e o quadro pedem os totais com as mesmas etapas, na ordem do funil, e o
    // mesmo responsável: a mesma chave, uma leitura só.
    expect(new Set(funil.totais.map((t) => JSON.stringify(t)))).toEqual(new Set([JSON.stringify([["s1", "s2"], "u2"])]));
    expect(screen.getByText(/^1 em aberto · R\$\s?500,00$/)).toBeInTheDocument();
  });

  it("o resumo do Kanban é do funil inteiro, e não só dos cartões lidos", () => {
    // Os totais dizem 7; as colunas, só a primeira página.
    funil.cache.set("totais:s1,s2:null", {
      data: { porEtapa: new Map([["s1", { quantos: 7, total: 3500 }]]), quantos: 7, total: 3500, ids: new Set() },
      isError: false,
      refetch: vi.fn(),
    });
    abrirEm("/deals");
    expect(screen.getByText(/^7 em aberto · R\$\s?3\.500,00$/)).toBeInTheDocument();
    expect(titulos("deal-card")).toHaveLength(2);
  });

  it("na Lista, a página lê a lista e não pede os totais (sem etapas, o hook não lê id, stage_id, value)", () => {
    abrirEm("/deals?vista=lista");
    expect(funil.lista.every((o) => (o as { ativo?: boolean }).ativo === true)).toBe(true);
    expect(funil.totais.every(([etapas]) => etapas.length === 0)).toBe(true);
  });

  it("na Lista, o resumo conta as linhas à vista: a etapa entra na conta", () => {
    abrirEm("/deals?vista=lista&etapa=s2");
    // Em Fechamento só há D2, que é ganho: nenhum em aberto à vista.
    expect(screen.getByText(/^0 em aberto · R\$\s?0,00$/)).toBeInTheDocument();
  });

  it("na Lista com status ganho, o resumo conta os ganhos", () => {
    abrirEm("/deals?vista=lista&status=won");
    expect(screen.getByText(/^1 ganho · R\$\s?2\.000,00$/)).toBeInTheDocument();
  });

  it("na Lista com status perdido, o resumo conta os perdidos", () => {
    abrirEm("/deals?vista=lista&status=lost");
    expect(screen.getByText(/^0 perdidos · R\$\s?0,00$/)).toBeInTheDocument();
  });

  it("no Kanban, o negócio sem etapa não entra no resumo (não tem cartão)", () => {
    estado.data = [...NEGOCIOS, { ...negocio("55555555-5555-4555-8555-555555555555", "Sem etapa", "u1", "s1", "open", 700), stage_id: null, stage: null }];
    abrirEm("/deals");
    expect(screen.getByText(/^2 em aberto · R\$\s?1\.500,00$/)).toBeInTheDocument();
  });

  it("a ação principal é 'Novo negócio' e abre o formulário sem etapa", () => {
    abrirEm("/deals");
    fireEvent.click(screen.getByTestId("deal-new"));
    expect(screen.getByTestId("deal-new")).toHaveTextContent("Novo negócio");
    expect(formulario.props.open).toBe(true);
    expect(formulario.props.defaultStageId).toBeNull();
  });
});

describe("DealsPage: responsável", () => {
  it("'Toda a equipe' primeiro, você logo depois com '(você)', e os outros em ordem alfabética", () => {
    abrirEm("/deals");
    const opcoes = Array.from(seletor("Filtrar por responsável").options).map((o) => o.textContent);
    expect(opcoes).toEqual(["Toda a equipe", "Bruno Lima (você)", "Ana Souza", "Carla Dias"]);
  });

  it("vale no Kanban", () => {
    abrirEm("/deals?responsavel=u1");
    expect(titulos("deal-card")).toEqual([D1]);
  });

  it("vale na Lista", () => {
    abrirEm("/deals?vista=lista&responsavel=u2");
    expect(titulos("deal-row")).toEqual([D2, D3]);
  });

  it("enquanto a equipe carrega, vale o responsável do endereço", () => {
    equipe.carregando = true;
    abrirEm("/deals?responsavel=u1");
    expect(titulos("deal-card")).toEqual([D1]);
  });

  it("quem não está na equipe vale como 'Toda a equipe', sem mexer no endereço", () => {
    const { busca } = abrirEm("/deals?responsavel=saiu");
    // O Kanban só mostra os em aberto: o ganho (D2) fica na Lista.
    expect(titulos("deal-card").sort()).toEqual([D1, D3].sort());
    expect(seletor("Filtrar por responsável").value).toBe("todos");
    expect(busca().get("responsavel")).toBe("saiu");
  });
});

describe("DealsPage: filtros no endereço", () => {
  it("trocar a vista vai para o endereço, sem passo no 'voltar'", () => {
    const { router, busca } = abrirEm("/deals");
    expect(screen.getByRole("radiogroup", { name: "Vista" })).toHaveAttribute("data-testid", "deals-vista");
    expect(screen.getByRole("radio", { name: "Kanban" })).toHaveAttribute("aria-checked", "true");
    expect(seletor("Filtrar por responsável")).toHaveAttribute("data-testid", "deals-responsavel");
    expect(seletor("Funil")).toHaveAttribute("data-testid", "deals-funil");
    expect(screen.getAllByTestId("kanban-column")).toHaveLength(2);
    fireEvent.click(screen.getByRole("radio", { name: "Lista" }));
    expect(busca().get("vista")).toBe("lista");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(screen.queryAllByTestId("kanban-column")).toHaveLength(0);
    expect(titulos("deal-row")).toHaveLength(3);
  });

  it("etapa e status só aparecem na Lista", () => {
    abrirEm("/deals");
    expect(screen.queryByTestId("deals-etapa")).toBeNull();
    expect(screen.queryByTestId("deals-status")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Lista" }));
    expect(screen.getByTestId("deals-etapa")).toBeInTheDocument();
    expect(Array.from(seletor("Filtrar por status").options).map((o) => o.textContent)).toEqual([
      "Todos os status", "Em aberto", "Ganho", "Perdido",
    ]);
  });

  it("filtro escolhido vai para o endereço e volta igual ao recarregar", () => {
    const { busca, router, tela } = abrirEm("/deals?vista=lista");
    fireEvent.change(seletor("Filtrar por status"), { target: { value: "open" } });
    fireEvent.change(seletor("Filtrar por etapa"), { target: { value: "s1" } });
    expect(router.state.historyAction).toBe("REPLACE");
    expect(titulos("deal-row")).toEqual([D1, D3]);
    const endereco = router.state.location.search;
    expect(busca().get("status")).toBe("open");
    expect(busca().get("etapa")).toBe("s1");

    // Recarregar: a tela nasce de novo do mesmo endereço.
    tela.unmount();
    abrirEm(`/deals${endereco}`);
    expect(titulos("deal-row")).toEqual([D1, D3]);
    expect(seletor("Filtrar por status").value).toBe("open");
    expect(seletor("Filtrar por etapa").value).toBe("s1");
    expect(screen.getByRole("radio", { name: "Lista" })).toHaveAttribute("aria-checked", "true");
  });

  it("trocar de funil chama o escolher e zera a etapa no endereço", () => {
    const { busca } = abrirEm("/deals?vista=lista&etapa=s1&status=open");
    fireEvent.change(seletor("Funil"), { target: { value: "p2" } });
    expect(equipe.escolher).toHaveBeenCalledWith("p2");
    expect(busca().get("etapa")).toBeNull();
    // Os outros filtros ficam.
    expect(busca().get("status")).toBe("open");
    expect(busca().get("vista")).toBe("lista");
  });

  it("etapa de outro funil vale como 'Todas as etapas', sem mexer no endereço", () => {
    const { busca } = abrirEm("/deals?vista=lista&etapa=s9");
    expect(titulos("deal-row")).toHaveLength(3);
    expect(seletor("Filtrar por etapa").value).toBe("todas");
    expect(busca().get("etapa")).toBe("s9");
  });

  it("convive com o ?negocio= da janela: os dois juntos, e fechar a janela deixa os filtros", () => {
    const { busca, router } = abrirEm(`/deals?vista=lista&status=won&negocio=${D2}`);
    expect(screen.getByRole("dialog", { name: `Negócio ${D2}` })).toBeInTheDocument();
    expect(titulos("deal-row")).toEqual([D2]);

    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));

    expect(busca().get("negocio")).toBeNull();
    expect(router.state.location.search).toBe("?vista=lista&status=won");
    expect(titulos("deal-row")).toEqual([D2]);
  });

  it("abrir um negócio da Lista guarda os filtros no endereço", () => {
    const { busca } = abrirEm("/deals?vista=lista&responsavel=u2");
    fireEvent.click(screen.getAllByTestId("deal-row")[0]);
    expect(busca().get("negocio")).toBe(D2);
    expect(busca().get("vista")).toBe("lista");
    expect(busca().get("responsavel")).toBe("u2");
  });

  it("vazio pelo filtro: diz que é o filtro e o 'Limpar filtros' tira só os filtros", () => {
    const { router } = abrirEm("/deals?vista=lista&responsavel=u3&status=won");
    expect(screen.getByRole("heading", { name: "Nenhum negócio com estes filtros" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(router.state.location.search).toBe("?vista=lista");
    expect(titulos("deal-row")).toHaveLength(3);
  });
});

describe("DealsPage: Kanban", () => {
  it("o '+' de cada coluna é um botão discreto com o nome da etapa, e abre o formulário nela", () => {
    abrirEm("/deals");
    const mais = screen.getByRole("button", { name: "Novo negócio em Fechamento" });
    expect(mais).toHaveAttribute("data-variante", "discreto");
    expect(mais).toHaveAttribute("data-tamanho", "compacto");
    fireEvent.click(mais);
    expect(formulario.props.open).toBe(true);
    expect(formulario.props.defaultStageId).toBe("s2");
  });

  it("o cabeçalho da coluna tem o nome, a quantidade e o total", () => {
    abrirEm("/deals");
    const coluna = screen.getAllByTestId("kanban-column").find((c) => c.getAttribute("data-stage-name") === "Proposta")!;
    expect(coluna).toHaveAttribute("data-stage-id", "s1");
    expect(within(coluna).getByText("Proposta")).toBeInTheDocument();
    expect(within(coluna).getByTestId("kanban-column-count")).toHaveTextContent("2");
    expect(within(coluna).getByTestId("kanban-column-total")).toHaveTextContent(/R\$\s?1\.500,00/);
  });
});

describe("DealsPage: Kanban filtrado", () => {
  it("responsável sem negócio: o vazio do filtro aparece acima do quadro, e o 'Limpar filtros' tira o filtro", () => {
    const { busca } = abrirEm("/deals?responsavel=u3");
    expect(titulos("deal-card")).toEqual([]);
    expect(screen.getByRole("heading", { name: "Nenhum negócio com estes filtros" })).toBeInTheDocument();
    // O quadro continua, com o "+" das colunas.
    expect(screen.getAllByTestId("kanban-column")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(busca().get("responsavel")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Nenhum negócio com estes filtros" })).toBeNull();
    expect(titulos("deal-card")).toHaveLength(2);
  });

  it("sem filtro, coluna vazia não mostra o vazio do filtro", () => {
    estado.data = [];
    abrirEm("/deals");
    expect(screen.queryByRole("heading", { name: "Nenhum negócio com estes filtros" })).toBeNull();
  });

  it("cada coluna é um grupo com o nome da etapa", () => {
    abrirEm("/deals");
    expect(screen.getByRole("group", { name: "Proposta" })).toHaveAttribute("data-testid", "kanban-column");
    expect(screen.getByRole("group", { name: "Fechamento" })).toBeInTheDocument();
  });

  it("criar com o filtro numa pessoa: o formulário nasce com ela, pelo 'Novo negócio' e pelo '+'", () => {
    abrirEm("/deals?responsavel=u1");
    fireEvent.click(screen.getByTestId("deal-new"));
    expect(formulario.props.defaultOwnerId).toBe("u1");
    fireEvent.click(screen.getByRole("button", { name: "Novo negócio em Fechamento" }));
    expect(formulario.props.defaultOwnerId).toBe("u1");
  });

  it("criar com 'Toda a equipe': o formulário nasce sem responsável", () => {
    abrirEm("/deals");
    fireEvent.click(screen.getByTestId("deal-new"));
    expect(formulario.props.defaultOwnerId).toBeNull();
  });
});

describe("DealsPage: depois de salvar", () => {
  it("no Kanban, o cartão salvo brilha e vem para a vista, sem aviso", () => {
    abrirEm("/deals");
    act(() => formulario.props.aoSalvar!({ id: D3, criado: false, desde: 0 }));
    // Lido pelo id: a página não tem a lista inteira.
    expect(funil.lidoPeloId).toContain(D3);
    const cartao = screen.getAllByTestId("deal-card").find((c) => c.getAttribute("data-deal-id") === D3)!;
    expect(cartao.className).toMatch(/destaque/);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    const outro = screen.getAllByTestId("deal-card").find((c) => c.getAttribute("data-deal-id") === D1)!;
    expect(outro.className).not.toMatch(/destaque/);
  });

  it("na Lista, a linha salva brilha, sem aviso", () => {
    abrirEm("/deals?vista=lista");
    act(() => formulario.props.aoSalvar!({ id: D1, criado: true, desde: 0 }));
    const linha = screen.getAllByTestId("deal-row").find((c) => c.getAttribute("data-deal-id") === D1)!;
    expect(linha.className).toMatch(/linhaDestaque/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("negócio criado em outro funil: avisa em qual", () => {
    abrirEm("/deals");
    act(() => formulario.props.aoSalvar!({ id: D4, criado: true, desde: 0 }));
    expect(toast.success).toHaveBeenCalledWith("Negócio criado no funil Parcerias.");
  });

  it("negócio que saiu do filtro: avisa que foi o filtro", () => {
    abrirEm("/deals?vista=lista&status=won");
    act(() => formulario.props.aoSalvar!({ id: D1, criado: false, desde: 0 }));
    expect(toast.success).toHaveBeenCalledWith("Negócio salvo. Ele saiu do filtro de agora.");
  });

  it("criado e escondido pelo responsável no Kanban: avisa", () => {
    abrirEm("/deals?responsavel=u1");
    act(() => formulario.props.aoSalvar!({ id: D3, criado: true, desde: 0 }));
    expect(toast.success).toHaveBeenCalledWith("Negócio criado. Ele não aparece com o filtro de agora.");
  });

  it("no Kanban, o que não está em aberto não está no quadro: avisa", () => {
    abrirEm("/deals");
    act(() => formulario.props.aoSalvar!({ id: D2, criado: false, desde: 0 }));
    expect(toast.success).toHaveBeenCalledWith("Negócio salvo. Ele saiu do filtro de agora.");
  });

  it("no Kanban, espera o negócio ser lido depois do salvar antes de decidir", () => {
    estado.salvoLidoEm = 1;
    const { router } = abrirEm("/deals");
    act(() => formulario.props.aoSalvar!({ id: D3, criado: true, desde: 50 }));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getAllByTestId("deal-card").find((c) => c.getAttribute("data-deal-id") === D3)!.className).not.toMatch(/destaque/);
    // A leitura pelo id chega: agora decide, e o cartão brilha.
    estado.salvoLidoEm = 60;
    act(() => {
      void router.navigate("/deals?x=1", { replace: true });
    });
    expect(screen.getAllByTestId("deal-card").find((c) => c.getAttribute("data-deal-id") === D3)!.className).toMatch(/destaque/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("na Lista, o salvo não é lido pelo id: a lista já o tem", () => {
    abrirEm("/deals?vista=lista");
    act(() => formulario.props.aoSalvar!({ id: D1, criado: true, desde: 0 }));
    expect(funil.lidoPeloId.every((id) => id === null)).toBe(true);
  });

  it("espera a lista recarregar depois do salvar antes de decidir", () => {
    estado.dataUpdatedAt = 1;
    const { router } = abrirEm("/deals?vista=lista&status=won");
    act(() => formulario.props.aoSalvar!({ id: D1, criado: false, desde: 50 }));
    expect(toast.success).not.toHaveBeenCalled();
    // A consulta recarrega: agora decide.
    estado.dataUpdatedAt = 60;
    act(() => {
      void router.navigate("/deals?vista=lista&status=won&x=1", { replace: true });
    });
    expect(toast.success).toHaveBeenCalledWith("Negócio salvo. Ele saiu do filtro de agora.");
  });
});

describe("DealsPage: Lista", () => {
  it("colunas com 'Responsável' (não 'Owner'), status em texto e data curta", () => {
    abrirEm("/deals?vista=lista");
    const tabela = screen.getByRole("table", { name: "Negócios" });
    const cabecalho = within(tabela).getAllByRole("columnheader").map((c) => c.textContent);
    expect(cabecalho).toEqual(["Negócio", "Etapa", "Valor", "Empresa", "Responsável", "Status", "Fechamento", "Ações"]);
    const linha = screen.getAllByTestId("deal-row").find((c) => c.getAttribute("data-deal-id") === D2)!;
    expect(linha).toHaveTextContent("Ganho");
    expect(linha).toHaveTextContent("Bruno Lima");
    expect(linha).toHaveTextContent("12 de nov.");
    // O contato vai embaixo do título, dentro do botão que abre.
    expect(within(linha).getByRole("button", { name: /^Renovação Beta/ })).toHaveTextContent("Ana Souza");
    // Lista de pessoas: a telemetria não lê os cliques.
    expect(tabela.querySelector("tbody")).toHaveAttribute("data-via-mask", "");
  });

  it("o 'Abrir' do menu da linha abre a janela, como o clique na linha", async () => {
    const { busca, router } = abrirEm("/deals?vista=lista");
    fireEvent.keyDown(screen.getByRole("button", { name: "Ações para Contrato Acme" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Abrir/ }));
    expect(busca().get("negocio")).toBe(D1);
    expect(router.state.location.pathname).toBe("/deals");
    expect(screen.getByRole("dialog", { name: `Negócio ${D1}` })).toBeInTheDocument();
  });

  it("excluir pede confirmação e não dá aviso de sucesso", async () => {
    abrirEm("/deals?vista=lista");
    fireEvent.keyDown(screen.getByRole("button", { name: "Ações para Contrato Acme" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Excluir/ }));
    const confirmar = await screen.findByRole("alertdialog", { name: "Excluir este negócio?" });
    await act(async () => fireEvent.click(within(confirmar).getByRole("button", { name: "Excluir" })));
    expect(mut.mutateAsync).toHaveBeenCalledWith(D1);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("no celular vira lista, mascarada, com os mesmos testids", () => {
    celularLigado(true);
    abrirEm("/deals?vista=lista");
    expect(screen.queryByRole("table")).toBeNull();
    const lista = screen.getByRole("list", { name: "Negócios" });
    expect(lista).toHaveAttribute("data-via-mask", "");
    const itens = within(lista).getAllByTestId("deal-row");
    expect(itens).toHaveLength(3);
    const beta = itens.find((c) => c.getAttribute("data-deal-id") === D2)!;
    expect(beta).toHaveTextContent("Ganho · Fechamento · Ana Souza");
    expect(beta).toHaveTextContent(/R\$\s?2\.000,00/);
  });
});
