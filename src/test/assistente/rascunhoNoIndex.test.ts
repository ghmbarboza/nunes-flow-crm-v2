// O ramo do rascunho do "Seu dia" na function assistente
// (supabase/functions/assistente/index.ts), lido pelo código-fonte: ela é Deno
// e não roda no vitest. O comportamento do rascunho é testado no orquestrador
// (rascunhoNoServidor.test.ts); aqui, só a ligação.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ler = (caminho: string) => readFileSync(resolve(__dirname, "../../../supabase/functions", caminho), "utf8");
const codigo = ler("assistente/index.ts");

const INICIO_DO_RAMO = "if (pedeRascunho(body)) {";
const inicio = codigo.indexOf(INICIO_DO_RAMO);
// O ramo fecha na primeira chave com o recuo dele (4 espaços).
const ramo = codigo.slice(inicio, codigo.indexOf("\n    }\n", inicio) + "\n    }\n".length);
const chatInicio = codigo.indexOf("if (!pergunta)");
const chat = codigo.slice(chatInicio);

/** As três linhas da cota (a chamada, o 500 e o 429), sem o recuo. */
const linhasDaCota = (trecho: string) =>
  trecho.split("\n").map((l) => l.trim())
    .filter((l) => l.includes('db.rpc("consumir_cota_assistente"') || l.startsWith("if (erroCota)") || l.startsWith("if (dentroDaCota === false)"))
    .slice(0, 3);

describe("function assistente: o rascunho do Seu dia", () => {
  it("o ramo existe e importa do módulo puro e do orquestrador", () => {
    expect(inicio).toBeGreaterThan(-1);
    expect(ramo.endsWith("    }\n")).toBe(true);
    expect(codigo).toContain('import { conversaDoRascunho, MSG_CONVERSA_INVALIDA, pedeRascunho } from "../_shared/assistente/rascunho.ts";');
    expect(codigo).toContain('import { escreverRascunho, type BancoDoRascunho } from "../_shared/assistente/rascunhoNoServidor.ts";');
  });

  it("entra depois do body e antes da pergunta (o corpo do rascunho não tem mensagem)", () => {
    expect(inicio).toBeGreaterThan(codigo.indexOf("const sessao = await usuarioAtivo(req, admin);"));
    expect(inicio).toBeGreaterThan(codigo.indexOf("const body = await req.json().catch(() => ({}));"));
    expect(inicio).toBeLessThan(codigo.indexOf("const pergunta = String(body.mensagem"));
    expect(inicio).toBeLessThan(codigo.indexOf('if (!pergunta) return json({ error: "Escreva a pergunta." }, 400);'));
    // Dentro do try: erro do banco ou da IA sai pelo catch de sempre, com { error } e o código HTTP.
    expect(inicio).toBeGreaterThan(codigo.indexOf("try {"));
    expect(inicio).toBeLessThan(codigo.lastIndexOf("} catch (err) {"));
  });

  it("conversa_id que não é uuid dá 400, antes de gastar a cota", () => {
    expect(ramo).toContain("const conversaId = conversaDoRascunho(body);");
    expect(ramo).toContain("if (!conversaId) return json({ error: MSG_CONVERSA_INVALIDA }, 400);");
    expect(ramo.indexOf("return json({ error: MSG_CONVERSA_INVALIDA }, 400);")).toBeLessThan(ramo.indexOf("consumir_cota_assistente"));
  });

  it("gasta a cota dentro do ramo, igual ao chat (os mesmos 500 e 429), antes de escrever", () => {
    expect(ramo).toContain('db.rpc("consumir_cota_assistente", { p_limite: COTA_POR_HORA })');
    expect(linhasDaCota(ramo)).toHaveLength(3);
    expect(linhasDaCota(ramo)).toEqual(linhasDaCota(chat));
    expect(ramo).toContain('if (erroCota) return json({ error: "Não foi possível verificar a cota de uso." }, 500);');
    expect(ramo).toMatch(/if \(dentroDaCota === false\) return json\(\{ error: `Limite de \$\{COTA_POR_HORA\} perguntas por hora atingido\.[^`]*` \}, 429\);/);
    expect(ramo.indexOf("consumir_cota_assistente")).toBeLessThan(ramo.indexOf("escreverRascunho("));
    // Uma cota no rascunho e uma no chat.
    expect(codigo.match(/db\.rpc\("consumir_cota_assistente"/g)).toHaveLength(2);
  });

  it("lê tudo com o db da pessoa; o admin só escolhe a chave de IA", () => {
    // O db é o client com a anon key e o JWT de quem pediu: o RLS vale.
    expect(codigo).toContain('const db = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }');
    expect(ramo).toMatch(/escreverRascunho\(\{\s*db: db as unknown as BancoDoRascunho,\s*orgId,\s*agora: Date\.now\(\),/);
    expect(ramo).toMatch(
      /chamarModelo: async \(\{ sistema, usuario, maxTokens \}\) => \(await chamarIA\(\{\s*organizacao: \{ admin, orgId \},\s*tarefa: "chat",\s*maxTokens,\s*system: sistema,\s*messages: \[\{ role: "user", content: usuario \}\],\s*\}\)\)\.texto,/,
    );
    // O admin aparece uma vez só no ramo: na escolha da chave.
    expect(ramo.match(/\badmin\b/g)).toHaveLength(1);
    expect(ramo).not.toMatch(/admin\s*\.\s*(from|rpc)\s*\(/);
    expect(ramo).not.toMatch(/db: admin/);
  });

  it("o perfil (o nome da pessoa, só do prompt do chat) é lido depois do ramo do rascunho, que não o usa", () => {
    const leitura = codigo.indexOf('db.from("profiles").select("full_name")');
    expect(leitura).toBeGreaterThan(inicio + ramo.length);
    expect(ramo).not.toMatch(/\bperfil\b|profiles/);
    // Uma leitura só, depois da cota do chat, e o prompt do chat ainda usa o nome.
    expect(codigo.match(/from\("profiles"\)/g)).toHaveLength(1);
    expect(leitura).toBeGreaterThan(chatInicio + chat.indexOf("if (dentroDaCota === false)"));
    expect(codigo).toContain("nomeUsuario: (perfil?.full_name as string | null)");
    // Nada antes do ramo lê o perfil.
    expect(codigo.slice(0, inicio)).not.toMatch(/from\("profiles"\)|\bperfil\b/);
  });

  it("a resposta é a do orquestrador, inteira: 200 com { rascunho } ou { janela_fechada }, ou { error } com o código", () => {
    expect(ramo).toContain("return json(rascunho.corpo, rascunho.status);");
    // Fora a validação e a cota, nenhuma outra resposta montada no ramo.
    expect(ramo.match(/return json\(/g)).toHaveLength(4);
  });

  it("nada é enviado ao cliente nem gravado: só o texto volta", () => {
    for (const trecho of [ramo, ler("_shared/assistente/rascunhoNoServidor.ts")]) {
      expect(trecho).not.toMatch(/\.(insert|update|upsert|delete)\(/);
      expect(trecho).not.toMatch(/functions\.invoke|fetch\(|send-message|send-template|enviar(Texto|Template|Mensagem)/);
    }
    expect(ler("_shared/assistente/rascunhoNoServidor.ts")).not.toMatch(/\.rpc\(/);
  });

  it("os módulos do rascunho são puros: sem Deno, sem import remoto, sem client (a tela importa do rascunho.ts)", () => {
    for (const caminho of ["_shared/assistente/rascunho.ts", "_shared/assistente/rascunhoNoServidor.ts", "_shared/leadState.ts"]) {
      const texto = ler(caminho);
      expect(texto, caminho).not.toMatch(/\bDeno\./);
      expect(texto, caminho).not.toMatch(/from\s+["'](https?:|npm:|jsr:)/);
      expect(texto, caminho).not.toContain("createClient");
    }
    expect(ler("_shared/assistente/rascunho.ts")).not.toMatch(/^import /m);
    const importacoes = ler("_shared/assistente/rascunhoNoServidor.ts").match(/from "([^"]+)"/g);
    expect(importacoes).toEqual(['from "../leadState.ts"', 'from "./rascunho.ts"']);
  });
});
