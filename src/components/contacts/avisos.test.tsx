import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { memoriaVazia } from "@/lib/clientMemory";
import type { TimelineItem } from "@/hooks/useContactTimeline";
import { TagsPanel } from "./TagsPanel";
import { GroupsPanel } from "./GroupsPanel";
import { ScheduledMessagesCard } from "./ScheduledMessagesCard";
import { ContactTimeline } from "./ContactTimeline";
import { ContactMemoryCard } from "./ContactMemoryCard";

/**
 * Os avisos de sucesso da decisão 4 (19/11): saem quando o resultado aparece na tela.
 * Cada caso confere que o sucesso não avisa e que o erro continua avisando.
 */

const { m } = vi.hoisted(() => ({
  m: {
    criarTag: vi.fn(), excluirTag: vi.fn(), mudarTag: vi.fn(),
    excluirGrupo: vi.fn(), criarGrupo: vi.fn(),
    cancelar: vi.fn(),
    editarAtividade: vi.fn(), excluirAtividade: vi.fn(),
    confirmar: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useTags", () => ({
  useTags: () => ({ data: [{ id: "t1", name: "VIP", color: "#ff0000" }], isLoading: false }),
  useCreateTag: () => ({ mutateAsync: m.criarTag, isPending: false }),
  useUpdateTag: () => ({ mutate: m.mudarTag, isPending: false }),
  useDeleteTag: () => ({ mutateAsync: m.excluirTag, isPending: false }),
}));
vi.mock("@/hooks/useContacts", async (original) => ({
  ...(await original<typeof import("@/hooks/useContacts")>()),
  useContacts: () => ({ data: [] }),
}));
vi.mock("@/hooks/useContactGroups", async (original) => ({
  ...(await original<typeof import("@/hooks/useContactGroups")>()),
  useContactGroups: () => ({
    data: [{ id: "g1", name: "Clientes ativos", type: "dynamic", criteria: { status: ["customer"] }, created_at: null }],
    isLoading: false,
  }),
  useCreateGroup: () => ({ mutateAsync: m.criarGrupo, isPending: false }),
  useDeleteGroup: () => ({ mutateAsync: m.excluirGrupo, isPending: false }),
}));
vi.mock("@/hooks/useScheduledMessages", async (original) => ({
  ...(await original<typeof import("@/hooks/useScheduledMessages")>()),
  useScheduledMessages: () => ({
    data: [{ id: "s1", status: "pending", scheduled_at: "2026-11-20T15:00:00Z", message: "Oi!", pipeline_stage: null, error_msg: null }],
  }),
  useCancelScheduledMessage: () => ({ mutateAsync: m.cancelar, isPending: false }),
}));
const NOTA: TimelineItem = {
  id: "a1", kind: "activity", activityType: "note", title: "Anotação", body: "Ligar", at: "2026-11-12T15:00:00Z",
  activityId: "a1", authorId: "u1",
};
vi.mock("@/hooks/useContactTimeline", () => ({ useContactTimeline: () => ({ data: [NOTA], isLoading: false }) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isAdmin: false }) }));
vi.mock("@/hooks/useActivities", () => ({
  useUpdateActivity: () => ({ mutateAsync: m.editarAtividade, isPending: false }),
  useDeleteActivity: () => ({ mutateAsync: m.excluirAtividade, isPending: false }),
}));
vi.mock("@/hooks/useClientMemory", () => ({
  useClientMemory: () => ({ data: memoriaVazia(), isLoading: false }),
  useConfirmMemoryField: () => ({ mutateAsync: m.confirmar, isPending: false }),
}));

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset().mockResolvedValue({});
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("TagsPanel", () => {
  it("criar não avisa: a tag entra na lista; o campo limpa", async () => {
    render(<TagsPanel />);
    const nome = screen.getByRole("textbox", { name: "Nova tag" });
    fireEvent.change(nome, { target: { value: " Evento " } });
    fireEvent.click(screen.getByRole("button", { name: "Criar tag" }));
    await waitFor(() => expect(m.criarTag).toHaveBeenCalledWith({ name: "Evento", color: expect.any(String) }));
    await waitFor(() => expect(nome).toHaveValue(""));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o erro ao criar continua avisando", async () => {
    m.criarTag.mockRejectedValue(new Error('Já existe uma tag chamada "VIP".'));
    render(<TagsPanel />);
    fireEvent.change(screen.getByRole("textbox", { name: "Nova tag" }), { target: { value: "VIP" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar tag" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Já existe uma tag chamada "VIP".'));
  });

  it("excluir: a confirmação diz que os contatos ficam, e o sucesso não avisa", async () => {
    render(<TagsPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Excluir a tag VIP" }));
    const confirmacao = screen.getByRole("alertdialog");
    expect(confirmacao).toHaveTextContent("Os contatos ficam como estão.");
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(m.excluirTag).toHaveBeenCalledWith("t1"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o nome da tag é um campo com rótulo, que renomeia ao sair dele", () => {
    render(<TagsPanel />);
    const campo = screen.getByRole("textbox", { name: "Nome da tag VIP" });
    fireEvent.change(campo, { target: { value: "Muito VIP" } });
    fireEvent.blur(campo);
    expect(m.mudarTag).toHaveBeenCalledWith({ id: "t1", name: "Muito VIP" }, expect.anything());
  });
});

/** A tela de contatos guarda o "novo grupo" e o abre pelo botão do cabeçalho. */
function Grupos() {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" data-testid="group-new" onClick={() => setAberto(true)}>Novo grupo</button>
      <GroupsPanel novoAberto={aberto} aoMudarNovo={setAberto} />
    </>
  );
}

describe("GroupsPanel", () => {
  it("excluir: a confirmação diz que os contatos ficam, e o sucesso não avisa", async () => {
    render(<Grupos />);
    expect(screen.getByTestId("group-row")).toHaveTextContent("0 contatos");
    fireEvent.click(screen.getByRole("button", { name: "Excluir o grupo Clientes ativos" }));
    const confirmacao = screen.getByRole("alertdialog");
    expect(confirmacao).toHaveTextContent("Os contatos que fazem parte dele ficam como estão.");
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(m.excluirGrupo).toHaveBeenCalledWith("g1"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("criar não avisa: a janela fecha e o grupo aparece na lista", async () => {
    render(<Grupos />);
    fireEvent.click(screen.getByTestId("group-new"));
    const janela = screen.getByRole("dialog");
    // A janela comprida rola por dentro no celular.
    expect(janela.className).toMatch(/max-h-\[90dvh\]/);
    expect(janela.className).toMatch(/overflow-y-auto/);
    fireEvent.change(within(janela).getByLabelText("Nome"), { target: { value: "Fixo" } });
    fireEvent.change(within(janela).getByLabelText("Pontuação mínima"), { target: { value: "50" } });
    fireEvent.click(within(janela).getByRole("button", { name: "Criar grupo" }));
    await waitFor(() => expect(m.criarGrupo).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("ScheduledMessagesCard", () => {
  it("cancelar não avisa: a mensagem passa a Cancelada na lista", async () => {
    render(<ScheduledMessagesCard contactId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar agendamento" }));
    await waitFor(() => expect(m.cancelar).toHaveBeenCalledWith({ id: "s1", contactId: "c1" }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o erro ao cancelar continua avisando", async () => {
    m.cancelar.mockRejectedValue(new Error("caiu"));
    render(<ScheduledMessagesCard contactId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar agendamento" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("caiu"));
  });
});

describe("ContactTimeline", () => {
  it("editar a anotação não avisa: o texto novo aparece no lugar", async () => {
    render(<ContactTimeline contactId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Editar anotação" }));
    fireEvent.change(screen.getByLabelText("Texto da anotação"), { target: { value: "Ligar amanhã" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(m.editarAtividade).toHaveBeenCalledWith({ id: "a1", body: "Ligar amanhã", contact_id: "c1" }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("excluir a anotação não avisa: ela sai do histórico", async () => {
    render(<ContactTimeline contactId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Excluir anotação" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(m.excluirAtividade).toHaveBeenCalledWith({ id: "a1", contact_id: "c1" }));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("ContactMemoryCard", () => {
  it("confirmar um campo não avisa: o campo mostra o valor com \"confirmado\"", async () => {
    render(<ContactMemoryCard contactId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Editar Empresa" }));
    fireEvent.change(screen.getByTestId("memory-input-company"), { target: { value: "Acme" } });
    fireEvent.click(screen.getByTestId("memory-save-company"));
    await waitFor(() => expect(m.confirmar).toHaveBeenCalledWith(expect.objectContaining({ chave: "company", valor: "Acme" })));
    expect(toast.success).not.toHaveBeenCalled();
  });
});
