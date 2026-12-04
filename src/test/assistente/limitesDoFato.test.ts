// Os tetos do fato e do ajuste ficam duplicados entre a function (Deno) e o
// front: este teste falha se um lado mudar sem o outro.
import { describe, expect, it } from "vitest";
import * as servidor from "../../../supabase/functions/_shared/assistente/fato";
import { MAX_LINHAS_DO_AJUSTE } from "../../../supabase/functions/_shared/assistente/ajuste";
import * as front from "@/lib/assistente/propostas";

describe("os tetos do fato e do ajuste", () => {
  it.each(["MAX_TITULO_DO_FATO", "MAX_TEXTO_DO_FATO", "MAX_PERGUNTA_DO_FATO", "MAX_AVISO_DO_FATO"] as const)("%s é igual nos dois lados", (nome) => {
    expect(typeof servidor[nome]).toBe("number");
    expect(front[nome]).toBe(servidor[nome]);
  });

  it("o card abre o trecho até o mesmo número de linhas que o servidor aceita", () => {
    expect(front.LINHAS_DO_AJUSTE).toBe(MAX_LINHAS_DO_AJUSTE);
  });

  it("o maior fato do servidor cabe nos tetos do front, aviso inclusive", () => {
    const fato = servidor.sugerirFato(
      { titulo: "t".repeat(500), texto: `Pix com ${"9".repeat(400)}% de desconto, ${"x".repeat(900)}`, pergunta: "p".repeat(500) },
      { pergunta: "adicione um fato do Pix", historico: [] },
    ).fato;
    expect(fato?.titulo.length).toBe(front.MAX_TITULO_DO_FATO);
    expect(fato?.texto.length).toBe(front.MAX_TEXTO_DO_FATO);
    expect(fato?.pergunta?.length).toBe(front.MAX_PERGUNTA_DO_FATO);
    expect(fato?.aviso?.length).toBe(front.MAX_AVISO_DO_FATO);
  });

  it("o fato no teto, com aviso, passa pelo fatoValido do front sem perder nada", () => {
    const fato = servidor.sugerirFato(
      { titulo: "t".repeat(500), texto: `Pix com ${"9".repeat(400)}% de desconto, ${"x".repeat(900)}`, pergunta: "p".repeat(500) },
      { pergunta: "adicione um fato do Pix", historico: [] },
    ).fato;
    expect(fato?.aviso).toBeTruthy();
    expect(front.fatoValido(fato)).toEqual(fato);
  });
});
