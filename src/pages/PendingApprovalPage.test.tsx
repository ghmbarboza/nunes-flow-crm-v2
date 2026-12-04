import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PendingApprovalPage from "./PendingApprovalPage";

const navigate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn() }));
const sessao = vi.hoisted(() => ({
  profile: { full_name: "Ana Souza" } as null | { full_name: string },
  isApproved: false,
  isActive: true,
  signOut: vi.fn(),
  refreshProfile: vi.fn(() => Promise.resolve()),
}));
const banco = vi.hoisted(() => ({ perfil: { is_approved: false, is_active: true } as null | Record<string, boolean> }));

vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => sessao }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: banco.perfil }) }) }),
    }),
  },
}));

const AINDA = "Ainda não foi aprovada. Peça a um administrador e verifique de novo.";

beforeEach(() => {
  navigate.mockReset();
  toast.success.mockReset();
  sessao.signOut.mockReset();
  sessao.profile = { full_name: "Ana Souza" };
  sessao.isApproved = false;
  sessao.isActive = true;
  banco.perfil = { is_approved: false, is_active: true };
});

describe("PendingApprovalPage", () => {
  it("mostra a espera com o primeiro nome", () => {
    render(<PendingApprovalPage />);
    expect(screen.getByRole("heading", { name: "Sua conta está aguardando aprovação" })).toBeInTheDocument();
    expect(screen.getByText(/Olá, Ana!/)).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("verificar sem aprovação anuncia o resultado na região já montada e devolve o foco ao botão", async () => {
    render(<PendingApprovalPage />);
    const botao = screen.getByTestId("pendente-verificar");
    const regiao = screen.getAllByRole("status").find((r) => r.tagName === "P");
    expect(regiao).toBeDefined();
    botao.focus();
    fireEvent.click(botao);

    await waitFor(() => expect(regiao).toHaveTextContent(AINDA));
    expect(screen.getAllByText(AINDA).length).toBeGreaterThan(0);
    await waitFor(() => expect(document.activeElement).toBe(botao));
    expect(navigate).not.toHaveBeenCalled();
  });

  it("verificar com a conta aprovada entra", async () => {
    banco.perfil = { is_approved: true, is_active: true };
    render(<PendingApprovalPage />);
    fireEvent.click(screen.getByTestId("pendente-verificar"));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { replace: true }));
    expect(toast.success).toHaveBeenCalled();
  });

  it("quem já está aprovado sai sozinho", () => {
    sessao.isApproved = true;
    render(<PendingApprovalPage />);
    expect(navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  it("Sair chama o signOut", () => {
    render(<PendingApprovalPage />);
    fireEvent.click(screen.getByTestId("pendente-sair"));
    expect(sessao.signOut).toHaveBeenCalled();
  });
});
