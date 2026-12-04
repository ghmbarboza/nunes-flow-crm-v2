// A fiação das correções de segredo dentro das functions (SEG-1, SEG-2, INT-1).
//
// Os módulos puros (_shared/sandbox.ts, mascara.ts, desconectar.ts) têm teste
// próprio; aqui o teste lê o código-fonte das functions, que não dá para importar
// no vitest (Deno.serve, imports por URL), e falha se alguém desfizer a ligação.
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

describe("voice: api_base do pedido só de admin (SEG-1)", () => {
  const codigo = fonte("voice/index.ts");

  it("o api_base do corpo só passa por apiBaseDoPedido, com o ehAdmin da sessão", () => {
    expect(ocorrencias(codigo, "body.api_base"), "body.api_base aparece só uma vez").toBe(1);
    expect(codigo).toMatch(/const apiBase = apiBaseDoPedido\(body\.api_base, ehAdmin, /);
    expect(codigo).toMatch(/const \{[^}]*\behAdmin\b[^}]*\} = sessao\.usuario;/);
    expect(codigo).not.toContain("apiBaseDaSandbox(");
    expect(codigo).not.toContain("apiBaseAceita");
  });

  it("a checagem vem depois da sessão e antes de ler ou gravar o agente", () => {
    const sessao = codigo.indexOf("= sessao.usuario;");
    const checagem = codigo.indexOf("apiBaseDoPedido(body.api_base");
    const usoAgente = codigo.indexOf("await agenteDaOrg(");
    expect(sessao).toBeGreaterThan(0);
    expect(checagem).toBeGreaterThan(sessao);
    expect(usoAgente).toBeGreaterThan(checagem);
    // Todo uso do agente leva o apiBase já conferido.
    const usos = [...codigo.matchAll(/await agenteDaOrg\(([^)]*)\)/g)].map((m) => m[1]);
    expect(usos.length).toBeGreaterThan(0);
    for (const args of usos) expect(args).toBe("admin, orgId, apiBase");
  });
});

describe("calendar: api_base do connect só de admin (SEG-1)", () => {
  const codigo = fonte("calendar/index.ts");

  it("o api_base do corpo só passa por apiBaseDoPedido, com o ehAdmin da sessão", () => {
    expect(ocorrencias(codigo, "body.api_base"), "body.api_base aparece só uma vez").toBe(1);
    expect(codigo).toMatch(/const apiBase = apiBaseDoPedido\(body\.api_base, ehAdmin, /);
    expect(codigo).toMatch(/const \{[^}]*\behAdmin\b[^}]*\} = sessao\.usuario;/);
    expect(codigo).not.toContain("apiBaseDaSandbox(");
    expect(codigo).not.toContain("apiBaseAceita");
  });

  it("o estado do OAuth grava o apiBase conferido", () => {
    const insercao = trecho(codigo, 'from("calendar_oauth_states").insert(', ");");
    expect(insercao).toContain("api_base: apiBase");
    expect(codigo.indexOf("apiBaseDoPedido(body.api_base")).toBeLessThan(codigo.indexOf('from("calendar_oauth_states").insert('));
  });
});

describe("integration-sandbox: a captura grava só a máscara (SEG-1)", () => {
  const codigo = fonte("integration-sandbox/index.ts");

  it("há um único insert de captura, e cada campo com segredo passa pela máscara", () => {
    expect(ocorrencias(codigo, 'from("integration_sandbox_captures").insert(')).toBe(1);
    const insercao = trecho(codigo, 'from("integration_sandbox_captures").insert(', "});");
    expect(insercao).toMatch(/^\s*query: await mascararParametros\(/m);
    expect(insercao).toMatch(/^\s*headers: await mascararCabecalhos\(/m);
    expect(insercao).toMatch(/^\s*body: await mascararCorpo\(/m);
    expect(insercao).toMatch(/^\s*raw_body: \(await mascararCorpoCru\(/m);
  });
});

describe("Resend: a chave só vai para o Resend ou para a sandbox (SEG-2)", () => {
  for (const arquivo of ["_shared/email.ts", "email-settings/index.ts"]) {
    it(`${arquivo}: todo api_base gravado passa por baseDoResend`, () => {
      const codigo = fonte(arquivo);
      expect(codigo).toMatch(/const base = baseDoResend\(cfg\??\.api_base, Deno\.env\.get\("SUPABASE_URL"\)\);/);
      // Nenhum uso do api_base gravado fora do baseDoResend.
      expect(codigo).not.toMatch(/(?<!baseDoResend\()cfg\??\.api_base/);
      expect(codigo).not.toMatch(/RESEND_API_PADRAO\s*\)|\?\?\s*RESEND_API_PADRAO/);
      expect(codigo).not.toContain("api.resend.com");
    });
  }
});

describe("email-settings: desconectar_gmail filtra por usuário e empresa da sessão (INT-1)", () => {
  const codigo = fonte("email-settings/index.ts");
  const bloco = trecho(codigo, 'if (action === "desconectar_gmail") {', "return json({ ok: true, revoked");

  it("usuário e empresa vêm da sessão, nunca do corpo", () => {
    expect(codigo).toMatch(/const \{ orgId, userId \} = sessao\.usuario;/);
    expect(bloco).toContain("{ id: corpoPedido.id, userId, orgId }");
    expect(bloco).not.toMatch(/corpoPedido\.(user_id|userId|org_id|orgId)/);
  });

  it("a leitura das linhas filtra por user_id e org_id", () => {
    const ler = trecho(bloco, "linhasDoUsuario:", "revogar:");
    const [, uid, oid] = ler.match(/linhasDoUsuario: async \((\w+), (\w+)\)/) ?? [];
    expect(uid && oid, "assinatura da porta").toBeTruthy();
    expect(ler).toContain('from("email_connections")');
    expect(ler).toContain(`.eq("user_id", ${uid})`);
    expect(ler).toContain(`.eq("org_id", ${oid})`);
    // Todas as linhas do usuário (a ativa e as antigas), não uma só.
    expect(ler).not.toMatch(/\.eq\("(id|is_active)"/);
    // Erro de leitura vira null (500 "tente de novo"), e não lista vazia (404).
    expect(ler).toMatch(/if \(error\) \{[\s\S]*?return null;/);
  });

  it("as caixas dos colegas vêm da mesma empresa, só as ativas e de outra pessoa (D3)", () => {
    const outros = trecho(bloco, "emailsDeOutros:", "apagarTokens:");
    const [, uid, oid] = outros.match(/emailsDeOutros: async \((\w+), (\w+)\)/) ?? [];
    expect(uid && oid, "assinatura da porta").toBeTruthy();
    expect(outros).toContain('from("email_connections").select("email")');
    expect(outros).toContain(`.eq("org_id", ${oid})`);
    expect(outros).toContain('.eq("is_active", true)');
    expect(outros).toContain(`.neq("user_id", ${uid})`);
    // Erro de leitura vira null (nada revogado), e não lista vazia (revogaria tudo).
    expect(outros).toMatch(/if \(error\) \{[\s\S]*?return null;/);
    // A leitura das linhas da pessoa traz o e-mail, para comparar.
    expect(trecho(bloco, "linhasDoUsuario:", "revogar:")).toContain('select("id, email, access_token, refresh_token")');
  });

  it("apagar os tokens filtra por user_id e org_id e grava os campos de desconectado", () => {
    const apagar = trecho(bloco, "apagarTokens:", "}, { id:");
    const [, uid, oid] = apagar.match(/apagarTokens: async \((\w+), (\w+)\)/) ?? [];
    expect(uid && oid, "assinatura da porta").toBeTruthy();
    expect(apagar).toContain('from("email_connections").update(CAMPOS_DESCONECTADO)');
    expect(apagar).toContain(`.eq("user_id", ${uid})`);
    expect(apagar).toContain(`.eq("org_id", ${oid})`);
    expect(apagar).not.toMatch(/\.eq\("(id|is_active)"/);
  });
});

describe("agenda e voz: o api_base gravado só vale na hora de chamar se for a sandbox", () => {
  // A pessoa grava a própria linha de calendar_integrations pelo banco (api_base
  // e grant_id): sem a conferência aqui, a chave do Nylas da empresa iria para
  // o endereço dela, ou um grant_id com ".." apagaria o conector da empresa.
  const nylas = fonte("_shared/nylas.ts");
  const voz = fonte("_shared/voz.ts");
  const calendar = fonte("calendar/index.ts");
  const callback = fonte("calendar-oauth-callback/index.ts");
  const voice = fonte("voice/index.ts");
  const finalize = fonte("voice-call-finalize/index.ts");

  it("Nylas: a base passa por baseDoProvedor, com o SUPABASE_URL do ambiente", () => {
    const base = trecho(nylas, "export function baseNylas(", "\n}");
    expect(base).toContain('baseDoProvedor(apiBase, Deno.env.get("SUPABASE_URL"), NYLAS_API)');
    expect(nylas).not.toMatch(/apiBase \?\? NYLAS_API/);
  });

  it("Nylas: o grant_id e os ids de evento passam por idNoCaminho, que usa segmento", () => {
    expect(trecho(nylas, "function idNoCaminho(", "\n}")).toMatch(/const s = segmento\(id\);\s*if \(!s\) throw new ErroNylas\(400/);
    expect(trecho(nylas, "export function baseDoGrant(", "\n}")).toContain("/v3/grants/${idNoCaminho(integracao.grant_id)}");
    expect(nylas).not.toMatch(/\/v3\/grants\/\$\{(?!idNoCaminho)/);
    expect(nylas).not.toMatch(/\/events\/\$\{(?!idNoCaminho)/);
    expect(ocorrencias(nylas, "const base = baseDoGrant(integracao);")).toBe(3);
  });

  it("calendar: o desconectar usa baseDoGrant, e nenhuma URL leva o grant_id cru", () => {
    expect(trecho(calendar, 'if (action === "disconnect") {', "return json({ ok: true });")).toContain("baseDoGrant({");
    expect(calendar).not.toMatch(/\/v3\/grants\/\$\{/);
  });

  it("callback do OAuth: o api_base do estado passa por apiBaseDaSandbox", () => {
    expect(callback).toContain('apiBaseDaSandbox(estado.api_base, Deno.env.get("SUPABASE_URL"))');
    expect(callback).not.toContain("startsWith(sandboxPrefixo)");
  });

  it("voz: ElevenLabs e Twilio só usam o api_base que é a sandbox", () => {
    expect(voz).toContain('apiBaseDaSandbox(agente?.api_base, Deno.env.get("SUPABASE_URL"))');
    for (const fn of ["export function baseEleven(", "export function baseTwilio("]) {
      const corpo = trecho(voz, fn, "\n}");
      expect(corpo).toContain("sandboxDoAgente(agente)");
      expect(corpo).not.toContain("agente?.api_base");
    }
  });

  it("voz: os ids de agente, número e conversa passam pela conferência do segmento", () => {
    expect(trecho(voz, "export function idNoCaminhoVoz(", "\n}")).toMatch(/const s = segmento\(id\);\s*if \(!s\) throw new ErroVoz\(400/);
    expect(voice).toContain("/v1/convai/agents/${idNoCaminhoVoz(agentId)}");
    expect(voice).toMatch(/const conversa = segmento\(call\.elevenlabs_conversation_id\);\s*if \(conversa\)/);
    expect(voice).toMatch(/const idNumero = segmento\(numero\.elevenlabs_phone_number_id\);\s*if \(idNumero\)/);
    expect(voice).not.toMatch(/\/(agents|conversations|phone-numbers)\/\$\{(?!idNoCaminhoVoz|conversa\}|idNumero\}|phoneId\})/);
    expect(trecho(finalize, "async function conversaDoProvedor(", "\n}")).toContain("const conversa = idNoCaminhoVoz(convId);");
    expect(finalize).not.toContain("${convId}");
    expect(voice).toMatch(/if \(!\/\^\[A-Z\]\{2\}\$\/\.test\(pais\)\) return json\(/);
  });
});
