import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { DealActivitiesSection } from "./DealActivitiesSection";

const { excluir } = vi.hoisted(() => ({ excluir: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/activities/ActivityFormDialog", () => ({ ActivityFormDialog: () => null }));
vi.mock("@/hooks/useActivities", () => ({
  useActivities: () => ({
    data: [{ id: "a1", title: "Ligar para Ana", type: "call", body: null, due_date: null, completed_at: null, deal_id: "d1", contact_id: null }],
    isLoading: false,
  }),
  useToggleActivityComplete: () => ({ mutateAsync: vi.fn() }),
  useDeleteActivity: () => ({ mutateAsync: excluir }),
}));

beforeEach(() => {
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  excluir.mockReset().mockResolvedValue(undefined);
});

describe("DealActivitiesSection: excluir", () => {
  it("exclui sem aviso de sucesso: a atividade some da lista", async () => {
    render(<DealActivitiesSection dealId="d1" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Excluir Ligar para Ana" })));
    expect(excluir).toHaveBeenCalledWith({ id: "a1", deal_id: "d1", contact_id: null });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao excluir continua avisando", async () => {
    excluir.mockRejectedValue(new Error("Sem conexão"));
    render(<DealActivitiesSection dealId="d1" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Excluir Ligar para Ana" })));
    expect(toast.error).toHaveBeenCalledWith("Não foi possível excluir: Sem conexão");
  });
});
