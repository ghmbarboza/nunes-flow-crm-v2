import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChaveNaConversa } from "./ChaveNaConversa";
import type { EstadoDaChave } from "@/components/setup/telas/ChaveDaIA";

// O cartão da chave tem testes próprios (e fala com o cofre): aqui, um substituto
// que só avisa os estados e o "Continuar", como o de verdade.
vi.mock("@/components/setup/telas/ChaveDaIA", () => ({
  ChaveDaIA: ({ onContinuar, onEstado }: { onContinuar: () => void; onEstado?: (e: EstadoDaChave) => void }) => (
    <div data-testid="setup-chave">
      <button type="button" onClick={() => onEstado?.("conferindo")}>conferir</button>
      <button type="button" onClick={() => onEstado?.("resultado")}>resultado</button>
      <button type="button" onClick={() => onEstado?.("pedindo")}>trocar</button>
      <button type="button" onClick={onContinuar}>continuar</button>
    </div>
  ),
}));

const onFechar = vi.fn();
beforeEach(() => onFechar.mockReset());

/** Abre o diálogo como a conversa abre: `aberta` liga e o fechar desliga. */
function Montado({ inicial = true }: { inicial?: boolean }) {
  const [aberta, setAberta] = useState(inicial);
  return (
    <>
      <button type="button" onClick={() => setAberta(true)}>abrir</button>
      <ChaveNaConversa aberta={aberta} onFechar={(r) => { onFechar(r); setAberta(false); }} />
    </>
  );
}

const clicar = (nome: string) => fireEvent.click(screen.getByRole("button", { name: nome }));
const esc = () => fireEvent.keyDown(screen.getByTestId("conversa-chave"), { key: "Escape" });
/** O clique fora: o Radix só passa a ouvir o documento um instante depois de abrir. */
const cliqueFora = async () => {
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  await act(async () => { fireEvent.pointerDown(document.body); fireEvent.pointerUp(document.body); fireEvent.click(document.body); });
};

describe("ChaveNaConversa", () => {
  it("fechado, não mostra nada", () => {
    render(<ChaveNaConversa aberta={false} onFechar={onFechar} />);
    expect(screen.queryByTestId("conversa-chave")).not.toBeInTheDocument();
  });

  it("aberto: um diálogo modal com o título, o cartão da chave e o “Fazer depois”, nos tokens da identidade", () => {
    render(<Montado />);
    const dialogo = screen.getByRole("dialog", { name: "Ligue a IA da sua atendente" });
    expect(dialogo).toBe(screen.getByTestId("conversa-chave"));
    expect(dialogo).toHaveAttribute("data-identidade", "via");
    expect(dialogo).toHaveAccessibleDescription(/Com a sua chave da Anthropic/);
    expect(screen.getByTestId("setup-chave")).toBeInTheDocument();
    expect(screen.getByTestId("conversa-chave-depois")).toHaveTextContent("Fazer depois");
    expect(screen.getByTestId("conversa-chave-depois")).toBeEnabled();
    // Sem o X em inglês do DialogContent.
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    expect(dialogo.textContent).not.toMatch(/—/);
  });

  it("“Fazer depois” fecha com “depois”, uma vez", () => {
    render(<Montado />);
    clicar("Fazer depois");
    expect(onFechar).toHaveBeenCalledTimes(1);
    expect(onFechar).toHaveBeenCalledWith("depois");
    expect(screen.queryByTestId("conversa-chave")).not.toBeInTheDocument();
  });

  it("o “Continuar” do cartão fecha com “guardada”", () => {
    render(<Montado />);
    clicar("resultado");
    clicar("continuar");
    expect(onFechar).toHaveBeenCalledWith("guardada");
  });

  it("conferindo: “Fazer depois” parado, e nem Esc nem o clique fora fecham", async () => {
    render(<Montado />);
    clicar("conferir");
    expect(screen.getByTestId("conversa-chave-depois")).toBeDisabled();
    esc();
    await cliqueFora();
    expect(onFechar).not.toHaveBeenCalled();
    expect(screen.getByTestId("conversa-chave")).toBeInTheDocument();
  });

  it("no resultado, “Fazer depois” sai; em “Trocar a chave”, volta", () => {
    render(<Montado />);
    clicar("conferir");
    clicar("resultado");
    expect(screen.queryByTestId("conversa-chave-depois")).not.toBeInTheDocument();
    clicar("trocar");
    expect(screen.getByTestId("conversa-chave-depois")).toBeEnabled();
  });

  it("Esc pedindo vale “depois”; Esc com o resultado na tela vale “guardada”", () => {
    render(<Montado />);
    esc();
    expect(onFechar).toHaveBeenLastCalledWith("depois");

    clicar("abrir");
    clicar("conferir");
    clicar("resultado");
    esc();
    expect(onFechar).toHaveBeenLastCalledWith("guardada");
    expect(onFechar).toHaveBeenCalledTimes(2);
  });

  it("reaberto, começa de novo do pedido (o “Fazer depois” de volta)", () => {
    render(<Montado />);
    clicar("conferir");
    clicar("resultado");
    clicar("continuar");
    clicar("abrir");
    expect(screen.getByTestId("conversa-chave")).toHaveAttribute("data-estado", "pedindo");
    expect(screen.getByTestId("conversa-chave-depois")).toBeEnabled();
  });

  it("o clique fora, quando pode, fecha com “depois”", async () => {
    render(<Montado />);
    await cliqueFora();
    expect(onFechar).toHaveBeenCalledWith("depois");
  });
});
