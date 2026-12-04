import { describe, expect, it } from "vitest";
import { nomeDoServico } from "./nomeDoServico";

// "Chaves cadastradas" mostra o nome que a pessoa lê, nunca o nome técnico do cofre (INT-26).
describe("nomeDoServico", () => {
  it("as credenciais das integrações ganham o nome do provedor e do campo", () => {
    expect(nomeDoServico("twilio_account_sid")).toBe("Twilio: Account SID");
    expect(nomeDoServico("twilio_auth_token")).toBe("Twilio: Auth Token");
    expect(nomeDoServico("nylas_api_key")).toBe("Nylas: API Key");
    expect(nomeDoServico("salesforce_client_secret")).toBe("Salesforce: Consumer Secret");
    expect(nomeDoServico("google_client_id")).toBe("Google (Gmail): Client ID");
    expect(nomeDoServico("anthropic")).toBe("Anthropic (Claude)");
    expect(nomeDoServico("elevenlabs")).toBe("ElevenLabs");
  });

  it("os do catálogo de tutoriais usam o nome de lá; a grafia diferente também acha", () => {
    expect(nomeDoServico("stripe")).toBe("Stripe");
    expect(nomeDoServico("Resend")).toBe("Resend");
  });

  it("a chave do sistema da empresa e o segredo de receita ganham nome legível", () => {
    expect(nomeDoServico("conexao_1a2b3c4d", null, { conexao_1a2b3c4d: "Bling" })).toBe("Sistema da empresa: Bling");
    expect(nomeDoServico("gestor_erp", "receita: gestor_erp")).toBe("Integração: gestor_erp");
  });

  it("sem o nome do sistema, a chave da conexão leva o fim do id: duas chaves, dois nomes", () => {
    const a = nomeDoServico("conexao_1a2b3c4d");
    const b = nomeDoServico("conexao_5e6f7a8b", null, { conexao_1a2b3c4d: "Bling" });
    expect(a).toBe("Sistema da empresa (1a2b3c4d)");
    expect(b).toBe("Sistema da empresa (5e6f7a8b)");
    expect(nomeDoServico("conexao_")).toBe("Sistema da empresa");
  });

  it("o nome de um sistema não vale para outro serviço", () => {
    expect(nomeDoServico("anthropic", null, { anthropic: "Bling" })).toBe("Anthropic (Claude)");
    expect(nomeDoServico("meu_servico", null, { meu_servico: "Bling" })).toBe("meu_servico");
  });

  it("serviço desconhecido fica com o nome que a pessoa digitou", () => {
    expect(nomeDoServico("meu_servico")).toBe("meu_servico");
  });
});
