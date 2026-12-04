import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AuthPage from "./AuthPage";

const navigate = vi.hoisted(() => vi.fn());
const sessao = vi.hoisted(() => ({ user: null as null | { id: string }, isApproved: true, profileSettled: false }));
const layout = vi.hoisted(() => ({ aoSegurar: undefined as undefined | ((s: boolean) => void) }));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => sessao }));
vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));
vi.mock("@/components/auth/AuthLayout", () => ({
  AuthLayout: ({ aoSegurar }: { aoSegurar?: (s: boolean) => void }) => {
    layout.aoSegurar = aoSegurar;
    return <div>palco</div>;
  },
}));

describe("AuthPage", () => {
  beforeEach(() => {
    navigate.mockReset();
    sessao.user = null;
    sessao.profileSettled = false;
    sessao.isApproved = true;
  });

  it("quem abre /auth já logado vai direto para o destino", () => {
    sessao.user = { id: "u1" };
    sessao.profileSettled = true;
    render(<AuthPage />);
    expect(navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  it("segura o redirecionamento enquanto o formulário entra e faz a passagem", () => {
    const { rerender } = render(<AuthPage />);
    act(() => layout.aoSegurar?.(true));

    // A sessão chega no meio da passagem: quem navega é o formulário, no fim dela.
    sessao.user = { id: "u1" };
    sessao.profileSettled = true;
    rerender(<AuthPage />);
    expect(navigate).not.toHaveBeenCalled();

    // Soltou (por exemplo, um erro depois de a sessão existir): o redirecionamento volta.
    act(() => layout.aoSegurar?.(false));
    expect(navigate).toHaveBeenCalledWith("/", { replace: true });
  });
});
