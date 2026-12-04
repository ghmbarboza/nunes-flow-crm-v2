/**
 * O show do cursor no AssistenteContext (docs/spec-assistente-cursor.md): o
 * estado que o contexto guarda enquanto o cursor mexe na tela, o que ele
 * expõe para o painel, a barra, o AplicarNoCampo e o PropostaCard, e a escolha
 * do roteiro a partir da resposta da function. Puro, sem React.
 *
 * Dono: as funções deste arquivo (passoAtual, casoValido, roteiroDaResposta,
 * roteiroDaPropostaPronta e confirmaAplicar) são do construtor (a).
 */
import type { Papel } from "@/components/casca/tour/paradas";
import {
  LINHAS_DO_AJUSTE, type FatoSugerido, type PropostaAssistente, type ResultadoDaDecisao,
} from "@/lib/assistente/propostas";
import { telaPorId } from "../../../supabase/functions/_shared/assistente/telas.ts";
import {
  roteiroDaEspera, roteiroDaRevisao, roteiroDeIrParaTela, roteiroDoAjuste, roteiroDoDiagnostico, roteiroDoFato,
  type CaminhoDoServidor, type CasoDoDiagnostico, type Passo, type Roteiro, type RoteiroDaRevisao, type RoteiroDoAjuste,
} from "@/lib/assistente/roteiro";
import { diffDeLinhas, linhasMudadas } from "@/lib/diffDeLinhas";

/** Os textos do show. Frases curtas, sem travessão. */
export const TEXTOS_DO_SHOW = {
  /** A legenda da resposta errada marcada na conversa. */
  foiIsto: "Foi isto?",
  /** A legenda do cursor parado no Aplicar do campo. */
  cliqueParaAplicar: "É só clicar para aplicar",
  /** A legenda do cursor parado no "Salvar fato". */
  cliqueParaSalvar: "É só clicar para salvar",
  /** A barra que substitui o painel enquanto o cursor anda. */
  barra: "A assistente está mexendo na tela",
  parar: "Parar",
  /** A pergunta depois que a pessoa mexeu na página no meio do show. */
  continuo: "Continuo?",
  continuar: "Continuar",
  /** No celular não há clique: a legenda do Aplicar e do "Salvar fato" diz tocar. */
  tocarParaAplicar: "É só tocar em Aplicar",
  tocarEmSalvar: "É só tocar em Salvar fato",
} as const;

/**
 * A legenda como o aparelho a mostra: no celular, a que fala em clicar diz
 * tocar. As outras ficam como estão.
 */
export function legendaDoAparelho(legenda: string | null, celular: boolean): string | null {
  if (!celular || legenda === null) return legenda;
  if (legenda === TEXTOS_DO_SHOW.cliqueParaAplicar) return TEXTOS_DO_SHOW.tocarParaAplicar;
  if (legenda === TEXTOS_DO_SHOW.cliqueParaSalvar) return TEXTOS_DO_SHOW.tocarEmSalvar;
  return legenda;
}

/** O começo da chave da ação que liga o brilho durante o show inteiro ("mostrar:<id>"). */
export const PREFIXO_DO_BRILHO = "mostrar:";

/** A chave do brilho de um show (AssistenteContext.acao.iniciar e terminar). */
export const chaveDoBrilho = (show: Pick<ShowEmCurso, "id">) => `${PREFIXO_DO_BRILHO}${show.id}`;

/**
 * Em que pé o show está:
 * - "andando": o cursor está fazendo os passos;
 * - "esperando": parado num esperarProposta;
 * - "naMensagem": a resposta errada marcada com "Foi isto?", até o próximo
 *   enviar do painel ou o "Parar". O painel não vira barra: a pessoa responde nele;
 * - "noAplicar": parado no pararNoAplicar, à espera do clique ou do "pode";
 * - "pausado": a pessoa mexeu na página, e o painel pergunta "Continuo?".
 *
 * Clique e tecla da pessoa só pausam em "andando" e "esperando". Em
 * "naMensagem" e "noAplicar" ela vai responder, clicar no Aplicar ou editar o
 * campo: só Esc e "Parar" encerram.
 */
export type FaseDoShow = "andando" | "esperando" | "naMensagem" | "noAplicar" | "pausado";

/** O show em curso, guardado no AssistenteContext. null: nenhum show. */
export interface ShowEmCurso {
  /** Muda a cada show (e se mantém na continuação): o brilho e o executor ignoram o que chega de um show anterior. */
  id: string;
  roteiro: Roteiro;
  /** O índice do passo atual em roteiro.passos. */
  passo: number;
  /** A legenda que está ao lado do cursor, ou null. A barra e o painel a repetem em aria-live="polite". */
  legenda: string | null;
  fase: FaseDoShow;
  /** A recusa do banco no Aplicar (TEXTO_DO_MOTIVO), com o show ainda em "noAplicar"; ou null. */
  aviso: string | null;
}

// --- Como o show acaba ------------------------------------------------------------------------

/** Por que o show parou antes do fim. */
export type MotivoDaParada =
  /** "Parar" no painel ou na barra. */
  | "pessoa"
  /** Esc na página. */
  | "esc"
  /** O componente desmontou ou outro show começou (que não é continuação). */
  | "interrompido"
  /** A pessoa respondeu no painel com o "Foi isto?" na tela (fase "naMensagem"). */
  | "respondeu"
  /** A pessoa descartou a proposta. */
  | "descartada"
  /** O campo não mostrou o texto esperado: digitar apagaria o que a pessoa escreveu. */
  | "campoDiferente"
  /** A proposta falhou ou venceu na espera. */
  | "propostaFora"
  /**
   * A proposta do show foi aplicada por fora do cursor (no card), com o show
   * pausado: encerra sem devolver o campo, que agora é o salvo.
   */
  | "aplicada";

/** Como o rodar (ou o continuar) do executor acabou. */
export type ResultadoDoRoteiro =
  /** `proposta`: a linha completa, quando o último passo foi um esperarProposta. */
  | { tipo: "terminou"; proposta?: PropostaAssistente }
  | { tipo: "parou"; motivo: MotivoDaParada; passo: number }
  /** A pessoa mexeu na página: continuar() segue deste passo. */
  | { tipo: "pausou"; passo: number }
  /**
   * Alvo desconhecido, alvo que grava fora do pararNoAplicar, ou roteiro de
   * membro. Conferido antes do primeiro passo: nada foi feito na tela.
   */
  | { tipo: "alvoRecusado"; passo: number; alvos: readonly string[] }
  /** O alvo (ou o texto esperado no campo) não apareceu em TETO_DO_ALVO_MS. */
  | { tipo: "tempoEsgotado"; passo: number };

/** O que o painel diz quando o show parou por um problema. Frases curtas, sem travessão. */
export const TEXTO_DA_PARADA: Record<"campoDiferente" | "tempoEsgotado" | "alvoRecusado" | "propostaFora" | "erro", string> = {
  campoDiferente: "O prompt na tela mudou. Parei para não apagar o que você escreveu.",
  tempoEsgotado: "Não achei o que procurava na tela. Parei por aqui.",
  alvoRecusado: "Não posso mexer nessa parte da tela. Parei por aqui.",
  propostaFora: "A proposta não ficou pronta. Peça de novo quando quiser.",
  /** O executor falhou de um jeito inesperado (o contexto usa no erro do rodar). */
  erro: "Algo deu errado. Parei por aqui.",
};

// --- O que o contexto expõe -------------------------------------------------------------------

/**
 * O que o contexto expõe para mexer no show. Todos ignoram a chamada quando
 * não há show (ou quando ela não cabe na fase: continuar sem pausa, por exemplo).
 */
export interface ControleDoShow {
  /**
   * Começa um show com o roteiro. Não olha o papel: o conferirRoteiro recusa o
   * roteiro do membro que não é irParaTela, para ele só ser levado a uma tela.
   * Um show em curso para antes (o cursor volta para casa e o campo
   * volta ao que estava salvo), menos na continuação: um ajuste ou revisão da
   * mesma propostaId de uma espera em curso segue dali, sem voltar para casa
   * nem restaurar o campo, a partir de primeiroPassoNoCampo.
   */
  iniciar: (roteiro: Roteiro) => void;
  /** Pausa no passo atual (a pessoa clicou ou digitou na página). */
  pausar: () => void;
  /** Segue do passo em que pausou (conferindo de novo o valor esperado no campo). */
  continuar: () => void;
  /** Encerra (Esc, "Parar" ou "respondeu"): o cursor volta para casa e o campo volta ao que estava salvo. */
  parar: (motivo?: MotivoDaParada) => void;
  /**
   * O "pode" com o show na fase "noAplicar": o cursor clica no botão em que
   * está parado. Em outra fase, não faz nada e devolve false. Quando devolve
   * true, o texto da pessoa não vai para a function.
   */
  clicarNoAplicar: () => boolean;
  /**
   * O resultado da RPC, chamado pelo dono do AplicarNoCampo (AISettings) e
   * pelo PropostaCard. `acao` "aplicar" (o padrão): ok segue para a aba
   * Versões; recusa (prompt_mudou e outras) fica em "noAplicar" com o aviso.
   * "descartar" ok: o show para com "descartada". Proposta que não é a do
   * show: ignora.
   */
  registrarDecisao: (propostaId: string, resultado: ResultadoDaDecisao, acao?: "aplicar" | "descartar") => void;
}

/** O que o AssistenteContext ganha (o Valor dele). */
export interface ShowNoContexto {
  show: ShowEmCurso | null;
  controleDoShow: ControleDoShow;
}

// --- A resposta da function e o roteiro -------------------------------------------------------

/**
 * A resposta da function `assistente` (supabase/functions/assistente/index.ts),
 * com os campos novos desta PR: `proposta.caminho` e `caso`.
 */
export interface RespostaDoAssistente {
  ok?: boolean;
  resposta?: string;
  error?: string;
  /** `caminho` falta na proposta que já estava em andamento. */
  proposta?: { id: string; caminho?: CaminhoDoServidor };
  /** Só para admin, e só se o par veio do respostas_da_ia deste pedido (casoDaResposta.ts no servidor). */
  caso?: { conversa_id: string; mensagem_id: string };
  /** Bruto: passa por fatoValido. */
  fato?: unknown;
  /** O id da tela que a pessoa pediu para abrir (abrir_tela); bruto, passa por telaPorId. */
  navegar?: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ehUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const CAMINHOS: readonly CaminhoDoServidor[] = ["inteiro", "ajuste"];

/**
 * O caso conferido: os dois ids são uuid; senão null (inclusive bruto que não
 * é objeto). Os ids saem em minúsculas, como o banco os grava: o alvo da tela
 * (`whatsapp-mensagem-<id>`) compara o texto exato.
 */
export function casoValido(bruto: unknown): CasoDoDiagnostico | null {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const c = bruto as Record<string, unknown>;
  if (!ehUuid(c.conversa_id) || !ehUuid(c.mensagem_id)) return null;
  return { conversaId: c.conversa_id.toLowerCase(), mensagemId: c.mensagem_id.toLowerCase() };
}

/**
 * O roteiro que a resposta pede, ou null (nenhum show).
 *
 * Contrato: precedência: fato (roteiroDoFato), depois proposta
 * (roteiroDaEspera(id, caminho ?? null)), depois caso (roteiroDoDiagnostico),
 * e por último navegar (roteiroDeIrParaTela), que só vale sem os outros.
 * `fato` e `caso` chegam já conferidos (fatoValido e casoValido); `proposta`
 * só com id uuid; `navegar` só com um id de TELAS_DO_APP (telaPorId). O
 * membro só recebe o irParaTela, e nunca de uma tela soAdmin.
 */
export function roteiroDaResposta(args: {
  papel: Papel;
  proposta: { id: string; caminho?: CaminhoDoServidor } | null;
  caso: CasoDoDiagnostico | null;
  fato: FatoSugerido | null;
  /**
   * O id da tela pedida (a resposta com `navegar`). Contrato (T4): uma tela de
   * TELAS_DO_APP dá roteiroDeIrParaTela, também para o membro, menos tela soAdmin
   * para quem não é administrador; os outros roteiros seguem só de administrador.
   */
  navegar?: unknown;
}): Roteiro | null {
  const admin = args.papel === "admin";
  // Os shows que mexem na IA são só de administrador; o membro só pode ser levado a uma tela.
  if (admin) {
    if (args.fato) return roteiroDoFato(args.fato);
    const { proposta } = args;
    if (proposta && ehUuid(proposta.id)) {
      // Caminho desconhecido vale como ausente: a escolha fica para quando a proposta estiver pronta.
      const caminho = proposta.caminho && CAMINHOS.includes(proposta.caminho) ? proposta.caminho : null;
      return roteiroDaEspera(proposta.id, caminho);
    }
    // Conferido de novo: um id fora do formato não vira alvo de tela.
    const { caso } = args;
    if (caso && ehUuid(caso.conversaId) && ehUuid(caso.mensagemId)) return roteiroDoDiagnostico(caso);
  }
  // O id do modelo só vira rota passando pelo catálogo; o soAdmin é conferido de novo aqui.
  const tela = telaPorId(args.navegar);
  if (!tela || (tela.soAdmin && !admin)) return null;
  return roteiroDeIrParaTela(tela);
}

/**
 * O roteiro da proposta pronta, que o contexto inicia como continuação da espera.
 *
 * Contrato: caminho "ajuste" dá roteiroDoAjuste e "inteiro" dá
 * roteiroDaRevisao, com linhas = diffDeLinhas(prompt_base, conteudo). Sem
 * caminho: linhasMudadas(linhas) <= LINHAS_DO_AJUSTE vai para o ajuste, o
 * resto para a revisão.
 */
export function roteiroDaPropostaPronta(
  proposta: PropostaAssistente, caminho: CaminhoDoServidor | null,
): RoteiroDoAjuste | RoteiroDaRevisao {
  const linhas = diffDeLinhas(proposta.prompt_base, proposta.conteudo ?? "");
  if (caminho === "ajuste") return roteiroDoAjuste(proposta, linhas);
  if (caminho === "inteiro") return roteiroDaRevisao(proposta, linhas);
  // Sem caminho (proposta que já estava em andamento): o tamanho da mudança decide.
  return linhasMudadas(linhas) <= LINHAS_DO_AJUSTE ? roteiroDoAjuste(proposta, linhas) : roteiroDaRevisao(proposta, linhas);
}

/** O passo atual do show, ou null quando o índice passou do fim. */
export function passoAtual(show: Pick<ShowEmCurso, "roteiro" | "passo">): Passo | null {
  const { passos } = show.roteiro;
  const i = show.passo;
  if (!Number.isInteger(i) || i < 0 || i >= passos.length) return null;
  return passos[i];
}

// As palavras do "pode" (confirmaAplicar), já sem acento e sem caixa. As de
// confirmação dizem "aplica"; as que acompanham só são educação e, sozinhas,
// não confirmam nada. A lista é fechada: "aplicativo" e "aplicação" recusam.
const CONFIRMA = new Set(["aplica", "aplicar", "aplique", "pode", "sim", "ok", "claro", "isso"]);
const ACOMPANHA = new Set(["pfv", "ai"]);
// Os únicos emojis que valem: joinha (com ou sem tom de pele), o certo e o ok.
// O seletor de variação já saiu junto com os acentos (é uma marca).
const EMOJI_QUE_CONFIRMA = /\u{1F44D}[\u{1F3FB}-\u{1F3FF}]?|\u2705|\u{1F44C}[\u{1F3FB}-\u{1F3FF}]?/gu;
// Fora letra, número e espaço, só esta pontuação. "?" (é pergunta), outro
// emoji ("👎", "❌") ou símbolo recusam.
const SO_O_PERMITIDO = /^[\p{L}\p{N}\s.,!;:…'"-]*$/u;

/**
 * A resposta da pessoa no painel é o "pode" que manda o cursor clicar no
 * Aplicar. Reconhecido no navegador, sem passar pelo modelo, e estrito.
 *
 * Contrato: sem acento e sem caixa; com "?" ou com emoji ou símbolo fora de
 * 👍 ✅ 👌, recusa. Tirando a pontuação, cada palavra é de confirmação
 * (aplica, aplicar, aplique, pode, sim, ok, claro, isso) ou só acompanha
 * (pfv, ai, "por favor"), e pelo menos uma é de confirmação. Qualquer outra
 * palavra recusa, e com ela não, nunca, mas, espera e cancela. "pode", "sim,
 * aplica", "ok pfv" e "pode sim 👍" valem; "pode não", "pode?", "pode 👎",
 * "aplica e salva", "por favor" e "aplicativo" não.
 */
export function confirmaAplicar(texto: string): boolean {
  if (typeof texto !== "string") return false;
  // Pergunta não é confirmação ("pode?", "isso?"), nem a invertida.
  if (/[?¿]/.test(texto)) return false;
  const limpo = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(EMOJI_QUE_CONFIRMA, " ");
  if (!SO_O_PERMITIDO.test(limpo)) return false;
  const palavras = limpo.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ")
    .replace(/\bpor favor\b/g, " ").split(" ").filter(Boolean);
  return palavras.some((p) => CONFIRMA.has(p)) && palavras.every((p) => CONFIRMA.has(p) || ACOMPANHA.has(p));
}
