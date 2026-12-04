import { useEffect, type ReactNode } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import {
  BRILHO_MINIMO_MS, INTERVALO_DE_CONSULTA_MS, MAX_AVISO_DO_FATO, MAX_PERGUNTA_DO_FATO, MAX_TEXTO_DO_FATO, MAX_TITULO_DO_FATO,
  PROPOSTA_VENCE_EM_MS,
} from "@/lib/assistente/propostas";

const banco = vi.hoisted(() => ({
  conversas: [] as Array<{ id: string; titulo: string; mensagens: unknown; updated_at: string }>,
  propostas: new Map<string, Record<string, unknown>>(),
  lidas: [] as string[],
  upserts: [] as Array<Record<string, unknown>>,
  apagadas: [] as string[],
  /** A leitura de assistente_propostas falha (rede). */
  propostasFora: false,
  /** A leitura de assistente_conversas falha (rede). */
  conversasFora: false,
  invoke: vi.fn(),
}));
const auth = vi.hoisted(() => ({ user: { id: "u1" }, profile: { org_id: "org-1" } }));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: banco.invoke },
    from: (tabela: string) => {
      if (tabela === "assistente_conversas") {
        return {
          upsert: async (linha: Record<string, unknown> | Record<string, unknown>[]) => {
            banco.upserts.push(...(Array.isArray(linha) ? linha : [linha]));
            return { error: null };
          },
          select: () => ({ order: () => ({ limit: async () => (
            banco.conversasFora ? { data: null, error: { message: "Failed to fetch" } } : { data: banco.conversas, error: null }
          ) }) }),
          delete: () => ({ eq: async (_c: string, id: string) => { banco.apagadas.push(id); return { error: null }; } }),
        };
      }
      if (tabela === "assistente_propostas") {
        return {
          select: (colunas: string) => ({
            eq: (_c: string, id: string) => ({
              maybeSingle: async () => {
                banco.lidas.push(id);
                if (banco.propostasFora) return { data: null, error: { message: "Failed to fetch" } };
                const l = banco.propostas.get(id);
                if (!l) return { data: null, error: null };
                return { data: Object.fromEntries(colunas.split(",").map((c) => c.trim()).filter((c) => c in l).map((c) => [c, l[c]])), error: null };
              },
            }),
          }),
        };
      }
      throw new Error(`tabela inesperada ${tabela}`);
    },
  },
}));

import { AssistenteProvider, MAX_CARACTERES_GUARDADOS, useAssistente } from "./AssistenteContext";

const P1 = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const P2 = "7a2d3b8f-4c5e-4f60-9b0c-1d2e3f4a5b6c";
const PROMPT_SECRETO = "PROMPT INTEIRO QUE NUNCA VAI NO HISTÓRICO";
const proposta = (id: string, extra: Record<string, unknown> = {}) => ({
  id, status: "gerando", resumo: null, erro: null, criada_em: new Date().toISOString(),
  conteudo: PROMPT_SECRETO, prompt_base: PROMPT_SECRETO, ...extra,
});

let atual: ReturnType<typeof useAssistente>;
let transicoes: Array<{ agindo: boolean; em: number }> = [];
function Espia() {
  atual = useAssistente();
  const { agindo } = atual;
  useEffect(() => { transicoes.push({ agindo, em: Date.now() }); }, [agindo]);
  return null;
}

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const arvore = (filhos: ReactNode) => (
    <QueryClientProvider client={cliente}><MemoryRouter><AssistenteProvider>{filhos}</AssistenteProvider></MemoryRouter></QueryClientProvider>
  );
  const r = render(arvore(<Espia />));
  return { ...r, redesenhar: () => r.rerender(arvore(<Espia />)) };
}

/** Uma resposta da function que só chega quando o teste mandar. */
function respostaPresa() {
  let soltar: (v: unknown) => void = () => {};
  banco.invoke.mockReturnValue(new Promise((ok) => { soltar = ok; }));
  return (data: unknown) => soltar({ data, error: null });
}

/** Anda o relógio falso e deixa as promessas resolverem. */
const andar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

const ligou = () => transicoes.some((t) => t.agindo);
const ultimaConversa = () => banco.upserts[banco.upserts.length - 1] as { mensagens: Array<Record<string, unknown>> };

beforeEach(() => {
  banco.conversas = [];
  banco.propostas.clear();
  banco.lidas = [];
  banco.upserts = [];
  banco.apagadas = [];
  banco.propostasFora = false;
  banco.conversasFora = false;
  banco.invoke.mockReset();
  auth.user = { id: "u1" };
  auth.profile = { org_id: "org-1" };
  transicoes = [];
  window.localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("a leitura das conversas", () => {
  it("dá certo: conversasFalharam fica false", async () => {
    banco.conversas = [{ id: "c1", titulo: "Funil", updated_at: new Date().toISOString(), mensagens: [{ papel: "usuario", texto: "Oi" }] }];
    montar();
    await waitFor(() => expect(atual.conversas).toHaveLength(1));
    expect(atual.carregando).toBe(false);
    expect(atual.conversasFalharam).toBe(false);
  });

  it("falha: conversasFalharam fica true; na troca de conta volta a false até a nova leitura", async () => {
    banco.conversasFora = true;
    const { redesenhar } = montar();
    await waitFor(() => expect(atual.conversasFalharam).toBe(true));
    expect(atual.carregando).toBe(false);
    expect(atual.conversas).toEqual([]);
    // O aviso fala da assistente no feminino, como o rosto.
    expect(toast.error).toHaveBeenCalledWith("Não foi possível carregar as conversas anteriores da assistente.");

    // Outra conta: a falha da anterior não vale para ela enquanto a leitura dela não volta.
    auth.user = { id: "u2" };
    redesenhar();
    expect(atual.conversasFalharam).toBe(false);
    await waitFor(() => expect(atual.conversasFalharam).toBe(true));

    // A leitura da próxima conta dá certo: false.
    banco.conversasFora = false;
    auth.user = { id: "u3" };
    redesenhar();
    await waitFor(() => expect(atual.carregando).toBe(false));
    expect(atual.conversasFalharam).toBe(false);
  });
});

describe("histórico enviado ao assistente", () => {
  it("a mensagem com proposta leva a linha de referência com a situação, nunca o prompt", async () => {
    banco.conversas = [{
      id: "c1", titulo: "IA", updated_at: new Date(Date.now() - 3_600_000).toISOString(),
      mensagens: [
        { papel: "usuario", texto: "Otimize a IA para o meu negócio" },
        { papel: "assistente", texto: "Preparei uma proposta.", proposta: { id: P1, resumo: "Mais objetiva no WhatsApp", situacao: "pendente", conteudo: PROMPT_SECRETO } },
      ],
    }];
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Certo." }, error: null });
    montar();
    await waitFor(() => expect(atual.conversas).toHaveLength(1));
    act(() => atual.selecionar("c1"));
    await act(async () => { await atual.enviar("E agora?"); });

    const { historico } = banco.invoke.mock.calls[0][1].body as { historico: Array<Record<string, unknown>> };
    expect(historico[1]).toEqual({
      papel: "assistente",
      texto: `Preparei uma proposta.\n[Proposta de prompt ${P1} (pendente): Mais objetiva no WhatsApp]`,
    });
    expect(JSON.stringify(historico)).not.toContain(PROMPT_SECRETO);
    // Só o que a mensagem guarda: o campo estranho que veio do banco não fica.
    expect(atual.conversa?.mensagens[1].proposta).toEqual({ id: P1, resumo: "Mais objetiva no WhatsApp", situacao: "pendente" });
  });

  it("proposta sem id uuid não é guardada na mensagem", async () => {
    banco.conversas = [{
      id: "c1", titulo: "IA", updated_at: new Date().toISOString(),
      mensagens: [{ papel: "assistente", texto: "Oi", proposta: { id: "nao-e-uuid" } }],
    }];
    montar();
    await waitFor(() => expect(atual.conversas).toHaveLength(1));
    expect(atual.conversas[0].mensagens[0]).toEqual({ papel: "assistente", texto: "Oi" });
  });
});

describe("a resposta que não vem", () => {
  /** A última mensagem da conversa aberta. */
  const ultimaMensagem = () => atual.conversa!.mensagens[atual.conversa!.mensagens.length - 1];

  it("a function falha sem dizer por quê: o aviso fala da assistente no feminino, como o rosto", async () => {
    // Erro sem forma conhecida e sem mensagem: o erroDeFunction devolve o texto padrão, sem nada a mais.
    banco.invoke.mockResolvedValue({ data: null, error: {} });
    montar();
    await act(async () => { await atual.enviar("Como está meu funil?"); });
    expect(ultimaMensagem()).toEqual({ papel: "assistente", texto: "A assistente não respondeu.", erro: true });
  });

  it("a chamada cai com algo que não é um Error: o mesmo aviso, no feminino", async () => {
    banco.invoke.mockRejectedValue("fora do ar");
    montar();
    await act(async () => { await atual.enviar("Como está meu funil?"); });
    expect(ultimaMensagem()).toEqual({ papel: "assistente", texto: "A assistente não respondeu.", erro: true });
  });
});

describe("proposta na resposta e brilho", () => {
  it("liga enquanto a proposta gera e desliga quando ela fica pendente, gravando o resumo na mensagem", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    banco.propostas.set(P1, proposta(P1));
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Estou preparando.", proposta: { id: P1 } }, error: null });
    montar();
    await act(async () => { await atual.enviar("Otimize a IA para o meu negócio"); });

    expect(atual.conversa?.mensagens[1].proposta).toEqual({ id: P1 });
    expect(atual.agindo).toBe(true);
    await andar(10);
    expect(banco.lidas).toContain(P1);
    // Ainda gerando: segue ligado.
    await andar(INTERVALO_DE_CONSULTA_MS);
    expect(atual.agindo).toBe(true);

    banco.propostas.set(P1, proposta(P1, { status: "pendente", resumo: "Mais objetiva" }));
    await andar(INTERVALO_DE_CONSULTA_MS);
    await andar(BRILHO_MINIMO_MS);
    expect(atual.agindo).toBe(false);
    expect(atual.conversa?.mensagens[1].proposta).toEqual({ id: P1, resumo: "Mais objetiva", situacao: "pendente" });
    expect(ultimaConversa().mensagens[1].proposta).toEqual({ id: P1, resumo: "Mais objetiva", situacao: "pendente" });
    // Pronta: não consulta mais.
    const consultas = banco.lidas.length;
    await andar(3 * INTERVALO_DE_CONSULTA_MS);
    expect(banco.lidas.length).toBe(consultas);
  });

  it("proposta que fica pronta na hora: o brilho dura pelo menos o mínimo", async () => {
    banco.propostas.set(P1, proposta(P1, { status: "pendente", resumo: "Rápida" }));
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Pronto.", proposta: { id: P1 } }, error: null });
    montar();
    await act(async () => { await atual.enviar("Otimize a IA"); });
    await waitFor(() => expect(transicoes.some((t) => t.agindo)).toBe(true));
    await waitFor(() => expect(atual.agindo).toBe(false), { timeout: 3000 });
    const on = transicoes.find((t) => t.agindo)!;
    const off = transicoes.filter((t) => !t.agindo).pop()!;
    expect(off.em - on.em).toBeGreaterThanOrEqual(BRILHO_MINIMO_MS - 20);
  });

  it("proposta que vence gerando (3 min depois de vista) apaga o brilho e fica como falhou, sem esperar o banco", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    banco.propostas.set(P1, proposta(P1));
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Estou preparando.", proposta: { id: P1 } }, error: null });
    montar();
    await act(async () => { await atual.enviar("Otimize a IA"); });
    expect(atual.agindo).toBe(true);
    await andar(PROPOSTA_VENCE_EM_MS - 1_000);
    expect(atual.agindo).toBe(true);
    // O banco segue dizendo "gerando"; o relógio do painel vence a proposta.
    await andar(1_100);
    expect(atual.conversa?.mensagens[1].proposta).toEqual({ id: P1, situacao: "falhou" });
    await andar(BRILHO_MINIMO_MS + 100);
    expect(atual.agindo).toBe(false);
  });

  it("resposta comum do chat nunca liga o brilho", async () => {
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Seu funil está assim." }, error: null });
    montar();
    await act(async () => { await atual.enviar("Como está meu funil?"); });
    await new Promise((r) => setTimeout(r, 100));
    expect(ligou()).toBe(false);
    expect(atual.conversa?.mensagens[1]).toEqual({ papel: "assistente", texto: "Seu funil está assim." });
  });

  it("aplicar liga e desliga, depois do mínimo", async () => {
    montar();
    await waitFor(() => expect(atual).toBeDefined());
    act(() => atual.acao.iniciar(`aplicar:${P1}`));
    expect(atual.agindo).toBe(true);
    act(() => atual.acao.terminar(`aplicar:${P1}`));
    expect(atual.agindo).toBe(true);
    await waitFor(() => expect(atual.agindo).toBe(false), { timeout: 2000 });
    const on = transicoes.find((t) => t.agindo)!;
    const off = transicoes.filter((t) => !t.agindo).pop()!;
    expect(off.em - on.em).toBeGreaterThanOrEqual(BRILHO_MINIMO_MS - 20);
  });

  it("duas ações: só desliga quando a última termina", async () => {
    montar();
    await waitFor(() => expect(atual).toBeDefined());
    act(() => { atual.acao.iniciar("aplicar:a"); atual.acao.iniciar("aplicar:b"); });
    act(() => atual.acao.terminar("aplicar:a"));
    await new Promise((r) => setTimeout(r, BRILHO_MINIMO_MS + 100));
    expect(atual.agindo).toBe(true);
    act(() => atual.acao.terminar("aplicar:b"));
    await waitFor(() => expect(atual.agindo).toBe(false));
  });
});

describe("acompanhamento ao carregar e atualizarProposta", () => {
  it("acompanha só a proposta sem resumo de conversa dos últimos 10 minutos", async () => {
    banco.propostas.set(P1, proposta(P1, { status: "pendente", resumo: "Pronta enquanto a tela estava fechada" }));
    banco.propostas.set(P2, proposta(P2));
    banco.conversas = [
      { id: "c1", titulo: "Recente", updated_at: new Date(Date.now() - 60_000).toISOString(), mensagens: [{ papel: "assistente", texto: "Preparando", proposta: { id: P1 } }] },
      { id: "c2", titulo: "Antiga", updated_at: new Date(Date.now() - 11 * 60_000).toISOString(), mensagens: [{ papel: "assistente", texto: "Preparando", proposta: { id: P2 } }] },
    ];
    montar();
    await waitFor(() => expect(atual.conversas.find((c) => c.id === "c1")?.mensagens[0].proposta).toEqual({
      id: P1, resumo: "Pronta enquanto a tela estava fechada", situacao: "pendente",
    }));
    expect(banco.lidas).not.toContain(P2);
    // Já pronta na primeira leitura: não sabia que gerava, então não brilha.
    expect(ligou()).toBe(false);
  });

  it("atualizarProposta grava a situação na mensagem e salva, sem mudar a ordem das conversas", async () => {
    const quando = new Date(Date.now() - 3_600_000).toISOString();
    banco.conversas = [{ id: "c1", titulo: "IA", updated_at: quando, mensagens: [{ papel: "assistente", texto: "Pronta", proposta: { id: P1, resumo: "R", situacao: "pendente" } }] }];
    montar();
    await waitFor(() => expect(atual.conversas).toHaveLength(1));
    act(() => atual.atualizarProposta(P1, { situacao: "aplicada" }));
    expect(atual.conversas[0].mensagens[0].proposta).toEqual({ id: P1, resumo: "R", situacao: "aplicada" });
    expect(ultimaConversa()).toMatchObject({ id: "c1", updated_at: quando });
    const salvas = banco.upserts.length;
    act(() => atual.atualizarProposta(P1, { situacao: "aplicada" }));
    expect(banco.upserts.length).toBe(salvas); // sem mudança, não salva de novo
  });
});

describe("acompanhamento: corridas e falhas", () => {
  it("resposta que chega depois de a proposta ficar pronta não apaga o resumo gravado na espera", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    banco.propostas.set(P1, proposta(P1));
    banco.conversas = [{
      id: "c1", titulo: "IA", updated_at: new Date(Date.now() - 60_000).toISOString(),
      mensagens: [{ papel: "usuario", texto: "Otimize a IA" }, { papel: "assistente", texto: "Estou preparando.", proposta: { id: P1 } }],
    }];
    montar();
    await waitFor(() => expect(atual.conversas).toHaveLength(1));
    act(() => atual.selecionar("c1"));
    await waitFor(() => expect(atual.agindo).toBe(true));
    const soltar = respostaPresa();
    let envio: Promise<void> = Promise.resolve();
    act(() => { envio = atual.enviar("E o funil?"); });
    // Durante a espera, a proposta fica pronta e o resumo vai para a mensagem.
    banco.propostas.set(P1, proposta(P1, { status: "pendente", resumo: "Mais objetiva" }));
    await andar(INTERVALO_DE_CONSULTA_MS + 100);
    expect(atual.conversa?.mensagens[1].proposta).toEqual({ id: P1, resumo: "Mais objetiva", situacao: "pendente" });
    await act(async () => { soltar({ ok: true, resposta: "O funil tem 3 etapas." }); await envio; });
    expect(atual.conversa?.mensagens).toHaveLength(4);
    expect(atual.conversa?.mensagens[1].proposta).toEqual({ id: P1, resumo: "Mais objetiva", situacao: "pendente" });
    expect(ultimaConversa().mensagens[1].proposta).toEqual({ id: P1, resumo: "Mais objetiva", situacao: "pendente" });
    await andar(BRILHO_MINIMO_MS + 100);
    expect(atual.agindo).toBe(false);
  });

  it("troca de conta zera o acompanhamento e o brilho", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    banco.propostas.set(P1, proposta(P1));
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Estou preparando.", proposta: { id: P1 } }, error: null });
    const { redesenhar } = montar();
    await act(async () => { await atual.enviar("Otimize a IA"); });
    expect(atual.agindo).toBe(true);
    expect(atual.vistaDaProposta(P1)).toBeTypeOf("number");
    auth.user = { id: "u2" };
    redesenhar();
    expect(atual.agindo).toBe(false);
    expect(atual.vistaDaProposta(P1)).toBeUndefined();
    const lidas = banco.lidas.length;
    await andar(3 * INTERVALO_DE_CONSULTA_MS);
    expect(banco.lidas.length).toBe(lidas);
    expect(atual.agindo).toBe(false);
  });

  it("conversa apagada durante a espera: a proposta da resposta não é acompanhada nem brilha", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    banco.propostas.set(P1, proposta(P1));
    montar();
    await waitFor(() => expect(atual).toBeDefined());
    const soltar = respostaPresa();
    let envio: Promise<void> = Promise.resolve();
    act(() => { envio = atual.enviar("Otimize a IA"); });
    const id = atual.conversa!.id;
    await act(async () => { await atual.apagar(id); });
    await act(async () => { soltar({ ok: true, resposta: "Estou preparando.", proposta: { id: P1 } }); await envio; });
    await andar(2 * INTERVALO_DE_CONSULTA_MS);
    expect(banco.apagadas).toEqual([id]);
    expect(banco.lidas).not.toContain(P1);
    expect(ligou()).toBe(false);
    expect(atual.conversas).toHaveLength(0);
  });

  it("apagar a conversa da proposta que gera tira ela do acompanhamento e apaga o brilho", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    banco.propostas.set(P1, proposta(P1));
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Estou preparando.", proposta: { id: P1 } }, error: null });
    montar();
    await act(async () => { await atual.enviar("Otimize a IA"); });
    expect(atual.agindo).toBe(true);
    await andar(10);
    await act(async () => { await atual.apagar(atual.conversa!.id); });
    await andar(BRILHO_MINIMO_MS + 100);
    expect(atual.agindo).toBe(false);
    const lidas = banco.lidas.length;
    await andar(3 * INTERVALO_DE_CONSULTA_MS);
    expect(banco.lidas.length).toBe(lidas);
  });

  it("sem conseguir ler a proposta, a que chegou gerando vence 3 min depois de vista e o brilho apaga", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    banco.propostasFora = true;
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Estou preparando.", proposta: { id: P1 } }, error: null });
    montar();
    await act(async () => { await atual.enviar("Otimize a IA"); });
    expect(atual.agindo).toBe(true);
    // A leitura falha, mas segue tentando enquanto não vence.
    await andar(2 * INTERVALO_DE_CONSULTA_MS + 100);
    expect(banco.lidas.filter((x) => x === P1).length).toBeGreaterThanOrEqual(2);
    expect(atual.agindo).toBe(true);
    await andar(PROPOSTA_VENCE_EM_MS);
    await andar(BRILHO_MINIMO_MS + 100);
    expect(atual.agindo).toBe(false);
  });

  it("relógio do computador adiantado: a proposta que gera não vence pela data do banco", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Pelo relógio daqui, o banco criou a proposta há 10 minutos.
    banco.propostas.set(P1, proposta(P1, { criada_em: new Date(Date.now() - 10 * 60_000).toISOString() }));
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Estou preparando.", proposta: { id: P1 } }, error: null });
    montar();
    await act(async () => { await atual.enviar("Otimize a IA"); });
    await andar(INTERVALO_DE_CONSULTA_MS + 100);
    expect(banco.lidas).toContain(P1);
    expect(atual.agindo).toBe(true);
    expect(atual.conversa?.mensagens[1].proposta).toEqual({ id: P1 });
    // Vence 3 minutos depois de vista, pelo relógio daqui.
    await andar(PROPOSTA_VENCE_EM_MS);
    expect(atual.conversa?.mensagens[1].proposta).toEqual({ id: P1, situacao: "falhou" });
    await andar(BRILHO_MINIMO_MS + 100);
    expect(atual.agindo).toBe(false);
  });
});

describe("fato na resposta", () => {
  const FATO = { titulo: "Desconto à vista", texto: "Pix tem 5% de desconto.", pergunta: "Tem desconto?", aviso: null };

  it("resposta com fato válido guarda o fato na mensagem e no banco; o histórico enviado não muda", async () => {
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Preparei o fato.", fato: { ...FATO, extra: "sai" } }, error: null });
    montar();
    await waitFor(() => expect(atual.carregando).toBe(false));
    await act(async () => { await atual.enviar("O certo é 5% no Pix"); });
    expect(atual.conversa?.mensagens[1]).toEqual({ papel: "assistente", texto: "Preparei o fato.", fato: FATO });
    expect(ultimaConversa().mensagens[1]).toEqual({ papel: "assistente", texto: "Preparei o fato.", fato: FATO });

    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Certo." }, error: null });
    await act(async () => { await atual.enviar("Obrigado"); });
    const { historico } = banco.invoke.mock.calls[1][1].body as { historico: Array<Record<string, unknown>> };
    expect(historico[1]).toEqual({ papel: "assistente", texto: "Preparei o fato." });
  });

  it("fato inválido na resposta não entra na mensagem", async () => {
    banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Oi.", fato: { titulo: "", texto: "x" } }, error: null });
    montar();
    await waitFor(() => expect(atual.carregando).toBe(false));
    await act(async () => { await atual.enviar("Oi"); });
    expect(atual.conversa?.mensagens[1]).toEqual({ papel: "assistente", texto: "Oi." });
  });

  it("a conversa guardada no banco com fato volta com ele; o fato inválido sai e o texto fica", async () => {
    banco.conversas = [{
      id: "c1", titulo: "Fatos", updated_at: new Date().toISOString(),
      mensagens: [
        { papel: "assistente", texto: "Com fato", fato: FATO },
        { papel: "assistente", texto: "Fato estragado", fato: { titulo: "T", texto: 42 } },
        { papel: "assistente", texto: "Fato que não é objeto", fato: "texto" },
      ],
    }];
    montar();
    await waitFor(() => expect(atual.conversas).toHaveLength(1));
    expect(atual.conversas[0].mensagens).toEqual([
      { papel: "assistente", texto: "Com fato", fato: FATO },
      { papel: "assistente", texto: "Fato estragado" },
      { papel: "assistente", texto: "Fato que não é objeto" },
    ]);
  });

  it("o tamanho guardado soma o fato: 200 mensagens de 999 caracteres com fato no teto ficam no teto", async () => {
    const NO_TETO = { titulo: "t".repeat(MAX_TITULO_DO_FATO), texto: "x".repeat(MAX_TEXTO_DO_FATO), pergunta: "p".repeat(MAX_PERGUNTA_DO_FATO), aviso: "a".repeat(MAX_AVISO_DO_FATO) };
    window.localStorage.setItem("assistente_crm_u1", JSON.stringify([{
      id: P2, titulo: "Longa", atualizada: Date.now(),
      mensagens: Array.from({ length: 200 }, (_, i) => ({ papel: "assistente", texto: `${i}`.padEnd(999, "m"), fato: NO_TETO })),
    }]));
    montar();
    await waitFor(() => expect(banco.upserts).toHaveLength(1));
    const guardadas = banco.upserts[0].mensagens as Array<{ texto: string; fato?: typeof NO_TETO }>;
    const soma = guardadas.reduce((t, m) => t + m.texto.length + (m.fato ? m.fato.titulo.length + m.fato.texto.length + m.fato.pergunta.length + m.fato.aviso.length : 0), 0);
    expect(soma).toBeLessThanOrEqual(MAX_CARACTERES_GUARDADOS);
    // Saem as mais antigas: a última fica.
    expect(guardadas.length).toBeGreaterThan(0);
    expect(guardadas[guardadas.length - 1].texto.startsWith("199")).toBe(true);
  });

  it("a conversa guardada no navegador leva o fato válido ao banco e deixa o inválido de fora", async () => {
    window.localStorage.setItem("assistente_crm_u1", JSON.stringify([{
      id: P2, titulo: "Antiga", atualizada: Date.now(),
      mensagens: [
        { papel: "assistente", texto: "Com fato", fato: FATO },
        { papel: "assistente", texto: "Sem forma", fato: { texto: "sem título" } },
      ],
    }]));
    montar();
    await waitFor(() => expect(banco.upserts).toHaveLength(1));
    expect(banco.upserts[0].mensagens).toEqual([
      { papel: "assistente", texto: "Com fato", fato: FATO },
      { papel: "assistente", texto: "Sem forma" },
    ]);
  });
});
