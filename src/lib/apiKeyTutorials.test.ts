import { describe, expect, it } from "vitest";
import { API_KEY_TUTORIALS } from "./apiKeyTutorials";
import { PASSOS_DA_CHAVE } from "./chaveDaIA";

describe("tutorial da Anthropic", () => {
  const t = API_KEY_TUTORIALS.anthropic;

  it("usa os passos da chave e termina em colar e salvar", () => {
    expect(t.passos).toEqual([...PASSOS_DA_CHAVE, "Cole a chave no campo abaixo e salve."]);
  });

  it("tem o endereço e o aviso novos", () => {
    expect(t.url).toBe("https://platform.claude.com/docs/en/get-api-key");
    expect(t.aviso).toBe("A Anthropic cobra pelo uso, com crédito pré-pago. Sem crédito, as respostas saem pela IA da plataforma.");
  });
});

describe("tutorial da Meta", () => {
  const t = API_KEY_TUTORIALS.meta_whatsapp;

  it("começa pelo caso de uso do WhatsApp, como o guia em vídeo, sem o app do tipo Empresa", () => {
    expect(t.passos.slice(0, 2)).toEqual([
      "Acesse developers.facebook.com, crie um app e escolha o caso de uso do WhatsApp.",
      "Vincule a sua conta do WhatsApp Business ao app.",
    ]);
    expect(t.passos.join(" ")).not.toContain("tipo Empresa");
    expect(t.passos.length).toBeGreaterThanOrEqual(4);
    expect(t.passos.length).toBeLessThanOrEqual(6);
    for (const passo of t.passos) expect(passo).not.toContain("—");
  });

  it("usa o caminho de hoje (Casos de uso › Personalizar), escolhe o número da empresa e lembra de publicar o app", () => {
    const ids = t.passos.find((p) => p.includes("Phone Number ID"));
    expect(ids).toContain("Casos de uso › Personalizar › Configuração da API");
    expect(ids).toContain("(não o de teste)");
    expect(t.passos[t.passos.length - 1]).toContain("publique o app no modo Ao vivo");
  });

  it("pede a chave secreta do app depois do token e antes de colar os dados", () => {
    const segredo = "Em Configurações do app › Básico, clique em Mostrar e copie a chave secreta do app.";
    const iSegredo = t.passos.indexOf(segredo);
    const iToken = t.passos.findIndex((p) => p.startsWith("Gere um token de acesso permanente"));
    const iColar = t.passos.findIndex((p) => p.startsWith("Cole os dados aqui"));
    expect(t.passos).toHaveLength(6);
    expect(iToken).toBeGreaterThanOrEqual(0);
    expect(iSegredo).toBe(iToken + 1);
    expect(iColar).toBe(iSegredo + 1);
  });
});

describe("tutorial do Cal.com", () => {
  const t = API_KEY_TUTORIALS.calcom;
  const texto = [...t.passos, t.aviso ?? ""].join(" ");

  it("o caminho em português, como a dica do cartão, sem a seta nem o menu em inglês", () => {
    expect(texto).toContain("Configurações › Desenvolvedor › Webhooks");
    expect(texto).not.toMatch(/Settings|Developer|→/);
  });

  it("marca só a reserva criada e pede a chave secreta do aviso", () => {
    expect(texto).toContain("reserva criada");
    expect(texto).not.toMatch(/cancelad/);
    expect(t.passos.some((p) => p.includes("chave secreta do aviso no campo da chave secreta"))).toBe(true);
  });

  it("salva o link antes de cadastrar o aviso: a chave secreta nasce no salvar", () => {
    const iSalvar = t.passos.findIndex((p) => p.startsWith("Cole o link aqui e salve"));
    const iSegredo = t.passos.findIndex((p) => p.startsWith("Cole a chave secreta"));
    expect(iSalvar).toBeGreaterThanOrEqual(0);
    expect(iSalvar).toBeLessThan(iSegredo);
  });
});

describe("todos os tutoriais", () => {
  it("não têm travessão nos passos nem no aviso", () => {
    for (const [chave, t] of Object.entries(API_KEY_TUTORIALS)) {
      for (const passo of t.passos) expect(passo, chave).not.toContain("—");
      if (t.aviso) expect(t.aviso, chave).not.toContain("—");
    }
  });
});
