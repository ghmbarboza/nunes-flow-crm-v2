import { supabase } from "@/integrations/supabase/client";
import { ESPERA_REENVIO_S, segundosParaReenviar } from "@/lib/confirmacaoEmail";

import { traduzirErroConta } from "./erros";

/**
 * O resultado de um envio do link de confirmação:
 * - `ok`: o link saiu;
 * - `segundos`: um link saiu há pouco e o próximo só daqui a tantos segundos;
 * - `erro`: não deu para enviar, com o texto que diz o que fazer.
 */
export type Reenvio = { ok: true } | { ok: false; segundos: number } | { ok: false; erro: string };

/** Quanto o reenvio pode esperar o Auth: depois disso, o Entrar mostra o cartão com o erro. */
export const LIMITE_REENVIO_MS = 10_000;

/**
 * Quando saiu o último link para cada e-mail, nesta aba (sobrevive a recarregar a página). Cada
 * envio gasta a cota de e-mails do projeto, que é pequena: o Entrar não reenvia sozinho o que
 * acabou de sair. Sem `sessionStorage` (modo privado, bloqueio), fica só na memória.
 */
const CHAVE_SESSAO = "via:confirmacao-envios";
let memoria: Record<string, number> = {};

function lerEnvios(): Record<string, number> {
  try {
    const bruto = window.sessionStorage.getItem(CHAVE_SESSAO);
    const lido: unknown = bruto ? JSON.parse(bruto) : {};
    return lido && typeof lido === "object" ? (lido as Record<string, number>) : {};
  } catch {
    return memoria;
  }
}

function gravarEnvios(envios: Record<string, number>): void {
  memoria = envios;
  try {
    window.sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(envios));
  } catch {
    // Sem sessionStorage, a memória do módulo basta para esta aba.
  }
}

function chave(email: string): string {
  return email.trim().toLowerCase();
}

/** Marca que um link saiu para este e-mail no instante `quando` (o Criar conta manda o primeiro). */
export function registrarEnvio(email: string, quando = Date.now()): void {
  gravarEnvios({ ...lerEnvios(), [chave(email)]: quando });
}

/** Quantos segundos faltam para o próximo envio a este e-mail, pelo que saiu nesta aba. 0: pode enviar. */
export function esperaRestante(email: string, agora = Date.now()): number {
  const ultimo = lerEnvios()[chave(email)];
  if (typeof ultimo !== "number") return 0;
  return Math.max(0, Math.ceil((ultimo + ESPERA_REENVIO_S * 1000 - agora) / 1000));
}

/** Só para os testes: esquece os envios desta aba. */
export function esquecerEnvios(): void {
  gravarEnvios({});
}

/**
 * Manda de novo o link de confirmação do cadastro. O link volta para este endereço.
 * A espera vem dos segundos na mensagem do Auth ("after 37 seconds"), não do código HTTP: uma
 * recusa por pressa sem número cai no texto de "muitas tentativas". A espera pedida pelo Auth
 * também conta como envio, para o próximo Entrar não pedir de novo antes da hora.
 */
export async function reenviarConfirmacao(email: string, limiteMs = LIMITE_REENVIO_MS): Promise<Reenvio> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const estourou = new Promise<"estourou">((resolve) => {
    relogio = setTimeout(() => resolve("estourou"), limiteMs);
  });
  try {
    const resposta = await Promise.race([
      supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${window.location.origin}/` } }),
      estourou,
    ]);
    if (resposta === "estourou") return { ok: false, erro: traduzirErroConta("", "reenviar").mensagem };
    const { error } = resposta;
    if (!error) {
      registrarEnvio(email);
      return { ok: true };
    }
    const segundos = segundosParaReenviar(error);
    if (segundos !== null) {
      // Marca o envio de modo que a espera desta aba termine junto com a do Auth.
      registrarEnvio(email, Date.now() + (segundos - ESPERA_REENVIO_S) * 1000);
      return { ok: false, segundos };
    }
    return { ok: false, erro: traduzirErroConta(error, "reenviar").mensagem };
  } catch (falha) {
    return { ok: false, erro: traduzirErroConta(falha, "reenviar").mensagem };
  } finally {
    clearTimeout(relogio);
  }
}
