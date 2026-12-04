// Conferência da chave da Anthropic, sem Deno e sem import remoto: a
// store-api-key confere antes de guardar, e a validate-api-key confere a chave
// já guardada. O vitest testa em src/lib/chaveAnthropic.test.ts.
//
// POR QUE CONFERIR: a chave da organização entra na frente da fila de IA
// (_shared/ai.ts). Uma chave errada guardada não derruba o atendimento (a
// reserva responde), mas ninguém percebe: toda resposta paga uma tentativa
// perdida e a pessoa acha que está no Claude. A conferência é um pedido mínimo
// de verdade ao modelo das respostas, porque só ele mostra também a conta sem
// crédito e a chave sem acesso ao modelo (listar modelos passaria nos dois).
//
// REGRA: a chave só deixa de ser guardada quando a Anthropic a recusa ou
// quando não deu para falar com a Anthropic. Nos outros casos ela é guardada
// com um aviso que diz o que resolver: um defeito do nosso pedido de teste não
// pode impedir ninguém de cadastrar a chave.

/** Nome do serviço no Vault (o mesmo de SERVICOS_DE_IA.anthropic em ai.ts). */
export const SERVICO_DA_ANTHROPIC = "anthropic";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

/** Tempo que a Anthropic tem para responder ao pedido de teste. */
const LIMITE_PADRAO_MS = 15_000;

/**
 * Sem espaço, quebra de linha nem caractere de controle: com eles o cabeçalho
 * x-api-key nem sai (o fetch lança) e pareceria que a Anthropic está fora do ar.
 */
export const FORMATO_DA_CHAVE = /^[\x21-\x7E]{8,400}$/;

export const MSG_CHAVE_FORMATO =
  "Esta não parece uma chave da Anthropic. Copie a chave inteira no console (ela começa com sk-ant-) e cole de novo. A chave não foi guardada.";
export const MSG_CHAVE_RECUSADA =
  "A Anthropic não reconheceu esta chave. Copie a chave inteira no console (ela começa com sk-ant-) e cole de novo. A chave não foi guardada.";
export const MSG_ANTHROPIC_INDISPONIVEL =
  "Não deu para conferir a chave com a Anthropic agora. Tente de novo em alguns instantes. A chave não foi guardada.";
export const AVISO_SEM_SALDO =
  "A chave está certa, mas a conta da Anthropic está sem crédito ou chegou ao limite de gasto. Coloque crédito ou aumente o limite em Billing, no console da Anthropic. Até lá, as respostas saem pela IA da plataforma.";
export const AVISO_SEM_ACESSO =
  "A chave foi aceita, mas não tem acesso ao modelo das respostas. Confira as permissões da chave no console da Anthropic. Até lá, as respostas saem pela IA da plataforma.";
export const AVISO_NO_LIMITE =
  "A chave está certa, mas a conta chegou ao limite de uso da Anthropic agora. Quando o limite liberar, as respostas passam a sair por ela. Até lá, saem pela IA da plataforma.";
export const AVISO_NAO_CONFERIDA =
  "A chave foi guardada, mas não deu para confirmar que ela funciona. Teste em Configurações › Integrações, na lista de chaves cadastradas.";

export type SituacaoDaChave =
  | "ok"
  | "recusada"
  | "indisponivel"
  | "sem_saldo"
  | "sem_acesso"
  | "no_limite"
  | "nao_conferida";

export interface ConferenciaDaChave {
  situacao: SituacaoDaChave;
  /** A chave pode ir para o cofre: tudo, menos a recusada e a que não deu para conferir. */
  guardar: boolean;
  /** O que dizer à pessoa: o erro (quando não guarda) ou o aviso (quando guarda com ressalva). Vazio no ok. */
  texto: string;
}

export interface PortasDaConferencia {
  fetch: typeof fetch;
  /** O modelo das respostas aos clientes: é com ele que a chave precisa funcionar. */
  modelo: string;
  limiteMs?: number;
}

const RESULTADOS: Record<SituacaoDaChave, ConferenciaDaChave> = {
  ok: { situacao: "ok", guardar: true, texto: "" },
  recusada: { situacao: "recusada", guardar: false, texto: MSG_CHAVE_RECUSADA },
  indisponivel: { situacao: "indisponivel", guardar: false, texto: MSG_ANTHROPIC_INDISPONIVEL },
  sem_saldo: { situacao: "sem_saldo", guardar: true, texto: AVISO_SEM_SALDO },
  sem_acesso: { situacao: "sem_acesso", guardar: true, texto: AVISO_SEM_ACESSO },
  no_limite: { situacao: "no_limite", guardar: true, texto: AVISO_NO_LIMITE },
  nao_conferida: { situacao: "nao_conferida", guardar: true, texto: AVISO_NAO_CONFERIDA },
};

interface ErroDaAnthropic {
  error?: { type?: unknown; message?: unknown; details?: { error_code?: unknown } | null } | null;
}

/**
 * A situação da chave pela resposta de erro da Anthropic (doc de erros de
 * 10/11/2026). Conta sem crédito já veio como 400 e como 402; o limite de
 * gasto que a pessoa mesma definiu vem como 400, e o teto do plano como 429
 * com `enforced_spend_limit_reached`.
 */
export function situacaoPeloErro(status: number, corpo: ErroDaAnthropic | null): SituacaoDaChave {
  const mensagem = typeof corpo?.error?.message === "string" ? corpo.error.message : "";
  if (status === 401) return "recusada";
  if (status === 402 || corpo?.error?.type === "billing_error") return "sem_saldo";
  if (status === 403 || status === 404) return "sem_acesso";
  if (status === 429) {
    return corpo?.error?.details?.error_code === "enforced_spend_limit_reached" ? "sem_saldo" : "no_limite";
  }
  if (status >= 500) return "indisponivel";
  if (status === 400 && /credit balance|usage limits|billing/i.test(mensagem)) return "sem_saldo";
  return "nao_conferida";
}

/**
 * Confere a chave com um pedido mínimo ao modelo das respostas. Nunca lança, e
 * nunca registra a chave nem a mensagem do erro (ela pode citar parte da
 * chave): do erro, só o status e o tipo.
 */
export async function conferirChaveAnthropic(chave: string, portas: PortasDaConferencia): Promise<ConferenciaDaChave> {
  const valor = typeof chave === "string" ? chave.trim() : "";
  if (!FORMATO_DA_CHAVE.test(valor)) return { situacao: "recusada", guardar: false, texto: MSG_CHAVE_FORMATO };

  // O relógio cobre o pedido e a leitura do corpo. É um AbortController com
  // setTimeout (e não AbortSignal.timeout) para o vitest, em jsdom, rodar igual.
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), portas.limiteMs ?? LIMITE_PADRAO_MS);
  try {
    return await conferir(valor, portas, controle.signal);
  } catch {
    // Rede ou tempo esgotado: não prova nada sobre a chave.
    return RESULTADOS.indisponivel;
  } finally {
    clearTimeout(relogio);
  }
}

async function conferir(valor: string, portas: PortasDaConferencia, signal: AbortSignal): Promise<ConferenciaDaChave> {
  const resp = await portas.fetch(ANTHROPIC_URL, {
    method: "POST",
    signal,
    headers: {
      "x-api-key": valor,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    // O raciocínio conta no limite: com 16 tokens a resposta pode vir sem
    // texto, e não importa. Chegou 200, a chave funciona com este modelo.
    body: JSON.stringify({ model: portas.modelo, max_tokens: 16, messages: [{ role: "user", content: "oi" }] }),
  });

  if (resp.ok) {
    await resp.body?.cancel().catch(() => {});
    return RESULTADOS.ok;
  }

  const corpo = (await resp.json().catch(() => null)) as ErroDaAnthropic | null;
  const situacao = situacaoPeloErro(resp.status, corpo);
  const bruto = corpo?.error?.type;
  const tipo = typeof bruto === "string" && /^[a-z_]{1,40}$/.test(bruto) ? bruto : "sem tipo";
  console.warn(`[chave-anthropic] conferência: ${situacao} (HTTP ${resp.status}, ${tipo})`);
  return RESULTADOS[situacao];
}
