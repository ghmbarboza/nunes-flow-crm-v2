// SEG-6, CFG-10 e VEN-20: quem pode chamar cada function e de que empresa é o
// id que ela recebe. Lido pelo código-fonte: as functions são Deno e não rodam
// no vitest (a regra de admin em si é testada em usuario.test.ts).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const fonte = (nome: string) =>
  readFileSync(resolve(__dirname, `../../supabase/functions/${nome}/index.ts`), "utf8");

describe("campaign-dispatcher (SEG-6)", () => {
  const codigo = fonte("campaign-dispatcher");

  it("exige admin", () => {
    expect(codigo).toContain("usuarioAtivo(req, admin, { exigirAdmin: true })");
  });

  it("confere a empresa da campanha antes de qualquer outra resposta", () => {
    const leitura = codigo.indexOf('.from("campaigns")');
    const empresa = codigo.indexOf("if (!campaign || campaign.org_id !== sessao.usuario.orgId)");
    expect(leitura).toBeGreaterThan(-1);
    expect(empresa).toBeGreaterThan(leitura);
    for (const depois of ['"Campanha já concluída."', '"Campanha já está em envio."', "contasDaOrg(", "Campanhas em massa só"]) {
      expect(codigo.indexOf(depois), depois).toBeGreaterThan(empresa);
    }
    // Campanha de outra empresa responde como a que não existe.
    expect(codigo).not.toContain("Sem acesso a esta campanha");
  });
});

describe("message-templates (SEG-6)", () => {
  const codigo = fonte("message-templates");

  it("criar template é só de admin, antes de falar com o provedor", () => {
    const guarda = codigo.indexOf('if (action === "create" && !sessao.usuario.ehAdmin) return json({ error: MSG_SO_ADMIN }, 403);');
    expect(guarda).toBeGreaterThan(-1);
    expect(guarda).toBeLessThan(codigo.indexOf("acessoAosTemplates(admin"));
    expect(guarda).toBeLessThan(codigo.indexOf("fetch(createUrl"));
  });

  it("listar segue aberto a quem é da empresa", () => {
    expect(codigo).toContain("const sessao = await usuarioAtivo(req, admin);");
  });
});

describe("diagnose-ai-error (CFG-10)", () => {
  it("exige admin", () => {
    expect(fonte("diagnose-ai-error")).toContain("usuarioAtivo(req, admin, { exigirAdmin: true })");
  });
});

describe("import_id da empresa de quem chama (VEN-20)", () => {
  it("crm-connect confere o import_id do corpo com a empresa e a conexão antes de importar", () => {
    const codigo = fonte("crm-connect");
    const confere = codigo.indexOf('.eq("id", importId).eq("org_id", orgId).eq("connection_id", cx.id)');
    expect(confere).toBeGreaterThan(-1);
    expect(confere).toBeLessThan(codigo.indexOf("importarLote(ctx, lote)"));
    expect(codigo).toContain('if (!imp) return json({ error: "Importação não encontrada." }, 404);');
    // Toda escrita na importação repete o filtro da empresa.
    const escritas = codigo.match(/from\("imports"\)\.(update|select)\([\s\S]*?\.eq\("id", importId\)[^;]*;/g) ?? [];
    expect(escritas.length).toBeGreaterThanOrEqual(3);
    for (const e of escritas) expect(e).toContain('.eq("org_id", orgId)');
  });

  it("import-run lê e grava a importação só com a empresa de quem chama", () => {
    const codigo = fonte("import-run");
    const usos = codigo.match(/\.eq\("id", importId\)[^;]*;/g) ?? [];
    expect(usos.length).toBe(4);
    for (const u of usos) expect(u).toContain('.eq("org_id", orgId)');
  });
});
