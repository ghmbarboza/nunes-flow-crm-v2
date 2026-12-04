import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  EVENTOS_QUE_NAO_PONTUAM, EVENTOS_QUE_PONTUAM, REGRA_REPETIDA, REGRA_REPETIDA_SEM_CANAL, canalDaRegra, eventoPontua,
  regraPontua, regraRepetida, rotuloDoEvento, useSaveScoringRule, useScoreHistory, useToggleScoringRule,
} from "./useLeadScoring";

const { banco } = vi.hoisted(() => ({
  banco: {
    chamadas: [] as { tabela: string; metodo: string; args: unknown[] }[],
    erro: null as { code?: string; message: string } | null,
  },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(tabela: string) {
      const elo: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) =>
          Promise.resolve({ data: [], error: banco.erro }).then(ok, falha),
      };
      for (const metodo of ["select", "eq", "order", "limit", "insert", "update", "delete"]) {
        elo[metodo] = (...args: unknown[]) => {
          banco.chamadas.push({ tabela, metodo, args });
          return elo;
        };
      }
      return elo;
    },
  },
}));

function montar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  banco.chamadas = [];
  banco.erro = null;
});

type Chamada = { arquivo: string; evento: string | null };

/** O objeto que abre em `inicio` (um "{"), até a chave que o fecha. */
function objetoEm(codigo: string, inicio: number): string {
  let fundo = 0;
  for (let i = inicio; i < codigo.length; i++) {
    if (codigo[i] === "{") fundo += 1;
    else if (codigo[i] === "}" && --fundo === 0) return codigo.slice(inicio, i + 1);
  }
  return codigo.slice(inicio);
}

/**
 * As chamadas `rpc("apply_lead_score", { ... })` de um código: o evento é o `p_event` escrito
 * por extenso dentro do próprio objeto, ou null (variável, argumento guardado antes, forma
 * abreviada). Null faz o teste falhar com o nome do arquivo.
 */
function chamadasNoCodigo(arquivo: string, codigo: string): Chamada[] {
  const achadas: Chamada[] = [];
  for (const m of codigo.matchAll(/rpc\(\s*["'`]apply_lead_score["'`]/g)) {
    const depois = codigo.slice(m.index! + m[0].length);
    const abre = /^\s*,\s*\{/.exec(depois);
    if (!abre) {
      achadas.push({ arquivo, evento: null });
      continue;
    }
    const objeto = objetoEm(codigo, m.index! + m[0].length + abre[0].length - 1);
    const evento = /(?:^|[\s,{])["']?p_event["']?\s*:\s*["'`]([a-z_]+)["'`]/.exec(objeto);
    achadas.push({ arquivo, evento: evento ? evento[1] : null });
  }
  return achadas;
}

/** As chamadas em SQL (gatilho ou função que pontua) não têm evento conferível aqui: viram null. */
function chamadasNoSql(arquivo: string, sql: string): Chamada[] {
  const achadas: Chamada[] = [];
  for (const m of sql.matchAll(/apply_lead_score\s*\(/gi)) {
    const antes = sql.slice(Math.max(0, m.index! - 40), m.index!);
    // A definição da própria função não é chamada.
    if (/function\s+(public\.)?$/i.test(antes)) continue;
    achadas.push({ arquivo, evento: null });
  }
  return achadas;
}

function arquivos(pasta: string, aceita: (nome: string) => boolean): string[] {
  const lista: string[] = [];
  for (const nome of fs.readdirSync(pasta)) {
    const caminho = path.join(pasta, nome);
    if (fs.statSync(caminho).isDirectory()) lista.push(...arquivos(caminho, aceita));
    else if (aceita(nome)) lista.push(caminho);
  }
  return lista;
}

/** Toda chamada a `apply_lead_score`: nas functions, no app e nas migrations. */
function chamadasDaPontuacao(): Chamada[] {
  const codigo = (nome: string) => /\.(ts|tsx)$/.test(nome) && !/(_test\.ts|\.test\.tsx?)$/.test(nome);
  const ts = [...arquivos("supabase/functions", codigo), ...arquivos("src", codigo)];
  const sql = arquivos("supabase/migrations", (nome) => nome.endsWith(".sql"));
  return [
    ...ts.flatMap((a) => chamadasNoCodigo(a, fs.readFileSync(a, "utf8"))),
    ...sql.flatMap((a) => chamadasNoSql(a, fs.readFileSync(a, "utf8"))),
  ];
}

describe("os eventos da pontuação", () => {
  it("o leitor das chamadas pega o evento escrito e marca o que não dá para conferir", () => {
    const umaLinha = `await admin.rpc("apply_lead_score", { p_org: o, p_contact: c, p_event: "ai_qualified", p_channel: null });`;
    const variasLinhas = `await admin.rpc('apply_lead_score', {\n  p_org: o,\n  p_event: 'message_received',\n});`;
    const comAspas = `rpc("apply_lead_score", { "p_event": "conversation_started" })`;
    const deVariavel = `rpc("apply_lead_score", { p_org: o, p_event: tipo }); rpc("apply_lead_score", { p_event: "x_y" })`;
    const abreviado = `rpc("apply_lead_score", { p_org, p_event })`;
    const guardado = `rpc("apply_lead_score", argumentos)`;
    const eventos = (codigo: string) => chamadasNoCodigo("a.ts", codigo).map((c) => c.evento);
    expect(eventos(umaLinha)).toEqual(["ai_qualified"]);
    expect(eventos(variasLinhas)).toEqual(["message_received"]);
    expect(eventos(comAspas)).toEqual(["conversation_started"]);
    // A chamada de variável não pega emprestado o evento da chamada seguinte.
    expect(eventos(deVariavel)).toEqual([null, "x_y"]);
    expect(eventos(abreviado)).toEqual([null]);
    expect(eventos(guardado)).toEqual([null]);
    expect(chamadasNoSql("m.sql", "perform public.apply_lead_score(new.org_id, new.id, 'deal_created');")).toEqual([
      { arquivo: "m.sql", evento: null },
    ]);
    expect(chamadasNoSql("m.sql", "create or replace function public.apply_lead_score(p_org uuid)")).toEqual([]);
    expect(chamadasNoSql("m.sql", "grant execute on 'apply_lead_score', 'pick_lead_scoring_rule'")).toEqual([]);
  });

  it("toda chamada tem o evento escrito, e a lista dos que pontuam é exatamente a delas", () => {
    const chamadas = chamadasDaPontuacao();
    // Se a leitura quebrar, o teste não passa vazio.
    expect(chamadas.length).toBeGreaterThan(0);
    expect(chamadas.filter((c) => c.evento === null).map((c) => c.arquivo)).toEqual([]);
    expect(new Set(EVENTOS_QUE_PONTUAM.map((e) => e.value))).toEqual(new Set(chamadas.map((c) => c.evento)));
  });

  it("nenhum evento antigo está na lista dos que pontuam", () => {
    for (const tipo of Object.keys(EVENTOS_QUE_NAO_PONTUAM)) expect(eventoPontua(tipo)).toBe(false);
  });

  it("dá nome a cada evento, e 'Outro evento' ao desconhecido", () => {
    expect(rotuloDoEvento("message_received")).toBe("Mensagem recebida");
    expect(rotuloDoEvento("conversation_started")).toBe("Conversa nova");
    expect(rotuloDoEvento("ai_qualified")).toBe("A IA qualificou o contato");
    expect(rotuloDoEvento("email_opened")).toBe("E-mail aberto");
    expect(rotuloDoEvento("deal_created")).toBe("Negócio criado");
    expect(rotuloDoEvento("algo_novo")).toBe("Outro evento");
    expect(rotuloDoEvento("constructor")).toBe("Outro evento");
  });

  it("a regra da IA grava sem canal; as outras gravam o canal escolhido", () => {
    expect(canalDaRegra("ai_qualified", "whatsapp")).toBeNull();
    expect(canalDaRegra("message_received", "whatsapp")).toBe("whatsapp");
    expect(canalDaRegra("message_received", null)).toBeNull();
    expect(canalDaRegra("email_opened", "instagram")).toBe("instagram");
  });
});

describe("regraPontua", () => {
  it("vale o evento que pontua com o canal que a function usa", () => {
    expect(regraPontua({ event_type: "message_received", channel: "whatsapp" })).toBe(true);
    expect(regraPontua({ event_type: "message_received", channel: null })).toBe(true);
    expect(regraPontua({ event_type: "ai_qualified", channel: null })).toBe(true);
  });

  it("não vale o evento antigo, nem a regra da IA gravada com canal", () => {
    expect(regraPontua({ event_type: "email_opened", channel: null })).toBe(false);
    expect(regraPontua({ event_type: "ai_qualified", channel: "instagram" })).toBe(false);
  });
});

describe("useToggleScoringRule", () => {
  it("grava só o ligado, sem canal, nome, evento nem pontos", async () => {
    const { result } = renderHook(() => useToggleScoringRule(), { wrapper: montar() });
    await act(() => result.current.mutateAsync({ id: "r1", ativa: false }));
    const update = banco.chamadas.find((c) => c.metodo === "update");
    expect(update?.args[0]).toEqual({ is_active: false });
    expect(banco.chamadas.find((c) => c.metodo === "eq")?.args).toEqual(["id", "r1"]);
  });

  it("a falha do banco chega a quem chama, para a tela avisar", async () => {
    banco.erro = { message: "sem permissão" };
    const { result } = renderHook(() => useToggleScoringRule(), { wrapper: montar() });
    await expect(result.current.mutateAsync({ id: "r1", ativa: true })).rejects.toMatchObject({ message: "sem permissão" });
  });
});

describe("regraRepetida", () => {
  const regras = [
    { id: "r1", event_type: "message_received", channel: null },
    { id: "r2", event_type: "message_received", channel: "whatsapp" },
    { id: "r3", event_type: "ai_qualified", channel: null },
  ];

  it("todos os canais é igual a todos os canais, e cada canal é um", () => {
    expect(regraRepetida(regras, { event_type: "message_received", channel: null })).toBe(true);
    expect(regraRepetida(regras, { event_type: "message_received", channel: "whatsapp" })).toBe(true);
    expect(regraRepetida(regras, { event_type: "message_received", channel: "instagram" })).toBe(false);
    expect(regraRepetida(regras, { event_type: "conversation_started", channel: null })).toBe(false);
  });

  it("a regra da IA repete mesmo com um canal escolhido (ela grava sem canal)", () => {
    expect(regraRepetida(regras, { event_type: "ai_qualified", channel: "whatsapp" })).toBe(true);
  });

  it("a regra da IA gravada com canal (por SQL) conta como sem canal", () => {
    const antigas = [{ id: "r9", event_type: "ai_qualified", channel: "whatsapp" }];
    expect(regraRepetida(antigas, { event_type: "ai_qualified", channel: null })).toBe(true);
  });

  it("ao editar, a própria regra não conta", () => {
    expect(regraRepetida(regras, { id: "r1", event_type: "message_received", channel: null })).toBe(false);
    expect(regraRepetida(regras, { id: "r1", event_type: "message_received", channel: "whatsapp" })).toBe(true);
  });
});

describe("useSaveScoringRule", () => {
  it("a regra nova da IA vai sem canal, mesmo com um canal escolhido", async () => {
    const { result } = renderHook(() => useSaveScoringRule(), { wrapper: montar() });
    await act(() => result.current.mutateAsync({ label: "Qualificado", event_type: "ai_qualified", points: 20, channel: "whatsapp" }));
    const insert = banco.chamadas.find((c) => c.metodo === "insert");
    expect(insert?.args[0]).toMatchObject({ event_type: "ai_qualified", channel: null, points: 20 });
  });

  it("editar uma regra para a IA tira o canal, mesmo sem mandar o canal", async () => {
    const { result } = renderHook(() => useSaveScoringRule(), { wrapper: montar() });
    await act(() => result.current.mutateAsync({ id: "r1", label: "Qualificado", event_type: "ai_qualified", points: 20 }));
    const update = banco.chamadas.find((c) => c.metodo === "update");
    expect(update?.args[0]).toMatchObject({ event_type: "ai_qualified", channel: null });
  });

  it("ligar e desligar não mexe no canal", async () => {
    const { result } = renderHook(() => useSaveScoringRule(), { wrapper: montar() });
    await act(() => result.current.mutateAsync({ id: "r1", label: "Mensagem", event_type: "message_received", points: 5, is_active: false }));
    const update = banco.chamadas.find((c) => c.metodo === "update");
    expect(update?.args[0]).toEqual({ label: "Mensagem", event_type: "message_received", points: 5, is_active: false });
  });

  it("a regra repetida que o banco recusa vira a frase da tela, ao criar e ao editar", async () => {
    banco.erro = { code: "23505", message: "duplicate key value" };
    const { result } = renderHook(() => useSaveScoringRule(), { wrapper: montar() });
    await expect(result.current.mutateAsync({ label: "A", event_type: "message_received", points: 1, channel: null })).rejects.toThrow(REGRA_REPETIDA);
    await expect(result.current.mutateAsync({ id: "r1", label: "A", event_type: "message_received", points: 1, channel: null })).rejects.toThrow(REGRA_REPETIDA);
    await expect(result.current.mutateAsync({ label: "A", event_type: "ai_qualified", points: 1, channel: null })).rejects.toThrow(REGRA_REPETIDA_SEM_CANAL);
  });
});

describe("useScoreHistory", () => {
  it("lê os mais recentes primeiro, até o limite", async () => {
    const { result } = renderHook(() => useScoreHistory("c1", 10), { wrapper: montar() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(banco.chamadas.find((c) => c.metodo === "order")?.args).toEqual(["created_at", { ascending: false }]);
    expect(banco.chamadas.find((c) => c.metodo === "limit")?.args).toEqual([10]);
  });

  it("sem contato, não lê", () => {
    renderHook(() => useScoreHistory(null), { wrapper: montar() });
    expect(banco.chamadas).toEqual([]);
  });
});
