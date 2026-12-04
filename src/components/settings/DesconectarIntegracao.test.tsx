// O desconectar padrão das integrações: as mesmas props de antes (os Webhooks usam), com o
// `Confirmar` por dentro: "Voltar" no lugar de "Cancelar", e a janela aberta quando falha.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesconectarIntegracao } from "./DesconectarIntegracao";

function montar(onConfirmar: () => Promise<void> | void, disabled = false) {
  return render(
    <DesconectarIntegracao
      titulo="Desconectar a conta do Gmail?"
      consequencia="Os e-mails param de ser sincronizados."
      rotulo="Desconectar conta"
      onConfirmar={onConfirmar}
      disabled={disabled}
      testId="desconectar-x"
    />,
  );
}

describe("DesconectarIntegracao", () => {
  it("o botão é o perigo do kit (contorno vermelho), com o testId de sempre", () => {
    montar(vi.fn());
    const botao = screen.getByTestId("desconectar-x");
    expect(botao).toHaveAccessibleName("Desconectar conta");
    expect(botao).toHaveAttribute("data-variante", "perigo");
  });

  it("pergunta com o título e a consequência; \"Voltar\" fecha sem desconectar", async () => {
    const onConfirmar = vi.fn();
    montar(onConfirmar);
    fireEvent.click(screen.getByTestId("desconectar-x"));
    const pergunta = await screen.findByRole("alertdialog", { name: "Desconectar a conta do Gmail?" });
    expect(pergunta).toHaveAttribute("data-testid", "desconectar-x-confirmar");
    expect(pergunta).toHaveTextContent("Os e-mails param de ser sincronizados.");
    expect(within(pergunta).queryByRole("button", { name: "Cancelar" })).toBeNull();
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onConfirmar).not.toHaveBeenCalled();
  });

  it("confirmar espera o onConfirmar e fecha", async () => {
    let terminar: () => void = () => {};
    const onConfirmar = vi.fn(() => new Promise<void>((r) => { terminar = r; }));
    montar(onConfirmar);
    fireEvent.click(screen.getByTestId("desconectar-x"));
    fireEvent.click(await screen.findByTestId("desconectar-x-confirmar-sim"));
    expect(onConfirmar).toHaveBeenCalledTimes(1);
    // Enquanto espera, a janela fica e o botão trava.
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByTestId("desconectar-x-confirmar-sim")).toBeDisabled();
    terminar();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("o onConfirmar que relança deixa a janela aberta", async () => {
    const onConfirmar = vi.fn().mockRejectedValue(new Error("falhou"));
    montar(onConfirmar);
    fireEvent.click(screen.getByTestId("desconectar-x"));
    fireEvent.click(await screen.findByTestId("desconectar-x-confirmar-sim"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId("desconectar-x-confirmar-sim")).not.toBeDisabled());
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("disabled trava o botão", () => {
    montar(vi.fn(), true);
    expect(screen.getByTestId("desconectar-x")).toBeDisabled();
  });

  it("é compacto por padrão; `tamanho` muda a altura (ao lado de um salvar de tamanho padrão)", () => {
    montar(vi.fn());
    expect(screen.getByTestId("desconectar-x")).toHaveAttribute("data-tamanho", "compacto");
    render(
      <DesconectarIntegracao titulo="T?" consequencia="C." rotulo="Remover" onConfirmar={vi.fn()} tamanho="padrao" testId="desconectar-y" />,
    );
    expect(screen.getByTestId("desconectar-y")).toHaveAttribute("data-tamanho", "padrao");
  });
});
