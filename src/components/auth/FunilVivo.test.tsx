import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useLayoutEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ATENDIDAS_INICIAL,
  type ControleFunil,
  FunilVivo,
  MENOS_MOVIMENTO,
  PESSOAS,
  PLACAR_INICIAL,
  RAIO,
  TELA_LARGA,
  TEMPO_DE_CENA,
} from "./FunilVivo";
import {
  criarFluxo,
  desenhoDoFunil,
  etapaDe,
  ETAPAS,
  GEOMETRIA_PADRAO,
  inicioDasEtapas,
  LARGURA_DO_MAIS,
  MAIS_DO_CARTAO,
  type Medidas,
  meiaAltura,
  PASSO_MAXIMO,
  RISCOS,
  silhueta,
  SOB_O_CARTAO,
} from "./fluxoDoFunil";

// O vitest não processa CSS: o módulo é lido como texto (sem os comentários).
const css = readFileSync(resolve(__dirname, "FunilVivo.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** A janela do teste: larga ou estreita, com ou sem movimento reduzido. */
const janela = { larga: true, reduzido: false };
/** Quem pediu para ser avisado quando cada media query muda. */
const ouvintes = new Map<string, Set<() => void>>();
const ouvintesDe = (consulta: string) => ouvintes.get(consulta) ?? new Set<() => void>();
const matchMediaDoSetup = window.matchMedia;

const RELOGIO_FALSO = ["requestAnimationFrame", "cancelAnimationFrame", "performance", "setTimeout", "clearTimeout"] as const;
const G = GEOMETRIA_PADRAO;

const reais = (v: number) => `R$ ${v.toLocaleString("pt-BR")}`;
/** As pessoas do funil (os avatares), e as que estão na tela. */
const pessoas = (raiz: ParentNode) => Array.from(raiz.querySelectorAll<SVGGElement>("g[data-estado]"));
const pessoasNaTela = (raiz: ParentNode) => pessoas(raiz).filter((e) => e.getAttribute("data-estado") !== "fora");
/** O número de um placar, pelo rótulo. */
const placar = (rotulo: string) => Number((screen.getByText(rotulo).nextElementSibling?.textContent ?? "").replace(/\D/g, ""));
/** Onde está cada pessoa (x e y, do `translate`), ou `null` se está fora do funil. */
const posicoes = (raiz: ParentNode) =>
  pessoas(raiz).map((e) => {
    if (e.getAttribute("data-estado") === "fora") return null;
    const m = /translate\((-?[\d.]+) (-?[\d.]+)\)/.exec(e.getAttribute("transform") ?? "");
    return m ? ([Number(m[1]), Number(m[2])] as const) : null;
  });
/** O maior avanço de uma pessoa entre dois retratos (só entre as que estavam no funil nos dois). */
const maiorAvanco = (antes: ReturnType<typeof posicoes>, depois: ReturnType<typeof posicoes>) =>
  Math.max(0, ...antes.map((p, i) => (p && depois[i] && depois[i][0] >= p[0] ? depois[i][0] - p[0] : 0)));
const andar = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const mudarLargura = (larga: boolean) =>
  act(() => {
    janela.larga = larga;
    ouvintesDe(TELA_LARGA).forEach((avisar) => avisar());
  });
const mudarMovimento = (reduzido: boolean) =>
  act(() => {
    janela.reduzido = reduzido;
    ouvintesDe(MENOS_MOVIMENTO).forEach((avisar) => avisar());
  });

/**
 * O que o FunilVivo mediu em janelas de verdade (Chromium, 12/11/2026), sem a altura do cartão: a
 * forma, onde a frase acaba, onde começa o placar da boca e o tamanho do placar do ganho. A direita
 * da frase foi medida de novo em 16/11, com a frase "Do contato à venda.".
 */
const JANELAS: Array<Omit<Medidas, "cartao"> & { nome: string }> = [
  { nome: "1024 x 640", w: 601, h: 608, fimDaFrase: 104, direitaDaFrase: 196, inicioDaEntrada: 522, larguraSaida: 115, alturaSaida: 50 },
  { nome: "1142 x 755, a prévia do Lovable", w: 719, h: 723, fimDaFrase: 124, direitaDaFrase: 233, inicioDaEntrada: 628, larguraSaida: 123, alturaSaida: 52 },
  { nome: "1440 x 900", w: 1017, h: 868, fimDaFrase: 166, direitaDaFrase: 329, inicioDaEntrada: 754, larguraSaida: 174, alturaSaida: 64 },
  { nome: "1920 x 1080", w: 1168, h: 1048, fimDaFrase: 193, direitaDaFrase: 378, inicioDaEntrada: 919, larguraSaida: 200, alturaSaida: 69 },
  { nome: "2560 x 1440", w: 1168, h: 1408, fimDaFrase: 193, direitaDaFrase: 378, inicioDaEntrada: 1279, larguraSaida: 200, alturaSaida: 69 },
  { nome: "1440 x 520", w: 1017, h: 488, fimDaFrase: 98, direitaDaFrase: 215, inicioDaEntrada: 395, larguraSaida: 174, alturaSaida: 64 },
  { nome: "1100 x 1366", w: 677, h: 1334, fimDaFrase: 137, direitaDaFrase: 219, inicioDaEntrada: 1223, larguraSaida: 116, alturaSaida: 51 },
];
/** A altura do cartão: Entrar, uma do meio e Criar conta. */
const CARTOES = [513, 600, 732];
/** A etiqueta do "+ R$" mede 27 px de altura (13 px de letra e 3 px de respiro) e sobe 8 px ao sumir. */
const ALTURA_DO_MAIS = 27;

/**
 * A borda de cima da forma em x, lida do caminho que a `silhueta` desenha (a de baixo é o espelho:
 * a altura menos ela). Fora da curva, a borda é reta: em cima na boca, e na meia altura da saída
 * depois do cartão.
 */
function bordaDeCima(caminho: string) {
  const curva = /H(-?[\d.]+)C(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+)/.exec(caminho);
  if (!curva) throw new Error(`a forma não tem a curva de cima: ${caminho}`);
  const [x0, x1, y1, x2, y2, x3, y3] = curva.slice(1).map(Number);
  const bezier = (a: number, b: number, c: number, d: number, t: number) =>
    (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;
  return (x: number) => {
    if (x <= x0) return 0;
    if (x >= x3) return y3;
    let antes = 0;
    let depois = 1;
    for (let i = 0; i < 40; i++) {
      const t = (antes + depois) / 2;
      if (bezier(x0, x1, x2, x3, t) < x) antes = t;
      else depois = t;
    }
    return bezier(0, y1, y2, y3, (antes + depois) / 2);
  };
}

describe("FunilVivo", () => {
  beforeEach(() => {
    janela.larga = true;
    janela.reduzido = false;
    ouvintes.clear();
    window.matchMedia = ((consulta: string) => ({
      get matches() {
        return consulta === TELA_LARGA ? janela.larga : consulta === MENOS_MOVIMENTO ? janela.reduzido : false;
      },
      media: consulta,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: (_: string, avisar: () => void) => {
        if (!ouvintes.has(consulta)) ouvintes.set(consulta, new Set());
        ouvintes.get(consulta)!.add(avisar);
      },
      removeEventListener: (_: string, avisar: () => void) => {
        ouvintes.get(consulta)?.delete(avisar);
      },
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.matchMedia = matchMediaDoSetup;
  });

  it("o fluxo tem a altura da boca no trecho reto e depois afina em curva até a saída; as etapas são quartos do comprimento", () => {
    expect(meiaAltura(0, G)).toBe(G.hEntrada);
    expect(meiaAltura(G.plano, G)).toBe(G.hEntrada);
    const meio = (G.plano + G.comprimento) / 2;
    expect(meiaAltura(meio, G)).toBeLessThan(G.hEntrada);
    expect(meiaAltura(meio, G)).toBeGreaterThan(G.hSaida);
    expect(meiaAltura(G.comprimento, G)).toBe(G.hSaida);
    expect([0, 0.3, 0.6, 0.9, 1.2].map((f) => etapaDe(G.comprimento * f, G))).toEqual([0, 1, 2, 3, 3]);
  });

  it("a forma começa com a altura toda, afina em curva e termina, por baixo do cartão, numa ponta redonda", () => {
    // A boca vai de 0 a 800, com cantos de raio 36. Reta até 400, a curva desce até a meia altura da
    // saída (400 - 200 = 200) em 950, onde fica o cartão. A ponta segue reta até 1000, com cantos de
    // raio 24, e a curva de baixo é o espelho da de cima. Todos os arcos viram no mesmo sentido.
    expect(silhueta(1000, 800, 400, 950, 200)).toBe(
      [
        "M36.0 0H400.0C675.0 0 675.0 200.0 950.0 200.0H976.0",
        "A24.0 24.0 0 0 1 1000.0 224.0V576.0A24.0 24.0 0 0 1 976.0 600.0",
        "H950.0C675.0 600.0 675.0 800.0 400.0 800.0H36.0",
        "A36 36 0 0 1 0 764.0V36.0A36 36 0 0 1 36.0 0Z",
      ].join(""),
    );
    // Uma ponta curta (só 20 px depois do cartão) tem os cantos com metade dela.
    expect(silhueta(970, 800, 400, 950, 200)).toContain("H960.0A10.0 10.0 0 0 1 970.0 210.0V590.0");
  });

  it("em toda janela larga, as pessoas, o placar do ganho, o + R$ e os nomes das etapas cabem na forma sem se cobrir", () => {
    const falhas: string[] = [];
    for (const janelaMedida of JANELAS) {
      for (const cartao of CARTOES) {
        const { nome, ...medida } = janelaMedida;
        const m: Medidas = { ...medida, cartao };
        const caso = `${nome}, cartão de ${cartao}`;
        const { g, meiaSaida, topoDaSaida, baseDoMais } = desenhoDoFunil(m);
        const linha = m.h / 2;
        const borda = bordaDeCima(silhueta(m.w, m.h, g.plano, g.comprimento, meiaSaida));
        const dentro = (x: number, y: number, folga: number) => y >= borda(x) + folga && y <= m.h - borda(x) - folga;
        // Até onde uma pessoa vai em x: o balanço (a altura do fluxo, menos 10, vezes 0,85, mais
        // 2,5) e o avatar (o raio, mais a metade do aro; no Ganho, mais a metade do halo).
        const alcance = (x: number) => 0.85 * (meiaAltura(x, g) - 10) + 2.5;
        const raio = (x: number) => RAIO + (x >= (3 * g.comprimento) / 4 ? 3 : 1);

        // As pessoas: dentro da forma (o trilho corta antes da boca e depois da saída) e dentro do
        // trilho, que tem a altura do fluxo na boca.
        for (let x = 0; x <= g.comprimento; x += 6) {
          if (alcance(x) + raio(x) > g.hEntrada) falhas.push(`${caso}: o trilho corta a pessoa em x ${x}`);
          for (const lado of [-1, 1]) {
            for (let k = 0; k < 16; k++) {
              const px = x + raio(x) * Math.cos((k / 16) * 2 * Math.PI);
              const py = linha + lado * alcance(x) + raio(x) * Math.sin((k / 16) * 2 * Math.PI);
              if (px >= 0 && px <= g.comprimento && !dentro(px, py, 2)) falhas.push(`${caso}: pessoa fora da forma em x ${x}`);
            }
          }
        }

        // O placar do ganho: encostado no cartão, embaixo do fluxo e a 16 px da borda de baixo.
        const direitaDoPlacar = g.comprimento - 24;
        const esquerdaDoPlacar = direitaDoPlacar - m.larguraSaida;
        for (let x = esquerdaDoPlacar; x <= direitaDoPlacar; x += 2) {
          if (!dentro(x, topoDaSaida + m.alturaSaida, 15)) falhas.push(`${caso}: placar do ganho fora da forma em x ${x}`);
          if (topoDaSaida < linha + alcance(x) + raio(x)) falhas.push(`${caso}: placar do ganho sobre o fluxo em x ${x}`);
        }

        // O "+ R$": em cima da saída do fluxo, dentro da forma também quando sobe para sumir.
        const baseDaEtiqueta = m.h - baseDoMais;
        const direitaDaEtiqueta = g.comprimento - MAIS_DO_CARTAO;
        for (let x = direitaDaEtiqueta - LARGURA_DO_MAIS; x <= direitaDaEtiqueta; x += 2) {
          if (!dentro(x, baseDaEtiqueta - ALTURA_DO_MAIS - 8, 8)) falhas.push(`${caso}: + R$ fora da forma em x ${x}`);
          if (baseDaEtiqueta > linha - alcance(x) - raio(x)) falhas.push(`${caso}: + R$ sobre o fluxo em x ${x}`);
        }

        // Os nomes das etapas: embaixo do fluxo, dentro da forma e fora do placar do ganho (cada
        // nome tem até 70 px de largura e 20 de altura).
        inicioDasEtapas(g)
          .slice(0, 3)
          .forEach((inicio, i) => {
            const esquerda = inicio + (i === 0 ? 60 : 14);
            const topo = linha + meiaAltura(inicio + 20, g) + 14;
            for (let x = esquerda; x <= esquerda + 70; x += 2) {
              if (!dentro(x, topo + 20, 8)) falhas.push(`${caso}: ${ETAPAS[i]} fora da forma em x ${x}`);
              if (topo < linha + alcance(x) + raio(x)) falhas.push(`${caso}: ${ETAPAS[i]} sob o fluxo em x ${x}`);
            }
            const cobre = esquerda < direitaDoPlacar && esquerda + 70 > esquerdaDoPlacar && topo < topoDaSaida + m.alturaSaida && topo + 20 > topoDaSaida;
            if (cobre) falhas.push(`${caso}: ${ETAPAS[i]} sob o placar do ganho`);
          });
      }
    }
    expect(falhas.slice(0, 10)).toEqual([]);
  });

  it("o fluxo afunila: entram muitas conversas, poucas viram ganho, e nenhuma sai do fluxo", () => {
    const fluxo = criarFluxo();
    let nascidas = 0;
    let ganhas = 0;
    for (let i = 0; i < 20 * 120; i++) {
      const r = fluxo.avancar(0.05, G);
      if (r.nasceu) nascidas++;
      ganhas += r.ganhos.length;
      for (const risco of fluxo.riscos) {
        if (!risco.vivo) continue;
        const meio = fluxo.yDe({ ...risco, u: 0, fase: 0 }, 0, G);
        expect(Math.abs(fluxo.yDe(risco, i * 0.05, G) - meio)).toBeLessThanOrEqual(meiaAltura(Math.max(risco.s, 0) * G.comprimento, G));
      }
    }
    expect(nascidas).toBeGreaterThan(200);
    expect(ganhas).toBeGreaterThan(nascidas * 0.04);
    expect(ganhas).toBeLessThan(nascidas * 0.25);
    // Há mais gente no começo do funil que no fim.
    const naEtapa = (i: number) => fluxo.riscos.filter((r) => r.vivo && !r.caindo && r.etapa === i).length;
    expect(naEtapa(0)).toBeGreaterThan(naEtapa(3));
  });

  it("o fluxo é o mesmo a cada vez (a mesma semente)", () => {
    const a = criarFluxo();
    const b = criarFluxo();
    for (let i = 0; i < 400; i++) {
      a.avancar(0.05, G);
      b.avancar(0.05, G);
    }
    expect(a.riscos.map((r) => [r.vivo, Math.round(r.s * 1000)])).toEqual(b.riscos.map((r) => [r.vivo, Math.round(r.s * 1000)]));
  });

  it("um passo grande não faz ninguém pular etapa: o fluxo anda no máximo PASSO_MAXIMO por chamada", () => {
    const aosSaltos = criarFluxo();
    const passoAPasso = criarFluxo();
    for (let i = 0; i < 300; i++) {
      aosSaltos.avancar(5, G);
      passoAPasso.avancar(PASSO_MAXIMO, G);
    }
    const retrato = (f: ReturnType<typeof criarFluxo>) => f.riscos.map((r) => [r.vivo, r.caindo, r.etapa, Math.round(r.s * 1000)]);
    expect(retrato(aosSaltos)).toEqual(retrato(passoAPasso));
    // Tempo negativo não anda para trás.
    aosSaltos.avancar(-1, G);
    expect(retrato(aosSaltos)).toEqual(retrato(passoAPasso));
  });

  it("em tela larga mostra a frase como texto e o funil como decoração, já com pessoas andando nele", () => {
    const { container } = render(<FunilVivo />);
    // Uma frase em duas linhas, lida de uma vez; só a segunda (a venda) sai em ciano.
    const linhas = Array.from(container.querySelectorAll("[data-linha]"));
    expect(linhas.map((l) => l.textContent?.trim())).toEqual(["Do contato", "à venda."]);
    expect(linhas.map((l) => l.hasAttribute("data-fecho"))).toEqual([false, true]);
    expect(linhas[0].parentElement?.textContent?.replace(/\s+/g, " ").trim()).toBe("Do contato à venda.");
    for (const linha of linhas) expect(linha.closest("[aria-hidden]")).toBeNull();
    // Cada conversa é uma pessoa: a silhueta de um contato sem foto (disco, ombros e rosto), com o
    // contorno do cabelo variando.
    expect(pessoas(container)).toHaveLength(RISCOS);
    for (const pessoa of pessoas(container)) {
      expect(pessoa.querySelector("circle")).not.toBeNull();
      expect(pessoa.querySelector("g[clip-path]")?.querySelectorAll("path, circle").length).toBeGreaterThanOrEqual(2);
    }
    expect(new Set(PESSOAS.map((p) => p.penteado)).size).toBe(3);
    expect(pessoas(container)[0].closest("[aria-hidden='true']")).not.toBeNull();
    // O funil não abre vazio.
    expect(pessoasNaTela(container).length).toBeGreaterThan(5);
    // Três etapas têm nome embaixo do fluxo (só o nome, sem contagem); a do ganho é nomeada pelo
    // placar da saída.
    for (const etapa of ETAPAS.slice(0, 3)) expect(screen.getByText(etapa).closest("[aria-hidden='true']")).not.toBeNull();
    expect(screen.queryByText("Ganho")).toBeNull();
    expect(container.querySelectorAll("line")).toHaveLength(3);
    expect(placar("Ganho neste mês")).toBe(PLACAR_INICIAL);
    expect(placar("Conversas atendidas pela IA")).toBe(ATENDIDAS_INICIAL);
    expect(screen.getByTestId("auth-funil")).toBeInTheDocument();
    // O botão de pausar fica fora da decoração: quem usa leitor de tela o alcança.
    expect(screen.getByRole("button", { name: "Pausar animação" }).closest("[aria-hidden]")).toBeNull();
  });

  it("o funil já está desenhado antes da primeira pintura da tela: nada pisca vazio", () => {
    // O efeito de layout de quem está em volta roda depois dos de dentro e antes de o navegador
    // pintar: o que ele vê é o primeiro quadro na tela.
    let noPrimeiroQuadro = -1;
    function EmVolta() {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        noPrimeiroQuadro = pessoasNaTela(ref.current!).length;
      }, []);
      return (
        <div ref={ref}>
          <FunilVivo />
        </div>
      );
    }
    render(<EmVolta />);
    expect(noPrimeiroQuadro).toBeGreaterThan(5);
  });

  it("desenha com as medidas da tela, e a troca da altura do cartão redesenha antes da próxima pintura", async () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    // O jsdom não tem layout: as caixas são as de uma janela de 1024 x 640, com o funil em (16, 16).
    const j = JANELAS[0];
    const caixa = (x: number, y: number, w: number, h: number) =>
      ({ x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const classe = this.getAttribute("class") ?? "";
      if (this.dataset.testid === "auth-funil") return caixa(16, 16, j.w, j.h);
      if (this.hasAttribute("data-linha")) return caixa(16 + 28, 16 + 40, j.direitaDaFrase - 28, 32);
      if (classe.includes("_topo_")) return caixa(16, 16, j.w, j.fimDaFrase);
      if (classe.includes("_entrada_")) return caixa(16 + 28, 16 + j.inicioDaEntrada, 198, 52);
      if (classe.includes("_saida_")) return caixa(16 + 400, 16 + 400, j.larguraSaida, j.alturaSaida);
      return caixa(0, 0, 0, 0);
    });
    // A altura do cartão vem no estilo da tela, o pai do funil (quem grava é o PalcoConta).
    const tela = document.createElement("div");
    tela.style.setProperty("--altura-cartao", "513px");
    document.body.appendChild(tela);
    const { container } = render(<FunilVivo />, { container: tela });
    const esperado = (cartao: number) => {
      const d = desenhoDoFunil({ ...j, cartao });
      return { ...d, forma: silhueta(j.w, j.h, d.g.plano, d.g.comprimento, d.meiaSaida) };
    };
    const forma = () => container.querySelector("svg path")?.getAttribute("d");

    const entrar = esperado(513);
    expect(forma()).toBe(entrar.forma);
    expect((screen.getByText("Ganho neste mês").closest("[aria-hidden]") as HTMLElement).style.top).toBe(`${entrar.topoDaSaida}px`);
    // O trecho reto é curto nesta janela: o botão de pausar fica 20 px depois do placar da boca
    // (que acaba em 28 + 198), e não no fim do trecho reto, que cairia em cima do placar.
    expect(entrar.g.plano - 56).toBeLessThan(28 + 198 + 20);
    expect(screen.getByRole("button", { name: "Pausar animação" }).style.left).toBe(`${28 + 198 + 20}px`);

    // Criar conta: o cartão cresce, e a saída do funil cresce junto. Fora do `act`, de propósito: o
    // redesenho tem de sair na própria microtarefa do observador, antes da próxima pintura, e não
    // numa tarefa depois dela (que deixaria um quadro com a ponta do tamanho antigo).
    const global = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const antes = global.IS_REACT_ACT_ENVIRONMENT;
    global.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      tela.style.setProperty("--altura-cartao", "732px");
      await Promise.resolve();
      const criar = esperado(732);
      expect(criar.meiaSaida).toBeGreaterThan(entrar.meiaSaida);
      expect(forma()).toBe(criar.forma);
    } finally {
      global.IS_REACT_ACT_ENVIRONMENT = antes;
    }
  });

  it("com o tempo entram conversas e o ganho só sobe, com o que acabou de entrar em cima da saída", () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    const { container } = render(<FunilVivo />);
    let ganhoAntes = placar("Ganho neste mês");
    let subiu = 0;
    for (let segundo = 0; segundo < 30; segundo++) {
      andar(1000);
      const ganho = placar("Ganho neste mês");
      expect(ganho).toBeGreaterThanOrEqual(ganhoAntes);
      if (ganho > ganhoAntes) {
        subiu += 1;
        // A etiqueta mostra o que entrou por último (num segundo podem ter entrado dois). Ela é
        // decoração e fica fora do placar, encostada no cartão.
        const etiqueta = screen.getByText(/^\+ R\$/);
        expect(ganho - ganhoAntes).toBeGreaterThanOrEqual(Number((etiqueta.textContent ?? "").replace(/\D/g, "")));
        expect(etiqueta).toHaveAttribute("aria-hidden", "true");
        expect(screen.getByText("Ganho neste mês").parentElement?.contains(etiqueta)).toBe(false);
        expect(etiqueta.style.right).toBe(`${SOB_O_CARTAO + MAIS_DO_CARTAO}px`);
      }
      ganhoAntes = ganho;
    }
    expect(subiu).toBeGreaterThan(0);
    // Uma conversa nova a cada 0,4 s: em 30 s, perto de 75.
    const atendidas = placar("Conversas atendidas pela IA") - ATENDIDAS_INICIAL;
    expect(atendidas).toBeGreaterThan(60);
    expect(atendidas).toBeLessThan(85);
    expect(screen.getByText(reais(ganhoAntes))).toBeInTheDocument();
    // Os placares redesenharam o funil dezenas de vezes; o que o laço escreveu nas pessoas continua lá.
    const visiveis = pessoasNaTela(container);
    expect(visiveis.length).toBeGreaterThan(5);
    for (const pessoa of visiveis) expect(pessoa.getAttribute("transform")).toMatch(/^translate\(-?\d+\.\d -?\d+\.\d\)/);
  });

  it("o fluxo tem fim: passado o tempo da cena ele sossega e os placares param; o botão continua", () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    const pedir = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<FunilVivo />);
    andar((TEMPO_DE_CENA + 1) * 1000);
    // O laço rodou de verdade (o espião vê os pedidos de quadro) e parou sozinho.
    const pedidos = pedir.mock.calls.length;
    expect(pedidos).toBeGreaterThan(TEMPO_DE_CENA * 30);
    const ganho = placar("Ganho neste mês");
    const atendidas = placar("Conversas atendidas pela IA");
    const paradas = posicoes(container);
    andar(5000);
    expect(pedir.mock.calls.length).toBe(pedidos);
    expect(placar("Ganho neste mês")).toBe(ganho);
    expect(placar("Conversas atendidas pela IA")).toBe(atendidas);
    expect(posicoes(container)).toEqual(paradas);
    // O funil sossega cheio, não vazio.
    expect(pessoasNaTela(container).length).toBeGreaterThan(5);
    // O que uma cena soma tem teto: numa aba esquecida o ganho não vira milhões.
    expect(ganho - PLACAR_INICIAL).toBeLessThan(400_000);
    expect(atendidas - ATENDIDAS_INICIAL).toBeLessThan(TEMPO_DE_CENA * 4);

    fireEvent.click(screen.getByRole("button", { name: "Continuar animação" }));
    expect(screen.getByRole("button", { name: "Pausar animação" })).toBeInTheDocument();
    andar(10_000);
    expect(placar("Ganho neste mês")).toBeGreaterThan(ganho);
    expect(placar("Conversas atendidas pela IA")).toBeGreaterThan(atendidas);
  });

  it("perto do fim da cena o fluxo desacelera, em vez de parar de uma vez", () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    const { container } = render(<FunilVivo />);
    // Um quarto de segundo em ritmo normal...
    andar(5000);
    const a = posicoes(container);
    andar(250);
    const normal = maiorAvanco(a, posicoes(container));
    // ...e o último quarto de segundo antes do fim.
    andar((TEMPO_DE_CENA - 0.3) * 1000 - 5250);
    const c = posicoes(container);
    andar(250);
    const freando = maiorAvanco(c, posicoes(container));
    expect(screen.getByRole("button", { name: "Pausar animação" })).toBeInTheDocument();
    expect(normal).toBeGreaterThan(8);
    expect(freando).toBeGreaterThan(0);
    expect(freando).toBeLessThan(normal / 3);
  });

  it("o botão pausa e continua: pausado, nada anda nem pede quadro; ao continuar, as pessoas seguem de onde estavam", () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    const { container } = render(<FunilVivo />);
    andar(3000);
    fireEvent.click(screen.getByRole("button", { name: "Pausar animação" }));
    const pedir = vi.spyOn(window, "requestAnimationFrame");
    const pausadas = posicoes(container);
    const ganho = placar("Ganho neste mês");
    const atendidas = placar("Conversas atendidas pela IA");
    // 2,4 s de pausa: meia volta do balanço. Se a pausa contasse no relógio da cena, a altura saltaria.
    andar(2400);
    expect(pedir).not.toHaveBeenCalled();
    expect(posicoes(container)).toEqual(pausadas);
    expect(placar("Ganho neste mês")).toBe(ganho);
    expect(placar("Conversas atendidas pela IA")).toBe(atendidas);

    fireEvent.click(screen.getByRole("button", { name: "Continuar animação" }));
    andar(64);
    expect(pedir).toHaveBeenCalled();
    // Quatro quadros depois, quem estava no funil andou só um pouco: nenhum salto.
    const depois = posicoes(container);
    let comparados = 0;
    pausadas.forEach((antes, i) => {
      const agora = depois[i];
      if (antes === null || agora === null) return;
      // Uma vaga que já recebeu uma conversa nova (ainda antes da boca) não conta.
      if (agora[0] < 0 && agora[0] < antes[0]) return;
      comparados += 1;
      expect(agora[0]).toBeGreaterThanOrEqual(antes[0]);
      expect(agora[0] - antes[0]).toBeLessThan(8);
      // O balanço segue o relógio da cena, que não conta a pausa: a altura também não salta.
      expect(Math.abs(agora[1] - antes[1])).toBeLessThan(1.5);
    });
    expect(comparados).toBeGreaterThan(5);
  });

  it("o funil é leve: a sombra da forma é desenhada dentro do SVG, e o CSS dele não usa filtro nem mexe no ponteiro", () => {
    const { container } = render(<FunilVivo />);
    const forma = container.querySelector("svg") as SVGSVGElement;
    const [sombra, halo] = Array.from(forma.querySelectorAll("path"));
    // A sombra: a mesma forma, 22 px abaixo, borrada uma vez só, dentro do SVG.
    expect(sombra.getAttribute("filter")).toMatch(/^url\(#.+-sombra\)$/);
    expect(sombra.getAttribute("transform")).toBe("translate(0 22)");
    expect(sombra.getAttribute("d")).toBe(halo.getAttribute("d"));
    expect(forma.querySelector("filter[id$='-sombra'] feGaussianBlur")?.getAttribute("stdDeviation")).toBe("30");
    // Um `filter` do CSS numa camada é refeito a cada quadro do fluxo que passa por cima dela (era o
    // que travava a tela), e mexer em `pointer-events` no funil manda redesenhar a forma inteira.
    expect(css).not.toMatch(/(^|[\s;{])filter\s*:/);
    expect(css).not.toMatch(/pointer-events\s*:/);
    // Na saída do login, o que some é só por opacidade.
    expect(css).toMatch(/\.funil\[data-fechando\] :is\(\.topo, \.etapa, \.entrada, \.saida, \.divisa, \.pausa\) \{\s*opacity: 0;/);
    expect(css).toMatch(/\.funil\[data-fechado\] \{\s*visibility: hidden;/);
  });

  it("com o funil fechando ninguém entra pela boca; quem já estava segue o caminho, e depois volta a entrar gente", () => {
    const fluxo = criarFluxo();
    for (let i = 0; i < 400; i++) fluxo.avancar(PASSO_MAXIMO, G);
    const vivos = () => fluxo.riscos.filter((r) => r.vivo).length;
    const antes = vivos();
    expect(antes).toBeGreaterThan(5);
    // 5 segundos sem nascer: o funil só esvazia.
    let nasceu = false;
    let maior = 0;
    for (let i = 0; i < 100; i++) {
      nasceu = fluxo.avancar(PASSO_MAXIMO, G, false).nasceu || nasceu;
      maior = Math.max(maior, vivos());
    }
    expect(nasceu).toBe(false);
    expect(maior).toBeLessThanOrEqual(antes);
    expect(vivos()).toBeLessThan(antes);
    // Sem o aviso, vale a regra de sempre.
    let voltou = false;
    for (let i = 0; i < 20; i++) voltou = fluxo.avancar(PASSO_MAXIMO, G).nasceu || voltou;
    expect(voltou).toBe(true);
  });

  it("na saída do login o funil fecha para dentro do cartão: a forma encolhe em volta da borda dele, as pessoas vão junto e somem, e ninguém mais entra", async () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    const controle = createRef<ControleFunil>();
    const { container } = render(<FunilVivo ref={controle} />);
    // Anda até alguém do Ganho estar a menos de 5 px do cartão: no fechamento ele chega, e a chegada
    // não pode mais contar no placar nem acender o anel.
    const quaseNoCartao = () =>
      pessoas(container).findIndex((e, i) => e.getAttribute("data-estado") === "3" && (posicoes(container)[i]?.[0] ?? 0) > G.comprimento - 5);
    for (let i = 0; i < 1000 && quaseNoCartao() < 0; i++) andar(50);
    const chegando = quaseNoCartao();
    expect(chegando).toBeGreaterThanOrEqual(0);
    const funil = screen.getByTestId("auth-funil");
    const forma = container.querySelector("svg") as SVGSVGElement;
    const anel = container.querySelector<SVGCircleElement>("[class*='_anel_']") as SVGCircleElement;
    const acendeu = vi.fn();
    anel.animate = acendeu;
    const atendidas = placar("Conversas atendidas pela IA");
    const ganho = placar("Ganho neste mês");
    const naTela = pessoasNaTela(container).length;
    expect(naTela).toBeGreaterThan(5);
    // Quem estava no funil na hora de fechar: ninguém além delas aparece depois, quem sai não volta (a
    // vaga não é reaproveitada por quem nasce) e ninguém anda para trás (quem nasce, nasce na boca).
    const ultimoX = new Map(posicoes(container).flatMap((p, i) => (p ? [[i, p[0]] as const] : [])));
    const jaEstavam = new Set(ultimoX.keys());
    const sairam = new Set<number>();
    const ninguemNovo = () =>
      posicoes(container).forEach((p, i) => {
        if (!p) {
          if (ultimoX.delete(i)) sairam.add(i);
          return;
        }
        expect(jaEstavam.has(i) && !sairam.has(i), `a pessoa ${i} nasceu com o funil fechando`).toBe(true);
        // (Quem já passou da borda do cartão, por baixo dele, é puxado de volta para ela: só dentro do
        // funil ninguém anda para trás.)
        if (p[0] < G.comprimento) expect(p[0], `a pessoa ${i} voltou para a boca`).toBeGreaterThanOrEqual((ultimoX.get(i) ?? p[0]) - 0.05);
        ultimoX.set(i, p[0]);
      });

    let fechou = false;
    let promessa!: Promise<void>;
    act(() => {
      promessa = (controle.current as ControleFunil).fechar(520);
      void promessa.then(() => (fechou = true));
    });
    // Na hora: os textos e o botão saem (o CSS apaga pelo `data-fechando`) e o botão sai do Tab. Só
    // o botão: `inert` no funil todo mandaria redesenhar a forma inteira no primeiro quadro.
    expect(funil).toHaveAttribute("data-fechando");
    expect(screen.getByRole("button", { name: "Pausar animação" })).toBeDisabled();
    expect(funil).not.toHaveAttribute("inert");
    // Pedir de novo enquanto fecha não recomeça nada.
    expect((controle.current as ControleFunil).fechar(520)).toBe(promessa);

    // No meio do caminho: a forma já encolheu, em volta da borda do cartão (a largura e, menos, a
    // altura), e nenhuma pessoa ficou para trás da borda que fecha.
    for (let i = 0; i < 6; i++) {
      andar(50);
      ninguemNovo();
    }
    const escala = /^scale\(([\d.]+), ([\d.]+)\)$/.exec(forma.style.transform) ?? [];
    const k = Number(escala[1]);
    expect(k).toBeGreaterThan(0.05);
    expect(k).toBeLessThan(0.95);
    expect(Number(escala[2])).toBeGreaterThan(k);
    expect(Number(escala[2])).toBeLessThan(1);
    expect(forma.style.transformOrigin).toBe(`${G.comprimento}px 50%`);
    const noMeio = posicoes(container).filter((p) => p !== null);
    expect(noMeio.length).toBeGreaterThan(5);
    for (const [x] of noMeio) expect(x).toBeGreaterThanOrEqual(G.comprimento * (1 - k) - 10);
    expect(fechou).toBe(false);

    // No fim: a forma fechou, com a altura da saída (sem layout, 452 de 868); as pessoas sumiram na
    // borda do cartão; ninguém nasceu no caminho; e o funil sai da tela.
    for (let i = 0; i < 8; i++) {
      andar(50);
      ninguemNovo();
    }
    await act(async () => {
      await promessa;
    });
    expect(fechou).toBe(true);
    expect(forma.style.transform).toBe(`scale(0.0000, ${(452 / 868).toFixed(4)})`);
    expect(funil).toHaveAttribute("data-fechado");
    const noFim = pessoasNaTela(container);
    expect(noFim.length).toBeLessThanOrEqual(naTela);
    for (const pessoa of noFim) expect(Number(pessoa.style.opacity)).toBe(0);
    for (const posicao of posicoes(container)) if (posicao) expect(posicao[0]).toBeCloseTo(G.comprimento, 0);
    expect(placar("Conversas atendidas pela IA")).toBe(atendidas);
    // Quem estava quase no cartão chegou (saiu do funil), mas os placares já tinham saído: o ganho não
    // conta e o anel não acende.
    expect(pessoas(container)[chegando]).toHaveAttribute("data-estado", "fora");
    expect(placar("Ganho neste mês")).toBe(ganho);
    expect(acendeu).not.toHaveBeenCalled();

    // Fechado, o fluxo não anda mais.
    const parado = posicoes(container);
    andar(2000);
    expect(posicoes(container)).toEqual(parado);
  });

  it("pausado, o funil fecha do mesmo jeito; desmontar no meio solta quem espera; e em tela estreita não há o que fechar", async () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    const controle = createRef<ControleFunil>();
    const { container, unmount } = render(<FunilVivo ref={controle} />);
    andar(1000);
    fireEvent.click(screen.getByRole("button", { name: "Pausar animação" }));
    const forma = container.querySelector("svg") as SVGSVGElement;
    let solto = false;
    act(() => {
      void (controle.current as ControleFunil).fechar(520).then(() => (solto = true));
    });
    andar(300);
    expect(Number(/^scale\(([\d.]+),/.exec(forma.style.transform)?.[1])).toBeLessThan(0.95);
    expect(solto).toBe(false);
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(solto).toBe(true);

    janela.larga = false;
    const estreita = createRef<ControleFunil>();
    render(<FunilVivo ref={estreita} />);
    expect(estreita.current).toBeNull();
  });

  it("com movimento reduzido fica parado: não pede nenhum quadro de animação, mas o funil aparece cheio", () => {
    janela.reduzido = true;
    const pedir = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<FunilVivo />);
    expect(pedir).not.toHaveBeenCalled();
    expect(pessoasNaTela(container).length).toBeGreaterThan(5);
    expect(placar("Ganho neste mês")).toBe(PLACAR_INICIAL);
    // Nada se move: não há o que pausar.
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("se a pessoa pede menos movimento com a tela aberta, o fluxo para na hora e o botão sai", () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    const { container } = render(<FunilVivo />);
    andar(2000);
    mudarMovimento(true);
    expect(screen.queryByRole("button")).toBeNull();
    const pedir = vi.spyOn(window, "requestAnimationFrame");
    const paradas = posicoes(container);
    andar(3000);
    expect(pedir).not.toHaveBeenCalled();
    expect(posicoes(container)).toEqual(paradas);
    expect(pessoasNaTela(container).length).toBeGreaterThan(5);
  });

  it("em tela estreita não monta nada e nada roda escondido", () => {
    janela.larga = false;
    const pedir = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<FunilVivo />);
    expect(container).toBeEmptyDOMElement();
    expect(pedir).not.toHaveBeenCalled();
  });

  it("ao cruzar a largura o funil entra e sai, e ao sair o laço para", () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    janela.larga = false;
    const { container } = render(<FunilVivo />);
    expect(container).toBeEmptyDOMElement();

    mudarLargura(true);
    expect(screen.getByTestId("auth-funil")).toBeInTheDocument();
    andar(2000);
    expect(placar("Conversas atendidas pela IA")).toBeGreaterThan(ATENDIDAS_INICIAL);

    mudarLargura(false);
    expect(container).toBeEmptyDOMElement();
    const pedir = vi.spyOn(window, "requestAnimationFrame");
    andar(2000);
    expect(pedir).not.toHaveBeenCalled();
    // Fica só quem decide se o funil aparece; quem ouvia o movimento saiu com ele.
    expect(ouvintesDe(TELA_LARGA).size).toBe(1);
    expect(ouvintesDe(MENOS_MOVIMENTO).size).toBe(0);
  });

  it("ao desmontar, o laço para: nenhum quadro roda depois e ninguém fica ouvindo a largura", () => {
    vi.useFakeTimers({ toFake: [...RELOGIO_FALSO] });
    const cancelar = vi.spyOn(window, "cancelAnimationFrame");
    const { unmount } = render(<FunilVivo />);
    andar(1000);
    unmount();
    expect(cancelar).toHaveBeenCalled();
    const pedir = vi.spyOn(window, "requestAnimationFrame");
    andar(2000);
    expect(pedir).not.toHaveBeenCalled();
    expect(ouvintesDe(TELA_LARGA).size).toBe(0);
    expect(ouvintesDe(MENOS_MOVIMENTO).size).toBe(0);
  });
});
