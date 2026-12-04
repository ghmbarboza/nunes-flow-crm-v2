import type { Dialogo } from "../dialogo";
import type { Opcao } from "../interpretar";
import { nomeDaEmpresa as nomeDaEmpresaOuVazio, type ContextoConversa } from "../roteiro";

/** Vocabulário e ajudas que todos os roteiros de ação usam. */

export const nomeDaAtendente = (ctx: ContextoConversa) => (ctx.respostas["ia.nome"] ?? ctx.agente?.agent_name ?? "").trim() || "Assistente";
export const nomeDaEmpresa = (ctx: ContextoConversa) => nomeDaEmpresaOuVazio(ctx) || "sua empresa";
/**
 * O texto do erro. O supabase-js devolve o erro do banco como objeto comum (não `Error`): sem
 * ler o `message` dele, a conversa dizia "[object Object]".
 */
export const mensagemDe = (e: unknown): string => {
  if (e instanceof Error) return e.message;
  const message = typeof e === "object" && e !== null ? (e as { message?: unknown }).message : undefined;
  return typeof message === "string" && message ? message : String(e);
};

export const sim = (rotulo = "Sim", palavras: string[] = []): Opcao => ({ valor: "sim", rotulo, palavras });
export const depois = (rotulo = "Deixar para depois", palavras: string[] = []): Opcao => ({ valor: "depois", rotulo, palavras });
export const tentar = (rotulo = "Tentar de novo"): Opcao => ({
  valor: "tentar", rotulo, palavras: ["tentar", "tenta", "tente", "de novo", "novamente", "outra vez", "repetir", "repete", "sim", "vamos", "bora", "pode", "ok", "tenta de novo", "tentar de novo", "mais uma vez"],
});
export const TENTAR_OU_DEPOIS: Opcao[] = [tentar(), depois()];

/**
 * Executa `fazer`; se falhar, conta o erro e pergunta se tenta de novo ou
 * deixa para depois. `ok: false` quando a pessoa desistiu ou a tela fechou.
 */
export async function comTentativas<T>(
  d: Dialogo,
  fazer: () => Promise<T>,
  pergunta = "Quer tentar de novo, ou deixar para depois?",
): Promise<{ ok: true; valor: T } | { ok: false }> {
  for (;;) {
    try {
      return { ok: true, valor: await fazer() };
    } catch (e) {
      if (d.encerrado()) return { ok: false };
      await d.falar(`Não deu certo: ${mensagemDe(e)}`);
      const r = await d.perguntar(pergunta, { opcoes: TENTAR_OU_DEPOIS, reformular: "Tento de novo, ou deixo para depois?" });
      if (r.cancelada || r.opcao !== "tentar") return { ok: false };
    }
  }
}

/** Mostra "fazendo…" enquanto `fazer` roda e tira o aviso no fim, dê certo ou não. */
export async function emAndamento<T>(d: Dialogo, texto: string, fazer: () => Promise<T>): Promise<T> {
  const id = await d.mostrar({ tipo: "andamento", texto });
  try {
    return await fazer();
  } finally {
    d.atualizar(id, null);
  }
}

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
