import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/* A telemetria da Viver de IA fora do `src/lib/via.ts`: a linha do index.html, a chamada do
   main.tsx, o momento de valor da ai-reply e o bloqueio nos testes no navegador. */

const raiz = resolve(__dirname, "../..");
const texto = (arquivo: string) => readFileSync(resolve(raiz, arquivo), "utf8");

const NOME = "flow-crm";
const MOMENTOS = ["gravou:deals", "alterou:deals", "gravou:appointments", "mensagem_enviada", "ia_respondeu"];

/** A função do passo 7 do prompt, com o nome da solução: o envio leva só o nome do evento,
    a solução e o endereço do próprio backend, nunca dado de cliente. */
const VIA_VALOR_DO_BACKEND = `// Telemetria Viver de IA: momento de valor no backend. Nunca quebra a função.
function viaValor(nome: string): Promise<void> {
  try {
    const envio = fetch('https://qrcizipfdygtvxivyqin.supabase.co/functions/v1/coletar', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        v: 1,
        sdk: 'edge',
        k: 'flow-crm',
        i: Deno.env.get('SUPABASE_URL'),
        sat: Date.now(),
        ctx: { srv: true, vl: [nome] },
        e: [{ t: 'custom', ts: Date.now(), n: nome }],
      }),
      signal: AbortSignal.timeout(3000),
    }).then((r) => r.body?.cancel(), () => undefined).then(() => undefined, () => undefined);
    const rt = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
    if (rt) {
      rt.waitUntil(envio);
      return Promise.resolve();
    }
    return envio;
  } catch {
    return Promise.resolve();
  }
}
`;

/** Os atributos de uma tag, com `""` para os que não têm valor (como o `defer`). */
function atributos(tag: string): Record<string, string> {
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map((a) => [a[1], a[2] ?? ""]));
}

const html = texto("index.html");
const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
const linha = atributos([...head.matchAll(/<script\b([^>]*)>/g)][0]?.[1] ?? "");

describe("telemetria: a linha do index.html", () => {
  it("é o primeiro script do <head>, com defer: entra antes do app criar o client do Supabase", () => {
    expect(linha.src).toBe("https://qrcizipfdygtvxivyqin.supabase.co/functions/v1/via");
    expect("defer" in linha).toBe(true);
  });

  it("leva o nome da solução e exatamente os 5 momentos de valor, sem espaço", () => {
    expect(linha["data-solution"]).toBe(NOME);
    expect(linha["data-value"]).toBe(MOMENTOS.join(","));
    expect(new URL(linha["data-endpoint"]).host).toBe(new URL(linha.src).host);
    expect(linha["data-endpoint"]).toMatch(/\/functions\/v1\/coletar$/);
    // A instância vem do app (`informarBackend`), não da linha.
    expect(linha["data-instance"]).toBeUndefined();
  });
});

describe("telemetria: o src/main.tsx", () => {
  const main = texto("src/main.tsx");

  it("informa o backend uma vez, só no ramo com backend", () => {
    expect(main).toContain('import { informarBackend } from "./lib/via";');
    expect(main.match(/informarBackend\(\);/g)).toHaveLength(1);
    const semBackend = main.slice(main.indexOf("if (!backendDoBuild())"), main.indexOf("} else {"));
    expect(semBackend).not.toContain("informarBackend();");
    expect(main.slice(main.indexOf("} else {"))).toContain("informarBackend();");
  });
});

describe("telemetria: os momentos que o código manda", () => {
  const ai = texto("supabase/functions/ai-reply/index.ts");

  it("a ai-reply tem a função do passo 7 sem tirar nem pôr", () => {
    expect(ai).toContain(VIA_VALOR_DO_BACKEND);
  });

  it("a ai-reply tem a função do passo 7, com o nome da solução e o coletor", () => {
    expect(ai).toContain("function viaValor(nome: string): Promise<void> {");
    expect(ai).toContain("k: 'flow-crm',");
    expect(ai).toContain(`fetch('${new URL(linha["data-endpoint"]).href}'`);
    expect(ai).toContain("i: Deno.env.get('SUPABASE_URL'),");
    expect(ai).toContain("signal: AbortSignal.timeout(3000),");
  });

  it("a ai-reply conta ia_respondeu logo depois da entrega, só quando entregou e não é demonstração", () => {
    const entrega = ai.indexOf("await deliver(admin, conversation, reply, audioBytes);");
    const chamada = ai.indexOf(
      "if (providerMessageId && conversation.is_demo !== true) await viaValor('ia_respondeu');",
    );
    expect(entrega).toBeGreaterThan(-1);
    expect(chamada).toBeGreaterThan(entrega);
    expect(ai.match(/await viaValor\(/g)).toHaveLength(1);
  });

  it("todo momento sem ':' da linha é mandado por alguém no código", () => {
    const codigo = [
      "src/hooks/useConversations.ts",
      "src/hooks/useMessageTemplates.ts",
      "supabase/functions/ai-reply/index.ts",
    ].map(texto).join("\n");
    for (const m of MOMENTOS.filter((nome) => !nome.includes(":"))) {
      expect(codigo).toMatch(new RegExp(`viaValor\\(["']${m}["']\\)`));
    }
  });
});

describe("telemetria: os testes no navegador", () => {
  const config = texto("playwright.config.ts");

  it("o navegador dos e2e não resolve o endereço da telemetria, em todos os projetos", () => {
    expect(config).toContain(`--host-resolver-rules=MAP ${new URL(linha.src).host} ~NOTFOUND`);
    const useDeCima = config.slice(config.indexOf("use: {"), config.indexOf("projects:"));
    expect(useDeCima).toContain("launchOptions");
    // Nenhum projeto troca o launchOptions de cima.
    expect(config.match(/launchOptions/g)).toHaveLength(1);
  });
});
