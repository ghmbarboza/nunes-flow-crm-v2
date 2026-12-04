import { useContext } from "react";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContextValue } from "@/types/auth";
import { AuthContext } from "@/contexts/auth-context";
import { AuthProvider, ESPERA_MINIMA_CHECAGEM_MS, INTERVALO_CHECAGEM_MS } from "./AuthContext";

const banco = vi.hoisted(() => ({
  invoke: vi.fn(),
  signOut: vi.fn(),
  getUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  toastErro: vi.fn(),
  sessao: { access_token: "tok", user: { id: "u1" } } as unknown,
}));

vi.mock("sonner", () => ({ toast: { error: banco.toastErro } }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: banco.sessao } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signOut: banco.signOut,
      getUser: banco.getUser,
      signInWithPassword: banco.signInWithPassword,
      signUp: banco.signUp,
    },
    functions: { invoke: banco.invoke },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null }),
          order: () => ({ maybeSingle: () => Promise.resolve({ data: null }) }),
        }),
      }),
    }),
  },
}));

const checagens = () => banco.invoke.mock.calls.filter(([nome]) => nome === "check-user-active").length;

async function esperar(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function mudarVisibilidade(estado: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => estado });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  banco.invoke.mockReset();
  banco.invoke.mockResolvedValue({ data: { active: true }, error: null });
  banco.signOut.mockReset();
  banco.signOut.mockResolvedValue({ error: null });
  banco.getUser.mockReset();
  banco.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
  banco.toastErro.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AuthProvider: conferência periódica da conta", () => {
  it("confere no login, a cada 5 minutos, e para ao desmontar", async () => {
    const { unmount } = render(<AuthProvider><div /></AuthProvider>);
    await esperar(10);
    expect(checagens()).toBe(1);

    await esperar(INTERVALO_CHECAGEM_MS);
    expect(checagens()).toBe(2);
    await esperar(INTERVALO_CHECAGEM_MS);
    expect(checagens()).toBe(3);

    unmount();
    await esperar(INTERVALO_CHECAGEM_MS * 2);
    mudarVisibilidade("visible");
    await esperar(10);
    expect(checagens()).toBe(3);
  });

  it("ao voltar para a aba, confere no máximo uma vez por minuto", async () => {
    render(<AuthProvider><div /></AuthProvider>);
    await esperar(10);
    expect(checagens()).toBe(1);

    // Volta logo depois do login: espera o minuto.
    mudarVisibilidade("visible");
    await esperar(10);
    expect(checagens()).toBe(1);

    await esperar(ESPERA_MINIMA_CHECAGEM_MS);
    mudarVisibilidade("hidden");
    await esperar(10);
    expect(checagens()).toBe(1);
    mudarVisibilidade("visible");
    await esperar(10);
    expect(checagens()).toBe(2);
  });

  it("conta desativada sai do app", async () => {
    render(<AuthProvider><div /></AuthProvider>);
    await esperar(10);
    banco.invoke.mockResolvedValue({ data: { active: false }, error: null });
    await esperar(INTERVALO_CHECAGEM_MS);
    expect(banco.signOut).toHaveBeenCalled();
    expect(banco.getUser).not.toHaveBeenCalled();
  });
});

describe("AuthProvider: token recusado pelo servidor", () => {
  const recusado = { data: { active: true, unauthenticated: true }, error: null };

  async function checarComErro(erro: unknown) {
    render(<AuthProvider><div /></AuthProvider>);
    await esperar(10);
    banco.invoke.mockResolvedValue(recusado);
    banco.getUser.mockResolvedValue({ data: { user: null }, error: erro });
    await esperar(INTERVALO_CHECAGEM_MS);
  }

  it("sessão encerrada em outro aparelho: sai só neste aparelho e avisa", async () => {
    await checarComErro({ name: "AuthSessionMissingError", status: 400 });
    expect(banco.getUser).toHaveBeenCalled();
    expect(banco.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(banco.toastErro).toHaveBeenCalledWith("Sua sessão terminou. Entre de novo.");
  });

  it("conta banida (403 user_banned): sai e avisa", async () => {
    await checarComErro({ name: "AuthApiError", status: 403, code: "user_banned" });
    expect(banco.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(banco.toastErro).toHaveBeenCalledTimes(1);
  });

  it("token inválido (401): sai", async () => {
    await checarComErro({ name: "AuthApiError", status: 401, code: "bad_jwt" });
    expect(banco.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("erro de rede ou servidor fora do ar não derruba ninguém", async () => {
    await checarComErro({ name: "AuthRetryableFetchError", status: 0 });
    expect(banco.getUser).toHaveBeenCalled();
    expect(banco.signOut).not.toHaveBeenCalled();
    expect(banco.toastErro).not.toHaveBeenCalled();

    banco.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthApiError", status: 500 } });
    await esperar(INTERVALO_CHECAGEM_MS);
    expect(banco.signOut).not.toHaveBeenCalled();
  });

  it("o Auth ainda aceita a sessão: fica no app", async () => {
    render(<AuthProvider><div /></AuthProvider>);
    await esperar(10);
    banco.invoke.mockResolvedValue(recusado);
    await esperar(INTERVALO_CHECAGEM_MS);
    expect(banco.getUser).toHaveBeenCalled();
    expect(banco.signOut).not.toHaveBeenCalled();
  });

  it("resposta normal não consulta o Auth", async () => {
    render(<AuthProvider><div /></AuthProvider>);
    await esperar(10);
    await esperar(INTERVALO_CHECAGEM_MS);
    expect(banco.getUser).not.toHaveBeenCalled();
  });
});

describe("AuthProvider: e-mail por confirmar", () => {
  let auth: AuthContextValue | undefined;
  function Pegar() {
    auth = useContext(AuthContext);
    return null;
  }

  async function montar() {
    render(<AuthProvider><Pegar /></AuthProvider>);
    await esperar(10);
    return auth!;
  }

  it("signIn recusado só pelo e-mail por confirmar devolve emailNaoConfirmado, sem erro", async () => {
    const a = await montar();
    banco.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { code: "email_not_confirmed", message: "Email not confirmed" } });
    expect(await a.signIn("ana@empresa.com.br", "segredo1")).toEqual({ emailNaoConfirmado: true });
    // A versão antiga do Auth manda só a mensagem.
    banco.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { message: "Email not confirmed" } });
    expect(await a.signIn("ana@empresa.com.br", "segredo1")).toEqual({ emailNaoConfirmado: true });
  });

  it("os outros erros do signIn continuam como erro", async () => {
    const a = await montar();
    banco.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { code: "invalid_credentials", message: "Invalid login credentials" } });
    expect(await a.signIn("ana@empresa.com.br", "errada1")).toEqual({ error: "Invalid login credentials" });
  });

  it("signUp sem sessão pede a confirmação do e-mail; com sessão, não", async () => {
    const a = await montar();
    banco.invoke.mockImplementation((nome: string) =>
      Promise.resolve({ data: nome === "validate-signup" ? { allowed: true } : { active: true }, error: null }),
    );
    banco.signUp.mockResolvedValue({ data: { user: { id: "novo" }, session: null }, error: null });
    expect(await a.signUp("Ana Souza", "ana@empresa.com.br", "segredo1")).toMatchObject({ pending: true, confirmarEmail: true });
    banco.signUp.mockResolvedValue({ data: { user: { id: "novo" }, session: { access_token: "t" } }, error: null });
    expect(await a.signUp("Ana Souza", "ana@empresa.com.br", "segredo1")).toMatchObject({ pending: true, confirmarEmail: false });
  });
});
