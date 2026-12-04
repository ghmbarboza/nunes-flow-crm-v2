import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COLUNAS_DA_PROPOSTA, COLUNAS_DO_ACOMPANHAMENTO, INTERVALO_DE_CONSULTA_MS, PROPOSTA_VENCE_EM_MS } from "@/lib/assistente/propostas";
import {
  lerResultadoDaDecisao, useAcompanharPropostas, useAplicarProposta, useDescartarProposta, useProposta,
} from "./usePropostaAssistente";

const banco = vi.hoisted(() => ({
  linhas: new Map<string, Record<string, unknown>>(),
  selects: [] as Array<{ colunas: string; id: unknown }>,
  /** Colunas cuja leitura falha (rede), até sair daqui. */
  falhar: new Set<string>(),
  rpc: vi.fn(),
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: banco.rpc,
    from: (tabela: string) => {
      if (tabela !== "assistente_propostas") throw new Error(`tabela inesperada ${tabela}`);
      return {
        select: (colunas: string) => ({
          eq: (_c: string, id: string) => ({
            maybeSingle: async () => {
              banco.selects.push({ colunas, id });
              if (banco.falhar.has(colunas)) return { data: null, error: { message: "Failed to fetch" } };
              const l = banco.linhas.get(id);
              if (!l) return { data: null, error: null };
              const so = Object.fromEntries(colunas.split(",").map((c) => c.trim()).filter((c) => c in l).map((c) => [c, l[c]]));
              return { data: so, error: null };
            },
          }),
        }),
      };
    },
  },
}));

const ID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const linha = (extra: Record<string, unknown> = {}) => ({
  id: ID, status: "gerando", resumo: null, erro: null, criada_em: new Date().toISOString(),
  mudancas: [], sugestoes: {}, perguntas: [], o_que_testar: [], conteudo: null, prompt_base: "velho",
  versao_base: 3, versao_aplicada: null, editada: false, pronta_em: null, ...extra,
});

/** As mesmas opções do QueryClient do app (src/App.tsx). */
const OPCOES_DO_APP = { retry: false, staleTime: Infinity, refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false } as const;

function montar(opcoes: Record<string, unknown> = { retry: false }) {
  const cliente = new QueryClient({ defaultOptions: { queries: opcoes } });
  const invalidar = vi.spyOn(cliente, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
  return { cliente, invalidar, wrapper };
}

beforeEach(() => {
  banco.linhas.clear();
  banco.selects = [];
  banco.falhar.clear();
  banco.rpc.mockReset();
});

/** Anda o relógio falso e deixa as promessas da consulta resolverem. */
const andar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
afterEach(() => vi.useRealTimers());

describe("useAcompanharPropostas", () => {
  it("consulta só as colunas leves e repete enquanto gera; para quando fica pronta", async () => {
    vi.useFakeTimers();
    banco.linhas.set(ID, linha());
    const { wrapper } = montar();
    const alvos = [{ id: ID, desde: Date.now() }];
    const { result } = renderHook(() => useAcompanharPropostas(alvos), { wrapper });
    await andar(10);
    expect(result.current[0].proposta?.status).toBe("gerando");
    expect(banco.selects[0]).toEqual({ colunas: COLUNAS_DO_ACOMPANHAMENTO, id: ID });

    banco.linhas.set(ID, linha({ status: "pendente", resumo: "Mais objetiva" }));
    await andar(INTERVALO_DE_CONSULTA_MS);
    expect(result.current[0].proposta?.status).toBe("pendente");
    const consultas = banco.selects.length;
    await andar(3 * INTERVALO_DE_CONSULTA_MS);
    expect(banco.selects.length).toBe(consultas); // pronta: não consulta mais
    expect(result.current[0].proposta?.resumo).toBe("Mais objetiva");
  });

  it("proposta que não existe (ou que a pessoa não lê) vem null", async () => {
    const { wrapper } = montar();
    const alvos = [{ id: ID, desde: Date.now() }];
    const { result } = renderHook(() => useAcompanharPropostas(alvos), { wrapper });
    await waitFor(() => expect(result.current[0].proposta).toBeNull());
    expect(result.current[0].id).toBe(ID);
  });

  it("leitura que falha não para a consulta: tenta de novo até ter dado", async () => {
    vi.useFakeTimers();
    banco.linhas.set(ID, linha());
    banco.falhar.add(COLUNAS_DO_ACOMPANHAMENTO);
    const { wrapper } = montar();
    const alvos = [{ id: ID, desde: Date.now() }];
    const { result } = renderHook(() => useAcompanharPropostas(alvos), { wrapper });
    await andar(10);
    expect(result.current[0].proposta).toBeUndefined();
    const antes = banco.selects.length;
    await andar(INTERVALO_DE_CONSULTA_MS);
    expect(banco.selects.length).toBe(antes + 1);
    banco.falhar.clear();
    await andar(INTERVALO_DE_CONSULTA_MS);
    expect(result.current[0].proposta?.status).toBe("gerando");
  });

  it("sem dado, a consulta tem teto: para depois do vencimento", async () => {
    vi.useFakeTimers();
    banco.falhar.add(COLUNAS_DO_ACOMPANHAMENTO);
    const { wrapper } = montar();
    const alvos = [{ id: ID, desde: Date.now() - PROPOSTA_VENCE_EM_MS - 1 }];
    renderHook(() => useAcompanharPropostas(alvos), { wrapper });
    await andar(10);
    const antes = banco.selects.length;
    await andar(3 * INTERVALO_DE_CONSULTA_MS);
    expect(banco.selects.length).toBe(antes);
  });

  it("relógio do computador adiantado: com vistaEm, a que gera segue sendo consultada", async () => {
    vi.useFakeTimers();
    // Pelo relógio daqui, o banco criou a proposta há 10 minutos.
    banco.linhas.set(ID, linha({ criada_em: new Date(Date.now() - 10 * 60_000).toISOString() }));
    const { wrapper } = montar();
    const agora = Date.now();
    const alvos = [{ id: ID, desde: agora, vistaEm: agora }];
    renderHook(() => useAcompanharPropostas(alvos), { wrapper });
    await andar(10);
    const antes = banco.selects.length;
    await andar(INTERVALO_DE_CONSULTA_MS);
    expect(banco.selects.length).toBe(antes + 1);
  });
});

describe("useProposta", () => {
  it("gerando: só a leve; pronta: lê a linha inteira", async () => {
    banco.linhas.set(ID, linha({ status: "pendente", conteudo: "novo", resumo: "R" }));
    const { wrapper } = montar();
    const { result } = renderHook(() => useProposta(ID), { wrapper });
    await waitFor(() => expect(result.current.completa).toBe(true));
    expect(banco.selects.map((s) => s.colunas)).toEqual([COLUNAS_DO_ACOMPANHAMENTO, COLUNAS_DA_PROPOSTA]);
    expect(result.current.situacao).toBe("pendente");
    expect(result.current.proposta?.conteudo).toBe("novo");
  });

  it("aplicada (e as outras decididas): só a leve, que já traz a versão aplicada", async () => {
    banco.linhas.set(ID, linha({ status: "aplicada", versao_aplicada: 7, conteudo: "novo" }));
    const { wrapper } = montar();
    const { result } = renderHook(() => useProposta(ID), { wrapper });
    await waitFor(() => expect(result.current.situacao).toBe("aplicada"));
    expect(result.current.proposta?.versao_aplicada).toBe(7);
    expect(result.current.completa).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(banco.selects.map((s) => s.colunas)).toEqual([COLUNAS_DO_ACOMPANHAMENTO]);
  });

  it("erro na leitura completa aparece (o card não fica preso) e tentarDeNovo relê", async () => {
    banco.linhas.set(ID, linha({ status: "pendente", conteudo: "novo" }));
    banco.falhar.add(COLUNAS_DA_PROPOSTA);
    const { wrapper } = montar();
    const { result } = renderHook(() => useProposta(ID), { wrapper });
    await waitFor(() => expect(result.current.erro).toBe(true));
    expect(result.current.completa).toBe(false);
    banco.falhar.clear();
    act(() => result.current.tentarDeNovo());
    await waitFor(() => expect(result.current.completa).toBe(true));
    expect(result.current.erro).toBe(false);
    expect(result.current.proposta?.conteudo).toBe("novo");
  });

  it("erro na leitura leve, mesmo com dado antigo, aparece", async () => {
    banco.linhas.set(ID, linha());
    const { wrapper, cliente } = montar();
    const { result } = renderHook(() => useProposta(ID), { wrapper });
    await waitFor(() => expect(result.current.situacao).toBe("gerando"));
    banco.falhar.add(COLUNAS_DO_ACOMPANHAMENTO);
    await act(async () => { await cliente.refetchQueries({ queryKey: ["proposta-assistente", ID, "acompanhamento"] }); });
    await waitFor(() => expect(result.current.erro).toBe(true));
  });

  it("com vistaEm, o relógio adiantado não vence a proposta que gera", async () => {
    banco.linhas.set(ID, linha({ criada_em: new Date(Date.now() - 10 * 60_000).toISOString() }));
    const { wrapper } = montar();
    const vistaEm = Date.now();
    const { result } = renderHook(() => useProposta(ID, vistaEm), { wrapper });
    await waitFor(() => expect(result.current.situacao).toBe("gerando"));
    const semVista = renderHook(() => useProposta(ID), { wrapper });
    await waitFor(() => expect(semVista.result.current.situacao).toBe("falhou"));
  });

  it("enquanto gera, não pede os prompts", async () => {
    banco.linhas.set(ID, linha());
    const { wrapper } = montar();
    const { result } = renderHook(() => useProposta(ID), { wrapper });
    await waitFor(() => expect(result.current.situacao).toBe("gerando"));
    expect(result.current.completa).toBe(false);
    expect(banco.selects.every((s) => s.colunas === COLUNAS_DO_ACOMPANHAMENTO)).toBe(true);
  });
});

describe("useAplicarProposta", () => {
  it("chama a RPC só com a proposta e, no sucesso, invalida a IA, as versões e a proposta", async () => {
    banco.rpc.mockResolvedValue({ data: { ok: true, versao: 5 }, error: null });
    const { wrapper, invalidar } = montar();
    const { result } = renderHook(() => useAplicarProposta(), { wrapper });
    let r: unknown;
    await act(async () => { r = await result.current.mutateAsync({ id: ID }); });
    expect(r).toEqual({ ok: true, versao: 5 });
    expect(banco.rpc).toHaveBeenCalledWith("aplicar_proposta_assistente", { _proposta: ID });
    expect(invalidar.mock.calls.map(([f]) => f?.queryKey)).toEqual([["ai-config", "org-1"], ["prompt-versions", "org-1"], ["proposta-assistente", ID]]);
  });

  it("com o texto editado, manda _prompt (mesmo em branco: o banco responde vazia)", async () => {
    banco.rpc.mockResolvedValue({ data: { ok: false, motivo: "vazia" }, error: null });
    const { wrapper, invalidar } = montar();
    const { result } = renderHook(() => useAplicarProposta(), { wrapper });
    let r: unknown;
    await act(async () => { r = await result.current.mutateAsync({ id: ID, prompt: "" }); });
    expect(banco.rpc).toHaveBeenCalledWith("aplicar_proposta_assistente", { _proposta: ID, _prompt: "" });
    expect(r).toEqual({ ok: false, motivo: "vazia" });
    // Recusa não mexe na IA: só relê a proposta.
    expect(invalidar.mock.calls.map(([f]) => f?.queryKey)).toEqual([["proposta-assistente", ID]]);
  });

  it("erro da RPC vira erro da mutação", async () => {
    banco.rpc.mockResolvedValue({ data: null, error: { message: "rede" } });
    const { wrapper } = montar();
    const { result } = renderHook(() => useAplicarProposta(), { wrapper });
    await act(async () => { await expect(result.current.mutateAsync({ id: ID })).rejects.toBeTruthy(); });
  });
});

describe("useAplicarProposta com as opções do app", () => {
  it("no sucesso, a tela de IA e a aba Versões fechadas releem na hora (staleTime Infinity e refetchOnMount false)", async () => {
    banco.rpc.mockResolvedValue({ data: { ok: true, versao: 5 }, error: null });
    const { wrapper, cliente } = montar(OPCOES_DO_APP);
    const lerConfig = vi.fn(async () => ({ system_prompt: "velho" }));
    const lerVersoes = vi.fn(async () => []);
    // Lidas antes e sem ninguém olhando: a tela de IA está fechada.
    await cliente.prefetchQuery({ queryKey: ["ai-config", "org-1"], queryFn: lerConfig });
    await cliente.prefetchQuery({ queryKey: ["prompt-versions", "org-1"], queryFn: lerVersoes });
    const { result } = renderHook(() => useAplicarProposta(), { wrapper });
    await act(async () => { await result.current.mutateAsync({ id: ID }); });
    await waitFor(() => expect(lerConfig).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(lerVersoes).toHaveBeenCalledTimes(2));
  });
});

describe("useDescartarProposta", () => {
  it("chama a RPC de descartar e relê a proposta", async () => {
    banco.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const { wrapper, invalidar } = montar();
    const { result } = renderHook(() => useDescartarProposta(), { wrapper });
    let r: unknown;
    await act(async () => { r = await result.current.mutateAsync({ id: ID }); });
    expect(r).toEqual({ ok: true });
    expect(banco.rpc).toHaveBeenCalledWith("descartar_proposta_assistente", { _proposta: ID });
    expect(invalidar.mock.calls.map(([f]) => f?.queryKey)).toEqual([["proposta-assistente", ID]]);
  });
});

describe("lerResultadoDaDecisao", () => {
  it("aceita ok e as recusas conhecidas; o resto é erro", () => {
    expect(lerResultadoDaDecisao({ ok: true, versao: 2 })).toEqual({ ok: true, versao: 2 });
    expect(lerResultadoDaDecisao({ ok: false, motivo: "prompt_mudou" })).toEqual({ ok: false, motivo: "prompt_mudou" });
    expect(lerResultadoDaDecisao({ ok: false, motivo: "ja_aplicada", versao: 7 })).toEqual({ ok: false, motivo: "ja_aplicada", versao: 7 });
    expect(() => lerResultadoDaDecisao({ ok: false, motivo: "outro" })).toThrow();
    expect(() => lerResultadoDaDecisao(null)).toThrow();
  });
});
