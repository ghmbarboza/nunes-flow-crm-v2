// O catálogo de telas do assistente (supabase/functions/_shared/assistente/telas.ts)
// contra o app: as áreas do menu (AREAS) e os itens de Configurações
// (src/components/settings/catalogo.ts). Se uma área ou item mudar de id, rótulo,
// caminho, soAdmin ou ordem sem mudar o catálogo, este teste falha
// (docs/spec-assistente-abrir-tela.md, T2; docs/spec-ux-configuracoes.md).
import { describe, expect, it } from "vitest";
import { AREAS } from "@/components/casca/areas";
import { DADOS_DOS_ITENS, ITENS_DAS_CONFIGURACOES, caminhoDoItem } from "@/components/settings/catalogo";
import { TELAS_DO_APP } from "../../../supabase/functions/_shared/assistente/telas";

const areasDoCatalogo = TELAS_DO_APP.filter((t) => t.aba === undefined);
const itensDoCatalogo = TELAS_DO_APP.filter((t) => t.aba !== undefined);
const configuracoes = AREAS.find((a) => a.id === "configuracoes");

describe("o catálogo de telas contra o app", () => {
  it("as áreas: id, rótulo, caminho e soAdmin iguais às AREAS, na mesma ordem", () => {
    expect(areasDoCatalogo.map(({ id, rotulo, caminho, soAdmin }) => ({ id, rotulo, caminho, soAdmin }))).toEqual(
      AREAS.map((a) => ({ id: a.id, rotulo: a.rotulo, caminho: a.caminho, soAdmin: a.soAdmin === true })),
    );
  });

  it("os itens de Configurações: 'Configurações › <título>' e /settings/<item>, na ordem do catálogo do app", () => {
    expect(itensDoCatalogo.map(({ id, rotulo, caminho, aba }) => ({ id, rotulo, caminho, aba }))).toEqual(
      ITENS_DAS_CONFIGURACOES.map((item) => ({
        id: `config-${item}`,
        rotulo: `Configurações › ${DADOS_DOS_ITENS[item].titulo}`,
        caminho: caminhoDoItem(item),
        aba: item,
      })),
    );
  });

  it("todo item é só de administrador, porque a área Configurações é", () => {
    // A rota /settings/* inteira fica no <SoAdmin> do App.tsx, mesmo o item que o catálogo não marca.
    expect(configuracoes?.soAdmin).toBe(true);
    expect(configuracoes?.caminho).toBe("/settings");
    for (const item of itensDoCatalogo) expect(item.soAdmin).toBe(configuracoes?.soAdmin === true);
  });

  it("a pontuação não é área do menu: o catálogo manda para Configurações › Pontuação", () => {
    const ids = TELAS_DO_APP.map((t) => t.id);
    expect(ids).not.toContain("lead-scoring");
    expect(TELAS_DO_APP.some((t) => t.caminho === "/lead-scoring" || /lead scoring/i.test(t.rotulo))).toBe(false);
    expect(TELAS_DO_APP.find((t) => t.id === "config-pontuacao")).toEqual({
      id: "config-pontuacao",
      rotulo: "Configurações › Pontuação",
      caminho: "/settings/pontuacao",
      soAdmin: true,
      aba: "pontuacao",
    });
    // Análises ficou só com Metas.
    expect(areasDoCatalogo.map((t) => t.id).slice(-3)).toEqual(["metas", "configuracoes", "ajuda"]);
  });

  it("as áreas vêm antes dos itens, e nenhum id se repete", () => {
    const ids = TELAS_DO_APP.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(TELAS_DO_APP.slice(0, AREAS.length).every((t) => t.aba === undefined)).toBe(true);
    expect(TELAS_DO_APP).toHaveLength(AREAS.length + ITENS_DAS_CONFIGURACOES.length);
  });
});
