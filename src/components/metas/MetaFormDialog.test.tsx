import type { ReactNode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { MetaComProgresso } from "@/hooks/useSalesGoals";
import type { Periodo } from "@/lib/metas";
import { MetaFormDialog } from "./MetaFormDialog";

/**
 * A janela da meta: os erros no campo (sem aviso), o que vai para o banco e o aviso só
 * quando a meta salva não aparece no período e no responsável escolhidos na tela.
 */

const { salvar } = vi.hoisted(() => ({ salvar: { mutateAsync: vi.fn(), isPending: false } }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// O <select> nativo dos testes, com os grupos das métricas (só agrupam as opções).
vi.mock("@/components/ui/select", async () => ({
  ...(await import("@/test/selectDeTeste")),
  SelectGroup: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectLabel: () => null,
}));
vi.mock("@/hooks/useSalesGoals", () => ({
  ASSIGN_INDIVIDUAL: "individual",
  ASSIGN_TEAM: "team",
  useSaveSalesGoal: () => salvar,
  useOrigensDeLead: () => ({ data: ["Site", "Indicação"] }),
}));
vi.mock("@/hooks/useOrgMembers", () => ({
  useOrgMembers: () => ({ data: [{ id: "u-ana", full_name: "Ana" }, { id: "u-bia", full_name: "Bia" }] }),
}));
vi.mock("@/hooks/usePipelines", () => ({
  usePipelines: () => ({ data: [{ id: "f1", name: "Vendas" }, { id: "f2", name: "Parcerias" }] }),
}));

const NOVEMBRO: Periodo = { tipo: "mes", inicio: "2026-11-01", fim: "2026-11-30" };
const TODOS = "__todos__";

const EXISTENTE = {
  id: "m1", name: "Receita do mês", goal_type: "revenue", assign_type: "team", user_id: null,
  target_value: 50000, period_kind: "mes", period_start: "2026-11-01", period_end: "2026-11-30",
  filters: {}, filtros: {}, realizado: 0, progresso: { percentual: 0, atingiu: false, semDados: false },
} as unknown as MetaComProgresso;

function abrir(extra: { meta?: MetaComProgresso | null; responsavelDaTela?: string; onClose?: () => void } = {}) {
  const onClose = extra.onClose ?? vi.fn();
  render(
    <MetaFormDialog
      meta={extra.meta ?? null}
      periodoDaTela={NOVEMBRO}
      responsavelDaTela={extra.responsavelDaTela ?? TODOS}
      onClose={onClose}
    />,
  );
  return { onClose };
}

const alvo = () => screen.getByTestId("meta-alvo");
const salvarMeta = async () => {
  await act(async () => {
    fireEvent.click(screen.getByTestId("meta-salvar"));
  });
};

beforeEach(() => {
  salvar.mutateAsync.mockReset().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("MetaFormDialog: os campos", () => {
  it("rótulos do kit e a descrição da métrica como dica", () => {
    abrir();
    expect(screen.getByLabelText("Nome (opcional)")).toHaveAttribute("data-testid", "meta-nome");
    const metrica = screen.getByLabelText("O que medir");
    expect(metrica).toHaveAttribute("data-testid", "meta-metrica");
    expect(screen.getByText("Soma do valor dos negócios ganhos no período.")).toBeInTheDocument();
    expect(screen.getByLabelText("Responsável")).toHaveAttribute("data-testid", "meta-responsavel");
    expect(screen.getByLabelText("Período")).toHaveAttribute("data-testid", "meta-periodo-tipo");
    expect(screen.getByLabelText("Funil")).toHaveAttribute("data-testid", "meta-funil");
    expect(screen.getByLabelText("Origem do lead")).toHaveAttribute("data-testid", "meta-origem");
    expect(screen.getByLabelText("Meta (R$)")).toBe(alvo());

    fireEvent.change(metrica, { target: { value: "avg_response_time" } });
    expect(screen.getByLabelText("Máximo aceitável (horas)")).toBe(alvo());
    fireEvent.change(metrica, { target: { value: "deals" } });
    expect(screen.getByLabelText("Meta (quantidade)")).toBe(alvo());
  });
});

describe("MetaFormDialog: erros no campo", () => {
  it("sem valor: o erro fica no campo da meta, sem aviso e sem salvar; digitar tira o erro", async () => {
    abrir();
    await salvarMeta();
    expect(screen.getByText("Informe o valor da meta.")).toBeInTheDocument();
    expect(alvo()).toHaveAttribute("aria-invalid", "true");
    expect(alvo()).toHaveAttribute("aria-describedby", "meta-alvo-erro");
    expect(toast.error).not.toHaveBeenCalled();
    expect(salvar.mutateAsync).not.toHaveBeenCalled();

    fireEvent.change(alvo(), { target: { value: "10" } });
    expect(screen.queryByText("Informe o valor da meta.")).toBeNull();
  });

  it("taxa acima de 100%", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("O que medir"), { target: { value: "conversion_rate" } });
    fireEvent.change(alvo(), { target: { value: "140" } });
    await salvarMeta();
    expect(screen.getByText("Uma taxa vai de 0 a 100%.")).toBeInTheDocument();
    expect(salvar.mutateAsync).not.toHaveBeenCalled();
  });

  it("valor mínimo do negócio, no campo dele", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("O que medir"), { target: { value: "min_deal_value" } });
    fireEvent.change(alvo(), { target: { value: "5" } });
    await salvarMeta();
    expect(screen.getByLabelText("Valor mínimo do negócio (R$)")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Informe o valor mínimo do negócio.")).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("nenhum tipo de atividade, sob a lista dos tipos", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("O que medir"), { target: { value: "activities" } });
    for (const nome of ["Ligações", "Reuniões", "E-mails", "Tarefas"]) fireEvent.click(screen.getByRole("checkbox", { name: nome }));
    fireEvent.change(alvo(), { target: { value: "20" } });
    await salvarMeta();
    expect(screen.getByRole("group", { name: "Tipos de atividade que contam" })).toHaveAttribute("aria-describedby", "meta-tipos-erro");
    expect(screen.getByText("Escolha ao menos um tipo de atividade.")).toBeInTheDocument();
    expect(salvar.mutateAsync).not.toHaveBeenCalled();
  });
});

describe("MetaFormDialog: salvar", () => {
  it("manda a meta com filtros, responsável e período; sem aviso quando ela aparece", async () => {
    const { onClose } = abrir();
    fireEvent.change(screen.getByLabelText("Nome (opcional)"), { target: { value: "Receita da Ana" } });
    fireEvent.change(screen.getByLabelText("Responsável"), { target: { value: "u-ana" } });
    fireEvent.change(screen.getByLabelText("Funil"), { target: { value: "f2" } });
    fireEvent.change(screen.getByLabelText("Origem do lead"), { target: { value: "Site" } });
    fireEvent.change(alvo(), { target: { value: "20000.5" } });
    await salvarMeta();
    expect(salvar.mutateAsync).toHaveBeenCalledWith({
      id: undefined,
      name: "Receita da Ana",
      goal_type: "revenue",
      assign_type: "individual",
      user_id: "u-ana",
      target_value: 20000.5,
      period_kind: "mes",
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      filters: { pipeline_id: "f2", origem: "Site" },
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("a meta nova sugere o responsável do filtro da tela", () => {
    abrir({ responsavelDaTela: "u-bia" });
    expect(screen.getByLabelText("Responsável")).toHaveValue("u-bia");
  });

  it("criada para outro responsável: o aviso diz só o responsável", async () => {
    abrir({ responsavelDaTela: "team" });
    fireEvent.change(screen.getByLabelText("Responsável"), { target: { value: "u-ana" } });
    fireEvent.change(alvo(), { target: { value: "10" } });
    await salvarMeta();
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("Meta criada. Ela é de outro responsável.");
  });

  it("criada para outro período: o aviso diz só o período", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Próximo período" }));
    fireEvent.change(alvo(), { target: { value: "10" } });
    await salvarMeta();
    expect(toast.success).toHaveBeenCalledWith("Meta criada. Ela é de outro período.");
  });

  it("criada para outro período e outro responsável: o aviso diz os dois", async () => {
    abrir({ responsavelDaTela: "u-bia" });
    fireEvent.change(screen.getByLabelText("Responsável"), { target: { value: "u-ana" } });
    fireEvent.click(screen.getByRole("button", { name: "Período anterior" }));
    fireEvent.change(alvo(), { target: { value: "10" } });
    await salvarMeta();
    expect(toast.success).toHaveBeenCalledWith("Meta criada. Ela é de outro período e de outro responsável.");
  });

  it("editada para outro período: 'Meta salva.' e só o período", async () => {
    abrir({ meta: EXISTENTE });
    fireEvent.click(screen.getByRole("button", { name: "Próximo período" }));
    await salvarMeta();
    expect(salvar.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      id: "m1", period_start: "2026-12-01", period_end: "2026-12-31", target_value: 50000,
    }));
    expect(toast.success).toHaveBeenCalledWith("Meta salva. Ela é de outro período.");
  });

  it("editada para outro responsável: 'Meta salva.' e só o responsável", async () => {
    abrir({ meta: EXISTENTE, responsavelDaTela: "team" });
    fireEvent.change(screen.getByLabelText("Responsável"), { target: { value: "u-bia" } });
    await salvarMeta();
    expect(toast.success).toHaveBeenCalledWith("Meta salva. Ela é de outro responsável.");
  });

  it("meta antiga com o fim antes do início: o erro fica no período e não salva até corrigir", async () => {
    // A tela não deixa chegar aqui; uma meta gravada antes, sim.
    const invertida = { ...EXISTENTE, period_kind: "personalizado", period_start: "2026-11-20", period_end: "2026-11-10" } as MetaComProgresso;
    abrir({ meta: invertida });
    await salvarMeta();
    // Sob o campo "Período" (o <select> dos testes não repassa o aria-invalid do gatilho).
    expect(screen.getByText("O fim do período vem antes do início.").closest("#meta-periodo-tipo-erro")).not.toBeNull();
    expect(salvar.mutateAsync).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();

    // Mexer no início leva o fim junto: o erro sai e a meta salva.
    fireEvent.change(screen.getByLabelText("Início"), { target: { value: "2026-11-05" } });
    expect(screen.queryByText("O fim do período vem antes do início.")).toBeNull();
    await salvarMeta();
    expect(salvar.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      id: "m1", period_kind: "personalizado", period_start: "2026-11-05", period_end: "2026-11-10",
    }));
  });

  it("editada e ainda à vista: nenhum aviso", async () => {
    abrir({ meta: EXISTENTE });
    fireEvent.change(alvo(), { target: { value: "60000" } });
    await salvarMeta();
    expect(salvar.mutateAsync).toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro do servidor: avisa e a janela fica aberta com o que foi digitado", async () => {
    salvar.mutateAsync.mockRejectedValue(new Error("Sem conexão."));
    const { onClose } = abrir();
    fireEvent.change(alvo(), { target: { value: "10" } });
    await salvarMeta();
    expect(toast.error).toHaveBeenCalledWith("Sem conexão.");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("meta-dialog")).toBeInTheDocument();
    expect(alvo()).toHaveValue(10);
  });
});
