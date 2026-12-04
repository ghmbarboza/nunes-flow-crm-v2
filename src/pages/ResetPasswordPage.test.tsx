import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ResetPasswordPage from "./ResetPasswordPage";

const navigate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn() }));
const auth = vi.hoisted(() => ({
  sessao: {} as object | null,
  updateUser: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: auth.unsubscribe } } }),
      getSession: () => Promise.resolve({ data: { session: auth.sessao } }),
      updateUser: auth.updateUser,
    },
  },
}));

function abrir() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ResetPasswordPage />
    </MemoryRouter>,
  );
}

function preencher(nova: string, confirmar = nova) {
  fireEvent.change(screen.getByLabelText("Senha nova"), { target: { value: nova } });
  fireEvent.change(screen.getByLabelText("Confirme a senha nova"), { target: { value: confirmar } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar a senha nova" }));
}

beforeEach(() => {
  navigate.mockReset();
  toast.success.mockReset();
  auth.updateUser.mockReset();
  auth.sessao = {};
  window.location.hash = "";
});

const FORTE = "Segredo1!";

describe("ResetPasswordPage", () => {
  it("com a sessão do link, mostra o formulário com a lista da senha, sem o texto antigo de tamanho", async () => {
    abrir();
    expect(await screen.findByRole("heading", { name: "Crie uma senha nova" })).toBeInTheDocument();
    expect(screen.getByText("Depois de salvar, você entra direto na sua conta.")).toBeInTheDocument();
    expect(screen.queryByText(/Use pelo menos/)).toBeNull();
    // A lista já aparece antes de digitar, logo sob "Senha nova".
    const lista = screen.getByTestId("auth-regras");
    expect(within(lista).getAllByRole("listitem")).toHaveLength(5);
    expect(lista.querySelector("[data-ok]")).toBeNull();
    const campo = screen.getByLabelText("Senha nova");
    expect(campo.compareDocumentPosition(lista) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(lista.compareDocumentPosition(screen.getByLabelText("Confirme a senha nova")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("o botão fica desligado até a lista estar toda marcada e a confirmação preenchida", async () => {
    abrir();
    await screen.findByRole("heading", { name: "Crie uma senha nova" });
    const botao = screen.getByRole("button", { name: "Salvar a senha nova" });
    expect(botao).toBeDisabled();

    // 10 caracteres, sem maiúscula e sem símbolo: não liga, nem com a confirmação.
    preencher("segredo123");
    expect(botao).toBeDisabled();
    expect(screen.getByTestId("auth-regras").querySelectorAll("[data-ok]")).toHaveLength(3);
    expect(auth.updateUser).not.toHaveBeenCalled();

    // Toda marcada, mas sem a confirmação: ainda não liga.
    fireEvent.change(screen.getByLabelText("Senha nova"), { target: { value: FORTE } });
    fireEvent.change(screen.getByLabelText("Confirme a senha nova"), { target: { value: "" } });
    expect(screen.getByTestId("auth-regras").querySelectorAll("[data-ok]")).toHaveLength(5);
    expect(botao).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Confirme a senha nova"), { target: { value: FORTE } });
    expect(botao).toBeEnabled();
  });

  it("a lista descreve o campo, junto com o erro", async () => {
    auth.updateUser.mockResolvedValue({ error: { message: "Password is known to be weak and easy to guess, please choose a different one." } });
    abrir();
    await screen.findByRole("heading", { name: "Crie uma senha nova" });
    const campo = screen.getByLabelText("Senha nova");
    const lista = screen.getByTestId("auth-regras-descricao");
    expect(campo.getAttribute("aria-describedby")?.split(" ")).toEqual([lista.id]);
    expect(lista).toHaveTextContent("A senha precisa ter");

    preencher(FORTE);
    expect(
      await screen.findByText("Esta senha aparece em vazamentos conhecidos. Escolha outra, que você não use em outro lugar."),
    ).toBeInTheDocument();
    expect(campo).toHaveAttribute("aria-invalid", "true");
    const ids = campo.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(ids).toContain("new_password-erro");
    expect(ids).toContain(lista.id);
    await waitFor(() => expect(document.activeElement).toBe(campo));
  });

  it("senha com mais de 72 bytes para no campo, sem chamar o Supabase", async () => {
    abrir();
    await screen.findByRole("heading", { name: "Crie uma senha nova" });
    // 39 caracteres, mas 74 bytes: o servidor recusaria.
    const longa = `Aa1!${"é".repeat(35)}`;
    preencher(longa);
    expect(await screen.findByText("Use no máximo 72 caracteres na senha.")).toBeInTheDocument();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("senhas diferentes param na confirmação", async () => {
    abrir();
    await screen.findByRole("heading", { name: "Crie uma senha nova" });
    preencher(FORTE, "Segredo2!");
    expect(await screen.findByText("As senhas não são iguais. Digite a mesma senha nos dois campos.")).toBeInTheDocument();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("senha nova igual à atual pede outra (não diz 'senha fraca')", async () => {
    auth.updateUser.mockResolvedValue({ error: { message: "New password should be different from the old password." } });
    abrir();
    await screen.findByRole("heading", { name: "Crie uma senha nova" });
    preencher(FORTE);
    expect(await screen.findByText("A senha nova precisa ser diferente da atual. Escolha outra.")).toBeInTheDocument();
    expect(screen.queryByText(/não foi aceita/)).toBeNull();
    expect(screen.getByLabelText("Senha nova")).toHaveAttribute("aria-invalid", "true");
  });

  it("a regra de caracteres do servidor vira o texto da lista", async () => {
    auth.updateUser.mockResolvedValue({
      error: { message: "Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, 0123456789." },
    });
    abrir();
    await screen.findByRole("heading", { name: "Crie uma senha nova" });
    preencher(FORTE);
    expect(
      await screen.findByText("A senha precisa ter letra maiúscula, letra minúscula, número e símbolo."),
    ).toBeInTheDocument();
  });

  it("link vencido no meio (sessão ausente): a tela vira 'Este link não vale mais'", async () => {
    auth.updateUser.mockResolvedValue({ error: { message: "Auth session missing!" } });
    abrir();
    await screen.findByRole("heading", { name: "Crie uma senha nova" });
    preencher(FORTE);
    expect(await screen.findByRole("heading", { name: "Este link não vale mais" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir para Entrar" })).toHaveAttribute("href", "/auth");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("sem sessão e sem o hash do link: 'Este link não vale mais' desde o começo", async () => {
    auth.sessao = null;
    abrir();
    expect(await screen.findByRole("heading", { name: "Este link não vale mais" })).toBeInTheDocument();
  });

  it("erro desconhecido diz que não deu para salvar, sem texto em inglês", async () => {
    auth.updateUser.mockResolvedValue({ error: { message: "Unexpected failure" } });
    abrir();
    await screen.findByRole("heading", { name: "Crie uma senha nova" });
    preencher(FORTE);
    expect(await screen.findByText("Não deu para salvar a senha nova agora. Tente de novo em instantes.")).toBeInTheDocument();
  });

  it("senha salva vai para / (a tela inicial do modelo)", async () => {
    auth.updateUser.mockResolvedValue({ error: null });
    abrir();
    await screen.findByRole("heading", { name: "Crie uma senha nova" });
    preencher(FORTE);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { replace: true }));
    expect(auth.updateUser).toHaveBeenCalledWith({ password: FORTE });
    expect(toast.success).toHaveBeenCalledWith("Senha nova salva.");
  });
});
