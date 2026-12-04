// O foco na troca do despertar para a conversa (sem a antiga fase da chave no
// meio): o botão clicado some com a apresentação, e o foco não pode cair no body.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FluxoSetup } from "@/components/setup/FluxoSetup";

const { dados } = vi.hoisted(() => ({
  dados: { conversaFocaSozinha: false },
}));

vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useSetupProgress: () => ({ data: { completed_steps: [], current_step: "dados" }, isLoading: false }),
}));
vi.mock("@/hooks/useSetupChecklist", () => ({ useSetupChecklist: () => ({ canal: { ok: false } }) }));
vi.mock("@/components/setup/despertar", () => ({
  EtapaDespertar: ({ onContinuar }: { onContinuar: () => void }) => <button onClick={onContinuar}>continuar</button>,
}));
vi.mock("@/components/setup/conversa/ConversaSetup", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    ConversaSetup: () => {
      const campo = useRef<HTMLInputElement>(null);
      useEffect(() => {
        if (dados.conversaFocaSozinha) campo.current?.focus();
      }, []);
      return (
        <div data-testid="conversa-chat">
          <h1>Vamos conversar</h1>
          <input ref={campo} aria-label="resposta" />
        </div>
      );
    },
  };
});

beforeEach(() => {
  dados.conversaFocaSozinha = false;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Sai da apresentação pelo botão focado, como faz quem usa o teclado. */
function sairDaApresentacao() {
  render(<FluxoSetup />);
  const botao = screen.getByText("continuar");
  botao.focus();
  fireEvent.click(botao);
}

describe("FluxoSetup: o foco quando a apresentação leva à conversa", () => {
  it("ninguém focou nada em 100 ms: o foco vai ao título da conversa", () => {
    sairDaApresentacao();
    expect(screen.getByTestId("conversa-chat")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(100));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Vamos conversar" }));
  });

  it("a conversa focou o campo dela: o FluxoSetup não tira o foco de lá", () => {
    dados.conversaFocaSozinha = true;
    sairDaApresentacao();
    act(() => void vi.advanceTimersByTime(2000));
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "resposta" }));
  });
});
