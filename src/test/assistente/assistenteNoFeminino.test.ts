// A assistente tem rosto de mulher (o mesmo do onboarding): nas telas, ela é "a assistente".
// Guarda contra a volta das frases no masculino. Os textos da IA (a function) ficam como estão,
// por decisão do Pedro (19/11), e "o assistente de configuração" é o onboarding, não ela.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TEXTO_DO_MOTIVO } from "@/lib/assistente/propostas";

const RAIZ = resolve(__dirname, "../..");
function arquivos(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return nome === "integrations" ? [] : arquivos(caminho);
    return /\.(ts|tsx)$/.test(nome) && !/\.test\.(ts|tsx)$/.test(nome) ? [caminho] : [];
  });
}

const ANTIGAS = [
  "Pergunte ao assistente",
  "Pergunta para o assistente",
  "Ele consulta os dados",
  "ele consulta os dados",
  "conversas anteriores do assistente",
  "Peça uma nova ao assistente",
  "Fechar o assistente",
  "O assistente não respondeu",
  "Pelo assistente",
  "Parei de abrir sozinho",
];

describe("a assistente no feminino, nas telas", () => {
  it("nenhum texto do app usa as frases antigas no masculino", () => {
    const achadas = arquivos(RAIZ).flatMap((arquivo) => {
      const texto = readFileSync(arquivo, "utf8");
      return ANTIGAS.filter((frase) => texto.includes(frase)).map((frase) => `${arquivo.slice(RAIZ.length + 1)}: ${frase}`);
    });
    expect(achadas).toEqual([]);
  });

  it("as recusas da proposta mandam pedir à assistente", () => {
    expect(TEXTO_DO_MOTIVO.nao_encontrada).toBe("Não encontrei esta proposta. Peça uma nova à assistente.");
    expect(TEXTO_DO_MOTIVO.falhou).toBe("Esta proposta não ficou pronta. Peça uma nova à assistente.");
  });

  it("a busca sem resultado da Central de ajuda manda perguntar à assistente", () => {
    const pagina = readFileSync(resolve(RAIZ, "pages/HelpPage.tsx"), "utf8");
    expect(pagina).toContain("Pergunte à assistente, ela consulta os dados da sua conta.");
  });
});
