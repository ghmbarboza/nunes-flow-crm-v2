import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { linhaPrincipal, type SeuDia, type TipoDeLinha } from "@/lib/assistente/seuDia";
import {
  LIMITE_DE_TAREFAS, NEGOCIOS_POR_LOTE, TETO_DE_LOTES, VALIDADE_DA_META_MS, VALIDADE_DO_SEU_DIA_MS, chaveDoSeuDia, useSeuDia,
} from "./useSeuDia";

type Passo = [string, ...unknown[]];
type Linha = Record<string, unknown>;
/** Um pedido: a tabela, os passos gravados e as linhas que o banco devolveu. */
type Pedido = { tabela: string; passos: Passo[]; devolvidas?: Linha[] };

/*
 * O Supabase simulado: cada `from` vira um pedido com os passos gravados, e a
 * resposta sai das tabelas do teste com os filtros de primeiro nível aplicados
 * (eq, neq, in, gte, lte, is, or, not), a ordem e a faixa. Filtro e ordem de
 * tabela embutida ("conversation_messages.sent_at") ficam só gravados. O head
 * com count conta as linhas que passam; o da IA de ontem (com !inner) devolve
 * banco.iaOntem.
 */
const { banco, sessao, responder } = vi.hoisted(() => {
  const banco = {
    tabelas: {} as Record<string, Linha[]>,
    iaOntem: 0,
    /** Pedido que falha. */
    falha: null as null | ((p: Pedido) => boolean),
    /** Segura a resposta de um pedido até o teste liberar. */
    segura: null as null | ((p: Pedido) => Promise<void> | null),
    pedidos: [] as Pedido[],
  };
  const sessao = { valor: null as unknown };

  const ehInstante = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v);
  const comparar = (a: unknown, b: unknown): number => {
    if (ehInstante(a) && ehInstante(b)) return Date.parse(a) - Date.parse(b);
    if (typeof a === "number" || typeof b === "number") return Number(a) - Number(b);
    return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  };
  const doTexto = (t: string): unknown => (t === "null" ? null : t === "true" ? true : t === "false" ? false : t);
  // A lista do `in`: um array (o .in) ou o texto "(a,b)" (dentro do .or e do .not).
  const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : String(v).replace(/^\(|\)$/g, "").split(",").map(doTexto));
  // As partes de um .or: as vírgulas de dentro de "in.(a,b)" não separam.
  const partesDoOu = (texto: string): string[] => {
    const partes: string[] = [];
    let nivel = 0;
    let atual = "";
    for (const c of texto) {
      if (c === "(") nivel += 1;
      if (c === ")") nivel -= 1;
      if (c === "," && nivel === 0) {
        partes.push(atual);
        atual = "";
      } else atual += c;
    }
    return [...partes, atual];
  };
  // Como o SQL: comparação com nulo não passa.
  const confere = (linha: Linha, coluna: string, op: string, valor: unknown): boolean => {
    const atual = linha[coluna] ?? null;
    switch (op) {
      case "eq": return atual !== null && atual === valor;
      case "neq": return atual !== null && atual !== valor;
      case "gt": return atual !== null && comparar(atual, valor) > 0;
      case "gte": return atual !== null && comparar(atual, valor) >= 0;
      case "lt": return atual !== null && comparar(atual, valor) < 0;
      case "lte": return atual !== null && comparar(atual, valor) <= 0;
      case "is": return atual === valor;
      case "in": return atual !== null && lista(valor).includes(atual);
      default: throw new Error(`Filtro sem simulação: ${op}`);
    }
  };
  const passa = (linha: Linha, pedido: Pedido): boolean => pedido.passos.every(([metodo, ...args]) => {
    if (["select", "order", "limit", "range"].includes(metodo)) return true;
    if (metodo === "or") {
      if ((args[1] as { referencedTable?: string } | undefined)?.referencedTable) return true;
      return partesDoOu(String(args[0])).some((parte) => {
        const [coluna, op, ...resto] = parte.split(".");
        return confere(linha, coluna, op, doTexto(resto.join(".")));
      });
    }
    const coluna = String(args[0]);
    // Filtro da tabela embutida: fica só gravado.
    if (coluna.includes(".")) return true;
    if (metodo === "not") return !confere(linha, coluna, String(args[1]), args[2]);
    return confere(linha, coluna, metodo, args[1]);
  });
  const ordenar = (linhas: Linha[], pedido: Pedido): Linha[] => {
    const ordens = pedido.passos
      .filter((p) => p[0] === "order" && !(p[2] as { referencedTable?: string } | undefined)?.referencedTable)
      .map((p) => {
        const o = (p[2] ?? {}) as { ascending?: boolean; nullsFirst?: boolean };
        return { coluna: String(p[1]), asc: o.ascending !== false, nullsFirst: o.nullsFirst ?? o.ascending === false };
      });
    return [...linhas].sort((a, b) => {
      for (const o of ordens) {
        const va = a[o.coluna] ?? null;
        const vb = b[o.coluna] ?? null;
        if (va === vb) continue;
        if (va === null) return o.nullsFirst ? -1 : 1;
        if (vb === null) return o.nullsFirst ? 1 : -1;
        const c = comparar(va, vb);
        if (c !== 0) return o.asc ? c : -c;
      }
      return 0;
    });
  };
  const cortar = (linhas: Linha[], pedido: Pedido): Linha[] => {
    const faixa = pedido.passos.find((p) => p[0] === "range");
    if (faixa) return linhas.slice(Number(faixa[1]), Number(faixa[2]) + 1);
    const limite = pedido.passos.find((p) => p[0] === "limit" && !(p[2] as { referencedTable?: string } | undefined)?.referencedTable);
    return limite ? linhas.slice(0, Number(limite[1])) : linhas;
  };

  async function responder(pedido: Pedido) {
    const espera = banco.segura?.(pedido);
    if (espera) await espera;
    if (banco.falha?.(pedido)) return { data: null, count: null, error: { message: `Falhou: ${pedido.tabela}` } };
    const select = pedido.passos.find((p) => p[0] === "select");
    const filtradas = (banco.tabelas[pedido.tabela] ?? []).filter((l) => passa(l, pedido));
    if ((select?.[2] as { head?: boolean } | undefined)?.head) {
      return { data: null, count: String(select?.[1]).includes("!inner") ? banco.iaOntem : filtradas.length, error: null };
    }
    const linhas = cortar(ordenar(filtradas, pedido), pedido);
    pedido.devolvidas = linhas;
    return { data: linhas.map((l) => ({ ...l })), count: null, error: null };
  }

  return { banco, sessao, responder };
});

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => sessao.valor }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(tabela: string) {
      const pedido: Pedido = { tabela, passos: [] };
      banco.pedidos.push(pedido);
      const elo: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => responder(pedido).then(ok, falha),
      };
      for (const metodo of ["select", "eq", "neq", "gt", "gte", "lt", "lte", "is", "in", "or", "not", "order", "limit", "range"]) {
        elo[metodo] = (...args: unknown[]) => {
          pedido.passos.push([metodo, ...args]);
          return elo;
        };
      }
      return elo;
    },
  },
}));

const EU = "u-eu";
const OUTRA = "u-outra";
const ORG = "org-1";
/** 20/11/2026, 10h de Brasília. */
const AGORA = new Date("2026-11-20T13:00:00Z");
/** 20/11/2026, 22h30 de Brasília: em UTC já é dia 21. */
const NOITE = new Date("2026-11-21T01:30:00Z");
/** 7 dias antes de AGORA: o corte dos parados. */
const CORTE = "2026-11-13T13:00:00.000Z";
const HORA = 3_600_000;
const DIA = 24 * HORA;
const MINUTO = 60_000;
const antes = (ms: number) => new Date(AGORA.getTime() - ms).toISOString();

/* ---------- sessão ---------- */

function logar(o: { admin?: boolean; resolvido?: boolean; aprovado?: boolean; logado?: boolean } = {}) {
  const { admin = false, resolvido = true, aprovado = true, logado = true } = o;
  sessao.valor = logado
    ? {
      user: { id: EU },
      profile: { id: EU, org_id: ORG, full_name: "Ana Paula Souza", is_approved: aprovado },
      profileSettled: resolvido,
      isApproved: aprovado,
      isAdmin: admin,
    }
    : { user: null, profile: null, profileSettled: false, isApproved: false, isAdmin: false };
}

/* ---------- linhas das tabelas ---------- */

/** Conversa com a equipe, minha, com o cliente esperando (não lida). */
const conversa = (c: Linha = {}): Linha => ({
  id: "c-minha", org_id: ORG, status: "human_takeover", assigned_to: EU, is_demo: false, unread_count: 1,
  first_response_at: antes(DIA), last_message_at: antes(HORA / 2), created_at: antes(3 * DIA),
  channel_contact_name: "Mari", contact_id: "ct1", deal_id: null, contato: { first_name: "Maria", last_name: "Silva" },
  channel: "whatsapp", provider: "evolution", ...c,
});
/**
 * Conversa de um negócio, quieta há 10 dias e com a IA (não entra na linha 1).
 * Ligada pelo deal_id ou só pelo contato.
 */
const conversaDoNegocio = (c: Linha = {}): Linha => ({
  id: "cv1", org_id: ORG, status: "ai_active", assigned_to: null, is_demo: false, unread_count: 0,
  first_response_at: antes(20 * DIA), last_message_at: antes(10 * DIA), created_at: antes(20 * DIA),
  channel_contact_name: null, contact_id: null, deal_id: "n1", channel: "whatsapp", provider: "evolution", ...c,
});
/** Reunião minha, hoje às 14h30 de Brasília. */
const reuniao = (c: Linha = {}): Linha => ({
  id: "r1", org_id: ORG, title: "Demo Acme", starts_at: "2026-11-20T17:30:00Z", ends_at: "2026-11-20T18:00:00Z",
  status: "scheduled", owner_id: EU, contact_id: null, deal_id: null, contato: null, ...c,
});
/** Tarefa minha para hoje, ao meio-dia de Brasília. */
const tarefa = (c: Linha = {}): Linha => ({
  id: "t1", org_id: ORG, title: "Ligar para o João", type: "task", due_date: "2026-11-20T15:00:00.000Z",
  completed_at: null, user_id: EU, is_demo: false, deal_id: null, contact_id: null, created_at: antes(2 * DIA), ...c,
});
/** Atividade de 1 hora atrás num negócio: é movimento. */
const atividade = (dealId: string, c: Linha = {}): Linha => ({
  id: `a-${dealId}`, org_id: ORG, title: "Nota", type: "note", due_date: null, completed_at: null, user_id: EU,
  is_demo: false, deal_id: dealId, contact_id: null, created_at: antes(HORA), ...c,
});
/** Negócio meu, aberto há 10 dias, em real. A conversa dele fica na tabela de conversas. */
const negocio = (c: Linha = {}): Linha => ({
  id: "n1", org_id: ORG, title: "Plano anual", value: 12000, currency: "BRL", status: "open", created_at: antes(10 * DIA),
  closed_at: null, owner_id: EU, is_demo: false, contact_id: null, stage_id: "e1",
  etapa: { name: "Proposta", pipeline_id: "f1" }, contato: null, ...c,
});
/** Meta mensal de receita da empresa, de novembro. */
const metaDaEmpresa = (c: Linha = {}): Linha => ({
  id: "m-empresa", org_id: ORG, name: null, goal_type: "revenue", assign_type: "team", user_id: null, team_id: null,
  target_value: 50000, period_kind: "mes", period_start: "2026-11-01", period_end: "2026-11-30", filters: {},
  is_demo: false, created_at: "2026-11-01T12:00:00Z", ...c,
});
const metaMinha = () => metaDaEmpresa({ id: "m-eu", assign_type: "individual", user_id: EU });

/** n negócios, do maior valor para o menor: o da posição i tem id "n<i>" (com 3 dígitos). */
const porValor = (n: number) =>
  Array.from({ length: n }, (_, i) => negocio({ id: `n${String(i).padStart(3, "0")}`, title: `Negócio ${i}`, value: (n - i) * 1000 }));

/** Os negócios, com movimento (uma nota recente) em todos menos nas posições paradas. */
function comParados(negocios: Linha[], paradas: number[]) {
  banco.tabelas.deals = negocios;
  banco.tabelas.activities = negocios.filter((_, i) => !paradas.includes(i)).map((n) => atividade(String(n.id)));
}

/** Um dia com tudo: 1 conversa esperando, 1 reunião, 1 tarefa e 1 negócio parado com conversa. */
function diaCheio() {
  banco.tabelas.conversations = [conversa(), conversaDoNegocio()];
  banco.tabelas.appointments = [reuniao()];
  banco.tabelas.activities = [tarefa()];
  banco.tabelas.deals = [negocio()];
}

/* ---------- os pedidos ---------- */

const colunas = (p: Pedido) => String(p.passos.find((x) => x[0] === "select")?.[1] ?? "");
const soConta = (p: Pedido) => !!(p.passos.find((x) => x[0] === "select")?.[2] as { head?: boolean } | undefined)?.head;
const CONSULTAS = {
  conversas: (p: Pedido) => p.tabela === "conversations" && colunas(p).includes("unread_count"),
  reunioes: (p: Pedido) => p.tabela === "appointments",
  tarefas: (p: Pedido) => p.tabela === "activities" && colunas(p).includes("title"),
  parados: (p: Pedido) => p.tabela === "deals",
  atividadesDoLote: (p: Pedido) => p.tabela === "activities" && colunas(p) === "deal_id",
  conversasDoLote: (p: Pedido) => p.tabela === "conversations" && colunas(p) === "id, deal_id, contact_id, channel, provider, status, last_message_at",
  followups: (p: Pedido) => p.tabela === "followup_executions",
  iaOntem: (p: Pedido) => p.tabela === "conversations" && colunas(p).includes("!inner"),
  esperamOutros: (p: Pedido) => p.tabela === "conversations" && colunas(p) === "id" && soConta(p),
  metas: (p: Pedido) => p.tabela === "sales_goals",
};
const pedidos = (consulta: keyof typeof CONSULTAS) => banco.pedidos.filter(CONSULTAS[consulta]);
const faixa = (p: Pedido) => p.passos.find((x) => x[0] === "range")?.slice(1);
const idsDoIn = (p: Pedido) => p.passos.find((x) => x[0] === "in")?.[2];
const ous = (p: Pedido) => p.passos.filter((x) => x[0] === "or").map((x) => x[1]);
/** As ordens da tabela principal: [coluna, crescente]. */
const ordens = (p: Pedido) => p.passos
  .filter((x) => x[0] === "order" && !(x[2] as { referencedTable?: string } | undefined)?.referencedTable)
  .map((x) => [x[1], (x[2] as { ascending?: boolean } | undefined)?.ascending !== false]);

/* ---------- o resumo ---------- */

const linha = (dia: SeuDia | null, tipo: TipoDeLinha) => dia?.linhas.find((l) => l.tipo === tipo);
const ids = (dia: SeuDia | null, tipo: TipoDeLinha) => linha(dia, tipo)?.itens.map((i) => i.id) ?? [];
const titulos = (dia: SeuDia | null, tipo: TipoDeLinha) => linha(dia, tipo)?.itens.map((i) => i.titulo) ?? [];
const acoesDe = (dia: SeuDia | null, tipo: TipoDeLinha, id: string) => linha(dia, tipo)?.itens.find((i) => i.id === id)?.acoes ?? [];

/* ---------- montar ---------- */

// Os padrões do App.tsx: o hook precisa dizer a própria validade e a releitura.
const COMO_NO_APP = { staleTime: Infinity, refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false } as const;

function usar(aberto = false, cliente?: QueryClient) {
  const queryClient = cliente ?? new QueryClient({ defaultOptions: { queries: { ...COMO_NO_APP, retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  const historico: ReturnType<typeof useSeuDia>[] = [];
  const r = renderHook(({ aberto: a }: { aberto: boolean }) => {
    const valor = useSeuDia({ painelAberto: a });
    historico.push(valor);
    return valor;
  }, { wrapper, initialProps: { aberto } });
  return { ...r, queryClient, historico };
}

type Resultado = { current: ReturnType<typeof useSeuDia> };
const carregado = (result: Resultado) => waitFor(() => expect(result.current.seuDia).not.toBeNull());
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
function portao() {
  let abrir = () => {};
  const aberto = new Promise<void>((r) => { abrir = r; });
  return { aberto, abrir: () => abrir() };
}
/** As consultas do hook no cache, pelo nome que vem depois do dia ("numero", "ia-ontem" ou "esperam-outros"). */
const consultaDo = (queryClient: QueryClient, nome: string) =>
  queryClient.getQueryCache().findAll({ queryKey: chaveDoSeuDia(EU) }).find((q) => q.queryKey[3] === nome);
const voltarParaAba = () => act(() => {
  focusManager.setFocused(false);
  focusManager.setFocused(true);
});

beforeEach(() => {
  // Só a data é falsa: o waitFor e o React Query seguem no relógio de verdade.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  banco.tabelas = {};
  banco.iaOntem = 0;
  banco.falha = null;
  banco.segura = null;
  banco.pedidos = [];
  logar();
});

afterEach(() => {
  vi.useRealTimers();
  focusManager.setFocused(undefined);
});

describe("useSeuDia: quando liga", () => {
  it("não lê nada antes do perfil e do papel resolvidos, e fica carregando", async () => {
    diaCheio();
    banco.tabelas.sales_goals = [metaDaEmpresa()];
    logar({ admin: true, resolvido: false });
    const { result, rerender } = usar(true);
    await esperar();
    expect(banco.pedidos).toEqual([]);
    expect(result.current).toEqual({ seuDia: null, carregando: true, erro: null });

    logar({ admin: true });
    rerender({ aberto: true });
    await carregado(result);
    expect(pedidos("conversas")).toHaveLength(1);
    expect(result.current.carregando).toBe(false);
  });

  it.each([
    ["sem login", { logado: false }],
    ["sem aprovação", { aprovado: false }],
  ] as const)("%s: não lê nada e não fica carregando", async (_, o) => {
    diaCheio();
    logar({ admin: true, ...o });
    const { result } = usar(true);
    await esperar();
    expect(banco.pedidos).toEqual([]);
    expect(result.current).toEqual({ seuDia: null, carregando: false, erro: null });
  });

  it("monta o resumo com o papel e o primeiro nome do perfil", async () => {
    banco.tabelas.conversations = [conversa(), conversa({ id: "c-outra", assigned_to: OUTRA })];
    const membro = usar();
    await carregado(membro.result);
    expect(membro.result.current.seuDia).toMatchObject({ dia: "2026-11-20", saudacao: "Bom dia, Ana. Hoje:", pendentes: 1 });
    expect(linha(membro.result.current.seuDia, "operacao")).toBeUndefined();

    logar({ admin: true });
    const admin = usar(true);
    await waitFor(() => expect(titulos(admin.result.current.seuDia, "operacao")).toEqual(["1 conversa espera outra pessoa da equipe"]));
    expect(admin.result.current.seuDia?.pendentes).toBe(1);
  });
});

describe("useSeuDia: de quem é", () => {
  it("membro: conversas e reuniões só as dele; tarefas e negócios, do usuário", async () => {
    diaCheio();
    const { result } = usar();
    await carregado(result);
    expect(pedidos("conversas")[0].passos).toContainEqual(["eq", "assigned_to", EU]);
    expect(pedidos("reunioes")[0].passos).toContainEqual(["eq", "owner_id", EU]);
    expect(pedidos("tarefas")[0].passos).toContainEqual(["eq", "user_id", EU]);
    expect(pedidos("parados")[0].passos).toContainEqual(["eq", "owner_id", EU]);
  });

  it("administrador: conversas e reuniões as dele e as sem dono, não as dos outros; tarefas e negócios, do usuário", async () => {
    diaCheio();
    banco.tabelas.conversations = [
      conversa(), conversa({ id: "c-outra", assigned_to: OUTRA }), conversa({ id: "c-sem-dono", assigned_to: null }), conversaDoNegocio(),
    ];
    banco.tabelas.appointments = [reuniao(), reuniao({ id: "r-outra", owner_id: OUTRA }), reuniao({ id: "r-sem-dono", owner_id: null })];
    logar({ admin: true });
    const { result } = usar();
    await carregado(result);
    expect(ous(pedidos("conversas")[0])).toContain(`assigned_to.eq.${EU},assigned_to.is.null`);
    expect(pedidos("conversas")[0].passos.some((p) => p[0] === "eq" && p[1] === "assigned_to")).toBe(false);
    expect(ous(pedidos("reunioes")[0])).toEqual([`owner_id.eq.${EU},owner_id.is.null`]);
    expect(pedidos("reunioes")[0].passos.some((p) => p[0] === "eq" && p[1] === "owner_id")).toBe(false);
    expect(pedidos("tarefas")[0].passos).toContainEqual(["eq", "user_id", EU]);
    expect(pedidos("parados")[0].passos).toContainEqual(["eq", "owner_id", EU]);
    // A conversa da outra pessoa nem chega ao navegador.
    expect(pedidos("conversas")[0].devolvidas?.map((c) => c.id).sort()).toEqual(["c-minha", "c-sem-dono"]);
    expect(ids(result.current.seuDia, "esperando").sort()).toEqual(["c-minha", "c-sem-dono"]);
    expect(ids(result.current.seuDia, "reunioes").sort()).toEqual(["r-sem-dono", "r1"]);
  });

  it("toda leitura é da organização da pessoa", async () => {
    diaCheio();
    banco.tabelas.sales_goals = [metaDaEmpresa()];
    logar({ admin: true });
    const { result } = usar(true);
    await carregado(result);
    await waitFor(() => expect(pedidos("iaOntem")).toHaveLength(1));
    await waitFor(() => expect(pedidos("esperamOutros")).toHaveLength(1));
    await waitFor(() => expect(pedidos("followups")).toHaveLength(1));
    for (const p of banco.pedidos) expect(p.passos).toContainEqual(["eq", "org_id", ORG]);
  });

  it("conversas: com a equipe, fora da demonstração, e só as que esperam pela regra da caixa", async () => {
    banco.tabelas.conversations = [
      conversa({ id: "sem-resposta", unread_count: 0, first_response_at: null }),
      conversa({ id: "nao-lida", unread_count: 2 }),
      conversa({ id: "respondida", unread_count: 0 }),
    ];
    const { result } = usar();
    await carregado(result);
    expect(pedidos("conversas")[0].passos).toEqual(expect.arrayContaining([
      ["eq", "status", "human_takeover"],
      ["eq", "is_demo", false],
      ["or", "unread_count.gt.0,first_response_at.is.null"],
    ]));
    expect(ids(result.current.seuDia, "esperando").sort()).toEqual(["nao-lida", "sem-resposta"]);
  });

  it("administrador: as conversas vêm em páginas de 1.000, por id; a lista mostra 5 e o número conta todas", async () => {
    banco.tabelas.conversations = [
      ...Array.from({ length: 2500 }, (_, i) => conversa({ id: `c${String(i).padStart(4, "0")}`, assigned_to: null })),
      // As dos outros não vêm nas páginas.
      ...Array.from({ length: 30 }, (_, i) => conversa({ id: `o${i}`, assigned_to: OUTRA })),
    ];
    logar({ admin: true });
    const { result } = usar();
    await carregado(result);
    const paginas = pedidos("conversas");
    expect(paginas.map(faixa)).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    for (const p of paginas) expect(p.passos).toContainEqual(["order", "id"]);
    expect(paginas.flatMap((p) => p.devolvidas ?? []).every((c) => c.assigned_to === null)).toBe(true);
    expect(ids(result.current.seuDia, "esperando")).toHaveLength(5);
    expect(linha(result.current.seuDia, "esperando")?.total).toBe(2500);
    expect(result.current.seuDia?.pendentes).toBe(2500);
    expect(linhaPrincipal(result.current.seuDia!)).toBe("2.500 clientes esperando você.");
  });
});

describe("useSeuDia: o dia de Brasília", () => {
  it("às 22h30 de Brasília (já dia 21 em UTC), reuniões, tarefas e a chave são do dia 20", async () => {
    vi.setSystemTime(NOITE);
    banco.tabelas.appointments = [
      // 23h do dia 20 em Brasília: 02h do dia 21 em UTC.
      reuniao({ id: "r-23h", starts_at: "2026-11-21T02:00:00Z", ends_at: "2026-11-21T02:30:00Z" }),
      // 10h do dia 21.
      reuniao({ id: "r-amanha", starts_at: "2026-11-21T13:00:00Z", ends_at: "2026-11-21T14:00:00Z" }),
    ];
    const { result, queryClient } = usar();
    await carregado(result);
    expect(pedidos("reunioes")[0].passos).toEqual(expect.arrayContaining([
      ["gte", "starts_at", "2026-11-20T03:00:00.000Z"],
      ["lte", "starts_at", "2026-11-21T02:59:59.999Z"],
    ]));
    expect(pedidos("tarefas")[0].passos).toContainEqual(["lte", "due_date", "2026-11-21T02:59:59.999Z"]);
    expect(result.current.seuDia?.dia).toBe("2026-11-20");
    expect(ids(result.current.seuDia, "reunioes")).toEqual(["r-23h"]);
    expect(consultaDo(queryClient, "numero")?.queryKey[2]).toBe("2026-11-20");
  });

  it("às 22h30 de Brasília, a IA de ontem é a do dia 19", async () => {
    vi.setSystemTime(NOITE);
    banco.iaOntem = 3;
    logar({ admin: true });
    const { result } = usar(true);
    await waitFor(() => expect(titulos(result.current.seuDia, "operacao")).toEqual(["Ontem a IA atendeu 3 conversas"]));
    expect(pedidos("iaOntem")[0].passos).toEqual(expect.arrayContaining([
      ["gte", "last_message_at", "2026-11-19T03:00:00.000Z"],
      ["gte", "conversation_messages.sent_at", "2026-11-19T03:00:00.000Z"],
      ["lte", "conversation_messages.sent_at", "2026-11-20T02:59:59.999Z"],
    ]));
  });

  it("na última noite do mês, a meta ainda é a do mês que acaba", async () => {
    // 30/11, 22h30 de Brasília: em UTC já é 1º de dezembro.
    vi.setSystemTime(new Date("2026-12-01T01:30:00Z"));
    banco.tabelas.sales_goals = [metaMinha()];
    const { result } = usar(true);
    await waitFor(() => expect(ids(result.current.seuDia, "meta")).toEqual(["m-eu"]));
    expect(pedidos("metas")[0].passos).toEqual(expect.arrayContaining([
      ["lte", "period_start", "2026-11-30"],
      ["gte", "period_end", "2026-11-01"],
    ]));
  });
});

describe("useSeuDia: com o aparelho em UTC, o dia continua o de Brasília", () => {
  const fusoDoTeste = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "UTC";
  });
  afterAll(() => {
    process.env.TZ = fusoDoTeste;
  });

  it("o aparelho está mesmo em UTC (sem isto, o resto não prova nada)", () => {
    expect(NOITE.getHours()).toBe(1);
    expect(NOITE.getDate()).toBe(21);
  });

  it("às 22h30 de Brasília (dia 21 no aparelho): reuniões, tarefas, a chave, a tarefa sugerida e a IA de ontem são do dia 20", async () => {
    vi.setSystemTime(NOITE);
    banco.tabelas.appointments = [
      reuniao({ id: "r-23h", starts_at: "2026-11-21T02:00:00Z", ends_at: "2026-11-21T02:30:00Z" }),
      reuniao({ id: "r-amanha", starts_at: "2026-11-21T13:00:00Z", ends_at: "2026-11-21T14:00:00Z" }),
    ];
    banco.tabelas.activities = [tarefa({ id: "hoje" }), tarefa({ id: "amanha", due_date: "2026-11-21T15:00:00.000Z" })];
    banco.tabelas.deals = [negocio()];
    banco.iaOntem = 2;
    logar({ admin: true });
    const { result, queryClient } = usar(true);
    await waitFor(() => expect(titulos(result.current.seuDia, "operacao")).toEqual(["Ontem a IA atendeu 2 conversas"]));
    const dia = result.current.seuDia;
    expect(dia?.dia).toBe("2026-11-20");
    expect(dia?.saudacao).toBe("Boa noite, Ana. Hoje:");
    expect(ids(dia, "reunioes")).toEqual(["r-23h"]);
    expect(linha(dia, "reunioes")?.itens[0].detalhe).toBe("23:00 às 23:30");
    expect(ids(dia, "tarefas")).toEqual(["hoje"]);
    expect(acoesDe(dia, "parados", "n1")).toContainEqual(expect.objectContaining({
      tipo: "criar_tarefa", sugestao: expect.objectContaining({ quando: "2026-11-20" }),
    }));
    expect(pedidos("reunioes")[0].passos).toEqual(expect.arrayContaining([
      ["gte", "starts_at", "2026-11-20T03:00:00.000Z"],
      ["lte", "starts_at", "2026-11-21T02:59:59.999Z"],
    ]));
    expect(pedidos("tarefas")[0].passos).toContainEqual(["lte", "due_date", "2026-11-21T02:59:59.999Z"]);
    expect(pedidos("iaOntem")[0].passos).toEqual(expect.arrayContaining([
      ["gte", "conversation_messages.sent_at", "2026-11-19T03:00:00.000Z"],
      ["lte", "conversation_messages.sent_at", "2026-11-20T02:59:59.999Z"],
    ]));
    expect(consultaDo(queryClient, "numero")?.queryKey[2]).toBe("2026-11-20");
    expect(consultaDo(queryClient, "ia-ontem")?.queryKey[2]).toBe("2026-11-20");
  });
});

describe("useSeuDia: reuniões", () => {
  it("as de hoje que ainda se preparam: sem as canceladas, as realizadas e as de quem não veio", async () => {
    banco.tabelas.appointments = [
      reuniao(),
      reuniao({ id: "r-confirmada", status: "confirmed" }),
      reuniao({ id: "r-cancelada", status: "cancelled" }),
      reuniao({ id: "r-realizada", status: "completed" }),
      reuniao({ id: "r-nao-veio", status: "no_show" }),
    ];
    const { result } = usar();
    await carregado(result);
    expect(pedidos("reunioes")[0].passos).toEqual(expect.arrayContaining([
      ["gte", "starts_at", "2026-11-20T03:00:00.000Z"],
      ["lte", "starts_at", "2026-11-21T02:59:59.999Z"],
      ["not", "status", "in", "(cancelled,completed,no_show)"],
    ]));
    expect(pedidos("reunioes")[0].devolvidas?.map((r) => r.id).sort()).toEqual(["r-confirmada", "r1"]);
    expect(ids(result.current.seuDia, "reunioes").sort()).toEqual(["r-confirmada", "r1"]);
  });
});

describe("useSeuDia: tarefas", () => {
  it("só as do tipo task, sem concluir, do usuário, fora da demonstração, até o fim de hoje, com limite", async () => {
    banco.tabelas.activities = [
      tarefa({ id: "hoje" }),
      tarefa({ id: "atrasada", due_date: antes(3 * DIA) }),
      tarefa({ id: "amanha", due_date: "2026-11-21T15:00:00.000Z" }),
    ];
    logar({ admin: true });
    const { result } = usar();
    await carregado(result);
    expect(pedidos("tarefas")[0].passos).toEqual(expect.arrayContaining([
      ["eq", "user_id", EU],
      ["eq", "type", "task"],
      ["is", "completed_at", null],
      ["eq", "is_demo", false],
      ["lte", "due_date", "2026-11-21T02:59:59.999Z"],
      ["limit", LIMITE_DE_TAREFAS],
    ]));
    expect(ids(result.current.seuDia, "tarefas")).toEqual(["atrasada", "hoje"]);
  });

  it("com o limite, as de prazo mais antigo ficam de fora e as de hoje, não; a lista mostra 5 e o total conta as lidas", async () => {
    banco.tabelas.activities = [
      ...Array.from({ length: LIMITE_DE_TAREFAS + 50 }, (_, i) => tarefa({ id: `velha${i}`, due_date: antes((30 + i) * DIA) })),
      tarefa({ id: "hoje" }),
    ];
    const { result } = usar();
    await carregado(result);
    expect(ordens(pedidos("tarefas")[0])[0]).toEqual(["due_date", false]);
    const lidas = pedidos("tarefas")[0].devolvidas?.map((t) => t.id) ?? [];
    expect(lidas).toHaveLength(LIMITE_DE_TAREFAS);
    expect(lidas).toContain("hoje");
    expect(ids(result.current.seuDia, "tarefas")).toHaveLength(5);
    expect(linha(result.current.seuDia, "tarefas")?.total).toBe(LIMITE_DE_TAREFAS);
    expect(linhaPrincipal(result.current.seuDia!)).toBe(`${LIMITE_DE_TAREFAS} tarefas para fazer.`);
  });
});

describe("useSeuDia: negócios parados, em lotes", () => {
  const L = NEGOCIOS_POR_LOTE;

  it("lotes de 50 negócios, no máximo 4", () => {
    expect(NEGOCIOS_POR_LOTE).toBe(50);
    expect(TETO_DE_LOTES).toBe(4);
  });

  it("só abertos, do usuário, fora da demonstração e criados até 7 dias atrás, com a moeda", async () => {
    banco.tabelas.deals = [negocio({ currency: "USD" })];
    const { result } = usar();
    await carregado(result);
    expect(pedidos("parados")[0].passos).toEqual(expect.arrayContaining([
      ["eq", "owner_id", EU],
      ["eq", "status", "open"],
      ["eq", "is_demo", false],
      ["lte", "created_at", CORTE],
    ]));
    expect(colunas(pedidos("parados")[0])).toContain("currency");
    // A conversa não vem embutida no negócio: sai das conversas do lote.
    expect(colunas(pedidos("parados")[0])).not.toContain("conversations");
    expect(linha(result.current.seuDia, "parados")?.itens[0].detalhe).toMatch(/^US\$\s12\.000,00 · Proposta$/);
  });

  it("lê por valor, em lotes, e para ao achar 5 parados", async () => {
    const negocios = porValor(2 * L + 5);
    // 3 parados no 1º lote e 3 no 2º: o 3º lote não é lido.
    comParados(negocios, [2, 7, L - 5, L + 2, L + 10, L + 15]);
    const { result } = usar();
    await carregado(result);
    const lotes = pedidos("parados");
    expect(lotes.map(faixa)).toEqual([[0, L - 1], [L, 2 * L - 1]]);
    for (const lote of lotes) expect(ordens(lote)).toEqual([["value", false], ["created_at", true], ["id", true]]);
    expect(ids(result.current.seuDia, "parados")).toEqual([2, 7, L - 5, L + 2, L + 10].map((i) => negocios[i].id));
    expect(result.current.seuDia?.pendentes).toBe(5);
  });

  it("confere o movimento só dos negócios dos lotes lidos", async () => {
    const negocios = porValor(3 * L);
    comParados(negocios, [0, 1, 2, 3, 4]);
    const { result } = usar();
    await carregado(result);
    expect(pedidos("parados")).toHaveLength(1);
    const doLote = negocios.slice(0, L).map((n) => n.id);
    expect(pedidos("atividadesDoLote").map(idsDoIn)).toEqual([doLote]);
    // Sem contato nos negócios, as conversas vêm só pelo deal_id.
    expect(pedidos("conversasDoLote").map(ous)).toEqual([[`deal_id.in.(${doLote.join(",")})`]]);
  });

  it("atividade de qualquer tipo nos últimos 7 dias é movimento, inclusive a troca de etapa", async () => {
    banco.tabelas.deals = [negocio({ id: "trocou", value: 9000 }), negocio({ id: "antiga", value: 8000 })];
    banco.tabelas.activities = [
      atividade("trocou", { id: "a1", type: "stage_change", created_at: antes(DIA) }),
      atividade("antiga", { id: "a2", created_at: antes(8 * DIA) }),
    ];
    const { result } = usar();
    await carregado(result);
    const [atividades] = pedidos("atividadesDoLote");
    expect(atividades.passos).toEqual(expect.arrayContaining([["gte", "created_at", CORTE], ["eq", "is_demo", false]]));
    expect(atividades.passos.some((p) => p[1] === "type")).toBe(false);
    expect(ids(result.current.seuDia, "parados")).toEqual(["antiga"]);
  });

  it("as conversas do lote: pelo deal_id ou pelo contato dos negócios com contato, fora da demonstração, em páginas", async () => {
    banco.tabelas.deals = [
      negocio({ id: "n-a", value: 9000, contact_id: "ct-a" }),
      negocio({ id: "n-b", value: 8000, contact_id: "ct-a" }),
      negocio({ id: "n-c", value: 7000, contact_id: null }),
    ];
    const { result } = usar();
    await carregado(result);
    const [conversas] = pedidos("conversasDoLote");
    expect(conversas.passos).toEqual(expect.arrayContaining([
      ["eq", "org_id", ORG],
      ["eq", "is_demo", false],
      ["order", "id"],
      ["range", 0, 999],
    ]));
    // O contato repetido vai uma vez; o negócio sem contato só pelo deal_id.
    expect(ous(conversas)).toEqual(["deal_id.in.(n-a,n-b,n-c),contact_id.in.(ct-a)"]);
    // Sem corte de data nem de status: a conversa do rascunho sai delas também.
    expect(conversas.passos.some((p) => p[1] === "last_message_at" || p[1] === "status")).toBe(false);
  });

  it("mensagem numa conversa do negócio nos últimos 7 dias é movimento, de qualquer conversa dele, até a encerrada", async () => {
    banco.tabelas.deals = [
      negocio({ id: "falou", value: 9000 }),
      negocio({ id: "quieto", value: 8000 }),
      negocio({ id: "falou-faz-tempo", value: 7000 }),
    ];
    banco.tabelas.conversations = [
      // Encerrada, mas com mensagem há 2 dias: conta.
      conversaDoNegocio({ id: "cv-a", deal_id: "falou", status: "closed", last_message_at: antes(2 * DIA) }),
      conversaDoNegocio({ id: "cv-c", deal_id: "falou-faz-tempo", last_message_at: antes(8 * DIA) }),
    ];
    const { result } = usar();
    await carregado(result);
    expect(ids(result.current.seuDia, "parados")).toEqual(["quieto", "falou-faz-tempo"]);
  });

  it("negócio sem conversa ligada, com mensagem do contato há 1 dia, não está parado", async () => {
    // O negócio criado à mão (ou importado, ou com o negócio automático desligado): a conversa não tem deal_id.
    banco.tabelas.deals = [negocio({ id: "a-mao", value: 9000, contact_id: "ct-a" }), negocio({ id: "quieto", value: 8000, contact_id: "ct-b" })];
    banco.tabelas.conversations = [
      conversaDoNegocio({ id: "do-contato", deal_id: null, contact_id: "ct-a", last_message_at: antes(DIA) }),
      conversaDoNegocio({ id: "quieta", deal_id: null, contact_id: "ct-b", last_message_at: antes(9 * DIA) }),
    ];
    const { result } = usar();
    await carregado(result);
    expect(ids(result.current.seuDia, "parados")).toEqual(["quieto"]);
  });

  it("com a conversa do contato aberta e quieta, o rascunho usa ela", async () => {
    banco.tabelas.deals = [negocio({ contact_id: "ct-a" })];
    banco.tabelas.conversations = [
      conversaDoNegocio({ id: "encerrada", deal_id: null, contact_id: "ct-a", status: "closed", last_message_at: antes(8 * DIA) }),
      conversaDoNegocio({ id: "aberta", deal_id: null, contact_id: "ct-a", last_message_at: antes(9 * DIA) }),
      // De outro contato: não é deste negócio.
      conversaDoNegocio({ id: "de-outro", deal_id: null, contact_id: "ct-z", last_message_at: antes(9 * DIA) }),
    ];
    const { result } = usar();
    await carregado(result);
    expect(acoesDe(result.current.seuDia, "parados", "n1")[0]).toEqual({ tipo: "rascunho", rotulo: "Escrever follow-up", conversaId: "aberta" });
  });

  it("a conversa ligada pelo deal_id vale mais que a do contato; a encerrada nunca", async () => {
    banco.tabelas.deals = [negocio({ contact_id: "ct-a" })];
    banco.tabelas.conversations = [
      conversaDoNegocio({ id: "ligada-encerrada", deal_id: "n1", status: "closed", last_message_at: antes(8 * DIA) }),
      conversaDoNegocio({ id: "ligada", deal_id: "n1", contact_id: "ct-a", last_message_at: antes(12 * DIA) }),
      conversaDoNegocio({ id: "do-contato", deal_id: null, contact_id: "ct-a", last_message_at: antes(9 * DIA) }),
    ];
    const { result } = usar();
    await carregado(result);
    expect(acoesDe(result.current.seuDia, "parados", "n1")[0]).toMatchObject({ tipo: "rascunho", conversaId: "ligada" });
  });

  it("a conversa do negócio, pela API oficial, vira o atalho com o texto da janela", async () => {
    banco.tabelas.deals = [negocio()];
    banco.tabelas.conversations = [conversaDoNegocio({ id: "cv9", provider: "meta_official" })];
    const { result } = usar();
    await carregado(result);
    expect(acoesDe(result.current.seuDia, "parados", "n1")[0]).toEqual({ tipo: "navegar", rotulo: "Abrir conversa", rota: "/whatsapp?conversa=cv9" });
  });

  it("follow-up pendente tira o negócio, e a leitura segue para o lote seguinte", async () => {
    const negocios = porValor(L + 5);
    banco.tabelas.conversations = negocios.map((n, i) => conversaDoNegocio({ id: `cv${i}`, deal_id: n.id }));
    // 5 sem movimento no 1º lote, mas o da posição 1 tem follow-up pendente; o da 3, um já enviado.
    comParados(negocios, [0, 1, 2, 3, 4, L]);
    banco.tabelas.followup_executions = [
      { id: "f1", org_id: ORG, conversation_id: "cv1", status: "pending" },
      { id: "f2", org_id: ORG, conversation_id: "cv3", status: "sent" },
    ];
    const { result } = usar();
    await carregado(result);
    expect(pedidos("parados")).toHaveLength(2);
    expect(ids(result.current.seuDia, "parados")).toEqual([0, 2, 3, 4, L].map((i) => negocios[i].id));
    const [followups] = pedidos("followups");
    expect(followups.passos).toContainEqual(["eq", "status", "pending"]);
    // Só as conversas de quem segue sem movimento: o resto já não está parado.
    expect(idsDoIn(followups)).toEqual(["cv0", "cv1", "cv2", "cv3", "cv4"]);
  });

  it("follow-up pendente na conversa do contato (não a do rascunho) também tira o negócio", async () => {
    banco.tabelas.deals = [negocio({ contact_id: "ct-a" })];
    banco.tabelas.conversations = [
      conversaDoNegocio({ id: "ligada", deal_id: "n1" }),
      conversaDoNegocio({ id: "do-contato", deal_id: null, contact_id: "ct-a", status: "closed" }),
    ];
    banco.tabelas.followup_executions = [{ id: "f1", org_id: ORG, conversation_id: "do-contato", status: "pending" }];
    const { result } = usar();
    await carregado(result);
    expect((idsDoIn(pedidos("followups")[0]) as string[]).sort()).toEqual(["do-contato", "ligada"]);
    expect(linha(result.current.seuDia, "parados")).toBeUndefined();
  });

  it("sem conversa nenhuma, nem pergunta pelo follow-up", async () => {
    banco.tabelas.deals = [negocio()];
    const { result } = usar();
    await carregado(result);
    expect(pedidos("followups")).toHaveLength(0);
    expect(ids(result.current.seuDia, "parados")).toEqual(["n1"]);
  });

  it("um lote incompleto encerra a leitura", async () => {
    comParados(porValor(7), [3, 5]);
    const { result } = usar();
    await carregado(result);
    expect(pedidos("parados")).toHaveLength(1);
    expect(ids(result.current.seuDia, "parados")).toEqual(["n003", "n005"]);
  });

  it("um lote vazio encerra a leitura", async () => {
    comParados(porValor(L), [3, 5]);
    const { result } = usar();
    await carregado(result);
    expect(pedidos("parados").map(faixa)).toEqual([[0, L - 1], [L, 2 * L - 1]]);
    expect(pedidos("atividadesDoLote")).toHaveLength(1);
  });

  it("para no teto de lotes", async () => {
    comParados(porValor(L * (TETO_DE_LOTES + 2)), []);
    const { result } = usar();
    await carregado(result);
    expect(pedidos("parados").map(faixa)).toEqual([[0, 49], [50, 99], [100, 149], [150, 199]]);
    expect(linha(result.current.seuDia, "parados")).toBeUndefined();
  });
});

describe("useSeuDia: meta, IA de ontem e a equipe", () => {
  it("painel fechado: nem a meta, nem a IA de ontem, nem as conversas dos outros são lidas", async () => {
    banco.tabelas.sales_goals = [metaDaEmpresa()];
    banco.tabelas.conversations = [conversa({ assigned_to: OUTRA })];
    banco.iaOntem = 7;
    logar({ admin: true });
    const { result } = usar(false);
    await carregado(result);
    await esperar();
    expect(pedidos("metas")).toHaveLength(0);
    expect(pedidos("iaOntem")).toHaveLength(0);
    expect(pedidos("esperamOutros")).toHaveLength(0);
    expect(linha(result.current.seuDia, "meta")).toBeUndefined();
    expect(linha(result.current.seuDia, "operacao")).toBeUndefined();
  });

  it("painel aberto, administrador: a meta da empresa e a IA de ontem, só contando", async () => {
    banco.tabelas.sales_goals = [metaDaEmpresa()];
    banco.iaOntem = 7;
    logar({ admin: true });
    const { result, rerender } = usar(false);
    await carregado(result);
    rerender({ aberto: true });
    await waitFor(() => expect(ids(result.current.seuDia, "meta")).toEqual(["m-empresa"]));
    await waitFor(() => expect(titulos(result.current.seuDia, "operacao")).toEqual(["Ontem a IA atendeu 7 conversas"]));
    expect(pedidos("metas")[0].passos).toEqual(expect.arrayContaining([
      ["lte", "period_start", "2026-11-30"],
      ["gte", "period_end", "2026-11-01"],
    ]));
    const [ia] = pedidos("iaOntem");
    expect(ia.passos).toEqual(expect.arrayContaining([
      ["select", "id, conversation_messages!inner(id)", { count: "exact", head: true }],
      ["eq", "is_demo", false],
      // A conversa com mensagem ontem tem a última de ontem para cá.
      ["gte", "last_message_at", "2026-11-19T03:00:00.000Z"],
      ["eq", "conversation_messages.is_from_ai", true],
      ["eq", "conversation_messages.is_demo", false],
      ["gte", "conversation_messages.sent_at", "2026-11-19T03:00:00.000Z"],
      ["lte", "conversation_messages.sent_at", "2026-11-20T02:59:59.999Z"],
    ]));
  });

  it("painel aberto, administrador: as conversas dos outros viram só a contagem, pela regra da linha 1", async () => {
    banco.tabelas.conversations = [
      conversa({ id: "da-outra", assigned_to: OUTRA }),
      conversa({ id: "da-terceira", assigned_to: "u-terceira", unread_count: 0, first_response_at: null }),
      conversa({ id: "respondida", assigned_to: OUTRA, unread_count: 0 }),
      conversa({ id: "demo", assigned_to: OUTRA, is_demo: true }),
      conversa({ id: "com-a-ia", assigned_to: OUTRA, status: "ai_active" }),
      conversa({ id: "minha" }),
      conversa({ id: "sem-dono", assigned_to: null }),
    ];
    logar({ admin: true });
    const { result } = usar(true);
    await waitFor(() => expect(titulos(result.current.seuDia, "operacao")).toEqual(["2 conversas esperam outras pessoas da equipe"]));
    const [outros] = pedidos("esperamOutros");
    expect(outros.passos).toEqual(expect.arrayContaining([
      ["select", "id", { count: "exact", head: true }],
      ["eq", "status", "human_takeover"],
      ["eq", "is_demo", false],
      ["or", "unread_count.gt.0,first_response_at.is.null"],
      ["not", "assigned_to", "is", null],
      ["neq", "assigned_to", EU],
    ]));
    // A linha 1 e o número continuam só com as dele e as sem dono.
    expect(ids(result.current.seuDia, "esperando").sort()).toEqual(["minha", "sem-dono"]);
    expect(result.current.seuDia?.pendentes).toBe(2);
  });

  it("painel aberto, membro: lê a meta dele, mas não a IA de ontem nem as conversas dos outros", async () => {
    banco.tabelas.sales_goals = [metaMinha()];
    banco.tabelas.conversations = [conversa({ assigned_to: OUTRA })];
    banco.iaOntem = 7;
    const { result } = usar(true);
    await waitFor(() => expect(ids(result.current.seuDia, "meta")).toEqual(["m-eu"]));
    await esperar();
    expect(pedidos("iaOntem")).toHaveLength(0);
    expect(pedidos("esperamOutros")).toHaveLength(0);
  });

  it("fechar o painel tira a meta e a linha da equipe do resumo", async () => {
    banco.tabelas.sales_goals = [metaDaEmpresa()];
    banco.tabelas.conversations = [conversa({ assigned_to: OUTRA })];
    banco.iaOntem = 7;
    logar({ admin: true });
    const { result, rerender } = usar(true);
    await waitFor(() => expect(ids(result.current.seuDia, "meta")).toEqual(["m-empresa"]));
    await waitFor(() => expect(titulos(result.current.seuDia, "operacao")).toHaveLength(2));
    rerender({ aberto: false });
    expect(linha(result.current.seuDia, "meta")).toBeUndefined();
    expect(linha(result.current.seuDia, "operacao")).toBeUndefined();
  });

  it("a meta vale 5 minutos: fechar e reabrir o painel antes disso não relê (ela lê o mês inteiro); depois, relê", async () => {
    expect(VALIDADE_DA_META_MS).toBe(5 * MINUTO);
    banco.tabelas.sales_goals = [metaDaEmpresa()];
    logar({ admin: true });
    const { result, rerender } = usar(true);
    await waitFor(() => expect(ids(result.current.seuDia, "meta")).toEqual(["m-empresa"]));
    expect(pedidos("metas")).toHaveLength(1);

    vi.setSystemTime(AGORA.getTime() + 4 * MINUTO);
    rerender({ aberto: false });
    await esperar();
    rerender({ aberto: true });
    await waitFor(() => expect(ids(result.current.seuDia, "meta")).toEqual(["m-empresa"]));
    await esperar();
    expect(pedidos("metas")).toHaveLength(1);

    vi.setSystemTime(AGORA.getTime() + 6 * MINUTO);
    rerender({ aberto: false });
    await esperar();
    rerender({ aberto: true });
    await waitFor(() => expect(pedidos("metas")).toHaveLength(2));
  });

  it("outra parte da tela que monta o hook com o painel aberto não relê a meta dentro dos 5 minutos", async () => {
    banco.tabelas.sales_goals = [metaDaEmpresa()];
    logar({ admin: true });
    const primeiro = usar(true);
    await waitFor(() => expect(ids(primeiro.result.current.seuDia, "meta")).toEqual(["m-empresa"]));
    vi.setSystemTime(AGORA.getTime() + 4 * MINUTO);
    const segundo = usar(true, primeiro.queryClient);
    await waitFor(() => expect(ids(segundo.result.current.seuDia, "meta")).toEqual(["m-empresa"]));
    await esperar();
    expect(pedidos("metas")).toHaveLength(1);
  });

  it("a IA de ontem não muda no dia: passada a validade do resto, voltar para a aba não a relê", async () => {
    diaCheio();
    banco.iaOntem = 2;
    logar({ admin: true });
    const { result, queryClient } = usar(true);
    await waitFor(() => expect(titulos(result.current.seuDia, "operacao")).toEqual(["Ontem a IA atendeu 2 conversas"]));
    expect(consultaDo(queryClient, "ia-ontem")?.observers[0].options.staleTime).toBe(Infinity);
    vi.setSystemTime(AGORA.getTime() + VALIDADE_DO_SEU_DIA_MS + 1000);
    voltarParaAba();
    await waitFor(() => expect(pedidos("conversas")).toHaveLength(2));
    await waitFor(() => expect(pedidos("esperamOutros")).toHaveLength(2));
    await esperar();
    expect(pedidos("iaOntem")).toHaveLength(1);
  });

  it("a IA de ontem tenta de novo uma vez só", async () => {
    banco.iaOntem = 4;
    logar({ admin: true });
    // Falha a primeira; a segunda passa.
    banco.falha = (p) => CONSULTAS.iaOntem(p) && pedidos("iaOntem").length === 1;
    const passa = usar(true);
    await waitFor(() => expect(titulos(passa.result.current.seuDia, "operacao")).toEqual(["Ontem a IA atendeu 4 conversas"]), { timeout: 4000 });
    expect(pedidos("iaOntem")).toHaveLength(2);
    expect(consultaDo(passa.queryClient, "ia-ontem")?.observers[0].options.retry).toBe(1);

    // Falhando sempre: o erro chega depois de duas tentativas (com 3, seriam 4), e a linha não aparece.
    banco.pedidos = [];
    banco.falha = CONSULTAS.iaOntem;
    const falha = usar(true);
    await waitFor(() => expect(consultaDo(falha.queryClient, "ia-ontem")?.state.status).toBe("error"), { timeout: 4000 });
    expect(pedidos("iaOntem")).toHaveLength(2);
    expect(linha(falha.result.current.seuDia, "operacao")).toBeUndefined();
  }, 15_000);
});

describe("useSeuDia: carregando e erro", () => {
  it("abrir o painel não volta o carregando a verdadeiro nem muda o número", async () => {
    diaCheio();
    banco.tabelas.sales_goals = [metaDaEmpresa()];
    banco.iaOntem = 7;
    logar({ admin: true });
    const { result, rerender, historico } = usar(false);
    await carregado(result);
    const pendentes = result.current.seuDia?.pendentes;
    expect(pendentes).toBe(3);
    const desde = historico.length;
    const meta = portao();
    banco.segura = (p) => (CONSULTAS.metas(p) || CONSULTAS.iaOntem(p) || CONSULTAS.esperamOutros(p) ? meta.aberto : null);

    rerender({ aberto: true });
    await esperar();
    expect(pedidos("metas")).toHaveLength(1);
    expect(result.current.carregando).toBe(false);
    await act(async () => meta.abrir());
    await waitFor(() => expect(ids(result.current.seuDia, "meta")).toEqual(["m-empresa"]));
    await waitFor(() => expect(linha(result.current.seuDia, "operacao")).toBeDefined());
    const depois = historico.slice(desde);
    expect(depois.length).toBeGreaterThan(1);
    expect(depois.every((r) => !r.carregando && r.erro === null && r.seuDia?.pendentes === pendentes)).toBe(true);
  });

  it("carregando espera as reuniões: o dia só com reunião abre", async () => {
    banco.tabelas.appointments = [reuniao()];
    const reunioes = portao();
    banco.segura = (p) => (CONSULTAS.reunioes(p) ? reunioes.aberto : null);
    const { result } = usar();
    await esperar();
    expect(pedidos("conversas")).toHaveLength(1);
    expect(result.current).toEqual({ seuDia: null, carregando: true, erro: null });
    await act(async () => reunioes.abrir());
    await waitFor(() => expect(result.current.carregando).toBe(false));
    expect(ids(result.current.seuDia, "reunioes")).toEqual(["r1"]);
  });

  it.each([
    "conversas", "reunioes", "tarefas", "parados", "atividadesDoLote", "conversasDoLote", "followups",
  ] as const)("erro na leitura de %s vira erro", async (consulta) => {
    diaCheio();
    banco.falha = CONSULTAS[consulta];
    const { result } = usar();
    await waitFor(() => expect(result.current.erro).toBeInstanceOf(Error));
    expect(pedidos(consulta).length).toBeGreaterThan(0);
    expect(result.current.seuDia).toBeNull();
    expect(result.current.carregando).toBe(false);
  });

  it("erro na meta, na IA de ontem ou na contagem da equipe não vira erro: só a linha delas não aparece", async () => {
    diaCheio();
    banco.tabelas.sales_goals = [metaDaEmpresa()];
    banco.tabelas.conversations = [...banco.tabelas.conversations, conversa({ id: "da-outra", assigned_to: OUTRA })];
    banco.iaOntem = 7;
    banco.falha = (p) => CONSULTAS.metas(p) || CONSULTAS.iaOntem(p) || CONSULTAS.esperamOutros(p);
    logar({ admin: true });
    const { result } = usar(true);
    await carregado(result);
    await waitFor(() => expect(pedidos("metas").length).toBe(1));
    await waitFor(() => expect(pedidos("esperamOutros").length).toBe(1));
    // A IA de ontem tenta de novo uma vez antes de desistir.
    await waitFor(() => expect(pedidos("iaOntem").length).toBe(2), { timeout: 4000 });
    await esperar();
    expect(result.current.erro).toBeNull();
    expect(result.current.seuDia?.pendentes).toBe(3);
    expect(linha(result.current.seuDia, "meta")).toBeUndefined();
    expect(linha(result.current.seuDia, "operacao")).toBeUndefined();
  }, 10_000);

  it("releitura de fundo que falha com o resumo na mão: mantém o resumo e não acusa erro", async () => {
    diaCheio();
    const { result, queryClient } = usar();
    await carregado(result);
    const resumo = result.current.seuDia;
    banco.falha = CONSULTAS.conversas;
    await act(() => queryClient.invalidateQueries({ queryKey: chaveDoSeuDia(EU) }));
    await waitFor(() => expect(consultaDo(queryClient, "numero")?.state.status).toBe("error"));
    expect(pedidos("conversas")).toHaveLength(2);
    expect(result.current).toEqual({ seuDia: resumo, carregando: false, erro: null });
  });
});

describe("useSeuDia: a chave e a validade", () => {
  it("tudo fica sob chaveDoSeuDia(userId), com o dia de Brasília logo abaixo, e recarrega por ela", async () => {
    diaCheio();
    banco.iaOntem = 2;
    logar({ admin: true });
    const { result, queryClient } = usar(true);
    await carregado(result);
    await waitFor(() => expect(pedidos("iaOntem")).toHaveLength(1));
    await waitFor(() => expect(pedidos("esperamOutros")).toHaveLength(1));
    const chaves = queryClient.getQueryCache().findAll({ queryKey: ["seu-dia"] }).map((q) => q.queryKey);
    expect(chaves.map((c) => c[3]).sort()).toEqual(["esperam-outros", "ia-ontem", "numero"]);
    for (const chave of chaves) {
      expect(chave.slice(0, 2)).toEqual([...chaveDoSeuDia(EU)]);
      expect(chave[2]).toBe("2026-11-20");
    }
    await act(() => queryClient.invalidateQueries({ queryKey: chaveDoSeuDia(EU) }));
    expect(pedidos("conversas")).toHaveLength(2);
    expect(pedidos("iaOntem")).toHaveLength(2);
    expect(pedidos("esperamOutros")).toHaveLength(2);
  });

  it("validade de 1 minuto: voltar para a aba só relê depois dela; sem polling", async () => {
    diaCheio();
    const { result, queryClient } = usar();
    await carregado(result);
    expect(pedidos("conversas")).toHaveLength(1);

    vi.setSystemTime(AGORA.getTime() + VALIDADE_DO_SEU_DIA_MS - 1000);
    voltarParaAba();
    await esperar();
    expect(pedidos("conversas")).toHaveLength(1);

    vi.setSystemTime(AGORA.getTime() + VALIDADE_DO_SEU_DIA_MS + 1000);
    voltarParaAba();
    await waitFor(() => expect(pedidos("conversas")).toHaveLength(2));
    expect(consultaDo(queryClient, "numero")?.observers[0].options.refetchInterval ?? false).toBe(false);
  });

  it("outra parte da tela que monta o hook usa o que já leu; passada a validade, relê", async () => {
    diaCheio();
    const { result, queryClient } = usar();
    await carregado(result);

    vi.setSystemTime(AGORA.getTime() + VALIDADE_DO_SEU_DIA_MS - 1000);
    const segundo = usar(false, queryClient);
    expect(segundo.result.current.seuDia?.pendentes).toBe(3);
    await esperar();
    expect(pedidos("conversas")).toHaveLength(1);

    vi.setSystemTime(AGORA.getTime() + VALIDADE_DO_SEU_DIA_MS + 1000);
    usar(false, queryClient);
    await waitFor(() => expect(pedidos("conversas")).toHaveLength(2));
  });
});
