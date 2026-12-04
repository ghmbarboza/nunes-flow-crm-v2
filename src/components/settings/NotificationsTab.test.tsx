import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bloco, lerCss } from "@/test/css";
import NotificationsTab from "./NotificationsTab";

/**
 * Notificações: o seletor à vista (Preferências e Modelos, no ?secao=), o link do
 * telefone que leva a Seu perfil, com retorno no hover, e o nome dos interruptores
 * sem travessão (CFG-20).
 */

const { estado } = vi.hoisted(() => ({ estado: { admin: true, telefone: null as string | null } }));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "eu" }, isAdmin: estado.admin }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { phone: estado.telefone }, error: null }) }) }),
    }),
  },
}));
vi.mock("@/hooks/useNotifications", () => ({
  useNotificationPreferences: () => ({ data: [], isLoading: false, error: null }),
  useSaveNotificationPreference: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/components/settings/NotificationTemplatesSettings", () => ({ default: () => <div data-testid="modelos" /> }));
vi.mock("@/components/settings/NotificationsAccountSelect", () => ({
  NotificationsAccountSelect: () => <div data-testid="numero-dos-avisos" />,
}));

function Endereco() {
  const { search } = useLocation();
  return <output data-testid="endereco">{search}</output>;
}

function montar(caminho = "/settings/notifications") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[caminho]}>
        <NotificationsTab />
        <Endereco />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  estado.admin = true;
  estado.telefone = null;
});

describe("NotificationsTab: o telefone dos avisos se cadastra em Seu perfil", () => {
  it("sem telefone: 'Cadastre o seu número em Seu perfil', com o link para /settings/perfil", async () => {
    montar();
    const dica = screen.getByTestId("notifications-phone-hint");
    const link = within(dica).getByRole("link", { name: "Seu perfil" });
    expect(link).toHaveAttribute("href", "/settings/perfil");
    expect(dica).toHaveTextContent("Cadastre o seu número em Seu perfil para receber.");
    expect(dica.textContent).not.toMatch(/Geral|—|–/);
  });

  it("com telefone: mostra o número e 'Alterar em Seu perfil'", async () => {
    estado.telefone = "+55 48 99999-0000";
    montar();
    const dica = screen.getByTestId("notifications-phone-hint");
    await waitFor(() => expect(dica).toHaveTextContent("(+55 48 99999-0000). Alterar em Seu perfil."));
    expect(within(dica).getByRole("link", { name: "Seu perfil" })).toHaveAttribute("href", "/settings/perfil");
  });

  it("o link do texto tem retorno no hover (o sublinhado engrossa) e é navy", () => {
    const css = lerCss("components/settings/notificacoes/Notificacoes.module.css");
    expect(bloco(css, ".link")).toMatch(/color:\s*var\(--via-tinta\)/);
    const hover = bloco(css, ".link:hover");
    expect(hover).toMatch(/text-decoration-thickness:\s*2px/);
    expect(hover).toMatch(/text-decoration-color:\s*var\(--via-tinta\)/);
  });
});

describe("NotificationsTab: Preferências e Modelos", () => {
  it("abre nas preferências, com o número dos avisos para o administrador", () => {
    montar();
    expect(screen.getByRole("heading", { level: 2, name: "O que você recebe" })).toBeInTheDocument();
    expect(screen.getByTestId("numero-dos-avisos")).toBeInTheDocument();
    expect(screen.queryByTestId("modelos")).toBeNull();
    expect(screen.getByRole("radio", { name: "Preferências" })).toHaveAttribute("aria-checked", "true");
  });

  it("o seletor fica do tamanho das opções, no começo da linha (não estica na grade)", () => {
    montar();
    expect(screen.getByRole("radiogroup", { name: "Notificações" })).toHaveClass("justify-self-start");
  });

  it("?secao=modelos abre os modelos; o seletor troca e grava no endereço", async () => {
    montar("/settings/notifications?secao=modelos");
    expect(screen.getByTestId("modelos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Preferências" }));
    await waitFor(() => expect(screen.getByTestId("endereco")).toHaveTextContent("?secao=preferencias"));
    expect(screen.queryByTestId("modelos")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Modelos" }));
    await waitFor(() => expect(screen.getByTestId("endereco")).toHaveTextContent("?secao=modelos"));
    expect(screen.getByTestId("modelos")).toBeInTheDocument();
  });

  it("quem não é administrador vê só as preferências, sem seletor nem número dos avisos", () => {
    estado.admin = false;
    montar("/settings/notifications?secao=modelos");
    expect(screen.queryByRole("radiogroup", { name: "Notificações" })).toBeNull();
    expect(screen.queryByTestId("modelos")).toBeNull();
    expect(screen.queryByTestId("numero-dos-avisos")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "O que você recebe" })).toBeInTheDocument();
  });

  it("o nome de cada interruptor, para o leitor de tela, não tem travessão (CFG-20)", () => {
    montar();
    expect(screen.getByRole("switch", { name: "Negócio ganho, por e-mail" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Negócio ganho, no app" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Negócio ganho, pelo WhatsApp" })).not.toBeChecked();
    for (const interruptor of screen.getAllByRole("switch")) {
      expect(interruptor.getAttribute("aria-label")).not.toMatch(/—|–/);
    }
  });
});
