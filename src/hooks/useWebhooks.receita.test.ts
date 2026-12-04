import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));

import { RECEITAS_EXEMPLOS, lerReceitaDoEditor } from "./useWebhooks";

describe("receita no editor de destinos", () => {
  it("os exemplos do repositório são lidos: eventos e URL vêm da receita", () => {
    expect(RECEITAS_EXEMPLOS.map((e) => e.value)).toEqual(["webhook-generico", "tiny-erp", "hubspot"]);
    const tiny = lerReceitaDoEditor(RECEITAS_EXEMPLOS[1].json);
    expect(tiny.eventos).toEqual(["deal.won"]);
    expect(tiny.url).toBe("https://api.tiny.com.br/api2");
    // Sem base_url, a URL de exibição é a do primeiro passo.
    const generico = lerReceitaDoEditor(RECEITAS_EXEMPLOS[0].json);
    expect(generico.eventos).toEqual(["deal.won", "contact.updated"]);
    expect(generico.url).toBe("https://hooks.exemplo.com.br/flowcrm");
  });

  it("explica JSON inválido, receita sem eventos e sem URL", () => {
    expect(() => lerReceitaDoEditor("{ nao é json")).toThrow(/JSON válido/);
    expect(() => lerReceitaDoEditor('{"versao":1,"eventos":{}}')).toThrow(/pelo menos um evento/);
    expect(() => lerReceitaDoEditor('{"versao":1,"eventos":{"deal.won":[{"id":"a","metodo":"POST","url":"/x"}]}}')).toThrow(/base_url/);
  });
});
