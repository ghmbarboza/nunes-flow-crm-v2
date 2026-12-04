/**
 * O fluxo do funil vivo (FunilVivo.tsx), sem React: a forma do funil e a regra que move as pessoas.
 *
 * Em tela larga o funil é uma forma navy só: começa com a altura da tela à esquerda (a boca, onde
 * fica a frase), segue reto um trecho (`plano`) e depois afina em curva até o cartão de login, que
 * fica na saída. Cada risco é uma conversa (na tela, uma pessoa): entra pela boca, atravessa as
 * quatro etapas e, a cada etapa, pode não passar (aí desacelera e some). Quem chega ao cartão vira
 * ganho.
 *
 * As medidas são em pixels da tela (o FunilVivo mede a forma). A posição de cada risco ao longo do
 * funil é guardada de 0 a 1: se a janela muda de tamanho, ninguém salta.
 */

export const ETAPAS = ["Novo lead", "Qualificado", "Proposta", "Ganho"] as const;

/**
 * As medidas do fluxo, em px: o comprimento (da borda esquerda até o cartão), o trecho reto do
 * começo e a meia altura do fluxo na boca e na saída.
 */
export interface Geometria {
  comprimento: number;
  plano: number;
  hEntrada: number;
  hSaida: number;
}

/** Até a forma ser medida (e nos testes, que não têm layout). */
export const GEOMETRIA_PADRAO: Geometria = { comprimento: 960, plano: 400, hEntrada: 160, hSaida: 64 };

/** A curva do afinar: começa e termina devagar (a mesma da forma). */
export const suave = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

/** Quanto o funil já afinou em x: 0 no trecho reto, 1 na saída. */
export const afinou = (x: number, g: Geometria) => suave((x - g.plano) / Math.max(1, g.comprimento - g.plano));

/** Onde cada etapa começa, em px: o comprimento dividido em quatro. */
export const inicioDasEtapas = (g: Geometria) => [0, 1, 2, 3].map((i) => (i * g.comprimento) / 4);

/** Em que etapa está um risco em x (px ao longo do funil). */
export function etapaDe(x: number, g: Geometria): number {
  return Math.max(0, Math.min(3, Math.floor((x / g.comprimento) * 4)));
}

/** A meia altura do fluxo em x: igual no trecho reto, e depois afina em curva até a saída. */
export function meiaAltura(x: number, g: Geometria): number {
  return g.hEntrada + (g.hSaida - g.hEntrada) * afinou(x, g);
}

/** Quantos px da ponta do funil ficam por baixo do cartão (a mesma conta do CSS: 64 = 16 + 48). */
export const SOB_O_CARTAO = 48;
/** O espaço entre o fluxo e o que fica embaixo dele (os nomes das etapas e o placar do ganho). */
export const VAO_ABAIXO = 14;
/** A folga entre o placar do ganho e a borda de baixo da forma. */
const FOLGA_DA_BORDA = 16;
/**
 * O "+ R$" de cada ganho aparece em cima da saída do fluxo, encostado no cartão: onde a pessoa
 * acabou de chegar. Fica a `MAIS_DO_CARTAO` px do cartão e tem até `LARGURA_DO_MAIS` px.
 */
export const MAIS_DO_CARTAO = 12;
export const LARGURA_DO_MAIS = 110;

/** O que o FunilVivo mede na tela, em px, com a origem no canto de cima à esquerda da forma. */
export interface Medidas {
  /** A largura e a altura da forma (com a ponta que passa por baixo do cartão). */
  w: number;
  h: number;
  /** A altura do cartão de login. */
  cartao: number;
  /** Onde a frase acaba: embaixo e à direita. */
  fimDaFrase: number;
  direitaDaFrase: number;
  /** Onde começa o placar da boca (as conversas atendidas). */
  inicioDaEntrada: number;
  /** O tamanho do placar do ganho (o rótulo e o valor). */
  larguraSaida: number;
  alturaSaida: number;
}

/**
 * O desenho: as medidas do fluxo, a meia altura da forma na saída, onde fica o placar do ganho (o
 * topo dele) e onde fica o "+ R$" (a base dele, contada de baixo da forma).
 */
export interface Desenho {
  g: Geometria;
  meiaSaida: number;
  topoDaSaida: number;
  baseDoMais: number;
}

/**
 * As medidas do desenho a partir do que está na tela. A forma afina até a meia altura do cartão (por
 * dentro dos cantos dele); o fluxo cabe entre a frase e o placar da boca; perto da saída, o placar
 * do ganho cabe embaixo do fluxo sem sair da forma; e o "+ R$" fica logo acima do fluxo, na saída.
 */
export function desenhoDoFunil(m: Medidas): Desenho {
  const comprimento = Math.max(1, m.w - SOB_O_CARTAO);
  const linha = m.h / 2;
  const meiaSaida = Math.round(Math.max(60, Math.min(m.cartao / 2 - 32, linha - 24)));
  // O trecho reto cobre a frase; depois o funil afina até o cartão.
  const plano = Math.round(Math.min(comprimento * 0.6, Math.max(comprimento * 0.38, m.direitaDaFrase + 56)));
  let hSaida = Math.max(26, Math.min(meiaSaida * 0.32, meiaSaida - 150));
  // Um rio, não uma caixa: entre a frase e o placar da boca, e no máximo pouco mais de um quinto da altura.
  let hEntrada = Math.min(linha - m.fimDaFrase - 40, m.inicioDaEntrada - linha - 56, m.h * 0.22);
  // O placar do ganho fica embaixo do fluxo, encostado no cartão, na linha dos nomes das etapas. Ali
  // a forma já está estreita: o fluxo afina o bastante para o placar caber dentro dela.
  const xSaida = Math.min((3 * comprimento) / 4 + 20, comprimento - 24 - m.larguraSaida);
  const afinado = suave((xSaida - plano) / Math.max(1, comprimento - plano));
  const espaco = meiaSaida - FOLGA_DA_BORDA - VAO_ABAIXO - m.alturaSaida;
  hEntrada = Math.min(hEntrada, (espaco - hSaida * afinado) / Math.max(0.05, 1 - afinado));
  hEntrada = Math.round(Math.max(40, hEntrada));
  hSaida = Math.round(Math.max(26, Math.min(hSaida, hEntrada * 0.62)));
  const g = { comprimento, plano, hEntrada, hSaida };
  // O fluxo é mais alto na ponta esquerda do "+ R$": é ali que ele precisa passar por cima.
  const xMais = comprimento - MAIS_DO_CARTAO - LARGURA_DO_MAIS;
  return {
    g,
    meiaSaida,
    topoDaSaida: Math.round(linha + meiaAltura(xSaida, g) + VAO_ABAIXO),
    baseDoMais: Math.round(linha + meiaAltura(xMais, g) + VAO_ABAIXO),
  };
}

/** A chance de uma conversa passar de cada etapa para a seguinte. */
export const PASSA = [0.5, 0.52, 0.55] as const;
/** No fim do funil (Proposta e Ganho) o negócio anda mais devagar: ali fica mais gente de cada vez. */
const RITMO_NO_FIM = 0.65;
export const RISCOS = 48;
const VALORES = [4800, 1900, 7300, 2400, 12000, 3600, 6200, 1500, 9900] as const;
const NASCE_A_CADA = 0.4; // segundos
/** O maior passo de `avancar`, em segundos. Com um salto maior, um risco pularia uma etapa sem sorteio. */
export const PASSO_MAXIMO = 0.05;
/** Quantos px antes da boca o risco nasce e depois da saída ele vira ganho. */
const FOLGA = 8;

export interface Risco {
  vivo: boolean;
  /** A posição ao longo do funil, de 0 (a boca) a 1 (a saída). */
  s: number;
  /** A posição na altura, de -1 a 1, dentro do fluxo. */
  u: number;
  /** A velocidade, em px por segundo. */
  v: number;
  etapa: number;
  /** Não passou de etapa: desacelera e some. */
  caindo: boolean;
  a: number;
  fase: number;
  valor: number;
}

/** Um gerador simples e repetível: o fluxo é o mesmo a cada visita e nos testes. */
function semente(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Fluxo = ReturnType<typeof criarFluxo>;

/** O fluxo: os riscos e a regra de um instante. `avancar` devolve o que aconteceu no instante. */
export function criarFluxo() {
  const sorte = semente(20261112);
  const riscos: Risco[] = Array.from({ length: RISCOS }, () => ({ vivo: false, s: 0, u: 0, v: 0, etapa: 0, caindo: false, a: 0, fase: 0, valor: 0 }));
  let espera = 0;
  let nascidos = 0;

  /**
   * Anda `pedido` segundos (no máximo `PASSO_MAXIMO` por chamada) no funil com as medidas `g`. Com
   * `nascer` desligado (o funil fechando, na saída do login), ninguém entra pela boca.
   */
  function avancar(pedido: number, g: Geometria, nascer = true): { nasceu: boolean; ganhos: number[] } {
    const dt = Math.max(0, Math.min(PASSO_MAXIMO, pedido));
    const total = g.comprimento;
    const ganhos: number[] = [];
    let nasceu = false;
    espera += dt;
    if (nascer && espera >= NASCE_A_CADA) {
      espera = 0;
      const livre = riscos.find((r) => !r.vivo);
      if (livre) {
        Object.assign(livre, { vivo: true, s: -FOLGA / total, u: sorte() * 1.7 - 0.85, v: 46 + sorte() * 24, etapa: 0, caindo: false, a: 1, fase: sorte() * 6.28, valor: VALORES[nascidos++ % VALORES.length] });
        nasceu = true;
      }
    }
    for (const r of riscos) {
      if (!r.vivo) continue;
      r.s += (r.v * dt * (r.caindo ? 0.35 : 1) * (r.etapa >= 2 ? RITMO_NO_FIM : 1)) / total;
      if (r.caindo) {
        r.a -= dt * 1.5;
        if (r.a <= 0) r.vivo = false;
        continue;
      }
      if (r.s * total >= total + FOLGA) {
        r.vivo = false;
        ganhos.push(r.valor);
        continue;
      }
      const etapa = etapaDe(r.s * total, g);
      if (etapa > r.etapa) {
        if (sorte() < PASSA[r.etapa]) r.etapa = etapa;
        else r.caindo = true;
      }
    }
    return { nasceu, ganhos };
  }

  /** A altura de um risco no instante `t` (segundos), em px a partir da linha do meio: balança de leve, sem sair do fluxo. */
  const yDe = (r: Risco, t: number, g: Geometria) => r.u * (meiaAltura(Math.max(r.s, 0) * g.comprimento, g) - 10) + Math.sin(t * 1.3 + r.fase) * 2.5;

  return { riscos, avancar, yDe };
}

/**
 * A forma do funil, nas coordenadas da forma (largura `w`, altura `h`): reta até `plano`, afina em
 * curva até `comprimento` (onde fica o cartão) e segue reta por baixo dele até `w`. A meia altura na
 * saída é `meiaSaida`. Os cantos da boca são arredondados, e os da ponta também: na entrada e na
 * saída do palco, quando o cartão não está na tela, a ponta aparece e termina redonda.
 */
export function silhueta(w: number, h: number, plano: number, comprimento: number, meiaSaida: number, raio = 36): string {
  const meio = h / 2;
  const desce = Math.max(0, meio - meiaSaida);
  const c1 = plano + (comprimento - plano) * 0.5;
  const ponta = Math.max(0, Math.min(24, (w - comprimento) / 2, meiaSaida));
  const f = (n: number) => n.toFixed(1);
  return [
    `M${f(raio)} 0`,
    `H${f(plano)}`,
    `C${f(c1)} 0 ${f(c1)} ${f(desce)} ${f(comprimento)} ${f(desce)}`,
    `H${f(w - ponta)}`,
    `A${f(ponta)} ${f(ponta)} 0 0 1 ${f(w)} ${f(desce + ponta)}`,
    `V${f(h - desce - ponta)}`,
    `A${f(ponta)} ${f(ponta)} 0 0 1 ${f(w - ponta)} ${f(h - desce)}`,
    `H${f(comprimento)}`,
    `C${f(c1)} ${f(h - desce)} ${f(c1)} ${f(h)} ${f(plano)} ${f(h)}`,
    `H${f(raio)}`,
    `A${raio} ${raio} 0 0 1 0 ${f(h - raio)}`,
    `V${f(raio)}`,
    `A${raio} ${raio} 0 0 1 ${f(raio)} 0`,
    "Z",
  ].join("");
}
