import { StrictMode, useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Confirmar } from "./Confirmar";

function montar(extra: Partial<Parameters<typeof Confirmar>[0]> = {}) {
  const aoConfirmar = vi.fn();
  const aoFechar = vi.fn();
  const props = {
    aberto: true,
    titulo: "Revogar a chave Zapier?",
    descricao: "O Zapier para de falar com o CRM na hora.",
    acao: "Revogar chave",
    aoConfirmar,
    aoFechar,
    testId: "revogar",
    ...extra,
  };
  const { rerender } = render(<Confirmar {...props} />);
  return {
    aoConfirmar: extra.aoConfirmar ?? aoConfirmar,
    aoFechar: extra.aoFechar ?? aoFechar,
    refazer: (mais: Partial<Parameters<typeof Confirmar>[0]>) => rerender(<Confirmar {...props} {...mais} />),
  };
}

const sim = () => screen.getByTestId("revogar-sim");
const voltar = () => screen.getByRole("button", { name: "Voltar" });
// O giro do kit no botão: o span decorativo com o tamanho.
const giroNo = (botao: HTMLElement) => botao.querySelector("span[aria-hidden='true'][data-tamanho]");

afterEach(() => vi.restoreAllMocks());

describe("Confirmar", () => {
  it("pergunta, diz o efeito e oferece Voltar e a ação", () => {
    montar();
    const janela = screen.getByTestId("revogar");
    expect(janela).toHaveTextContent("Revogar a chave Zapier?");
    expect(janela).toHaveTextContent("O Zapier para de falar com o CRM na hora.");
    expect(voltar()).toBeInTheDocument();
    expect(sim()).toHaveTextContent("Revogar chave");
    expect(giroNo(sim())).toBeNull();
  });

  it("espera a ação terminar e só então fecha; enquanto espera, os botões travam, a ação gira e o Esc não fecha", async () => {
    let terminar = () => {};
    const aoConfirmar = vi.fn(() => new Promise<void>((resolve) => { terminar = resolve; }));
    const { aoFechar } = montar({ aoConfirmar });
    fireEvent.click(sim());
    expect(aoConfirmar).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(sim()).toBeDisabled());
    expect(sim()).toHaveAttribute("aria-busy", "true");
    expect(giroNo(sim())).not.toBeNull();
    expect(sim()).toHaveTextContent("Revogar chave");
    expect(voltar()).toBeDisabled();
    fireEvent.keyDown(screen.getByTestId("revogar"), { key: "Escape" });
    expect(aoFechar).not.toHaveBeenCalled();
    await act(async () => terminar());
    await waitFor(() => expect(aoFechar).toHaveBeenCalledTimes(1));
    // Terminou: o giro sai e os botões voltam.
    expect(giroNo(sim())).toBeNull();
    expect(sim()).not.toHaveAttribute("aria-busy");
  });

  it("clique duplo não repete a ação", async () => {
    let terminar = () => {};
    const aoConfirmar = vi.fn(() => new Promise<void>((resolve) => { terminar = resolve; }));
    montar({ aoConfirmar });
    fireEvent.click(sim());
    fireEvent.click(sim());
    expect(aoConfirmar).toHaveBeenCalledTimes(1);
    await act(async () => terminar());
  });

  it("se a ação falha, a janela fica aberta (quem chama avisa o erro)", async () => {
    const aoConfirmar = vi.fn(async () => {
      throw new Error("falhou");
    });
    const { aoFechar } = montar({ aoConfirmar });
    fireEvent.click(sim());
    await waitFor(() => expect(aoConfirmar).toHaveBeenCalled());
    await Promise.resolve();
    expect(aoFechar).not.toHaveBeenCalled();
    expect(screen.getByTestId("revogar")).toBeInTheDocument();
  });

  it("depois da falha, os botões destravam, o giro sai e o Voltar fecha", async () => {
    let falhar: (e: Error) => void = () => {};
    const aoConfirmar = vi.fn(() => new Promise<void>((_, reject) => { falhar = reject; }));
    const { aoFechar } = montar({ aoConfirmar });
    fireEvent.click(sim());
    expect(sim()).toBeDisabled();
    expect(voltar()).toBeDisabled();
    await act(async () => falhar(new Error("sem rede")));
    await waitFor(() => expect(sim()).toBeEnabled());
    expect(voltar()).toBeEnabled();
    expect(sim()).not.toHaveAttribute("aria-busy");
    expect(giroNo(sim())).toBeNull();
    fireEvent.click(voltar());
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("Voltar fecha sem confirmar", () => {
    const { aoConfirmar, aoFechar } = montar();
    fireEvent.click(voltar());
    expect(aoFechar).toHaveBeenCalled();
    expect(aoConfirmar).not.toHaveBeenCalled();
  });

  it("carregando: só a ação espera (travada, com o giro); Voltar e o Esc seguem fechando", () => {
    const { aoConfirmar, aoFechar } = montar({ carregando: true });
    expect(sim()).toBeDisabled();
    expect(sim()).toHaveAttribute("aria-busy", "true");
    expect(giroNo(sim())).not.toBeNull();
    fireEvent.click(sim());
    expect(aoConfirmar).not.toHaveBeenCalled();
    expect(voltar()).toBeEnabled();
    expect(voltar()).not.toHaveAttribute("aria-busy");
    fireEvent.keyDown(screen.getByTestId("revogar"), { key: "Escape" });
    expect(aoFechar).toHaveBeenCalledTimes(1);
    fireEvent.click(voltar());
    expect(aoFechar).toHaveBeenCalledTimes(2);
  });

  it("sem ação, a janela só explica e oferece Voltar", () => {
    const { aoFechar } = montar({ acao: null, descricao: "O funil precisa de pelo menos uma etapa." });
    expect(screen.getByTestId("revogar")).toHaveTextContent("O funil precisa de pelo menos uma etapa.");
    expect(screen.queryByTestId("revogar-sim")).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Voltar"]);
    fireEvent.click(voltar());
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("no StrictMode, confirmar e abrir de novo: a próxima pergunta abre destravada", async () => {
    function Pergunta() {
      const [aberto, setAberto] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setAberto(true)}>Abrir de novo</button>
          <Confirmar
            aberto={aberto}
            titulo="Revogar a chave Zapier?"
            descricao="O Zapier para de falar com o CRM na hora."
            acao="Revogar chave"
            aoConfirmar={async () => {}}
            aoFechar={() => setAberto(false)}
            testId="revogar"
          />
        </>
      );
    }
    render(<StrictMode><Pergunta /></StrictMode>);
    fireEvent.click(sim());
    await waitFor(() => expect(screen.queryByTestId("revogar")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Abrir de novo", hidden: true }));
    await screen.findByTestId("revogar");
    expect(sim()).toBeEnabled();
    expect(sim()).not.toHaveAttribute("aria-busy");
    expect(voltar()).toBeEnabled();
  });

  it("enquanto fecha, a janela guarda o último título e a última descrição (quem chama já limpou o item)", () => {
    // A saída tem animação (uns 200 ms): o estilo diz qual, pelo estado da janela, como no navegador.
    const original = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((el: Element, pseudo?: string | null) => {
      const estilo = original(el, pseudo);
      return new Proxy(estilo, {
        get(alvo, chave) {
          if (chave === "animationName") {
            const estado = el.getAttribute("data-state");
            return estado === "closed" ? "sair" : estado === "open" ? "entrar" : "none";
          }
          const valor = Reflect.get(alvo, chave);
          return typeof valor === "function" ? valor.bind(alvo) : valor;
        },
      });
    });
    const { refazer } = montar();
    refazer({ aberto: false, titulo: "Revogar a chave ?", descricao: null });
    // Ainda na tela (a animação de saída), com o texto de quando estava aberta.
    const janela = screen.getByTestId("revogar");
    expect(janela).toHaveAttribute("data-state", "closed");
    expect(janela).toHaveTextContent("Revogar a chave Zapier?");
    expect(janela).toHaveTextContent("O Zapier para de falar com o CRM na hora.");
    expect(janela).not.toHaveTextContent("Revogar a chave ?");
    // Aberta de novo, vale o texto novo.
    refazer({ aberto: true, titulo: "Revogar a chave Make?", descricao: "O Make para de falar com o CRM na hora." });
    expect(screen.getByTestId("revogar")).toHaveTextContent("Revogar a chave Make?");
  });
});
