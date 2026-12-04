// O que a ferramenta abrir_tela faz (supabase/functions/_shared/assistente/telas.ts):
// naTela, abrirTela e as frases de cada retorno (docs/spec-assistente-abrir-tela.md, T1).
import { describe, expect, it } from "vitest";
import {
  abrirTela, naTela, respostaDeAbrirTela, respostaDeJaEsta, soAdministrador, TELA_DESCONHECIDA, TELAS_DO_APP, telaPorId,
} from "../../../supabase/functions/_shared/assistente/telas";

const tela = (id: string) => {
  const t = telaPorId(id);
  if (!t) throw new Error(`tela ${id} fora do catálogo`);
  return t;
};

describe("naTela", () => {
  it("a mesma rota é a tela; outra rota não", () => {
    expect(naTela("/deals", tela("negocios"))).toBe(true);
    expect(naTela("/contacts", tela("negocios"))).toBe(false);
  });

  it("a tela de detalhe não é a lista: compara o caminho exato", () => {
    // Mudou de propósito: antes /deals/123 contava como já estar em Negócios, e nada abria.
    expect(naTela("/deals/123", tela("negocios"))).toBe(false);
    expect(naTela("/contacts/123", tela("contatos"))).toBe(false);
    expect(naTela("/settings/ia/versoes", tela("config-ia"))).toBe(false);
  });

  it("Configurações é a entrada: a página de um item não é ela", () => {
    expect(naTela("/settings", tela("configuracoes"))).toBe(true);
    expect(naTela("/settings/", tela("configuracoes"))).toBe(true);
    expect(naTela("/settings?x=1#y", tela("configuracoes"))).toBe(true);
    expect(naTela("/settings/ia", tela("configuracoes"))).toBe(false);
    expect(naTela("/settings/ia/versoes", tela("configuracoes"))).toBe(false);
    expect(naTela("/settings/perfil", tela("configuracoes"))).toBe(false);
  });

  it("sem '/' no limite não conta: /settingsX não está em Configurações", () => {
    expect(naTela("/settingsX", tela("configuracoes"))).toBe(false);
    expect(naTela("/settings-velha", tela("configuracoes"))).toBe(false);
    expect(naTela("/dealsX", tela("negocios"))).toBe(false);
  });

  it("tira busca, âncora e a barra do fim", () => {
    expect(naTela("/deals?funil=2", tela("negocios"))).toBe(true);
    expect(naTela("/deals#topo", tela("negocios"))).toBe(true);
    expect(naTela("/deals/", tela("negocios"))).toBe(true);
    expect(naTela("/settings/ia/?aba=x#y", tela("config-ia"))).toBe(true);
    expect(naTela("/deals", { caminho: "/deals/?x=1" })).toBe(true);
  });

  it("a entrada não vale como item: Seu perfil é /settings/perfil", () => {
    expect(naTela("/settings", tela("config-perfil"))).toBe(false);
    expect(naTela("/settings/", tela("config-perfil"))).toBe(false);
    expect(naTela("/settings/perfil", tela("config-perfil"))).toBe(true);
    expect(naTela("/settings/empresa", tela("config-empresa"))).toBe(true);
    expect(naTela("/settings/empresa", tela("config-perfil"))).toBe(false);
    expect(naTela("/settings", tela("config-ia"))).toBe(false);
  });

  it("uma aba não é a outra, nem a que começa igual", () => {
    expect(naTela("/settings/ia", tela("config-integrations"))).toBe(false);
    expect(naTela("/settings/agenda", tela("agenda"))).toBe(false);
  });

  it("sem tela atual (ou com uma que não é rota), false", () => {
    expect(naTela(null, tela("negocios"))).toBe(false);
    expect(naTela("", tela("negocios"))).toBe(false);
    expect(naTela("deals", tela("negocios"))).toBe(false);
  });
});

describe("abrirTela", () => {
  it("id válido: navegar com a tela e a frase de abrir", () => {
    const r = abrirTela({ tela: "negocios", ehAdmin: false, telaAtual: "/dashboard" });
    expect(r.navegar).toEqual(tela("negocios"));
    expect(r.jaEsta).toBeNull();
    expect(r.paraOModelo).toEqual({ ok: true, abriu: "Negócios", responda: "Abri Negócios." });
  });

  it("sem tela atual também abre", () => {
    expect(abrirTela({ tela: "contatos", ehAdmin: true, telaAtual: null }).navegar?.id).toBe("contatos");
  });

  it("id fora do catálogo: erro para o modelo, sem navegar nem jaEsta", () => {
    for (const id of ["nao-existe", "/deals", "", 42, null, undefined, { id: "negocios" }, "NEGOCIOS"]) {
      const r = abrirTela({ tela: id, ehAdmin: true, telaAtual: "/dashboard" });
      expect(r).toEqual({ navegar: null, jaEsta: null, paraOModelo: { erro: TELA_DESCONHECIDA } });
    }
  });

  it("membro pedindo tela só de administrador: a frase de só administrador, sem navegar", () => {
    for (const id of ["configuracoes", "config-ia", "config-perfil", "config-empresa", "config-agenda"]) {
      const r = abrirTela({ tela: id, ehAdmin: false, telaAtual: "/dashboard" });
      expect(r.navegar).toBeNull();
      expect(r.jaEsta).toBeNull();
      expect(r.paraOModelo).toEqual({ erro: soAdministrador(tela(id)) });
    }
    expect(soAdministrador(tela("config-ia"))).toBe(
      "Configurações › IA é uma tela só de administrador. Diga isso à pessoa e sugira pedir a um administrador.",
    );
  });

  it("administrador abre a tela só de administrador", () => {
    const r = abrirTela({ tela: "config-ia", ehAdmin: true, telaAtual: "/dashboard" });
    expect(r.navegar?.caminho).toBe("/settings/ia");
    expect(r.paraOModelo).toEqual({ ok: true, abriu: "Configurações › IA", responda: "Abri Configurações › IA." });
  });

  it("já está na tela: jaEsta, sem navegar, e a frase de já está", () => {
    const r = abrirTela({ tela: "negocios", ehAdmin: false, telaAtual: "/deals/?x=1" });
    expect(r.navegar).toBeNull();
    expect(r.jaEsta).toEqual(tela("negocios"));
    expect(r.paraOModelo).toEqual({ ok: true, jaEsta: "Negócios", responda: "Você já está em Negócios." });
  });

  it("na tela de detalhe, pedir a lista abre a lista", () => {
    const r = abrirTela({ tela: "negocios", ehAdmin: false, telaAtual: "/deals/abc?x=1" });
    expect(r.navegar?.id).toBe("negocios");
    expect(r.jaEsta).toBeNull();
  });

  it("na entrada, pedir um item abre o item; na página do item, jaEsta; na página de um item, pedir Configurações abre a entrada", () => {
    expect(abrirTela({ tela: "config-perfil", ehAdmin: true, telaAtual: "/settings" }).navegar?.id).toBe("config-perfil");
    expect(abrirTela({ tela: "config-team", ehAdmin: true, telaAtual: "/settings" }).navegar?.id).toBe("config-team");
    expect(abrirTela({ tela: "config-ia", ehAdmin: true, telaAtual: "/settings/ia?aba=knowledge" }).jaEsta?.id).toBe("config-ia");
    expect(abrirTela({ tela: "configuracoes", ehAdmin: true, telaAtual: "/settings/ia" }).navegar?.id).toBe("configuracoes");
    expect(abrirTela({ tela: "configuracoes", ehAdmin: true, telaAtual: "/settings" }).jaEsta?.id).toBe("configuracoes");
  });

  it("em /settingsX, pedir Configurações abre (não é a mesma tela)", () => {
    const r = abrirTela({ tela: "configuracoes", ehAdmin: true, telaAtual: "/settingsX" });
    expect(r.navegar?.id).toBe("configuracoes");
    expect(r.jaEsta).toBeNull();
  });

  it("o membro recusado antes do jaEsta: nunca ganha a frase de já está numa tela de administrador", () => {
    const r = abrirTela({ tela: "configuracoes", ehAdmin: false, telaAtual: "/settings" });
    expect(r.jaEsta).toBeNull();
    expect(r.paraOModelo).toHaveProperty("erro");
  });
});

describe("as frases", () => {
  it("abrir e já está, com o rótulo", () => {
    expect(respostaDeAbrirTela({ rotulo: "Contatos" })).toBe("Abri Contatos.");
    expect(respostaDeJaEsta({ rotulo: "Contatos" })).toBe("Você já está em Contatos.");
  });

  it("sem travessão em nenhuma frase", () => {
    const frases = [TELA_DESCONHECIDA, ...TELAS_DO_APP.flatMap((t) => [soAdministrador(t), respostaDeAbrirTela(t), respostaDeJaEsta(t)])];
    for (const f of frases) expect(f).not.toMatch(/[—–]/);
  });
});
