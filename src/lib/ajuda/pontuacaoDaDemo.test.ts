// Os dados de exemplo (supabase/functions/demo-data) gravam o histórico da pontuação,
// e a ficha do contato mostra esses motivos em "De onde vieram os pontos". O motivo
// precisa ser um dos que a plataforma grava hoje, senão a demo ensina o que não existe.
// A function é Deno e não roda no vitest: o teste lê o código-fonte.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EVENTOS_QUE_PONTUAM } from "@/hooks/useLeadScoring";
import { motivoNaTela } from "@/lib/pontuacao";

const codigo = readFileSync(resolve(__dirname, "../../../supabase/functions/demo-data/index.ts"), "utf8");
const bloco = /const SCORES = \[([\s\S]*?)\];/.exec(codigo)?.[1] ?? "";
const motivos = [...bloco.matchAll(/reason: "([^"]+)"/g)].map((m) => m[1]);

// O que as functions gravam: o nome da regra (mensagem e conversa) ou a frase da IA.
const MOTIVO_DA_IA = /^IA qualificou na conversa \(score \d+\)$/;
const rotulos = EVENTOS_QUE_PONTUAM.filter((e) => e.value !== "ai_qualified").map((e) => e.label);

describe("demo-data: o histórico da pontuação", () => {
  it("só grava motivos dos eventos que pontuam", () => {
    expect(motivos.length).toBeGreaterThan(0);
    for (const motivo of motivos) {
      expect(rotulos.includes(motivo) || MOTIVO_DA_IA.test(motivo), motivo).toBe(true);
    }
  });

  it("mostra os 3 eventos na ficha, com a IA em \"de 100\"", () => {
    expect(motivos).toContain("Mensagem recebida");
    expect(motivos).toContain("Conversa nova");
    expect(motivos).toContain("IA qualificou na conversa (score 82)");
    expect(motivos.map(motivoNaTela)).toContain("A IA qualificou o contato na conversa (82 de 100)");
  });

  it("não traz de volta os motivos antigos", () => {
    for (const antigo of ["Abriu email de proposta", "Respondeu no WhatsApp", "Participou de reunião", "Visitou a página de preços", "Negócio ganho"]) {
      expect(codigo).not.toContain(antigo);
    }
  });

  it("o total do contato com histórico é a soma do histórico", () => {
    expect(codigo).toMatch(/PONTOS_DO_HISTORICO\.set\(s\.contact, \(PONTOS_DO_HISTORICO\.get\(s\.contact\) \?\? 0\) \+ s\.points\)/);
    expect(codigo).toMatch(/lead_score: PONTOS_DO_HISTORICO\.get\(i\) \?\? /);
    // O mapa nasce antes de os contatos serem gravados.
    expect(codigo.indexOf("const PONTOS_DO_HISTORICO")).toBeLessThan(codigo.indexOf("const { data: contactRows"));
  });

  it("avisa a falha com o nome da tela", () => {
    expect(codigo).toContain("Falha ao inserir o histórico da pontuação: ${scoreErr.message}");
    expect(codigo).not.toMatch(/lead scoring/i);
  });
});
