import {
  type CSSProperties,
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { Pause, Play } from "lucide-react";

import { type Classes } from "@/components/via/cx";

import estilos from "./FunilVivo.module.css";
import {
  criarFluxo,
  desenhoDoFunil,
  ETAPAS,
  type Fluxo,
  GEOMETRIA_PADRAO,
  type Geometria,
  inicioDasEtapas,
  meiaAltura,
  MAIS_DO_CARTAO,
  PASSO_MAXIMO,
  RISCOS,
  silhueta,
  SOB_O_CARTAO,
} from "./fluxoDoFunil";

const s = estilos as Classes<
  | "funil" | "forma" | "sombra" | "moldura" | "contorno" | "topo" | "frase" | "linha" | "trilho" | "fluxo" | "divisa" | "pessoa" | "disco" | "busto" | "aro" | "anel"
  | "etapa" | "entrada" | "saida" | "placar" | "placarRotulo" | "placarValor" | "mais" | "pausa"
>;

/**
 * O funil vivo das telas de conta. Em tela larga, a metade esquerda é um funil navy deitado, de uma
 * forma só: começa com a altura da tela (a boca, com a frase), segue reta um trecho e afina em curva
 * até o cartão de login (PalcoConta), que fica na saída e cobre a ponta. A altura da saída
 * acompanha a do cartão (`--altura-cartao`, gravada pelo PalcoConta), também no Criar conta.
 *
 * Cada conversa é uma pessoa (a silhueta de um contato sem foto): entra pela boca,
 * atravessa as quatro etapas estreitando junto com a forma, e nem toda passa de etapa. A que chega
 * ao cartão vira ganho, no placar da saída. As conversas atendidas ficam no placar da boca.
 *
 * Só decoração: a forma, o fluxo, as etapas e os placares são `aria-hidden`; a frase é texto de
 * verdade, e os números são fictícios. Em tela estreita nada disso é montado: nada roda escondido.
 *
 * O movimento tem fim e tem pausa: o fluxo anda `TEMPO_DE_CENA` segundos, desacelera e sossega (os
 * placares não sobem para sempre numa aba esquecida), e o botão do canto pausa e continua. Com
 * movimento reduzido o fluxo fica parado, já cheio, e o botão não aparece; se a pessoa pede menos
 * movimento com a tela aberta, ele para na hora.
 *
 * A regra do fluxo e a forma ficam em `fluxoDoFunil.ts`; as medidas vêm da tela. As pessoas andam
 * fora do React: um `requestAnimationFrame` escreve direto em cada uma a posição e o estado (o React
 * nunca muda as props delas, então não desfaz o que foi escrito). O React só redesenha quando um
 * placar ou uma medida muda.
 *
 * Na saída do login (a passagem do PalcoConta), o funil fecha para a direita, para dentro do cartão:
 * `fechar` (pelo `ref`) encolhe a forma em volta da borda do cartão, leva as pessoas junto e apaga os
 * textos.
 */

/** O que o PalcoConta pede ao funil (pelo `ref`). Em tela estreita o funil não monta e o `ref` fica nulo. */
export interface ControleFunil {
  /**
   * Fecha o funil para dentro do cartão em `ms`. Resolve quando ele terminou de fechar (ou quando o
   * funil desmonta no meio); chamado de novo enquanto fecha, devolve a mesma promessa.
   */
  fechar(ms: number): Promise<void>;
}

/** A largura em que o funil aparece. É a mesma do CSS (aqui e no `.tela` do PalcoConta). */
export const TELA_LARGA = "(min-width: 1024px)";
export const MENOS_MOVIMENTO = "(prefers-reduced-motion: reduce)";

/** Uma media query que o React acompanha (`useSyncExternalStore`): muda, e o funil redesenha. */
function consultaViva(texto: string) {
  const consultar = () => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
    try {
      return window.matchMedia(texto);
    } catch {
      return null;
    }
  };
  return {
    assinar(avisar: () => void) {
      const mq = consultar();
      if (!mq) return () => {};
      // O Safari antes do 14 só conhece o addListener.
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", avisar);
        return () => mq.removeEventListener("change", avisar);
      }
      mq.addListener?.(avisar);
      return () => mq.removeListener?.(avisar);
    },
    ler: () => !!consultar()?.matches,
    noServidor: () => false,
  };
}

const largura = consultaViva(TELA_LARGA);
const movimento = consultaViva(MENOS_MOVIMENTO);

export const PLACAR_INICIAL = 48300;
export const ATENDIDAS_INICIAL = 1284;
/** Quantos segundos o fluxo anda por vez. Depois ele sossega sozinho; o botão do canto continua. */
export const TEMPO_DE_CENA = 60;
/** Os últimos segundos da cena: o fluxo desacelera até parar. */
const FREADA = 2;
/** A altura do cartão até ela ser lida (e nos testes, sem layout). */
const CARTAO_PADRAO = 516;
/**
 * Antes da primeira pintura o fluxo já andou o tempo de uma conversa atravessar o funil inteiro (e
 * mais um pouco): o funil não abre vazio, nem com a saída ainda esperando a primeira.
 */
const aquecimento = (g: Geometria) => Math.min(900, Math.ceil((g.comprimento / 40 + 6) / PASSO_MAXIMO));

const reais = (v: number) => `R$ ${v.toLocaleString("pt-BR")}`;
/**
 * Uma frase em duas linhas: conta o caminho que o funil desenha (o contato entra pela boca e a venda
 * sai no cartão). Linhas curtas: a largura da frase define o trecho reto do funil.
 */
const FRASE = ["Do contato", "à venda."] as const;

/** O raio de cada avatar, em px. */
export const RAIO = 15;

/**
 * As pessoas do funil: silhuetas de contato sem foto, como na agenda do celular. O busto é de uma
 * cor só (branco, ou navy sobre o ciano), e o que muda de uma pessoa para outra é o contorno do
 * cabelo: curto, preso ou sem. Fictícias, uma por lugar e sempre a mesma.
 */
const PENTEADOS = ["curto", "sem", "preso", "sem", "curto"] as const;
export const PESSOAS = Array.from({ length: RISCOS }, (_, i) => ({ penteado: PENTEADOS[(i * 3 + 1) % PENTEADOS.length] }));

/** Um avatar: o disco (a cor vem da etapa, no CSS) e o busto, recortado no círculo. */
function Pessoa({ penteado, recorte }: (typeof PESSOAS)[number] & { recorte: string }) {
  return (
    <>
      <circle className={s.disco} r={RAIO} />
      <g className={s.busto} clipPath={`url(#${recorte})`} transform={`scale(${RAIO / 13})`}>
        <path d="M-11.5 14C-11.5 6.6 -5.9 4 0 4C5.9 4 11.5 6.6 11.5 14Z" />
        <circle cy={-2.4} r={5} />
        {penteado === "curto" ? <path d="M-5.3 -2.9C-5.6 -8.9 5.6 -8.9 5.3 -2.9C4.2 -5 -4.2 -5 -5.3 -2.9Z" /> : null}
        {penteado === "preso" ? <circle cy={-8.8} r={2.6} /> : null}
      </g>
      <circle className={s.aro} r={RAIO} />
    </>
  );
}

/**
 * A forma na tela: a largura e a altura dela, a meia altura da saída, o recuo do texto, onde acaba o
 * placar da boca, onde fica o placar do ganho e onde aparece o "+ R$".
 */
interface Forma {
  w: number;
  h: number;
  meiaSaida: number;
  respiro: number;
  fimDaEntrada: number;
  topoDaSaida: number;
  baseDoMais: number;
}
const FORMA_PADRAO: Forma = {
  w: GEOMETRIA_PADRAO.comprimento + SOB_O_CARTAO,
  h: 868,
  meiaSaida: CARTAO_PADRAO / 2 - 32,
  respiro: 56,
  fimDaEntrada: 0,
  topoDaSaida: 560,
  baseDoMais: 540,
};
/** O botão de pausar fica no fim do trecho reto da boca, mas nunca em cima do placar da boca. */
const PAUSA_ANTES_DO_FIM_DO_RETO = 56;
const PAUSA_DEPOIS_DO_PLACAR = 20;
/** Perto da ponta, a pessoa vai sumindo: sem o cartão na frente (na entrada e na saída do palco), ninguém some numa reta. */
const SOME_NA_PONTA = 36;

type Cena = { fluxo: Fluxo; pintar: (t: number) => void; relogio: number };

/**
 * O fechamento: `k` é a largura que sobra da forma (1 aberta, 0 fechada) e `ky`, a altura (a boca
 * desce até a altura da saída, para a forma sumir dentro do cartão e não numa faixa mais alta que
 * ele). A forma e a posição de cada pessoa encolhem em volta da borda do cartão.
 */
interface Fechamento {
  k: number;
  ky: number;
  fechando: boolean;
  promessa: Promise<void> | null;
  resolver: (() => void) | null;
  quadro: number;
}
/** No último terço do fechamento as pessoas somem; até lá, só diminuem um pouco. */
const SOMEM_NO_FIM = 0.35;
const MENOR_NO_FIM = 0.5;

/** A curva do fechamento: devagar no começo e no fim (a mesma ideia do `CURVA_FECHA` do palco). */
const suaveNasPontas = (p: number) => (p < 0 ? 0 : p > 1 ? 1 : p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

const mesma = <T extends object>(a: T, b: T) => (Object.keys(a) as (keyof T)[]).every((k) => a[k] === b[k]);

/** O funil só existe em tela larga: em tela estreita não monta, e o fluxo não roda escondido. */
export const FunilVivo = forwardRef<ControleFunil>(function FunilVivo(_props, ref) {
  const larga = useSyncExternalStore(largura.assinar, largura.ler, largura.noServidor);
  return larga ? <Funil ref={ref} /> : null;
});

const Funil = forwardRef<ControleFunil>(function Funil(_props, ref) {
  const reduzido = useSyncExternalStore(movimento.assinar, movimento.ler, movimento.noServidor);
  const [ligado, setLigado] = useState(true);
  const andando = ligado && !reduzido;
  const [placar, setPlacar] = useState({ ganho: PLACAR_INICIAL, atendidas: ATENDIDAS_INICIAL, ultimo: 0, vez: 0 });
  const [geo, setGeo] = useState<Geometria>(GEOMETRIA_PADRAO);
  const [forma, setForma] = useState<Forma>(FORMA_PADRAO);
  /** As medidas que o laço usa (o estado `geo` é só para o React desenhar a forma e as divisas). */
  const geoRef = useRef(geo);
  const formaRef = useRef(forma);
  const funil = useRef<HTMLElement>(null);
  const formaSvg = useRef<SVGSVGElement>(null);
  const topo = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLDivElement>(null);
  const saida = useRef<HTMLDivElement>(null);
  const grupo = useRef<SVGGElement>(null);
  const anel = useRef<SVGCircleElement>(null);
  /** A cena: o fluxo, quem o desenha e o relógio dela (os segundos andados, sem contar as pausas). */
  const cena = useRef<Cena | null>(null);
  const fechamento = useRef<Fechamento>({ k: 1, ky: 1, fechando: false, promessa: null, resolver: null, quadro: 0 });
  const id = useId().replace(/:/g, "");

  // Antes da primeira pintura da tela: mede a forma, e o fluxo já andou um tanto e está desenhado
  // (o funil não abre vazio nem pisca). Depois, a cada mudança de tamanho (da janela, da frase ou do
  // cartão), mede de novo.
  useLayoutEffect(() => {
    /** As medidas, a partir da tela (a conta é do `desenhoDoFunil`). Sem layout (nos testes), `null`. */
    const medir = (): { g: Geometria; f: Forma } | null => {
      const el = funil.current;
      const caixa = el?.getBoundingClientRect();
      if (!el || !caixa || caixa.width === 0 || caixa.height === 0) return null;
      const w = Math.round(caixa.width);
      const h = Math.round(caixa.height);
      const t = topo.current;
      const linhas = Array.from(t?.querySelectorAll<HTMLElement>("[data-linha]") ?? []);
      const e = entrada.current?.getBoundingClientRect();
      const sd = saida.current?.getBoundingClientRect();
      const d = desenhoDoFunil({
        w,
        h,
        // A altura do cartão: o PalcoConta grava no estilo da tela (o pai do funil), o mesmo
        // elemento que o MutationObserver lá embaixo acompanha.
        cartao: parseFloat(el.parentElement?.style.getPropertyValue("--altura-cartao") ?? "") || CARTAO_PADRAO,
        fimDaFrase: (t?.getBoundingClientRect().bottom ?? caixa.top) - caixa.top,
        direitaDaFrase: Math.max(0, ...linhas.map((l) => l.getBoundingClientRect().right - caixa.left)),
        inicioDaEntrada: e && e.height > 0 ? e.top - caixa.top : h - 24,
        larguraSaida: sd && sd.width > 0 ? sd.width : 200,
        alturaSaida: sd && sd.height > 0 ? sd.height : 70,
      });
      const respiro = Math.round((linhas[0]?.getBoundingClientRect().left ?? caixa.left + 56) - caixa.left);
      const fimDaEntrada = e && e.width > 0 ? Math.round(e.right - caixa.left) : 0;
      return { g: d.g, f: { w, h, meiaSaida: d.meiaSaida, respiro, fimDaEntrada, topoDaSaida: d.topoDaSaida, baseDoMais: d.baseDoMais } };
    };
    const aplicar = (m: { g: Geometria; f: Forma }) => {
      let mudou = false;
      if (!mesma(m.g, geoRef.current)) {
        geoRef.current = m.g;
        setGeo(m.g);
        mudou = true;
      }
      if (!mesma(m.f, formaRef.current)) {
        formaRef.current = m.f;
        setForma(m.f);
      }
      return mudou;
    };
    const primeira = medir();
    if (primeira) aplicar(primeira);

    const pessoas = Array.from(grupo.current?.children ?? []) as SVGElement[];
    const fluxo = criarFluxo();
    for (let i = aquecimento(geoRef.current); i > 0; i--) fluxo.avancar(PASSO_MAXIMO, geoRef.current);

    // O estado de cada pessoa vai no `data-estado` (o CSS dá a cor); só escreve o que mudou. Quem não
    // passou de etapa encolhe e some.
    const pintar = (t: number) => {
      const g = geoRef.current;
      const { k, ky, fechando } = fechamento.current;
      // Fechando, todo mundo diminui um pouco e, no último terço, some.
      const some = fechando ? Math.min(1, k / SOMEM_NO_FIM) : 1;
      const menor = fechando ? MENOR_NO_FIM + (1 - MENOR_NO_FIM) * k : 1;
      fluxo.riscos.forEach((r, i) => {
        const el = pessoas[i];
        if (!el) return;
        const estado = !r.vivo ? "fora" : r.caindo ? "caindo" : String(r.etapa);
        if (el.getAttribute("data-estado") !== estado) {
          el.setAttribute("data-estado", estado);
          el.style.opacity = "";
        }
        if (!r.vivo) return;
        // Fechando, a posição encolhe com a forma, em volta da borda do cartão e da linha do meio.
        const px = g.comprimento - (g.comprimento - r.s * g.comprimento) * k;
        const x = px.toFixed(1);
        const y = (fluxo.yDe(r, t, g) * ky).toFixed(1);
        const escala = (r.caindo ? 0.6 + r.a * 0.4 : 1) * menor;
        el.setAttribute("transform", escala === 1 ? `translate(${x} ${y})` : `translate(${x} ${y}) scale(${escala.toFixed(2)})`);
        const naPonta = px > g.comprimento - SOME_NA_PONTA ? Math.max(0, (g.comprimento - px) / SOME_NA_PONTA) : 1;
        const opacidade = (r.caindo ? r.a * 0.6 : naPonta) * some;
        if (opacidade < 1) el.style.opacity = opacidade.toFixed(2);
        else if (el.style.opacity) el.style.opacity = "";
      });
    };

    pintar(0);
    cena.current = { fluxo, pintar, relogio: 0 };

    // Mede e redesenha no mesmo quadro: sem um quadro com a forma ou a ponta do tamanho antigo.
    let vivo = true;
    const remedir = () => {
      if (!vivo) return;
      const m = medir();
      if (!m) return;
      flushSync(() => {
        if (aplicar(m)) cena.current?.pintar(cena.current.relogio);
      });
    };
    let tamanho: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      tamanho = new ResizeObserver(remedir);
      const linhas = Array.from(topo.current?.querySelectorAll("[data-linha]") ?? []);
      for (const el of [funil.current, topo.current, entrada.current, saida.current, ...linhas]) if (el) tamanho.observe(el);
    }
    // A fonte da frase pode chegar depois: a frase muda de largura, e o trecho reto também.
    document.fonts?.ready.then(remedir).catch(() => {});
    // A altura do cartão chega pelo `--altura-cartao` no estilo da tela (PalcoConta).
    let cartao: MutationObserver | null = null;
    const tela = funil.current?.parentElement;
    if (tela && typeof MutationObserver === "function") {
      cartao = new MutationObserver(remedir);
      cartao.observe(tela, { attributes: true, attributeFilter: ["style"] });
    }
    return () => {
      vivo = false;
      tamanho?.disconnect();
      cartao?.disconnect();
      cena.current = null;
    };
  }, []);

  // O laço: anda enquanto a cena está ligada. Continuar retoma os riscos de onde pararam e dá à
  // cena mais um tempo inteiro (`andado` recomeça do zero).
  useEffect(() => {
    const c = cena.current;
    if (!andando || !c || typeof requestAnimationFrame !== "function") return;

    let antes = performance.now();
    let andado = 0;
    let quadro = 0;
    const laco = (agora: number) => {
      // O funil já fechou (a saída do login): não há mais o que andar.
      if (fechamento.current.fechando && fechamento.current.k <= 0) return;
      // Aba que voltou ou quadro travado: nunca dá um salto maior que 50 ms.
      const dt = Math.max(0, Math.min(PASSO_MAXIMO, (agora - antes) / 1000));
      antes = agora;
      andado += dt;
      // Nos últimos segundos da cena o passo encolhe até zero: o fluxo desacelera e para.
      const passo = dt * Math.max(0, Math.min(1, (TEMPO_DE_CENA - andado) / FREADA));
      c.relogio += passo;
      const { nasceu, ganhos } = c.fluxo.avancar(passo, geoRef.current, !fechamento.current.fechando);
      c.pintar(c.relogio);
      // Fechando, quem chega ao cartão só entra nele: os placares e o anel já saíram.
      if (fechamento.current.fechando) {
        quadro = requestAnimationFrame(laco);
        return;
      }
      if (ganhos.length > 0) {
        // O risco que chegou ao cartão acende um anel na saída do funil.
        anel.current?.animate?.(
          [{ transform: "scale(1)", opacity: 0.9 }, { transform: "scale(5)", opacity: 0 }],
          { duration: 900, easing: "ease-out" },
        );
      }
      if (nasceu || ganhos.length > 0) {
        const soma = ganhos.reduce((a, b) => a + b, 0);
        setPlacar((p) => ({
          ganho: p.ganho + soma,
          atendidas: p.atendidas + (nasceu ? 1 : 0),
          ultimo: soma > 0 ? soma : p.ultimo,
          vez: soma > 0 ? p.vez + 1 : p.vez,
        }));
      }
      if (andado >= TEMPO_DE_CENA) {
        setLigado(false);
        return;
      }
      quadro = requestAnimationFrame(laco);
    };
    quadro = requestAnimationFrame(laco);
    return () => cancelAnimationFrame(quadro);
  }, [andando]);

  // O fechamento, na saída do login: tem o laço dele (o fluxo pode estar parado ou pausado), que
  // encolhe a forma e repinta as pessoas a cada quadro. Desmontar no meio solta quem espera.
  useImperativeHandle(
    ref,
    () => ({
      fechar(ms: number) {
        const f = fechamento.current;
        if (f.promessa) return f.promessa;
        f.promessa = new Promise<void>((resolve) => {
          f.resolver = resolve;
        });
        const el = funil.current;
        const c = cena.current;
        const terminar = () => {
          el?.setAttribute("data-fechado", "");
          const r = f.resolver;
          f.resolver = null;
          r?.();
        };
        f.fechando = true;
        // Os textos saem pelo CSS (`data-fechando`), e o botão de pausar sai do Tab. Só o botão, e não
        // o funil todo com `inert`: isso mandaria redesenhar a forma inteira (o halo e a sombra
        // borrados) bem no primeiro quadro do movimento.
        el?.setAttribute("data-fechando", "");
        const pausa = el?.querySelector("button");
        if (pausa) pausa.disabled = true;
        const svg = formaSvg.current;
        // A forma encolhe em volta da borda do cartão; a boca desce até a altura da saída.
        if (svg) svg.style.transformOrigin = `${geoRef.current.comprimento}px 50%`;
        const alturaNoFim = Math.min(1, (2 * formaRef.current.meiaSaida) / Math.max(1, formaRef.current.h));
        const pintarEm = (p: number) => {
          f.k = 1 - suaveNasPontas(p);
          f.ky = 1 - (1 - alturaNoFim) * (1 - f.k);
          if (svg) svg.style.transform = `scale(${f.k.toFixed(4)}, ${f.ky.toFixed(4)})`;
          c?.pintar(c.relogio);
        };
        if (!el || !c || typeof requestAnimationFrame !== "function") {
          pintarEm(1);
          terminar();
          return f.promessa;
        }
        // O relógio começa no segundo quadro: o primeiro é o que apaga os textos (camadas novas, um
        // quadro mais pesado), e o movimento não perde o começo por causa dele.
        let quadros = 0;
        let inicio = 0;
        const passo = (agora: number) => {
          quadros += 1;
          if (quadros === 2) inicio = agora;
          const p = quadros < 2 ? 0 : Math.max(0, Math.min(1, (agora - inicio) / Math.max(1, ms)));
          pintarEm(p);
          if (p < 1) f.quadro = requestAnimationFrame(passo);
          else terminar();
        };
        f.quadro = requestAnimationFrame(passo);
        return f.promessa;
      },
    }),
    [],
  );
  useEffect(() => {
    const f = fechamento.current;
    return () => {
      cancelAnimationFrame(f.quadro);
      const r = f.resolver;
      f.resolver = null;
      r?.();
    };
  }, []);

  const linha = forma.h / 2;
  const desenho = silhueta(forma.w, forma.h, geo.plano, geo.comprimento, forma.meiaSaida);
  const inicios = inicioDasEtapas(geo);

  return (
    <aside ref={funil} className={s.funil} data-testid="auth-funil">
      {/* A forma do funil: um halo que acompanha o contorno e esquenta para o ciano na saída, o navy
          que clareia no sentido do cartão e o brilho ciano onde fica o cartão. Desenhada uma vez só,
          numa camada dela (as pessoas andam em outra). */}
      <svg ref={formaSvg} className={s.forma} viewBox={`0 0 ${forma.w} ${forma.h}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <filter id={`${id}-halo`} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="34" />
          </filter>
          <filter id={`${id}-sombra`} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="30" />
          </filter>
          <linearGradient id={`${id}-tom-halo`} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={forma.w} y2={0}>
            <stop offset="0" stopColor="#2a5a92" stopOpacity="0.55" />
            <stop offset="0.6" stopColor="#2f6eb0" stopOpacity="0.6" />
            <stop offset="1" stopColor="#0bc8d5" stopOpacity="0.55" />
          </linearGradient>
          <linearGradient id={`${id}-corpo`} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={geo.comprimento} y2={0}>
            <stop offset="0" stopColor="#081a33" />
            <stop offset="0.55" stopColor="#0a1f3b" />
            <stop offset="1" stopColor="#0d2a4d" />
          </linearGradient>
          <radialGradient id={`${id}-clarao`} gradientUnits="userSpaceOnUse" cx={geo.comprimento + 212} cy={linha} r={Math.max(260, forma.meiaSaida * 2.2)}>
            <stop offset="0" stopColor="rgba(11, 200, 213, 0.2)" />
            <stop offset="1" stopColor="rgba(11, 200, 213, 0)" />
          </radialGradient>
          <radialGradient id={`${id}-brilho`} gradientUnits="userSpaceOnUse" cx={geo.comprimento} cy={linha} r={Math.max(160, forma.meiaSaida * 1.6)}>
            <stop offset="0" stopColor="rgba(11, 200, 213, 0.28)" />
            <stop offset="1" stopColor="rgba(11, 200, 213, 0)" />
          </radialGradient>
        </defs>
        {/* O clarão atrás do cartão (acompanha o cartão em qualquer largura), a sombra da forma (22 px
            abaixo dela), o halo, a moldura (por fora, a mesma do cartão), o navy, o brilho e o
            contorno. A sombra é desenhada aqui dentro, uma vez: um `filter: drop-shadow` no CSS seria
            refeito a cada quadro do fluxo, que anda por cima. O borrado de 30 (e não os 15 que o
            `drop-shadow(0 22px 30px)` de antes daria) foi o que ficou igual à tela de antes, medida
            inteira: aquela sombra era de tudo o que o SVG desenha, o halo borrado inclusive. */}
        <circle cx={geo.comprimento + 212} cy={linha} r={Math.max(260, forma.meiaSaida * 2.2)} fill={`url(#${id}-clarao)`} />
        <path className={s.sombra} d={desenho} transform="translate(0 22)" filter={`url(#${id}-sombra)`} />
        <path d={desenho} fill={`url(#${id}-tom-halo)`} filter={`url(#${id}-halo)`} />
        <path className={s.moldura} d={desenho} />
        {[`url(#${id}-corpo)`, `url(#${id}-brilho)`].map((fill) => (
          <path key={fill} d={desenho} style={{ fill }} />
        ))}
        <path className={s.contorno} d={desenho} />
      </svg>

      <div ref={topo} className={s.topo}>
        <p className={s.frase}>
          {FRASE.map((texto, i) => (
            <span key={texto} className={s.linha} data-linha="" data-fecho={i === FRASE.length - 1 || undefined}>
              {texto}{" "}
            </span>
          ))}
        </p>
      </div>

      <div className={s.trilho} style={{ top: linha - geo.hEntrada, width: geo.comprimento, height: geo.hEntrada * 2 }} aria-hidden="true">
        <svg className={s.fluxo} viewBox={`0 ${-geo.hEntrada} ${geo.comprimento} ${geo.hEntrada * 2}`} preserveAspectRatio="none" focusable="false">
          <defs>
            {/* O recorte vale nas coordenadas do desenho da pessoa (raio 13, antes da escala). */}
            <clipPath id={`${id}-avatar`}>
              <circle r={12} />
            </clipPath>
          </defs>
          {/* As divisas entre as etapas: um traço fino, da altura do fluxo naquele ponto. */}
          {inicios.slice(1).map((x) => {
            const h = meiaAltura(x, geo) - 6;
            return <line key={x} className={s.divisa} x1={x} x2={x} y1={-h} y2={h} />;
          })}
          <g ref={grupo}>
            {PESSOAS.map((pessoa, i) => (
              <g key={i} className={s.pessoa} data-estado="fora">
                <Pessoa {...pessoa} recorte={`${id}-avatar`} />
              </g>
            ))}
          </g>
          <circle ref={anel} className={s.anel} cx={geo.comprimento - 6} cy={0} r={6} />
        </svg>
      </div>

      {/* Os nomes das etapas, embaixo do fluxo, cada um no começo da sua etapa: sobem junto com o
          afinar. A última (Ganho) não tem nome: o placar do ganho, ali embaixo, é o nome dela. */}
      {ETAPAS.slice(0, 3).map((nome, i) => (
        <span
          key={nome}
          className={s.etapa}
          aria-hidden="true"
          style={{ left: inicios[i] + (i === 0 ? forma.respiro : 14), top: linha + meiaAltura(inicios[i] + 20, geo) + 14 } as CSSProperties}
        >
          {nome}
        </span>
      ))}

      <div ref={entrada} className={s.entrada} aria-hidden="true">
        <div className={s.placar}>
          <span className={s.placarRotulo}>Conversas atendidas pela IA</span>
          <span className={s.placarValor}>{placar.atendidas.toLocaleString("pt-BR")}</span>
        </div>
      </div>

      {/* O ganho, na saída: embaixo do fluxo, encostado no cartão, na linha dos nomes das etapas
          (é o nome da última). */}
      <div ref={saida} className={s.saida} style={{ right: SOB_O_CARTAO + 24, top: forma.topoDaSaida }} aria-hidden="true">
        <div className={s.placar}>
          <span className={s.placarRotulo}>Ganho neste mês</span>
          <span className={s.placarValor} data-fecho="">{reais(placar.ganho)}</span>
        </div>
      </div>

      {/* Cada ganho aparece em cima da saída do fluxo, onde a pessoa acabou de chegar ao cartão, e
          some. A `key` faz a animação começar de novo a cada ganho. */}
      {placar.vez > 0 ? (
        <span key={placar.vez} className={s.mais} style={{ right: SOB_O_CARTAO + MAIS_DO_CARTAO, bottom: forma.baseDoMais }} aria-hidden="true">
          + {reais(placar.ultimo)}
        </span>
      ) : null}

      {/* Quem pediu menos movimento ao sistema já vê o fluxo parado: não há o que pausar. */}
      {reduzido ? null : (
        <button
          type="button"
          className={s.pausa}
          style={{ left: Math.max(geo.plano - PAUSA_ANTES_DO_FIM_DO_RETO, forma.fimDaEntrada + PAUSA_DEPOIS_DO_PLACAR) }}
          aria-label={andando ? "Pausar animação" : "Continuar animação"}
          onClick={() => setLigado((l) => !l)}
        >
          {andando ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        </button>
      )}
    </aside>
  );
});
