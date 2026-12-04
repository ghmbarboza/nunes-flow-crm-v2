import { describe, expect, it } from "vitest";
import {
  DADOS_DOS_ITENS,
  GRUPOS_DAS_CONFIGURACOES,
  ITENS_DAS_CONFIGURACOES,
  caminhoDoItem,
  podeAbrir,
  rotaDasConfiguracoes,
} from "./catalogo";

describe("o catálogo de Configurações", () => {
  it("cada item está em um grupo só, e os grupos seguem a ordem dos itens", () => {
    expect(GRUPOS_DAS_CONFIGURACOES.flatMap((g) => g.itens)).toEqual([...ITENS_DAS_CONFIGURACOES]);
    expect(GRUPOS_DAS_CONFIGURACOES.map((g) => g.titulo)).toEqual(["Conta", "Vendas", "Atendimento", "Automação", "Conexões", "Começar"]);
  });

  it("o Geral virou Seu perfil e Empresa", () => {
    expect(ITENS_DAS_CONFIGURACOES).not.toContain("general");
    expect(DADOS_DOS_ITENS.perfil.titulo).toBe("Seu perfil");
    expect(DADOS_DOS_ITENS.empresa.titulo).toBe("Empresa");
  });

  it("a linha de cada cartão: uma frase curta, sem travessão nem jargão", () => {
    for (const item of ITENS_DAS_CONFIGURACOES) {
      const { descricao } = DADOS_DOS_ITENS[item];
      expect(descricao, item).toMatch(/^[A-ZÀ-Ú].*\.$/);
      expect(descricao.length, item).toBeLessThanOrEqual(80);
      expect(descricao, item).not.toMatch(/[—–]/);
      expect(descricao, item).not.toMatch(/\b(embed|UTM|template|Vault|SLA|NPS|webhook|ERP|de\/para)\b/i);
      // "e‑mail" com o hífen que não quebra: a linha não parte em "e-" e "mail".
      expect(descricao, item).not.toMatch(/e-mail/i);
    }
  });

  it("os de administrador: os de hoje, e Empresa (o banco recusa o membro ali)", () => {
    const deAdmin = ITENS_DAS_CONFIGURACOES.filter((item) => DADOS_DOS_ITENS[item].admin);
    expect(deAdmin).toEqual(["empresa", "capture", "importacao", "pontuacao", "canais", "ia", "email", "integrations", "api", "inicio"]);
    expect(podeAbrir("empresa", false)).toBe(false);
    expect(podeAbrir("empresa", true)).toBe(true);
    expect(podeAbrir("perfil", false)).toBe(true);
  });

  it("o caminho do item", () => {
    expect(caminhoDoItem("perfil")).toBe("/settings/perfil");
  });
});

describe("rotaDasConfiguracoes", () => {
  it("a entrada, com ou sem a barra do fim", () => {
    expect(rotaDasConfiguracoes("/settings", "", "")).toEqual({ tipo: "entrada" });
    expect(rotaDasConfiguracoes("/settings/", "?x=1", "#y")).toEqual({ tipo: "entrada" });
  });

  it("o item, com a busca e o # que vierem", () => {
    expect(rotaDasConfiguracoes("/settings/ia", "", "")).toEqual({ tipo: "item", item: "ia" });
    expect(rotaDasConfiguracoes("/settings/ia", "?aba=knowledge", "#x")).toEqual({ tipo: "item", item: "ia" });
    expect(rotaDasConfiguracoes("/settings/automations", "?secao=cadencias", "")).toEqual({ tipo: "item", item: "automations" });
  });

  it("com sobra no caminho, leva ao item, com a busca e o #", () => {
    expect(rotaDasConfiguracoes("/settings/ia/versoes", "?aba=knowledge", "#x")).toEqual({
      tipo: "redirecionar",
      para: "/settings/ia?aba=knowledge#x",
    });
    expect(rotaDasConfiguracoes("/settings/team/", "", "")).toEqual({ tipo: "redirecionar", para: "/settings/team" });
    expect(rotaDasConfiguracoes("/settings/api/a/b", "", "")).toEqual({ tipo: "redirecionar", para: "/settings/api" });
  });

  it("os endereços antigos levam aos novos", () => {
    expect(rotaDasConfiguracoes("/settings/general", "", "")).toEqual({ tipo: "redirecionar", para: "/settings/perfil" });
    expect(rotaDasConfiguracoes("/settings/security", "", "")).toEqual({ tipo: "redirecionar", para: "/settings/team#seguranca" });
    expect(rotaDasConfiguracoes("/settings/automations", "?secao=funil", "#etapas")).toEqual({ tipo: "redirecionar", para: "/settings/funil#etapas" });
    expect(rotaDasConfiguracoes("/settings/integrations", "?integration=channels", "")).toEqual({ tipo: "redirecionar", para: "/settings/canais" });
    // A importação de conversas saiu de Integrações e foi para Importação (spec do acabamento, decisão 3).
    expect(rotaDasConfiguracoes("/settings/integrations", "?integration=import-history", "#x")).toEqual({
      tipo: "redirecionar",
      para: "/settings/importacao?secao=conversas#x",
    });
  });

  it("segmento desconhecido volta à entrada, mesmo um nome do Object", () => {
    for (const s of ["nao-existe", "constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(rotaDasConfiguracoes(`/settings/${s}`, "", ""), s).toEqual({ tipo: "redirecionar", para: "/settings" });
    }
  });
});
