import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANUNCIO_NOVIDADE, BotaoDoCanto } from "./BotaoDoCanto";
import estilos from "./Assistente.module.css";

function montar(props: { novidade?: boolean; numero?: string | null; mostrar?: boolean } = {}) {
  return render(
    <MemoryRouter>
      <BotaoDoCanto mostrar={props.mostrar ?? true} novidade={props.novidade ?? false} numero={props.numero} onAbrir={() => {}} />
    </MemoryRouter>,
  );
}

const botao = () => screen.getByTestId("assistente-abrir");

describe("BotaoDoCanto: o número do Seu dia", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sem número: o nome de sempre e o ponto de novidade como antes", () => {
    montar({ novidade: true });
    expect(botao()).toHaveAccessibleName("Fale com a assistente");
    expect(within(botao()).getByTestId("canto-novidade")).toBeInTheDocument();
    expect(within(botao()).queryByTestId("canto-numero")).toBeNull();
  });

  it("com número: o número no lugar do ponto, navy com o texto branco, e o ponto não aparece", () => {
    montar({ novidade: true, numero: "3" });
    const numero = within(botao()).getByTestId("canto-numero");
    expect(numero).toHaveTextContent("3");
    expect(numero).toHaveClass(estilos.cantoNumero);
    // O número é decoração: quem lê é o nome do botão.
    expect(numero).toHaveAttribute("aria-hidden", "true");
    expect(within(botao()).queryByTestId("canto-novidade")).toBeNull();
  });

  it("com número e sem novidade, o número aparece do mesmo jeito", () => {
    montar({ numero: "1" });
    expect(within(botao()).getByTestId("canto-numero")).toHaveTextContent("1");
  });

  it.each([
    ["1", "Fale com a assistente. 1 coisa esperando você."],
    ["3", "Fale com a assistente. 3 coisas esperando você."],
    ["9", "Fale com a assistente. 9 coisas esperando você."],
    ["9+", "Fale com a assistente. Mais de 9 coisas esperando você."],
  ])("o número %s entra no nome do botão", (numero, nome) => {
    montar({ numero });
    expect(botao()).toHaveAccessibleName(nome);
    expect(botao().getAttribute("aria-label")).not.toMatch(/—/);
  });

  it("número nulo ou vazio: sem número e o nome de sempre", () => {
    const { unmount } = montar({ numero: null });
    expect(botao()).toHaveAccessibleName("Fale com a assistente");
    expect(within(botao()).queryByTestId("canto-numero")).toBeNull();
    unmount();
    montar({ numero: "" });
    expect(botao()).toHaveAccessibleName("Fale com a assistente");
  });

  it("o anúncio de novidade continua com o número no lugar do ponto", () => {
    montar({ novidade: true, numero: "2" });
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(screen.getByRole("status")).toHaveTextContent(ANUNCIO_NOVIDADE);
  });

  it("o número entra com a mola só na primeira aparição: nas voltas do botão (painel, tour, voo), ele já estava lá", () => {
    const ui = (mostrar: boolean, numero: string | null) => (
      <MemoryRouter>
        <BotaoDoCanto mostrar={mostrar} novidade={false} numero={numero} onAbrir={() => {}} />
      </MemoryRouter>
    );
    // O número chega depois do botão: é a primeira aparição dele.
    const { rerender } = render(ui(true, null));
    rerender(ui(true, "2"));
    expect(screen.getByTestId("canto-numero")).toHaveAttribute("data-entra");
    // Um redesenho no meio da entrada (o número mudou) não corta a mola.
    rerender(ui(true, "3"));
    expect(screen.getByTestId("canto-numero")).toHaveAttribute("data-entra");
    // O painel abriu (o botão saiu da tela) e fechou: o número volta parado.
    rerender(ui(false, "3"));
    rerender(ui(true, "3"));
    expect(screen.getByTestId("canto-numero")).toHaveTextContent("3");
    expect(screen.getByTestId("canto-numero")).not.toHaveAttribute("data-entra");
    // Zerou e voltou na mesma carga: também sem a mola.
    rerender(ui(true, null));
    rerender(ui(true, "1"));
    expect(screen.getByTestId("canto-numero")).not.toHaveAttribute("data-entra");
  });

  it("sem o canto na tela, nem o botão nem o número", () => {
    montar({ mostrar: false, numero: "2" });
    expect(screen.queryByTestId("assistente-abrir")).toBeNull();
    expect(screen.queryByTestId("canto-numero")).toBeNull();
  });
});
