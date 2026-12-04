// A migration 20261120120000_funcoes_so_com_login tira do visitante sem login
// (anon e public) duas funções do banco: executar_dispatcher_agora e
// buscar_conhecimento, que sem login lia a base de conhecimento de qualquer
// empresa. O app chama logado e as functions, com o service role.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(__dirname, "../../supabase/migrations/20261120120000_funcoes_so_com_login.sql"),
  "utf8",
);

const FUNCOES = ["public.executar_dispatcher_agora(text)", "public.buscar_conhecimento(uuid, text, integer)"];

describe("migration: funções só com login", () => {
  for (const f of FUNCOES) {
    it(`${f}: sai do anon e do public, fica para authenticated e service_role`, () => {
      expect(sql).toContain(`if to_regprocedure('${f}') is not null then`);
      expect(sql).toContain(`revoke execute on function ${f} from public, anon;`);
      expect(sql).toContain(`grant execute on function ${f} to authenticated, service_role;`);
      expect(sql).not.toMatch(new RegExp(`grant execute on function ${f.replace(/[().]/g, "\\$&")} to[^;]*\\banon\\b`));
    });
  }

  it("ninguém do app chama buscar_conhecimento sem login: o front usa o cliente logado", () => {
    const hook = readFileSync(resolve(__dirname, "../hooks/useConhecimento.ts"), "utf8");
    expect(hook).toContain('supabase.rpc("buscar_conhecimento"');
  });
});
