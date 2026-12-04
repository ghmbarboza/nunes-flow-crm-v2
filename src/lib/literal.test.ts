// SEG-10: texto de fora nos filtros do banco (supabase/functions/_shared/literal.ts).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  acharPorEmail, literalIlike, mesmoEmail, termoDeBusca,
} from "../../supabase/functions/_shared/literal";

/** O `ilike` do Postgres, com o `*` do PostgREST virando `%` antes. */
function casaIlike(padrao: string, valor: string): boolean {
  const p = padrao.replace(/\*/g, "%");
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "\\" && i + 1 < p.length) re += p[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (c === "%") re += ".*";
    else if (c === "_") re += ".";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "is").test(valor);
}

describe("literalIlike", () => {
  it("escapa % _ e \\", () => {
    expect(literalIlike("ana_b@x.com")).toBe("ana\\_b@x.com");
    expect(literalIlike("50%")).toBe("50\\%");
    expect(literalIlike("a\\b")).toBe("a\\\\b");
  });

  it("o _ não casa mais outro caractere, e o % não casa mais nada", () => {
    expect(casaIlike("ana_b@x.com", "anaxb@x.com")).toBe(true);
    expect(casaIlike(literalIlike("ana_b@x.com"), "anaxb@x.com")).toBe(false);
    expect(casaIlike(literalIlike("ana_b@x.com"), "ANA_B@x.com")).toBe(true);
    expect(casaIlike(literalIlike("%"), "qualquer")).toBe(false);
    expect(casaIlike(literalIlike("kit 10%"), "kit 10%")).toBe(true);
  });

  it("o * vira um caractere só, nunca o resto do texto", () => {
    expect(literalIlike("a*b")).toBe("a_b");
    expect(casaIlike(literalIlike("a*@x.com"), "abcdef@x.com")).toBe(false);
  });
});

describe("termoDeBusca", () => {
  it("tira o que quebra o .or() e os curingas", () => {
    expect(termoDeBusca("Silva, Ana")).toBe("Silva Ana");
    expect(termoDeBusca("kit (2 un)")).toBe("kit 2 un");
    expect(termoDeBusca('a*b%c\\d"e')).toBe("a b c d e");
  });

  it("termo só de símbolos fica vazio, e o longo é cortado", () => {
    expect(termoDeBusca(",()*")).toBe("");
    expect(termoDeBusca("x".repeat(500)).length).toBe(100);
  });

  it("o termo limpo não abre filtro novo no .or()", () => {
    const t = termoDeBusca("x,id.eq.1)");
    expect(`name.ilike.%${t}%`).not.toMatch(/[,()]/);
  });
});

describe("acharPorEmail", () => {
  it("fica só com a igualdade em minúsculas", () => {
    const linhas = [{ id: "1", email: "anaxb@x.com" }, { id: "2", email: "Ana*b@X.com " }];
    expect(acharPorEmail(linhas, "ana*b@x.com")?.id).toBe("2");
    expect(acharPorEmail(linhas, "ana_b@x.com")).toBeNull();
    expect(acharPorEmail(null, "a@x.com")).toBeNull();
  });

  it("mesmoEmail não aceita vazio nem o que não é texto", () => {
    expect(mesmoEmail("", "")).toBe(false);
    expect(mesmoEmail(null, "a@x.com")).toBe(false);
    expect(mesmoEmail(" A@X.com", "a@x.com")).toBe(true);
  });
});

// Cada function de entrada passa o texto de fora pelo literal.ts (SEG-10).
describe("functions que recebem texto de fora", () => {
  const ler = (p: string) => readFileSync(resolve(__dirname, "../../supabase/functions", p), "utf8");
  const ARQUIVOS = [
    "api/rotas.ts", "webhook-inbound/index.ts", "submit-capture-form/index.ts", "_shared/importar.ts", "erp-webhook/index.ts",
  ];

  it.each(ARQUIVOS)("%s: todo ilike com texto variável passa por literalIlike", (arquivo) => {
    const codigo = ler(arquivo);
    const usos = [...codigo.matchAll(/\.ilike\("[^"]+",\s*([^)]*\)?)/g)].map((m) => m[1].trim());
    expect(usos.length).toBeGreaterThan(0);
    for (const valor of usos) {
      // Texto fixo do próprio código pode ir direto.
      if (/^"[^"]*"\)?$/.test(valor)) continue;
      expect(valor, `${arquivo}: ${valor}`).toMatch(/^(literalIlike\(|`\$\{literalIlike\()/);
    }
  });

  it.each([
    ["api/rotas.ts", 2], ["webhook-inbound/index.ts", 2], ["submit-capture-form/index.ts", 1], ["_shared/importar.ts", 2],
  ] as const)("%s: quem acha por e-mail confere a igualdade em %i lugar(es)", (arquivo, lugares) => {
    const codigo = ler(arquivo);
    expect(codigo.match(/acharPorEmail\(/g)?.length).toBe(lugares);
    expect(codigo).not.toMatch(/\.ilike\("email",[^\n]*\.maybeSingle\(\)/);
  });

  it("a busca livre da api (.or) usa termoDeBusca, e o literalIlike próprio saiu", () => {
    const codigo = ler("api/rotas.ts");
    expect(codigo).toContain('const q = termoDeBusca(params.get("q") ?? "");');
    expect(codigo).toContain('const busca = termoDeBusca(params.get("q") ?? "");');
    expect(codigo).not.toMatch(/function literalIlike/);
    expect(codigo).toContain('from "../_shared/literal.ts"');
  });
});
