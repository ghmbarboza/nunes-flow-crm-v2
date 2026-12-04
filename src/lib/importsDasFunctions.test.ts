// Cada edge function só importa da própria pasta e do _shared.
//
// O Lovable empacota cada function com a pasta dela e o _shared. Um import da
// pasta de outra function passa no `deno check` daqui, mas quebra a publicação:
// em 20/11, a gmail-oauth-callback não publicou porque importava
// ../email-settings/desconectar.ts. Os testes do Deno (*_test.ts) não são
// publicados e ficam de fora.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = resolve(__dirname, "../../supabase/functions");

function arquivosTs(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return arquivosTs(caminho);
    return nome.endsWith(".ts") && !nome.endsWith("_test.ts") ? [caminho] : [];
  });
}

/** Os caminhos relativos importados ou reexportados, inclusive o import dinâmico. */
function importsRelativos(codigo: string): string[] {
  const achados: string[] = [];
  const padroes = [
    /\b(?:import|export)\s[^"';]*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const padrao of padroes) {
    for (const m of codigo.matchAll(padrao)) if (m[1].startsWith(".")) achados.push(m[1]);
  }
  return achados;
}

/** A pasta de primeiro nível (a function ou o _shared) de um caminho dentro de supabase/functions. */
const pastaDe = (caminho: string) => relative(RAIZ, caminho).split(sep)[0];

/** Os imports de um arquivo que saem da pasta dele e do _shared, ou que não existem. */
function importsProibidos(arquivo: string, codigo: string): string[] {
  const dona = pastaDe(arquivo);
  return importsRelativos(codigo).filter((alvo) => {
    const destino = resolve(dirname(arquivo), alvo);
    const pasta = pastaDe(destino);
    if (relative(RAIZ, destino).startsWith("..")) return true;
    if (!existsSync(destino)) return true;
    if (dona === "_shared") return pasta !== "_shared";
    return pasta !== dona && pasta !== "_shared";
  });
}

describe("imports das edge functions", () => {
  it("nenhuma function importa da pasta de outra (nem o _shared importa de uma function)", () => {
    const erros = arquivosTs(RAIZ).flatMap((arquivo) =>
      importsProibidos(arquivo, readFileSync(arquivo, "utf8")).map((alvo) => `${relative(RAIZ, arquivo)} → ${alvo}`),
    );
    expect(erros).toEqual([]);
  });

  it("a regra pega import de outra function, reexport, import dinâmico e arquivo que não existe", () => {
    const arquivo = join(RAIZ, "gmail-oauth-callback", "index.ts");
    expect(importsProibidos(arquivo, 'import { revogarNoGoogle } from "../email-settings/desconectar.ts";')).toHaveLength(1);
    expect(importsProibidos(arquivo, 'export { x } from "../email-settings/desconectar.ts";')).toHaveLength(1);
    expect(importsProibidos(arquivo, 'const m = await import("../email-settings/desconectar.ts");')).toHaveLength(1);
    expect(importsProibidos(arquivo, 'import { y } from "./nao-existe.ts";')).toHaveLength(1);
    expect(importsProibidos(arquivo, 'import { z } from "../../../src/lib/paginas.ts";')).toHaveLength(1);
    // O que vale: a própria pasta, o _shared e o que vem de fora por URL.
    expect(importsProibidos(arquivo, 'import { finalizar } from "./nucleo.ts";')).toEqual([]);
    expect(importsProibidos(arquivo, 'import { revogarNoGoogle } from "../_shared/gmailTokens.ts";')).toEqual([]);
    expect(importsProibidos(arquivo, 'import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";')).toEqual([]);
  });

  it("o _shared só importa do _shared", () => {
    const arquivo = join(RAIZ, "_shared", "gmailTokens.ts");
    expect(importsProibidos(arquivo, 'import { a } from "../email-settings/desconectar.ts";')).toHaveLength(1);
    expect(importsProibidos(arquivo, 'import { b } from "./conexaoOauth.ts";')).toEqual([]);
  });
});
