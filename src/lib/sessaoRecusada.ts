// Diz se o erro do `auth.getUser()` quer dizer que a sessão acabou de vez
// (encerrada, conta banida ou apagada). Erro de rede ou do servidor fora do ar
// não conta: nesse caso a pessoa fica no app e a próxima checagem tenta de novo.

const CODIGOS_DE_SESSAO_ENCERRADA = new Set(["session_not_found", "user_banned", "user_not_found"]);

type ErroDoAuth = { name?: unknown; status?: unknown; code?: unknown } | null | undefined;

export function sessaoRecusada(erro: ErroDoAuth): boolean {
  if (!erro) return false;
  // O auth-js troca o 403 `session_not_found` por este erro.
  if (erro.name === "AuthSessionMissingError") return true;
  if (typeof erro.code === "string" && CODIGOS_DE_SESSAO_ENCERRADA.has(erro.code)) return true;
  // Só a resposta da API conta; erro de rede vem como AuthRetryableFetchError.
  return erro.name === "AuthApiError" && (erro.status === 401 || erro.status === 403);
}

export const MENSAGEM_SESSAO_TERMINOU = "Sua sessão terminou. Entre de novo.";
