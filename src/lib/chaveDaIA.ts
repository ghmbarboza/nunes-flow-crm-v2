// A chave de IA da empresa (Anthropic), pedida no onboarding e em
// Configurações › Integrações: os nomes, os passos para criar a chave e a
// leitura da resposta da function `store-api-key`. Sem React: as telas e os
// tutoriais leem daqui, para dizerem a mesma coisa.

/** Nome do serviço no cofre (SERVICOS_DE_IA.anthropic em supabase/functions/_shared/ai.ts). */
export const SERVICO_DA_CHAVE_DE_IA = "anthropic";

/**
 * O modelo que responde aos clientes quando a empresa tem a chave da
 * Anthropic. É PADRAO.anthropic.chat em supabase/functions/_shared/ai.ts: o
 * teste (chaveDaIA.test.ts) falha se os dois deixarem de bater.
 */
export const ID_DO_MODELO_DAS_RESPOSTAS = "claude-haiku-5-5";
/** O nome do modelo como a pessoa lê. */
export const MODELO_DAS_RESPOSTAS = "Claude Haiku 5.5";

/** As telas do console da Anthropic que o passo a passo cita. */
export const CONSOLE_DA_ANTHROPIC = {
  chaves: "https://platform.claude.com/settings/keys",
  cobranca: "https://platform.claude.com/settings/billing",
} as const;

/** Como criar a chave, em linguagem de cliente (nomes dos botões como estão no console, em 10/11/2026). */
export const PASSOS_DA_CHAVE: readonly string[] = [
  "Abra o console da Anthropic e crie a sua conta.",
  "Em Billing, clique em Buy credits e coloque crédito.",
  "Em API keys, clique em Create key e copie a chave. Ela começa com sk-ant- e aparece uma vez só.",
  "Se quiser um teto de gasto, defina em Billing, na parte Spend limits.",
];

/** Em que pé ficou a chave que acabou de ser guardada (a `conferencia` da store-api-key). */
export type ConferenciaDaChave = "ok" | "sem_saldo" | "sem_acesso" | "no_limite" | "nao_conferida";

const CONFERENCIAS: readonly ConferenciaDaChave[] = ["ok", "sem_saldo", "sem_acesso", "no_limite", "nao_conferida"];

export interface ChaveGuardada {
  conferencia: ConferenciaDaChave;
  /** O que dizer à pessoa quando a chave foi guardada com ressalva; null quando está tudo certo. */
  aviso: string | null;
}

// O que dizer quando a chave não foi guardada e o servidor não mandou texto
// próprio (o texto da store-api-key, quando vem, vale mais que estes). Só o da
// sessão afirma "A chave não foi guardada.": nos outros, nem sempre dá para saber.
/** 401: o token da aba não vale mais, e o campo já foi limpo. */
export const MSG_CHAVE_SESSAO_EXPIROU =
  "Sua sessão expirou. Recarregue a página, entre de novo e cole a chave outra vez. A chave não foi guardada.";
/** A rede falhou: o pedido pode nem ter saído do navegador. */
export const MSG_CHAVE_SEM_REDE = "Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.";
/** O limite do pedido estourou: a chave pode ter sido guardada. */
export const MSG_CHAVE_DEMOROU =
  "A conferência demorou demais e não deu para confirmar se a chave foi guardada. Tente de novo.";
/** O resto: erro do runtime, do relay, corpo ilegível. */
export const MSG_CHAVE_NAO_GUARDOU = "Não deu para guardar a chave agora. Tente de novo em alguns instantes.";

/** O mesmo texto do servidor (AVISO_NAO_CONFERIDA em supabase/functions/_shared/chaveAnthropic.ts). */
export const AVISO_NAO_CONFERIDA =
  "A chave foi guardada, mas não deu para confirmar que ela funciona. Teste em Configurações › Integrações, na lista de chaves cadastradas.";

/**
 * Lê a resposta de sucesso da `store-api-key` para a chave da Anthropic.
 *
 * Resposta sem `conferencia` é a function antiga, de antes da conferência (a
 * tela foi publicada e as functions ainda não): a chave foi guardada sem
 * teste, e a tela diz isso em vez de afirmar que conferiu.
 */
export function lerChaveGuardada(data: unknown): ChaveGuardada {
  const corpo = (data && typeof data === "object" ? data : {}) as { conferencia?: unknown; aviso?: unknown };
  const conferencia = CONFERENCIAS.find((c) => c === corpo.conferencia);
  if (!conferencia) return { conferencia: "nao_conferida", aviso: AVISO_NAO_CONFERIDA };
  if (conferencia === "ok") return { conferencia, aviso: null };
  const aviso = typeof corpo.aviso === "string" && corpo.aviso.trim() ? corpo.aviso.trim() : AVISO_NAO_CONFERIDA;
  return { conferencia, aviso };
}
