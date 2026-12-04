import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CredenciaisServico } from "./CredenciaisServico";

const m = vi.hoisted(() => ({
  invoke: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  /** As linhas do cofre que a consulta de "cadastradas" devolve. */
  cofre: [] as { service_name: string; is_active: boolean | null }[],
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("sonner", () => ({ toast: { success: m.success, warning: m.warning, error: m.error } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ in: () => Promise.resolve({ data: m.cofre, error: null }) }) }) }),
    functions: { invoke: m.invoke },
  },
}));

const campos = [{ service: "anthropic", label: "Chave da Anthropic (Claude)", secreto: true }];

async function salvarChave() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CredenciaisServico campos={campos} testIdPrefix="t" mensagemSalvo="Guardada." />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByTestId("t-anthropic"), { target: { value: "sk-ant-teste" } });
  fireEvent.click(screen.getByTestId("t-salvar"));
}

beforeEach(() => {
  vi.clearAllMocks();
  m.cofre = [];
});

describe("CredenciaisServico", () => {
  it("com aviso na resposta, mostra o aviso de salvo e depois o toast de atenção", async () => {
    m.invoke.mockResolvedValue({ data: { success: true, conferencia: "sem_saldo", aviso: "Sem crédito na Anthropic." }, error: null });
    await salvarChave();
    await waitFor(() => expect(m.warning).toHaveBeenCalledWith("Sem crédito na Anthropic."));
    expect(m.success).toHaveBeenCalledWith("Guardada.");
    expect(m.success.mock.invocationCallOrder[0]).toBeLessThan(m.warning.mock.invocationCallOrder[0]);
  });

  it("sem aviso, só o toast de salvo", async () => {
    m.invoke.mockResolvedValue({ data: { success: true }, error: null });
    await salvarChave();
    await waitFor(() => expect(m.success).toHaveBeenCalledWith("Guardada."));
    expect(m.warning).not.toHaveBeenCalled();
  });

  it("aviso vazio não vira toast", async () => {
    m.invoke.mockResolvedValue({ data: { success: true, aviso: "  " }, error: null });
    await salvarChave();
    await waitFor(() => expect(m.success).toHaveBeenCalled());
    expect(m.warning).not.toHaveBeenCalled();
  });

  it("chave recusada: a store-api-key responde 422, e o texto do servidor chega ao toast", async () => {
    const recusa = "A Anthropic não reconheceu esta chave. Copie a chave inteira no console (ela começa com sk-ant-) e cole de novo. A chave não foi guardada.";
    // Como o invoke entrega um não 2xx: sem data, e o corpo dentro da Response do erro.
    m.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(JSON.stringify({ error: recusa, motivo: "chave_recusada" }), { status: 422 })),
    });
    await salvarChave();
    await waitFor(() => expect(m.error).toHaveBeenCalledWith(recusa));
    expect(m.success).not.toHaveBeenCalled();
    expect(m.warning).not.toHaveBeenCalled();
  });
});

describe("CredenciaisServico: os campos do kit", () => {
  function montarCampos() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <CredenciaisServico
          campos={[
            { service: "twilio_account_sid", label: "Account SID", placeholder: "AC..." },
            { service: "twilio_auth_token", label: "Auth Token", secreto: true },
          ]}
          testIdPrefix="integration-twilio"
        />
      </QueryClientProvider>,
    );
  }

  it("cada campo tem rótulo, o id e o testid de sempre; o secreto é o CampoSenha com \"Mostrar\"", () => {
    montarCampos();
    const sid = screen.getByLabelText("Account SID");
    expect(sid).toHaveAttribute("id", "cred-twilio_account_sid");
    expect(sid).toHaveAttribute("data-testid", "integration-twilio-twilio_account_sid");
    expect(sid).not.toHaveAttribute("type", "password");
    const token = screen.getByLabelText("Auth Token");
    expect(token).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar Auth Token" }));
    expect(token).toHaveAttribute("type", "text");
  });

  it("sem nada digitado, \"Salvar credenciais\" fica travado", () => {
    montarCampos();
    expect(screen.getByTestId("integration-twilio-salvar")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Account SID"), { target: { value: "AC123" } });
    expect(screen.getByTestId("integration-twilio-salvar")).not.toBeDisabled();
  });

  it("a cadastrada diz que está guardada e que vazio mantém, ligada ao campo; a que falta, não", async () => {
    m.cofre = [{ service_name: "twilio_auth_token", is_active: true }];
    montarCampos();
    const token = screen.getByLabelText("Auth Token");
    await waitFor(() => expect(token).toHaveAccessibleDescription("Cadastrada. Deixe vazio para manter."));
    // O valor nunca volta: o campo fica vazio, com os pontos no lugar.
    expect(token).toHaveValue("");
    expect(token).toHaveAttribute("placeholder", "••••••••");
    const sid = screen.getByLabelText("Account SID");
    expect(sid).not.toHaveAccessibleDescription();
    expect(sid).toHaveAttribute("placeholder", "AC...");
  });

  it("a desligada no cofre não conta como cadastrada", async () => {
    m.cofre = [{ service_name: "twilio_auth_token", is_active: false }];
    montarCampos();
    // Deixa a consulta terminar antes de conferir.
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByText("Cadastrada. Deixe vazio para manter.")).toBeNull();
    expect(screen.getByLabelText("Auth Token")).not.toHaveAttribute("placeholder");
  });
});
