// Configurações › Canais › Outros canais: a lista das plataformas do Zernio num
// cartão do kit, o estado com o `Estado` e o Conectar à vista.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { OutrosCanais } from "./OutrosCanais";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const banco = vi.hoisted(() => ({ temZernio: true, conectar: vi.fn() }));

vi.mock("@/hooks/useWhatsAppConfig", () => ({
  useWhatsAppSetup: () => ({ data: { zernio: banco.temZernio ? { id: "z1" } : null, contas: [] } }),
}));
vi.mock("@/hooks/useZernioConfig", () => ({
  useZernioAccounts: () => ({ data: [{ platform: "instagram", status: "active" }], isFetching: false, refetch: vi.fn() }),
  useConnectZernioChannel: () => ({ mutateAsync: banco.conectar, isPending: false }),
}));
vi.mock("@/lib/conexaoZernio", () => ({ contaZernioConectada: () => true }));

beforeEach(() => {
  banco.temZernio = true;
  banco.conectar.mockReset().mockResolvedValue("https://zernio.exemplo/autorizar");
  vi.spyOn(window, "open").mockImplementation(() => null);
});

describe("Outros canais", () => {
  it("o conectado mostra o Estado de sucesso; o resto, o Conectar", () => {
    render(<OutrosCanais />);
    const lista = screen.getByRole("list", { name: "Outros canais" });
    const instagram = within(lista).getByTestId("canal-zernio-instagram");
    expect(instagram).toHaveTextContent("Conectado");
    expect(instagram.querySelector("[data-tom]")).toHaveAttribute("data-tom", "sucesso");
    expect(within(lista).getByTestId("canal-zernio-telegram")).toHaveTextContent("Conectar");
    expect(screen.getByTestId("canais-outros").textContent).not.toMatch(/OAuth|inbox/i);
  });

  it("Conectar abre a autorização em outra aba e explica o próximo passo", async () => {
    render(<OutrosCanais />);
    fireEvent.click(screen.getByRole("button", { name: "Conectar o Telegram" }));
    await waitFor(() => expect(banco.conectar).toHaveBeenCalledWith("telegram"));
    expect(window.open).toHaveBeenCalledWith("https://zernio.exemplo/autorizar", "_blank", "noopener,noreferrer");
    expect(toast.info).toHaveBeenCalled();
  });

  it("sem o Zernio, o aviso diz onde conectar", () => {
    banco.temZernio = false;
    render(<OutrosCanais />);
    expect(screen.getByRole("status")).toHaveTextContent("Adicionar canal");
    expect(screen.queryByRole("list")).toBeNull();
  });
});
