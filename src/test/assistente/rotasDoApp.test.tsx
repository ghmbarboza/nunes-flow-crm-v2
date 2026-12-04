// As duas listas de rotas: ROTAS_DO_APP (a function tira o link do que não é tela) e TELAS
// (o RespostaMarkdown só faz link do que é tela). Se uma rota nova entrar numa lista e não
// na outra, o link some no meio do caminho. A única diferença aceita é o /lead-scoring
// antigo, que o app ainda aceita para o link de uma conversa velha.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RespostaMarkdown } from "@/components/assistente/RespostaMarkdown";

// ferramentas.ts importa o esm.sh e o ai.ts (Deno), que o tsc do app não resolve: o vitest
// carrega o módulo por um caminho em variável, que o tsc não segue (como em ferramentas.test.ts).
const caminho = "../../../supabase/functions/_shared/assistente/ferramentas";
const { ROTAS_DO_APP } = (await import(/* @vite-ignore */ caminho)) as { ROTAS_DO_APP: string[] };

// TELAS não é exportada (o arquivo só exporta o componente): lê do código-fonte.
const fonte = readFileSync(resolve(__dirname, "../../components/assistente/RespostaMarkdown.tsx"), "utf8");
const TELAS = [...(/const TELAS = \[([^\]]*)\]/.exec(fonte)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);

function viraLink(rota: string): boolean {
  const { container, unmount } = render(<MemoryRouter><RespostaMarkdown texto={`[tela](${rota})`} /></MemoryRouter>);
  const href = container.querySelector("a")?.getAttribute("href") ?? null;
  unmount();
  return href === rota;
}

describe("as rotas do assistente e as do app", () => {
  it("toda rota de ROTAS_DO_APP vira link na resposta", () => {
    expect(ROTAS_DO_APP.length).toBeGreaterThan(0);
    for (const rota of ROTAS_DO_APP) expect(viraLink(rota), rota).toBe(true);
  });

  it("a única rota a mais do app é /lead-scoring", () => {
    expect(TELAS.length).toBeGreaterThan(0);
    expect(TELAS.filter((t) => !ROTAS_DO_APP.includes(t))).toEqual(["/lead-scoring"]);
    expect(ROTAS_DO_APP.filter((r) => !TELAS.includes(r))).toEqual([]);
  });

  it("a lista lida do código é a que o componente usa", () => {
    for (const tela of TELAS) expect(viraLink(tela), tela).toBe(true);
    expect(viraLink("/tela-que-nao-existe")).toBe(false);
  });
});
