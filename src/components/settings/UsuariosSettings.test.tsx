import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import UsuariosSettings from "./UsuariosSettings";

/**
 * Usuários: a equipe primeiro e "Segurança e acesso" por último, na âncora
 * `#seguranca` (o link antigo /settings/security leva até ela). As regras de
 * acesso gravam em project_config como antes; o erro de validação fica no campo.
 */

const { estado, banco } = vi.hoisted(() => ({
  estado: { admin: true, papel: null as string | null },
  banco: {
    linhas: [] as { key: string; value: string }[],
    update: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ isAdmin: estado.admin, profile: estado.papel ? { crm_role: estado.papel } : null }),
}));
vi.mock("@/components/settings/TeamSettings", () => ({ default: () => <section data-testid="equipe" /> }));
vi.mock("@/components/team/AgentLoadPanel", () => ({ AgentLoadPanel: () => <section data-testid="atendimento" /> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => Promise.resolve({ data: banco.linhas, error: null }),
      update: (valores: unknown) => ({ eq: (coluna: string, chave: string) => banco.update(valores, coluna, chave) }),
    }),
  },
}));

beforeEach(() => {
  estado.admin = true;
  estado.papel = null;
  banco.linhas = [
    { key: "require_account_approval", value: "false" },
    { key: "restrict_signup_by_domain", value: "true" },
    { key: "allowed_email_domains", value: "empresa.com.br" },
  ];
  banco.update.mockReset();
  banco.update.mockResolvedValue({ error: null });
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("UsuariosSettings", () => {
  it("a equipe, o atendimento e, por último, Segurança e acesso na âncora #seguranca", async () => {
    const { container } = render(<UsuariosSettings />);
    const secoes = Array.from(container.firstElementChild!.children);
    expect(secoes.map((s) => s.getAttribute("data-testid"))).toEqual(["equipe", "atendimento", "settings-secao-seguranca"]);
    const seguranca = secoes[2];
    expect(seguranca).toHaveAttribute("id", "seguranca");
    expect(within(seguranca as HTMLElement).getByRole("heading", { level: 2, name: "Segurança e acesso" })).toBeInTheDocument();
    expect(await screen.findByRole("switch", { name: "Exigir aprovação para novas contas" })).toBeInTheDocument();
  });

  it("sem administrador, sem a seção de segurança", () => {
    estado.admin = false;
    render(<UsuariosSettings />);
    expect(document.getElementById("seguranca")).toBeNull();
  });
});

describe("Segurança e acesso", () => {
  it("o interruptor grava o mesmo valor de antes, sem aviso de sucesso (ele mesmo mostra)", async () => {
    render(<UsuariosSettings />);
    fireEvent.click(await screen.findByRole("switch", { name: "Exigir aprovação para novas contas" }));
    await waitFor(() =>
      expect(banco.update).toHaveBeenCalledWith(expect.objectContaining({ value: "true" }), "key", "require_account_approval"),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o erro do servidor continua no aviso de erro", async () => {
    banco.update.mockResolvedValue({ error: { message: "sem permissão" } });
    render(<UsuariosSettings />);
    fireEvent.click(await screen.findByRole("switch", { name: "Restringir cadastro por domínio de e-mail" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("sem permissão"));
  });

  it("domínio inválido: o erro aparece no campo e nada é gravado", async () => {
    render(<UsuariosSettings />);
    const campo = await screen.findByLabelText("Novo domínio");
    fireEvent.change(campo, { target: { value: "empresa" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    expect(await screen.findByText("Escreva só o domínio, como empresa.com.br.")).toBeInTheDocument();
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(banco.update).not.toHaveBeenCalled();
  });

  it("adicionar grava a lista inteira e o domínio aparece na tela", async () => {
    render(<UsuariosSettings />);
    fireEvent.change(await screen.findByLabelText("Novo domínio"), { target: { value: "Filial.com.br" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    await waitFor(() =>
      expect(banco.update).toHaveBeenCalledWith(
        expect.objectContaining({ value: "empresa.com.br,filial.com.br" }), "key", "allowed_email_domains",
      ),
    );
    expect(await screen.findByRole("button", { name: "Remover filial.com.br" })).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Segurança e acesso: remover um domínio", () => {
  it("o x do domínio grava a lista sem ele, e ele sai da tela (sem aviso de sucesso)", async () => {
    banco.linhas = [
      { key: "restrict_signup_by_domain", value: "true" },
      { key: "allowed_email_domains", value: "empresa.com.br,filial.com.br" },
    ];
    render(<UsuariosSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Remover filial.com.br" }));
    await waitFor(() =>
      expect(banco.update).toHaveBeenCalledWith(expect.objectContaining({ value: "empresa.com.br" }), "key", "allowed_email_domains"),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remover filial.com.br" })).toBeNull());
    expect(screen.getByRole("button", { name: "Remover empresa.com.br" })).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("tirar o último domínio avisa que ninguém novo consegue se cadastrar", async () => {
    render(<UsuariosSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Remover empresa.com.br" }));
    await waitFor(() =>
      expect(banco.update).toHaveBeenCalledWith(expect.objectContaining({ value: "" }), "key", "allowed_email_domains"),
    );
    expect(await screen.findByText("Nenhum domínio na lista: ninguém novo consegue se cadastrar.")).toBeInTheDocument();
  });

  it("se o servidor recusa, o domínio fica na lista e o erro avisa", async () => {
    banco.update.mockResolvedValue({ error: { message: "sem permissão" } });
    render(<UsuariosSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Remover empresa.com.br" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("sem permissão"));
    expect(screen.getByRole("button", { name: "Remover empresa.com.br" })).toBeInTheDocument();
  });
});

describe("Usuários: o que cada papel vê (EquipeSettings)", () => {
  it("administrador: a equipe e o atendimento agora", () => {
    render(<UsuariosSettings />);
    expect(screen.getByTestId("equipe")).toBeInTheDocument();
    expect(screen.getByTestId("atendimento")).toBeInTheDocument();
  });

  it.each(["gerente", "diretor"])("%s: só o atendimento agora, sem a equipe nem a segurança", (papel) => {
    estado.admin = false;
    estado.papel = papel;
    render(<UsuariosSettings />);
    expect(screen.getByTestId("atendimento")).toBeInTheDocument();
    expect(screen.queryByTestId("equipe")).toBeNull();
    expect(screen.queryByText("Acesso restrito")).toBeNull();
    expect(document.getElementById("seguranca")).toBeNull();
  });

  it.each([null, "vendedor"])("membro (papel %s): o aviso de acesso restrito, sem a equipe nem o atendimento", (papel) => {
    estado.admin = false;
    estado.papel = papel;
    render(<UsuariosSettings />);
    expect(screen.getByText("Acesso restrito")).toBeInTheDocument();
    expect(screen.getByText("O painel da equipe é para administradores, diretores e gerentes.")).toBeInTheDocument();
    expect(screen.queryByTestId("equipe")).toBeNull();
    expect(screen.queryByTestId("atendimento")).toBeNull();
  });
});
