// A fiação da volta do OAuth do Gmail e do Nylas (SEG-9) dentro das functions.
//
// Os núcleos (gmail-oauth-callback/nucleo.ts e calendar-oauth-callback/nucleo.ts)
// recebem as portas prontas, e os testes deles usam portas de mentira. Aqui o
// teste lê o código-fonte dos index.ts, que não dá para importar no vitest
// (Deno.serve, imports por URL), e falha se alguém desfizer a ligação: por
// exemplo, trocar a regra da origem por `origemDoApp`, o que levaria o code de
// um colega para o site de quem começou.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const fonte = (caminho: string) => readFileSync(resolve(__dirname, "../../supabase/functions", caminho), "utf8");

/** Trecho entre dois marcadores (o fim é procurado depois do começo). */
function trecho(codigo: string, inicio: string, fim: string): string {
  const a = codigo.indexOf(inicio);
  expect(a, `achar "${inicio}"`).toBeGreaterThanOrEqual(0);
  const b = codigo.indexOf(fim, a + inicio.length);
  expect(b, `achar "${fim}" depois de "${inicio}"`).toBeGreaterThan(a);
  return codigo.slice(a, b);
}

const ocorrencias = (codigo: string, alvo: string) => codigo.split(alvo).length - 1;

const gmail = fonte("gmail-oauth-callback/index.ts");
const calendario = fonte("calendar-oauth-callback/index.ts");

/** O bloco do GET (a volta do provedor, sem sessão). */
const blocoGet = (codigo: string) => trecho(codigo, 'if (req.method === "GET") {', 'if (req.method !== "POST")');

describe("as duas voltas só levam o code para o endereço do app", () => {
  for (const [nome, codigo] of [["gmail-oauth-callback", gmail], ["calendar-oauth-callback", calendario]] as const) {
    it(`${nome}: a origem passa por origemPermitida com o endereço gravado na cópia`, () => {
      const get = blocoGet(codigo);
      expect(get).toContain(
        "origemDaVolta: async (bruta) => origemPermitida(bruta, await configOrigens(env, () => enderecoDoApp(admin, null))),",
      );
      expect(ocorrencias(codigo, "origemDaVolta:"), "uma porta de origem só").toBe(1);
      expect(codigo).toContain("const env = (nome: string) => Deno.env.get(nome);");
      expect(codigo).toContain('import { configOrigens, origemPermitida } from "../_shared/conexaoOauth.ts";');
      // A origem do pedido (qualquer https) não serve para a volta.
      expect(codigo).not.toContain("origemDoApp");
    });

    it(`${nome}: as frases curtas saem como texto puro, sem cache e sem Referer`, () => {
      expect(codigo).toContain('"Content-Type": "text/plain; charset=utf-8"');
      expect(codigo).not.toContain("text/html");
      expect(codigo).toContain('const semCache = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };');
      const get = blocoGet(codigo);
      expect(get).toContain("return texto(resposta.texto, resposta.status);");
      expect(get).toMatch(/status: 302, headers: \{ \.\.\.semCache, Location: resposta\.location \}/);
    });

    it(`${nome}: o finalizar usa a sessão de quem chama`, () => {
      expect(codigo).toContain("sessao: () => usuarioAtivo(req, admin),");
    });
  }
});

describe("calendar-oauth-callback: o estado é de uso único e só de quem começou", () => {
  it("o consumirEstado apaga filtrando pelo state, pela pessoa e pela empresa da sessão", () => {
    const consumir = trecho(calendario, "consumirEstado:", "credenciais:");
    expect(consumir).toContain("consumirEstado: async ({ state, userId, orgId }) => {");
    expect(consumir).toContain('from("calendar_oauth_states").delete()');
    expect(consumir).toContain('.eq("state", state)');
    expect(consumir).toContain('.eq("user_id", userId)');
    expect(consumir).toContain('.eq("org_id", orgId)');
    expect(consumir).toContain(".select(COLUNAS_ESTADO)");
    // Só vale se apagou exatamente uma linha.
    expect(consumir).toContain("data.length !== 1) return null;");
  });

  it("o GET só lê o estado: não apaga nem grava nada", () => {
    const get = blocoGet(calendario);
    expect(get).toContain('from("calendar_oauth_states").select(COLUNAS_ESTADO)');
    for (const proibido of [".delete(", ".update(", ".insert(", ".upsert(", "trocarCode", "calendar_integrations"]) {
      expect(get, proibido).not.toContain(proibido);
    }
  });
});

describe("gmail-oauth-callback: o GET não termina a conexão", () => {
  it("o GET não troca o code nem grava email_connections", () => {
    const get = blocoGet(gmail);
    for (const proibido of ["trocarCode", "email_connections", "URL_TOKEN_GOOGLE", ".insert(", ".update(", ".delete("]) {
      expect(get, proibido).not.toContain(proibido);
    }
  });

  it("finalizar: grava a nova e devolve o id; apaga as antigas da pessoa menos a nova", () => {
    const gravar = trecho(gmail, "gravar: async (linha) => {", "agoraMs:");
    expect(gravar).toContain('from("email_connections").insert(linha).select("id").single()');
    const apagar = trecho(gmail, "apagarTokens: async (userId, orgId, menosId) => {", "gravar:");
    expect(apagar).toContain('from("email_connections").update(CAMPOS_DESCONECTADO)');
    expect(apagar).toContain('.eq("user_id", userId).eq("org_id", orgId).neq("id", menosId)');
  });

  it("finalizar: desativar e reativar mexem só nas linhas da pessoa, pelos ids lidos antes", () => {
    expect(trecho(gmail, "linhasDoUsuario:", "revogar:")).toContain('select("id, email, is_active, access_token, refresh_token")');
    for (const [porta, valor] of [["desativar", "false"], ["reativar", "true"]] as const) {
      const bloco = trecho(gmail, `${porta}: async (userId, orgId, ids) => {`, "return !error;");
      expect(bloco).toContain(`from("email_connections").update({ is_active: ${valor} })`);
      expect(bloco).toContain('.eq("user_id", userId).eq("org_id", orgId).in("id", ids)');
    }
  });

  it("finalizar: as caixas dos colegas vêm da mesma empresa, só as ativas e de outra pessoa", () => {
    const outros = trecho(gmail, "emailsDeOutros: async (userId, orgId) => {", "apagarTokens:");
    expect(outros).toContain('from("email_connections").select("email")');
    expect(outros).toContain('.eq("org_id", orgId).eq("is_active", true).neq("user_id", userId)');
    expect(outros).toMatch(/if \(error\) \{[\s\S]*?return null;/);
    expect(trecho(gmail, "linhasDoUsuario:", "revogar:")).toContain('.eq("user_id", userId).eq("org_id", orgId)');
  });
});
