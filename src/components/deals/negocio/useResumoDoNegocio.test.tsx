import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Deal } from "@/hooks/useDeals";
import { useResumoDoNegocio } from "./useResumoDoNegocio";

type Resposta = { data: unknown; error: unknown };

const banco = vi.hoisted(() => ({
  chamadas: [] as unknown[][],
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
}));

// Cada consulta grava a cadeia de chamadas e, ao ser esperada, devolve a resposta da tabela.
vi.mock("@/integrations/supabase/client", () => {
  const consulta = (tabela: string): unknown => {
    const cadeia: unknown = new Proxy({}, {
      get(_alvo, metodo) {
        if (metodo === "then") {
          return (resolver: (r: Resposta) => void) => resolver(banco.respostas[tabela] ?? { data: [], error: null });
        }
        return (...args: unknown[]) => {
          banco.chamadas.push([tabela, metodo, ...args]);
          return cadeia;
        };
      },
    });
    return cadeia;
  };
  return { supabase: { from: (tabela: string) => consulta(tabela) } };
});

const estado = vi.hoisted(() => ({
  contato: { data: null as unknown, isLoading: false, isError: false },
  conversas: { data: [] as unknown[], isLoading: false, isError: false },
  atividades: { data: [] as unknown[], isLoading: false, isError: false },
  organizacao: { data: null as unknown, isLoading: false, isError: false },
  etapas: { data: [] as unknown[] | undefined, isLoading: false, isError: false },
  filtros: [] as unknown[],
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useContacts", () => ({ useContact: () => estado.contato }));
vi.mock("@/hooks/useConversations", () => ({ useConversasDoContato: () => estado.conversas }));
vi.mock("@/hooks/useSetup", () => ({ useOrganization: () => estado.organizacao }));
vi.mock("@/hooks/useActivities", () => ({
  useActivities: (filtros: unknown) => {
    estado.filtros.push(filtros);
    return estado.atividades;
  },
}));
vi.mock("@/hooks/useDeals", () => ({ useStages: () => estado.etapas }));

const negocio = {
  id: "d1", title: "Usina", status: "open", value: 1000, currency: "BRL", probability: 40,
  ai_close_probability: null, close_date: null, closed_at: null, stage_id: "s1", contact_id: "c1",
  company_id: null, created_at: "2026-11-01T12:00:00Z",
  stage: { id: "s1", name: "Proposta", color: "#000", order: 0, pipeline_id: "p1" },
  contact: null, company: null,
} as unknown as Deal;

function envolver() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));
  banco.chamadas.length = 0;
  banco.respostas = {};
  estado.contato = { data: null, isLoading: false, isError: false };
  estado.conversas = { data: [], isLoading: false, isError: false };
  estado.atividades = { data: [], isLoading: false, isError: false };
  // A organização sem nada gravado no histórico: tudo ligado, como no banco.
  estado.organizacao = { data: { id: "org-1", history_settings: null }, isLoading: false, isError: false };
  estado.etapas = { data: [{ id: "s1", name: "Proposta", order: 0, required_fields: [] }], isLoading: false, isError: false };
  estado.filtros.length = 0;
});

describe("useResumoDoNegocio", () => {
  it("a entrada na etapa é a linha \"Movido para\" mais nova do negócio, numa leitura de uma linha", async () => {
    banco.respostas.activities = { data: [{ created_at: "2026-11-17T12:00:00Z" }], error: null };
    const { result } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    await waitFor(() => expect(result.current.resumo.diasNaEtapa).toBe(3));
    expect(banco.chamadas).toEqual(expect.arrayContaining([
      ["activities", "eq", "org_id", "org-1"],
      ["activities", "eq", "deal_id", "d1"],
      ["activities", "eq", "type", "stage_change"],
      // Ganho, perdido e reaberto também entram no histórico: só os movimentos contam.
      ["activities", "ilike", "title", "Movido para%"],
      ["activities", "order", "created_at", { ascending: false }],
      ["activities", "limit", 1],
    ]));
    // As atividades da Visão geral são as mesmas da aba Atividades (o mesmo cache).
    expect(estado.filtros).toEqual(expect.arrayContaining([{ dealId: "d1" }]));
  });

  it("sem nenhuma mudança registrada, conta desde a criação", async () => {
    const { result } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    await waitFor(() => expect(result.current.pronto).toBe(true));
    expect(result.current.resumo.diasNaEtapa).toBe(19);
  });

  it("se a leitura da entrada falha, não há número (contar desde a criação seria inventar)", async () => {
    banco.respostas.activities = { data: null, error: { message: "sem acesso" } };
    const { result } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    await waitFor(() => expect(result.current.pronto).toBe(true));
    expect(result.current.resumo.diasNaEtapa).toBeNull();
  });

  it("se a leitura da organização falha, os dias na etapa não aparecem (não se sabe se o registro está ligado)", async () => {
    estado.organizacao = { data: undefined, isLoading: false, isError: true };
    banco.respostas.activities = { data: [{ created_at: "2026-11-17T12:00:00Z" }], error: null };
    const { result } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    await waitFor(() => expect(result.current.pronto).toBe(true));
    expect(result.current.resumo.diasNaEtapa).toBeNull();
    expect(result.current.resumo.numeros.map((n) => n.id)).not.toContain("na_etapa");
  });

  it("o estado das etapas: carregando, pronto e falhou", () => {
    estado.etapas = { data: undefined, isLoading: true, isError: false };
    const { result, rerender } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    expect(result.current.estadoDasEtapas).toBe("carregando");
    expect(result.current.etapas).toEqual([]);

    estado.etapas = { data: undefined, isLoading: false, isError: true };
    rerender();
    expect(result.current.estadoDasEtapas).toBe("falhou");

    estado.etapas = { data: [{ id: "s1", name: "Proposta", order: 0, required_fields: [] }], isLoading: false, isError: false };
    rerender();
    expect(result.current.estadoDasEtapas).toBe("pronto");

    // A releitura que falha com as etapas em mãos não apaga a régua.
    estado.etapas = { data: [{ id: "s1", name: "Proposta", order: 0, required_fields: [] }], isLoading: false, isError: true };
    rerender();
    expect(result.current.estadoDasEtapas).toBe("pronto");
  });

  it("erro nas conversas vai à parte (a aba Conversa diz que não deu, e não \"Nenhuma conversa\")", () => {
    const { result, rerender } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    expect(result.current.erroDasConversas).toBe(false);
    estado.conversas.isError = true;
    rerender();
    expect(result.current.erroDasConversas).toBe(true);
  });

  it("com uma origem do histórico desligada, os dias na etapa não aparecem", async () => {
    estado.organizacao.data = { history_settings: { origins: { automacao: false } } };
    banco.respostas.activities = { data: [{ created_at: "2026-11-17T12:00:00Z" }], error: null };
    const { result } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    await waitFor(() => expect(result.current.pronto).toBe(true));
    expect(result.current.resumo.diasNaEtapa).toBeNull();
    expect(result.current.resumo.numeros.map((n) => n.id)).not.toContain("na_etapa");
  });

  it("o último e-mail e a última ligação (do negócio ou do contato, da organização) contam no último contato", async () => {
    banco.respostas.emails = { data: [{ sent_at: "2026-11-18T12:00:00Z" }], error: null };
    banco.respostas.calls = { data: [{ started_at: "2026-11-19T12:00:00Z" }], error: null };
    const { result } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    await waitFor(() => expect(result.current.resumo.ultimoContato).toBe("2026-11-19T12:00:00Z"));
    expect(banco.chamadas).toEqual(expect.arrayContaining([
      ["emails", "eq", "org_id", "org-1"],
      ["emails", "or", "deal_id.eq.d1,contact_id.eq.c1"],
      ["emails", "limit", 1],
      ["calls", "eq", "org_id", "org-1"],
      ["calls", "or", "contact_id.eq.c1,deal_id.eq.d1"],
      ["calls", "eq", "status", "completed"],
      ["calls", "limit", 1],
    ]));
  });

  it("sem contato: o e-mail e a ligação são só os do negócio", async () => {
    const { result } = renderHook(() => useResumoDoNegocio({ ...negocio, contact_id: null }), { wrapper: envolver() });
    await waitFor(() => expect(result.current.pronto).toBe(true));
    expect(banco.chamadas).toEqual(expect.arrayContaining([
      ["emails", "or", "deal_id.eq.d1"],
      ["calls", "or", "deal_id.eq.d1"],
    ]));
  });

  it("e-mail que falha não leva a ligação junto: o último contato segue com o resto", async () => {
    banco.respostas.emails = { data: null, error: { message: "sem acesso" } };
    banco.respostas.calls = { data: [{ started_at: "2026-11-15T12:00:00Z" }], error: null };
    estado.conversas.data = [{ last_message_at: "2026-11-14T12:00:00Z" }];
    const { result } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    await waitFor(() => expect(result.current.resumo.ultimoContato).toBe("2026-11-15T12:00:00Z"));
  });

  it("atividades ou conversas que não vêm: falhou (nada de \"Nada pendente\" ou \"Nunca\" falso)", async () => {
    const { result, rerender } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    await waitFor(() => expect(result.current.pronto).toBe(true));
    expect(result.current.falhou).toBe(false);
    estado.atividades.isError = true;
    rerender();
    expect(result.current.falhou).toBe(true);
    estado.atividades.isError = false;
    estado.conversas.isError = true;
    rerender();
    expect(result.current.falhou).toBe(true);
  });

  it("pronto só quando todas as leituras chegam; a aba Conversa espera só as conversas", async () => {
    const { result, rerender } = renderHook(() => useResumoDoNegocio(negocio), { wrapper: envolver() });
    await waitFor(() => expect(result.current.pronto).toBe(true));

    estado.atividades.isLoading = true;
    rerender();
    expect(result.current.pronto).toBe(false);
    expect(result.current.carregandoConversas).toBe(false);

    estado.atividades.isLoading = false;
    estado.conversas.isLoading = true;
    rerender();
    expect(result.current.pronto).toBe(false);
    expect(result.current.carregandoConversas).toBe(true);
  });
});
