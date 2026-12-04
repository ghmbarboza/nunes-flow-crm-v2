import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

/**
 * O cabeçalho das Conversas: o título, o resumo com a contagem (as abertas, ou as suas
 * no Modo foco) e o Modo foco à direita. Sem conta de canal, só o assistente de conexão,
 * com o título dele. A lista e o assistente são de mentira.
 */

const estado = vi.hoisted(() => ({
  configurado: true,
  conversas: undefined as unknown[] | undefined,
}));

vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/sidebar", () => ({ useSidebar: () => ({ setOpen: vi.fn() }) }));
vi.mock("@/components/whatsapp/Inbox", () => ({ Inbox: () => <div data-testid="lista-e-conversa" /> }));
vi.mock("@/components/whatsapp/ProviderWizard", () => ({
  ProviderWizard: ({ onDone }: { onDone: () => void }) => (
    <div>
      <h1>Conecte um canal</h1>
      <button type="button" onClick={onDone}>Terminei</button>
    </div>
  ),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useWhatsAppConfig", () => ({
  useWhatsAppSetup: () => ({
    data: { configured: estado.configurado, contas: [] },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/useConversations", () => ({
  useConversations: () => ({ data: estado.conversas }),
}));

import WhatsAppPage from "./WhatsAppPage";

const conversa = (status: string, assigned_to: string | null = null) => ({ status, assigned_to, unread_count: 0 });

beforeEach(() => {
  estado.configurado = true;
  estado.conversas = [conversa("ai_active"), conversa("human_takeover", "u1"), conversa("closed", "u1")];
  localStorage.clear();
});

const montar = () =>
  render(
    <MemoryRouter>
      <WhatsAppPage />
    </MemoryRouter>,
  );

describe("WhatsAppPage: o cabeçalho das Conversas", () => {
  it("título Conversas e a contagem das abertas (as encerradas não contam)", () => {
    montar();
    expect(screen.getByRole("heading", { level: 1, name: "Conversas" })).toBeInTheDocument();
    expect(screen.getByText("2 conversas abertas")).toBeInTheDocument();
    expect(screen.getByTestId("lista-e-conversa")).toBeInTheDocument();
  });

  it("uma aberta, e nenhuma", () => {
    estado.conversas = [conversa("ai_active"), conversa("closed")];
    const { unmount } = montar();
    expect(screen.getByText("1 conversa aberta")).toBeInTheDocument();
    unmount();
    estado.conversas = [conversa("closed")];
    montar();
    expect(screen.getByText("Nenhuma conversa aberta")).toBeInTheDocument();
  });

  it("no Modo foco, a contagem é das suas (uma, e nenhuma)", () => {
    localStorage.setItem("via-modo-foco:u1", "1");
    estado.conversas = [conversa("ai_active"), conversa("human_takeover", "u1")];
    const { unmount } = montar();
    expect(screen.getByText("1 conversa sua")).toBeInTheDocument();
    unmount();
    estado.conversas = [conversa("ai_active")];
    montar();
    expect(screen.getByText("Nenhuma conversa sua")).toBeInTheDocument();
    expect(screen.getByTestId("modo-foco-toggle")).toHaveAttribute("aria-pressed", "true");
  });

  it("o Modo foco fica no cabeçalho, com o mesmo nome ligado ou desligado", () => {
    montar();
    const foco = screen.getByRole("button", { name: /Modo foco/ });
    expect(foco).toHaveAttribute("aria-pressed", "false");
    expect(foco.closest("header")).not.toBeNull();
    fireEvent.click(foco);
    expect(screen.getByRole("button", { name: /Modo foco/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("2 conversas suas")).toBeInTheDocument();
  });

  it("sem os dados ainda, o resumo não aparece", () => {
    estado.conversas = undefined;
    montar();
    expect(screen.queryByText(/conversa/)).toBeNull();
  });

  it("sem conta de canal, só o assistente de conexão, sem um segundo h1", () => {
    estado.configurado = false;
    montar();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: "Conversas" })).toBeNull();
  });

  it("o assistente não some no meio: a conta criada ao verificar a Meta não tira a pessoa do passo do webhook", async () => {
    estado.configurado = false;
    const { rerender } = montar();
    expect(screen.getByRole("heading", { name: "Conecte um canal" })).toBeInTheDocument();
    // Verificar a conta da Meta já cria a conta de canal: `configured` vira verdadeiro.
    estado.configurado = true;
    rerender(
      <MemoryRouter>
        <WhatsAppPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Conecte um canal" })).toBeInTheDocument();
    // Terminou (ou "Vou terminar depois"): as conversas.
    fireEvent.click(screen.getByRole("button", { name: "Terminei" }));
    expect(await screen.findByRole("heading", { name: "Conversas" })).toBeInTheDocument();
  });
});
