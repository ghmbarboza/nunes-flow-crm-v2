import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ListaComBarras, type ItemDaLista } from "./ListaComBarras";

const item = (nome: string, valor: number, extra: Partial<ItemDaLista> = {}): ItemDaLista => ({
  chave: nome, nome, valor, principal: String(valor), parte: "x%", descricao: `${nome}: ${valor}`, ...extra,
});

describe("ListaComBarras", () => {
  it("a barra é relativa à maior; a maior enche a linha", () => {
    render(<ListaComBarras rotulo="Leads por origem" itens={[item("WhatsApp", 40), item("Site", 10), item("Nada", 0)]} />);
    const barras = screen.getAllByTestId("lista-barra");
    expect(barras.map((b) => b.style.width)).toEqual(["100%", "25%", "0%"]);
    expect(screen.getByRole("list", { name: "Leads por origem" })).toBeInTheDocument();
  });

  it("cada linha tem a frase inteira para leitor de tela", () => {
    render(<ListaComBarras rotulo="Etapas" itens={[item("Proposta", 3, { descricao: "Proposta: 3 negócios, R$ 900, 30% do total" })]} />);
    expect(screen.getByRole("listitem")).toHaveTextContent("Proposta: 3 negócios, R$ 900, 30% do total");
  });

  it("linha que não é categoria de verdade fica com a barra cinza", () => {
    render(<ListaComBarras rotulo="Origens" itens={[item("Site", 5), item("Outras origens", 2, { apagado: true })]} />);
    const [site, outras] = screen.getAllByTestId("lista-barra");
    expect(outras.className).not.toBe(site.className);
    expect(outras.className).toContain(site.className);
  });

  it("todas zeradas: nenhuma barra cresce", () => {
    render(<ListaComBarras rotulo="Origens" itens={[item("A", 0), item("B", 0)]} />);
    expect(screen.getAllByTestId("lista-barra").map((b) => b.style.width)).toEqual(["0%", "0%"]);
  });

  describe("as barras enchem quando a lista aparece", () => {
    const original = globalThis.IntersectionObserver;
    afterEach(() => {
      globalThis.IntersectionObserver = original;
    });

    it("sem IntersectionObserver (teste, navegador antigo), a lista já nasce visível", () => {
      globalThis.IntersectionObserver = undefined as unknown as typeof IntersectionObserver;
      render(<ListaComBarras rotulo="Origens" itens={[item("Site", 5)]} />);
      expect(screen.getByRole("list", { name: "Origens" })).toHaveAttribute("data-visivel");
    });

    it("fora da tela, espera; ao aparecer, marca a lista e cada barra leva a sua vez na cascata", () => {
      let avisar: (visivel: boolean) => void = () => {};
      globalThis.IntersectionObserver = class {
        constructor(cb: IntersectionObserverCallback) {
          avisar = (visivel) => cb([{ isIntersecting: visivel } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      } as unknown as typeof IntersectionObserver;
      render(<ListaComBarras rotulo="Origens" itens={[item("Site", 5), item("WhatsApp", 3)]} />);
      const lista = screen.getByRole("list", { name: "Origens" });
      expect(lista).not.toHaveAttribute("data-visivel");
      act(() => avisar(false));
      expect(lista).not.toHaveAttribute("data-visivel");
      act(() => avisar(true));
      expect(lista).toHaveAttribute("data-visivel");
      expect(screen.getAllByTestId("lista-barra").map((b) => b.style.getPropertyValue("--i"))).toEqual(["0", "1"]);
    });

    it("antes de imprimir, a lista fora da tela fica visível (a impressão não rola a página)", () => {
      globalThis.IntersectionObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      } as unknown as typeof IntersectionObserver;
      render(<ListaComBarras rotulo="Origens" itens={[item("Site", 5)]} />);
      const lista = screen.getByRole("list", { name: "Origens" });
      expect(lista).not.toHaveAttribute("data-visivel");
      act(() => {
        window.dispatchEvent(new Event("beforeprint"));
      });
      expect(lista).toHaveAttribute("data-visivel");
    });
  });
});
