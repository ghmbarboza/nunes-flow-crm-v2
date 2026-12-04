/**
 * O executor do roteiro (docs/spec-assistente-cursor.md, "Contratos"): anda,
 * clica e digita de verdade, passo a passo, seguindo o motor do protótipo v2
 * (/tmp/prints/cursor-prototipo.js).
 *
 * Dono: construtor (b), com os testes.
 *
 * Contrato do comportamento:
 * - antes do primeiro passo, conferirRoteiro (alvos.ts): membro fora do
 *   irParaTela, alvo desconhecido ou alvo que grava fora do pararNoAplicar dão
 *   "alvoRecusado" sem mexer na tela;
 * - acha o alvo com acharAlvoDoPasso e espera ele aparecer até
 *   TETO_DO_ALVO_MS, um prazo só contado do começo do passo; passou,
 *   "tempoEsgotado". O clicar opcional espera só TETO_DO_OPCIONAL_MS e, sem o
 *   alvo, é pulado;
 * - rola o alvo até a vista quando ele não está inteiro nela, descontando
 *   MARGEM_DE_BAIXO_PX (a barra e o dock cobrem o pé da tela); com movimento
 *   reduzido, behavior "auto". Depois de rolar, mede de novo até duas medidas
 *   baterem (no máximo MAX_MEDIDAS). Anda até o alvo: ao centro (no celular,
 *   à borda direita, para o círculo de toque não cobrir o nome do botão), ou
 *   à linha do trecho no selecionar e no digitarNoTrecho (topoDoTrecho do
 *   protótipo, medido uma vez);
 * - cada movimento sobe CursorNaTela.movimento; o passo segue no
 *   aoChegar(movimento) desse movimento (chegada velha é ignorada) ou, se ele
 *   não vier, depois de DURACAO_MAX_MS + FOLGA_DA_CHEGADA_MS;
 * - clica de verdade: pointerdown, mousedown, pointerup, mouseup e click, com
 *   button 0, detail 1 e view window. Só `element.click()` não basta: as abas
 *   (Radix Tabs) trocam no mousedown. Antes de clicar, acha o alvo de novo (a
 *   tela pode ter trocado o elemento durante o movimento);
 * - o `ir`: já na rota (naRotaDoPasso; com `exato`, o caminho exato), nada;
 *   seguido de outro `ir` que já está na rota, nada também (é o caminho até uma
 *   tela em que a pessoa já está: na IA aberta, o cursor não volta à entrada das
 *   Configurações); senão anda e clica no primeiro alvo visível e, se a localização ainda não está na rota, navigate(rota, {
 *   replace: true }); sem alvo visível, navigate(rota). Com `esperarAlvo`,
 *   espera o alvo até TETO_DO_OPCIONAL_MS antes de ir pela rota;
 * - digita no campo do React: o setter nativo de `value` mais o evento
 *   `input`, em pedaços de pedacosDaDigitacao, a HZ_DA_DIGITACAO; com
 *   movimento reduzido ou deUmaVez, o texto entra de uma vez;
 * - antes do primeiro passo no campo, espera até TETO_DO_ALVO_MS o valor do
 *   campo ficar igual ao `antes` do roteiro (o campo começa vazio até a
 *   configuração carregar); não ficou, "parou" com "campoDiferente". Trecho
 *   que não está em `inicio` também dá "campoDiferente". Ao continuar depois
 *   de uma pausa, confere de novo o valor esperado naquele passo;
 * - guarda o valor de cada campo que tocou e o devolve ao parar (Esc, "Parar",
 *   desmontar): nada fica pela metade. Na continuação de uma espera da mesma
 *   proposta (ControleDoShow.iniciar), não restaura nem volta para casa;
 * - no pararNoAplicar, a fase vira "noAplicar" e é publicada antes de andar
 *   até o botão; parado ali (e no "Foi isto?"), o cursor acompanha a rolagem
 *   e o redimensionamento, no máximo uma medida por quadro. Se o Aplicar some
 *   da tela (a pessoa mudou de tela), para com "interrompido";
 * - a proposta do show aplicada por fora do Aplicar (o card), com o show
 *   pausado ou o cursor ainda indo: o campo agora é o salvo, nada volta ao
 *   texto velho; pausado, encerra; indo, pula o que falta no campo;
 * - todo encerramento que não devolve resultado ao rodar (ou ao continuar),
 *   como Esc ou "Parar" com o show pausado, chama opcoes.aoEncerrar;
 * - ao continuar, se a pessoa saiu da rota do último `ir` durante a pausa, o
 *   roteiro volta a esse `ir` ou, se ele vem logo depois de outros `ir` (a
 *   entrada das Configurações e o cartão do item), ao primeiro deles: o cartão
 *   só existe na entrada;
 * - pausa com clique (pointerdown) ou tecla da pessoa fora de
 *   ATRIBUTO_DA_CAMADA, só nas fases "andando" e "esperando". Em "naMensagem"
 *   e "noAplicar", nada pausa. Só eventos com isTrusted contam: os do próprio
 *   cursor não pausam. Esc encerra em qualquer fase;
 * - não foca o campo quando o activeElement é um lugar de escrever dentro de
 *   ATRIBUTO_DA_CAMADA (input, textarea ou contenteditable: a pessoa está
 *   escrevendo no painel); com o foco num botão da camada (o "Parar" da
 *   barra), foca o campo, para a seleção aparecer. Devolve o foco a quem
 *   tinha ao terminar;
 * - nada mede a tela a cada quadro: mede o alvo uma vez por passo.
 *
 * Dois detalhes da construção:
 * - um roteiro que termina num esperarProposta deixa o cursor no campo (a
 *   continuação vem logo). Se ela não vier, quem chamou chama parar();
 * - pausado no meio da digitação, o trecho volta ao que era antes do passo:
 *   ao continuar, o passo digita de novo, do começo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Papel } from "@/components/casca/tour/paradas";
import type { PropostaAssistente, ResultadoDaDecisao } from "@/lib/assistente/propostas";
import { TEXTO_DO_MOTIVO } from "@/lib/assistente/propostas";
import type { Alvos, Passo, PassoPararNoAplicar, Roteiro } from "@/lib/assistente/roteiro";
import { HZ_DA_DIGITACAO, TETO_DO_ALVO_MS, naRotaDoPasso, pedacosDaDigitacao } from "@/lib/assistente/roteiro";
import type { FaseDoShow, MotivoDaParada, ResultadoDoRoteiro } from "@/lib/assistente/show";
import { CELULAR_ATE } from "../posicaoDoCanto";
import { ATRIBUTO_DA_CAMADA, acharAlvoDoPasso, conferirRoteiro, ehAlvoPermitido, eventoDaPessoa } from "./alvos";
import { DURACAO_MAX_MS, type PosicaoDoCursor } from "./CursorDaAssistente";

/** A folga do teto de reserva da chegada, além de DURACAO_MAX_MS (CursorDaAssistente). */
export const FOLGA_DA_CHEGADA_MS = 250;

/** De quanto em quanto tempo o executor procura o alvo que ainda não apareceu. */
export const INTERVALO_DA_BUSCA_MS = 100;
/** Depois do clique, o tempo da onda e de a tela reagir (o protótipo usa 160 ms). */
export const PAUSA_DO_CLIQUE_MS = 160;
/** O trecho selecionado fica um pouco na tela antes de a troca começar. */
export const PAUSA_NA_SELECAO_MS = 500;
/** O teto da espera da rolagem suave (o evento scrollend nem sempre vem). */
export const TETO_DA_ROLAGEM_MS = 450;
/** No "Salvar fato", de quanto em quanto tempo confere se o formulário fechou. */
export const INTERVALO_DO_APLICAR_MS = 250;
/** O atributo do realce do tour (Tour.module.css, :global), que marca a resposta errada. */
export const ATRIBUTO_DO_REALCE = "data-tour-realce";
/** O clicar opcional espera o alvo só isto: a tela já chegou lá por outro caminho. */
export const TETO_DO_OPCIONAL_MS = 1500;
/** O pé da tela que a barra da assistente e o dock cobrem: alvo ali conta como fora da vista. */
export const MARGEM_DE_BAIXO_PX = 120;
/** Depois de rolar, de quanto em quanto tempo mede o alvo de novo, até duas medidas baterem. */
export const INTERVALO_DA_MEDIDA_MS = 60;
/** No máximo estas medidas depois de rolar. */
export const MAX_MEDIDAS = 3;

/** Em que pé o executor está agora. */
export type EstadoDoExecutor =
  | { fase: "parado" }
  | { fase: FaseDoShow; passo: number; legenda: string | null; aviso: string | null };

/** O que o cursor desenha agora (as props do CursorDaAssistente que vêm do executor). */
export interface CursorNaTela {
  /**
   * Onde o cursor está indo, em px da janela; null: em casa (centroDoCanto),
   * escondido. `curto`: o ajuste de quem acompanha a rolagem, reto e rápido.
   */
  posicao: PosicaoDoCursor | null;
  /** Sobe 1 a cada movimento: o aoChegar diz de qual movimento é a chegada. */
  movimento: number;
  legenda: string | null;
  /** Sobe 1 a cada clique: o cursor mostra a onda. */
  clique: number;
}

/** O que o executor precisa de fora (o contexto dá). */
export interface OpcoesDoRoteiro {
  papel: Papel;
  /** prefers-reduced-motion: o cursor salta e o texto entra de uma vez. */
  movimentoReduzido: boolean;
  /**
   * Espera a proposta sair de "gerando", até PROPOSTA_VENCE_EM_MS. Devolve a
   * linha completa (COLUNAS_DA_PROPOSTA), não o acompanhamento leve; null se
   * falhou, venceu ou o sinal abortou.
   */
  esperarProposta: (propostaId: string, sinal: AbortSignal) => Promise<PropostaAssistente | null>;
  /** O navigate do React Router (o `ir` sem alvo visível, ou para completar a busca da rota). */
  navegar: (rota: string, opcoes?: { replace?: boolean }) => void;
  /** A localização de agora (o `ir` confere naRotaDoPasso antes e depois do clique). */
  localizacao: () => { pathname: string; search: string };
  /** A cada passo que começa: o contexto guarda no ShowEmCurso. */
  aoMudarPasso?: (passo: number, atual: Passo) => void;
  /**
   * O show acabou sem devolver resultado ao rodar (ou ao continuar): Esc ou
   * "Parar" com o show pausado, a proposta aplicada pelo card com o show
   * pausado, o desmontar. O contexto apaga a barra, o brilho e o show. Não
   * vem quando um rodar novo substitui o show (quem chamou já sabe).
   */
  aoEncerrar?: (motivo: MotivoDaParada) => void;
}

export interface ExecutorDoRoteiro {
  /**
   * Roda o roteiro. Um roteiro em curso para antes ("interrompido"), menos na
   * continuação (ajuste ou revisão da mesma propostaId da espera em curso),
   * que começa em primeiroPassoNoCampo sem voltar para casa.
   */
  rodar: (roteiro: Roteiro) => Promise<ResultadoDoRoteiro>;
  pausar: () => void;
  /** Segue do passo em que pausou. Sem pausa, devolve "terminou" na hora. */
  continuar: () => Promise<ResultadoDoRoteiro>;
  /** Encerra e devolve os campos ao que estavam antes do show. */
  parar: (motivo?: MotivoDaParada) => void;
  /** O "pode": clica no alvo do pararNoAplicar em que está parado. false fora dessa fase. */
  clicarNoAplicar: () => boolean;
  /** O resultado da RPC (ver ControleDoShow.registrarDecisao). */
  registrarDecisao: (propostaId: string, resultado: ResultadoDaDecisao, acao?: "aplicar" | "descartar") => void;
  estado: EstadoDoExecutor;
  cursor: CursorNaTela;
  /** O CursorDaAssistente chama ao terminar o movimento de número `movimento`. */
  aoChegar: (movimento: number) => void;
}

// --- Peças sem React --------------------------------------------------------------------------

type CampoDeTexto = HTMLTextAreaElement | HTMLInputElement;
type Ponto = { x: number; y: number };
type Caixa = Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">;
type Interrupcao = { tipo: "pausa" } | { tipo: "parada"; motivo: MotivoDaParada } | { tipo: "continuacao" };
type Decisao = { resultado: ResultadoDaDecisao; acao: "aplicar" | "descartar" };

/** A espera em curso foi cortada (pausa, parada ou continuação): o laço do roteiro decide o que fazer. */
class Interrompido extends Error {
  constructor() {
    super("Cursor: interrompido");
  }
}

/** Espera `ms`, ou rejeita assim que o sinal abortar. */
function dormir(ms: number, sinal: AbortSignal): Promise<void> {
  return new Promise((ok, falha) => {
    if (sinal.aborted) return falha(new Interrompido());
    const cortar = () => {
      clearTimeout(t);
      falha(new Interrompido());
    };
    const t = setTimeout(() => {
      sinal.removeEventListener("abort", cortar);
      ok();
    }, ms);
    sinal.addEventListener("abort", cortar, { once: true });
  });
}

/** A promessa, ou a rejeição assim que o sinal abortar. */
function ate<T>(promessa: Promise<T>, sinal: AbortSignal): Promise<T> {
  return new Promise((ok, falha) => {
    if (sinal.aborted) return falha(new Interrompido());
    const cortar = () => falha(new Interrompido());
    sinal.addEventListener("abort", cortar, { once: true });
    promessa.then(
      (v) => {
        sinal.removeEventListener("abort", cortar);
        ok(v);
      },
      (e) => {
        sinal.removeEventListener("abort", cortar);
        falha(e);
      },
    );
  });
}

/** Só o abort corta: espera até o sinal abortar (a resposta marcada, à espera do painel). */
function ateAbortar(sinal: AbortSignal): Promise<never> {
  return new Promise((_, falha) => {
    if (sinal.aborted) return falha(new Interrompido());
    sinal.addEventListener("abort", () => falha(new Interrompido()), { once: true });
  });
}

/** Pede um quadro (requestAnimationFrame; sem ele, um timer de 16 ms). Devolve quem cancela. */
function pedirQuadro(fazer: () => void): () => void {
  if (typeof window.requestAnimationFrame === "function") {
    const n = window.requestAnimationFrame(fazer);
    return () => window.cancelAnimationFrame?.(n);
  }
  const t = setTimeout(fazer, 16);
  return () => clearTimeout(t);
}

/** Celular: a mesma media query do CSS do canto e do painel. */
function ehCelular(): boolean {
  try {
    return typeof window.matchMedia === "function" && !!window.matchMedia(`(max-width: ${CELULAR_ATE}px)`)?.matches;
  } catch {
    return false;
  }
}

/**
 * Para onde o cursor vai num alvo. No computador, o centro. No celular, a
 * borda direita, no meio da altura: o círculo de toque não cobre o nome do
 * botão.
 */
function pontoDaCaixa(r: Caixa): Ponto {
  const meio = r.top + r.height / 2;
  if (!ehCelular()) return { x: r.left + r.width / 2, y: meio };
  return { x: Math.max(r.left, Math.min(r.right - 4, window.innerWidth - 16)), y: meio };
}

const mesmaCaixa = (a: Caixa, b: Caixa) =>
  Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5
  && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/** O alvo do passo agora, já conectado: antes de clicar, a tela pode ter trocado o elemento. */
function alvoNaHora(alvos: Alvos): HTMLElement | null {
  const el = acharAlvoDoPasso(alvos);
  return el?.isConnected ? el : null;
}

const ehCampo = (el: Element | null): el is CampoDeTexto =>
  el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;

const normalizar = (texto: string) => texto.replace(/\r\n/g, "\n");

/** Um lugar de escrever: campo de texto ou conteúdo editável (o compositor do painel). */
const ehDeEscrever = (el: Element | null) =>
  el instanceof HTMLTextAreaElement
  || (el instanceof HTMLInputElement && !["button", "submit", "reset", "checkbox", "radio"].includes(el.type))
  || (el instanceof HTMLElement && (el.isContentEditable || el.getAttribute("contenteditable") === "true"
    || el.getAttribute("contenteditable") === ""));

const naCamada = (alvo: EventTarget | null) =>
  alvo instanceof Element && alvo.closest(`[${ATRIBUTO_DA_CAMADA}]`) !== null;

const TECLAS_SOZINHAS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);

/** Avisa o React que o valor do campo mudou (campo controlado): o setter nativo mais o input. */
function trocarValor(campo: CampoDeTexto, valor: string) {
  const prototipo = campo instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototipo, "value")?.set?.call(campo, valor);
  campo.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Onde fica um trecho do campo, em px a partir do topo do texto (uma medida só, num espelho). */
function topoDoTrecho(campo: CampoDeTexto, inicio: number): number {
  const estilo = window.getComputedStyle(campo);
  const espelho = document.createElement("div");
  for (const p of [
    "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "padding-top", "padding-left",
    "padding-right", "border-left-width", "border-right-width", "box-sizing", "tab-size",
  ]) {
    espelho.style.setProperty(p, estilo.getPropertyValue(p));
  }
  espelho.style.position = "absolute";
  espelho.style.visibility = "hidden";
  espelho.style.whiteSpace = "pre-wrap";
  espelho.style.overflowWrap = "break-word";
  espelho.style.width = `${campo.clientWidth}px`;
  espelho.textContent = campo.value.slice(0, inicio);
  const marca = document.createElement("span");
  marca.textContent = "|";
  espelho.append(marca);
  document.body.append(espelho);
  const topo = marca.offsetTop;
  espelho.remove();
  return topo;
}

const centro = (el: Element): Ponto => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

const pontoDoAlvo = (el: Element): Ponto => pontoDaCaixa(el.getBoundingClientRect());

/** O valor que o campo tem que mostrar antes do passo `i` (ajuste e revisão); null nos outros roteiros. */
function valorEsperado(roteiro: Roteiro, i: number): string | null {
  if (roteiro.caminho !== "ajuste" && roteiro.caminho !== "revisao") return null;
  let valor = normalizar(roteiro.antes);
  for (let j = 0; j < i && j < roteiro.passos.length; j++) {
    const p = roteiro.passos[j];
    if (p.tipo !== "digitarNoTrecho") continue;
    valor = valor.slice(0, p.inicio) + p.novo + valor.slice(p.inicio + p.velho.length);
  }
  return valor;
}

function propostaDoRoteiro(roteiro: Roteiro): string | null {
  if (roteiro.caminho === "espera" || roteiro.caminho === "ajuste" || roteiro.caminho === "revisao") {
    return roteiro.propostaId;
  }
  return null;
}

/** Ajuste ou revisão da mesma proposta de uma espera: segue do campo, sem voltar para casa. */
function ehContinuacao(velho: Roteiro, novo: Roteiro): boolean {
  return velho.caminho === "espera"
    && (novo.caminho === "ajuste" || novo.caminho === "revisao")
    && novo.propostaId === velho.propostaId;
}

/** Um show em curso: o que o laço do roteiro e os controles dividem. */
interface Execucao {
  roteiro: Roteiro;
  passo: number;
  fase: FaseDoShow;
  legenda: string | null;
  aviso: string | null;
  /** O controlador do passo que roda agora: abortar corta a espera dele. */
  controlador: AbortController;
  interrupcao: Interrupcao | null;
  /** O laço está rodando (não pausou, nem terminou). */
  ativa: boolean;
  /** Resolve quando o laço sai: quem interrompe espera a arrumação antes de seguir. */
  saiu: Promise<void>;
  /** O valor de cada campo antes do show: volta ao parar. */
  campos: Map<CampoDeTexto, string>;
  /** O campo já mostrou o valor esperado uma vez: daí em diante, confere sem esperar. */
  campoConferido: boolean;
  focoAntes: HTMLElement | null;
  focados: Set<HTMLElement>;
  realce: HTMLElement | null;
  alvoNoAplicar: HTMLElement | null;
  /** Põe a decisão na fila do pararNoAplicar (existe desde que a fase vira "noAplicar"). */
  decidir: ((d: Decisao) => void) | null;
  /**
   * A proposta do show foi aplicada por fora do Aplicar (o card): o campo
   * agora é o salvo. Nada volta ao texto velho, e o que falta no campo é pulado.
   */
  aplicada: boolean;
  /** Onde o cursor ficou no campo: o digitar logo depois do selecionar não anda de novo. */
  pontoNoCampo: { campo: CampoDeTexto; inicio: number } | null;
  proposta: PropostaAssistente | null;
}

/**
 * O "Salvar fato": termina quando o botão é clicado (pela pessoa ou pelo
 * "pode"), também enquanto o cursor ia até ele, ou some da tela.
 */
function esperarOFato(passo: PassoPararNoAplicar, el: HTMLElement, sinal: AbortSignal, jaClicou: () => boolean): Promise<null> {
  return new Promise<null>((ok, falha) => {
    if (sinal.aborted) return falha(new Interrompido());
    if (jaClicou()) return ok(null);
    const fim = () => {
      clearInterval(t);
      el.removeEventListener("click", fim);
      sinal.removeEventListener("abort", cortar);
      ok(null);
    };
    const cortar = () => {
      clearInterval(t);
      el.removeEventListener("click", fim);
      falha(new Interrompido());
    };
    const t = setInterval(() => {
      if (!el.isConnected || acharAlvoDoPasso(passo.alvos) === null) fim();
    }, INTERVALO_DO_APLICAR_MS);
    el.addEventListener("click", fim);
    sinal.addEventListener("abort", cortar, { once: true });
  });
}

/** A fila das decisões do pararNoAplicar: a que chega enquanto o cursor ainda anda até o botão espera aqui. */
interface FilaDeDecisoes {
  itens: Decisao[];
  acordar: (() => void) | null;
}

function abrirFila(ex: Execucao): FilaDeDecisoes {
  const fila: FilaDeDecisoes = { itens: [], acordar: null };
  ex.decidir = (d) => {
    fila.itens.push(d);
    fila.acordar?.();
  };
  return fila;
}

/**
 * A decisão da proposta (registrarDecisao): aplicada segue (o campo agora é o
 * salvo, nada a devolver); recusada fica aqui com o aviso; descartada para.
 * Se o Aplicar some da tela (a pessoa mudou de tela), para com "interrompido".
 * Um só ouvinte de abort para a espera inteira, por mais recusas que venham.
 */
async function esperarADecisao(
  ex: Execucao, passo: PassoPararNoAplicar, i: number, fila: FilaDeDecisoes, sinal: AbortSignal,
  publicar: (ex: Execucao) => void,
): Promise<ResultadoDoRoteiro | null> {
  if (sinal.aborted) throw new Interrompido();
  let sumiu = false;
  const cutucar = () => fila.acordar?.();
  sinal.addEventListener("abort", cutucar, { once: true });
  const vigia = setInterval(() => {
    if (ex.alvoNoAplicar?.isConnected) return;
    // O React pode ter trocado o botão por outro igual: vale o novo.
    const novo = acharAlvoDoPasso(passo.alvos);
    if (novo) ex.alvoNoAplicar = novo;
    else {
      sumiu = true;
      cutucar();
    }
  }, INTERVALO_DO_APLICAR_MS);
  try {
    for (;;) {
      if (sinal.aborted) throw new Interrompido();
      if (sumiu) return { tipo: "parou", motivo: "interrompido", passo: i };
      const d = fila.itens.shift();
      if (!d) {
        await new Promise<void>((ok) => {
          fila.acordar = ok;
        });
        fila.acordar = null;
        continue;
      }
      if (d.resultado.ok) {
        if (d.acao === "descartar") return { tipo: "parou", motivo: "descartada", passo: i };
        ex.campos.clear();
        ex.aviso = null;
        publicar(ex);
        return null;
      }
      // O dono do aviso de recusa é o executor: o show fica aqui, com ele.
      ex.aviso = "motivo" in d.resultado ? TEXTO_DO_MOTIVO[d.resultado.motivo] ?? null : null;
      publicar(ex);
    }
  } finally {
    clearInterval(vigia);
    sinal.removeEventListener("abort", cutucar);
    fila.acordar = null;
  }
}

// --- O hook -----------------------------------------------------------------------------------

export function useRoteiro(opcoes: OpcoesDoRoteiro): ExecutorDoRoteiro {
  const [estado, setEstado] = useState<EstadoDoExecutor>({ fase: "parado" });
  const [cursor, setCursor] = useState<CursorNaTela>({ posicao: null, movimento: 0, legenda: null, clique: 0 });

  const opcoesRef = useRef(opcoes);
  useEffect(() => {
    opcoesRef.current = opcoes;
  });
  const exRef = useRef<Execucao | null>(null);
  const movimentoRef = useRef(0);
  const cliqueRef = useRef(0);
  const chegadaRef = useRef<{ movimento: number; chegou: () => void } | null>(null);
  /** Para onde o cursor foi por último: quem acompanha a rolagem não move à toa. */
  const posicaoRef = useRef<Ponto | null>(null);
  /** O cursor está disparando os próprios eventos: eles não pausam o show. */
  const disparandoRef = useRef(false);

  const publicar = useCallback((ex: Execucao) => {
    if (exRef.current !== ex) return;
    setEstado({ fase: ex.fase, passo: ex.passo, legenda: ex.legenda, aviso: ex.aviso });
    setCursor((c) => (c.legenda === ex.legenda ? c : { ...c, legenda: ex.legenda }));
  }, []);

  /** Anda até o ponto e espera a chegada deste movimento (ou o teto de reserva). */
  const mover = useCallback((ex: Execucao, ponto: Ponto, sinal: AbortSignal) => {
    const n = movimentoRef.current + 1;
    movimentoRef.current = n;
    const chegada = new Promise<void>((ok, falha) => {
      if (sinal.aborted) return falha(new Interrompido());
      const fim = () => {
        clearTimeout(t);
        sinal.removeEventListener("abort", cortar);
        if (chegadaRef.current?.movimento === n) chegadaRef.current = null;
        ok();
      };
      const cortar = () => {
        clearTimeout(t);
        if (chegadaRef.current?.movimento === n) chegadaRef.current = null;
        falha(new Interrompido());
      };
      const t = setTimeout(fim, DURACAO_MAX_MS + FOLGA_DA_CHEGADA_MS);
      sinal.addEventListener("abort", cortar, { once: true });
      // Registrada antes de mudar o estado: com movimento reduzido, a chegada vem no mesmo commit.
      chegadaRef.current = { movimento: n, chegou: fim };
    });
    posicaoRef.current = { x: ponto.x, y: ponto.y };
    setCursor((c) => ({ ...c, posicao: { x: ponto.x, y: ponto.y }, movimento: n, legenda: ex.legenda }));
    return chegada;
  }, []);

  /** O ajuste curto de quem acompanha a rolagem: não espera a chegada. */
  const moverCurto = useCallback((ponto: Ponto) => {
    const atual = posicaoRef.current;
    if (atual && Math.abs(atual.x - ponto.x) < 0.5 && Math.abs(atual.y - ponto.y) < 0.5) return;
    movimentoRef.current += 1;
    const n = movimentoRef.current;
    posicaoRef.current = { x: ponto.x, y: ponto.y };
    setCursor((c) => ({ ...c, posicao: { x: ponto.x, y: ponto.y, curto: true }, movimento: n }));
  }, []);

  /**
   * Parado no Aplicar ou no "Foi isto?": acompanha a rolagem (de qualquer
   * caixa, por isso capture) e o redimensionamento. A cada evento, no máximo
   * um quadro mede o alvo e faz um movimento curto. Devolve quem solta.
   */
  const acompanhar = useCallback((ex: Execucao, alvoAgora: () => HTMLElement | null) => {
    let cancelar: (() => void) | null = null;
    const medir = () => {
      cancelar = null;
      const el = alvoAgora();
      if (exRef.current !== ex || !el?.isConnected) return;
      moverCurto(pontoDoAlvo(el));
    };
    const aoMexer = () => {
      if (!cancelar) cancelar = pedirQuadro(medir);
    };
    window.addEventListener("scroll", aoMexer, { capture: true, passive: true });
    window.addEventListener("resize", aoMexer, { passive: true });
    return () => {
      window.removeEventListener("scroll", aoMexer, { capture: true });
      window.removeEventListener("resize", aoMexer);
      cancelar?.();
      cancelar = null;
    };
  }, [moverCurto]);

  const aoChegar = useCallback((movimento: number) => {
    // Chegada de um movimento velho (outro já começou): ignora.
    const chegada = chegadaRef.current;
    if (chegada && chegada.movimento === movimento) chegada.chegou();
  }, []);

  /** O clique de verdade, com a onda: as abas Radix trocam no mousedown, o resto no click. */
  const clicar = useCallback((el: HTMLElement) => {
    const { x, y } = centro(el);
    // detail e view como os de um clique de verdade: há código que olha o detail (clique duplo) ou a view.
    const view = el.ownerDocument.defaultView ?? window;
    const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, view };
    const doMouse = { ...base, detail: 1 };
    const DePonteiro: typeof MouseEvent = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
    const ponteiro = { pointerId: 1, pointerType: "mouse", isPrimary: true };
    // Ambiente que recusa a view (o jsdom dos testes): o evento sai sem ela, o resto igual.
    const criar = (Tipo: typeof MouseEvent, nome: string, init: MouseEventInit) => {
      try {
        return new Tipo(nome, init);
      } catch {
        const semView = { ...init };
        delete semView.view;
        return new Tipo(nome, semView);
      }
    };
    cliqueRef.current += 1;
    const n = cliqueRef.current;
    setCursor((c) => ({ ...c, clique: n }));
    disparandoRef.current = true;
    try {
      el.dispatchEvent(criar(DePonteiro, "pointerdown", { ...base, ...ponteiro, buttons: 1 }));
      el.dispatchEvent(criar(MouseEvent, "mousedown", { ...doMouse, buttons: 1 }));
      el.dispatchEvent(criar(DePonteiro, "pointerup", { ...base, ...ponteiro, buttons: 0 }));
      el.dispatchEvent(criar(MouseEvent, "mouseup", { ...doMouse, buttons: 0 }));
      el.dispatchEvent(criar(MouseEvent, "click", { ...doMouse, buttons: 0 }));
    } finally {
      disparandoRef.current = false;
    }
  }, []);

  /**
   * Rola até a vista só se o alvo não está inteiro na tela, sem contar o pé
   * que a barra e o dock cobrem; com movimento reduzido, sem animação. Depois
   * de rolar, mede até duas medidas baterem (no máximo MAX_MEDIDAS): a
   * rolagem suave e o conteúdo que carrega ainda mexem no alvo. Devolve a
   * última medida.
   */
  const rolarAteAVista = useCallback(async (el: HTMLElement, sinal: AbortSignal): Promise<Caixa> => {
    const r = el.getBoundingClientRect();
    const baixo = window.innerHeight - MARGEM_DE_BAIXO_PX;
    const dentro = r.top >= 0 && r.left >= 0 && r.bottom <= baixo && r.right <= window.innerWidth;
    if (dentro || typeof el.scrollIntoView !== "function") return r;
    const reduzido = opcoesRef.current.movimentoReduzido;
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: reduzido ? "auto" : "smooth" });
    if (!reduzido) {
      // Espera o scrollend ou o teto, o que vier antes; o abort do passo corta os dois.
      const local = new AbortController();
      const cortar = () => local.abort();
      sinal.addEventListener("abort", cortar, { once: true });
      const acabou = () => local.abort();
      document.addEventListener("scrollend", acabou, { capture: true, once: true });
      try {
        await dormir(TETO_DA_ROLAGEM_MS, local.signal).catch(() => {});
      } finally {
        document.removeEventListener("scrollend", acabou, { capture: true });
        sinal.removeEventListener("abort", cortar);
      }
      if (sinal.aborted) throw new Interrompido();
    }
    let medida: Caixa = el.getBoundingClientRect();
    for (let n = 1; n < MAX_MEDIDAS; n++) {
      await dormir(INTERVALO_DA_MEDIDA_MS, sinal);
      const nova = el.getBoundingClientRect();
      const parou = mesmaCaixa(medida, nova);
      medida = nova;
      if (parou) break;
    }
    return medida;
  }, []);

  /** Espera o alvo aparecer até o prazo (um instante, em ms de Date.now). */
  const esperarAlvo = useCallback(async (alvos: readonly string[], sinal: AbortSignal, prazo: number) => {
    for (;;) {
      const el = acharAlvoDoPasso(alvos);
      if (el) return el;
      const falta = prazo - Date.now();
      if (falta <= 0) return null;
      await dormir(Math.min(INTERVALO_DA_BUSCA_MS, falta), sinal);
    }
  }, []);

  /** Foca o campo, menos quando a pessoa está no painel (ela pode estar escrevendo). */
  const focar = useCallback((ex: Execucao, campo: CampoDeTexto) => {
    const ativo = document.activeElement;
    // Só não tira o foco de quem escreve no painel (o compositor). Num botão da camada, como o "Parar"
    // da barra, foca o campo: sem foco, o navegador não pinta a seleção.
    if (ativo === campo || (naCamada(ativo) && ehDeEscrever(ativo))) return;
    // Quem tinha o foco agora (o "Parar", por exemplo) é quem o recebe de volta no fim.
    if (ativo instanceof HTMLElement && ativo !== document.body && !ex.focados.has(ativo)) ex.focoAntes = ativo;
    campo.focus({ preventScroll: true });
    ex.focados.add(campo);
  }, []);

  /**
   * O campo do passo, pronto para mexer: ele mostra o valor esperado (na
   * primeira vez, espera até TETO_DO_ALVO_MS; depois, confere na hora).
   */
  const campoPronto = useCallback(async (
    ex: Execucao, alvos: readonly string[], i: number, sinal: AbortSignal,
  ): Promise<CampoDeTexto | "sumiu" | "diferente"> => {
    // Um prazo só, do começo do passo: achar o campo e esperar o texto dividem o mesmo teto.
    const prazo = Date.now() + TETO_DO_ALVO_MS;
    let el = await esperarAlvo(alvos, sinal, prazo);
    if (!el) return "sumiu";
    if (!ehCampo(el)) return "diferente";
    const esperado = valorEsperado(ex.roteiro, i);
    if (esperado !== null && normalizar(el.value) !== esperado) {
      if (ex.campoConferido) return "diferente";
      // O campo começa vazio até a configuração carregar.
      let igual = false;
      while (!igual && Date.now() < prazo) {
        await dormir(Math.min(INTERVALO_DA_BUSCA_MS, prazo - Date.now()), sinal);
        const achado = acharAlvoDoPasso(alvos);
        if (ehCampo(achado)) el = achado;
        igual = ehCampo(el) && normalizar(el.value) === esperado;
      }
      if (!igual) return "diferente";
    }
    ex.campoConferido = true;
    const campo = el as CampoDeTexto;
    if (!ex.campos.has(campo)) ex.campos.set(campo, campo.value);
    return campo;
  }, [esperarAlvo]);

  /** Anda até a linha do trecho (medida uma vez), com o trecho a um terço do alto do campo. */
  const irAteOTrecho = useCallback(async (ex: Execucao, campo: CampoDeTexto, inicio: number, sinal: AbortSignal) => {
    const r = await rolarAteAVista(campo, sinal);
    const topo = topoDoTrecho(campo, inicio);
    campo.scrollTop = Math.max(0, topo - campo.clientHeight / 3);
    const y = r.top + topo - campo.scrollTop + 10;
    const ponto = { x: r.left + 40, y: r.height > 20 ? Math.min(Math.max(y, r.top + 10), r.bottom - 10) : y };
    await mover(ex, ponto, sinal);
    ex.pontoNoCampo = { campo, inicio };
  }, [mover, rolarAteAVista]);

  /** Faz um passo. Devolve o resultado que encerra o roteiro, ou null para seguir. */
  const fazer = useCallback(async (
    ex: Execucao, passo: Passo, i: number, sinal: AbortSignal,
  ): Promise<ResultadoDoRoteiro | null> => {
    const op = opcoesRef.current;
    const esgotado: ResultadoDoRoteiro = { tipo: "tempoEsgotado", passo: i };
    const diferente: ResultadoDoRoteiro = { tipo: "parou", motivo: "campoDiferente", passo: i };

    switch (passo.tipo) {
      case "legenda": {
        ex.legenda = passo.texto;
        publicar(ex);
        await dormir(passo.pausaMs, sinal);
        return null;
      }

      case "ir": {
        // Com `exato`, a tela de detalhe (/deals/<id>) não conta como a lista.
        if (naRotaDoPasso(op.localizacao(), passo)) return null;
        // O caminho até a tela em que a pessoa já está fica de fora: na IA aberta, o `ir` da
        // entrada das Configurações sairia dela (e levaria o que ela escreveu e não salvou).
        const seguinte = (ex.roteiro.passos as Passo[])[i + 1];
        if (seguinte?.tipo === "ir" && naRotaDoPasso(op.localizacao(), seguinte)) return null;
        // A aba de Configurações chega depois da tela: espera um pouco por ela antes de ir pela rota.
        const el = passo.esperarAlvo
          ? await esperarAlvo(passo.alvos, sinal, Date.now() + TETO_DO_OPCIONAL_MS)
          : acharAlvoDoPasso(passo.alvos);
        // Sem o item à vista (no celular, Configurações fica no "Mais"), vai pela rota.
        if (!el) {
          op.navegar(passo.rota);
          return null;
        }
        await mover(ex, pontoDaCaixa(await rolarAteAVista(el, sinal)), sinal);
        // Achado de novo na hora do clique: sumiu no caminho, vai pela rota.
        const naHora = alvoNaHora(passo.alvos);
        if (!naHora) {
          op.navegar(passo.rota);
          return null;
        }
        clicar(naHora);
        await dormir(PAUSA_DO_CLIQUE_MS, sinal);
        // O item do menu leva ao começo da área: a busca (a conversa do caso) vem pela rota.
        if (!naRotaDoPasso(opcoesRef.current.localizacao(), passo)) {
          opcoesRef.current.navegar(passo.rota, { replace: true });
        }
        return null;
      }

      case "clicar":
      case "passar": {
        // O clique opcional (a conversa da lista) não espera o teto inteiro: sem o alvo, é pulado.
        const opcional = passo.tipo === "clicar" && passo.opcional === true;
        const el = await esperarAlvo(passo.alvos, sinal, Date.now() + (opcional ? TETO_DO_OPCIONAL_MS : TETO_DO_ALVO_MS));
        if (!el) return opcional ? null : esgotado;
        await mover(ex, pontoDaCaixa(await rolarAteAVista(el, sinal)), sinal);
        if (passo.tipo === "clicar") {
          const naHora = alvoNaHora(passo.alvos);
          if (!naHora) return opcional ? null : esgotado;
          clicar(naHora);
          await dormir(PAUSA_DO_CLIQUE_MS, sinal);
        } else {
          await dormir(passo.pausaMs, sinal);
        }
        return null;
      }

      case "selecionar": {
        // A proposta já foi aplicada pelo card: o campo é o salvo, nada a mostrar nele.
        if (ex.aplicada) return null;
        const campo = await campoPronto(ex, passo.alvos, i, sinal);
        if (campo === "sumiu") return esgotado;
        if (campo === "diferente") return diferente;
        const { inicio, trecho } = passo;
        if (inicio < 0 || inicio > campo.value.length || campo.value.slice(inicio, inicio + trecho.length) !== trecho) {
          return diferente;
        }
        await irAteOTrecho(ex, campo, inicio, sinal);
        focar(ex, campo);
        campo.setSelectionRange(inicio, inicio + trecho.length);
        await dormir(PAUSA_NA_SELECAO_MS, sinal);
        return null;
      }

      case "digitarNoTrecho": {
        if (ex.aplicada) return null;
        const campo = await campoPronto(ex, passo.alvos, i, sinal);
        if (campo === "sumiu") return esgotado;
        if (campo === "diferente") return diferente;
        const { inicio, velho, novo } = passo;
        const valorAntes = campo.value;
        if (inicio < 0 || inicio > valorAntes.length || valorAntes.slice(inicio, inicio + velho.length) !== velho) {
          return diferente;
        }
        const jaNoTrecho = ex.pontoNoCampo?.campo === campo && ex.pontoNoCampo.inicio === inicio;
        if (!jaNoTrecho) await irAteOTrecho(ex, campo, inicio, sinal);
        focar(ex, campo);
        const antes = valorAntes.slice(0, inicio);
        const depois = valorAntes.slice(inicio + velho.length);
        const rolagem = campo.scrollTop;
        const deUmaVez = op.movimentoReduzido || passo.deUmaVez;
        const pedacos = novo === "" ? [""] : deUmaVez ? [novo] : pedacosDaDigitacao(novo);
        const quadroMs = 1000 / HZ_DA_DIGITACAO;
        try {
          let feito = "";
          for (let k = 0; k < pedacos.length; k++) {
            // Aplicada pelo card no meio da digitação: para de escrever por cima do salvo.
            if (ex.aplicada) return null;
            feito += pedacos[k];
            trocarValor(campo, antes + feito + depois);
            // O navegador pode rolar sozinho ao trocar o valor.
            campo.scrollTop = rolagem;
            campo.setSelectionRange(inicio + feito.length, inicio + feito.length);
            if (k < pedacos.length - 1) await dormir(quadroMs, sinal);
          }
        } catch (e) {
          // Pausa ou parada no meio: o trecho volta inteiro ao que era (nada pela metade).
          if (!ex.aplicada) {
            trocarValor(campo, valorAntes);
            campo.scrollTop = rolagem;
          }
          throw e;
        }
        campo.setSelectionRange(inicio, inicio + novo.length);
        ex.pontoNoCampo = null;
        await dormir(quadroMs, sinal);
        return null;
      }

      case "marcarMensagem": {
        const el = await esperarAlvo(passo.alvos, sinal, Date.now() + TETO_DO_ALVO_MS);
        if (!el) return esgotado;
        await mover(ex, pontoDaCaixa(await rolarAteAVista(el, sinal)), sinal);
        el.setAttribute(ATRIBUTO_DO_REALCE, "");
        ex.realce = el;
        ex.fase = "naMensagem";
        publicar(ex);
        // A bolha pode ser trocada por outra igual (a lista redesenha): o realce e o cursor vão junto.
        const soltar = acompanhar(ex, () => {
          if (ex.realce?.isConnected) return ex.realce;
          const nova = acharAlvoDoPasso(passo.alvos);
          if (nova) {
            nova.setAttribute(ATRIBUTO_DO_REALCE, "");
            ex.realce = nova;
          }
          return nova;
        });
        try {
          // Fica até o próximo enviar do painel ("respondeu") ou o "Parar".
          await ateAbortar(sinal);
        } finally {
          soltar();
        }
        return null;
      }

      case "esperarProposta": {
        ex.fase = "esperando";
        publicar(ex);
        // O teto tem o próprio sinal: some junto com o passo, sem timer de 3 min solto.
        const doTeto = new AbortController();
        const teto = dormir(passo.tetoMs, doTeto.signal).then(() => null, () => null);
        let pronta: PropostaAssistente | null;
        try {
          pronta = await ate(Promise.race([op.esperarProposta(passo.propostaId, sinal), teto]), sinal);
        } finally {
          doTeto.abort();
        }
        if (!pronta || pronta.status !== "pendente") return { tipo: "parou", motivo: "propostaFora", passo: i };
        ex.proposta = pronta;
        return null;
      }

      case "pararNoAplicar": {
        // Aplicada pelo card enquanto o cursor vinha: não há o que esperar aqui.
        if (passo.propostaId !== null && ex.aplicada) return null;
        const el = await esperarAlvo(passo.alvos, sinal, Date.now() + TETO_DO_ALVO_MS);
        if (!el) return esgotado;
        // A fase vira "noAplicar" antes de andar: o Aplicar já vale enquanto o cursor vai até ele.
        ex.alvoNoAplicar = el;
        ex.fase = "noAplicar";
        const fila = passo.propostaId === null ? null : abrirFila(ex);
        publicar(ex);
        let clicou = false;
        const marcarClique = () => {
          clicou = true;
        };
        el.addEventListener("click", marcarClique);
        try {
          await mover(ex, pontoDaCaixa(await rolarAteAVista(el, sinal)), sinal);
          const soltar = acompanhar(ex, () => ex.alvoNoAplicar);
          try {
            return fila === null
              ? await esperarOFato(passo, el, sinal, () => clicou)
              : await esperarADecisao(ex, passo, i, fila, sinal, publicar);
          } finally {
            soltar();
          }
        } finally {
          el.removeEventListener("click", marcarClique);
          ex.alvoNoAplicar = null;
          ex.decidir = null;
        }
      }
    }
    return null;
  }, [acompanhar, campoPronto, clicar, esperarAlvo, focar, irAteOTrecho, mover, publicar, rolarAteAVista]);

  /** O laço: um passo depois do outro, do `desde` ao fim. */
  const percorrer = useCallback(async (ex: Execucao, desde: number): Promise<ResultadoDoRoteiro> => {
    const passos = ex.roteiro.passos as Passo[];
    for (let i = desde; i < passos.length; i++) {
      const passo = passos[i];
      ex.passo = i;
      ex.controlador = new AbortController();
      // Pausa ou parada que veio entre dois passos.
      if (ex.interrupcao) throw new Interrompido();
      if (passo.tipo !== "legenda" && passo.legenda !== undefined) ex.legenda = passo.legenda;
      ex.fase = "andando";
      ex.aviso = null;
      publicar(ex);
      opcoesRef.current.aoMudarPasso?.(i, passo);
      const r = await fazer(ex, passo, i, ex.controlador.signal);
      if (r) return r;
    }
    const ultimo = passos[passos.length - 1];
    return ultimo?.tipo === "esperarProposta" && ex.proposta
      ? { tipo: "terminou", proposta: ex.proposta }
      : { tipo: "terminou" };
  }, [fazer, publicar]);

  /**
   * Arruma a tela: campos ao valor salvo, sem realce, cursor em casa e o foco
   * de volta. `avisar`: o encerramento não volta pelo rodar, então o contexto
   * fica sabendo pelo aoEncerrar.
   */
  const encerrar = useCallback((ex: Execucao, restaurar: boolean, avisar?: MotivoDaParada) => {
    ex.ativa = false;
    ex.decidir = null;
    // Aplicada pelo card: o campo é o salvo, nada volta ao texto velho.
    if (restaurar && !ex.aplicada) {
      for (const [campo, valor] of ex.campos) {
        if (campo.isConnected && campo.value !== valor) trocarValor(campo, valor);
      }
    }
    ex.campos.clear();
    ex.realce?.removeAttribute(ATRIBUTO_DO_REALCE);
    ex.realce = null;
    const ativo = document.activeElement as HTMLElement | null;
    if (ativo && ex.focados.has(ativo)) {
      if (ex.focoAntes?.isConnected) ex.focoAntes.focus({ preventScroll: true });
      else ativo.blur();
    }
    ex.focados.clear();
    if (exRef.current !== ex) return;
    exRef.current = null;
    chegadaRef.current = null;
    posicaoRef.current = null;
    movimentoRef.current += 1;
    const n = movimentoRef.current;
    setCursor((c) => ({ ...c, posicao: null, movimento: n, legenda: null }));
    setEstado({ fase: "parado" });
    if (avisar) opcoesRef.current.aoEncerrar?.(avisar);
  }, []);

  /** Roda o laço e decide o que fazer quando ele sai (terminou, pausou, parou). */
  const executar = useCallback(async (ex: Execucao, desde: number): Promise<ResultadoDoRoteiro> => {
    let saiu: () => void = () => {};
    ex.saiu = new Promise<void>((ok) => {
      saiu = ok;
    });
    ex.ativa = true;
    ex.interrupcao = null;
    try {
      const r = await percorrer(ex, desde);
      ex.ativa = false;
      // Terminou na espera da proposta: o cursor fica no campo para a continuação.
      if (r.tipo === "terminou" && ex.roteiro.passos[ex.roteiro.passos.length - 1]?.tipo === "esperarProposta") {
        return r;
      }
      encerrar(ex, true);
      return r;
    } catch (e) {
      ex.ativa = false;
      const interrupcao = ex.interrupcao;
      if (!(e instanceof Interrompido)) {
        encerrar(ex, true);
        throw e;
      }
      if (interrupcao?.tipo === "pausa") {
        ex.fase = "pausado";
        publicar(ex);
        return { tipo: "pausou", passo: ex.passo };
      }
      if (interrupcao?.tipo === "continuacao") return { tipo: "terminou" };
      encerrar(ex, true);
      return { tipo: "parou", motivo: interrupcao?.tipo === "parada" ? interrupcao.motivo : "interrompido", passo: ex.passo };
    } finally {
      saiu();
    }
  }, [encerrar, percorrer, publicar]);

  /** Corta o laço (se roda) com o motivo; sem laço, arruma na hora. */
  const interromper = useCallback((ex: Execucao, interrupcao: Interrupcao) => {
    if (!ex.ativa) return false;
    ex.interrupcao = interrupcao;
    ex.controlador.abort();
    return true;
  }, []);

  const rodar = useCallback(async (roteiro: Roteiro): Promise<ResultadoDoRoteiro> => {
    const conferido = conferirRoteiro(roteiro, opcoesRef.current.papel);
    // Recusado antes do primeiro passo: nada na tela muda, nem o show em curso.
    if ("passo" in conferido) return { tipo: "alvoRecusado", passo: conferido.passo, alvos: conferido.alvos };
    const velho = exRef.current;
    const continua = !!velho && ehContinuacao(velho.roteiro, roteiro);
    if (velho) {
      if (interromper(velho, continua ? { tipo: "continuacao" } : { tipo: "parada", motivo: "interrompido" })) {
        await velho.saiu;
      } else if (!continua) {
        encerrar(velho, true);
      }
    }
    const ativo = document.activeElement;
    const ex: Execucao = {
      roteiro,
      passo: 0,
      fase: "andando",
      legenda: continua ? velho.legenda : null,
      aviso: null,
      controlador: new AbortController(),
      interrupcao: null,
      ativa: false,
      saiu: Promise.resolve(),
      campos: continua ? velho.campos : new Map(),
      campoConferido: false,
      focoAntes: continua
        ? velho.focoAntes
        : ativo instanceof HTMLElement && ativo !== document.body ? ativo : null,
      focados: continua ? velho.focados : new Set(),
      realce: null,
      alvoNoAplicar: null,
      decidir: null,
      aplicada: false,
      pontoNoCampo: null,
      proposta: null,
    };
    exRef.current = ex;
    const desde = continua && (roteiro.caminho === "ajuste" || roteiro.caminho === "revisao")
      ? Math.max(0, roteiro.primeiroPassoNoCampo)
      : 0;
    return executar(ex, desde);
  }, [encerrar, executar, interromper]);

  const pausar = useCallback(() => {
    const ex = exRef.current;
    if (!ex || (ex.fase !== "andando" && ex.fase !== "esperando")) return;
    interromper(ex, { tipo: "pausa" });
  }, [interromper]);

  const continuar = useCallback(async (): Promise<ResultadoDoRoteiro> => {
    const ex = exRef.current;
    if (!ex || ex.ativa || ex.fase !== "pausado") return { tipo: "terminou" };
    // A pessoa saiu da tela durante a pausa: volta ao último `ir`, que leva de novo até lá.
    let desde = ex.passo;
    const passos = ex.roteiro.passos as Passo[];
    for (let j = Math.min(ex.passo, passos.length - 1); j >= 0; j--) {
      const p = passos[j];
      if (p.tipo !== "ir") continue;
      if (!naRotaDoPasso(opcoesRef.current.localizacao(), p)) {
        // O primeiro de uma sequência de `ir` (a entrada e o cartão): o cartão só existe na
        // entrada, e o cursor passa por ela em vez de esperar um cartão que não está na tela.
        desde = j;
        while (desde > 0 && passos[desde - 1].tipo === "ir") desde--;
        // A tela é outra: o campo começa de novo vazio até a configuração carregar.
        ex.campoConferido = false;
        ex.pontoNoCampo = null;
      }
      break;
    }
    return executar(ex, desde);
  }, [executar]);

  const parar = useCallback((motivo: MotivoDaParada = "pessoa") => {
    const ex = exRef.current;
    if (!ex) return;
    // Sem laço rodando (pausado, por exemplo), ninguém espera o rodar: o contexto sabe pelo aoEncerrar.
    if (!interromper(ex, { tipo: "parada", motivo })) encerrar(ex, true, motivo);
  }, [encerrar, interromper]);

  const clicarNoAplicar = useCallback(() => {
    const ex = exRef.current;
    if (!ex || ex.fase !== "noAplicar") return false;
    const passo = ex.roteiro.passos[ex.passo];
    if (passo?.tipo !== "pararNoAplicar") return false;
    // Achado de novo se o React trocou o botão; e só vale o botão que grava deste passo.
    const el = ex.alvoNoAplicar?.isConnected ? ex.alvoNoAplicar : acharAlvoDoPasso(passo.alvos);
    if (!el || !el.isConnected || !ehAlvoPermitido(el) || !passo.alvos.some((a) => el.matches(a))) return false;
    ex.alvoNoAplicar = el;
    clicar(el);
    return true;
  }, [clicar]);

  const registrarDecisao = useCallback(
    (propostaId: string, resultado: ResultadoDaDecisao, acao: "aplicar" | "descartar" = "aplicar") => {
      const ex = exRef.current;
      if (!ex) return;
      const passo = ex.roteiro.passos[ex.passo];
      if (ex.decidir && passo?.tipo === "pararNoAplicar" && passo.propostaId === propostaId) {
        ex.decidir({ resultado, acao });
        return;
      }
      if (!resultado.ok || propostaDoRoteiro(ex.roteiro) !== propostaId) return;
      if (acao === "descartar") {
        parar("descartada");
        return;
      }
      // Aplicada por fora do Aplicar (o card), com o show pausado ou o cursor ainda indo: o campo agora é o
      // salvo, e nada volta ao texto velho. Pausado, encerra; indo, o que falta no campo é pulado.
      ex.aplicada = true;
      ex.campos.clear();
      if (!ex.ativa) encerrar(ex, false, "aplicada");
    },
    [encerrar, parar],
  );

  // A pessoa mexeu na página: pausa enquanto o cursor anda ou espera. Esc encerra sempre.
  useEffect(() => {
    const pausaSePuder = (e: Event) => {
      const ex = exRef.current;
      if (!ex || disparandoRef.current || !eventoDaPessoa(e)) return;
      if (naCamada(e.target)) return;
      if (ex.ativa && (ex.fase === "andando" || ex.fase === "esperando")) interromper(ex, { tipo: "pausa" });
    };
    const tecla = (e: KeyboardEvent) => {
      const ex = exRef.current;
      if (!ex || disparandoRef.current || !eventoDaPessoa(e)) return;
      if (e.key === "Escape") {
        parar("esc");
        return;
      }
      if (TECLAS_SOZINHAS.has(e.key)) return;
      pausaSePuder(e);
    };
    document.addEventListener("pointerdown", pausaSePuder, true);
    document.addEventListener("mousedown", pausaSePuder, true);
    document.addEventListener("keydown", tecla, true);
    return () => {
      document.removeEventListener("pointerdown", pausaSePuder, true);
      document.removeEventListener("mousedown", pausaSePuder, true);
      document.removeEventListener("keydown", tecla, true);
    };
  }, [interromper, parar]);

  // Desmontou: nada fica pela metade.
  useEffect(() => () => parar("interrompido"), [parar]);

  return { rodar, pausar, continuar, parar, clicarNoAplicar, registrarDecisao, estado, cursor, aoChegar };
}
