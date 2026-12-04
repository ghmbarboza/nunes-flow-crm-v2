import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { TemplateFormDialog } from "./TemplateFormDialog";

const salvar = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useEmailTemplates", () => ({
  useSaveEmailTemplate: () => salvar,
}));

const MODELO = {
  id: "t1",
  name: "Boas-vindas",
  subject: "Oi",
  body_html: `<p>Olá {{contact.first_name}}</p><img src=x onerror="window.__xss=1">`,
};

beforeEach(() => {
  salvar.mutateAsync = vi.fn().mockImplementation(async (m: { id?: string }) => ({ id: m.id ?? "novo-1" }));
  salvar.isPending = false;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("TemplateFormDialog: preview isolado", () => {
  it("mostra o modelo preenchido num iframe sem script, nunca na página", () => {
    render(<TemplateFormDialog open onOpenChange={() => {}} template={MODELO as never} />);
    const aba = screen.getByRole("tab", { name: "Prévia" });
    fireEvent.mouseDown(aba);
    fireEvent.click(aba);

    const quadro = document.querySelector("iframe");
    expect(quadro).not.toBeNull();
    expect(quadro!.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(quadro!.getAttribute("srcdoc")).not.toContain("onerror");
    expect(quadro!.getAttribute("srcdoc")).not.toContain("{{contact.first_name}}");
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("TemplateFormDialog: textos e campos", () => {
  it("criar: 'Novo modelo', com Nome, Assunto e Conteúdo", () => {
    render(<TemplateFormDialog open onOpenChange={() => {}} />);
    expect(screen.getByRole("heading", { name: "Novo modelo" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nome")).toHaveAttribute("id", "tpl-name");
    expect(screen.getByLabelText("Assunto")).toHaveAttribute("id", "tpl-subject");
    expect(screen.getByLabelText("Conteúdo").tagName).toBe("TEXTAREA");
    expect(screen.getByRole("button", { name: "Criar modelo" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/template|—/i);
  });

  it("editar: 'Editar modelo' com os dados do modelo", () => {
    render(<TemplateFormDialog open onOpenChange={() => {}} template={MODELO as never} />);
    expect(screen.getByRole("heading", { name: "Editar modelo" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nome")).toHaveValue("Boas-vindas");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeInTheDocument();
  });

  it("no celular a janela rola por dentro", () => {
    render(<TemplateFormDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId("template-dialog")).toHaveClass("max-h-[90dvh]", "overflow-y-auto");
  });

  it("clicar numa variável insere no conteúdo; o botão diz o dado em português", () => {
    render(<TemplateFormDialog open onOpenChange={() => {}} />);
    const empresa = screen.getByRole("button", { name: "Inserir empresa" });
    expect(empresa).toHaveTextContent("Empresa");
    expect(empresa).toHaveAttribute("title", "{{company.name}}");
    fireEvent.click(empresa);
    expect(screen.getByLabelText("Conteúdo")).toHaveValue("{{company.name}}");
  });

  it("as variáveis respondem ao hover (ciano névoa) e têm o anel de foco", () => {
    render(<TemplateFormDialog open onOpenChange={() => {}} />);
    const botao = screen.getByRole("button", { name: "Inserir nome do contato" });
    const classe = botao.className;
    expect(classe).toMatch(/variavel/);
    const css = readFileSync(resolve(__dirname, "TemplateFormDialog.module.css"), "utf8");
    expect(css).toMatch(/\.variavel:hover\s*\{[^}]*background:\s*var\(--via-ciano-nevoa\)/);
    expect(css).toMatch(/\.variavel:focus-visible\s*\{[^}]*box-shadow:\s*var\(--via-anel\)/);
  });
});

describe("TemplateFormDialog: salvar", () => {
  it("com aoSalvar, ao editar: passa o id do modelo, sem aviso", async () => {
    const aoSalvar = vi.fn();
    const fechar = vi.fn();
    render(<TemplateFormDialog open onOpenChange={fechar} template={MODELO as never} aoSalvar={aoSalvar} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(aoSalvar).toHaveBeenCalled());
    const [salvo] = aoSalvar.mock.calls[0];
    expect(salvo).toMatchObject({ id: "t1", criado: false });
    expect(typeof salvo.desde).toBe("number");
    expect(fechar).toHaveBeenCalledWith(false);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("com aoSalvar, ao criar: passa o id que o banco devolveu (a lista destaca o novo)", async () => {
    const aoSalvar = vi.fn();
    render(<TemplateFormDialog open onOpenChange={() => {}} aoSalvar={aoSalvar} />);
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "  Retorno  " } });
    fireEvent.change(screen.getByLabelText("Assunto"), { target: { value: "Olá" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar modelo" }));
    await waitFor(() => expect(aoSalvar).toHaveBeenCalled());
    expect(aoSalvar.mock.calls[0][0]).toMatchObject({ id: "novo-1", criado: true });
    expect(salvar.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ name: "Retorno", subject: "Olá" }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sem aoSalvar, avisa como sempre", async () => {
    render(<TemplateFormDialog open onOpenChange={() => {}} template={MODELO as never} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Modelo salvo."));
  });

  it("sem nome ou assunto, avisa e não grava", () => {
    render(<TemplateFormDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Criar modelo" }));
    expect(toast.error).toHaveBeenCalledWith("Informe o nome e o assunto do modelo.");
    expect(salvar.mutateAsync).not.toHaveBeenCalled();
  });

  it("erro ao salvar avisa e a janela fica aberta", async () => {
    salvar.mutateAsync = vi.fn().mockRejectedValue(new Error("sem permissão"));
    const fechar = vi.fn();
    render(<TemplateFormDialog open onOpenChange={fechar} template={MODELO as never} aoSalvar={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    });
    expect(toast.error).toHaveBeenCalledWith("sem permissão");
    expect(fechar).not.toHaveBeenCalled();
  });

  it("enquanto salva, o botão gira", () => {
    salvar.isPending = true;
    render(<TemplateFormDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId("template-salvar")).toHaveAttribute("aria-busy", "true");
  });
});
