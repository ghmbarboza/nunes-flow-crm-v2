// validate-api-key (supabase/functions/validate-api-key/nucleo.ts, edge-b 3):
// a chave lida pela get_org_api_key só vale se não for vazia nem a marca que
// a delete-api-key deixa no cofre.
import { describe, it, expect } from "vitest";
import {
  chaveConfigurada,
  respostaDaConferencia,
  MSG_TESTE_INDISPONIVEL,
  MSG_TESTE_NAO_CONFERIDA,
} from "../../supabase/functions/validate-api-key/nucleo";
import type { ConferenciaDaChave } from "../../supabase/functions/_shared/chaveAnthropic";

describe("chaveConfigurada", () => {
  it("nulo, vazio ou só espaço: sem chave", () => {
    expect(chaveConfigurada(null)).toBeNull();
    expect(chaveConfigurada(undefined)).toBeNull();
    expect(chaveConfigurada("")).toBeNull();
    expect(chaveConfigurada("   ")).toBeNull();
    expect(chaveConfigurada(42)).toBeNull();
  });

  it("a marca da delete-api-key ({\"apagada\":true}): sem chave", () => {
    expect(chaveConfigurada(JSON.stringify({ apagada: true }))).toBeNull();
    expect(chaveConfigurada(' {"apagada": true} ')).toBeNull();
  });

  it("chave de verdade volta sem espaço nas pontas", () => {
    expect(chaveConfigurada(" sk_live_123 ")).toBe("sk_live_123");
  });

  it("JSON que não é a marca continua sendo chave (ex.: credencial do Bling)", () => {
    const json = JSON.stringify({ client_id: "a", client_secret: "b" });
    expect(chaveConfigurada(json)).toBe(json);
    expect(chaveConfigurada(JSON.stringify({ apagada: false }))).toBe(JSON.stringify({ apagada: false }));
    expect(chaveConfigurada("{não é json")).toBe("{não é json");
  });
});

describe("respostaDaConferencia", () => {
  const conf = (situacao: ConferenciaDaChave["situacao"], texto = ""): ConferenciaDaChave => ({
    situacao, guardar: situacao !== "recusada" && situacao !== "indisponivel", texto,
  });

  it("ok: valid, sem aviso", () => {
    expect(respostaDaConferencia(conf("ok"))).toEqual({ status: "valid" });
  });

  it.each(["sem_saldo", "sem_acesso", "no_limite"] as const)(
    "%s: valid com o texto como aviso",
    (situacao) => {
      expect(respostaDaConferencia(conf(situacao, "texto de teste"))).toEqual({ status: "valid", aviso: "texto de teste" });
    },
  );

  it("nao_conferida: valid com o texto do teste (o da hora de guardar mandaria testar aqui mesmo)", () => {
    expect(respostaDaConferencia(conf("nao_conferida", "Teste em Configurações › Integrações"))).toEqual({ status: "valid", aviso: MSG_TESTE_NAO_CONFERIDA });
    expect(MSG_TESTE_NAO_CONFERIDA).not.toContain("Configurações");
  });

  it("recusada: invalid, sem aviso", () => {
    expect(respostaDaConferencia(conf("recusada", "x"))).toEqual({ status: "invalid" });
  });

  it("indisponivel: error com a mensagem do teste (sem 'não foi guardada')", () => {
    const r = respostaDaConferencia(conf("indisponivel", "x"));
    expect(r).toEqual({ status: "error", aviso: MSG_TESTE_INDISPONIVEL });
    expect(MSG_TESTE_INDISPONIVEL).not.toContain("não foi guardada");
  });
});
