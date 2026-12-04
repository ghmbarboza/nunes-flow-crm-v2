import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { ActivityFormDialog } from "./ActivityFormDialog";

const banco = vi.hoisted(() => ({ criar: vi.fn(), atualizar: vi.fn(), lerNegocios: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useContacts", () => ({ useContacts: () => ({ data: [] }) }));
vi.mock("@/hooks/useDeals", () => ({
  useDeals: (opcoes?: { ativo?: boolean }) => {
    banco.lerNegocios(opcoes);
    return { data: [] };
  },
}));
vi.mock("@/hooks/useActivities", async (original) => {
  const real = await original<typeof import("@/hooks/useActivities")>();
  return {
    ...real,
    useCreateActivity: () => ({ mutateAsync: banco.criar, isPending: false }),
    useUpdateActivity: () => ({ mutateAsync: banco.atualizar, isPending: false }),
  };
});

function salvar(aoSalvar?: (s: unknown) => void) {
  const fechar = vi.fn();
  render(<ActivityFormDialog open onOpenChange={fechar} aoSalvar={aoSalvar} />);
  fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Ligar amanhã" } });
  fireEvent.click(screen.getByTestId("activity-submit"));
  return fechar;
}

beforeEach(() => {
  banco.criar.mockReset().mockResolvedValue({ id: "a1" });
  banco.lerNegocios.mockReset();
  vi.mocked(toast.success).mockClear();
});

describe("ActivityFormDialog: aviso ao salvar", () => {
  it("com aoSalvar, quem abriu decide: a janela não avisa e entrega o salvo", async () => {
    const aoSalvar = vi.fn();
    const antes = Date.now();
    const fechar = salvar(aoSalvar);
    await waitFor(() => expect(fechar).toHaveBeenCalledWith(false));
    // O tipo gravado vai junto: a lista filtrada por tipo pode não ter o salvo.
    expect(aoSalvar).toHaveBeenCalledWith({ id: "a1", criado: true, desde: expect.any(Number) }, "task");
    expect(aoSalvar.mock.calls[0][0].desde).toBeGreaterThanOrEqual(antes);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sem aoSalvar (ficha do contato, negócio), segue avisando, com o nome que a janela usa", async () => {
    const fechar = salvar();
    await waitFor(() => expect(fechar).toHaveBeenCalledWith(false));
    expect(toast.success).toHaveBeenCalledWith("Tarefa criada.");
  });

  it("sem aoSalvar e com outro tipo, o aviso diz atividade", async () => {
    const fechar = vi.fn();
    render(<ActivityFormDialog open onOpenChange={fechar} />);
    fireEvent.change(screen.getByDisplayValue("Tarefa"), { target: { value: "call" } });
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Ligar amanhã" } });
    fireEvent.click(screen.getByTestId("activity-submit"));
    await waitFor(() => expect(fechar).toHaveBeenCalledWith(false));
    expect(toast.success).toHaveBeenCalledWith("Atividade criada.");
  });

  it("editar abre o prazo no dia que a lista mostra (Brasília), mesmo com hora: salvar não muda o dia", () => {
    // 02h UTC de 19/11 são 23h de 18/11 em Brasília (prazo vindo do Cal.com, com hora).
    const atividade = {
      id: "a9", type: "task", title: "Retorno", body: null, due_date: "2026-11-19T02:00:00Z",
      contact_id: null, deal_id: null, company_id: null, completed_at: null,
    } as unknown as Parameters<typeof ActivityFormDialog>[0]["activity"];
    render(<ActivityFormDialog open onOpenChange={vi.fn()} activity={atividade} />);
    expect(screen.getByLabelText("Prazo")).toHaveValue("2026-11-18");
  });

  it("o tipo E-mail com hífen", () => {
    render(<ActivityFormDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByRole("option", { name: "E-mail" })).toBeInTheDocument();
  });
});

describe("ActivityFormDialog: os negócios do seletor", () => {
  it("só lê os negócios com a janela aberta (fechada, ela fica montada na tela de tarefas)", () => {
    const { rerender } = render(<ActivityFormDialog open={false} onOpenChange={vi.fn()} />);
    expect(banco.lerNegocios).toHaveBeenLastCalledWith({ ativo: false });
    rerender(<ActivityFormDialog open onOpenChange={vi.fn()} />);
    expect(banco.lerNegocios).toHaveBeenLastCalledWith({ ativo: true });
  });
});

describe("ActivityFormDialog: nome da janela", () => {
  it("aberta pelo \"Nova tarefa\" (tipo Tarefa): \"Nova tarefa\", \"Criar tarefa\" e sem a lista de tipos", () => {
    render(<ActivityFormDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Nova tarefa" })).toBeInTheDocument();
    expect(screen.getByTestId("activity-submit")).toHaveTextContent("Criar tarefa");
    expect(screen.queryByText(/Ligação, e-mail/)).toBeNull();
  });

  it("com o tipo travado em Tarefa, também é tarefa", () => {
    render(<ActivityFormDialog open onOpenChange={vi.fn()} lockedType="task" />);
    expect(screen.getByRole("heading", { name: "Nova tarefa" })).toBeInTheDocument();
  });

  it("trocar para outro tipo volta a ser \"atividade\"", () => {
    render(<ActivityFormDialog open onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByTestId("activity-dialog").querySelector("select")!, { target: { value: "call" } });
    expect(screen.getByRole("heading", { name: "Nova atividade" })).toBeInTheDocument();
    expect(screen.getByTestId("activity-submit")).toHaveTextContent("Criar atividade");
    expect(screen.getByText(/Ligação, e-mail/)).toBeInTheDocument();
  });
});
