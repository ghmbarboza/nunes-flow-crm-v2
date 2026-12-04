import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  CAMINHOS_VIA,
  ESTADOS_SIMBOLO,
  LADO_MINIMO_VIA,
  LUGAR_VIA,
  MEIO_VIA,
  ROTULOS_SIMBOLO,
  Simbolo,
  TRACOS_SIMBOLO,
  ViaDoKit,
  desenhoDoSimbolo,
  type EstadoSimbolo,
} from "./Simbolo";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// O vitest não processa CSS: o módulo é lido como texto.
const css = readFileSync(resolve(__dirname, "Simbolo.module.css"), "utf8");
// O ícone do kit oficial da marca, a fonte do VIA.
const iconeDoKit = readFileSync(resolve(__dirname, "../../../../public/brand/icon.svg"), "utf8");

describe("Simbolo", () => {
  it("tem os 5 estados, cada um com o seu rótulo", () => {
    expect(ESTADOS_SIMBOLO).toEqual(["dormindo", "carregando", "check", "acordada", "fala"]);
    for (const estado of ESTADOS_SIMBOLO) {
      const { unmount } = render(<Simbolo estado={estado} />);
      const img = screen.getByRole("img", { name: ROTULOS_SIMBOLO[estado] });
      expect(img).toHaveAttribute("data-estado", estado);
      expect(img.getAttribute("aria-label")).toMatch(/^Assistente, /);
      unmount();
    }
  });

  it("usa os rótulos da assistente, sem nome próprio", () => {
    expect(ROTULOS_SIMBOLO).toEqual({
      dormindo: "Assistente, dormindo",
      carregando: "Assistente, carregando",
      check: "Assistente, tudo certo",
      acordada: "Assistente, acordada",
      fala: "Assistente, falando",
    });
  });

  it("acordada é o padrão", () => {
    render(<Simbolo />);
    expect(screen.getByRole("img", { name: "Assistente, acordada" })).toHaveAttribute("data-estado", "acordada");
  });

  it("digitando só vale no estado fala", () => {
    const { rerender } = render(<Simbolo estado="fala" digitando />);
    const img = screen.getByRole("img", { name: "Assistente, digitando" });
    expect(img).toHaveAttribute("data-digitando", "true");

    rerender(<Simbolo estado="acordada" digitando />);
    const acordada = screen.getByRole("img", { name: "Assistente, acordada" });
    expect(acordada).not.toHaveAttribute("data-digitando");
  });

  it("rótulo próprio vence o do estado; rótulo vazio cai no do estado", () => {
    const { rerender } = render(<Simbolo estado="check" rotulo="Canal conectado" />);
    expect(screen.getByRole("img", { name: "Canal conectado" })).toBeInTheDocument();
    rerender(<Simbolo estado="check" rotulo="" />);
    expect(screen.getByRole("img", { name: "Assistente, tudo certo" })).toBeInTheDocument();
  });

  it("decorativo esconde do leitor de tela", () => {
    const { container } = render(<Simbolo decorativo estado="fala" />);
    expect(screen.queryByRole("img")).toBeNull();
    const disco = container.querySelector("[data-estado='fala']");
    expect(disco).toHaveAttribute("aria-hidden", "true");
    expect(disco).not.toHaveAttribute("aria-label");
  });

  it("repassa tamanho, id e data-*", () => {
    render(<Simbolo tamanho={52} id="canto-simbolo" data-testid="simbolo" />);
    const el = screen.getByTestId("simbolo");
    expect(el).toHaveAttribute("id", "canto-simbolo");
    expect(el.style.width).toBe("52px");
    expect(el.style.height).toBe("52px");
  });
});

/* ---------- o desenho novo ("Traço VIA") ----------
   O jsdom não aplica o CSS: o desenho é conferido pela estrutura do SVG e pelas regras
   do próprio Simbolo.module.css (lidas como texto). O visual em si é conferido em print. */

type Regra = { seletores: string[]; decl: Record<string, string> };

function regras(texto: string): Regra[] {
  const limpo = texto.replace(/\/\*[\s\S]*?\*\//g, "");
  const lista: Regra[] = [];
  for (const m of limpo.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const seletores = m[1]
      .split(",")
      .map((x) => x.trim().replace(/\s+/g, " "))
      .filter(Boolean);
    const decl: Record<string, string> = {};
    for (const d of m[2].split(";")) {
      const i = d.indexOf(":");
      if (i > 0) decl[d.slice(0, i).trim()] = d.slice(i + 1).trim().replace(/\s+/g, " ");
    }
    lista.push({ seletores, decl });
  }
  return lista;
}

const [cssNormal, cssReduzido = ""] = css.split("@media (prefers-reduced-motion: reduce)");
const NORMAL = regras(cssNormal);
const REDUZIDO = regras(cssReduzido);

function declaracoes(lista: Regra[], seletor: string): Record<string, string> {
  return Object.assign({}, ...lista.filter((r) => r.seletores.includes(seletor)).map((r) => r.decl));
}

const MARCAS = ["olho", "v", "corre", "check", "pontos"] as const;
const ACESAS: Record<EstadoSimbolo, readonly (typeof MARCAS)[number][]> = {
  dormindo: ["olho"],
  acordada: ["v"],
  carregando: ["v", "corre"],
  check: ["check"],
  fala: ["pontos"],
};

describe("Simbolo: o desenho Traço VIA", () => {
  it("é um quadrado arredondado (30%), nunca um círculo", () => {
    expect(declaracoes(NORMAL, ".simbolo")["border-radius"]).toBe("30%");
    expect(css).not.toMatch(/border-radius:\s*50%/);
    expect(css).not.toMatch(/border-radius:\s*999/);
  });

  it("o VIA é o do kit oficial, sem mudar um número", () => {
    const doKit = [...iconeDoKit.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    expect(doKit).toHaveLength(3);
    expect(CAMINHOS_VIA).toEqual(doKit);
  });

  it("de 40 px para cima desenha o VIA; abaixo, o V (com folga para o lado medido na tela)", () => {
    expect(LADO_MINIMO_VIA).toBe(40);
    for (const [tamanho, desenho] of [
      [20, "v"],
      [28, "v"],
      [36, "v"],
      [37.9, "v"],
      // O avatar de 40 px medido no meio de uma escala de entrada.
      [39.4, "via"],
      [40, "via"],
      [52, "via"],
      [96, "via"],
      [144, "via"],
    ] as const) {
      expect(desenhoDoSimbolo(tamanho), `${tamanho} px`).toBe(desenho);
      const { container, unmount } = render(<Simbolo tamanho={tamanho} />);
      const raiz = container.firstElementChild;
      expect(raiz).toHaveAttribute("data-desenho", desenho);
      const v = container.querySelector("[data-marca='v']");
      if (desenho === "v") {
        expect(v?.tagName).toBe("path");
        expect(v).toHaveAttribute("d", TRACOS_SIMBOLO.v);
        expect(container.querySelector("[data-marca='corre']")).toHaveAttribute("d", TRACOS_SIMBOLO.v);
        expect(container.querySelector("clipPath")).toBeNull();
      } else {
        expect(v?.tagName).toBe("g");
      }
      unmount();
    }
  });

  it("o VIA: cheio, no lugar dele, e o traço do carregando recortado pela forma das letras", () => {
    const { container } = render(<Simbolo tamanho={52} />);
    const v = container.querySelector("[data-marca='v']");
    // Filhos diretos do SVG: é assim que o hover do botão do canto (`.marca > :not(.pontos)`) os apaga.
    const svg = container.querySelector("svg");
    expect(v?.parentElement).toBe(svg);
    expect(container.querySelector("[data-marca='corre']")?.parentElement).toBe(svg);
    const lugar = v?.querySelector(":scope > g");
    expect(lugar).toHaveAttribute("transform", LUGAR_VIA);
    expect([...(lugar?.querySelectorAll("path") ?? [])].map((p) => p.getAttribute("d"))).toEqual([...CAMINHOS_VIA]);
    // Cheio: nenhum traço no VIA.
    expect(v?.querySelector("[stroke-width]")).toBeNull();

    const corre = container.querySelector("[data-marca='corre']");
    expect(corre?.tagName).toBe("g");
    const traco = corre?.querySelector("path");
    expect(traco).toHaveAttribute("d", MEIO_VIA);
    expect(traco).toHaveAttribute("pathLength", "100");
    expect(traco).toHaveAttribute("stroke-width", "10");
    expect(traco?.closest(`[transform='${LUGAR_VIA}']`)).not.toBeNull();
    const url = traco?.parentElement?.getAttribute("clip-path");
    const id = url?.match(/^url\(#([\w-]+)\)$/)?.[1];
    expect(id).toBeTruthy();
    const recorte = container.querySelector(`clipPath[id='${id}']`);
    expect([...(recorte?.querySelectorAll("path") ?? [])].map((p) => p.getAttribute("d"))).toEqual([...CAMINHOS_VIA]);
  });

  it("o VIA fica no meio do quadrado, com 68% da largura (o protótipo aprovado)", () => {
    const [tx, ty, k] = (LUGAR_VIA.match(/-?[\d.]+/g) ?? []).map(Number);
    // A caixa do VIA no kit: 107,083 x 57,064.
    const centroX = tx + (k * 107.083) / 2;
    const centroY = ty + (k * 57.064) / 2;
    expect(Math.abs(centroX - 50)).toBeLessThan(0.5);
    expect(Math.abs(centroY - 50)).toBeLessThan(0.6);
    expect((k * 107.083) / 100).toBeCloseTo(0.68, 2);
  });

  it("o traço do VIA é um caminho só (o tracejado não recomeça a cada letra)", () => {
    expect(MEIO_VIA.match(/M/g)).toHaveLength(1);
  });

  it("cada símbolo tem o seu recorte (o voo e o destino ficam na tela juntos)", () => {
    const { container } = render(
      <>
        <Simbolo tamanho={96} estado="carregando" />
        <Simbolo tamanho={96} estado="carregando" />
      </>,
    );
    const ids = [...container.querySelectorAll("clipPath")].map((c) => c.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const svg of container.querySelectorAll("svg")) {
      const id = svg.querySelector("clipPath")?.id;
      expect(svg.querySelector("[clip-path]")).toHaveAttribute("clip-path", `url(#${id})`);
    }
  });

  it("ViaDoKit: o VIA cheio no lugar dele, para outros quadrados de 100", () => {
    const { container } = render(
      <svg viewBox="0 0 100 100">
        <ViaDoKit data-testid="via" transform="scale(2)" />
      </svg>,
    );
    const g = container.querySelector("[data-testid='via']");
    // O lugar é sempre o do kit, mesmo com outro `transform`.
    expect(g).toHaveAttribute("transform", LUGAR_VIA);
    expect([...(g?.querySelectorAll("path") ?? [])].map((p) => p.getAttribute("d"))).toEqual([...CAMINHOS_VIA]);
  });

  it("desenha o olho fechado, o check e os três pontos (iguais no VIA e no V)", () => {
    const { container } = render(<Simbolo tamanho={52} />);
    const marca = (m: string) => container.querySelector(`[data-marca='${m}']`);
    expect(container.querySelector("svg")).toHaveAttribute("viewBox", "0 0 100 100");
    expect(marca("olho")).toHaveAttribute("d", "M33 55Q50 67 67 55");
    expect(marca("check")).toHaveAttribute("d", "M29 52L44 67L71 35");
    expect(marca("check")).toHaveAttribute("pathLength", "100");
    const pequeno = render(<Simbolo tamanho={20} />).container;
    expect(pequeno.querySelector("[data-marca='corre']")).toHaveAttribute("pathLength", "100");
    const pontos = [...(marca("pontos")?.querySelectorAll("circle") ?? [])].map((c) => [
      c.getAttribute("cx"),
      c.getAttribute("cy"),
      c.getAttribute("r"),
    ]);
    expect(pontos).toEqual([
      ["31", "52", "7"],
      ["50", "52", "7"],
      ["69", "52", "7"],
    ]);
    expect(container.querySelectorAll("circle")).toHaveLength(3);
  });

  it.each(ESTADOS_SIMBOLO)("estado %s acende só a marca dele", (estado) => {
    const { container } = render(<Simbolo estado={estado} />);
    expect(container.firstElementChild).toHaveAttribute("data-estado", estado);
    for (const m of MARCAS) {
      const d = declaracoes(NORMAL, `.simbolo[data-estado='${estado}'] .${m}`);
      if (ACESAS[estado].includes(m)) expect(d.opacity, `${estado} .${m}`).toBe("1");
      else expect(d.opacity, `${estado} .${m}`).toBeUndefined();
    }
    // Sem estado, todas as marcas ficam apagadas.
    for (const m of MARCAS) expect(declaracoes(NORMAL, `.${m}`).opacity ?? "0").toBe("0");
  });

  it("cores: navy acordada, cinza dormindo com o olho no token do sono, marcas em ciano", () => {
    expect(declaracoes(NORMAL, ".simbolo").background).toBe("var(--via-tinta)");
    expect(declaracoes(NORMAL, ".simbolo[data-estado='dormindo']").background).toBe("var(--via-linha-forte)");
    expect(declaracoes(NORMAL, ".olho").stroke).toBe("var(--via-simbolo-sono)");
    for (const m of ["v", "corre", "check"]) expect(declaracoes(NORMAL, `.${m}`).stroke).toBe("var(--via-ciano)");
    expect(declaracoes(NORMAL, ".pontos").fill).toBe("var(--via-ciano)");
    // O VIA é cheio, sem traço.
    const via = declaracoes(NORMAL, ".simbolo[data-desenho='via'] .v");
    expect(via.fill).toBe("var(--via-ciano)");
    expect(via.stroke).toBe("none");
  });

  it("carregando: o desenho vira trilho a 22% (no VIA e no V)", () => {
    const trilho = declaracoes(NORMAL, ".simbolo[data-estado='carregando'] .v");
    expect(trilho["stroke-opacity"]).toBe("0.22");
    expect(trilho["fill-opacity"]).toBe("0.22");
    expect(declaracoes(NORMAL, ".simbolo[data-estado='carregando'] .corre").opacity).toBe("1");
    // A troca de estado cruza o trilho também no VIA cheio.
    expect(declaracoes(NORMAL, ".v").transition).toMatch(/fill-opacity 0\.28s/);
  });

  it("carregando no V: um trecho de 34 corre por ele em 1,3 s", () => {
    expect(declaracoes(NORMAL, ".corre")["stroke-dasharray"]).toBe("34 66");
    expect(declaracoes(NORMAL, ".simbolo[data-desenho='v'][data-estado='carregando'] .corre").animation).toMatch(
      /^corre 1\.3s var\(--via-ease-travessia\) infinite$/,
    );
    // O V que corre não anima no VIA.
    expect(declaracoes(NORMAL, ".simbolo[data-estado='carregando'] .corre").animation).toBeUndefined();
  });

  it("carregando no VIA: aceso, apaga, se escreve e fica pronto, em laço de 2,2 s", () => {
    expect(declaracoes(NORMAL, ".desenho")["stroke-dasharray"]).toBe("100 101");
    // Parado, o traço cobre o VIA inteiro: o laço começa igual ao acordada.
    expect(declaracoes(NORMAL, ".desenho")["stroke-dashoffset"]).toBe("0");
    expect(declaracoes(NORMAL, ".simbolo[data-estado='carregando'] .desenho").animation).toBe(
      "desenha 2.2s cubic-bezier(0.45, 0.05, 0.35, 1) infinite",
    );
    const bloco = cssNormal.match(/@keyframes desenha \{([\s\S]*?)\n\}/)?.[1] ?? "";
    const passo = (p: string) => declaracoes(regras(bloco), p);
    const quadro = (p: string) => [passo(p)["stroke-dashoffset"], passo(p).opacity];
    expect(quadro("0%")).toEqual(["0", "1"]); // aceso, como o acordada
    expect(quadro("18%")).toEqual(["0", "0"]); // apagou
    expect(quadro("18.5%")).toEqual(["100", "0"]); // voltou ao começo, ainda apagado
    expect(quadro("19%")).toEqual(["100", "1"]); // nada desenhado: reacender não aparece
    expect(quadro("78%")).toEqual(["0", "1"]); // escrito
    expect(quadro("100%")).toEqual(["0", "1"]); // fica pronto até o laço recomeçar
  });

  it("saindo do carregando (menos para o acordada), o traço congela onde estava, sem piscar o VIA inteiro", () => {
    const laco = declaracoes(NORMAL, ".simbolo[data-estado='carregando'] .desenho").animation;
    for (const estado of ["check", "dormindo", "fala"]) {
      // O mesmo laço, parado: trocar só o play-state não reinicia a animação.
      expect(declaracoes(NORMAL, `.simbolo[data-estado='${estado}'] .desenho`).animation, estado).toBe(`${laco} paused`);
    }
    // No acordada não há laço: o traço volta ao VIA inteiro (o mesmo desenho do acordada).
    expect(declaracoes(NORMAL, ".simbolo[data-estado='acordada'] .desenho").animation).toBeUndefined();
  });

  it("acordada ↔ carregando no VIA: só opacidade, sem um segundo VIA mudando de tamanho por cima", () => {
    // Apagado no acordada, o traço já fica do tamanho do VIA (os outros estados encolhem os dois juntos).
    expect(declaracoes(NORMAL, ".simbolo[data-desenho='via'][data-estado='acordada'] .corre").scale).toBe("1");
    expect(declaracoes(NORMAL, ".simbolo[data-estado='carregando'] .corre").scale).toBe("1");
    expect(declaracoes(NORMAL, ".simbolo[data-estado='acordada'] .v").scale).toBe("1");
  });

  it("check: o traço se desenha de 100 a 0 com um pulso curto", () => {
    expect(declaracoes(NORMAL, ".check")["stroke-dashoffset"]).toBe("100");
    expect(declaracoes(NORMAL, ".simbolo[data-estado='check'] .check")["stroke-dashoffset"]).toBe("0");
    expect(declaracoes(NORMAL, ".simbolo[data-estado='check']").animation).toMatch(/^pulso /);
  });

  it("digitando: os três pontos pulam em sequência (0, 0,14 e 0,28 s)", () => {
    const base = ".simbolo[data-estado='fala'][data-digitando] .pontos circle";
    expect(declaracoes(NORMAL, base).animation).toMatch(/^pula 1\.1s /);
    expect(declaracoes(NORMAL, `${base}:nth-child(2)`)["animation-delay"]).toBe("0.14s");
    expect(declaracoes(NORMAL, `${base}:nth-child(3)`)["animation-delay"]).toBe("0.28s");
  });

  it("movimento reduzido: sem laço nem transição; carregando mostra o VIA (ou o V) inteiro", () => {
    const tudo = declaracoes(REDUZIDO, ".simbolo *");
    expect(tudo.animation).toBe("none !important");
    expect(tudo.transition).toBe("none !important");
    expect(declaracoes(REDUZIDO, ".simbolo").animation).toBe("none !important");
    const trilho = declaracoes(REDUZIDO, ".simbolo[data-estado='carregando'] .v");
    expect(trilho["stroke-opacity"]).toBe("1");
    expect(trilho["fill-opacity"]).toBe("1");
    expect(declaracoes(REDUZIDO, ".simbolo[data-estado='carregando'] .corre").opacity).toBe("0");
  });

  it("sem `transform` na raiz (o voo centra com `translate`)", () => {
    expect(declaracoes(NORMAL, ".simbolo").transform).toBeUndefined();
    expect(cssNormal).not.toMatch(/@keyframes pulso[^}]*transform/);
  });

  it.each([
    [20, "12"],
    [28, "11"],
    [36, "10"],
  ])("o V tem traço mais grosso nos tamanhos pequenos (%i px → %s)", (tamanho, espessura) => {
    const { container } = render(<Simbolo tamanho={tamanho} />);
    expect(container.querySelector("[data-marca='v']")).toHaveAttribute("stroke-width", espessura);
  });

  it.each([40, 44, 52, 144])("o VIA não engrossa (%i px): cheio, como no kit; o check fica com 10", (tamanho) => {
    const { container } = render(<Simbolo tamanho={tamanho} />);
    expect(container.querySelector("[data-marca='v'] [stroke-width]")).toBeNull();
    expect(container.querySelector("[data-marca='check']")).toHaveAttribute("stroke-width", "10");
  });
});

