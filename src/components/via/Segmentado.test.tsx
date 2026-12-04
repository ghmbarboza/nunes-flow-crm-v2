import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { Segmentado } from "./Segmentado";

const OPCOES = [
  { valor: "tudo", rotulo: "Tudo" },
  { valor: "7", rotulo: "7 dias" },
  { valor: "30", rotulo: "30 dias", total: 1234 },
];

function Controlado({ aoMudar }: { aoMudar?: (v: string) => void }) {
  const [valor, setValor] = useState("tudo");
  return (
    <Segmentado
      rotulo="Período"
      opcoes={OPCOES}
      valor={valor}
      aoMudar={(v) => {
        setValor(v);
        aoMudar?.(v);
      }}
      testId="periodo"
    />
  );
}

describe("Segmentado", () => {
  it("é um grupo de rádio com nome, e só a opção escolhida entra no Tab", () => {
    render(<Controlado />);
    const grupo = screen.getByRole("radiogroup", { name: "Período" });
    expect(grupo).toHaveAttribute("data-testid", "periodo");
    const opcoes = within(grupo).getAllByRole("radio");
    expect(opcoes.map((o) => o.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(opcoes.map((o) => o.tabIndex)).toEqual([0, -1, -1]);
  });

  it("o clique escolhe na hora e avisa quem usa", () => {
    const aoMudar = vi.fn();
    render(<Controlado aoMudar={aoMudar} />);
    fireEvent.click(screen.getByRole("radio", { name: "7 dias" }));
    expect(screen.getByRole("radio", { name: "7 dias" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Tudo" })).toHaveAttribute("aria-checked", "false");
    expect(aoMudar).toHaveBeenCalledWith("7");
  });

  it("as setas andam entre as opções, dão a volta e levam o foco junto", () => {
    const aoMudar = vi.fn();
    render(<Controlado aoMudar={aoMudar} />);
    const grupo = screen.getByRole("radiogroup", { name: "Período" });
    fireEvent.keyDown(grupo, { key: "ArrowLeft" });
    expect(screen.getByRole("radio", { name: /30 dias/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /30 dias/ })).toHaveFocus();
    fireEvent.keyDown(grupo, { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "Tudo" })).toHaveAttribute("aria-checked", "true");
    expect(aoMudar.mock.calls.map((c) => c[0])).toEqual(["30", "tudo"]);
  });

  it("mostra o total da opção, no formato do Brasil, e o leitor de tela ouve os dois separados", () => {
    render(<Controlado />);
    const opcao = screen.getByRole("radio", { name: "30 dias, 1.234" });
    expect(opcao).toHaveTextContent("1.234");
  });

  it("Home e End vão às pontas; as setas de cima e de baixo andam também", () => {
    render(<Controlado />);
    const grupo = screen.getByRole("radiogroup", { name: "Período" });
    fireEvent.keyDown(grupo, { key: "End" });
    expect(screen.getByRole("radio", { name: /30 dias/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(grupo, { key: "Home" });
    expect(screen.getByRole("radio", { name: "Tudo" })).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(grupo, { key: "ArrowDown" });
    expect(screen.getByRole("radio", { name: "7 dias" })).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(grupo, { key: "ArrowUp" });
    expect(screen.getByRole("radio", { name: "Tudo" })).toHaveAttribute("aria-checked", "true");
  });

  it("Alt, Ctrl, Cmd e Shift com a seta ficam com o navegador (Alt + seta é voltar)", () => {
    const aoMudar = vi.fn();
    render(<Controlado aoMudar={aoMudar} />);
    const grupo = screen.getByRole("radiogroup", { name: "Período" });
    for (const mod of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
      fireEvent.keyDown(grupo, { key: "ArrowRight", [mod]: true });
    }
    expect(aoMudar).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: "Tudo" })).toHaveAttribute("aria-checked", "true");
  });

  it("clicar na opção já escolhida não avisa de novo", () => {
    const aoMudar = vi.fn();
    render(<Controlado aoMudar={aoMudar} />);
    fireEvent.click(screen.getByRole("radio", { name: "Tudo" }));
    expect(aoMudar).not.toHaveBeenCalled();
  });

  it("sem nenhuma opção escolhida, a primeira entra no Tab (o grupo não some do teclado)", () => {
    render(<Segmentado rotulo="Status" opcoes={OPCOES} valor={"outro" as string} aoMudar={() => {}} />);
    expect(screen.getAllByRole("radio").map((o) => o.tabIndex)).toEqual([0, -1, -1]);
  });

  it("tocar e voltar ao valor da tela zera o que estava a caminho: uma mudança de fora depois volta a mandar", () => {
    const aoMudar = vi.fn();
    const { rerender } = render(<Segmentado rotulo="Período" opcoes={OPCOES} valor="tudo" aoMudar={aoMudar} />);
    fireEvent.click(screen.getByRole("radio", { name: "7 dias" }));
    fireEvent.click(screen.getByRole("radio", { name: "Tudo" }));
    // A tela juntou os dois toques e ficou em "tudo"; depois, algo de fora escolhe 7 dias.
    act(() => rerender(<Segmentado rotulo="Período" opcoes={OPCOES} valor="7" aoMudar={aoMudar} />));
    expect(screen.getByRole("radio", { name: "7 dias" })).toHaveAttribute("aria-checked", "true");
  });

  it("dois toques rápidos: a resposta do primeiro, chegando depois, não puxa a escolha de volta", () => {
    const aoMudar = vi.fn();
    const { rerender } = render(<Segmentado rotulo="Período" opcoes={OPCOES} valor="tudo" aoMudar={aoMudar} />);
    fireEvent.click(screen.getByRole("radio", { name: "7 dias" }));
    fireEvent.click(screen.getByRole("radio", { name: /30 dias/ }));
    expect(aoMudar.mock.calls.map((c) => c[0])).toEqual(["7", "30"]);
    // A tela responde ao primeiro toque só agora: a escolha continua no segundo.
    act(() => rerender(<Segmentado rotulo="Período" opcoes={OPCOES} valor="7" aoMudar={aoMudar} />));
    expect(screen.getByRole("radio", { name: /30 dias/ })).toHaveAttribute("aria-checked", "true");
    act(() => rerender(<Segmentado rotulo="Período" opcoes={OPCOES} valor="30" aoMudar={aoMudar} />));
    expect(screen.getByRole("radio", { name: /30 dias/ })).toHaveAttribute("aria-checked", "true");
    // Depois disso, uma mudança de fora volta a mandar.
    act(() => rerender(<Segmentado rotulo="Período" opcoes={OPCOES} valor="tudo" aoMudar={aoMudar} />));
    expect(screen.getByRole("radio", { name: "Tudo" })).toHaveAttribute("aria-checked", "true");
  });

  it("cada opção pode levar o próprio testid", () => {
    render(
      <Segmentado
        rotulo="Seção"
        opcoes={[{ valor: "a", rotulo: "A", testId: "secao-a" }, { valor: "b", rotulo: "B" }]}
        valor="a"
        aoMudar={() => {}}
      />,
    );
    expect(screen.getByTestId("secao-a")).toHaveAccessibleName("A");
    expect(screen.getByRole("radio", { name: "B" })).not.toHaveAttribute("data-testid");
  });

  it("cada opção pode ser alvo do cursor da assistente, e o clique dele escolhe", () => {
    const aoMudar = vi.fn();
    render(
      <Segmentado
        rotulo="Seção"
        opcoes={[{ valor: "a", rotulo: "A" }, { valor: "b", rotulo: "B", alvo: "ia-aba-conhecimento" }]}
        valor="a"
        aoMudar={aoMudar}
      />,
    );
    const b = document.querySelector<HTMLElement>('[data-assistente-alvo="ia-aba-conhecimento"]');
    expect(b).toBe(screen.getByRole("radio", { name: "B" }));
    expect(screen.getByRole("radio", { name: "A" })).not.toHaveAttribute("data-assistente-alvo");
    // O cursor clica com o evento de verdade (click), não com o mousedown das abas do Radix.
    act(() => b!.click());
    expect(aoMudar).toHaveBeenCalledWith("b");
  });

  it("a escolha que vem de fora vale também", () => {
    const { rerender } = render(<Segmentado rotulo="Status" opcoes={OPCOES} valor="tudo" aoMudar={() => {}} />);
    rerender(<Segmentado rotulo="Status" opcoes={OPCOES} valor="30" aoMudar={() => {}} />);
    expect(screen.getByRole("radio", { name: /30 dias/ })).toHaveAttribute("aria-checked", "true");
  });
});

// O jsdom não mede: as caixas são simuladas. Cada opção tem 100 px, uma ao lado da outra,
// e o grupo mostra 250 px (o celular, em que o grupo rola de lado).
describe("Segmentado no celular, quando as opções não cabem", () => {
  const SEIS = ["a", "b", "c", "d", "e", "f"].map((v) => ({ valor: v, rotulo: v.toUpperCase() }));
  const props = ["offsetLeft", "offsetWidth", "clientWidth", "scrollWidth"] as const;
  const originais = props.map((p) => [p, Object.getOwnPropertyDescriptor(HTMLElement.prototype, p)] as const);
  let largura = 250;
  const opcoesDe = (el: HTMLElement) => Array.from(el.parentElement?.querySelectorAll('[role="radio"]') ?? []);

  beforeEach(() => {
    largura = 250;
    Object.defineProperty(HTMLElement.prototype, "offsetLeft", {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute("role") === "radio" ? opcoesDe(this).indexOf(this) * 100 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute("role") === "radio" ? 100 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute("role") === "radiogroup" ? largura : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute("role") === "radiogroup" ? this.querySelectorAll('[role="radio"]').length * 100 : 0;
      },
    });
  });
  afterEach(() => {
    for (const [p, d] of originais) {
      if (d) Object.defineProperty(HTMLElement.prototype, p, d);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[p];
    }
  });

  const grupo = () => screen.getByRole("radiogroup", { name: "Aba" });
  /** A opção cabe inteira na faixa à vista do grupo. */
  const aVista = (rotulo: string) => {
    const el = screen.getByRole("radio", { name: rotulo });
    const g = grupo();
    return el.offsetLeft >= g.scrollLeft && el.offsetLeft + el.offsetWidth <= g.scrollLeft + g.clientWidth;
  };

  it("a escolhida que vem do endereço, ao abrir, fica à vista (só o grupo rola, não a página)", () => {
    const rolouAPagina = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const original = Element.prototype.scrollIntoView;
    const rolouAte = vi.fn();
    Element.prototype.scrollIntoView = rolouAte;
    try {
      render(<Segmentado rotulo="Aba" opcoes={SEIS} valor="f" aoMudar={() => {}} />);
      expect(grupo().scrollLeft).toBeGreaterThan(0);
      expect(aVista("F")).toBe(true);
      expect(rolouAte).not.toHaveBeenCalled();
      expect(rolouAPagina).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
      rolouAPagina.mockRestore();
    }
  });

  it("a escolha que muda de fora também vem à vista", () => {
    const { rerender } = render(<Segmentado rotulo="Aba" opcoes={SEIS} valor="a" aoMudar={() => {}} />);
    expect(grupo().scrollLeft).toBe(0);
    act(() => rerender(<Segmentado rotulo="Aba" opcoes={SEIS} valor="e" aoMudar={() => {}} />));
    expect(aVista("E")).toBe(true);
    act(() => rerender(<Segmentado rotulo="Aba" opcoes={SEIS} valor="a" aoMudar={() => {}} />));
    expect(grupo().scrollLeft).toBe(0);
    expect(aVista("A")).toBe(true);
  });

  it("o tocar e as setas trazem a escolhida para a faixa", () => {
    render(<Segmentado rotulo="Aba" opcoes={SEIS} valor="a" aoMudar={() => {}} />);
    fireEvent.keyDown(grupo(), { key: "End" });
    expect(aVista("F")).toBe(true);
    fireEvent.keyDown(grupo(), { key: "Home" });
    expect(aVista("A")).toBe(true);
  });

  it("o lado com mais opções fica marcado (o esmaecido), e a marca some no fim", () => {
    render(<Segmentado rotulo="Aba" opcoes={SEIS} valor="a" aoMudar={() => {}} />);
    const g = grupo();
    expect(g).toHaveAttribute("data-mais-depois");
    expect(g).not.toHaveAttribute("data-mais-antes");
    g.scrollLeft = 200;
    fireEvent.scroll(g);
    expect(g).toHaveAttribute("data-mais-antes");
    expect(g).toHaveAttribute("data-mais-depois");
    g.scrollLeft = 350;
    fireEvent.scroll(g);
    expect(g).toHaveAttribute("data-mais-antes");
    expect(g).not.toHaveAttribute("data-mais-depois");
  });

  it("a escolhida não fica debaixo do esmaecido: a folga da rolagem é a largura dele (32 px)", () => {
    // C (200 a 300) cabe na faixa de 310 px, mas os últimos 32 px dela são o esmaecido.
    largura = 310;
    const { rerender } = render(<Segmentado rotulo="Aba" opcoes={SEIS} valor="a" aoMudar={() => {}} />);
    const g = grupo();
    act(() => rerender(<Segmentado rotulo="Aba" opcoes={SEIS} valor="c" aoMudar={() => {}} />));
    const c = screen.getByRole("radio", { name: "C" });
    expect(g).toHaveAttribute("data-mais-depois");
    expect(g.scrollLeft + g.clientWidth - (c.offsetLeft + c.offsetWidth)).toBeGreaterThanOrEqual(32);
    // Do outro lado: com o grupo rolado até 80, B (100 a 200) está à vista, mas debaixo do
    // esmaecido da esquerda; escolhida, ela fica 32 px depois da borda.
    g.scrollLeft = 80;
    fireEvent.scroll(g);
    act(() => rerender(<Segmentado rotulo="Aba" opcoes={SEIS} valor="b" aoMudar={() => {}} />));
    const b = screen.getByRole("radio", { name: "B" });
    expect(b.offsetLeft - g.scrollLeft).toBeGreaterThanOrEqual(32);
    // Na ponta não há esmaecido: A volta ao começo do grupo.
    act(() => rerender(<Segmentado rotulo="Aba" opcoes={SEIS} valor="a" aoMudar={() => {}} />));
    expect(g.scrollLeft).toBe(0);
    expect(g).not.toHaveAttribute("data-mais-antes");
    // E o CSS esmaece os mesmos 32 px.
    const css = lerCss("components/via/Segmentado.module.css");
    const celular = css.slice(css.indexOf("@media (max-width: 639px)"));
    expect(bloco(celular, ".grupo[data-mais-depois]")).toContain("calc(100% - 32px)");
    expect(bloco(celular, ".grupo[data-mais-antes]")).toContain("calc(100% - 32px)");
  });

  it("quando tudo cabe, nada esmaece nem rola", () => {
    largura = 600;
    render(<Segmentado rotulo="Aba" opcoes={SEIS} valor="f" aoMudar={() => {}} />);
    expect(grupo().scrollLeft).toBe(0);
    expect(grupo()).not.toHaveAttribute("data-mais-antes");
    expect(grupo()).not.toHaveAttribute("data-mais-depois");
  });

  it("o CSS esmaece o lado marcado com mask-image, só no celular", () => {
    const css = lerCss("components/via/Segmentado.module.css");
    const celular = css.slice(css.indexOf("@media (max-width: 639px)"));
    expect(bloco(celular, ".grupo[data-mais-depois]")).toMatch(/(^|\s)mask-image: linear-gradient\(to right/);
    expect(bloco(celular, ".grupo[data-mais-antes]")).toMatch(/(^|\s)mask-image: linear-gradient\(to left/);
    expect(bloco(celular, ".grupo[data-mais-antes][data-mais-depois]")).toContain("mask-image");
    expect(css.indexOf(".grupo[data-mais-depois]")).toBeGreaterThan(css.indexOf("@media (max-width: 639px)"));
  });
});
