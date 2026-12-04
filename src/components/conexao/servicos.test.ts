import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O que de fato fala com o banco e com as functions (`criarServicosReais`), com
 * um cliente do Supabase falso: cada consulta é gravada (tabela, operação,
 * valores, filtros) e respondida por `responder`.
 */

interface Chamada {
  tabela: string;
  op: "select" | "insert" | "update";
  colunas: string | null;
  valores: Record<string, unknown> | null;
  filtros: Record<string, unknown>;
}

const falso = vi.hoisted(() => ({
  chamadas: [] as Chamada[],
  responder: (_c: Chamada): { data: unknown; error: unknown } => ({ data: null, error: null }),
  invocar: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    const c: Chamada = { tabela, op: "select", colunas: null, valores: null, filtros: {} };
    const q = {
      select(cols?: string) { if (c.op === "select") c.colunas = cols ?? "*"; return q; },
      insert(v: Record<string, unknown>) { c.op = "insert"; c.valores = v; return q; },
      update(v: Record<string, unknown>) { c.op = "update"; c.valores = v; return q; },
      eq(k: string, v: unknown) { c.filtros[k] = v; return q; },
      is(k: string, v: unknown) { c.filtros[`${k}:is`] = v; return q; },
      order() { return q; },
      limit() { return q; },
      maybeSingle() { return q; },
      single() { return q; },
      then<T>(ok: (r: { data: unknown; error: unknown }) => T, falha?: (e: unknown) => T) {
        falso.chamadas.push(c);
        return Promise.resolve().then(() => falso.responder(c)).then(ok, falha);
      },
    };
    return q;
  };
  return { supabase: { from, functions: { invoke: (...a: unknown[]) => falso.invocar(...a) } } };
});

import { criarServicosReais, desconectarConexao, ErroServico, type LinhaConexao } from "./servicos";

const ID = "abcdef12-3456-7890-abcd-ef1234567890";
const linha = (extra: Partial<LinhaConexao> = {}): LinhaConexao => ({
  id: ID, nome: "Tiny", sistema: "tiny", status: "conectando", jornada: {}, liberacoes: {}, origem: "conversa", segredo: null, webhook_endpoint_id: null, ...extra,
});
const s = criarServicosReais();
const updates = () => falso.chamadas.filter((c) => c.op === "update");
const inserts = () => falso.chamadas.filter((c) => c.op === "insert");

/** A resposta fora de 2xx como o supabase-js entrega: o corpo fica em `context`. */
const http = (status: number, corpo: unknown) => ({ data: null, error: new FunctionsHttpError(new Response(JSON.stringify(corpo), { status })) });

beforeEach(() => {
  falso.chamadas = [];
  falso.responder = () => ({ data: null, error: null });
  falso.invocar.mockReset();
});

describe("servicos: a linha da conexão", () => {
  it("carregar pelo id lê origem e segredo; a linha ligada diz se a receita do destino tem leituras", async () => {
    falso.responder = (c) =>
      c.tabela === "webhook_endpoints"
        ? { data: { recipe: { leituras: { clientes: { passo: {} } } } }, error: null }
        : { data: linha({ status: "conectada", webhook_endpoint_id: "ep-1", segredo: "conexao_abcdef12" }), error: null };
    const l = await s.carregar({ orgId: "org-1", ferramentaId: ID });
    expect(falso.chamadas[0].colunas).toContain("origem");
    expect(falso.chamadas[0].colunas).toContain("segredo");
    expect(falso.chamadas[0].filtros).toEqual({ id: ID, org_id: "org-1" });
    expect(falso.chamadas[1]).toMatchObject({ tabela: "webhook_endpoints", filtros: { id: "ep-1" } });
    expect(l?.temLeituras).toBe(true);

    falso.responder = (c) =>
      c.tabela === "webhook_endpoints"
        ? { data: { recipe: { eventos: {} } }, error: null }
        : { data: linha({ status: "conectada", origem: "studio", webhook_endpoint_id: "ep-1" }), error: null };
    expect((await s.carregar({ orgId: "org-1", ferramentaId: ID }))?.temLeituras).toBe(false);
  });

  it("B1: garantirLinha acha o sistema já ligado e não grava nada nele", async () => {
    falso.responder = (c) => (c.op === "select" && c.filtros.sistema === "tiny" ? { data: linha({ status: "conectada", segredo: "conexao_abcdef12" }), error: null } : { data: null, error: null });
    const r = await s.garantirLinha({ orgId: "org-1", atual: null, sistema: "tiny", nome: "Tiny" });
    expect(r.id).toBe(ID);
    expect(r.conectada?.status).toBe("conectada");
    expect(updates()).toHaveLength(0);
    expect(inserts()).toHaveLength(0);
  });

  it("B1: a linha do Studio achada pelo nome também não é tocada", async () => {
    falso.responder = (c) => (c.op === "select" && c.filtros.nome_normalizado === "bling" ? { data: linha({ nome: "Bling", sistema: null, status: "conectada", origem: "studio" }), error: null } : { data: null, error: null });
    const r = await s.garantirLinha({ orgId: "org-1", atual: null, sistema: "bling", nome: "Bling" });
    expect(r.conectada?.origem).toBe("studio");
    expect(updates()).toHaveLength(0);
  });

  it("reaproveita a linha em andamento (status conectando) e cria quando não há", async () => {
    falso.responder = (c) =>
      c.op === "select" && c.filtros.sistema === "tiny" ? { data: linha({ status: "a_conectar" }), error: null }
        : c.op === "update" ? { data: [{ id: ID }], error: null } : { data: null, error: null };
    expect(await s.garantirLinha({ orgId: "org-1", atual: null, sistema: "tiny", nome: "Tiny" })).toEqual({ id: ID, conectada: null });
    expect(updates()[0]).toMatchObject({ valores: { nome: "Tiny", sistema: "tiny", tipo: "erp", status: "conectando" }, filtros: { id: ID } });

    falso.chamadas = [];
    falso.responder = (c) => (c.op === "insert" ? { data: { id: "novo" }, error: null } : { data: null, error: null });
    expect(await s.garantirLinha({ orgId: "org-1", atual: null, sistema: null, nome: "Sankhya" })).toEqual({ id: "novo", conectada: null });
    expect(inserts()[0].valores).toMatchObject({ org_id: "org-1", nome: "Sankhya", sistema: null, origem: "conversa", status: "conectando" });
  });

  it("D15: o nome já usado por outra linha (23505) grava sem o nome", async () => {
    let vez = 0;
    falso.responder = (c) => {
      if (c.op === "select" && c.filtros.sistema === "tiny") return { data: linha({ status: "a_conectar" }), error: null };
      if (c.op === "update") return vez++ === 0 ? { data: null, error: { code: "23505", message: "duplicate key" } } : { data: [{ id: ID }], error: null };
      return { data: null, error: null };
    };
    await s.garantirLinha({ orgId: "org-1", atual: null, sistema: "tiny", nome: "Tiny" });
    expect(updates()[1].valores).toEqual({ sistema: "tiny", status: "conectando" });
  });

  it("C11/D16: sem a tabela vira sem_tabela; a internet caída vira rede (não \"outro\")", async () => {
    falso.responder = () => ({ data: null, error: { code: "PGRST205", message: "Could not find the table 'public.ferramentas_da_empresa'" } });
    await expect(s.carregar({ orgId: "org-1", ferramentaId: null })).rejects.toMatchObject({ motivo: "sem_tabela" });
    await expect(s.garantirLinha({ orgId: "org-1", atual: null, sistema: "tiny", nome: "Tiny" })).rejects.toMatchObject({ motivo: "sem_tabela" });
    falso.responder = () => ({ data: null, error: { code: "", message: "TypeError: Failed to fetch" } });
    await expect(s.carregar({ orgId: "org-1", ferramentaId: ID })).rejects.toMatchObject({ motivo: "rede" });
  });

  it("C3: gravar a jornada relê o banco e guarda as chaves do servidor", async () => {
    falso.responder = (c) =>
      c.op === "select" ? { data: { status: "conectando", jornada: { v: 1, passo: "manual", primeira_venda_avisada_em: "2026-11-06T09:00:00Z" } }, error: null }
        : { data: [{ id: ID }], error: null };
    await s.gravarLinha(ID, { jornada: { v: 1, passo: "chave", sistema: { id: "tiny", nome: "Tiny" } } });
    expect(falso.chamadas[0]).toMatchObject({ op: "select", colunas: "status, jornada", filtros: { id: ID } });
    expect(updates()[0].valores).toEqual({
      jornada: { v: 1, passo: "chave", sistema: { id: "tiny", nome: "Tiny" }, primeira_venda_avisada_em: "2026-11-06T09:00:00Z" },
    });
  });

  it("C3: na linha já ligada, a jornada não é gravada (as liberações, sim)", async () => {
    falso.responder = (c) => (c.op === "select" ? { data: { status: "conectada", jornada: { primeira_venda_avisada_em: "x" } }, error: null } : { data: [{ id: ID }], error: null });
    await s.gravarLinha(ID, { jornada: { v: 1, passo: "abertura" } });
    expect(updates()).toHaveLength(0);
    await s.gravarLinha(ID, { jornada: { v: 1, passo: "fim" }, liberacoes: { ver: ["clientes"] } });
    expect(updates()[0].valores).toEqual({ liberacoes: { ver: ["clientes"] } });
  });

  it("UPDATE que não atinge linha é falha", async () => {
    falso.responder = (c) => (c.op === "select" ? { data: { status: "conectando", jornada: {} }, error: null } : { data: [], error: null });
    await expect(s.gravarLinha(ID, { liberacoes: {} })).rejects.toBeInstanceOf(ErroServico);
  });
});

describe("servicos: as functions", () => {
  it("o corpo de cada chamada", async () => {
    falso.invocar.mockResolvedValue({ data: { ok: true, webhook_endpoint_id: "d1", url: "https://bling", encontrado: false, documentos: [], areas: {} }, error: null });
    await s.analisar({ sistema: "tiny", sistema_nome: "Tiny", ferramenta_id: ID });
    await s.procurarManual({ sistema_nome: "Sankhya", url: "https://x.com" });
    await s.preparar({ ferramenta_id: ID, receita: { versao: 1 }, hosts: ["api.x.com"], assinatura: "ass" });
    await s.conferir({ ferramenta_id: ID });
    await s.ativar({ ferramenta_id: ID });
    await s.desconectar({ ferramenta_id: ID });
    await s.iniciarAutorizacao({ ferramenta_id: ID, app_origin: "https://app" });
    await s.guardarChave({ servico: "conexao_abcdef12", valor: "segredo", rotulo: "Tiny (conexão)" });
    expect(falso.invocar.mock.calls).toEqual([
      ["integration-studio", { body: { action: "analisar", sistema: "tiny", sistema_nome: "Tiny", ferramenta_id: ID } }],
      ["integration-studio", { body: { action: "procurar_manual", sistema_nome: "Sankhya", url: "https://x.com" } }],
      ["conexao", { body: { action: "preparar", ferramenta_id: ID, receita: { versao: 1 }, hosts: ["api.x.com"], assinatura: "ass" } }],
      ["conexao", { body: { action: "conferir", ferramenta_id: ID } }],
      ["conexao", { body: { action: "ativar", ferramenta_id: ID } }],
      ["conexao", { body: { action: "desconectar", ferramenta_id: ID } }],
      ["conexao-oauth", { body: { action: "iniciar", ferramenta_id: ID, app_origin: "https://app" } }],
      ["store-api-key", { body: { service_name: "conexao_abcdef12", api_key: "segredo", label: "Tiny (conexão)" } }],
    ]);
  });

  it("resposta fora de 2xx com ok:false e motivo volta como dado; sem motivo vira ErroServico com o status e o erro", async () => {
    falso.invocar.mockResolvedValueOnce(http(422, { ok: false, motivo: "chave_recusada", area: "clientes", erro: "x" }));
    expect(await s.conferir({ ferramenta_id: ID })).toEqual({ ok: false, motivo: "chave_recusada", area: "clientes", erro: "x" });

    falso.invocar.mockResolvedValueOnce(http(500, { ok: false, erro: "A conexão com o Bling ainda não foi configurada pela equipe do Flow CRM." }));
    const e = await s.iniciarAutorizacao({ ferramenta_id: ID, app_origin: "https://app" }).catch((x) => x);
    expect(e).toBeInstanceOf(ErroServico);
    expect(e).toMatchObject({ motivo: "outro", status: 500, erro: "A conexão com o Bling ainda não foi configurada pela equipe do Flow CRM." });
  });

  it("a internet caída é rede", async () => {
    falso.invocar.mockResolvedValueOnce({ data: null, error: new FunctionsFetchError(new Error("Failed to fetch")) });
    await expect(s.conferir({ ferramenta_id: ID })).rejects.toMatchObject({ motivo: "rede" });
    falso.invocar.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(s.analisar({ sistema: null, sistema_nome: "X", ferramenta_id: ID })).rejects.toMatchObject({ motivo: "rede" });
  });

  it("C8: preparar recusado com os pontos a corrigir é receita_invalida (com os erros); sem motivo, outro", async () => {
    falso.invocar.mockResolvedValueOnce({ data: { ok: false, erro: "a receita tem pontos a corrigir", erros: ["base_url ausente"] }, error: null });
    await expect(s.preparar({ ferramenta_id: ID, receita: {} })).rejects.toMatchObject({ motivo: "receita_invalida", erros: ["base_url ausente"], erro: "a receita tem pontos a corrigir" });
    falso.invocar.mockResolvedValueOnce({ data: { ok: false, erro: "Não achei esta conexão." }, error: null });
    await expect(s.preparar({ ferramenta_id: ID, receita: {} })).rejects.toMatchObject({ motivo: "outro" });
    falso.invocar.mockResolvedValueOnce({ data: { ok: false }, error: null });
    await expect(s.ativar({ ferramenta_id: ID })).rejects.toMatchObject({ motivo: "outro" });
  });

  it("C7: iniciar sem url leva o erro do servidor", async () => {
    falso.invocar.mockResolvedValueOnce({ data: { ok: false, erro: "Este sistema não conecta por autorização." }, error: null });
    await expect(s.iniciarAutorizacao({ ferramenta_id: ID, app_origin: "x" })).rejects.toMatchObject({ motivo: "nao_abriu", erro: "Este sistema não conecta por autorização." });
  });

  it("OAuth: finalizar manda state e code; ok:false com motivo (também fora de 2xx) volta como dado; nunca rejeita", async () => {
    falso.invocar.mockResolvedValueOnce({ data: { ok: true }, error: null });
    expect(await s.finalizarAutorizacao({ state: "st", code: "cd" })).toEqual({ ok: true });
    expect(falso.invocar).toHaveBeenLastCalledWith("conexao-oauth", { body: { action: "finalizar", state: "st", code: "cd" } });
    falso.invocar.mockResolvedValueOnce(http(403, { ok: false, motivo: "outra_pessoa" }));
    expect(await s.finalizarAutorizacao({ state: "st", code: "cd" })).toEqual({ ok: false, motivo: "outra_pessoa" });
    falso.invocar.mockResolvedValueOnce(http(400, { ok: false, motivo: "expirou" }));
    expect(await s.finalizarAutorizacao({ state: "st", code: "cd" })).toEqual({ ok: false, motivo: "expirou" });
    falso.invocar.mockResolvedValueOnce(http(500, { erro: "quebrou" }));
    expect(await s.finalizarAutorizacao({ state: "st", code: "cd" })).toEqual({ ok: false, motivo: "outro" });
    falso.invocar.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await s.finalizarAutorizacao({ state: "st", code: "cd" })).toEqual({ ok: false, motivo: "rede" });
  });

  it.each(["sem_aplicativo", "sem_endereco"] as const)("OAuth: iniciar com %s vira o próprio motivo (não nao_abriu), com o que o servidor disse", async (motivo) => {
    falso.invocar.mockResolvedValueOnce(http(400, { ok: false, motivo, erro: "o servidor disse" }));
    await expect(s.iniciarAutorizacao({ ferramenta_id: ID, app_origin: "x" })).rejects.toMatchObject({ motivo, erro: "o servidor disse" });
  });

  it("OAuth: iniciar com um motivo que o servidor não manda mais (origem_nao_configurada) é nao_abriu", async () => {
    falso.invocar.mockResolvedValueOnce(http(400, { ok: false, motivo: "origem_nao_configurada", erro: "x" }));
    await expect(s.iniciarAutorizacao({ ferramenta_id: ID, app_origin: "x" })).rejects.toMatchObject({ motivo: "nao_abriu" });
  });

  it("OAuth: finalizar com credenciais_recusadas volta como dado", async () => {
    falso.invocar.mockResolvedValueOnce({ data: { ok: false, motivo: "credenciais_recusadas" }, error: null });
    expect(await s.finalizarAutorizacao({ state: "st", code: "cd" })).toEqual({ ok: false, motivo: "credenciais_recusadas" });
  });

  it("guarda do domínio: preparar recusado e ativar sem conferir viram o próprio motivo", async () => {
    falso.invocar.mockResolvedValueOnce({ data: { ok: false, motivo: "dominio_nao_aprovado", erro: "o endereço não é o conferido", erros: ["host fora do aprovado: mau.app"] }, error: null });
    await expect(s.preparar({ ferramenta_id: ID, receita: {} })).rejects.toMatchObject({ motivo: "dominio_nao_aprovado", erros: ["host fora do aprovado: mau.app"] });
    falso.invocar.mockResolvedValueOnce({ data: { ok: false, motivo: "falta_conferir", erro: "falta conferir" }, error: null });
    await expect(s.ativar({ ferramenta_id: ID })).rejects.toMatchObject({ motivo: "falta_conferir" });
  });

  it("corrigir manda a conexão, os hosts e a assinatura; devolve a receita com os dela (e nada do resto do corpo)", async () => {
    falso.invocar.mockResolvedValueOnce({ data: { ok: true, receita: { versao: 2 }, hosts: ["api.x.com", 3], assinatura: "nova", diagnostico: "d" }, error: null });
    const pedido = { ferramenta: "X", objetivo: "o", eventos: [], documentos: [], receita: { versao: 1 }, trace: [], erro: null, ferramenta_id: ID, hosts: ["api.x.com"], assinatura: "velha" };
    expect(await s.corrigir(pedido)).toEqual({ receita: { versao: 2 }, hosts: ["api.x.com"], assinatura: "nova" });
    expect(falso.invocar).toHaveBeenLastCalledWith("integration-studio", { body: { action: "corrigir", ...pedido } });
    // Recusado pela guarda (403 com motivo): sem receita, sem assinatura.
    falso.invocar.mockResolvedValueOnce(http(403, { ok: false, motivo: "dominio_nao_aprovado", erro: "x" }));
    expect(await s.corrigir(pedido)).toEqual({ receita: null });
  });

  it("preparar com ja_conectada (destino de outra origem) vira o próprio motivo", async () => {
    falso.invocar.mockResolvedValueOnce(http(409, { ok: false, motivo: "ja_conectada" }));
    await expect(s.preparar({ ferramenta_id: ID, receita: {} })).rejects.toMatchObject({ motivo: "ja_conectada" });
  });

  it("desconectarConexao (usado em Integrações) falha quando o servidor não confirma", async () => {
    falso.invocar.mockResolvedValueOnce({ data: { ok: false, erro: "Não deu" }, error: null });
    await expect(desconectarConexao(ID)).rejects.toBeInstanceOf(ErroServico);
  });
});
