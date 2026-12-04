import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { cx, type Classes } from "@/components/via/cx";
import {
  movimentoReduzido,
  Simbolo,
  useVooSimbolo,
  ViaDoKit,
  type ControleVoo,
  type LegendaVoo,
} from "@/components/via/simbolo";

import {
  clipCheio,
  clipOlho,
  clipSimbolo,
  criarMovimentoDisco,
  ladoDoDisco,
  raiosDoCartao,
  type MovimentoDisco,
  type RefsDisco,
} from "./movimento";
import { type ControleFunil, FunilVivo, TELA_LARGA } from "./FunilVivo";
import estilos from "./PalcoConta.module.css";

const s = estilos as Classes<
  | "tela"
  | "cena"
  | "palco"
  | "gigante"
  | "discoPos"
  | "disco"
  | "olho"
  | "noite"
  | "marca"
  | "sombra"
  | "cartao"
  | "conteudo"
  | "veu"
  | "marcaCartao"
  | "carregando"
>;

/**
 * O palco "Presença" das telas de conta: a assistente (o Símbolo), dormindo, é um quadrado
 * arredondado cinza gigante (raio 30% do lado, de olho fechado) atrás do cartão, e o cartão é o
 * balão de fala dela (três cantos de painel e o de baixo à esquerda apertado). Entrar e Criar conta
 * trocam dentro do mesmo palco (a prop `tela`): o cartão é o mesmo elemento nas duas, e só o
 * quadrado acompanha o tamanho novo.
 *
 * Três momentos:
 *   a entrada (2,2 s, toda vez que o palco abre): o símbolo de 96 px cresce até virar o cenário e
 *   o balão nasce do olho fechado e abre no cartão. Em tela larga (com o funil vivo ao lado), a
 *   entrada é curta: o cartão já nasce aberto e só sobe e aparece em meio segundo;
 *   a troca de tela, sem movimento: só o quadrado acompanha o cartão novo (480 ms);
 *   a passagem (depois de entrar ou criar a conta): o cartão fecha de volta no olho e o quadrado
 *   se contrai no `carregando` de 96 px no centro. Em tela larga, o quadrado não aparece: o funil
 *   fecha para dentro do cartão, o cartão vai para o meio da tela e encolhe até o `carregando`.
 *
 * A fase vai em `data-fase` no `main`, escrita direto no elemento no mesmo instante das animações
 * (o JSX traz o fixo "inicio", para o React nunca sobrescrever). O CSS esconde o quadrado e o cartão
 * em cada fase. Animações só com `el.animate`, `cancel()` e os eventos `finish` e `cancel`.
 */

export const ESPERA_NO_CENTRO_MS = 660;
/** O botão gira pelo menos isto antes de a passagem começar (Entrar e Criar conta). */
export const TEMPO_GIRO_MS = 380;
export const IDS_PALCO = { cena: "palco-cena", disco: "palco-disco", cartao: "palco-cartao" } as const;

export type OpcoesPassagem = { voo: true; legenda: LegendaVoo } | { voo: false };

export interface ControlePalcoConta {
  /** O e-mail compartilhado entre as telas (a senha nunca vai junto). */
  email: string;
  definirEmail: (valor: string) => void;
  /** A senha errada: o quadrado treme. Não faz nada com movimento reduzido. */
  tremer: () => void;
  /** Corta a entrada se ela estiver tocando (o envio chama antes de começar). */
  assentar: () => void;
  /**
   * O fim do Entrar e do Criar conta. Resolve `true` no quadro em que o `carregando` assume o
   * centro; `false`, sem mexer em nada, com movimento reduzido, sem WAAPI, sem provedor, com o
   * palco desmontado ou com outra passagem em curso (e também se o palco desmontar no meio).
   */
  passagem: (opcoes: OpcoesPassagem) => Promise<boolean>;
}

const VAZIO: ControlePalcoConta = {
  email: "",
  definirEmail: () => {},
  tremer: () => {},
  assentar: () => {},
  passagem: () => Promise.resolve(false),
};

const Contexto = createContext<ControlePalcoConta>(VAZIO);

/** Sem provedor (uma tela solta nos testes): e-mail vazio, nada anima e a passagem devolve `false`. */
export function usePalcoConta(): ControlePalcoConta {
  return useContext(Contexto);
}

type Fase = "inicio" | "entrada" | "abrindo" | "aberto" | "passagem" | "absorvido" | "fim";

/* Tempos e curvas da referência. */
const CURVA_ABRE = "cubic-bezier(0.45, 0, 0.1, 1)";
const CURVA_SAIDA = "cubic-bezier(0.16, 1, 0.3, 1)";
const CURVA_SNAP = "cubic-bezier(0.2, 0.7, 0.2, 1)";
const CURVA_FECHA = "cubic-bezier(0.65, 0, 0.35, 1)";
const CURVA_ABSORVE = "cubic-bezier(0.7, 0, 0.2, 1)";
/** O tamanho do símbolo no primeiro quadro da entrada e no fim da passagem. */
const TAMANHO_SIMBOLO = 96;
const CRESCE_MS = 1250;
/** A entrada: o balão começa a abrir aos 1050 ms e leva 760 ms; fica escuro até 72% e branco aos 87%. */
const ENTRADA_ABRE_MS = 1050;
const ABRE_MS = 760;
const ABRE_CORTE = 0.72;
const ABRE_BRANCO = 0.87;
const BLOCO_MS = 380;
const BLOCO_PASSO_MS = 70;
const AJUSTE_MS = 480;
const OCIOSO_MS = 1200;
const SAI_CONTEUDO_MS = 180;
const FECHA_MS = 520;
const ABSORVE_MS = 860;
/** A passagem em tela larga (1,38 s, a mesma da estreita): o funil fecha, o cartão vai para o meio e encolhe. */
const FECHA_FUNIL_MS = 520;
const DESLIZA_APOS_MS = 440;
const DESLIZA_MS = 460;
const ENCOLHE_MS = 480;
/** Em que trecho do encolher o cartão passa do branco para o navy do símbolo; depois dele, o VIA acende. */
const ESCURECE_DE = 0.55;
const ESCURECE_ATE = 0.8;
/** O conteúdo do cartão entra em quatro blocos; o `Campo` já marca o dele com `data-campo` (um
 *  invólucro com `data-bloco` leva junto os campos de dentro). */
const BLOCOS = "[data-bloco], [data-campo]";

const temWaapi = () => typeof Element !== "undefined" && typeof Element.prototype.animate === "function";
/** Movimento reduzido ou navegador sem Web Animations: tudo parado desde o primeiro quadro. */
export const palcoParado = () => movimentoReduzido() || !temWaapi();
const reduzido = palcoParado;
/** Tela larga: o funil vivo já conta a história, e o cartão abre direto, sem a coreografia da entrada. */
const telaLarga = () => {
  try {
    return typeof window !== "undefined" && !!window.matchMedia?.(TELA_LARGA)?.matches;
  } catch {
    return false;
  }
};
const ENTRADA_CURTA_MS = 480;
/** Até quanto tempo depois da entrada curta uma troca de tela ainda é a do primeiro acesso. */
const JANELA_DO_PRIMEIRO_ACESSO_MS = 2200;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

interface DomPalco {
  cena: RefObject<HTMLElement | null>;
  disco: RefObject<HTMLDivElement | null>;
  noite: RefObject<HTMLDivElement | null>;
  marca: RefObject<SVGSVGElement | null>;
  sombra: RefObject<HTMLDivElement | null>;
  cartao: RefObject<HTMLDivElement | null>;
  conteudo: RefObject<HTMLDivElement | null>;
  veu: RefObject<HTMLDivElement | null>;
  /** O VIA do símbolo dentro do cartão: em tela larga, acende quando o cartão vira o `carregando`. */
  marcaCartao: RefObject<SVGSVGElement | null>;
  /** O funil vivo, ao lado do palco em tela larga (nulo em tela estreita). */
  funil: RefObject<ControleFunil | null>;
}

interface Centro {
  x: number;
  y: number;
}

interface Motor {
  iniciar(): void;
  parar(): void;
  assentar(): void;
  trocou(): void;
  passagem(opcoes: OpcoesPassagem): Promise<boolean>;
  /** O layout effect do estado de fim: marca a fase e resolve a passagem. */
  concluir(): void;
  moverPonteiro(ev: { pointerType: string; clientX: number; clientY: number }): void;
  sairPonteiro(): void;
  focoEntrou(): void;
}

/**
 * O motor do palco: o artboard da referência (fora do React), escrevendo direto no DOM pelos
 * refs. `iniciar` e `parar` são simétricos: o StrictMode do dev monta, desmonta e monta de novo, e a
 * segunda montagem toca a entrada limpa. `aoFim` grava o estado de fim no React.
 */
function criarMotor(
  dom: DomPalco,
  mov: MovimentoDisco,
  aoFim: (centro: Centro, opcoes: OpcoesPassagem) => void,
): Motor {
  let fase: Fase = "inicio";
  let montado = false;
  // Geração: sobe a cada cancelamento, e o que foi agendado antes não roda mais.
  let ger = 0;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const anims = new Set<Animation>();
  let D = 1;
  let refs: RefsDisco = { larguraRef: 0, alturaRef: 0 };
  let ajuste: Animation | null = null;
  let ocioso: ReturnType<typeof setTimeout> | undefined;
  let resolver: ((ok: boolean) => void) | null = null;
  /** Quando a entrada começou (para a tela que troca antes de o cartão aparecer entrar no tempo). */
  let inicioEntrada = 0;
  /** A entrada foi a curta (tela larga): o cartão já nasceu aberto. */
  let curta = false;
  let ro: ResizeObserver | null = null;
  let mq: MediaQueryList | null = null;
  let mqLarga: MediaQueryList | null = null;
  /** As opções da passagem em curso (para terminar na hora, se a tela cruzar os 1024 px no meio). */
  let opcoesDaPassagem: OpcoesPassagem | null = null;

  const larguraJanela = () => window.innerWidth || 1;
  const alturaJanela = () => window.innerHeight || 1;
  /** O meio da largura em que o cartão está centrado: o centro do próprio `main` do palco. No
   *  computador, o `scrollbar-gutter: stable` do html reserva 15 px à direita, e o cartão fica centrado
   *  no que sobra (em 1440, 712,5, não 720). Medir o `main` vale com a barra clássica, flutuante ou
   *  escondida (o clientWidth do html nem sempre desconta a reserva). Sem medida, cai no clientWidth. */
  const meioDe = (el: Element | null | undefined) => {
    const r = el?.getBoundingClientRect();
    if (r && r.width) return r.left + r.width / 2;
    return (document.documentElement.clientWidth || larguraJanela()) / 2;
  };
  const meioDaLargura = () => meioDe(dom.cena.current);
  /** O meio da tela inteira. Em tela larga o `main` é só a coluna do cartão: quem tem a largura toda é
   *  a tela (o pai dele, a grade das duas colunas). */
  const meioDaTela = () => meioDe(dom.cena.current?.parentElement);

  /* ---------- Tempos e animações canceláveis ---------- */

  function depois(fn: () => void, ms: number) {
    const g = ger;
    const t = setTimeout(() => {
      timers.delete(t);
      if (g === ger) fn();
    }, ms);
    timers.add(t);
  }

  function animar(alvo: Element, quadros: Keyframe[], opcoes: KeyframeAnimationOptions): Animation {
    const a = alvo.animate(quadros, opcoes);
    anims.add(a);
    const fica = opcoes.fill === "forwards" || opcoes.fill === "both";
    a.addEventListener("cancel", () => anims.delete(a));
    if (!fica) a.addEventListener("finish", () => anims.delete(a));
    return a;
  }

  function aoTerminar(a: Animation, fn: () => void) {
    const g = ger;
    a.addEventListener("finish", () => {
      if (g === ger) fn();
    });
  }

  function cancelarTudo() {
    ger += 1;
    timers.forEach(clearTimeout);
    timers.clear();
    Array.from(anims).forEach((a) => a.cancel());
    anims.clear();
    ajuste = null;
  }

  /** A fase visível, direto no `main`, no mesmo instante das animações. */
  function marcarFase(f: Fase) {
    fase = f;
    dom.cena.current?.setAttribute("data-fase", f);
  }

  /* ---------- Medidas ---------- */

  function medirD() {
    D = dom.disco.current?.offsetWidth || 1;
  }

  function dimensionar() {
    const cena = dom.cena.current;
    const cartao = dom.cartao.current;
    if (!cena || !cartao) return;
    const r = ladoDoDisco(
      { largura: larguraJanela(), altura: alturaJanela() },
      { largura: cartao.offsetWidth, altura: cartao.offsetHeight },
      refs,
    );
    refs = { larguraRef: r.larguraRef, alturaRef: r.alturaRef };
    cena.style.setProperty("--d", `${r.lado}px`);
  }

  /**
   * Remede o quadrado. Com `suave`, ele cresce ou diminui até o tamanho novo em 480 ms (só transform):
   * acompanha o cartão na troca de tela e quando aparece um erro. Sem `suave`, é na hora.
   */
  function ajustarDisco(suave = false) {
    const D0 = D;
    dimensionar();
    medirD();
    mov.pintar();
    if (!suave || reduzido() || D0 <= 1 || Math.abs(D - D0) < 1) return;
    const disco = dom.disco.current;
    if (!disco) return;
    ajuste?.cancel();
    ajuste = animar(disco, [{ transform: `scale(${(D0 / D).toFixed(5)})` }, { transform: "scale(1)" }], {
      duration: AJUSTE_MS,
      easing: CURVA_SAIDA,
    });
  }

  /** O balão pequeno do tamanho do olho, em coordenadas do cartão (o quadrado e o cartão são
   *  concêntricos): o cartão nasce dele na entrada e volta para ele na passagem. */
  function clipDoOlho(): string {
    const cartao = dom.cartao.current;
    if (!cartao) return clipCheio();
    const c = cartao.getBoundingClientRect();
    return clipOlho({ width: c.width || cartao.offsetWidth, height: c.height || cartao.offsetHeight }, D, raiosDoCartao(cartao));
  }

  /* ---------- O estado assentado: quadrado inteiro, cartão aberto, nada animando ---------- */

  function limparDom() {
    dom.sombra.current?.removeAttribute("data-plano");
    dom.cartao.current?.removeAttribute("inert");
  }

  function baseDom() {
    marcarFase("aberto");
    limparDom();
    dimensionar();
    medirD();
    mov.repor();
  }

  function assentarJa() {
    cancelarTudo();
    baseDom();
  }

  const tocandoEntrada = () => fase === "entrada" || fase === "abrindo";

  /* ---------- 1º momento: a entrada (0 a 2,2 s) ----------
     0          o símbolo dela, 96 px, cinza e de olho fechado, dormindo no centro;
     220–1250   ela inspira e cresce até virar o cenário;
     1050–1810  o olho fechado vira um balão (da cor do olho) que incha até a forma do cartão; aos
                1597 ms ele fica branco num corte curto, junto com a sombra e o conteúdo;
     1597–2187  o conteúdo do cartão entra em quatro blocos. */

  function entrada() {
    limparDom();
    marcarFase("entrada");
    dimensionar();
    medirD();
    const disco = dom.disco.current;
    if (!disco) return;
    const s0 = (TAMANHO_SIMBOLO / D).toFixed(5);
    inicioEntrada = performance.now();
    animar(
      disco,
      [
        { transform: `scale(${s0})`, easing: "linear" },
        { transform: `scale(${s0})`, offset: 0.176, easing: "cubic-bezier(0.6, 0, 0.12, 1)" },
        { transform: "scale(1)" },
      ],
      { duration: CRESCE_MS, fill: "backwards" },
    );
    const corte = ENTRADA_ABRE_MS + Math.round(ABRE_MS * ABRE_CORTE);
    entrarConteudo(corte);
    depois(abrirCartao, ENTRADA_ABRE_MS);
    depois(() => {
      marcarFase("aberto");
      ajustarDisco();
    }, corte + 3 * BLOCO_PASSO_MS + BLOCO_MS + 10);
  }

  /** A entrada em tela larga: o cartão já está aberto, e só sobe e aparece em meio segundo. */
  function entradaCurta() {
    baseDom();
    inicioEntrada = performance.now();
    curta = true;
    const sombra = dom.sombra.current;
    if (sombra) {
      animar(sombra, [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], {
        duration: ENTRADA_CURTA_MS,
        easing: CURVA_SAIDA,
        fill: "backwards",
      });
    }
    entrarConteudo(120);
  }

  function entrarConteudo(atraso: number) {
    dom.conteudo.current?.querySelectorAll(BLOCOS).forEach((b) => {
      if (b.parentElement?.closest("[data-bloco]")) return;
      const ordem = b.hasAttribute("data-campo") ? 1 : Number(b.getAttribute("data-bloco")) || 0;
      animar(b, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], {
        duration: BLOCO_MS,
        delay: atraso + ordem * BLOCO_PASSO_MS,
        easing: CURVA_SAIDA,
        fill: "backwards",
      });
    });
  }

  /**
   * O olho fechado vira o cartão: um balão do tamanho do olho, por cima dele, abre até o cartão
   * inteiro. Ele continua da cor do olho quase até o fim, para quem olha acompanhar o balão virando o
   * cartão, e só então fica branco, ao mesmo tempo que a sombra volta e o conteúdo entra.
   */
  function abrirCartao() {
    const cartao = dom.cartao.current;
    const veu = dom.veu.current;
    const sombra = dom.sombra.current;
    if (!cartao || !veu || !sombra) return;
    medirD();
    const inicio = clipDoOlho();
    const cheio = clipCheio(raiosDoCartao(cartao));
    marcarFase("abrindo");
    sombra.setAttribute("data-plano", "");
    animar(cartao, [{ clipPath: inicio }, { clipPath: cheio }], { duration: ABRE_MS, easing: CURVA_ABRE });
    animar(veu, [{ opacity: 1 }, { opacity: 1, offset: ABRE_CORTE }, { opacity: 0, offset: ABRE_BRANCO }, { opacity: 0 }], {
      duration: ABRE_MS,
      easing: "linear",
    });
    depois(() => sombra.removeAttribute("data-plano"), Math.round(ABRE_MS * ABRE_CORTE));
  }

  /* ---------- 2º momento: a passagem (1,38 s) ----------
     0–520      o conteúdo sai e o cartão se fecha de volta no olho (da cor dele);
     520–1380   o quadrado se contrai até 96 px no centro da tela; só nos últimos 18% ele ganha o
                navy e o VIA ciano (o olho some debaixo do navy);
     1380       o `carregando` de 96 px assume (o do voo, ou o do próprio palco), com a mesma forma: o
                laço dele começa com o VIA inteiro aceso. */

  function passagem(opcoes: OpcoesPassagem): Promise<boolean> {
    if (!montado || reduzido() || resolver) return Promise.resolve(false);
    if (fase !== "aberto" && !tocandoEntrada()) return Promise.resolve(false);
    const cartao = dom.cartao.current;
    const sombra = dom.sombra.current;
    const conteudo = dom.conteudo.current;
    const veu = dom.veu.current;
    const disco = dom.disco.current;
    const noite = dom.noite.current;
    const marca = dom.marca.current;
    if (!cartao || !sombra || !conteudo || !veu || !disco || !noite || !marca) {
      return Promise.resolve(false);
    }
    if (tocandoEntrada()) assentarJa();
    const promessa = new Promise<boolean>((r) => (resolver = r));
    opcoesDaPassagem = opcoes;

    marcarFase("passagem");
    const ativo = document.activeElement;
    if (ativo instanceof HTMLElement && ativo !== document.body) ativo.blur();
    cartao.setAttribute("inert", "");
    if (telaLarga()) {
      passagemLarga(opcoes, { sombra, cartao, conteudo, veu });
      return promessa;
    }
    mov.acalmar();
    medirD();
    const cheio = clipCheio(raiosDoCartao(cartao));
    const olho = clipDoOlho();
    sombra.setAttribute("data-plano", "");
    animar(conteudo, [{ opacity: 1 }, { opacity: 0 }], { duration: SAI_CONTEUDO_MS, easing: CURVA_SNAP, fill: "forwards" });
    const fecha = animar(cartao, [{ clipPath: cheio }, { clipPath: olho }], {
      duration: FECHA_MS,
      easing: CURVA_FECHA,
      fill: "forwards",
    });
    const escurece = animar(veu, [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1, offset: 0.7 }, { opacity: 1 }], {
      duration: FECHA_MS,
      easing: "linear",
      fill: "forwards",
    });

    aoTerminar(fecha, () => {
      marcarFase("absorvido");
      fecha.cancel();
      escurece.cancel();
      const c = cartao.getBoundingClientRect();
      const off = mov.deslocamento();
      const dx = meioDaLargura() - (c.left + c.width / 2) - off.x;
      const dy = alturaJanela() / 2 - (c.top + c.height / 2) - off.y;
      const sf = TAMANHO_SIMBOLO / D;
      // Só transform e opacidade: o navy e o VIA ciano são camadas por cima do cinza (e do olho) que
      // acendem nos últimos 18% (a contração em si não redesenha nada).
      const opcoesAbsorve: KeyframeAnimationOptions = { duration: ABSORVE_MS, easing: CURVA_ABSORVE, fill: "forwards" };
      const contrai = animar(
        disco,
        [
          { transform: "translate(0px, 0px) scale(1)" },
          { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sf.toFixed(5)})` },
        ],
        opcoesAbsorve,
      );
      const acende: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: 0.82 }, { opacity: 1 }];
      animar(noite, acende, opcoesAbsorve);
      animar(marca, acende, opcoesAbsorve);
      // O fim da contração (860 ms): a WAAPI falsa dos testes pode encurtar o tempo.
      aoTerminar(contrai, () => aoFim(centroDoDisco(), opcoes));
    });
    return promessa;
  }

  /* ---------- 2º momento em tela larga: o funil fecha e o cartão vai para o meio (1,38 s) ----------
     0–520      o funil fecha para a direita, para dentro do cartão (FunilVivo);
     440–900    o cartão desliza até o meio da tela, ainda com o conteúdo;
     900–1380   o conteúdo sai e o cartão encolhe, branco, até o símbolo de 96 px; já pequeno, ele fica
                navy, e o VIA ciano acende nos últimos 20%;
     1380       o `carregando` de 96 px assume no centro medido, como na tela estreita.
     O quadrado cinza da assistente não aparece. */

  function passagemLarga(
    opcoes: OpcoesPassagem,
    { sombra, cartao, conteudo, veu }: { sombra: HTMLElement; cartao: HTMLElement; conteudo: HTMLElement; veu: HTMLElement },
  ) {
    void dom.funil.current?.fechar(FECHA_FUNIL_MS);
    const c = sombra.getBoundingClientRect();
    const dx = meioDaTela() - (c.left + c.width / 2);
    const dy = alturaJanela() / 2 - (c.top + c.height / 2);
    const desliza = animar(sombra, [{ transform: "translate(0px, 0px)" }, { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)` }], {
      duration: DESLIZA_MS,
      delay: DESLIZA_APOS_MS,
      easing: CURVA_FECHA,
      fill: "forwards",
    });
    aoTerminar(desliza, () => {
      // A moldura e a sombra são do cartão inteiro: saem antes de ele encolher.
      sombra.setAttribute("data-plano", "");
      animar(conteudo, [{ opacity: 1 }, { opacity: 0 }], { duration: SAI_CONTEUDO_MS, easing: CURVA_SNAP, fill: "forwards" });
      const opcoesEncolhe: KeyframeAnimationOptions = { duration: ENCOLHE_MS, easing: CURVA_ABSORVE, fill: "forwards" };
      const tamanho = { width: cartao.offsetWidth, height: cartao.offsetHeight };
      const encolhe = animar(cartao, [{ clipPath: clipCheio(raiosDoCartao(cartao)) }, { clipPath: clipSimbolo(tamanho, TAMANHO_SIMBOLO) }], opcoesEncolhe);
      // O cartão encolhe branco, e o navy só chega no fim, com ele já quase do tamanho do símbolo:
      // cruzando do branco para o navy ainda grande, ele passaria o caminho como um bloco cinza. O VIA
      // ciano só acende depois, sobre o navy pronto (os dois no tempo do relógio, sem a curva).
      const noRelogio: KeyframeAnimationOptions = { duration: ENCOLHE_MS, easing: "linear", fill: "forwards" };
      animar(veu, [{ opacity: 0 }, { opacity: 0, offset: ESCURECE_DE }, { opacity: 1, offset: ESCURECE_ATE }, { opacity: 1 }], noRelogio);
      const marca = dom.marcaCartao.current;
      if (marca) animar(marca, [{ opacity: 0 }, { opacity: 0, offset: ESCURECE_ATE }, { opacity: 1 }], noRelogio);
      aoTerminar(encolhe, () => aoFim(centroDoCartao(), opcoes));
    });
  }

  /** O centro do cartão (já no meio da tela); medida vazia cai no meio da tela. */
  function centroDoCartao(): Centro {
    const r = dom.cartao.current?.getBoundingClientRect();
    if (!r || !r.width) return { x: meioDaTela(), y: alturaJanela() / 2 };
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  /** O centro do quadrado já contraído; medida vazia (largura 0) cai no centro da janela (sem a barra). */
  function centroDoDisco(): Centro {
    const r = dom.disco.current?.getBoundingClientRect();
    if (!r || !r.width) return { x: meioDaLargura(), y: alturaJanela() / 2 };
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  /* ---------- Ouvintes ---------- */

  const aoRedimensionar = () => {
    if (fase === "aberto" || fase === "fim") ajustarDisco();
    else mov.pintar();
  };

  const aoMudarVisibilidade = () => {
    if (document.hidden) mov.pausar();
    else mov.retomar();
  };

  /**
   * A tela cruzou os 1024 px no meio da passagem (a janela mudou de tamanho, o tablet virou): cada
   * caminho foi medido e pintado para a sua largura, e nenhum acaba certo na outra. A passagem termina
   * na hora, com o carregando no meio da tela. O `fim` esconde o cartão e o quadrado no mesmo instante
   * em que as animações são canceladas: nada volta à tela.
   */
  const aoMudarLargura = () => {
    if (!resolver || !opcoesDaPassagem || (fase !== "passagem" && fase !== "absorvido")) return;
    const opcoes = opcoesDaPassagem;
    cancelarTudo();
    marcarFase("fim");
    aoFim({ x: meioDaTela(), y: alturaJanela() / 2 }, opcoes);
  };

  /** A preferência mudou com a tela aberta: corta a entrada, ou só põe a bola no lugar. */
  const aoMudarPreferencia = () => {
    if (!reduzido()) return;
    if (tocandoEntrada()) assentarJa();
    else if (fase === "aberto") mov.repor();
  };

  return {
    iniciar() {
      montado = true;
      window.addEventListener("resize", aoRedimensionar);
      document.addEventListener("visibilitychange", aoMudarVisibilidade);
      try {
        mq = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
        mq?.addEventListener?.("change", aoMudarPreferencia);
        mqLarga = window.matchMedia?.(TELA_LARGA) ?? null;
        mqLarga?.addEventListener?.("change", aoMudarLargura);
      } catch {
        mq = null;
        mqLarga = null;
      }
      // O cartão mudou de altura (um erro apareceu ou saiu, a fonte carregou, a outra tela): o
      // quadrado acompanha, para o cartão nunca sair dele.
      const cartao = dom.cartao.current;
      if (cartao && typeof ResizeObserver === "function") {
        ro = new ResizeObserver(() => {
          if (fase === "aberto") ajustarDisco(true);
        });
        ro.observe(cartao);
      }
      mov.repor();
      if (reduzido()) baseDom();
      else if (telaLarga()) entradaCurta();
      else entrada();
    },

    parar() {
      montado = false;
      cancelarTudo();
      mov.pausar();
      clearTimeout(ocioso);
      window.removeEventListener("resize", aoRedimensionar);
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
      try {
        mq?.removeEventListener?.("change", aoMudarPreferencia);
        mqLarga?.removeEventListener?.("change", aoMudarLargura);
      } catch {
        /* nada */
      }
      mq = null;
      mqLarga = null;
      ro?.disconnect();
      ro = null;
      const r = resolver;
      resolver = null;
      r?.(false);
    },

    assentar() {
      if (montado && tocandoEntrada()) assentarJa();
    },

    /** A tela filha trocou (o caminho mudou e o filho novo já montou). O foco vai para o título
     *  novo, a não ser que a pessoa já esteja num campo dentro do cartão. */
    trocou() {
      if (!montado) return;
      if (fase === "entrada") {
        // O cartão ainda não apareceu (a resposta do primeiro acesso chega cedo e troca Entrar por
        // Criar conta): a entrada continua; só o quadrado toma a medida do cartão novo e o
        // conteúdo novo entra no mesmo tempo que o antigo entraria.
        dimensionar();
        medirD();
        const corte = ENTRADA_ABRE_MS + Math.round(ABRE_MS * ABRE_CORTE);
        entrarConteudo(Math.max(0, corte - (performance.now() - inicioEntrada)));
        return;
      }
      if (tocandoEntrada()) assentarJa();
      else if (fase === "aberto") ajustarDisco(true);
      // Logo depois da entrada curta (tela larga), a troca é a do primeiro acesso (Entrar vira Criar
      // conta sozinho): como na entrada longa, o conteúdo novo entra em blocos e o foco não sai do
      // lugar, porque a pessoa não pediu a troca.
      if (curta && fase === "aberto" && performance.now() - inicioEntrada < JANELA_DO_PRIMEIRO_ACESSO_MS) {
        entrarConteudo(0);
        return;
      }
      const cartao = dom.cartao.current;
      const ativo = document.activeElement;
      if (cartao && ativo instanceof HTMLElement && ativo !== cartao && cartao.contains(ativo) && ativo.matches("input, textarea, select")) return;
      cartao?.querySelector("h1")?.focus({ preventScroll: true });
    },

    passagem,

    concluir() {
      if (!montado || !resolver) return;
      marcarFase("fim");
      const r = resolver;
      resolver = null;
      r(true);
    },

    /** O cursor inclina o quadrado de leve; parado 1,2 s (o normal enquanto a pessoa digita), ele volta. */
    moverPonteiro(ev) {
      if (ev.pointerType && ev.pointerType !== "mouse" && ev.pointerType !== "pen") return;
      // Em tela larga o quadrado não está na tela: não há o que inclinar.
      if (telaLarga()) return;
      const w = larguraJanela() / 2 || 1;
      const h = alturaJanela() / 2 || 1;
      mov.olhar(clamp((ev.clientX - w) / w, -1, 1), clamp((ev.clientY - h) / h, -1, 1));
      clearTimeout(ocioso);
      ocioso = setTimeout(() => mov.recentrar(), OCIOSO_MS);
    },

    sairPonteiro() {
      clearTimeout(ocioso);
      mov.recentrar();
    },

    /** Quem chega pelo teclado durante a entrada não espera: a tela assenta na hora. */
    focoEntrou() {
      if (tocandoEntrada()) assentarJa();
    },
  };
}

interface EstadoFim {
  voo: boolean;
  x: number;
  y: number;
}

interface PropsPalco {
  /** A tela dentro do cartão ("entrar", "criar"...). Quando muda, o quadrado acompanha o cartão novo
   *  e o foco vai para o `h1` novo. */
  tela?: string;
  children: ReactNode;
}

export function PalcoConta({ tela = "", children }: PropsPalco) {
  const voo = useVooSimbolo();
  const vooRef = useRef<ControleVoo>(voo);
  useEffect(() => {
    vooRef.current = voo;
  });

  const [email, definirEmail] = useState("");
  const [fim, setFim] = useState<EstadoFim | null>(null);

  const dom: DomPalco = {
    cena: useRef<HTMLElement>(null),
    disco: useRef<HTMLDivElement>(null),
    noite: useRef<HTMLDivElement>(null),
    marca: useRef<SVGSVGElement>(null),
    sombra: useRef<HTMLDivElement>(null),
    cartao: useRef<HTMLDivElement>(null),
    conteudo: useRef<HTMLDivElement>(null),
    veu: useRef<HTMLDivElement>(null),
    marcaCartao: useRef<SVGSVGElement>(null),
    funil: useRef<ControleFunil>(null),
  };
  const discoPos = useRef<HTMLDivElement>(null);
  const tremores = useRef(0);
  const telaEl = useRef<HTMLDivElement>(null);

  // A altura do cartão vai para a tela (`--altura-cartao`): em tela larga, a saída do funil vivo
  // (FunilVivo) tem a altura do cartão e acompanha o cartão quando ele muda (Entrar e Criar conta).
  useLayoutEffect(() => {
    const el = telaEl.current;
    const cartao = dom.sombra.current;
    if (!el || !cartao) return;
    const marcar = () => el.style.setProperty("--altura-cartao", `${Math.round(cartao.offsetHeight)}px`);
    marcar();
    if (typeof ResizeObserver !== "function") return;
    const observador = new ResizeObserver(marcar);
    observador.observe(cartao);
    return () => observador.disconnect();
    // `dom` é recriado a cada render, mas os refs dentro dele são estáveis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [mov] = useState(() => criarMovimentoDisco(() => discoPos.current, reduzido));
  const [motor] = useState(() =>
    criarMotor(dom, mov, (centro, opcoes) => {
      // No mesmo tique: o símbolo em trânsito (ou o carregando do palco) aparece no mesmo quadro
      // em que o `data-fase="fim"` esconde o quadrado.
      if (opcoes.voo) {
        vooRef.current.pousar({ ...centro, tamanho: TAMANHO_SIMBOLO }, "carregando", { metamorfose: true });
        vooRef.current.legenda(opcoes.legenda);
      }
      setFim({ voo: opcoes.voo, ...centro });
    }),
  );

  useLayoutEffect(() => {
    motor.iniciar();
    return () => motor.parar();
  }, [motor]);

  // O fim: marca a fase e resolve a passagem. Sem voo, o foco vai para o carregando do palco: o
  // cartão está inert, e o foco não fica perdido no body até a próxima página. Com voo, quem
  // assume é o VooSimbolo.
  useLayoutEffect(() => {
    if (!fim) return;
    motor.concluir();
    if (fim.voo) return;
    const carregando = document.querySelector<HTMLElement>("[data-palco-carregando]");
    if (!carregando) return;
    carregando.tabIndex = -1;
    carregando.focus({ preventScroll: true });
  }, [fim, motor]);

  // A troca de tela: a tela mudou, e o filho novo já montou. Na primeira montagem (e na
  // remontagem do StrictMode, com a mesma tela) não foca nada.
  const telaVista = useRef<string | null>(null);
  useEffect(() => {
    if (telaVista.current === null) {
      telaVista.current = tela;
      return;
    }
    if (telaVista.current === tela) return;
    telaVista.current = tela;
    motor.trocou();
  }, [tela, motor]);

  const tremer = useCallback(() => {
    if (reduzido()) return;
    // Marca no palco (o teste e o leitor de depuração veem que tremeu); a mola é do `mov`.
    tremores.current += 1;
    dom.cena.current?.setAttribute("data-tremor", String(tremores.current));
    mov.tremer();
    // `dom` é recriado a cada render, mas os refs dentro dele são estáveis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mov]);
  const assentar = useCallback(() => motor.assentar(), [motor]);
  const passagem = useCallback((opcoes: OpcoesPassagem) => motor.passagem(opcoes), [motor]);
  const controle = useMemo<ControlePalcoConta>(
    () => ({ email, definirEmail, tremer, assentar, passagem }),
    [email, tremer, assentar, passagem],
  );

  return (
    <Contexto.Provider value={controle}>
      {/* Tela larga: o funil vivo à esquerda e o palco, com o cartão na saída do funil, à direita. O
          palco continua sendo o `main`: toda a coreografia mede o centro dele, não o da janela. No
          documento o funil vem depois do palco, para o Tab chegar primeiro ao formulário; o CSS é
          que o põe à esquerda. */}
      <div ref={telaEl} className={s.tela}>
        <main
          ref={dom.cena}
          id={IDS_PALCO.cena}
          className={s.cena}
          data-identidade="via"
          data-testid="auth-palco"
          data-fase="inicio"
          onPointerMove={motor.moverPonteiro}
          onPointerLeave={motor.sairPonteiro}
        >
          <div className={s.palco}>
            {/* A assistente, dormindo, do tamanho da tela: o quadrado cinza de olho fechado. Por cima,
                apagados, o navy e o VIA do `carregando`, que só acendem no fim da passagem.
                Decoração: o leitor de tela não a vê. */}
            <div className={s.gigante} aria-hidden="true">
              <div ref={discoPos} className={s.discoPos}>
                <div ref={dom.disco} id={IDS_PALCO.disco} className={s.disco}>
                  <svg className={s.olho} viewBox="0 0 100 100" focusable="false">
                    <path d="M33 55Q50 67 67 55" />
                  </svg>
                  <div ref={dom.noite} className={s.noite} />
                  <svg ref={dom.marca} className={s.marca} viewBox="0 0 100 100" focusable="false" data-testid="palco-marca">
                    <ViaDoKit />
                  </svg>
                </div>
              </div>
            </div>

            <div ref={dom.sombra} className={s.sombra}>
              <div ref={dom.cartao} id={IDS_PALCO.cartao} className={s.cartao} onFocus={motor.focoEntrou}>
                {/* O invólucro do conteúdo: a passagem apaga a tela inteira de uma vez. */}
                <div ref={dom.conteudo} className={s.conteudo}>
                  {children}
                </div>
                <div ref={dom.veu} className={s.veu} aria-hidden="true" />
                {/* O VIA do `carregando`, apagado: em tela larga o cartão encolhe até o símbolo e ele acende. */}
                <svg
                  ref={dom.marcaCartao}
                  className={s.marcaCartao}
                  viewBox="0 0 100 100"
                  aria-hidden="true"
                  focusable="false"
                  data-testid="palco-marca-cartao"
                >
                  <ViaDoKit />
                </svg>
              </div>
            </div>
          </div>
        </main>
        <FunilVivo ref={dom.funil} />
      </div>
      {fim && !fim.voo ? (
        <Simbolo
          estado="carregando"
          tamanho={TAMANHO_SIMBOLO}
          className={cx(s.carregando)}
          data-palco-carregando=""
          data-testid="auth-carregando-simbolo"
          style={{ left: fim.x, top: fim.y }}
        />
      ) : null}
    </Contexto.Provider>
  );
}
