// O estúdio de integração: o segredo guardado é avisado no "cofre", nunca no "Vault".
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EtapaSegredos } from "./EtapaSegredos";

const m = vi.hoisted(() => ({ success: vi.fn(), salvar: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: m.success, error: vi.fn() } }));
vi.mock("@/hooks/useWebhooks", () => ({ useSalvarSegredoReceita: () => ({ mutateAsync: m.salvar, isPending: false }) }));

describe("EtapaSegredos", () => {
  it("guardar o segredo avisa \"guardado no cofre\", e a tela não fala em Vault", async () => {
    m.salvar.mockResolvedValue(undefined);
    const onSalvo = vi.fn();
    const { container } = render(
      <EtapaSegredos
        ferramenta="Tiny"
        segredos={[{ servico: "tiny", tipo: "api_key", o_que_colar: "A chave do painel." }]}
        salvos={[]}
        onSalvo={onSalvo}
        onVoltar={vi.fn()}
        onContinuar={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByTestId("studio-segredo-tiny-valor"), { target: { value: "abc" } });
    fireEvent.click(screen.getByTestId("studio-segredo-tiny-salvar"));
    await waitFor(() => expect(m.success).toHaveBeenCalledWith('Segredo "tiny" guardado no cofre.'));
    expect(onSalvo).toHaveBeenCalledWith("tiny");
    expect(container.textContent).not.toMatch(/vault/i);
  });
});
