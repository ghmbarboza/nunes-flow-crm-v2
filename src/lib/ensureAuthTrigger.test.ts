// SEG-11 / ENT-11: a ensure-auth-trigger (supabase/functions/ensure-auth-trigger/nucleo.ts)
// responde só { ok, message } genérica a qualquer visitante; o detalhe vai para o log.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MSG_ATENCAO, MSG_PRONTO, conferirProjeto, type PortasDoTrigger,
} from "../../supabase/functions/ensure-auth-trigger/nucleo";

const CADASTRO_EM_DIA = "insert into public.user_roles ... 'admin'::app_role ... 'member'::app_role";
const SEGREDO = "relation \"vault.secrets\" does not exist; ana@empresa.com";

function portas(o: { infraFalha?: boolean; triggerFalha?: boolean; legado?: boolean; lanca?: boolean } = {}) {
  const chamadas: string[] = [];
  const logs: string[] = [];
  const p: PortasDoTrigger = {
    garantirInfra: async () => {
      chamadas.push("infra");
      if (o.lanca) throw new Error(SEGREDO);
      return o.infraFalha ? { data: null, error: { message: SEGREDO } } : { data: { criado: [] }, error: null };
    },
    garantirTrigger: async () => {
      chamadas.push("trigger");
      return o.triggerFalha ? { data: null, error: { message: SEGREDO } } : { data: { ok: true, created: false }, error: null };
    },
    corpoDoCadastro: async () => {
      chamadas.push("def");
      return { data: o.legado ? `${CADASTRO_EM_DIA} 'agent'::app_role` : CADASTRO_EM_DIA, error: null };
    },
    log: (_n, m) => logs.push(m),
  };
  return { p, chamadas, logs };
}

describe("ensure-auth-trigger", () => {
  it("tudo certo: só ok e a frase genérica", async () => {
    const { p } = portas();
    expect(await conferirProjeto(p)).toEqual({ ok: true, message: MSG_PRONTO });
  });

  it("a infra falha: registra no log e segue para o trigger de cadastro", async () => {
    const { p, chamadas, logs } = portas({ infraFalha: true });
    const r = await conferirProjeto(p);
    expect(chamadas).toEqual(["infra", "trigger", "def"]);
    expect(r).toEqual({ ok: false, message: MSG_ATENCAO });
    expect(logs.join("\n")).toContain(SEGREDO);
  });

  it("a infra lança exceção: registra no log e o trigger de cadastro roda igual", async () => {
    const { p, chamadas, logs } = portas({ lanca: true });
    const r = await conferirProjeto(p);
    expect(chamadas).toEqual(["infra", "trigger", "def"]);
    expect(r).toEqual({ ok: false, message: MSG_ATENCAO });
    expect(logs.join("\n")).toContain(SEGREDO);
  });

  it("o erro do banco nunca vai na resposta, só no log", async () => {
    for (const o of [{ infraFalha: true }, { triggerFalha: true }, { lanca: true }]) {
      const { p, logs } = portas(o);
      const r = await conferirProjeto(p);
      expect(Object.keys(r).sort()).toEqual(["message", "ok"]);
      expect(r.ok).toBe(false);
      expect(JSON.stringify(r)).not.toContain("vault");
      expect(logs.join("\n")).toContain(SEGREDO);
    }
  });

  it("cadastro com o papel legado: não está pronto", async () => {
    const { p } = portas({ legado: true });
    expect((await conferirProjeto(p)).ok).toBe(false);
  });

  it("o index.ts não conta contas, não importa npm puro e devolve o núcleo", () => {
    const codigo = readFileSync(resolve(__dirname, "../../supabase/functions/ensure-auth-trigger/index.ts"), "utf8");
    expect(codigo).not.toMatch(/counts|user_roles|from\("profiles"\)/);
    expect(codigo).not.toContain('from "npm:');
    expect(codigo).toContain("conferirProjeto(portas)");
    expect(codigo).toMatch(/return json\(resultado\);/);
  });

  it("o TriggerHealthCheck do App.tsx segue lendo ok e message", () => {
    const app = readFileSync(resolve(__dirname, "../App.tsx"), "utf8");
    expect(app).toContain('.invoke("ensure-auth-trigger")');
    expect(app).toContain("(data as { ok?: boolean })?.ok");
    expect(app).toContain("(data as { message?: string })?.message");
  });
});
