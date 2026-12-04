// O caso do diagnóstico na resposta da function `assistente`
// (docs/spec-assistente-cursor.md): a conversa e a resposta da IA que o
// cursor abre e marca com "Foi isto?".
//
// O caso só sai de um link que a própria leitura deste pedido devolveu
// (respostas_da_ia): o texto final é do modelo, que leu texto de cliente, e
// um cliente não pode apontar o cursor para outra conversa.
//
// Puro (o telas.ts não importa nada), para o vitest testar sem banco.
// Dono: construtor (c).
import type { RespostaDaIA } from "./conversasDaIa.ts";
import { respostaDeAbrirTela, respostaDeJaEsta } from "./telas.ts";

/** O campo `caso` da resposta da function. */
export interface CasoNaResposta {
  conversa_id: string;
  mensagem_id: string;
}

/** Um par que o respostas_da_ia devolveu neste pedido. */
export type ParVisto = Pick<RespostaDaIA, "conversa_id" | "mensagem_id">;

/** A ferramenta cujas respostas valem como caso (a lista mora em ferramentas.ts). */
export const FERRAMENTA_DAS_RESPOSTAS = "respostas_da_ia";

/**
 * O id no começo do valor: um uuid que não segue com hexa ou hífen. A
 * pontuação que encosta no fim ("…mensagem=<id>.") fica de fora sem precisar
 * ser limpa.
 */
const UUID_NO_COMECO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f-])/i;

/**
 * O link relativo da tela do WhatsApp, que é o que o respostas_da_ia devolve.
 * Começa no início, depois de espaço, de ":" ou "|" (lista e tabela) ou de um
 * sinal de markdown. Com host na frente (de qualquer site), o caractere antes
 * de "/whatsapp" é parte do host e não casa; "https:/whatsapp" também não. O
 * grupo é a query.
 */
const LINK_DO_WHATSAPP = /(?:^|[\s(<[\]"'`*_|]|(?<!https?):)\/whatsapp\?([^\s()<>[\]"'`#]*)/g;

/** Os parâmetros da query, sem decodificar (uuid não precisa). "&amp;" vale como "&". */
function parametros(query: string): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const parte of query.split(/&(?:amp;)?/)) {
    const igual = parte.indexOf("=");
    if (igual <= 0) continue;
    const chave = parte.slice(0, igual);
    // O primeiro vale: um segundo "conversa=" no mesmo link não troca o par.
    if (!mapa.has(chave)) mapa.set(chave, parte.slice(igual + 1));
  }
  return mapa;
}

/** O uuid do começo do valor, em minúsculas, ou null. */
const uuidDo = (valor: string | undefined) => UUID_NO_COMECO.exec(valor ?? "")?.[0].toLowerCase() ?? null;

/**
 * O caso da resposta, ou null.
 *
 * Contrato:
 * - só para admin: `ehAdmin` false dá null;
 * - lê os links relativos `/whatsapp?conversa=<id>&mensagem=<id>` do texto
 *   final (em markdown ou soltos, os dois parâmetros em qualquer ordem, "&" ou
 *   "&amp;"); link com host, de qualquer site, não conta;
 * - o link só da conversa (sem `mensagem=`) não aponta caso e é pulado;
 * - um link de mensagem com parâmetro faltando ou id que não é uuid: null;
 * - mais de um par diferente no texto (o modelo listou várias respostas e
 *   perguntou qual foi): null, a pessoa escolhe primeiro;
 * - o par único só vale se estiver em `vistas` (as respostas que o
 *   respostas_da_ia devolveu neste pedido, os dois ids iguais); senão null.
 */
export function casoDaResposta(
  texto: string,
  vistas: ReadonlyArray<ParVisto>,
  ehAdmin: boolean,
): CasoNaResposta | null {
  if (!ehAdmin || typeof texto !== "string") return null;
  let par: { conversa: string; mensagem: string } | null = null;
  for (const achado of texto.matchAll(LINK_DO_WHATSAPP)) {
    const p = parametros(achado[1]);
    if (!p.has("mensagem")) continue;
    const conversa = uuidDo(p.get("conversa"));
    const mensagem = uuidDo(p.get("mensagem"));
    if (!conversa || !mensagem) return null;
    // Outro par no mesmo texto: o modelo está perguntando qual foi.
    if (par && (par.conversa !== conversa || par.mensagem !== mensagem)) return null;
    par = { conversa, mensagem };
  }
  if (!par) return null;
  const { conversa, mensagem } = par;
  // Uuid vale sem caixa; o par devolvido é o da leitura, como o banco grava.
  const visto = vistas.find((v) =>
    typeof v.conversa_id === "string" && typeof v.mensagem_id === "string" &&
    v.conversa_id.toLowerCase() === conversa && v.mensagem_id.toLowerCase() === mensagem
  );
  return visto ? { conversa_id: visto.conversa_id, mensagem_id: visto.mensagem_id } : null;
}

/**
 * Os pares que um resultado do respostas_da_ia trouxe (o JSON que a
 * ferramenta devolve ao modelo). Erro, JSON quebrado ou item sem os dois ids
 * em texto: fica de fora.
 */
export function paresDoResultado(resultado: string): ParVisto[] {
  let lido: unknown;
  try {
    lido = JSON.parse(resultado);
  } catch {
    return [];
  }
  const respostas = (lido as { respostas?: unknown } | null)?.respostas;
  if (!Array.isArray(respostas)) return [];
  return respostas.flatMap((r) => {
    const { conversa_id, mensagem_id } = (r ?? {}) as Record<string, unknown>;
    return typeof conversa_id === "string" && typeof mensagem_id === "string" ? [{ conversa_id, mensagem_id }] : [];
  });
}

/**
 * Os campos dos cards e do cursor na resposta da function: `proposta` com o
 * `caminho` quando ele é conhecido (a proposta que já estava em andamento
 * volta só com o id), `fato`, `caso` e `navegar` (o id da tela) quando houver.
 */
export function camposDaResposta<F>(args: {
  propostaId: string | null;
  caminho?: "inteiro" | "ajuste";
  fato: F | null;
  caso: CasoNaResposta | null;
  /** O id da tela que a pessoa pediu para abrir (abrir_tela): vai como `navegar` só quando há. */
  navegar?: string | null;
}): { proposta?: { id: string; caminho?: "inteiro" | "ajuste" }; fato?: F; caso?: CasoNaResposta; navegar?: string } {
  const { propostaId, caminho, fato, caso, navegar } = args;
  return {
    ...(propostaId ? { proposta: { id: propostaId, ...(caminho ? { caminho } : {}) } } : {}),
    ...(fato ? { fato } : {}),
    ...(caso ? { caso } : {}),
    ...(navegar ? { navegar } : {}),
  };
}

// --- A resposta final da function ------------------------------------------------------------

/** Quando a proposta nasceu e o chat falhou depois: o card aparece do mesmo jeito. */
export const RESPOSTA_DA_PROPOSTA =
  "Estou preparando a proposta para a IA de atendimento. Ela aparece aqui em cerca de 1 minuto, e nada muda até você clicar em Aplicar.";
/** O mesmo, quando a proposta é o ajuste pontual: ele fica pronto em segundos. */
export const RESPOSTA_DO_AJUSTE =
  "Estou preparando o ajuste na IA de atendimento. Ele aparece aqui em instantes, e nada muda até você clicar em Aplicar.";
/**
 * Sem o caminho conhecido (a proposta que já estava em andamento, ou outro
 * caso sem `caminho`): não promete prazo, porque não se sabe qual é.
 */
export const RESPOSTA_SEM_CAMINHO =
  "Estou preparando a proposta para a IA de atendimento. Ela aparece aqui assim que ficar pronta, e nada muda até você clicar em Aplicar.";
/** Quando o fato saiu e o chat falhou depois: o card do fato aparece do mesmo jeito. */
export const RESPOSTA_DO_FATO =
  "Preparei o Fato com a informação certa. Abra em Fatos, confira e clique em Salvar fato: nada muda antes disso.";
/** Sem proposta, sem fato e sem texto: não há o que mostrar. */
export const RESPOSTA_VAZIA = "O assistente não conseguiu responder agora. Tente reformular.";

/** A frase quando a proposta nasceu e o chat não respondeu: pelo caminho, se ele é conhecido. */
export function fraseDeReserva(caminho: "inteiro" | "ajuste" | undefined): string {
  if (caminho === "ajuste") return RESPOSTA_DO_AJUSTE;
  if (caminho === "inteiro") return RESPOSTA_DA_PROPOSTA;
  return RESPOSTA_SEM_CAMINHO;
}

/**
 * O corpo e o status da resposta da function, depois da conversa com o modelo.
 *
 * Contrato:
 * - `texto`: o que a pessoa vê, já aparado e com os links limpos
 *   (limparLinks); o caso sai dele, por casoDaResposta;
 * - com proposta: ok, com o texto ou a frase de reserva do caminho;
 * - com fato (sem proposta): ok, com o texto ou RESPOSTA_DO_FATO;
 * - com a tela aberta (navegar, sem proposta, fato nem caso): ok, com o texto ou
 *   respostaDeAbrirTela. Com proposta, fato ou caso, o navegar fica de fora, na
 *   mesma ordem do app (roteiroDaResposta), que não abriria a tela;
 * - a pessoa já estava na tela (jaEsta, sem navegar): ok, com o texto ou
 *   respostaDeJaEsta;
 * - sem nada disso e sem texto: 502 com RESPOSTA_VAZIA;
 * - senão: ok com o texto;
 * - todo ok leva os campos de camposDaResposta (proposta com caminho, fato,
 *   caso e o navegar que vale), e membro nunca leva caso. O jaEsta não vai: não há
 *   o que abrir.
 */
export function respostaFinal<F>(args: {
  texto: string;
  vistas: ReadonlyArray<ParVisto>;
  ehAdmin: boolean;
  propostaId: string | null;
  caminho?: "inteiro" | "ajuste";
  fato: F | null;
  /**
   * A tela que a pessoa pediu para abrir (a da última chamada de abrir_tela que deu
   * navegar). Vai como `navegar` (o id), e o texto vazio ganha a frase
   * respostaDeAbrirTela em vez do erro de resposta vazia.
   */
  navegar?: { id: string; rotulo: string } | null;
  /** A pessoa já estava na tela pedida: o texto vazio ganha respostaDeJaEsta (sem `navegar`). */
  jaEsta?: { rotulo: string } | null;
}): { status: number; corpo: Record<string, unknown> } {
  const { texto, vistas, ehAdmin, propostaId, caminho, fato, navegar, jaEsta } = args;
  const caso = casoDaResposta(texto, vistas, ehAdmin);
  // A mesma ordem do app (fato, proposta, caso e só então navegar): com um dos outros,
  // o app não abriria a tela, e a resposta não pode levar um navegar que não acontece.
  const tela = !propostaId && !fato && !caso ? navegar ?? null : null;
  const cards = camposDaResposta({ propostaId, caminho, fato, caso, navegar: tela?.id ?? null });
  if (propostaId) return { status: 200, corpo: { ok: true, resposta: texto || fraseDeReserva(caminho), ...cards } };
  if (fato) return { status: 200, corpo: { ok: true, resposta: texto || RESPOSTA_DO_FATO, ...cards } };
  // A tela abre mesmo sem texto do modelo: a frase de reserva diz o que aconteceu.
  if (tela) return { status: 200, corpo: { ok: true, resposta: texto || respostaDeAbrirTela(tela), ...cards } };
  // O jaEsta só conta sem navegar: a tela aberta depois vale mais.
  if (jaEsta) return { status: 200, corpo: { ok: true, resposta: texto || respostaDeJaEsta(jaEsta), ...cards } };
  if (!texto) return { status: 502, corpo: { error: RESPOSTA_VAZIA } };
  return { status: 200, corpo: { ok: true, resposta: texto, ...cards } };
}
