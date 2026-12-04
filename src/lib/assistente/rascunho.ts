/**
 * O rascunho de mensagem do "Seu dia", do lado da tela
 * (docs/spec-assistente-seu-dia.md): pede o texto à function `assistente` e o
 * leva ao campo da conversa pelo state da navegação. Quem envia é a pessoa.
 *
 * O arquivo inteiro é da T6. A T5 só importa pedirRascunho e o simula nos
 * testes dela.
 */

import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
// Fonte única com a function: o teto e os tipos não podem divergir.
import {
  MAX_RASCUNHO,
  type CorpoDoRascunho,
  type RespostaDoRascunho,
} from "../../../supabase/functions/_shared/assistente/rascunho.ts";

export { MAX_RASCUNHO };
export type { CorpoDoRascunho, RespostaDoRascunho };

/**
 * O aviso quando o rascunho não vai para o campo: conversa encerrada, janela de
 * 24 h fechada, conversa fora da lista, lista com erro ou state de outra conversa.
 */
export const TEXTO_RASCUNHO_DESCARTADO = "Não deu para pôr o rascunho nesta conversa.";

/** O aviso quando a pessoa já tinha escrito no campo: o rascunho não troca o texto dela. */
export const TEXTO_CAMPO_COM_TEXTO = "O campo já tinha texto. O rascunho não entrou.";

/**
 * O que o campo da conversa fez com o rascunho: entrou; não havia campo
 * (encerrada, janela fechada, conversa fora da lista); ou já havia texto da
 * pessoa, que fica.
 */
export type DestinoDoRascunho = "entrou" | "sem_campo" | "campo_com_texto";

/** O erro do pedido quando a function não diz um melhor. */
const ERRO_DO_PEDIDO = "A assistente não escreveu o rascunho.";

/**
 * O 400 da function `assistente` antiga ao corpo do rascunho: ela só conhece a
 * pergunta do chat. Acontece na cópia que publicou a tela sem a function nova.
 */
const RESPOSTA_DA_FUNCTION_ANTIGA = "Escreva a pergunta.";
/** O que a pessoa lê nesse caso: a cópia ainda não publicou a function nova. */
export const TEXTO_FUNCTION_ANTIGA = "A assistente ainda não foi atualizada nesta cópia.";

/**
 * O state da navegação que leva o rascunho à conversa. Nunca a URL: só o
 * próprio app põe state, e um link de fora não preenche nada.
 */
export interface EstadoDoRascunho {
  rascunho: { conversaId: string; texto: string };
}

/** Aparado; vazio ou acima do teto não vale (não corta: frase pela metade não serve). */
function textoQueCabe(bruto: unknown): string | null {
  if (typeof bruto !== "string") return null;
  const texto = bruto.trim();
  return texto && texto.length <= MAX_RASCUNHO ? texto : null;
}

/**
 * O texto do rascunho do state, conferido, ou null. Só vale na conversa para a
 * qual foi escrito: em outra conversa, null.
 */
export function rascunhoValido(state: unknown, conversaId: string): string | null {
  if (!conversaId || !state || typeof state !== "object") return null;
  const rascunho: unknown = (state as { rascunho?: unknown }).rascunho;
  if (!rascunho || typeof rascunho !== "object") return null;
  const { conversaId: alvo, texto } = rascunho as { conversaId?: unknown; texto?: unknown };
  if (alvo !== conversaId) return null;
  return textoQueCabe(texto);
}

/**
 * Pede o rascunho da conversa à function `assistente`. Nada é enviado ao
 * cliente. Erro da function (status fora de 2xx, com `{ error }`) vira throw,
 * lido com erroDeFunction (src/integrations/supabase/functionError.ts), como o
 * AssistenteContext já faz.
 */
export async function pedirRascunho(conversaId: string): Promise<RespostaDoRascunho> {
  const corpo: CorpoDoRascunho = { rascunho: { conversa_id: conversaId } };
  const { data, error } = await supabase.functions.invoke<Record<string, unknown>>("assistente", { body: corpo });
  if (error) {
    const erro = await erroDeFunction(error, ERRO_DO_PEDIDO);
    // "Escreva a pergunta." não diz nada a quem pediu um rascunho.
    throw erro.message === RESPOSTA_DA_FUNCTION_ANTIGA ? new Error(TEXTO_FUNCTION_ANTIGA) : erro;
  }
  if (data?.error) throw new Error(typeof data.error === "string" && data.error.trim() ? data.error.trim() : ERRO_DO_PEDIDO);
  if (data?.janela_fechada === true) return { janela_fechada: true };
  // Resposta torta (versão antiga, corpo vazio): melhor o erro do que um campo vazio.
  const rascunho = textoQueCabe(data?.rascunho);
  if (!rascunho) throw new Error(ERRO_DO_PEDIDO);
  return { rascunho };
}
