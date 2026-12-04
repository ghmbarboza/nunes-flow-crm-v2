import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { Company } from "@/hooks/useCompanies";
import { CompanyFormDialog } from "./CompanyFormDialog";

const { banco } = vi.hoisted(() => ({ banco: { criar: vi.fn(), editar: vi.fn() } }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useCompanies", () => ({
  useCreateCompany: () => ({ mutateAsync: banco.criar, isPending: false }),
  useUpdateCompany: () => ({ mutateAsync: banco.editar, isPending: false }),
}));
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMembers: () => ({ data: [{ id: "u1", full_name: "Bia Rocha" }] }) }));

const ACME = { id: "c1", name: "Acme", domain: null, website: null, industry: null, size: null, owner_id: null } as Company;

// O relógio: 1000 antes de gravar, 5000 depois. O `desde` tem que ser o de antes.
const ANTES = 1000;
const DEPOIS = 5000;

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(ANTES);
  const gravar = (resposta: unknown) => async () => {
    vi.mocked(Date.now).mockReturnValue(DEPOIS);
    return resposta;
  };
  banco.criar.mockReset().mockImplementation(gravar({ id: "nova" }));
  banco.editar.mockReset().mockImplementation(gravar({ id: "c1" }));
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const digitarNome = (texto: string) => fireEvent.change(screen.getByLabelText("Nome"), { target: { value: texto } });
const salvar = () => fireEvent.click(screen.getByTestId("company-submit"));

describe("CompanyFormDialog: aoSalvar", () => {
  it("criar com aoSalvar: chama com o id novo e o relógio de antes de gravar, sem aviso de sucesso", async () => {
    const aoSalvar = vi.fn();
    const fechar = vi.fn();
    render(<CompanyFormDialog open onOpenChange={fechar} aoSalvar={aoSalvar} />);
    digitarNome("Nova Ltda");
    salvar();

    await waitFor(() => expect(aoSalvar).toHaveBeenCalledWith({ id: "nova", criado: true, desde: ANTES }));
    expect(toast.success).not.toHaveBeenCalled();
    expect(fechar).toHaveBeenCalledWith(false);
  });

  it("editar com aoSalvar: chama com o id da empresa e criado falso", async () => {
    const aoSalvar = vi.fn();
    render(<CompanyFormDialog open onOpenChange={() => {}} company={ACME} aoSalvar={aoSalvar} />);
    salvar();

    await waitFor(() => expect(aoSalvar).toHaveBeenCalledWith({ id: "c1", criado: false, desde: ANTES }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sem aoSalvar (aberta de outro lugar), avisa como sempre", async () => {
    const { rerender } = render(<CompanyFormDialog open onOpenChange={() => {}} />);
    digitarNome("Nova Ltda");
    salvar();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Empresa criada."));

    rerender(<CompanyFormDialog open onOpenChange={() => {}} company={ACME} />);
    salvar();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Empresa atualizada."));
  });

  it("erro ao gravar avisa e não chama aoSalvar", async () => {
    banco.criar.mockRejectedValue(new Error("caiu"));
    const aoSalvar = vi.fn();
    render(<CompanyFormDialog open onOpenChange={() => {}} aoSalvar={aoSalvar} />);
    digitarNome("Nova Ltda");
    salvar();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não foi possível salvar: caiu"));
    expect(aoSalvar).not.toHaveBeenCalled();
  });
});

describe("CompanyFormDialog: textos e celular", () => {
  it("o campo é 'Responsável', não 'Owner'", () => {
    render(<CompanyFormDialog open onOpenChange={() => {}} />);
    const janela = screen.getByTestId("company-dialog");
    expect(screen.getByText("Responsável")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Sem responsável" })).toBeInTheDocument();
    expect(janela).not.toHaveTextContent(/owner/i);
  });

  it("a janela rola por dentro: o salvar fica alcançável no celular", () => {
    render(<CompanyFormDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId("company-dialog")).toHaveClass("max-h-[90dvh]", "overflow-y-auto");
  });
});
