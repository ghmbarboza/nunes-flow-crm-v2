import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { Deal } from "@/hooks/useDeals";
import { DealsKanban, ESPERA_DOS_PENDENTES } from "./DealsKanban";
import { MARGEM_DO_SENTINELA } from "./funil/ColunaDoFunil";
import type { TotaisDoFunil } from "./funil/quadro";
import { ESPERA_DO_AO_VIVO, chaveDosTotais } from "./funil/useFunil";

/* O quadro com as consultas de verdade (`useFunil.ts`) sobre um banco falso: cada
   coluna lê os seus 20 por vez, e os números do topo vêm da leitura leve dos totais. */

type Chamada = [metodo: string, ...args: unknown[]];
type Consulta = { tabela: string; chamadas: Chamada[] };
type Resposta = { data: unknown; error: unknown };

const { banco, movimento, etapas } = vi.hoisted(() => ({
  etapas: { carregando: false },
  banco: {
    negocios: [] as Record<string, unknown>[],
    consultas: [] as Consulta[],
    falhar: null as null | ((c: Consulta) => boolean),
    segurar: null as null | ((c: Consulta) => boolean),
    seguradas: [] as (() => void)[],
    /** Quanto cada resposta demora (ms): com demora, a tela vê o "buscando" de cada leitura. */
    demora: 0,
    aoVivo: null as null | ((payload: unknown) => void),
  },
  movimento: { mutateAsync: vi.fn() },
}));

const argumento = (c: Consulta, metodo: string) => c.chamadas.find((x) => x[0] === metodo);
const ehTotais = (c: Consulta) => argumento(c, "select")?.[1] === "id, stage_id, value";
const ehPaginaSeguinte = (c: Consulta) => !!argumento(c, "or");

/** Responde como o PostgREST: os filtros, a ordem do quadro, o cursor e o corte. */
function responder(c: Consulta): Resposta {
  if (banco.falhar?.(c)) return { data: null, error: { message: "falhou" } };
  let linhas = [...banco.negocios];
  for (const [metodo, campo, valor] of c.chamadas) {
    if (metodo === "eq" && campo !== "org_id") linhas = linhas.filter((d) => d[campo as string] === valor);
    if (metodo === "in") linhas = linhas.filter((d) => (valor as unknown[]).includes(d[campo as string]));
  }
  linhas.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
  const cursor = argumento(c, "or");
  if (cursor) {
    const id = /id\.lt\.([^)]+)\)/.exec(String(cursor[1]))![1];
    const ultimo = banco.negocios.find((d) => d.id === id)!;
    linhas = linhas.filter(
      (d) => String(d.created_at) < String(ultimo.created_at) || (d.created_at === ultimo.created_at && String(d.id) < id),
    );
  }
  const limite = argumento(c, "limit");
  if (limite) linhas = linhas.slice(0, limite[1] as number);
  const faixa = argumento(c, "range");
  if (faixa) linhas = linhas.slice(faixa[1] as number, (faixa[2] as number) + 1);
  if (ehTotais(c)) return { data: linhas.map((d) => ({ id: d.id, stage_id: d.stage_id, value: d.value })), error: null };
  return { data: linhas, error: null };
}

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => {
      const consulta: Consulta = { tabela, chamadas: [] };
      banco.consultas.push(consulta);
      const construtor: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "in", "or", "order", "limit", "range", "abortSignal"]) {
        construtor[metodo] = (...args: unknown[]) => {
          consulta.chamadas.push([metodo, ...args]);
          return construtor;
        };
      }
      construtor.then = (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) =>
        // Sem demora, a resposta chega no mesmo instante (a tela pode nem ver o "buscando").
        (banco.demora ? new Promise((pronto) => setTimeout(pronto, banco.demora)) : Promise.resolve())
          .then(() =>
            banco.segurar?.(consulta)
              ? new Promise<Resposta>((pronto) => banco.seguradas.push(() => pronto(responder(consulta))))
              : responder(consulta),
          )
          .then(ok, falha);
      return construtor;
    },
    channel: () => {
      const canal = {
        on: (_evento: string, _filtro: unknown, cb: (payload: unknown) => void) => {
          banco.aoVivo = cb;
          return canal;
        },
        subscribe: () => canal,
      };
      return canal;
    },
    removeChannel: () => Promise.resolve(),
  },
}));

const ETAPAS = [
  { id: "e1", name: "Proposta", color: "#123456", order: 1, pipeline_id: "p1", win_probability: 30, required_fields: [] },
  { id: "e2", name: "Fechamento", color: "#654321", order: 2, pipeline_id: "p1", win_probability: 80, required_fields: [] },
  {
    id: "e3", name: "Contrato", color: "#999999", order: 3, pipeline_id: "p1", win_probability: 90,
    required_fields: [{ field: "contact.email" }],
  },
];

vi.mock("@/hooks/useDeals", async (original) => {
  const real = await original<typeof import("@/hooks/useDeals")>();
  return {
    ...real,
    useStages: () => (etapas.carregando ? { data: undefined, isLoading: true } : { data: ETAPAS, isLoading: false }),
    useMoveDealStage: () => movimento,
  };
});

/** Um negócio em aberto: quanto maior o `n`, mais antigo. */
function negocio(id: string, etapa: string, n: number, campos: Record<string, unknown> = {}) {
  const e = ETAPAS.find((x) => x.id === etapa)!;
  return {
    id, title: `Negócio ${id}`, value: 10, currency: "BRL", status: "open", probability: 10, owner_id: n % 2 ? "u1" : "u2",
    stage_id: etapa, company_id: null, close_date: null, ai_close_probability: null,
    created_at: new Date(Date.UTC(2026, 10, 20, 12) - n * 60_000).toISOString(),
    stage: { id: e.id, name: e.name, color: e.color, order: e.order, pipeline_id: e.pipeline_id },
    contact: { id: "c1", first_name: "Ana", last_name: "Souza", email: null, phone: null, whatsapp_phone: null },
    company: null,
    ...campos,
  };
}

/** 60 em aberto em Proposta (10 cada) e 3 em Fechamento (100 cada; o f2 é o mais antigo de todos). */
function bancoDeSempre() {
  return [
    ...Array.from({ length: 60 }, (_, i) => negocio(`p${String(i).padStart(2, "0")}`, "e1", i)),
    negocio("f0", "e2", 0, { value: 100 }),
    negocio("f1", "e2", 1, { value: 100 }),
    negocio("f2", "e2", 500, { value: 100, owner_id: "u1" }),
  ];
}

class ObservadorFalso {
  static todos: ObservadorFalso[] = [];
  alvos: Element[] = [];
  constructor(
    public aviso: (entradas: { isIntersecting: boolean; target: Element }[]) => void,
    public opcoes: { root: Element; rootMargin: string },
  ) {
    ObservadorFalso.todos.push(this);
  }
  observe(alvo: Element) {
    this.alvos.push(alvo);
  }
  unobserve() {}
  disconnect() {
    this.alvos = [];
  }
  takeRecords() {
    return [];
  }
}

/** O fim da coluna entra (ou sai) da vista. */
function verOFim(coluna: HTMLElement, aVista = true) {
  const observador = ObservadorFalso.todos.find((o) => o.alvos.some((a) => coluna.contains(a)));
  if (!observador) throw new Error("a coluna não observa o fim");
  act(() => observador.aviso([{ isIntersecting: aVista, target: observador.alvos[0] }]));
  return observador;
}

let cliente: QueryClient;
const rolar = vi.fn();
const rolarOriginal = Element.prototype.scrollIntoView;

type Props = Partial<Parameters<typeof DealsKanban>[0]>;
function montar(props: Props = {}) {
  const tudo = {
    pipelineId: "p1", responsavel: null, onSelect: vi.fn(), onCreate: vi.fn(), destaque: null, ...props,
  };
  const embrulhar = (filho: ReactNode) => <QueryClientProvider client={cliente}>{filho}</QueryClientProvider>;
  const tela = render(embrulhar(<DealsKanban {...tudo} />));
  return { ...tela, trocar: (novas: Props) => tela.rerender(embrulhar(<DealsKanban {...tudo} {...novas} />)) };
}

const coluna = (nome: string) => screen.getByRole("group", { name: nome });
const cartoesDe = (nome: string) =>
  within(coluna(nome)).queryAllByTestId("deal-card").map((c) => c.getAttribute("data-deal-id"));
const quantos = (nome: string) => within(coluna(nome)).getByTestId("kanban-column-count").textContent;
const quanto = (nome: string) => within(coluna(nome)).getByTestId("kanban-column-total").textContent;
const situacao = (nome: string) => within(coluna(nome)).getByRole("status");
const consultasDaColuna = (etapa: string) =>
  banco.consultas.filter((c) => !ehTotais(c) && c.chamadas.some((x) => x[0] === "eq" && x[1] === "stage_id" && x[2] === etapa));

async function prontoParaUsar() {
  await waitFor(() => expect(cartoesDe("Proposta")).toHaveLength(20));
  await waitFor(() => expect(quantos("Proposta")).toBe("60"));
}

const transferencia = () => ({ dataTransfer: { setData: vi.fn(), effectAllowed: "", dropEffect: "" } });
async function arrastar(id: string, para: string) {
  const cartao = screen.getAllByTestId("deal-card").find((c) => c.getAttribute("data-deal-id") === id)!;
  fireEvent.dragStart(cartao, transferencia());
  fireEvent.dragOver(coluna(para), transferencia());
  await act(async () => {
    fireEvent.drop(coluna(para), transferencia());
  });
}

/** O servidor ainda não respondeu: quem chama decide quando e como. */
function movimentoSegurado() {
  let responder!: (erro?: Error) => void;
  movimento.mutateAsync.mockImplementationOnce(
    ({ id, stageId }: { id: string; stageId: string }) =>
      new Promise<void>((ok, falha) => {
        responder = (erro) => {
          if (erro) return falha(erro);
          const linha = banco.negocios.find((d) => d.id === id)!;
          linha.stage_id = stageId;
          ok();
        };
      }),
  );
  return (erro?: Error) => act(async () => responder(erro));
}

beforeEach(() => {
  banco.negocios = bancoDeSempre();
  banco.consultas = [];
  banco.falhar = null;
  banco.segurar = null;
  banco.seguradas = [];
  banco.aoVivo = null;
  banco.demora = 0;
  etapas.carregando = false;
  ObservadorFalso.todos = [];
  vi.stubGlobal("IntersectionObserver", ObservadorFalso);
  movimento.mutateAsync.mockReset();
  vi.mocked(toast.error).mockClear();
  rolar.mockClear();
  Element.prototype.scrollIntoView = rolar;
  // Como no app: nada fica velho sozinho. A nova tentativa das consultas sai na hora.
  cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0, staleTime: Infinity, refetchOnMount: false } },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Element.prototype.scrollIntoView = rolarOriginal;
});

describe("DealsKanban: cada coluna", () => {
  it("mostra 20 cartões, e o topo conta a etapa inteira", async () => {
    montar();
    await prontoParaUsar();
    expect(cartoesDe("Proposta")).toEqual(Array.from({ length: 20 }, (_, i) => `p${String(i).padStart(2, "0")}`));
    expect(quanto("Proposta")).toMatch(/^R\$\s?600,00$/);
    expect(quantos("Fechamento")).toBe("3");
    expect(quanto("Fechamento")).toMatch(/^R\$\s?300,00$/);
    // A etapa sem nenhum em aberto: 0, e o vazio de sempre.
    expect(quantos("Contrato")).toBe("0");
    expect(within(coluna("Contrato")).getByText("Arraste um negócio para cá")).toBeInTheDocument();
  });

  it("enquanto os totais somam, o topo fica vazio, e não 0", async () => {
    banco.segurar = ehTotais;
    montar();
    await waitFor(() => expect(cartoesDe("Proposta")).toHaveLength(20));
    expect(quantos("Proposta")).toBe("");
    expect(quanto("Proposta")).not.toMatch(/R\$/);
    await act(async () => banco.seguradas.forEach((liberar) => liberar()));
    await waitFor(() => expect(quantos("Proposta")).toBe("60"));
  });

  it("enquanto a primeira página chega, um esqueleto; sem nenhum, o vazio", async () => {
    banco.segurar = (c) => !ehTotais(c);
    montar();
    await waitFor(() => expect(banco.seguradas.length).toBeGreaterThan(0));
    expect(within(coluna("Contrato")).queryByText("Arraste um negócio para cá")).toBeNull();
    expect(coluna("Contrato").querySelector('[aria-busy="true"]')).not.toBeNull();
    banco.segurar = null;
    await act(async () => banco.seguradas.forEach((liberar) => liberar()));
    await waitFor(() => expect(within(coluna("Contrato")).getByText("Arraste um negócio para cá")).toBeInTheDocument());
  });

  it("o topo parado e a área que rola: o fim observado na própria área, 200 px antes", async () => {
    montar();
    await prontoParaUsar();
    const observador = ObservadorFalso.todos.find((o) => o.alvos.some((a) => coluna("Proposta").contains(a)))!;
    const area = observador.opcoes.root;
    expect(MARGEM_DO_SENTINELA).toBe("0px 0px 200px 0px");
    expect(observador.opcoes.rootMargin).toBe(MARGEM_DO_SENTINELA);
    // Os cartões rolam dentro da área; o "+" e os números ficam fora dela.
    expect(area.contains(within(coluna("Proposta")).getAllByTestId("deal-card")[0])).toBe(true);
    expect(area.contains(within(coluna("Proposta")).getByTestId("kanban-column-count"))).toBe(false);
    expect(area.contains(within(coluna("Proposta")).getByRole("button", { name: "Novo negócio em Proposta" }))).toBe(false);
  });

  it("o fim à vista traz mais 20, com 'Carregando mais' enquanto busca, e segue até acabar", async () => {
    montar();
    await prontoParaUsar();
    banco.segurar = ehPaginaSeguinte;
    verOFim(coluna("Proposta"));
    await waitFor(() => expect(situacao("Proposta")).toHaveTextContent("Carregando mais"));
    expect(cartoesDe("Proposta")).toHaveLength(20);

    // O fim continua à vista: quando a página chega, a coluna busca a seguinte sozinha.
    banco.segurar = null;
    await act(async () => banco.seguradas.forEach((liberar) => liberar()));
    await waitFor(() => expect(cartoesDe("Proposta")).toHaveLength(60));
    // 60 em páginas de 20: a primeira, duas seguintes cheias e uma vazia que encerra.
    await waitFor(() => expect(consultasDaColuna("e1")).toHaveLength(4));
    await waitFor(() => expect(situacao("Proposta")).toHaveTextContent(""));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(consultasDaColuna("e1")).toHaveLength(4);
    // As outras colunas não buscaram mais nada.
    expect(consultasDaColuna("e2")).toHaveLength(1);
  });

  it("com a coluna relendo, o fim à vista espera a releitura terminar para buscar mais", async () => {
    montar();
    await prontoParaUsar();
    // A releitura da primeira página (por exemplo, um aviso ao vivo) fica no meio.
    banco.segurar = (c) => !ehTotais(c) && !ehPaginaSeguinte(c);
    await act(async () => {
      void cliente.invalidateQueries({ queryKey: ["deals", "org-1", "coluna", "e1"] });
    });
    await waitFor(() => expect(banco.seguradas).toHaveLength(1));
    verOFim(coluna("Proposta"));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    // Buscar agora cancelaria a releitura (e a releitura, a página seguinte).
    expect(consultasDaColuna("e1").filter(ehPaginaSeguinte)).toHaveLength(0);

    banco.segurar = null;
    await act(async () => banco.seguradas.forEach((liberar) => liberar()));
    await waitFor(() => expect(cartoesDe("Proposta")).toHaveLength(60));
    expect(consultasDaColuna("e1").filter(ehPaginaSeguinte).length).toBeGreaterThan(0);
  });

  it("ao abrir, cada coluna lê só a primeira página: o fim da coluna ainda vazia não conta", async () => {
    // Como no navegador: o observador avisa logo ao observar, e a coluna sem cartões tem o fim à vista.
    class ObservadorQueAvisaAoObservar extends ObservadorFalso {
      observe(alvo: Element) {
        super.observe(alvo);
        const vazia = !alvo.closest('[data-testid="kanban-column"]')?.querySelector('[data-testid="deal-card"]');
        queueMicrotask(() => this.aviso([{ isIntersecting: vazia, target: alvo }]));
      }
    }
    vi.stubGlobal("IntersectionObserver", ObservadorQueAvisaAoObservar);
    montar();
    await prontoParaUsar();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(consultasDaColuna("e1")).toHaveLength(1);
    expect(cartoesDe("Proposta")).toHaveLength(20);
  });

  it("com o fim fora da vista, não busca mais", async () => {
    montar();
    await prontoParaUsar();
    verOFim(coluna("Proposta"), false);
    await act(async () => { await Promise.resolve(); });
    expect(consultasDaColuna("e1")).toHaveLength(1);
  });

  it("erro na página seguinte: avisa, não insiste sozinho, e o 'Tentar de novo' busca de novo", async () => {
    montar();
    await prontoParaUsar();
    banco.falhar = ehPaginaSeguinte;
    banco.demora = 5;
    verOFim(coluna("Proposta"));
    await waitFor(() => expect(situacao("Proposta")).toHaveTextContent("Não deu para carregar mais."));
    const lidas = consultasDaColuna("e1").length;
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    expect(consultasDaColuna("e1")).toHaveLength(lidas);

    banco.falhar = null;
    // Só a próxima página: o fim sai da vista, para a coluna parar em 40.
    verOFim(coluna("Proposta"), false);
    fireEvent.click(within(coluna("Proposta")).getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(cartoesDe("Proposta")).toHaveLength(40));
    expect(situacao("Proposta")).toHaveTextContent("");
    expect(within(coluna("Proposta")).queryByRole("button", { name: "Tentar de novo" })).toBeNull();
  });

  it("depois do erro, uma releitura ao vivo não apaga o aviso; se ela falha, o 'Tentar de novo' relê", async () => {
    montar();
    await prontoParaUsar();
    banco.falhar = ehPaginaSeguinte;
    banco.demora = 5;
    verOFim(coluna("Proposta"));
    await waitFor(() => expect(situacao("Proposta")).toHaveTextContent("Não deu para carregar mais."));
    // Chega uma mudança ao vivo e a coluna relê; a releitura também falha.
    banco.falhar = () => true;
    await act(async () => {
      await cliente.invalidateQueries({ queryKey: ["deals", "org-1", "coluna", "e1"] });
    });
    expect(situacao("Proposta")).toHaveTextContent("Não deu para carregar mais.");
    const botao = within(coluna("Proposta")).getByRole("button", { name: "Tentar de novo" });
    await waitFor(() => expect(botao).not.toHaveAttribute("aria-disabled", "true"));
    banco.falhar = null;
    verOFim(coluna("Proposta"), false);
    const lidas = consultasDaColuna("e1").length;
    fireEvent.click(botao);
    await waitFor(() => expect(situacao("Proposta")).toHaveTextContent(""));
    // Releu a coluna (sem cursor), e não pediu a página seguinte.
    const novas = consultasDaColuna("e1").slice(lidas);
    expect(novas.length).toBeGreaterThan(0);
    expect(novas.every((c) => !ehPaginaSeguinte(c))).toBe(true);
  });

  it("pelo teclado: quando o 'Tentar de novo' dá certo e some, o foco vai para o primeiro cartão que chegou", async () => {
    montar();
    await prontoParaUsar();
    banco.falhar = ehPaginaSeguinte;
    banco.demora = 5;
    verOFim(coluna("Proposta"));
    await waitFor(() => expect(situacao("Proposta")).toHaveTextContent("Não deu para carregar mais."));
    banco.falhar = null;
    verOFim(coluna("Proposta"), false);
    const botao = within(coluna("Proposta")).getByRole("button", { name: "Tentar de novo" });
    botao.focus();
    fireEvent.click(botao);
    await waitFor(() => expect(cartoesDe("Proposta")).toHaveLength(40));
    await waitFor(() => expect(document.activeElement?.getAttribute("data-deal-id")).toBe(cartoesDe("Proposta")[20]));
  });

  it("erro na primeira página: avisa na região anunciada da coluna, e o 'Tentar de novo' lê de novo, girando", async () => {
    const daFechamento = (c: Consulta) => !ehTotais(c) && c.chamadas.some((x) => x[0] === "eq" && x[2] === "e2");
    banco.falhar = daFechamento;
    montar();
    await waitFor(() => expect(situacao("Fechamento")).toHaveTextContent("Não deu para carregar os negócios desta etapa."));
    // Uma tentativa a mais só, e não três (a pessoa esperaria uns 7 s pelo aviso).
    expect(consultasDaColuna("e2")).toHaveLength(2);
    // Os números do topo vêm de outra leitura e continuam.
    await waitFor(() => expect(quantos("Fechamento")).toBe("3"));
    banco.falhar = null;
    banco.segurar = daFechamento;
    const botao = within(coluna("Fechamento")).getByRole("button", { name: "Tentar de novo" });
    botao.focus();
    fireEvent.click(botao);
    // Enquanto lê, o botão fica na tela, girando, com o foco.
    await waitFor(() => expect(banco.seguradas).toHaveLength(1));
    expect(within(coluna("Fechamento")).getByRole("button", { name: "Tentar de novo" })).toBe(botao);
    expect(botao).toHaveAttribute("aria-busy", "true");
    expect(botao).toHaveFocus();
    banco.segurar = null;
    await act(async () => banco.seguradas.forEach((liberar) => liberar()));
    await waitFor(() => expect(cartoesDe("Fechamento")).toEqual(["f0", "f1", "f2"]));
    expect(within(coluna("Fechamento")).queryByText("Não deu para carregar os negócios desta etapa.")).toBeNull();
    expect(within(coluna("Fechamento")).queryByRole("button", { name: "Tentar de novo" })).toBeNull();
  });

  it("o 'Tentar de novo' da página seguinte fica na tela, girando e com o foco, enquanto busca", async () => {
    montar();
    await prontoParaUsar();
    banco.falhar = ehPaginaSeguinte;
    verOFim(coluna("Proposta"));
    await waitFor(() => expect(situacao("Proposta")).toHaveTextContent("Não deu para carregar mais."));
    banco.falhar = null;
    banco.segurar = ehPaginaSeguinte;
    verOFim(coluna("Proposta"), false);
    const botao = within(coluna("Proposta")).getByRole("button", { name: "Tentar de novo" });
    botao.focus();
    fireEvent.click(botao);
    await waitFor(() => expect(situacao("Proposta")).toHaveTextContent("Carregando mais"));
    expect(within(coluna("Proposta")).getByRole("button", { name: "Tentar de novo" })).toBe(botao);
    expect(botao).toHaveAttribute("aria-disabled", "true");
    expect(botao).toHaveFocus();
    banco.segurar = null;
    await act(async () => banco.seguradas.forEach((liberar) => liberar()));
    await waitFor(() => expect(cartoesDe("Proposta")).toHaveLength(40));
  });

  it("sem o observador no navegador, um botão 'Carregar mais'", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    montar();
    await prontoParaUsar();
    expect(within(coluna("Fechamento")).queryByRole("button", { name: "Carregar mais" })).toBeNull();
    fireEvent.click(within(coluna("Proposta")).getByRole("button", { name: "Carregar mais" }));
    await waitFor(() => expect(cartoesDe("Proposta")).toHaveLength(40));
  });

  it("o 'Carregar mais' fica na tela, girando e com o foco, enquanto busca; e espera a coluna que está relendo", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    montar();
    await prontoParaUsar();
    const botao = within(coluna("Proposta")).getByRole("button", { name: "Carregar mais" });
    // A coluna relendo (um aviso ao vivo): clicar agora cancelaria a releitura.
    banco.segurar = (c) => !ehTotais(c) && !ehPaginaSeguinte(c);
    await act(async () => {
      void cliente.invalidateQueries({ queryKey: ["deals", "org-1", "coluna", "e1"] });
    });
    await waitFor(() => expect(banco.seguradas).toHaveLength(1));
    expect(botao).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(botao);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(consultasDaColuna("e1").filter(ehPaginaSeguinte)).toHaveLength(0);
    banco.segurar = null;
    await act(async () => banco.seguradas.splice(0).forEach((liberar) => liberar()));
    await waitFor(() => expect(botao).not.toHaveAttribute("aria-disabled"));

    banco.segurar = ehPaginaSeguinte;
    botao.focus();
    fireEvent.click(botao);
    await waitFor(() => expect(situacao("Proposta")).toHaveTextContent("Carregando mais"));
    expect(within(coluna("Proposta")).getByRole("button", { name: "Carregar mais" })).toBe(botao);
    expect(botao).toHaveAttribute("aria-busy", "true");
    expect(botao).toHaveFocus();
    banco.segurar = null;
    await act(async () => banco.seguradas.splice(0).forEach((liberar) => liberar()));
    await waitFor(() => expect(cartoesDe("Proposta")).toHaveLength(40));
  });

  it("o leitor de tela ouve o que é o número do topo; a área que rola não é uma parada de Tab", async () => {
    montar();
    await prontoParaUsar();
    // O número sozinho fica igual (é o que a tela mostra); o texto escondido vem junto.
    expect(quantos("Proposta")).toBe("60");
    const topo = within(coluna("Proposta")).getByTestId("kanban-column-count").parentElement!;
    expect(topo).toHaveTextContent(/^Proposta60 negócios$/);
    banco.negocios = [negocio("f0", "e2", 0)];
    await act(async () => { await cliente.invalidateQueries({ queryKey: ["deals", "org-1", "totais"] }); });
    await waitFor(() => expect(quantos("Fechamento")).toBe("1"));
    expect(within(coluna("Fechamento")).getByTestId("kanban-column-count").parentElement).toHaveTextContent(
      /^Fechamento1 negócio$/,
    );
    const area = ObservadorFalso.todos.find((o) => o.alvos.some((a) => coluna("Proposta").contains(a)))!.opcoes.root;
    expect(area).toHaveAttribute("tabindex", "-1");
  });
});

describe("DealsKanban: os totais", () => {
  it("se não deu para somar, avisa acima do quadro, e o 'Tentar de novo' soma de novo", async () => {
    banco.falhar = ehTotais;
    montar();
    expect(await screen.findByText("Não deu para calcular os totais do funil.")).toBeInTheDocument();
    // Uma tentativa a mais só (o padrão seriam três, uns 7 s até o aviso).
    expect(banco.consultas.filter(ehTotais)).toHaveLength(2);
    expect(quantos("Proposta")).toBe("");
    banco.falhar = null;
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(quantos("Proposta")).toBe("60"));
    expect(screen.queryByText("Não deu para calcular os totais do funil.")).toBeNull();
  });

  it("ao soltar, cancela a leitura dos totais em andamento: ela não volta com a conta de antes", async () => {
    montar();
    await prontoParaUsar();
    // Uma leitura dos totais no meio (um aviso ao vivo), que ainda não viu o movimento.
    banco.segurar = ehTotais;
    await act(async () => {
      void cliente.invalidateQueries({ queryKey: ["deals", "org-1", "totais"] });
    });
    await waitFor(() => expect(banco.seguradas).toHaveLength(1));
    const responder = movimentoSegurado();
    await arrastar("f2", "Proposta");
    await waitFor(() => expect(quantos("Proposta")).toBe("61"));
    banco.segurar = null;
    await act(async () => banco.seguradas.forEach((liberar) => liberar()));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(quantos("Proposta")).toBe("61");
    expect(quantos("Fechamento")).toBe("2");
    await responder();
  });

  it("o vazio pelo filtro aparece com o filtro e nenhum negócio, acima do quadro", async () => {
    const aoLimpar = vi.fn();
    montar({ responsavel: "u9", filtrado: true, onLimparFiltros: aoLimpar });
    expect(await screen.findByRole("heading", { name: "Nenhum negócio com estes filtros" })).toBeInTheDocument();
    expect(screen.getAllByTestId("kanban-column")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(aoLimpar).toHaveBeenCalled();
  });

  it("sem filtro, nenhum negócio não mostra o vazio do filtro", async () => {
    banco.negocios = [];
    montar({ filtrado: false });
    await waitFor(() => expect(quantos("Proposta")).toBe("0"));
    expect(screen.queryByRole("heading", { name: "Nenhum negócio com estes filtros" })).toBeNull();
  });
});

describe("DealsKanban: arrastar", () => {
  it("o cartão vai para o topo da coluna de destino e os números mudam na hora", async () => {
    montar();
    await prontoParaUsar();
    const responder = movimentoSegurado();
    await arrastar("f2", "Proposta");

    // Antes de o servidor responder.
    expect(cartoesDe("Proposta")[0]).toBe("f2");
    expect(cartoesDe("Fechamento")).toEqual(["f0", "f1"]);
    await waitFor(() => expect(quantos("Proposta")).toBe("61"));
    expect(quanto("Proposta")).toMatch(/^R\$\s?700,00$/);
    expect(quantos("Fechamento")).toBe("2");
    expect(quanto("Fechamento")).toMatch(/^R\$\s?200,00$/);
    expect(movimento.mutateAsync).toHaveBeenCalledWith({ id: "f2", stageId: "e1", probability: 30, deEtapa: "e2" });
    // Onde o negócio está nos totais muda junto: o aviso ao vivo do próprio movimento chega
    // igual e não lê os totais de novo.
    const totais = cliente.getQueryData<TotaisDoFunil>(chaveDosTotais("org-1", ["e1", "e2", "e3"], null));
    expect(totais?.porId.get("f2")?.etapaId).toBe("e1");

    await responder();
    // Fica no topo até a tela ser aberta de novo, e sem aviso.
    expect(cartoesDe("Proposta")[0]).toBe("f2");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("arrastar o fixado de novo: sai da etapa onde ele está agora", async () => {
    montar();
    await prontoParaUsar();
    movimento.mutateAsync.mockResolvedValue(undefined);
    await arrastar("f2", "Proposta");
    await arrastar("f2", "Fechamento");
    expect(movimento.mutateAsync).toHaveBeenLastCalledWith({ id: "f2", stageId: "e2", probability: 80, deEtapa: "e1" });
    expect(cartoesDe("Fechamento")[0]).toBe("f2");
    expect(cartoesDe("Proposta")).not.toContain("f2");
  });

  it("na mesma coluna, nada", async () => {
    montar();
    await prontoParaUsar();
    await arrastar("f1", "Fechamento");
    expect(movimento.mutateAsync).not.toHaveBeenCalled();
    expect(cartoesDe("Fechamento")).toEqual(["f0", "f1", "f2"]);
  });

  it("erro do servidor: o cartão sai do topo e a pessoa é avisada", async () => {
    montar();
    await prontoParaUsar();
    const responder = movimentoSegurado();
    await arrastar("f2", "Proposta");
    expect(cartoesDe("Proposta")[0]).toBe("f2");

    await responder(new Error("sem permissão"));
    expect(cartoesDe("Proposta")).not.toContain("f2");
    expect(cartoesDe("Fechamento")).toContain("f2");
    expect(toast.error).toHaveBeenCalledWith("Não foi possível mover: sem permissão");
  });

  it("dois movimentos seguidos: o erro de cada um avisa", async () => {
    montar();
    await prontoParaUsar();
    const primeiro = movimentoSegurado();
    const segundo = movimentoSegurado();
    await arrastar("f2", "Proposta");
    await arrastar("f1", "Proposta");
    await primeiro(new Error("um"));
    await segundo(new Error("dois"));
    expect(toast.error).toHaveBeenCalledWith("Não foi possível mover: um");
    expect(toast.error).toHaveBeenCalledWith("Não foi possível mover: dois");
    expect(cartoesDe("Proposta")).not.toContain("f1");
    expect(cartoesDe("Proposta")).not.toContain("f2");
  });

  it("campos obrigatórios faltando: não move e explica o que falta", async () => {
    montar();
    await prontoParaUsar();
    await arrastar("f1", "Contrato");
    expect(movimento.mutateAsync).not.toHaveBeenCalled();
    const janela = screen.getByTestId("required-fields-dialog");
    expect(janela).toHaveTextContent('Campos obrigatórios para "Contrato"');
    expect(janela).toHaveTextContent("E-mail do contato");
    fireEvent.click(within(janela).getByRole("button", { name: "Entendi" }));
    await waitFor(() => expect(screen.queryByTestId("required-fields-dialog")).toBeNull());
    expect(cartoesDe("Contrato")).toEqual([]);
    expect(cartoesDe("Fechamento")).toEqual(["f0", "f1", "f2"]);
    expect(quantos("Contrato")).toBe("0");
  });

  it("chega ao vivo que o negócio foi apagado: o fixado sai", async () => {
    montar();
    await prontoParaUsar();
    movimento.mutateAsync.mockResolvedValue(undefined);
    await arrastar("f2", "Proposta");
    expect(cartoesDe("Proposta")[0]).toBe("f2");
    const linha = banco.negocios.find((d) => d.id === "f2")!;
    banco.negocios = banco.negocios.filter((d) => d.id !== "f2");
    act(() => banco.aoVivo!({ eventType: "DELETE", old: { ...linha, stage_id: "e1" }, new: {} }));
    expect(cartoesDe("Proposta")).not.toContain("f2");
  });

  it("o fixado apagado por outra pessoa (o DELETE não chega ao vivo) sai na leitura seguinte dos totais", async () => {
    montar();
    await prontoParaUsar();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    movimento.mutateAsync.mockImplementation(async ({ id, stageId }: { id: string; stageId: string }) => {
      banco.negocios.find((d) => d.id === id)!.stage_id = stageId;
    });
    await arrastar("f2", "Proposta");
    expect(cartoesDe("Proposta")[0]).toBe("f2");
    act(() => { vi.advanceTimersByTime(ESPERA_DOS_PENDENTES); });
    // Outra pessoa apagou o f2; a coluna não é lida de novo, mas os totais são.
    banco.negocios = banco.negocios.filter((d) => d.id !== "f2");
    await act(async () => { await cliente.invalidateQueries({ queryKey: ["deals", "org-1", "totais"] }); });
    await waitFor(() => expect(quantos("Proposta")).toBe("60"));
    expect(cartoesDe("Proposta")).not.toContain("f2");
  });

  it("o fixado ainda pendente fica, mesmo que a leitura dos totais seja de antes do movimento", async () => {
    montar();
    await prontoParaUsar();
    const responder = movimentoSegurado();
    await arrastar("f2", "Proposta");
    // A leitura vê o f2 ainda em Fechamento: o servidor não respondeu.
    await act(async () => { await cliente.invalidateQueries({ queryKey: ["deals", "org-1", "totais"] }); });
    await waitFor(() => expect(quantos("Fechamento")).toBe("3"));
    expect(cartoesDe("Proposta")[0]).toBe("f2");
    await responder();
  });

  it("ao soltar, a coluna de destino rola até o cartão (o topo dela)", async () => {
    montar();
    await prontoParaUsar();
    movimento.mutateAsync.mockResolvedValue(undefined);
    await arrastar("f2", "Proposta");
    await waitFor(() => expect(rolar).toHaveBeenCalledTimes(1));
    const alvo = within(coluna("Proposta")).getAllByTestId("deal-card")[0];
    expect(alvo.getAttribute("data-deal-id")).toBe("f2");
    expect(rolar.mock.contexts[0]).toBe(alvo);
    // Solto de novo na mesma coluna (depois de ir e voltar): rola de novo.
    await arrastar("f2", "Fechamento");
    await arrastar("f2", "Proposta");
    await waitFor(() => expect(rolar).toHaveBeenCalledTimes(3));
  });

  it("soltar não deixa o navegador abrir o que foi arrastado (o Firefox abre o texto)", async () => {
    montar();
    await prontoParaUsar();
    movimento.mutateAsync.mockResolvedValue(undefined);
    const cartao = screen.getAllByTestId("deal-card").find((c) => c.getAttribute("data-deal-id") === "f2")!;
    fireEvent.dragStart(cartao, transferencia());
    const soltura = createEvent.drop(coluna("Proposta"), transferencia());
    await act(async () => { fireEvent(coluna("Proposta"), soltura); });
    expect(soltura.defaultPrevented).toBe(true);
  });

  it("chega ao vivo um passo anterior do próprio movimento: o fixado fica", async () => {
    montar();
    await prontoParaUsar();
    const responder = movimentoSegurado();
    await arrastar("f2", "Proposta");
    // Outra aba (ou um movimento antigo) diz que ele está em Fechamento enquanto este ainda não respondeu.
    act(() =>
      banco.aoVivo!({
        eventType: "UPDATE",
        old: { id: "f2", stage_id: "e1", status: "open", value: 100, owner_id: "u1" },
        new: { id: "f2", stage_id: "e2", status: "open", value: 100, owner_id: "u1" },
      }),
    );
    expect(cartoesDe("Proposta")[0]).toBe("f2");
    await responder();
  });

  it("o passo anterior que chega depois da resposta: o negócio segue pendente por um tempo, depois não", async () => {
    montar();
    await prontoParaUsar();
    // O relógio anda sozinho (as leituras seguem), e a espera dos pendentes pode ser pulada.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    movimento.mutateAsync.mockResolvedValue(undefined);
    await arrastar("f2", "Proposta");
    await arrastar("f2", "Fechamento");
    await arrastar("f2", "Proposta");
    expect(cartoesDe("Proposta")[0]).toBe("f2");
    // O servidor já respondeu os três; o aviso do segundo passo (Fechamento) chega agora.
    const passoVelho = {
      eventType: "UPDATE",
      old: { id: "f2", stage_id: "e1", status: "open", value: 100, owner_id: "u1" },
      new: { id: "f2", stage_id: "e2", status: "open", value: 100, owner_id: "u1" },
    };
    act(() => banco.aoVivo!(passoVelho));
    expect(cartoesDe("Proposta")[0]).toBe("f2");

    // Passada a espera, um aviso de outra etapa é de verdade: o fixado sai.
    act(() => { vi.advanceTimersByTime(ESPERA_DOS_PENDENTES); });
    act(() => banco.aoVivo!(passoVelho));
    expect(cartoesDe("Proposta")).not.toContain("f2");
  });

  it("trocar o responsável solta os fixados", async () => {
    const { trocar } = montar();
    await prontoParaUsar();
    movimento.mutateAsync.mockImplementation(async ({ id, stageId }: { id: string; stageId: string }) => {
      banco.negocios.find((d) => d.id === id)!.stage_id = stageId;
    });
    await arrastar("f2", "Proposta");
    expect(cartoesDe("Proposta")[0]).toBe("f2");

    trocar({ responsavel: "u1" });
    // O f2 é de u1, mas é o mais antigo: lido do servidor, ele não vem em cima.
    await waitFor(() => expect(cartoesDe("Proposta")[0]).toBe("p01"));
    expect(cartoesDe("Proposta").slice(0, 3)).toEqual(["p01", "p03", "p05"]);
    expect(cartoesDe("Proposta")).not.toContain("f2");
  });

  it("trocar o funil solta os fixados", async () => {
    const { trocar } = montar();
    await prontoParaUsar();
    movimento.mutateAsync.mockResolvedValue(undefined);
    await arrastar("f2", "Proposta");
    trocar({ pipelineId: "p2" });
    expect(cartoesDe("Proposta")).not.toContain("f2");
  });
});

describe("DealsKanban: ao vivo", () => {
  it("com o filtro de responsável, o negócio de outra pessoa não lê os totais de novo; o de quem está no filtro lê", async () => {
    montar({ responsavel: "u1" });
    await waitFor(() => expect(quantos("Proposta")).toBe("30"));
    vi.useFakeTimers();
    const somas = () => banco.consultas.filter(ehTotais).length;
    const antes = somas();
    act(() => banco.aoVivo!({ eventType: "INSERT", old: {}, new: negocio("n1", "e1", -1, { owner_id: "u2" }) }));
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(somas()).toBe(antes);
    act(() => banco.aoVivo!({ eventType: "INSERT", old: {}, new: negocio("n2", "e1", -2, { owner_id: "u1" }) }));
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(somas()).toBeGreaterThan(antes);
  });

  it("outra pessoa move um negócio (a linha de antes chega só com o id): a coluna de onde ele saiu também lê de novo", async () => {
    montar();
    await prontoParaUsar();
    vi.useFakeTimers();
    const lidasDe = (etapa: string) => consultasDaColuna(etapa).length;
    const antes = lidasDe("e2");
    const linha = banco.negocios.find((d) => d.id === "f0")!;
    linha.stage_id = "e1";
    act(() => banco.aoVivo!({ eventType: "UPDATE", old: { id: "f0" }, new: { ...linha } }));
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(lidasDe("e2")).toBeGreaterThan(antes);
  });
});

describe("DealsKanban: o destaque", () => {
  it("a coluna rola até o cartão salvo uma vez; o mesmo de novo (passando pelo null) rola outra vez", async () => {
    const { trocar } = montar();
    await prontoParaUsar();
    expect(rolar).not.toHaveBeenCalled();
    trocar({ destaque: "p15" });
    await waitFor(() => expect(rolar).toHaveBeenCalledTimes(1));
    const alvo = within(coluna("Proposta")).getAllByTestId("deal-card").find((c) => c.getAttribute("data-deal-id") === "p15")!;
    expect(rolar.mock.contexts[0]).toBe(alvo);
    expect(alvo.className).toMatch(/destaque/);

    // Outro render com o mesmo destaque não rola de novo.
    trocar({ destaque: "p15", filtrado: true });
    expect(rolar).toHaveBeenCalledTimes(1);

    trocar({ destaque: null });
    trocar({ destaque: "p15" });
    await waitFor(() => expect(rolar).toHaveBeenCalledTimes(2));
  });

  it("o destaque que ainda não chegou à coluna rola quando ele chega", async () => {
    banco.segurar = (c) => !ehTotais(c);
    montar({ destaque: "f1" });
    await waitFor(() => expect(banco.seguradas.length).toBeGreaterThan(0));
    expect(rolar).not.toHaveBeenCalled();
    banco.segurar = null;
    await act(async () => banco.seguradas.forEach((liberar) => liberar()));
    await waitFor(() => expect(rolar).toHaveBeenCalledTimes(1));
    expect((rolar.mock.contexts[0] as Element).getAttribute("data-deal-id")).toBe("f1");
  });
});

describe("DealsKanban: carregando o funil", () => {
  it("o esqueleto tem a forma da coluna (topo, total, cartões) e o aviso é anunciado", () => {
    etapas.carregando = true;
    montar();
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent("Carregando o funil");
    // Sem aria-busy em volta: com ele, o aviso de dentro não seria anunciado.
    expect(aviso.closest('[aria-busy="true"]')).toBeNull();
    const colunas = screen.getAllByTestId("kanban-column-esqueleto");
    expect(colunas).toHaveLength(4);
    const [primeira] = colunas;
    const classes = Array.from(primeira.children).map((filho) => filho.className);
    expect(classes).toHaveLength(3);
    expect(classes[0]).toMatch(/topo/);
    expect(classes[1]).toMatch(/total/);
    expect(classes[2]).toMatch(/rolagem/);
    expect(primeira.querySelectorAll('[data-forma="bloco"][data-raio="card"]')).toHaveLength(3);
  });
});

describe("DealsKanban: o CSS das colunas", () => {
  const css = readFileSync(resolve(__dirname, "DealsKanban.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const regra = (seletor: string, de = css) => {
    const achado = new RegExp(`(^|\\n)${seletor.replace(".", "\\.")} \\{([^}]*)\\}`).exec(de);
    if (!achado) throw new Error(`sem a regra ${seletor}`);
    return achado[2];
  };

  it("a área que rola: folga do anel de foco, espaço da barra guardado e a página livre no celular", () => {
    const rolagem = regra(".rolagem");
    expect(rolagem).toMatch(/padding: var\(--via-esp-1\) var\(--via-esp-1\) var\(--via-esp-2\);/);
    expect(rolagem).toMatch(/scrollbar-gutter: stable;/);
    // Fora do computador, nada prende a rolagem: o gesto de lado troca de coluna.
    expect(rolagem).not.toMatch(/overscroll-behavior/);
    const computador = css.slice(css.indexOf("@media (min-width: 900px)"));
    expect(computador).toMatch(/\.rolagem \{\s*overscroll-behavior-y: contain;\s*\}/);
  });

  it("os espaços do fim da coluna vêm dos tokens, sem px solto", () => {
    for (const seletor of [".rolagem", ".situacao", ".mais"]) expect(regra(seletor)).not.toMatch(/\d+px/);
    expect(css).toMatch(/\.situacao:not\(:empty\) \{\s*padding-top: var\(--via-esp-3\);/);
  });
});

describe("DealsKanban: a altura", () => {
  it("o quadro guarda a altura medida, no mesmo elemento enquanto carrega e depois", async () => {
    etapas.carregando = true;
    const { trocar } = montar();
    const carregando = screen.getByText("Carregando o funil").closest("[data-via-mask]") as HTMLElement;
    expect(carregando.style.getPropertyValue("--altura-do-quadro")).toMatch(/^\d+px$/);
    etapas.carregando = false;
    trocar({});
    await prontoParaUsar();
    expect(coluna("Proposta").closest("[data-via-mask]")).toBe(carregando);
  });
});

describe("DealsKanban: a telemetria", () => {
  it("o quadro é mascarado (os cartões têm nome de gente)", async () => {
    montar();
    await prontoParaUsar();
    expect(coluna("Proposta").closest("[data-via-mask]")).not.toBeNull();
  });
});
