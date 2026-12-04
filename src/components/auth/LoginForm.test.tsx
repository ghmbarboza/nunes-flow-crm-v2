import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { esquecerEnvios, registrarEnvio } from "./confirmacao";
import { LoginForm } from "./LoginForm";
import { TEMPO_GIRO_MS, type ControlePalcoConta } from "./PalcoConta";

/**
 * As duas saídas de reserva do Entrar: a passagem do palco que não acontece e a
 * tela que desmonta antes dela. As duas vão para "/" (a tela inicial do modelo),
 * como a saída normal. E o e-mail ainda não confirmado, que não é erro: o link sai
 * de novo e entra "Confira seu e-mail".
 */

const auth = vi.hoisted(() => ({ signIn: vi.fn() }));
const navigate = vi.hoisted(() => vi.fn());
const reenviar = vi.hoisted(() => vi.fn());
const palco = vi.hoisted(() => ({
  email: "",
  definirEmail: vi.fn(),
  tremer: vi.fn(),
  assentar: vi.fn(),
  passagem: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: {} } }));
vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));
// O palco "anda" (sem movimento reduzido, com WAAPI): o Entrar passa pela espera do giro.
vi.mock("./PalcoConta", async (original) => ({
  ...(await original<typeof import("./PalcoConta")>()),
  palcoParado: () => false,
  usePalcoConta: () => palco as ControlePalcoConta,
}));
// O reenvio do link é de mentira; a memória dos envios desta aba é a de verdade.
vi.mock("./confirmacao", async (original) => ({
  ...(await original<typeof import("./confirmacao")>()),
  reenviarConfirmacao: reenviar,
}));

function digitar(testId: string, valor: string) {
  fireEvent.change(screen.getByTestId(testId), { target: { value: valor } });
}

async function entrar(email = "ana@empresa.com.br") {
  digitar("auth-email", email);
  digitar("auth-senha", "segredo1");
  fireEvent.click(screen.getByTestId("auth-entrar"));
  // O signIn responde (e o reenvio, quando há).
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers();
  navigate.mockReset();
  auth.signIn.mockReset().mockResolvedValue({ isApproved: true, isActive: true });
  palco.passagem.mockReset();
  reenviar.mockReset().mockResolvedValue({ ok: true });
  esquecerEnvios();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("LoginForm: as saídas de reserva vão para /", () => {
  it("a passagem do palco falha com a tela montada: vai para / na hora", async () => {
    palco.passagem.mockResolvedValue(false);
    render(<LoginForm />);
    await entrar();
    expect(navigate).not.toHaveBeenCalled();
    // O giro mínimo, e a passagem responde que não aconteceu.
    await act(async () => {
      vi.advanceTimersByTime(TEMPO_GIRO_MS);
    });
    expect(palco.passagem).toHaveBeenCalledWith({ voo: false });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  it("a tela desmonta antes do fim do giro: vai para / mesmo assim, sem passagem", async () => {
    const { unmount } = render(<LoginForm />);
    await entrar();
    unmount();
    await act(async () => {
      vi.advanceTimersByTime(TEMPO_GIRO_MS);
    });
    expect(palco.passagem).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith("/", { replace: true });
  });
});

describe("LoginForm: o e-mail ainda não confirmado", () => {
  beforeEach(() => {
    auth.signIn.mockResolvedValue({ emailNaoConfirmado: true });
  });

  it("reenvia o link para o e-mail digitado e mostra 'Confira seu e-mail', sem erro e sem navegar", async () => {
    const segurar = vi.fn();
    render(<LoginForm aoSegurar={segurar} />);
    await entrar();
    expect(reenviar).toHaveBeenCalledTimes(1);
    expect(reenviar).toHaveBeenCalledWith("ana@empresa.com.br");
    expect(screen.getByRole("heading", { name: "Confira seu e-mail" })).toBeInTheDocument();
    expect(screen.getByTestId("auth-confira-email")).toHaveTextContent(
      "Enviamos um novo link de confirmação para ana@empresa.com.br. Abra o link e depois entre.",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(segurar).toHaveBeenLastCalledWith(false);
    await act(async () => {
      vi.advanceTimersByTime(TEMPO_GIRO_MS * 2);
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(palco.passagem).not.toHaveBeenCalled();
  });

  it("'Voltar para Entrar' devolve o formulário com o e-mail, a senha, o botão parado e o foco na senha", async () => {
    render(<LoginForm />);
    await entrar();
    fireEvent.click(screen.getByTestId("auth-ir-entrar"));
    expect(screen.getByTestId("auth-email")).toHaveValue("ana@empresa.com.br");
    expect(screen.getByTestId("auth-senha")).toHaveValue("segredo1");
    // O botão não fica preso em "Entrando".
    expect(screen.getByTestId("auth-entrar")).toHaveTextContent("Entrar");
    expect(screen.getByTestId("auth-entrar")).not.toHaveAttribute("aria-busy");
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId("auth-senha")).toHaveFocus();
  });

  it("a tela que fecha durante o reenvio não solta o /auth nem mostra o cartão depois", async () => {
    let responder: (r: unknown) => void = () => {};
    reenviar.mockImplementation(() => new Promise((r) => (responder = r)));
    const segurar = vi.fn();
    const { unmount } = render(<LoginForm aoSegurar={segurar} />);
    await entrar();
    expect(segurar).toHaveBeenLastCalledWith(true);
    unmount();
    await act(async () => {
      responder({ ok: true });
    });
    expect(segurar).not.toHaveBeenCalledWith(false);
  });

  it("um link que saiu há pouco nesta aba não sai de novo: o cartão diz 'há pouco'", async () => {
    registrarEnvio("ana@empresa.com.br");
    render(<LoginForm />);
    await entrar();
    expect(reenviar).not.toHaveBeenCalled();
    expect(screen.getByTestId("auth-confira-email")).toHaveTextContent(
      "Enviamos um link de confirmação para ana@empresa.com.br há pouco. Abra o link e depois entre.",
    );
    expect(screen.getByTestId("auth-reenviar")).toHaveTextContent("Reenviar em 60 s");
  });

  it("o reenvio que falha ainda mostra o cartão, com o aviso do que fazer", async () => {
    reenviar.mockResolvedValue({ ok: false, erro: "Sem conexão com a internet. Confira a sua rede e tente de novo." });
    render(<LoginForm />);
    await entrar();
    expect(screen.getByRole("heading", { name: "Confira seu e-mail" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Sem conexão com a internet.");
    expect(screen.queryByTestId("auth-email")).not.toBeInTheDocument();
  });
});
