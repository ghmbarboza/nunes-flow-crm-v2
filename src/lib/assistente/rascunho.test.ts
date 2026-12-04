import { FunctionsHttpError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MSG_SESSAO_EXPIRADA } from "@/integrations/supabase/functionError";

/**
 * O rascunho do Seu dia do lado da tela: o state da navegação conferido
 * (rascunhoValido) e o pedido à function `assistente` (pedirRascunho), com o
 * cliente do Supabase falso.
 */
const falso = vi.hoisted(() => ({ invocar: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => falso.invocar(...a) } },
}));

import {
  MAX_RASCUNHO, pedirRascunho, rascunhoValido, TEXTO_FUNCTION_ANTIGA, TEXTO_RASCUNHO_DESCARTADO, type EstadoDoRascunho,
} from "./rascunho";

const CONVERSA = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d";
const OUTRA = "3d4e5f60-7182-4c9d-8e0f-2a3b4c5d6e7f";
const estado = (texto: unknown, conversaId: unknown = CONVERSA) => ({ rascunho: { conversaId, texto } });
/** A resposta fora de 2xx como o supabase-js entrega: o corpo fica em `context`. */
const http = (status: number, corpo?: unknown) => ({
  data: null,
  error: new FunctionsHttpError(new Response(corpo === undefined ? "" : JSON.stringify(corpo), { status })),
});

beforeEach(() => {
  falso.invocar.mockReset();
});

describe("rascunhoValido", () => {
  it("devolve o texto do state na conversa para a qual foi escrito", () => {
    const state: EstadoDoRascunho = { rascunho: { conversaId: CONVERSA, texto: "Oi, Ana! Posso te mandar a proposta hoje?" } };
    expect(rascunhoValido(state, CONVERSA)).toBe("Oi, Ana! Posso te mandar a proposta hoje?");
  });

  it("em outra conversa, null", () => {
    expect(rascunhoValido(estado("Oi"), OUTRA)).toBeNull();
    expect(rascunhoValido(estado("Oi", OUTRA), CONVERSA)).toBeNull();
  });

  it("apara o texto; vazio depois de aparado não vale", () => {
    expect(rascunhoValido(estado("  Oi, Ana.\n"), CONVERSA)).toBe("Oi, Ana.");
    expect(rascunhoValido(estado(""), CONVERSA)).toBeNull();
    expect(rascunhoValido(estado(" \n\t "), CONVERSA)).toBeNull();
  });

  it("até MAX_RASCUNHO; acima, null (não corta: frase pela metade não serve)", () => {
    expect(MAX_RASCUNHO).toBe(600);
    const noTeto = "a".repeat(MAX_RASCUNHO);
    expect(rascunhoValido(estado(noTeto), CONVERSA)).toBe(noTeto);
    expect(rascunhoValido(estado(`  ${noTeto}  `), CONVERSA)).toBe(noTeto);
    expect(rascunhoValido(estado("a".repeat(MAX_RASCUNHO + 1)), CONVERSA)).toBeNull();
  });

  it("state sem a forma do rascunho, null", () => {
    for (const state of [null, undefined, "Oi", 42, [], {}, { rascunho: null }, { rascunho: "Oi" }, { outra: estado("Oi") }]) {
      expect(rascunhoValido(state, CONVERSA)).toBeNull();
    }
    expect(rascunhoValido(estado(42), CONVERSA)).toBeNull();
    expect(rascunhoValido(estado(["Oi"]), CONVERSA)).toBeNull();
    expect(rascunhoValido(estado("Oi", 1), CONVERSA)).toBeNull();
    expect(rascunhoValido({ rascunho: { texto: "Oi" } }, CONVERSA)).toBeNull();
  });

  it("sem conversa no link, null, mesmo com o state apontando para conversa vazia", () => {
    expect(rascunhoValido(estado("Oi", ""), "")).toBeNull();
  });

  it("campos a mais não atrapalham", () => {
    expect(rascunhoValido({ rascunho: { conversaId: CONVERSA, texto: "Oi", extra: 1 }, outro: true }, CONVERSA)).toBe("Oi");
  });

  it("o aviso de descarte é curto, em português, sem travessão", () => {
    expect(TEXTO_RASCUNHO_DESCARTADO).toBe("Não deu para pôr o rascunho nesta conversa.");
    expect(TEXTO_RASCUNHO_DESCARTADO).not.toMatch(/[—–]/);
  });
});

describe("pedirRascunho", () => {
  it("chama a function assistente uma vez, só com o corpo do rascunho", async () => {
    falso.invocar.mockResolvedValue({ data: { rascunho: "Oi, Ana! Posso te mandar a proposta hoje?" }, error: null });
    await expect(pedirRascunho(CONVERSA)).resolves.toEqual({ rascunho: "Oi, Ana! Posso te mandar a proposta hoje?" });
    expect(falso.invocar).toHaveBeenCalledTimes(1);
    expect(falso.invocar).toHaveBeenCalledWith("assistente", { body: { rascunho: { conversa_id: CONVERSA } } });
  });

  it("o rascunho volta aparado", async () => {
    falso.invocar.mockResolvedValue({ data: { rascunho: "\n Oi, Ana. \n" }, error: null });
    await expect(pedirRascunho(CONVERSA)).resolves.toEqual({ rascunho: "Oi, Ana." });
  });

  it("janela fechada volta como janela fechada, sem texto", async () => {
    falso.invocar.mockResolvedValue({ data: { janela_fechada: true }, error: null });
    await expect(pedirRascunho(CONVERSA)).resolves.toEqual({ janela_fechada: true });
  });

  it("erro fora de 2xx: a mensagem da function, lida com erroDeFunction", async () => {
    // Com acento: o erroDeFunction não confunde com function não publicada.
    falso.invocar.mockResolvedValue(http(404, { error: "Conversa não encontrada." }));
    await expect(pedirRascunho(CONVERSA)).rejects.toThrow(/^Conversa não encontrada\.$/);
  });

  it("a function antiga (400 \"Escreva a pergunta.\"): diz que a assistente ainda não foi atualizada nesta cópia", async () => {
    falso.invocar.mockResolvedValue(http(400, { error: "Escreva a pergunta." }));
    await expect(pedirRascunho(CONVERSA)).rejects.toThrow(/^A assistente ainda não foi atualizada nesta cópia\.$/);
    expect(TEXTO_FUNCTION_ANTIGA).toBe("A assistente ainda não foi atualizada nesta cópia.");
    // Os outros 400 seguem com a mensagem da function.
    falso.invocar.mockResolvedValue(http(400, { error: "Conversa inválida." }));
    await expect(pedirRascunho(CONVERSA)).rejects.toThrow(/^Conversa inválida\.$/);
  });

  it("409 da conversa encerrada chega com a mensagem da function", async () => {
    falso.invocar.mockResolvedValue(http(409, { error: "Conversa encerrada. Reabra para responder." }));
    await expect(pedirRascunho(CONVERSA)).rejects.toThrow(/^Conversa encerrada\. Reabra para responder\.$/);
  });

  it("401 vira o aviso de sessão vencida, e não a mensagem genérica do supabase-js", async () => {
    falso.invocar.mockResolvedValue(http(401, { error: "Não autorizado" }));
    await expect(pedirRascunho(CONVERSA)).rejects.toThrow(MSG_SESSAO_EXPIRADA);
  });

  it("500 sem corpo: o padrão do rascunho, com o status", async () => {
    falso.invocar.mockResolvedValue(http(500));
    await expect(pedirRascunho(CONVERSA)).rejects.toThrow("A assistente não escreveu o rascunho. (HTTP 500)");
  });

  it("200 com { error }: throw com a mensagem, como no AssistenteContext", async () => {
    falso.invocar.mockResolvedValue({ data: { error: "Seu limite de perguntas de hoje acabou." }, error: null });
    await expect(pedirRascunho(CONVERSA)).rejects.toThrow(/^Seu limite de perguntas de hoje acabou\.$/);
    falso.invocar.mockResolvedValue({ data: { error: { codigo: 1 } }, error: null });
    await expect(pedirRascunho(CONVERSA)).rejects.toThrow(/^A assistente não escreveu o rascunho\.$/);
  });

  it("resposta torta: erro, nunca um rascunho vazio ou acima do teto", async () => {
    for (const data of [null, {}, { rascunho: "" }, { rascunho: "   " }, { rascunho: 42 }, { rascunho: "a".repeat(MAX_RASCUNHO + 1) }, { janela_fechada: "sim" }]) {
      falso.invocar.mockResolvedValue({ data, error: null });
      await expect(pedirRascunho(CONVERSA)).rejects.toThrow(/^A assistente não escreveu o rascunho\.$/);
    }
  });
});
