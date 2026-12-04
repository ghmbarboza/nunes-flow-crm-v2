import { describe, it, expect, vi } from "vitest";
import jsonata from "jsonata";
import {
  type Avaliador, type Envelope, type Receita, executarEntrega, registrarFuncoes,
} from "../../supabase/functions/_shared/receita";
import {
  FORMATO_CONEXAO, MSG_SO_ADMIN_CHAVES, faixaDoId, guardarChave,
  type PortasGuardar, type RegistroDaChave,
} from "../../supabase/functions/store-api-key/nucleo";
import {
  AVISO_NAO_CONFERIDA, AVISO_NO_LIMITE, AVISO_SEM_ACESSO, AVISO_SEM_SALDO,
  MSG_ANTHROPIC_INDISPONIVEL, MSG_CHAVE_RECUSADA, type ConferenciaDaChave,
} from "../../supabase/functions/_shared/chaveAnthropic";

const ORG = "11111111-1111-4111-8111-111111111111";
// Quem chega ao núcleo já passou pelo usuarioAtivo: ativo, aprovado e com org.
const ADMIN = { userId: "aaaaaaaa-0000-4000-8000-000000000001", orgId: ORG, ehAdmin: true };
const MEMBRO = { userId: "bbbbbbbb-0000-4000-8000-000000000002", orgId: ORG, ehAdmin: false };
const CONEXAO_ID = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
const SERVICO = "conexao_1a2b3c4d";

interface Opcoes {
  /** As conexões da org: o segredo de cada uma e o id. */
  conexoes?: { id: string; segredo: string | null; org: string }[];
  leituraFalha?: boolean;
  cofreFalha?: boolean;
  registroFalha?: boolean;
  desativarFalha?: boolean;
  /** Zerar o conferida_em da conexão falha. */
  zerarFalha?: boolean;
  /** O que a Anthropic diz da chave (padrão: funciona). */
  conferencia?: ConferenciaDaChave;
  /** A conferência lança (defeito, não resposta da Anthropic). */
  conferenciaLanca?: boolean;
}

function falsas(o: Opcoes = {}) {
  const ordem: string[] = [];
  const conexoes = o.conexoes ?? [{ id: CONEXAO_ID, segredo: null, org: ORG }];
  const portas = {
    conexaoDaOrg: vi.fn<PortasGuardar["conexaoDaOrg"]>(async (org, servico) => {
      ordem.push("conferir");
      if (o.leituraFalha) throw new Error("leitura");
      // a mesma regra da consulta do index.ts: segredo igual, ou id dentro da faixa
      const faixa = faixaDoId(servico);
      return conexoes.some((c) => c.org === org && (c.segredo === servico || (!!faixa && c.id >= faixa.de && c.id <= faixa.ate)));
    }),
    conferirChaveDeIA: vi.fn<PortasGuardar["conferirChaveDeIA"]>(async () => {
      ordem.push("conferir-ia");
      if (o.conferenciaLanca) throw new Error("defeito");
      return o.conferencia ?? { situacao: "ok", guardar: true, texto: "" };
    }),
    gravarNoCofre: vi.fn<PortasGuardar["gravarNoCofre"]>(async () => {
      ordem.push("cofre");
      return o.cofreFalha ? { id: null, erro: "falhou" } : { id: "segredo-1" };
    }),
    registrar: vi.fn<PortasGuardar["registrar"]>(async () => {
      ordem.push("registrar");
      return !o.registroFalha;
    }),
    desativarOutros: vi.fn<PortasGuardar["desativarOutros"]>(async () => {
      ordem.push("desativar");
      return !o.desativarFalha;
    }),
    zerarConferencia: vi.fn<PortasGuardar["zerarConferencia"]>(async () => {
      ordem.push("zerar");
      return !o.zerarFalha;
    }),
  };
  return { portas: portas as PortasGuardar & typeof portas, ordem };
}

const corpo = (service_name: unknown, api_key: unknown = "chave-secreta", label: unknown = "Bling") => ({ service_name, api_key, label });

describe("store-api-key: sessão e parâmetros", () => {
  it("sem sessão: 401 e nada é gravado", async () => {
    const { portas } = falsas();
    const r = await guardarChave(null, corpo(SERVICO), portas);
    expect(r.status).toBe(401);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  it("sessão sem org: 401 e nada é gravado", async () => {
    const { portas } = falsas();
    const r = await guardarChave({ ...ADMIN, orgId: "" }, corpo(SERVICO), portas);
    expect(r.status).toBe(401);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  it.each([
    ["sem corpo", null],
    ["sem nome", corpo(undefined)],
    ["nome vazio", corpo("")],
    ["nome não texto", corpo(123)],
    ["sem chave", { service_name: SERVICO, label: "Bling" }],
    ["chave vazia", corpo(SERVICO, "")],
    ["chave não texto", corpo(SERVICO, { a: 1 })],
  ])("%s: 400", async (_n, entrada) => {
    const { portas } = falsas();
    const r = await guardarChave(ADMIN, entrada, portas);
    expect(r.status).toBe(400);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });
});

describe("store-api-key: chave de conexão (B-2)", () => {
  it("membro comum não guarda a chave da conexão (403), nem com o nome que lê na tabela", async () => {
    const { portas } = falsas();
    const r = await guardarChave(MEMBRO, corpo(SERVICO), portas);
    expect(r.status).toBe(403);
    expect(r.corpo.error).toMatch(/administradores/);
    expect(portas.conexaoDaOrg).not.toHaveBeenCalled();
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
    expect(portas.registrar).not.toHaveBeenCalled();
  });

  it.each([
    "conexao_",
    "CONEXAO_bling",
    "conexao_1a2b3c4",
    "conexao_1a2b3c4d5",
    "conexao_1a2b3c4g",
    "conexao_1a2b3c4d\n",
    "conexao__1a2b3c4",
    "conexao_bling",
    "conexao_1a2b3c4d,id.gte.0",
  ])("nome fora do formato (%j): 400, mesmo para admin", async (nome) => {
    const { portas } = falsas();
    const r = await guardarChave(ADMIN, corpo(nome), portas);
    expect(r.status).toBe(400);
    expect(portas.conexaoDaOrg).not.toHaveBeenCalled();
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  it.each(["CONEXAO_1a2b3c4d", "Conexao_1A2B3C4D", "conexao_1A2B3C4D"])("maiúsculas (%j): membro comum recebe 403, como no nome em minúsculas", async (nome) => {
    const { portas } = falsas();
    const r = await guardarChave(MEMBRO, corpo(nome), portas);
    expect(r.status).toBe(403);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
    expect(portas.registrar).not.toHaveBeenCalled();
  });

  it("maiúsculas: o admin guarda com o nome em minúsculas em todo lugar (conferência, cofre, registro, desativar)", async () => {
    const { portas, ordem } = falsas();
    const r = await guardarChave(ADMIN, corpo("CONEXAO_1A2B3C4D", "token", "Tiny"), portas);
    expect(r).toEqual({ status: 200, corpo: { success: true } });
    expect(ordem).toEqual(["conferir", "zerar", "cofre", "registrar", "desativar"]);
    expect(portas.zerarConferencia).toHaveBeenCalledWith(ORG, SERVICO);
    expect(portas.conexaoDaOrg).toHaveBeenCalledWith(ORG, SERVICO);
    expect(portas.gravarNoCofre).toHaveBeenCalledWith({ nome: `${SERVICO}_${ADMIN.userId}`, valor: "token", descricao: "Tiny" });
    expect(portas.registrar).toHaveBeenCalledWith(expect.objectContaining({ service_name: SERVICO }));
    expect(portas.desativarOutros).toHaveBeenCalledWith({ org_id: ORG, service_name: SERVICO, user_id: ADMIN.userId });
  });

  it("maiúsculas numa conexão de outra org: 404, nada gravado", async () => {
    const { portas } = falsas({ conexoes: [{ id: CONEXAO_ID, segredo: null, org: "outra-org" }] });
    const r = await guardarChave(ADMIN, corpo("CONEXAO_1A2B3C4D"), portas);
    expect(r.status).toBe(404);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  it("o formato é exatamente conexao_ + 8 hex minúsculos", () => {
    expect(FORMATO_CONEXAO.test("conexao_00000000")).toBe(true);
    expect(FORMATO_CONEXAO.test("conexao_ffffffff")).toBe(true);
    expect(FORMATO_CONEXAO.test(" conexao_1a2b3c4d")).toBe(false);
  });

  it("conexão de outra org: 404 e nada gravado", async () => {
    const { portas } = falsas({ conexoes: [{ id: CONEXAO_ID, segredo: SERVICO, org: "22222222-2222-4222-8222-222222222222" }] });
    const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(r.status).toBe(404);
    expect(portas.conexaoDaOrg).toHaveBeenCalledWith(ORG, SERVICO);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  it("nenhuma conexão com esse id: 404", async () => {
    const { portas } = falsas({ conexoes: [{ id: "9a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d", segredo: null, org: ORG }] });
    const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(r.status).toBe(404);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  it("acha a conexão pelo segredo gravado, mesmo sem o id na faixa", async () => {
    const { portas } = falsas({ conexoes: [{ id: "ffffffff-5e6f-4a1b-8c2d-3e4f5a6b7c8d", segredo: SERVICO, org: ORG }] });
    const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(r.status).toBe(200);
  });

  it("erro ao ler a conexão: 500, sem gravar", async () => {
    const { portas } = falsas({ leituraFalha: true });
    const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(r.status).toBe(500);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  it("admin da org: grava no cofre, registra com a org e desativa os outros registros da org para o serviço, nessa ordem", async () => {
    const { portas, ordem } = falsas();
    const r = await guardarChave(ADMIN, corpo(SERVICO, "token-do-tiny", "Tiny"), portas);
    expect(r).toEqual({ status: 200, corpo: { success: true } });
    expect(ordem).toEqual(["conferir", "zerar", "cofre", "registrar", "desativar"]);
    expect(portas.gravarNoCofre).toHaveBeenCalledWith({ nome: `${SERVICO}_${ADMIN.userId}`, valor: "token-do-tiny", descricao: "Tiny" });
    expect(portas.registrar).toHaveBeenCalledWith<[RegistroDaChave]>({
      user_id: ADMIN.userId, org_id: ORG, service_name: SERVICO, vault_secret_id: "segredo-1", label: "Tiny",
    });
    expect(portas.desativarOutros).toHaveBeenCalledWith({ org_id: ORG, service_name: SERVICO, user_id: ADMIN.userId });
  });

  it("falha no cofre: 500, sem registrar", async () => {
    const { portas } = falsas({ cofreFalha: true });
    const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(r.status).toBe(500);
    expect(portas.registrar).not.toHaveBeenCalled();
    expect(portas.desativarOutros).not.toHaveBeenCalled();
  });

  it("falha ao registrar: 500 e não desativa os outros (a chave anterior continua valendo)", async () => {
    const { portas } = falsas({ registroFalha: true });
    const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(r.status).toBe(500);
    expect(portas.desativarOutros).not.toHaveBeenCalled();
  });

  it("falha ao desativar os outros: 500 (o admin tenta de novo; tudo é idempotente)", async () => {
    const { portas } = falsas({ desativarFalha: true });
    const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(r.status).toBe(500);
  });

  it("chave nova da conexão: zera o conferida_em da conexão da org ANTES de gravar a chave (S6)", async () => {
    const { portas, ordem } = falsas();
    const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(r.status).toBe(200);
    expect(ordem.indexOf("zerar")).toBeGreaterThan(ordem.indexOf("conferir"));
    expect(ordem.indexOf("zerar")).toBeLessThan(ordem.indexOf("cofre"));
    expect(portas.zerarConferencia).toHaveBeenCalledWith(ORG, SERVICO);
  });

  it("não deu para zerar o conferida_em: 500 e nada mais muda (nem cofre, nem registro, nem desativar)", async () => {
    const { portas, ordem } = falsas({ zerarFalha: true });
    const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(r.status).toBe(500);
    expect(r.corpo.error).toMatch(/conferida/);
    expect(ordem).toEqual(["conferir", "zerar"]);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
    expect(portas.registrar).not.toHaveBeenCalled();
    expect(portas.desativarOutros).not.toHaveBeenCalled();
  });

  it("falha depois de zerar (cofre, registro, desativar): 500 e a conferência já estava zerada (só pede conferir de novo)", async () => {
    for (const o of [{ cofreFalha: true }, { registroFalha: true }, { desativarFalha: true }]) {
      const { portas, ordem } = falsas(o);
      const r = await guardarChave(ADMIN, corpo(SERVICO), portas);
      expect(r.status, JSON.stringify(o)).toBe(500);
      expect(ordem[1]).toBe("zerar");
      expect(portas.zerarConferencia).toHaveBeenCalledTimes(1);
    }
  });

  it("conexão de outra org: não mexe no conferida_em", async () => {
    const { portas } = falsas({ conexoes: [{ id: CONEXAO_ID, segredo: null, org: "outra-org" }] });
    await guardarChave(ADMIN, corpo(SERVICO), portas);
    expect(portas.zerarConferencia).not.toHaveBeenCalled();
  });
});

describe("store-api-key: faixa do id", () => {
  it("cobre só os ids que começam com os 8 hex", () => {
    const f = faixaDoId(SERVICO)!;
    expect(f).toEqual({ de: "1a2b3c4d-0000-0000-0000-000000000000", ate: "1a2b3c4d-ffff-ffff-ffff-ffffffffffff" });
    const dentro = (id: string) => id >= f.de && id <= f.ate;
    expect(dentro(CONEXAO_ID)).toBe(true);
    expect(dentro("1a2b3c4d-0000-4000-8000-000000000000")).toBe(true);
    expect(dentro("1a2b3c4c-ffff-4fff-bfff-ffffffffffff")).toBe(false);
    expect(dentro("1a2b3c4e-0000-4000-8000-000000000000")).toBe(false);
  });

  it("nome fora do formato não tem faixa", () => {
    expect(faixaDoId("conexao_bling")).toBeNull();
    expect(faixaDoId("anthropic")).toBeNull();
  });
});

describe("store-api-key: todo serviço é da empresa (OAUTH-2)", () => {
  const SERVICOS = [
    "anthropic", "OpenAI", "gemini", "resend", "nylas_client_id", "nylas_api_key", "google_client_id",
    "google_client_secret", "salesforce_client_id", "salesforce_client_secret", "twilio_account_sid",
    "twilio_auth_token", "elevenlabs", "bling_token", "qualquer_outro",
  ];

  it.each(SERVICOS)("membro comum (%s): 403 com a mensagem das chaves, nada gravado nem desligado", async (servico) => {
    const { portas } = falsas();
    const r = await guardarChave(MEMBRO, corpo(servico), portas);
    expect(r).toEqual({ status: 403, corpo: { error: MSG_SO_ADMIN_CHAVES } });
    expect(portas.conexaoDaOrg).not.toHaveBeenCalled();
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
    expect(portas.registrar).not.toHaveBeenCalled();
    expect(portas.desativarOutros).not.toHaveBeenCalled();
  });

  it("membro comum com parâmetros inválidos: 400 (a validação vem antes, sem gravar)", async () => {
    const { portas } = falsas();
    const r = await guardarChave(MEMBRO, corpo("elevenlabs", ""), portas);
    expect(r.status).toBe(400);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  // A chave da Anthropic é conferida antes de guardar: tem o describe dela, abaixo.
  it.each(SERVICOS.filter((s) => s !== "anthropic"))("admin (%s): grava, registra com a org e desliga os registros dos outros na org, nessa ordem", async (servico) => {
    const { portas, ordem } = falsas();
    const r = await guardarChave(ADMIN, { service_name: servico, api_key: "chave" }, portas);
    expect(r).toEqual({ status: 200, corpo: { success: true } });
    expect(ordem).toEqual(["cofre", "registrar", "desativar"]);
    expect(portas.conferirChaveDeIA).not.toHaveBeenCalled();
    expect(portas.conexaoDaOrg).not.toHaveBeenCalled();
    expect(portas.gravarNoCofre).toHaveBeenCalledWith({ nome: `${servico}_${ADMIN.userId}`, valor: "chave", descricao: servico });
    expect(portas.registrar).toHaveBeenCalledWith<[RegistroDaChave]>({
      user_id: ADMIN.userId, org_id: ORG, service_name: servico, vault_secret_id: "segredo-1", label: null,
    });
    expect(portas.desativarOutros).toHaveBeenCalledWith({ org_id: ORG, service_name: servico, user_id: ADMIN.userId });
  });

  it("admin: falha ao registrar dá 500 e não desliga a chave anterior", async () => {
    const { portas } = falsas({ registroFalha: true });
    const r = await guardarChave(ADMIN, corpo("elevenlabs"), portas);
    expect(r.status).toBe(500);
    expect(portas.desativarOutros).not.toHaveBeenCalled();
  });

  it("admin: falha ao desligar os outros dá 500 (repetir é seguro)", async () => {
    const { portas } = falsas({ desativarFalha: true });
    const r = await guardarChave(ADMIN, corpo("resend"), portas);
    expect(r.status).toBe(500);
    expect(r.corpo.error).toMatch(/desligar a anterior/);
  });

  it("admin: falha no cofre dá 500, sem registrar nem desligar", async () => {
    const { portas } = falsas({ cofreFalha: true });
    const r = await guardarChave(ADMIN, corpo("nylas_api_key"), portas);
    expect(r.status).toBe(500);
    expect(portas.registrar).not.toHaveBeenCalled();
    expect(portas.desativarOutros).not.toHaveBeenCalled();
  });

  it("sessão com ehAdmin ausente conta como membro (só true libera)", async () => {
    const { portas } = falsas();
    const r = await guardarChave({ userId: MEMBRO.userId, orgId: ORG } as unknown as typeof ADMIN, corpo("resend"), portas);
    expect(r.status).toBe(403);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });
});

describe("store-api-key: a chave da Anthropic é conferida antes de guardar", () => {
  const CHAVE = "sk-ant-teste-0123456789";
  const pedido = (api_key: unknown = CHAVE) => ({ service_name: "anthropic", api_key, label: "anthropic" });

  it("chave que funciona: confere, guarda e responde com a conferência", async () => {
    const { portas, ordem } = falsas();
    const r = await guardarChave(ADMIN, pedido(), portas);
    expect(r).toEqual({ status: 200, corpo: { success: true, conferencia: "ok" } });
    expect(ordem).toEqual(["conferir-ia", "cofre", "registrar", "desativar"]);
    expect(portas.conferirChaveDeIA).toHaveBeenCalledWith(CHAVE);
    expect(portas.gravarNoCofre).toHaveBeenCalledWith({ nome: `anthropic_${ADMIN.userId}`, valor: CHAVE, descricao: "anthropic" });
    expect(portas.registrar).toHaveBeenCalledWith(expect.objectContaining({ service_name: "anthropic", org_id: ORG }));
  });

  it("a chave guardada é a conferida: sem os espaços e a quebra de linha que vêm ao colar", async () => {
    const { portas } = falsas();
    await guardarChave(ADMIN, pedido(`  ${CHAVE}\n`), portas);
    expect(portas.conferirChaveDeIA).toHaveBeenCalledWith(CHAVE);
    expect(portas.gravarNoCofre).toHaveBeenCalledWith(expect.objectContaining({ valor: CHAVE }));
  });

  it("chave que a Anthropic recusa: 422 com o texto, e nada é gravado", async () => {
    const { portas, ordem } = falsas({ conferencia: { situacao: "recusada", guardar: false, texto: MSG_CHAVE_RECUSADA } });
    const r = await guardarChave(ADMIN, pedido(), portas);
    expect(r).toEqual({ status: 422, corpo: { error: MSG_CHAVE_RECUSADA, motivo: "chave_recusada" } });
    expect(ordem).toEqual(["conferir-ia"]);
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
    expect(portas.registrar).not.toHaveBeenCalled();
    expect(portas.desativarOutros).not.toHaveBeenCalled();
  });

  it("não deu para falar com a Anthropic: 503 com o texto, e nada é gravado (a chave anterior continua valendo)", async () => {
    const { portas, ordem } = falsas({ conferencia: { situacao: "indisponivel", guardar: false, texto: MSG_ANTHROPIC_INDISPONIVEL } });
    const r = await guardarChave(ADMIN, pedido(), portas);
    expect(r).toEqual({ status: 503, corpo: { error: MSG_ANTHROPIC_INDISPONIVEL, motivo: "anthropic_indisponivel" } });
    expect(ordem).toEqual(["conferir-ia"]);
    expect(portas.desativarOutros).not.toHaveBeenCalled();
  });

  it("a conferência lançou: o mesmo 503 de quando a Anthropic não responde, e nada é gravado", async () => {
    const { portas } = falsas({ conferenciaLanca: true });
    const r = await guardarChave(ADMIN, pedido(), portas);
    expect(r).toEqual({ status: 503, corpo: { error: MSG_ANTHROPIC_INDISPONIVEL, motivo: "anthropic_indisponivel" } });
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  it("chave só com espaços: 400, sem conferir nem gravar", async () => {
    const { portas } = falsas();
    const r = await guardarChave(ADMIN, pedido("  \n "), portas);
    expect(r.status).toBe(400);
    expect(portas.conferirChaveDeIA).not.toHaveBeenCalled();
    expect(portas.gravarNoCofre).not.toHaveBeenCalled();
  });

  it.each<[ConferenciaDaChave["situacao"], string]>([
    ["sem_saldo", AVISO_SEM_SALDO],
    ["sem_acesso", AVISO_SEM_ACESSO],
    ["no_limite", AVISO_NO_LIMITE],
    ["nao_conferida", AVISO_NAO_CONFERIDA],
  ])("chave certa com ressalva (%s): guarda e responde com o aviso", async (situacao, texto) => {
    const { portas, ordem } = falsas({ conferencia: { situacao, guardar: true, texto } });
    const r = await guardarChave(ADMIN, pedido(), portas);
    expect(r).toEqual({ status: 200, corpo: { success: true, conferencia: situacao, aviso: texto } });
    expect(ordem).toEqual(["conferir-ia", "cofre", "registrar", "desativar"]);
  });

  it("membro comum: 403 antes de conferir (ninguém usa o servidor para testar chave)", async () => {
    const { portas } = falsas();
    const r = await guardarChave(MEMBRO, pedido(), portas);
    expect(r).toEqual({ status: 403, corpo: { error: MSG_SO_ADMIN_CHAVES } });
    expect(portas.conferirChaveDeIA).not.toHaveBeenCalled();
  });

  it("sem sessão: 401 antes de conferir", async () => {
    const { portas } = falsas();
    expect((await guardarChave(null, pedido(), portas)).status).toBe(401);
    expect(portas.conferirChaveDeIA).not.toHaveBeenCalled();
  });

  it.each(["Anthropic", "ANTHROPIC", " anthropic ", "anthropic\n"])("nome digitado de outro jeito (%j): confere e guarda como \"anthropic\", o nome que a fila de IA lê", async (servico) => {
    const { portas } = falsas();
    const r = await guardarChave(ADMIN, { service_name: servico, api_key: CHAVE }, portas);
    expect(r).toEqual({ status: 200, corpo: { success: true, conferencia: "ok" } });
    expect(portas.conferirChaveDeIA).toHaveBeenCalledWith(CHAVE);
    expect(portas.gravarNoCofre).toHaveBeenCalledWith({ nome: `anthropic_${ADMIN.userId}`, valor: CHAVE, descricao: "anthropic" });
    expect(portas.registrar).toHaveBeenCalledWith(expect.objectContaining({ service_name: "anthropic" }));
    expect(portas.desativarOutros).toHaveBeenCalledWith({ org_id: ORG, service_name: "anthropic", user_id: ADMIN.userId });
  });

  it("outro serviço, mesmo de nome parecido, não é conferido: guarda como sempre", async () => {
    for (const servico of ["anthropic_admin", "minha anthropic", "openai", "gemini"]) {
      const { portas } = falsas();
      const r = await guardarChave(ADMIN, { service_name: servico, api_key: CHAVE }, portas);
      expect(r).toEqual({ status: 200, corpo: { success: true } });
      expect(portas.conferirChaveDeIA).not.toHaveBeenCalled();
      expect(portas.registrar).toHaveBeenCalledWith(expect.objectContaining({ service_name: servico }));
    }
  });

  it("conferida, mas o cofre falhou: 500 (sem dizer que guardou)", async () => {
    const { portas } = falsas({ cofreFalha: true });
    const r = await guardarChave(ADMIN, pedido(), portas);
    expect(r.status).toBe(500);
    expect(r.corpo.success).toBeUndefined();
    expect(portas.registrar).not.toHaveBeenCalled();
  });
});

// O lerSegredo do webhook-dispatcher (D-15) lança quando o get_org_api_key dá
// erro e devolve null só quando o segredo não existe. Aqui, o contrato do
// executor com essas duas saídas, e o `motivo` que o dispatcher passa adiante.
describe("webhook-dispatcher: leitura do cofre na entrega de receita (D-15)", () => {
  const avaliar: Avaliador = async (expressao, contexto) => {
    const e = jsonata(expressao);
    registrarFuncoes(e, contexto);
    return await e.evaluate(contexto);
  };
  const receita: Receita = {
    versao: 1, nome: "teste", base_url: "https://api.exemplo.com",
    auth: { tipo: "api_key", em: "header", nome: "X-Api-Key", segredo: SERVICO },
    eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/vendas", corpo: { id: "=evento.data.deal.id" } }] },
    teste: { evento: "deal.won", data: { deal: { id: "d1" } } },
  } as Receita;
  const envelope: Envelope = { id: "evt-1", event: "deal.won", org_id: ORG, occurred_at: "2026-11-09T12:00:00.000Z", source: "flowcrm", data: { deal: { id: "d1" } } };

  it("erro de leitura do cofre (lerSegredo lança): motivo outro, não definitivo, sem requisição", async () => {
    const fetch = vi.fn();
    const r = await executarEntrega(receita, envelope, {
      avaliar, fetch, lerSegredo: async () => { throw new Error("Não deu para ler o cofre agora."); },
    });
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("outro");
    expect(r.definitivo).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("segredo ausente (lerSegredo devolve null): chave_recusada, definitivo", async () => {
    const fetch = vi.fn();
    const r = await executarEntrega(receita, envelope, { avaliar, fetch, lerSegredo: async () => null });
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("chave_recusada");
    expect(r.definitivo).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
});
