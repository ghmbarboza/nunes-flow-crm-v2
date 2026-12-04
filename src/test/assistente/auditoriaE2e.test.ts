// A varredura do e2e (e2e/_auditoria.spec.ts) clica em todo botão de cada tela contra o
// banco de verdade. O interruptor grava na hora: em /settings/pontuacao ele ligaria as
// regras desligadas. O e2e não roda no vitest: o teste lê o seletor do código-fonte.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const fonte = readFileSync(resolve(__dirname, "../../../e2e/_auditoria.spec.ts"), "utf8");
const seletor = /const seletor = '([^']+)';/.exec(fonte)?.[1] ?? "";

describe("a varredura de botões do e2e", () => {
  it("não clica em interruptor (role=\"switch\") e segue clicando nos outros botões", () => {
    expect(seletor).not.toBe("");
    document.body.innerHTML = `
      <button id="salvar">Salvar</button>
      <button id="regra" role="switch" aria-checked="false">Ligar a regra</button>
      <button id="travado" disabled>Travado</button>`;
    const achados = [...document.querySelectorAll(seletor)].map((el) => el.id);
    expect(achados).toEqual(["salvar"]);
  });
});
