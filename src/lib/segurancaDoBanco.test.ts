// A migration 20261120180000_seguranca_do_banco: limites nas pastas de arquivos,
// o authenticated sem gravar o que só o servidor grava e sem ler segredo, e só
// o admin mudando a base de conhecimento. Cada bloco só roda se a tabela existir.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ler = (caminho: string) => readFileSync(resolve(__dirname, caminho), "utf8");
const sql = ler("../../supabase/migrations/20261120180000_seguranca_do_banco.sql");
// Sem os comentários, para o teste olhar só o que roda.
const codigo = sql.replace(/--[^\n]*/g, "");

/** O trecho que só roda quando a tabela existe. */
function bloco(tabela: string): string {
  const inicio = codigo.indexOf(`if to_regclass('${tabela}') is not null then`);
  expect(inicio, `guarda de ${tabela}`).toBeGreaterThanOrEqual(0);
  const fim = codigo.indexOf("end if;", inicio);
  return codigo.slice(inicio, fim);
}

const lista = (texto: string) => texto.split(",").map((c) => c.trim()).filter(Boolean).sort();

/** As colunas de um "grant <priv> (...) on <tabela> to authenticated". */
function colunasDoGrant(trecho: string, priv: string, tabela: string): string[] {
  const m = trecho.match(new RegExp(`grant ${priv} \\(([^)]*)\\)\\s+on ${tabela.replace(".", "\\.")} to authenticated;`));
  expect(m, `grant ${priv} de ${tabela}`).not.toBeNull();
  return lista(m![1]);
}

/** O anon perde o DELETE e o authenticated mantém (o app e o e2e apagam com a sessão). */
function deleteSoParaAuthenticated(trecho: string, tabela: string) {
  expect(trecho).toContain(`revoke delete on ${tabela} from anon;`);
  for (const r of trecho.match(/revoke [^;]*;/g) ?? []) {
    if (/\bdelete\b/.test(r)) expect(r).not.toMatch(/\bauthenticated\b/);
  }
  expect(trecho).not.toMatch(/grant [^;]*\bdelete\b/);
}

/** Uma constante de colunas de um hook, lida do arquivo (sem importar o cliente). */
function constante(arquivo: string, nome: string): string[] {
  const m = ler(arquivo).match(new RegExp(`export const ${nome} =\\s*"([^"]+)"`));
  expect(m, nome).not.toBeNull();
  return lista(m![1]);
}

describe("migration: segurança do banco", () => {
  it("as 3 pastas nascem com os limites; a que já existe ganha os limites sem mudar o public", () => {
    const b = bloco("storage.buckets");
    expect(b).toContain("insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)");
    expect(b).toContain("('avatars', 'avatars', true, 5242880, array['image/png','image/jpeg','image/webp','image/gif'])");
    expect(b).toContain("('whatsapp-media', 'whatsapp-media', false, 104857600, null)");
    expect(b).toContain("('voice-recordings', 'voice-recordings', false, 52428800, array['audio/mpeg',");
    const conflito = b.slice(b.indexOf("on conflict (id) do update"));
    expect(conflito).toMatch(/set file_size_limit = excluded\.file_size_limit,\s+allowed_mime_types = excluded\.allowed_mime_types;/);
    expect(conflito).not.toMatch(/\bpublic\b/);
  });

  it("calendar_integrations: sem INSERT e UPDATE; o DELETE fica só para o authenticated (o e2e apaga)", () => {
    const b = bloco("public.calendar_integrations");
    expect(b).toContain("revoke insert, update on public.calendar_integrations from authenticated, anon;");
    deleteSoParaAuthenticated(b, "public.calendar_integrations");
    expect(b).not.toMatch(/\bgrant\b/);
  });

  it("crm_connections: sem INSERT e UPDATE; a leitura fica e o DELETE só para o authenticated (o e2e apaga)", () => {
    const b = bloco("public.crm_connections");
    expect(b).toContain("revoke insert, update on public.crm_connections from authenticated, anon;");
    deleteSoParaAuthenticated(b, "public.crm_connections");
    expect(b).not.toMatch(/\bselect\b|\bgrant\b/);
  });

  it("voice_agents: só as colunas da tela; api_base e webhook_secret ficam no servidor", () => {
    const b = bloco("public.voice_agents");
    expect(b).toContain("revoke select, insert, update on public.voice_agents from authenticated, anon;");
    expect(b.indexOf("revoke")).toBeLessThan(b.indexOf("grant"));
    expect(colunasDoGrant(b, "select", "public.voice_agents")).toEqual(lista(
      "org_id, elevenlabs_agent_id, first_message, language, last_error, max_duration_seconds, prompt_extra, synced_at, updated_at, voice_id",
    ));
    expect(colunasDoGrant(b, "insert", "public.voice_agents")).toEqual(lista("org_id, voice_id, first_message, max_duration_seconds, prompt_extra"));
    expect(colunasDoGrant(b, "update", "public.voice_agents")).toEqual(lista("voice_id, first_message, max_duration_seconds, prompt_extra, updated_at"));
    deleteSoParaAuthenticated(b, "public.voice_agents");
  });

  it("voice_agents: a tela grava só o que o grant deixa (useSaveVoiceAgent)", () => {
    const hook = ler("../hooks/useVoz.ts");
    const m = hook.match(/mutationFn: async \(input: \{([^}]*)\}\)/);
    expect(m).not.toBeNull();
    const campos = [...m![1].matchAll(/(\w+):/g)].map((x) => x[1]);
    const update = colunasDoGrant(bloco("public.voice_agents"), "update", "public.voice_agents");
    const insert = colunasDoGrant(bloco("public.voice_agents"), "insert", "public.voice_agents");
    for (const c of campos) {
      expect(update).toContain(c);
      expect(insert).toContain(c);
    }
  });

  it("email_connections: lê só COLUNAS_EMAIL_CONNECTION e não grava nada", () => {
    const b = bloco("public.email_connections");
    expect(b).toContain("revoke select, insert, update, delete on public.email_connections from authenticated, anon;");
    expect(colunasDoGrant(b, "select", "public.email_connections")).toEqual(constante("../hooks/useEmailConnection.ts", "COLUNAS_EMAIL_CONNECTION"));
    expect(b).not.toMatch(/grant (insert|update|delete)/);
  });

  it("google_oauth_tokens: nada para a equipe", () => {
    const b = bloco("public.google_oauth_tokens");
    expect(b).toContain("revoke all on public.google_oauth_tokens from authenticated, anon;");
    expect(b).not.toMatch(/\bgrant\b/);
  });

  it("erp_integration_configs: lê COLUNAS_ERP, sem a credencial de saída; INSERT e UPDATE ficam", () => {
    const b = bloco("public.erp_integration_configs");
    expect(b).toContain("revoke select on public.erp_integration_configs from authenticated, anon;");
    const cols = colunasDoGrant(b, "select", "public.erp_integration_configs");
    expect(cols).toEqual(constante("../hooks/useErpIntegration.ts", "COLUNAS_ERP"));
    expect(cols).not.toContain("outbound_auth_config");
    expect(b).not.toMatch(/revoke[^;]*\b(insert|update)\b/);
    deleteSoParaAuthenticated(b, "public.erp_integration_configs");
  });

  it("nenhum grant entrega coluna proibida nem dá nada ao anon", () => {
    const grants = [...codigo.matchAll(/grant [^;]*;/g)].map((m) => m[0]);
    expect(grants.length).toBeGreaterThan(0);
    for (const g of grants) {
      expect(g).not.toMatch(/\b(api_base|webhook_secret|access_token|refresh_token|outbound_auth_config|vault_secret_id|grant_id)\b/);
      expect(g).not.toMatch(/\banon\b|\bpublic\s*;/);
      expect(g).not.toMatch(/grant (select|insert|update|all) on /);
    }
  });

  it("o gatilho: sem login passa; com login, só o admin da empresa (antes e depois) muda", () => {
    const f = codigo.slice(codigo.indexOf("create or replace function public.so_admin_muda_conhecimento()"));
    expect(f).toMatch(/returns trigger\s+language plpgsql\s+security invoker\s+set search_path = public/);
    expect(f).toMatch(/if auth\.uid\(\) is null then\s+if tg_op = 'DELETE' then return old; end if;\s+return new;/);
    expect(f).toContain("if tg_op in ('INSERT', 'UPDATE') and not coalesce(public.org_admin(new.org_id), false) then");
    expect(f).toContain("if tg_op in ('UPDATE', 'DELETE') and not coalesce(public.org_admin(old.org_id), false) then");
    const recusas = f.match(/raise exception 'Só o administrador muda a base de conhecimento\.' using errcode = '42501';/g);
    expect(recusas).toHaveLength(2);
  });

  for (const t of ["knowledge_documents", "knowledge_chunks", "knowledge_facts", "ai_knowledge_faqs", "ai_knowledge_objections"]) {
    it(`gatilho em ${t}, com guarda e recriado sem duplicar`, () => {
      const b = bloco(`public.${t}`);
      expect(b).toContain(`drop trigger if exists so_admin_muda_conhecimento on public.${t};`);
      expect(b).toMatch(new RegExp(
        `create trigger so_admin_muda_conhecimento\\s+before insert or update or delete on public\\.${t}\\s+for each row execute function public\\.so_admin_muda_conhecimento\\(\\);`,
      ));
      expect(b.indexOf("drop trigger")).toBeLessThan(b.indexOf("create trigger"));
    });
  }

  it("todo revoke e todo gatilho estão dentro de uma guarda to_regclass", () => {
    const fora = codigo
      .replace(/if to_regclass\('[^']+'\) is not null then[\s\S]*?end if;/g, "")
      .replace(/create or replace function public\.so_admin_muda_conhecimento\(\)[\s\S]*?\$\$;/, "");
    expect(fora).not.toMatch(/\b(revoke|grant|create trigger|drop trigger|insert into)\b/);
  });
});
