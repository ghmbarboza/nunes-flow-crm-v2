import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ESPERA_ANTES_DA_AJUDA_MS, MetaSetup } from "./MetaSetup";

const { verificar, toast, estado } = vi.hoisted(() => ({
  verificar: vi.fn(),
  estado: {
    verificando: false,
    pendente: null as null | { id: string; phone_number: string | null; webhook_verify_token: string },
    carregandoPendente: false,
    confirmou: false,
    esperandoCom: [] as Array<[string | null, boolean]>,
    mensagem: null as null | { content: string },
  },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/settings/ApiKeyTutorialDialog", () => ({ ApiKeyTutorialDialog: () => null }));
vi.mock("@/hooks/useWhatsAppConfig", () => ({
  useVerifyMeta: () => ({ mutateAsync: verificar, isPending: estado.verificando }),
  useMetaPendente: () => ({ data: estado.pendente, isLoading: estado.carregandoPendente }),
  useWebhookDaMeta: (id: string | null, esperando: boolean) => {
    estado.esperandoCom.push([id, esperando]);
    return { confirmou: estado.confirmou, carregando: false };
  },
  usePrimeiraMensagem: (_id: string | null, desde: string | null) => (desde ? estado.mensagem : null),
}));

const VERIFICADA = { instance_id: "m1", phone_number: "+55 11 4002-8922", webhook_verify_token: "flow_abc", webhook_verified: false };

const preencher = () => {
  fireEvent.change(screen.getByLabelText(/^Phone Number ID/), { target: { value: "1234567890" } });
  fireEvent.change(screen.getByLabelText(/^Business Account ID/), { target: { value: "9876543210" } });
  fireEvent.change(screen.getByTestId("meta-access-token"), { target: { value: "EAAB-token" } });
  fireEvent.change(screen.getByTestId("meta-app-secret"), { target: { value: "app-secret" } });
};

async function verificarConta() {
  preencher();
  fireEvent.click(screen.getByTestId("meta-verify"));
  return screen.findByTestId("meta-webhook");
}

beforeEach(() => {
  vi.clearAllMocks();
  estado.verificando = false;
  estado.pendente = null;
  estado.carregandoPendente = false;
  estado.confirmou = false;
  estado.esperandoCom = [];
  estado.mensagem = null;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MetaSetup: dados da conta", () => {
  it("token e App Secret mascarados; a Meta recusou → a causa fica na tela e nada segue", async () => {
    verificar.mockRejectedValue(new Error("Invalid OAuth access token - Cannot parse access token"));
    render(<MetaSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    for (const id of ["meta-access-token", "meta-app-secret"]) {
      expect(screen.getByTestId(id)).toHaveAttribute("type", "password");
      expect(screen.getByTestId(id)).toHaveAttribute("autocomplete", "off");
    }
    preencher();
    fireEvent.click(screen.getByTestId("meta-verify"));
    await waitFor(() => expect(verificar).toHaveBeenCalledWith(expect.objectContaining({ access_token: "EAAB-token", app_secret: "app-secret" })));
    const alerta = within(await screen.findByTestId("meta-erro")).getByRole("alert");
    expect(alerta).toHaveTextContent("Não foi possível verificar a conta");
    expect(alerta).toHaveTextContent("Invalid OAuth access token");
    expect(screen.queryByTestId("meta-webhook")).not.toBeInTheDocument();
    // Corrigir o token limpa o erro.
    fireEvent.change(screen.getByTestId("meta-access-token"), { target: { value: "EAAB-token-2" } });
    expect(screen.queryByTestId("meta-erro")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain("—");
  });

  it("verificando: o botão mostra que está trabalhando e o clique não manda de novo", () => {
    estado.verificando = true;
    render(<MetaSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    preencher();
    const botao = screen.getByTestId("meta-verify");
    expect(botao).toHaveAttribute("aria-busy", "true");
    fireEvent.click(botao);
    expect(verificar).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeDisabled();
  });

  it("“Onde acho?” abre a dica do campo, ligada a ele; a App Secret mantém a dica de sempre", () => {
    render(<MetaSetup onConnected={vi.fn()} />);
    expect(screen.getByTestId("meta-app-secret")).toHaveAccessibleDescription(/Configurações do app › Básico/);
    const onde = screen.getByTestId("onde-acho-access_token_onde");
    expect(onde).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(onde);
    expect(onde).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("meta-access-token")).toHaveAccessibleDescription(/token permanente/);
    expect(screen.getByTestId("meta-access-token")).toHaveAccessibleDescription(/vence em 24 horas/);
  });

  it("enquanto lê se há conta esperando o webhook, mostra o esqueleto (não pisca o formulário)", () => {
    estado.carregandoPendente = true;
    render(<MetaSetup onConnected={vi.fn()} />);
    expect(screen.getByTestId("meta-carregando")).toBeInTheDocument();
    expect(screen.queryByTestId("meta-verify")).not.toBeInTheDocument();
  });
});

describe("MetaSetup: o webhook na Meta (o passo que deixava o canal em 'aguardando')", () => {
  it("verificar a conta NÃO termina a conexão: leva ao webhook, com URL e token para copiar e a espera ao vivo", async () => {
    const onConnected = vi.fn();
    const escrever = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: escrever }, configurable: true });
    verificar.mockResolvedValue(VERIFICADA);
    render(<MetaSetup onConnected={onConnected} />);
    const passo = await verificarConta();
    expect(onConnected).not.toHaveBeenCalled();
    expect(within(passo).getByTestId("meta-verify-token")).toHaveTextContent("flow_abc");
    expect(within(passo).getByTestId("meta-verificada")).toHaveTextContent("Conta verificada · +55 11 4002-8922");
    expect(within(passo).getByTestId("meta-espera-webhook")).toHaveAttribute("role", "status");
    expect(passo).toHaveTextContent("Casos de uso › Personalizar › Configuração");
    expect(passo).toHaveTextContent("ative messages");
    expect(passo).toHaveTextContent("modo Ao vivo");
    fireEvent.click(screen.getByRole("button", { name: "Copiar URL do webhook" }));
    await waitFor(() => expect(escrever).toHaveBeenCalledWith(expect.stringContaining("/functions/v1/meta-webhook")));
    fireEvent.click(screen.getByRole("button", { name: "Copiar token de verificação" }));
    await waitFor(() => expect(escrever).toHaveBeenCalledWith("flow_abc"));
    expect(screen.getByTestId("meta-abrir-painel")).toHaveAttribute("href", "https://developers.facebook.com/apps");
    // A tela espera a Meta pela conta verificada.
    expect(estado.esperandoCom).toContainEqual(["m1", true]);
  });

  it("no onboarding, só termina quando a Meta confirma o webhook (e uma vez só)", async () => {
    const onConnected = vi.fn();
    verificar.mockResolvedValue(VERIFICADA);
    const { rerender } = render(<MetaSetup onConnected={onConnected} />);
    await verificarConta();
    expect(onConnected).not.toHaveBeenCalled();
    estado.confirmou = true;
    rerender(<MetaSetup onConnected={onConnected} />);
    rerender(<MetaSetup onConnected={() => onConnected()} />);
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
  });

  it("quem saiu no meio volta direto ao webhook, com o token salvo na conta", () => {
    estado.pendente = { id: "m9", phone_number: "+55 11 3333-4444", webhook_verify_token: "flow_salvo" };
    render(<MetaSetup onConnected={vi.fn()} guiado />);
    expect(screen.getByTestId("meta-webhook")).toBeInTheDocument();
    expect(screen.getByTestId("meta-verify-token")).toHaveTextContent("flow_salvo");
    expect(estado.esperandoCom).toContainEqual(["m9", true]);
  });

  it("“Vou terminar depois” devolve a pessoa para quem abriu o guia", () => {
    estado.pendente = { id: "m9", phone_number: null, webhook_verify_token: "flow_salvo" };
    const onLater = vi.fn();
    render(<MetaSetup onConnected={vi.fn()} onLater={onLater} rotuloDepois="Termino depois do tour" />);
    fireEvent.click(screen.getByRole("button", { name: "Termino depois do tour" }));
    expect(onLater).toHaveBeenCalled();
  });

  it("sem a Meta confirmar em 1 minuto, a ajuda com os erros comuns abre sozinha", () => {
    vi.useFakeTimers();
    estado.pendente = { id: "m9", phone_number: null, webhook_verify_token: "flow_salvo" };
    render(<MetaSetup onConnected={vi.fn()} />);
    const ajuda = () => screen.getByTestId("meta-ajuda-webhook");
    expect(ajuda()).not.toHaveAttribute("open");
    act(() => {
      vi.advanceTimersByTime(ESPERA_ANTES_DA_AJUDA_MS + 10);
    });
    expect(ajuda()).toHaveAttribute("open");
    expect(ajuda()).toHaveTextContent("O token de verificação não confere");
    expect(screen.getByTestId("meta-espera-webhook")).toHaveTextContent("Ainda esperando a Meta");
  });
});

describe("MetaSetup guiado (assistente de Configurações › Canais)", () => {
  it("começa pelo “Antes de começar”, com a saída para a Zernio", () => {
    const trocar = vi.fn();
    render(<MetaSetup onConnected={vi.fn()} guiado onTrocarParaZernio={trocar} />);
    expect(screen.getByTestId("meta-antes")).toHaveTextContent("Conta Business verificada na Meta");
    expect(screen.getByRole("list", { name: "Etapas da conexão" })).toHaveTextContent("Antes de começar");
    fireEvent.click(screen.getByTestId("meta-usar-zernio"));
    expect(trocar).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("meta-tenho-tudo"));
    expect(screen.getByTestId("meta-verify")).toBeInTheDocument();
  });

  it("sem guia (onboarding), vai direto aos dados, sem o “Antes de começar”", () => {
    render(<MetaSetup onConnected={vi.fn()} />);
    expect(screen.queryByTestId("meta-antes")).not.toBeInTheDocument();
    expect(screen.getByTestId("meta-verify")).toBeInTheDocument();
  });

  it("a Meta confirmou → o teste da primeira mensagem, que pode ser pulado", async () => {
    estado.pendente = { id: "m9", phone_number: "+55 11 3333-4444", webhook_verify_token: "flow_salvo" };
    estado.confirmou = true;
    const onConnected = vi.fn();
    render(<MetaSetup onConnected={onConnected} guiado />);
    expect(await screen.findByTestId("meta-confirmado")).toHaveTextContent("A Meta confirmou o webhook.");
    expect(onConnected).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("meta-pular-teste"));
    expect(onConnected).toHaveBeenCalledTimes(1);
  });

  it("o teste espera a primeira mensagem; quando chega, a conexão termina levando o que chegou", async () => {
    estado.pendente = { id: "m9", phone_number: "+55 11 3333-4444", webhook_verify_token: "flow_salvo" };
    estado.confirmou = true;
    const onConnected = vi.fn();
    const { rerender } = render(<MetaSetup onConnected={onConnected} guiado />);
    fireEvent.click(await screen.findByTestId("meta-fazer-teste"));
    expect(screen.getByTestId("meta-teste")).toHaveTextContent("+55 11 3333-4444");
    expect(screen.getByTestId("meta-espera-mensagem")).toHaveTextContent("Esperando a primeira mensagem");
    expect(onConnected).not.toHaveBeenCalled();
    estado.mensagem = { content: "oi" };
    rerender(<MetaSetup onConnected={onConnected} guiado />);
    await waitFor(() => expect(onConnected).toHaveBeenCalledWith({ primeiraMensagem: "oi" }));
    expect(onConnected).toHaveBeenCalledTimes(1);
  });
});
