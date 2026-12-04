import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { ContaDeCanal } from "@/hooks/useChannelAccounts";

/**
 * Notificações › Número dos avisos: trocar o número não ganha aviso de sucesso (o
 * seletor já mostra o escolhido); erro avisa; e com todos os números "Só responde"
 * no automático, o aviso de que nenhum aviso sai pelo WhatsApp.
 */
const banco = vi.hoisted(() => ({ contas: [] as unknown[], definir: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useChannelAccounts", async (original) => ({
  ...(await original<typeof import("@/hooks/useChannelAccounts")>()),
  useChannelAccounts: () => ({ data: banco.contas, isLoading: false }),
  useSetNotificationsAccount: () => ({ mutateAsync: banco.definir, isPending: false }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { NotificationsAccountSelect } from "./NotificationsAccountSelect";

function conta(id: string, extra: Partial<ContaDeCanal> = {}): ContaDeCanal {
  return {
    id, label: `Número ${id}`, detalhe: "", channel: "whatsapp", is_active: true, role: "ambos", notifications_default: false,
    ...extra,
  } as ContaDeCanal;
}

const montar = () => render(<MemoryRouter><NotificationsAccountSelect /></MemoryRouter>);
const seletor = () => screen.getByRole("combobox", { name: "Número que envia os avisos" });

beforeEach(() => {
  banco.contas = [conta("a"), conta("b")];
  banco.definir.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("Número dos avisos", () => {
  it("é uma seção com título (h2) e o seletor", () => {
    montar();
    const secao = screen.getByTestId("notifications-account");
    expect(within(secao).getByRole("heading", { level: 2, name: "Número dos avisos" })).toBeInTheDocument();
    expect(seletor()).toHaveValue("__auto__");
  });

  it("trocar o número grava e não dá aviso de sucesso", async () => {
    banco.definir.mockResolvedValue(undefined);
    montar();
    await act(async () => { fireEvent.change(seletor(), { target: { value: "b" } }); });
    expect(banco.definir).toHaveBeenCalledWith("b");
    expect(toast.success).not.toHaveBeenCalled();
    await act(async () => { fireEvent.change(seletor(), { target: { value: "__auto__" } }); });
    expect(banco.definir).toHaveBeenLastCalledWith(null);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o erro avisa", async () => {
    banco.definir.mockRejectedValue(new Error("Sem permissão."));
    montar();
    await act(async () => { fireEvent.change(seletor(), { target: { value: "a" } }); });
    expect(toast.error).toHaveBeenCalledWith("Sem permissão.");
  });

  it("no automático, com todos os números 'Só responde': o aviso de que nenhum aviso sai pelo WhatsApp", () => {
    banco.contas = [conta("a", { role: "passivo" }), conta("b", { role: "passivo" })];
    montar();
    const aviso = screen.getByTestId("notifications-account-sem-remetente");
    expect(aviso).toHaveTextContent("Hoje nenhum aviso sai pelo WhatsApp: todos os números estão como “Só responde”.");
    expect(within(aviso).getByRole("link", { name: "Configurações › Canais" })).toHaveAttribute("href", "/settings/canais");
    expect(within(seletor()).getByRole("option", { name: "Número a (só responde)" })).toBeInTheDocument();
  });

  it("com um número que inicia conversa, ou um número escolhido, o aviso não aparece", () => {
    banco.contas = [conta("a", { role: "passivo" }), conta("b")];
    const { unmount } = montar();
    expect(screen.queryByTestId("notifications-account-sem-remetente")).toBeNull();
    unmount();
    banco.contas = [conta("a", { role: "passivo", notifications_default: true })];
    montar();
    expect(seletor()).toHaveValue("a");
    expect(screen.queryByTestId("notifications-account-sem-remetente")).toBeNull();
  });
});
