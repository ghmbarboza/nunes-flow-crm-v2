import { describe, expect, it } from "vitest";
import { FAQ_SECOES } from "./faq";

const respostas = () => FAQ_SECOES.flatMap((s) => s.faqs.map((f) => f.a));

describe("a ajuda descreve Configurações como a tela mostra", () => {
  it("os grupos na ordem da entrada de Configurações, com o Funil e os Canais", () => {
    const sobreAbas = respostas().find((a) => a.includes("um cartão por item"))!;
    const ordem = ["Conta (Seu perfil, Empresa, Usuários, Notificações)", "Vendas (Funil, Formulários, Importação, Pontuação)", "Atendimento (Canais, IA, Agenda, Respostas rápidas, E-mail)", "Automação (Automações, Campanhas, Biblioteca de modelos)", "Conexões (Integrações, API)", "Começar (Primeiros passos)"];
    const posicoes = ordem.map((t) => sobreAbas.indexOf(t));
    expect(posicoes.every((p) => p >= 0)).toBe(true);
    expect([...posicoes].sort((a, b) => a - b)).toEqual(posicoes);
  });

  it("os canais não são mais um card de Integrações, e nada aponta para os nomes antigos", () => {
    const todas = respostas().join("\n");
    expect(todas).not.toMatch(/card por serviço: canais/);
    expect(todas).toContain("Configurações · Canais");
    expect(todas).not.toMatch(/Captação|Inteligência/);
  });

  it("o Geral virou Seu perfil e Empresa: nenhuma resposta manda para o Geral, e Configurações não tem mais abas", () => {
    const todas = respostas().join("\n");
    expect(todas).not.toMatch(/Geral/);
    expect(respostas().find((a) => a.includes("um cartão por item"))).not.toMatch(/\babas?\b/);
    expect(todas).toContain("Configurações · Seu perfil");
    expect(todas).toContain("Configurações · Empresa");
  });
});

describe("a pontuação dos contatos na ajuda", () => {
  const PERGUNTA = "Como a pontuação dos contatos funciona?";
  const daPontuacao = () => FAQ_SECOES.flatMap((s) => s.faqs).find((f) => f.q === PERGUNTA);

  it("usa o nome Pontuação, e nenhuma pergunta ou resposta fala em Lead Scoring ou score", () => {
    const todas = FAQ_SECOES.flatMap((s) => s.faqs.flatMap((f) => [f.q, f.a])).join("\n");
    expect(todas).not.toMatch(/lead\s*scor|\bscore\b/i);
    expect(daPontuacao()).toBeDefined();
  });

  it("diz o que pontua hoje e onde ficam as regras e a ordem", () => {
    const resposta = daPontuacao()!.a;
    expect(resposta).toMatch(/manda uma mensagem/);
    expect(resposta).toMatch(/conversa nova/);
    expect(resposta).toMatch(/IA qualifica/);
    expect(resposta).toContain("Configurações · Pontuação");
    expect(resposta).toContain("Maior pontuação");
    // O que não pontua não aparece como exemplo.
    expect(resposta).not.toMatch(/abriu e-mail|respondeu no WhatsApp/);
    expect(resposta).not.toMatch(/—/);
  });
});
