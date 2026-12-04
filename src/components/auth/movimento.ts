/**
 * As contas e o laço do símbolo gigante do palco "Presença", sem React: o lado do quadrado
 * arredondado, os recortes do cartão (o balão) e a leve inclinação com o tremor.
 */

/** O cartão fica sempre a pelo menos esta distância da borda do quadrado (48 px de cada lado). */
export const FOLGA_DISCO = 96;

/** O raio do quadrado do símbolo: 30% do lado (o mesmo `border-radius: 30%` do `Simbolo`). */
export const RAIO_QUADRADO = 0.3;

/**
 * Os quatro raios do cartão, em px, na ordem do CSS (cima à esquerda, cima à direita, baixo à
 * direita, baixo à esquerda). O cartão é o balão de fala: três cantos de painel e o de baixo à
 * esquerda apertado. Quem manda é o CSS (`--via-r-painel` e `--via-r-mini`); isto é só o
 * de partida, quando não há o que medir.
 */
export type RaiosBalao = readonly [number, number, number, number];
export const RAIOS_CARTAO: RaiosBalao = [28, 28, 28, 8];

/** Os raios que o CSS deu ao cartão (o `border-radius` calculado); sem medida, `RAIOS_CARTAO`. */
export function raiosDoCartao(el: Element | null | undefined): RaiosBalao {
  if (!el || typeof getComputedStyle !== "function") return RAIOS_CARTAO;
  const c = getComputedStyle(el);
  const ler = (v: string, padrao: number) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : padrao;
  };
  return [
    ler(c.borderTopLeftRadius, RAIOS_CARTAO[0]),
    ler(c.borderTopRightRadius, RAIOS_CARTAO[1]),
    ler(c.borderBottomRightRadius, RAIOS_CARTAO[2]),
    ler(c.borderBottomLeftRadius, RAIOS_CARTAO[3]),
  ];
}

const px = (v: number) => `${Math.max(0, v).toFixed(1)}px`;

/** Um recorte com a forma do balão: o retângulo `inset` com os quatro raios dados. */
export function insetBalao(t: number, r: number, b: number, l: number, raios: RaiosBalao): string {
  return `inset(${px(t)} ${px(r)} ${px(b)} ${px(l)} round ${raios.map(px).join(" ")})`;
}

/** O cartão aberto: o recorte do tamanho dele, com os raios dele. */
export function clipCheio(raios: RaiosBalao = RAIOS_CARTAO): string {
  return insetBalao(0, 0, 0, 0, raios);
}

/** Abaixo disto é celular: o quadrado passa da largura e sai pelas bordas. */
const LARGURA_CELULAR = 600;

/** A janela de referência do lado do quadrado (no celular, a altura só cresce enquanto a largura não muda). */
export interface RefsDisco {
  larguraRef: number;
  alturaRef: number;
}

/**
 * O menor lado do quadrado arredondado (raio 30%) que guarda o cartão inteiro, centrado, com a
 * folga em volta: o cartão cabe no quadrado sem os cantos e o canto do cartão fica dentro do
 * arco do canto do quadrado. Procura por bisseção (a condição só melhora com o lado).
 */
export function ladoMinimoQuadrado(cartao: { largura: number; altura: number }, folga = FOLGA_DISCO / 2): number {
  const a = Math.max(0, cartao.largura) / 2;
  const b = Math.max(0, cartao.altura) / 2;
  const cabe = (L: number) => {
    const meio = L / 2;
    if (a > meio - folga || b > meio - folga) return false;
    const c = meio - RAIO_QUADRADO * L; // o centro do arco do canto
    if (a <= c || b <= c) return true;
    return Math.hypot(a - c, b - c) <= RAIO_QUADRADO * L - folga;
  };
  let lo = 2 * Math.max(a, b) + 2 * folga;
  if (cabe(lo)) return Math.ceil(lo);
  let hi = lo * 2;
  while (!cabe(hi)) hi *= 2;
  for (let i = 0; i < 40; i += 1) {
    const m = (lo + hi) / 2;
    if (cabe(m)) hi = m;
    else lo = m;
  }
  return Math.ceil(hi);
}

/**
 * O lado do quadrado: 86% da altura (92% no celular), mas nunca menor que o mínimo que guarda o
 * cartão inteiro com a folga (`ladoMinimoQuadrado`); se precisar, o quadrado passa da janela por
 * cima e por baixo. No celular, a altura de referência só cresce enquanto a largura não muda: o
 * teclado aberto não encolhe o quadrado. Devolve as refs novas junto, para a próxima medida.
 */
export function ladoDoDisco(
  janela: { largura: number; altura: number },
  cartao: { largura: number; altura: number },
  antes: RefsDisco,
): RefsDisco & { lado: number } {
  const w = janela.largura;
  const h = janela.altura;
  const cel = w < LARGURA_CELULAR;
  const mesmaLargura = w === antes.larguraRef;
  const larguraRef = w;
  const alturaRef = mesmaLargura && cel ? Math.max(antes.alturaRef, h) : h;
  const base = cel ? Math.min(0.92 * alturaRef, 2 * w) : Math.min(0.86 * alturaRef, 960, 1.5 * w);
  const minimo = ladoMinimoQuadrado(cartao);
  const teto = cel ? 2 * w : 1.5 * w;
  return { larguraRef, alturaRef, lado: Math.round(Math.min(Math.max(base, minimo), teto)) };
}

/**
 * O olho fechado do símbolo, em frações do lado do quadrado: o traço `M33 55Q50 67 67 55` (de
 * espessura 9 no viewBox 100) cabe neste retângulo. O cartão nasce dele e volta para ele.
 */
export const OLHO = { esquerda: 0.285, direita: 0.715, cima: 0.505, baixo: 0.655 } as const;

/**
 * O balão pequeno, em coordenadas do cartão, do tamanho do olho do quadrado de lado `lado` (com o
 * centro do quadrado no centro do cartão): os cantos são de pílula, menos o de baixo à esquerda,
 * que continua apertado como o do cartão.
 */
export function clipOlho(cartao: { width: number; height: number }, lado: number, raios: RaiosBalao = RAIOS_CARTAO): string {
  const x0 = cartao.width / 2 - lado / 2;
  const y0 = cartao.height / 2 - lado / 2;
  const t = y0 + OLHO.cima * lado;
  const b = cartao.height - (y0 + OLHO.baixo * lado);
  const l = x0 + OLHO.esquerda * lado;
  const r = cartao.width - (x0 + OLHO.direita * lado);
  const h = ((OLHO.baixo - OLHO.cima) * lado) / 2;
  const aperto = Math.min(h, (raios[3] / Math.max(1, raios[0])) * h);
  return insetBalao(t, r, b, l, [h, h, h, aperto]);
}

/**
 * O símbolo da assistente (o `carregando`, de lado `lado` e raio de 30%), em coordenadas do cartão,
 * centrado nele: em tela larga, o cartão encolhe até ele no fim da passagem.
 */
export function clipSimbolo(cartao: { width: number; height: number }, lado = 96): string {
  const l = (cartao.width - lado) / 2;
  const t = (cartao.height - lado) / 2;
  const raio = RAIO_QUADRADO * lado;
  return insetBalao(t, cartao.width - l - lado, cartao.height - t - lado, l, [raio, raio, raio, raio]);
}

export interface MovimentoDisco {
  /** O cursor, normalizado de -1 a 1 a partir do centro da janela. */
  olhar(nx: number, ny: number): void;
  recentrar(): void;
  /** A senha errada: o quadrado estremece no sono (mola de 6 px, ~0,5 s). */
  tremer(): void;
  /** A passagem: tudo volta ao centro, rápido, para a contração sair exata. */
  acalmar(): void;
  deslocamento(): { x: number; y: number };
  repor(): void;
  pintar(): void;
  pausar(): void;
  retomar(): void;
}

type Canal = "ox" | "oy" | "rx" | "ry";
type Canais = Record<Canal, number>;

const CANAIS: readonly Canal[] = ["ox", "oy", "rx", "ry"];
const REPOUSO: Readonly<Canais> = { ox: 0, oy: 0, rx: 0, ry: 0 };
/** Abaixo disto o canal chegou: o laço pode parar. */
const EPS: Readonly<Canais> = { ox: 0.05, oy: 0.05, rx: 0.01, ry: 0.01 };

const escondida = () => typeof document !== "undefined" && document.hidden;

/**
 * O quadrado gigante: sem luz e sem respiração, ele fica parado. Só a leve inclinação com o cursor
 * (no máximo 2° e 4 px, com suavização exponencial) e uma mola, o tremor (x) no erro de senha.
 * O requestAnimationFrame só roda enquanto algo se mexe, e para com a aba escondida.
 * Escreve direto no `style.transform` de `alvo()` (o React não controla esse style).
 * `parado()` é o movimento reduzido: com ele, olhar, recentrar e tremer não fazem nada.
 */
export function criarMovimentoDisco(alvo: () => HTMLElement | null, parado: () => boolean): MovimentoDisco {
  const meta: Canais = { ...REPOUSO };
  const atual: Canais = { ...REPOUSO };
  const mola = { x: 0, vx: 0 };
  let raf = 0;
  let ultimo = 0;
  let calmo = false;

  function pintar() {
    const el = alvo();
    if (!el) return;
    const x = atual.ox + mola.x;
    el.style.transform =
      `translate3d(${x.toFixed(2)}px, ${atual.oy.toFixed(2)}px, 0) ` +
      `rotateX(${atual.rx.toFixed(3)}deg) rotateY(${atual.ry.toFixed(3)}deg)`;
  }

  function passo(t: number) {
    raf = 0;
    let dt = (t - ultimo) / 1000;
    ultimo = t;
    if (!(dt > 0)) dt = 1 / 60;
    dt = Math.min(dt, 0.05);

    // Suavização exponencial: 0,32 s de constante de tempo (0,12 s na passagem).
    const kr = 1 - Math.exp(-dt / (calmo ? 0.12 : 0.32));
    let vivo = false;
    for (const c of CANAIS) {
      atual[c] += (meta[c] - atual[c]) * kr;
      if (Math.abs(meta[c] - atual[c]) > EPS[c]) vivo = true;
    }

    // A mola do tremor, em subpassos de 8 ms para não explodir com um quadro longo.
    const n = Math.ceil(dt / 0.008);
    const h = dt / n;
    for (let i = 0; i < n; i += 1) {
      mola.vx += (-620 * mola.x - (calmo ? 40 : 9) * mola.vx) * h;
      mola.x += mola.vx * h;
    }
    if (Math.abs(mola.x) > 0.02 || Math.abs(mola.vx) > 0.2) vivo = true;

    if (!vivo) {
      Object.assign(atual, meta);
      mola.x = 0;
      mola.vx = 0;
    }
    pintar();
    if (vivo && !escondida()) raf = requestAnimationFrame(passo);
  }

  function agendar() {
    if (raf || escondida() || parado() || typeof requestAnimationFrame !== "function") return;
    ultimo = performance.now();
    raf = requestAnimationFrame(passo);
  }

  function pausar() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  const parada = () => calmo || parado();

  return {
    olhar(nx, ny) {
      if (parada()) return;
      meta.ox = -nx * 4;
      meta.oy = -ny * 3;
      meta.ry = nx * 2;
      meta.rx = -ny * 2;
      agendar();
    },
    recentrar() {
      if (parada()) return;
      Object.assign(meta, REPOUSO);
      agendar();
    },
    tremer() {
      if (parada()) return;
      mola.vx += 170;
      agendar();
    },
    acalmar() {
      calmo = true;
      Object.assign(meta, REPOUSO);
      agendar();
    },
    deslocamento() {
      return { x: atual.ox + mola.x, y: atual.oy };
    },
    repor() {
      calmo = false;
      pausar();
      Object.assign(meta, REPOUSO);
      Object.assign(atual, REPOUSO);
      mola.x = 0;
      mola.vx = 0;
      pintar();
    },
    pintar,
    pausar,
    retomar: agendar,
  };
}
