// SEG-9: a volta do Google e do Nylas só traz code e state; quem termina é a
// sessão de quem está no app, uma vez só, e os parâmetros saem do endereço.
import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VoltaDoOauth } from "./VoltaDoOauth";
import {
  MSG_CALENDARIO_CONECTADO, MSG_CONECTANDO, MSG_ENTRE, MSG_GMAIL_CANCELADO, MSG_GMAIL_CONECTADO, fraseDoErroDoCalendario, lerVoltaDoOauth,
  semParametrosDaVolta,
} from "@/lib/voltaDoOauth";

const estado = vi.hoisted(() => ({
  auth: { user: { id: "u1" } as { id: string } | null, isLoading: false },
  invoke: vi.fn(),
  toast: { loading: vi.fn(() => "aviso-1"), success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => estado.auth }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: estado.invoke } } }));
vi.mock("sonner", () => ({ toast: estado.toast }));

function Endereco() {
  const l = useLocation();
  return <p data-testid="endereco">{`${l.pathname}${l.search}`}</p>;
}

function montar(inicio: string, qc = new QueryClient()) {
  const invalidar = vi.spyOn(qc, "invalidateQueries");
  const r = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[inicio]}>
        <VoltaDoOauth />
        <Endereco />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...r, invalidar };
}

beforeEach(() => {
  estado.auth = { user: { id: "u1" }, isLoading: false };
  estado.invoke.mockReset();
  estado.invoke.mockResolvedValue({ data: { ok: true, email: "eu@gmail.com" }, error: null });
  for (const f of Object.values(estado.toast)) f.mockClear();
});

describe("VoltaDoOauth", () => {
  it("Gmail com login: chama o finalizar uma vez, avisa e tira os parâmetros", async () => {
    const { invalidar } = montar("/inbox?gmail_code=c%2F1&gmail_state=s.1&aba=2");
    await waitFor(() => expect(estado.toast.success).toHaveBeenCalledWith(MSG_GMAIL_CONECTADO, { id: "aviso-1" }));
    expect(estado.invoke).toHaveBeenCalledTimes(1);
    expect(estado.invoke).toHaveBeenCalledWith("gmail-oauth-callback", { body: { action: "finalizar", code: "c/1", state: "s.1" } });
    expect(estado.toast.loading).toHaveBeenCalledWith(MSG_CONECTANDO);
    expect(screen.getByTestId("endereco").textContent).toBe("/inbox?aba=2");
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["email-connection"] });
  });

  it("o code vale uma vez: mesmo com o efeito rodando duas vezes (StrictMode), chama uma só", async () => {
    render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={["/inbox?gmail_code=c1&gmail_state=s1"]}><VoltaDoOauth /></MemoryRouter>
        </QueryClientProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(estado.toast.success).toHaveBeenCalled());
    expect(estado.invoke).toHaveBeenCalledTimes(1);
  });

  it("calendário com login: chama o seu finalizar", async () => {
    const { invalidar } = montar("/settings/agenda?calendar_code=k1&calendar_state=abc123");
    await waitFor(() => expect(estado.toast.success).toHaveBeenCalledWith(MSG_CALENDARIO_CONECTADO, { id: "aviso-1" }));
    expect(estado.invoke).toHaveBeenCalledWith("calendar-oauth-callback", { body: { action: "finalizar", code: "k1", state: "abc123" } });
    expect(screen.getByTestId("endereco").textContent).toBe("/settings/agenda");
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["calendar-status"] });
  });

  it("sem login: avisa para entrar, não chama nada e tira os parâmetros", async () => {
    estado.auth = { user: null, isLoading: false };
    montar("/inbox?gmail_code=c1&gmail_state=s1");
    await waitFor(() => expect(estado.toast.error).toHaveBeenCalledWith(MSG_ENTRE));
    expect(estado.invoke).not.toHaveBeenCalled();
    expect(screen.getByTestId("endereco").textContent).toBe("/inbox");
  });

  it("esperando o login carregar, espera (não chama nem avisa)", () => {
    estado.auth = { user: null, isLoading: true };
    montar("/inbox?gmail_code=c1&gmail_state=s1");
    expect(estado.invoke).not.toHaveBeenCalled();
    expect(estado.toast.error).not.toHaveBeenCalled();
    expect(screen.getByTestId("endereco").textContent).toBe("/inbox?gmail_code=c1&gmail_state=s1");
  });

  it("a frase do servidor aparece quando ele recusa", async () => {
    estado.invoke.mockResolvedValue({ data: { ok: false, error: "Este link de conexão é de outra pessoa." }, error: null });
    montar("/inbox?gmail_code=c1&gmail_state=s1");
    await waitFor(() => expect(estado.toast.error).toHaveBeenCalledWith("Este link de conexão é de outra pessoa.", { id: "aviso-1" }));
    expect(estado.toast.success).not.toHaveBeenCalled();
  });

  it("Gmail cancelado: avisa e tira o parâmetro, sem chamar nada", async () => {
    montar("/setup?email_error=cancelado");
    await waitFor(() => expect(estado.toast.error).toHaveBeenCalledWith(MSG_GMAIL_CANCELADO));
    expect(estado.invoke).not.toHaveBeenCalled();
    expect(screen.getByTestId("endereco").textContent).toBe("/setup");
  });

  it("endereço sem volta: nada acontece", () => {
    montar("/inbox?aba=2");
    expect(estado.invoke).not.toHaveBeenCalled();
    expect(estado.toast.error).not.toHaveBeenCalled();
  });
});

describe("partes puras da volta", () => {
  it("lê só o par completo e limpa os parâmetros", () => {
    expect(lerVoltaDoOauth("?gmail_code=c")).toBeNull();
    expect(lerVoltaDoOauth("?calendar_code=c&calendar_state=s")).toEqual({ tipo: "calendario", code: "c", state: "s" });
    expect(semParametrosDaVolta("?gmail_code=c&gmail_state=s&email_error=x&calendar_code=1&calendar_state=2")).toBe("");
  });

  it("o calendar_error vira frase, nunca o código cru", () => {
    expect(fraseDoErroDoCalendario("cancelado")).toBe("A conexão do calendário não terminou. Conecte de novo quando quiser.");
    expect(fraseDoErroDoCalendario("estado_invalido")).toBe("O link de conexão venceu. Conecte o calendário de novo.");
    expect(fraseDoErroDoCalendario("<script>")).toBe("Não foi possível conectar o calendário. Tente de novo.");
  });
});
