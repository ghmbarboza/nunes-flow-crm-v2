// Configurações › E-mail: três seções do kit, os links para Integrações com
// retorno no hover (BotaoLink discreto), o estado com o `Estado` e os avisos
// pela regra de Vendas (o domínio aparece na tela, sem aviso de sucesso).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import EmailSettings from "./EmailSettings";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const banco = vi.hoisted(() => ({
  config: { provider: "gmail", from_name: "Equipe", from_email: "contato@empresa.com.br", reply_to: null, domain_verified: false },
  chaveResend: false,
  gmail: null as { email: string } | null,
  salvar: vi.fn(),
  dominio: vi.fn(),
  teste: vi.fn(),
}));

vi.mock("@/hooks/useEmailSettings", () => ({
  useEmailSettings: () => ({ data: banco.config, isLoading: false }),
  useSaveEmailSettings: () => ({ mutateAsync: banco.salvar, isPending: false }),
  useCheckEmailDomain: () => ({ mutateAsync: banco.dominio, isPending: false }),
  useSendTestEmail: () => ({ mutateAsync: banco.teste, isPending: false }),
}));
vi.mock("@/hooks/useEmailConnection", () => ({ useEmailConnection: () => ({ data: banco.gmail }) }));
vi.mock("@/hooks/useOrgApiKey", () => ({ useOrgApiKey: () => ({ data: banco.chaveResend }) }));

const abrir = () =>
  render(
    <MemoryRouter>
      <EmailSettings />
    </MemoryRouter>,
  );

beforeEach(() => {
  banco.chaveResend = false;
  banco.gmail = null;
  banco.salvar.mockReset().mockResolvedValue(undefined);
  banco.dominio.mockReset();
  banco.teste.mockReset().mockResolvedValue({ provider: "gmail", to: "eu@empresa.com.br" });
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.warning).mockReset();
});

describe("Configurações › E-mail", () => {
  it("três seções do kit, cada uma com o título h2", () => {
    abrir();
    const raiz = screen.getByTestId("email-settings");
    expect(within(raiz).getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Por onde os e-mails saem",
      "Resend",
      "Gmail",
    ]);
    expect(screen.getByTestId("resend-section")).toBeInTheDocument();
    expect(screen.getByTestId("gmail-section")).toBeInTheDocument();
  });

  it("os campos são os do kit, com os ids e testids de hoje", () => {
    abrir();
    expect(screen.getByLabelText("Nome do remetente")).toHaveAttribute("id", "from_name");
    expect(screen.getByTestId("email-from-email")).toHaveAttribute("id", "from_email");
    expect(screen.getByLabelText("Responder para (opcional)")).toHaveAttribute("id", "reply_to");
    expect(screen.getByTestId("email-provider-gmail")).toHaveAttribute("aria-checked", "true");
  });

  it("sem chave e sem Gmail: Cadastrar e Conectar em Integrações, links do kit com hover", () => {
    abrir();
    const cadastrar = screen.getByRole("link", { name: "Cadastrar em Integrações" });
    expect(cadastrar).toHaveAttribute("data-testid", "email-resend-integracoes");
    expect(cadastrar).toHaveAttribute("href", "/settings/integrations?integration=gmail");
    // BotaoLink discreto: o kit dá o fundo no hover (Botao.module.css).
    expect(cadastrar).toHaveAttribute("data-variante", "discreto");

    const conectar = screen.getByRole("link", { name: "Conectar em Integrações" });
    expect(conectar).toHaveAttribute("data-testid", "email-gmail-integracoes");
    expect(conectar).toHaveAttribute("href", "/settings/integrations?integration=gmail");
    expect(conectar).toHaveAttribute("data-variante", "discreto");

    expect(screen.getByTestId("email-resend-chave")).toHaveTextContent("Falta a chave");
    expect(screen.getByTestId("email-resend-chave").querySelector("[data-tom]")).toHaveAttribute("data-tom", "atencao");
    expect(screen.getByTestId("email-gmail-estado")).toHaveTextContent("Nenhuma conta conectada");
  });

  it("o link para Integrações alinha com o texto do cartão quando abre a linha", async () => {
    abrir();
    const { default: estilos } = await import("@/components/settings/email/Email.module.css");
    const link = (estilos as Record<string, string>).link;
    expect(link).toBeTruthy();
    expect(screen.getByTestId("email-resend-integracoes")).toHaveClass(link);
    expect(screen.getByTestId("email-gmail-integracoes")).toHaveClass(link);
    const { bloco, lerCss } = await import("@/test/css");
    expect(bloco(lerCss("components/settings/email/Email.module.css"), ".link")).toContain("margin-left: calc(-1 * var(--via-esp-4))");
    // A margem é o recuo do botão compacto: se um mudar, o outro muda junto.
    expect(bloco(lerCss("components/via/Botao.module.css"), ".botao[data-tamanho='compacto']")).toContain(
      "padding: var(--via-esp-1) var(--via-esp-4)",
    );
  });

  it("com chave e Gmail: Gerenciar, e o estado de sucesso", () => {
    banco.chaveResend = true;
    banco.gmail = { email: "eu@empresa.com.br" };
    abrir();
    expect(screen.getByTestId("email-resend-integracoes")).toHaveTextContent("Gerenciar em Integrações");
    expect(screen.getByTestId("email-gmail-integracoes")).toHaveTextContent("Gerenciar em Integrações");
    expect(screen.getByTestId("email-resend-chave").querySelector("[data-tom]")).toHaveAttribute("data-tom", "sucesso");
    expect(screen.getByTestId("email-gmail-estado")).toHaveTextContent("Conta conectada: eu@empresa.com.br");
  });

  it("salvar grava o de sempre e avisa (nada na tela mostra que gravou)", async () => {
    abrir();
    fireEvent.click(screen.getByTestId("email-provider-resend"));
    fireEvent.change(screen.getByTestId("email-from-email"), { target: { value: " Vendas@Empresa.com.br " } });
    fireEvent.click(screen.getByTestId("email-save"));
    await waitFor(() =>
      expect(banco.salvar).toHaveBeenCalledWith({
        provider: "resend", from_name: "Equipe", from_email: "vendas@empresa.com.br", reply_to: null,
      }),
    );
    expect(toast.success).toHaveBeenCalledWith("Configuração de e-mail salva.");
  });

  it("o domínio consultado aparece no cartão, em português e sem aviso de sucesso", async () => {
    banco.chaveResend = true;
    banco.dominio.mockResolvedValue({
      domain: "empresa.com.br", found: true, verified: false, status: "pending",
      records: [{ record: "SPF", type: "TXT", name: "send", value: "v=spf1", status: "not_started" }],
    });
    abrir();
    fireEvent.click(screen.getByTestId("email-check-domain"));
    const status = await screen.findByTestId("email-domain-status");
    expect(status).toHaveTextContent("empresa.com.br: aguardando");
    expect(status).toHaveTextContent("(não começou)");
    expect(status.textContent).not.toMatch(/pending|not_started/);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("cadastrado no Resend sem situação ainda: 'aguardando', sem o fim vazio", async () => {
    banco.chaveResend = true;
    banco.dominio.mockResolvedValue({ domain: "empresa.com.br", found: true, verified: false, status: null, records: [] });
    abrir();
    fireEvent.click(screen.getByTestId("email-check-domain"));
    const status = await screen.findByTestId("email-domain-status");
    expect(status).toHaveTextContent("empresa.com.br: aguardando");
    expect(status.textContent).not.toMatch(/: $/);
  });

  it("sem a chave, o cartão do Resend diz que ela falta uma vez no texto (e o estado no topo), não três", () => {
    abrir();
    const resend = screen.getByTestId("resend-section");
    expect(resend.textContent).not.toMatch(/Falta cadastrar a chave/);
    expect(resend.textContent?.match(/Cadastre a chave/g)).toHaveLength(1);
    expect(screen.getByTestId("email-resend-chave")).toHaveTextContent("Falta a chave");
  });

  it("com a chave, a frase diz onde ela está guardada", () => {
    banco.chaveResend = true;
    abrir();
    expect(screen.getByTestId("resend-section")).toHaveTextContent("A chave do Resend está guardada em Integrações.");
  });

  it("os exemplos dos campos são curtos, para caber nos três lado a lado", () => {
    abrir();
    expect(screen.getByLabelText("E-mail do remetente")).toHaveAttribute("placeholder", "contato@empresa.com");
    expect(screen.getByLabelText("Responder para (opcional)")).toHaveAttribute("placeholder", "vendas@empresa.com");
    for (const campo of ["Nome do remetente", "E-mail do remetente", "Responder para (opcional)"]) {
      expect((screen.getByLabelText(campo).getAttribute("placeholder") ?? "").length, campo).toBeLessThanOrEqual(20);
    }
  });

  it("sem chave, verificar o domínio fica travado e diz o que falta", () => {
    abrir();
    expect(screen.getByTestId("email-check-domain")).toBeDisabled();
    expect(screen.getByTestId("resend-section")).toHaveTextContent("Cadastre a chave em Integrações");
  });

  it("a frase do domínio pede só o que falta", () => {
    const antes = banco.config;
    try {
      // Com a chave e sem o remetente: não manda cadastrar a chave que já está lá.
      banco.chaveResend = true;
      banco.config = { ...antes, from_email: "" };
      const com = abrir();
      expect(screen.getByTestId("resend-section")).toHaveTextContent("Salve o e-mail do remetente para verificar o domínio.");
      expect(screen.getByTestId("resend-section")).not.toHaveTextContent("Cadastre a chave");
      com.unmount();
      // Sem a chave e sem o remetente: as duas coisas.
      banco.chaveResend = false;
      const sem = abrir();
      expect(screen.getByTestId("resend-section")).toHaveTextContent(
        "Cadastre a chave em Integrações e salve o e-mail do remetente para verificar o domínio.",
      );
      sem.unmount();
      // Sem a chave e com o remetente: só a chave.
      banco.config = antes;
      abrir();
      expect(screen.getByTestId("resend-section")).toHaveTextContent("Cadastre a chave em Integrações para verificar o domínio.");
      expect(screen.getByTestId("resend-section")).not.toHaveTextContent("salve o e-mail");
    } finally {
      banco.config = antes;
    }
  });

  it("o teste de envio avisa para onde foi", async () => {
    abrir();
    fireEvent.click(screen.getByTestId("email-send-test"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("E-mail de teste enviado para eu@empresa.com.br pelo Gmail."));
  });

  it("sem travessão, OAuth nem inbox na tela", () => {
    abrir();
    const texto = screen.getByTestId("email-settings").textContent ?? "";
    expect(texto).not.toMatch(/[—–]|OAuth|inbox|API/);
  });
});
