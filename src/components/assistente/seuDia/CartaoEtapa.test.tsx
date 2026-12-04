import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { chaveDoSeuDia } from "@/hooks/useSeuDia";
import { NOTA_DO_SEU_DIA } from "@/lib/assistente/seuDia";
import { CartaoEtapa, ERRO_AO_FECHAR, ERRO_AO_MOVER } from "./CartaoEtapa";

const { mover, atualizar, criar, auth, banco } = vi.hoisted(() => ({
  mover: vi.fn(),
  atualizar: vi.fn(),
  criar: vi.fn(),
  auth: { user: { id: "u1" }, profile: { org_id: "o1" } },
  banco: {
    negocio: { data: undefined as unknown, isLoading: false, error: null as unknown },
    etapas: [] as unknown[],
    funis: [] as Array<string | null | undefined>,
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/useActivities", () => ({ useCreateActivity: () => ({ mutateAsync: criar, isPending: false }) }));
vi.mock("@/hooks/useDeals", async (original) => ({
  ...(await original<typeof import("@/hooks/useDeals")>()),
  useDeal: () => banco.negocio,
  useStages: (funilId?: string | null) => {
    banco.funis.push(funilId);
    return { data: banco.etapas, isLoading: false };
  },
  useLossReasons: () => ({
    data: [
      { id: "m1", label: "Preço", order: 1, org_id: "o1" },
      { id: "m2", label: "Sumiu", order: 2, org_id: "o1" },
    ],
  }),
  useMoveDealStage: () => ({ mutateAsync: mover, isPending: false }),
  useUpdateDeal: () => ({ mutateAsync: atualizar, isPending: false }),
}));

const etapa = (id: string, name: string, win_probability: number, required_fields: unknown = []) => ({
  id, name, win_probability, required_fields, pipeline_id: "f1", order: 0, color: "#000",
});
const ETAPAS = [
  etapa("e1", "Qualificação", 20),
  etapa("e2", "Proposta", 40),
  // Valor zero no negócio: esta etapa barra.
  etapa("e3", "Negociação", 70, [{ field: "deal.value", min: 1 }]),
  etapa("e4", "Fechamento", 90, null),
];
const NEGOCIO = {
  id: "d1",
  title: "Contrato Acme",
  status: "open",
  stage_id: "e2",
  contact_id: "p1",
  value: 0,
  company_id: null,
  close_date: null,
  probability: 40,
  stage: { id: "e2", name: "Proposta", color: "#000", order: 2, pipeline_id: "f1" },
  contact: { id: "p1", first_name: "Carla", last_name: "Dias", email: null, phone: null, whatsapp_phone: null },
  company: null,
};

function montar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const recarregar = vi.spyOn(queryClient, "invalidateQueries");
  const aoCancelar = vi.fn();
  const aoConcluir = vi.fn();
  const aoNavegar = vi.fn();
  const cartao = () => (
    <QueryClientProvider client={queryClient}>
      <CartaoEtapa
        titulo="Mover etapa" negocioId="d1" funilId="f1" etapaId="e2"
        aoNavegar={aoNavegar} aoCancelar={aoCancelar} aoConcluir={aoConcluir}
      />
    </QueryClientProvider>
  );
  const tela = render(cartao());
  const reabrir = () => tela.rerender(cartao());
  return { recarregar, aoCancelar, aoConcluir, aoNavegar, reabrir };
}

const escolher = (nome: string) => fireEvent.click(screen.getByRole("radio", { name: nome }));
const aplicar = async (rotulo: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: rotulo }));
  });
};

beforeEach(() => {
  mover.mockReset().mockResolvedValue(undefined);
  atualizar.mockReset().mockResolvedValue(undefined);
  criar.mockReset().mockResolvedValue({ id: "n1" });
  vi.mocked(toast.success).mockClear();
  banco.negocio = { data: NEGOCIO, isLoading: false, error: null };
  banco.etapas = ETAPAS;
  banco.funis.length = 0;
});

describe("CartaoEtapa: as escolhas", () => {
  it("as etapas do funil do negócio, a de agora marcada e sem escolha, mais Ganho e Perdido", () => {
    montar();
    expect(banco.funis).toContain("f1");
    expect(screen.getAllByRole("radio").map((r) => r.closest("label")!.textContent)).toEqual([
      "Qualificação", "Proposta (agora)", "Negociação", "Fechamento", "Ganho", "Perdido",
    ]);
    expect(screen.getByRole("radio", { name: "Proposta (agora)" })).toBeDisabled();
    expect(screen.getByRole("group", { name: "Mover para" })).toBeInTheDocument();
    // Nada escolhido ainda: o Mover espera.
    expect(screen.getByRole("button", { name: "Mover" })).toBeDisabled();
  });

  it("lista as etapas do funil em que o negócio está agora", () => {
    banco.negocio = { data: { ...NEGOCIO, stage: { ...NEGOCIO.stage, pipeline_id: "f9" } }, isLoading: false, error: null };
    montar();
    expect(banco.funis[banco.funis.length - 1]).toBe("f9");
  });

  it("o botão diz o que vai acontecer", () => {
    montar();
    escolher("Fechamento");
    expect(screen.getByRole("button", { name: "Mover" })).toBeEnabled();
    escolher("Ganho");
    expect(screen.getByRole("button", { name: "Marcar como ganho" })).toBeEnabled();
    escolher("Perdido");
    expect(screen.getByRole("button", { name: "Marcar como perdido" })).toBeEnabled();
  });

  it("o motivo da perda só aparece no Perdido, começando por 'Sem motivo específico'", () => {
    montar();
    expect(screen.queryByLabelText("Motivo da perda")).toBeNull();
    escolher("Perdido");
    const motivo = screen.getByLabelText("Motivo da perda") as HTMLSelectElement;
    expect(Array.from(motivo.options).map((o) => o.textContent)).toEqual(["Sem motivo específico", "Preço", "Sumiu"]);
    expect(motivo.value).toBe("");
  });

  it("abre com o foco no título do cartão, e o foco fica lá quando o negócio chega", () => {
    banco.negocio = { data: undefined, isLoading: true, error: null };
    const { reabrir } = montar();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando o negócio…");
    const titulo = screen.getByRole("heading", { name: "Mover etapa" });
    expect(titulo).toHaveFocus();
    banco.negocio = { data: NEGOCIO, isLoading: false, error: null };
    reabrir();
    expect(screen.getAllByRole("radio")).toHaveLength(6);
    expect(screen.getByRole("heading", { name: "Mover etapa" })).toHaveFocus();
  });
});

describe("CartaoEtapa: mover", () => {
  it("move com a probabilidade da etapa, deixa a nota, avisa, recarrega o Seu dia e fecha", async () => {
    const { recarregar, aoConcluir } = montar();
    escolher("Fechamento");
    await aplicar("Mover");
    expect(mover).toHaveBeenCalledWith({ id: "d1", stageId: "e4", probability: 90, deEtapa: "e2" });
    expect(atualizar).not.toHaveBeenCalled();
    expect(criar).toHaveBeenCalledWith({
      type: "note",
      title: "Anotação",
      body: "Pela assistente: etapa mudada para Fechamento.",
      deal_id: "d1",
      contact_id: "p1",
      user_id: "u1",
    });
    expect(criar.mock.calls[0][0].body.startsWith(NOTA_DO_SEU_DIA)).toBe(true);
    expect(toast.success).toHaveBeenCalledWith("Negócio movido para Fechamento.");
    expect(recarregar).toHaveBeenCalledWith(expect.objectContaining({ queryKey: chaveDoSeuDia("u1") }));
    expect(recarregar).not.toHaveBeenCalledWith({ queryKey: ["sales-goals", "o1"] });
    expect(aoConcluir).toHaveBeenCalledTimes(1);
  });

  it("etapa com campo obrigatório vazio: mostra o que falta e não move", async () => {
    const { aoConcluir } = montar();
    escolher("Negociação");
    await aplicar("Mover");
    const janela = screen.getByTestId("required-fields-dialog");
    expect(within(janela).getByText(/Campos obrigatórios para "Negociação"/)).toBeInTheDocument();
    expect(within(janela).getByText("Valor do negócio (maior que zero)")).toBeInTheDocument();
    expect(mover).not.toHaveBeenCalled();
    expect(criar).not.toHaveBeenCalled();
    expect(aoConcluir).not.toHaveBeenCalled();

    fireEvent.click(within(janela).getByRole("button", { name: "Entendi" }));
    expect(screen.queryByTestId("required-fields-dialog")).toBeNull();
  });

  it("depois do aviso dos campos, o Abrir o negócio leva à janela do negócio pelo aoNavegar", async () => {
    const { aoNavegar, aoConcluir } = montar();
    escolher("Negociação");
    await aplicar("Mover");
    // Com o diálogo aberto, ele já diz o que falta: o atalho entra depois dele (e só então é anunciado).
    expect(screen.queryByTestId("seu-dia-etapa-abrir-negocio")).toBeNull();
    expect(screen.queryByTestId("seu-dia-etapa-faltam")).toBeNull();
    fireEvent.click(within(screen.getByTestId("required-fields-dialog")).getByRole("button", { name: "Entendi" }));
    expect(screen.getByTestId("seu-dia-etapa-faltam")).toHaveTextContent("Faltam campos para mover para Negociação.");
    fireEvent.click(screen.getByRole("button", { name: "Abrir o negócio" }));
    expect(aoNavegar).toHaveBeenCalledTimes(1);
    expect(aoNavegar).toHaveBeenCalledWith("/deals?negocio=d1");
    expect(mover).not.toHaveBeenCalled();
    expect(aoConcluir).not.toHaveBeenCalled();
  });

  it("outra escolha tira o aviso dos campos (ele era da etapa de antes); sem bloqueio, ele nem aparece", async () => {
    montar();
    escolher("Fechamento");
    expect(screen.queryByRole("button", { name: "Abrir o negócio" })).toBeNull();
    escolher("Negociação");
    await aplicar("Mover");
    fireEvent.click(within(screen.getByTestId("required-fields-dialog")).getByRole("button", { name: "Entendi" }));
    expect(screen.getByRole("button", { name: "Abrir o negócio" })).toBeInTheDocument();
    escolher("Qualificação");
    expect(screen.queryByRole("button", { name: "Abrir o negócio" })).toBeNull();
    expect(screen.queryByTestId("seu-dia-etapa-faltam")).toBeNull();
  });

  it("com o campo preenchido, a mesma etapa passa", async () => {
    banco.negocio = { data: { ...NEGOCIO, value: 5000 }, isLoading: false, error: null };
    montar();
    escolher("Negociação");
    await aplicar("Mover");
    expect(screen.queryByTestId("required-fields-dialog")).toBeNull();
    expect(mover).toHaveBeenCalledWith({ id: "d1", stageId: "e3", probability: 70, deEtapa: "e2" });
  });

  it("erro ao mover: avisa no cartão, sem nota, sem sucesso e sem fechar", async () => {
    mover.mockRejectedValueOnce(new Error("permission denied"));
    const { recarregar, aoConcluir } = montar();
    escolher("Qualificação");
    await aplicar("Mover");
    expect(screen.getByRole("alert")).toHaveTextContent(ERRO_AO_MOVER);
    expect(criar).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(recarregar).not.toHaveBeenCalled();
    expect(aoConcluir).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Mover" })).not.toHaveAttribute("aria-busy");
  });

  it("negócio sem contato: a nota fica só no negócio", async () => {
    banco.negocio = { data: { ...NEGOCIO, contact_id: null, contact: null }, isLoading: false, error: null };
    montar();
    escolher("Fechamento");
    await aplicar("Mover");
    expect(criar).toHaveBeenCalledWith(expect.objectContaining({ deal_id: "d1", contact_id: null }));
  });

  it("a nota que falha não desfaz a mudança: avisa o sucesso e fecha", async () => {
    criar.mockRejectedValueOnce(new Error("sem rede"));
    const { aoConcluir } = montar();
    escolher("Fechamento");
    await aplicar("Mover");
    expect(toast.success).toHaveBeenCalledWith("Negócio movido para Fechamento.");
    expect(aoConcluir).toHaveBeenCalled();
  });
});

describe("CartaoEtapa: Ganho e Perdido", () => {
  it("Ganho grava won com 100, deixa a nota e recarrega o Seu dia e a meta", async () => {
    const { recarregar, aoConcluir } = montar();
    escolher("Ganho");
    await aplicar("Marcar como ganho");
    expect(atualizar).toHaveBeenCalledWith({ id: "d1", status: "won", probability: 100 });
    expect(mover).not.toHaveBeenCalled();
    expect(criar).toHaveBeenCalledWith(expect.objectContaining({
      type: "note", body: "Pela assistente: negócio ganho.", deal_id: "d1", contact_id: "p1",
    }));
    expect(toast.success).toHaveBeenCalledWith("Negócio marcado como ganho.");
    expect(recarregar).toHaveBeenCalledWith(expect.objectContaining({ queryKey: chaveDoSeuDia("u1") }));
    expect(recarregar).toHaveBeenCalledWith({ queryKey: ["sales-goals", "o1"] });
    expect(aoConcluir).toHaveBeenCalledTimes(1);
  });

  it("Perdido grava lost com 0 e o motivo escolhido, deixa a nota e recarrega a meta", async () => {
    const { recarregar } = montar();
    escolher("Perdido");
    fireEvent.change(screen.getByLabelText("Motivo da perda"), { target: { value: "m2" } });
    await aplicar("Marcar como perdido");
    expect(atualizar).toHaveBeenCalledWith({ id: "d1", status: "lost", probability: 0, loss_reason_id: "m2" });
    expect(criar).toHaveBeenCalledWith(expect.objectContaining({ type: "note", body: "Pela assistente: negócio perdido." }));
    expect(toast.success).toHaveBeenCalledWith("Negócio marcado como perdido.");
    expect(recarregar).toHaveBeenCalledWith(expect.objectContaining({ queryKey: chaveDoSeuDia("u1") }));
    expect(recarregar).toHaveBeenCalledWith({ queryKey: ["sales-goals", "o1"] });
  });

  it("Perdido sem motivo específico grava o motivo nulo", async () => {
    montar();
    escolher("Perdido");
    await aplicar("Marcar como perdido");
    expect(atualizar).toHaveBeenCalledWith({ id: "d1", status: "lost", probability: 0, loss_reason_id: null });
  });

  it("erro ao marcar: avisa no cartão, sem nota", async () => {
    atualizar.mockRejectedValueOnce(new Error("timeout"));
    const { aoConcluir } = montar();
    escolher("Ganho");
    await aplicar("Marcar como ganho");
    expect(screen.getByRole("alert")).toHaveTextContent(ERRO_AO_FECHAR);
    expect(criar).not.toHaveBeenCalled();
    expect(aoConcluir).not.toHaveBeenCalled();
  });
});

describe("CartaoEtapa: sem o que escolher", () => {
  it("negócio já fechado: diz isso e só oferece Fechar", () => {
    banco.negocio = { data: { ...NEGOCIO, status: "won" }, isLoading: false, error: null };
    const { aoCancelar } = montar();
    expect(screen.getByText("Este negócio já foi fechado.")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(aoCancelar).toHaveBeenCalledTimes(1);
  });

  it("negócio que não existe mais", () => {
    banco.negocio = { data: null, isLoading: false, error: null };
    montar();
    expect(screen.getByText("Este negócio não existe mais.")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("falha ao ler o negócio: não diz que ele sumiu", () => {
    banco.negocio = { data: undefined, isLoading: false, error: new Error("rede") };
    montar();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível abrir o negócio. Tente de novo em instantes.");
    expect(screen.queryByText("Este negócio não existe mais.")).toBeNull();
  });

  it("Cancelar fecha sem gravar", () => {
    const { aoCancelar } = montar();
    escolher("Fechamento");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(aoCancelar).toHaveBeenCalledTimes(1);
    expect(mover).not.toHaveBeenCalled();
    expect(atualizar).not.toHaveBeenCalled();
  });
});

describe("CartaoEtapa: o Esc", () => {
  it("Esc numa escolha fecha só o cartão: chama o Cancelar e marca a tecla como usada (o painel em volta não fecha)", () => {
    const { aoCancelar } = montar();
    const fechamento = screen.getByRole("radio", { name: "Fechamento" });
    fechamento.focus();
    // fireEvent devolve false quando a tecla foi marcada como usada (preventDefault).
    expect(fireEvent.keyDown(fechamento, { key: "Escape" })).toBe(false);
    expect(aoCancelar).toHaveBeenCalledTimes(1);
    expect(mover).not.toHaveBeenCalled();
  });

  it("também sem o que escolher (carregando, fechado): o Esc fecha o cartão", () => {
    banco.negocio = { data: undefined, isLoading: true, error: null };
    const { aoCancelar } = montar();
    expect(fireEvent.keyDown(screen.getByRole("heading", { name: "Mover etapa" }), { key: "Escape" })).toBe(false);
    expect(aoCancelar).toHaveBeenCalledTimes(1);
  });

  it("Esc no aviso dos campos fecha só o aviso: o cartão fica, e o atalho para o negócio aparece", async () => {
    const { aoCancelar } = montar();
    escolher("Negociação");
    await aplicar("Mover");
    const janela = screen.getByTestId("required-fields-dialog");
    fireEvent.keyDown(janela, { key: "Escape" });
    expect(screen.queryByTestId("required-fields-dialog")).toBeNull();
    expect(aoCancelar).not.toHaveBeenCalled();
    expect(screen.getByTestId("seu-dia-cartao-etapa")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir o negócio" })).toBeInTheDocument();
  });
});
