import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { Activity } from "@/hooks/useActivities";
import type { Conversation } from "@/hooks/useConversations";
import type { Deal, PipelineStage } from "@/hooks/useDeals";
import { montarResumo, type EntradasDoResumo } from "./resumo";
import { VisaoGeral, type PropsVisaoGeral } from "./VisaoGeral";

const { concluir, janelas } = vi.hoisted(() => ({
  concluir: vi.fn(),
  janelas: [] as Record<string, unknown>[],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/deals/DealPredictionCard", () => ({ DealPredictionCard: () => <div data-testid="cartao-previsao" /> }));
vi.mock("@/components/deals/DealProductsSection", () => ({ DealProductsSection: () => <div data-testid="cartao-produtos" /> }));
vi.mock("@/components/deals/DealQualification", () => ({ DealQualification: () => <div data-testid="cartao-qualificacao" /> }));
vi.mock("@/components/activities/ActivityFormDialog", () => ({
  ActivityFormDialog: (props: Record<string, unknown>) => {
    janelas.push(props);
    return <div data-testid="janela-atividade" data-tipo={String(props.lockedType)} />;
  },
}));
vi.mock("@/hooks/useActivities", () => ({
  ACTIVITY_TYPE_LABEL: { call: "Ligação", email: "E-mail", meeting: "Reunião", note: "Nota", task: "Tarefa", stage_change: "Etapa" },
  useToggleActivityComplete: () => ({ mutateAsync: concluir, isPending: false }),
}));

const HOJE = "2026-11-20";

function atividade(p: Partial<Activity> & { id: string }): Activity {
  return {
    title: p.id, type: "task", body: null, due_date: null, completed_at: null, created_at: "2026-11-01T12:00:00Z",
    deal_id: "d1", contact_id: "c1", company_id: null, user_id: null, org_id: "o1",
    contact: null, company: null, deal: null,
    ...p,
  } as Activity;
}

function etapa(id: string, order: number, required_fields: unknown = []): PipelineStage {
  return { id, name: `Etapa ${id}`, order, pipeline_id: "p1", color: "#000", win_probability: 10, required_fields } as unknown as PipelineStage;
}

function negocio(p: Partial<Deal> = {}): Deal {
  return {
    id: "d1", title: "Usina", value: 1000, currency: "BRL", status: "open", probability: 40,
    ai_close_probability: null, ai_close_factors: null, close_date: null, closed_at: null,
    owner_id: null, stage_id: "s1", contact_id: "c1", company_id: "e1", created_at: "2026-11-10T15:00:00Z",
    stage: { id: "s1", name: "Etapa s1", color: "#000", order: 0, pipeline_id: "p1" },
    contact: { id: "c1", first_name: "Marina", last_name: null, email: "m@x.com", phone: null, whatsapp_phone: "5511" },
    company: { id: "e1", name: "Padaria" },
    ...p,
  } as unknown as Deal;
}

const conversa = (last_message_at: string) => ({ id: `cv-${last_message_at}`, last_message_at }) as Conversation;

/** Conversa de hoje: sem a sugestão de contato. */
const FALOU_HOJE = [conversa("2026-11-20T13:00:00Z")];
/** Uma tarefa futura: sem a sugestão de criar tarefa. */
const TAREFA_FUTURA = [atividade({ id: "Mandar proposta", due_date: "2026-11-25" })];

function resumo(e: Partial<EntradasDoResumo> = {}) {
  return montarResumo({
    deal: negocio(),
    contato: null,
    etapas: [etapa("s1", 0), etapa("s2", 1)],
    conversas: FALOU_HOJE,
    atividades: TAREFA_FUTURA,
    entradaNaEtapa: null,
    ultimoEmail: null,
    ultimaLigacao: null,
    registroCompleto: true,
    hoje: HOJE,
    ...e,
  });
}

function montar(p: Partial<PropsVisaoGeral> = {}) {
  const props: PropsVisaoGeral = {
    deal: negocio(),
    resumo: resumo(),
    pronto: true,
    falhou: false,
    aoIrPara: vi.fn(),
    aoEditarNegocio: vi.fn(),
    aoEditarContato: vi.fn(),
    ...p,
  };
  render(<VisaoGeral {...props} />);
  return props;
}

const ultimaJanela = () => janelas[janelas.length - 1];

beforeEach(() => {
  janelas.length = 0;
  concluir.mockReset().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("VisaoGeral: pendências da próxima etapa", () => {
  it("mostra a frase e o Preencher abre a edição do negócio", () => {
    const deal = negocio();
    const props = montar({
      deal,
      resumo: resumo({ deal, etapas: [etapa("s1", 0), etapa("s2", 1, [{ field: "deal.close_date" }])] }),
    });
    const aviso = screen.getByTestId("negocio-pendencias");
    expect(aviso).toHaveTextContent("Para avançar para Etapa s2, falta a previsão de fechamento.");
    fireEvent.click(within(aviso).getByRole("button", { name: "Preencher" }));
    // Com o foco no campo que falta.
    expect(props.aoEditarNegocio).toHaveBeenCalledWith("close_date");
    expect(props.aoEditarNegocio).toHaveBeenCalledTimes(1);
    expect(props.aoEditarContato).not.toHaveBeenCalled();
  });

  it("campo do contato: o Preencher abre a edição do contato", () => {
    const deal = negocio({
      contact: { id: "c1", first_name: "Marina", last_name: null, email: null, phone: null, whatsapp_phone: null },
    } as Partial<Deal>);
    const props = montar({
      deal,
      resumo: resumo({ deal, etapas: [etapa("s1", 0), etapa("s2", 1, [{ field: "contact.email" }])] }),
    });
    const aviso = screen.getByTestId("negocio-pendencias");
    expect(aviso).toHaveTextContent("falta o e-mail do contato");
    fireEvent.click(within(aviso).getByRole("button", { name: "Preencher" }));
    expect(props.aoEditarContato).toHaveBeenCalledTimes(1);
    expect(props.aoEditarNegocio).not.toHaveBeenCalled();
  });

  it("campo do contato num negócio sem contato vinculado: o Preencher abre a edição do negócio no contato", () => {
    const deal = negocio({ contact_id: null, contact: null } as Partial<Deal>);
    const props = montar({
      deal,
      resumo: resumo({ deal, etapas: [etapa("s1", 0), etapa("s2", 1, [{ field: "contact.email" }])] }),
    });
    const aviso = screen.getByTestId("negocio-pendencias");
    expect(aviso).toHaveTextContent("falta o e-mail do contato");
    fireEvent.click(within(aviso).getByRole("button", { name: "Preencher" }));
    expect(props.aoEditarNegocio).toHaveBeenCalledWith("contact");
    expect(props.aoEditarNegocio).toHaveBeenCalledTimes(1);
    expect(props.aoEditarContato).not.toHaveBeenCalled();
  });

  it("sem pendência, sem aviso", () => {
    montar();
    expect(screen.queryByTestId("negocio-pendencias")).toBeNull();
  });
});

describe("VisaoGeral: o que fazer agora", () => {
  it("as sugestões na ordem do resumo, com número, título, apoio e ação", () => {
    const deal = negocio({ close_date: "2026-11-15" });
    montar({
      deal,
      resumo: resumo({
        deal,
        conversas: [],
        atividades: [atividade({ id: "Ligar de volta", due_date: "2026-11-18" })],
      }),
    });
    const bloco = screen.getByTestId("negocio-o-que-fazer");
    expect(within(bloco).getByRole("heading", { level: 2, name: "O que fazer agora" })).toBeInTheDocument();
    const itens = within(bloco).getAllByRole("listitem");
    expect(itens).toHaveLength(3);
    expect(itens[0]).toHaveTextContent("1Tarefa atrasada: Ligar de voltaEra para 18 de nov.Ver tarefas");
    expect(itens[1]).toHaveTextContent("2Nenhum contato registrado");
    expect(itens[1]).toHaveTextContent("Registrar ligação");
    expect(itens[2]).toHaveTextContent("3A previsão de fechamento passou");
    expect(itens[2]).toHaveTextContent("Mudar a previsão");
  });

  it("cada alvo: aba, edição do negócio e nova atividade com o tipo travado", () => {
    const deal = negocio({ close_date: "2026-11-15" });
    const props = montar({
      deal,
      resumo: resumo({
        deal,
        conversas: [],
        atividades: [atividade({ id: "Ligar de volta", due_date: "2026-11-18" })],
      }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Ver tarefas" }));
    expect(props.aoIrPara).toHaveBeenCalledWith("atividades");

    fireEvent.click(screen.getByRole("button", { name: "Mudar a previsão" }));
    expect(props.aoEditarNegocio).toHaveBeenCalledWith("close_date");
    expect(props.aoEditarNegocio).toHaveBeenCalledTimes(1);

    expect(screen.queryByTestId("janela-atividade")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Registrar ligação" }));
    expect(screen.getByTestId("janela-atividade")).toHaveAttribute("data-tipo", "call");
    expect(ultimaJanela()).toMatchObject({
      open: true,
      lockedType: "call",
      presets: { dealId: "d1", contactId: "c1" },
      hideLinks: true,
    });
    // Com `aoSalvar`, a janela não dá aviso de sucesso.
    expect(typeof ultimaJanela().aoSalvar).toBe("function");
  });

  it("\"Registrar ligação\": a ligação salva já sai concluída (conta como contato feito)", async () => {
    montar({ resumo: resumo({ conversas: [] }) });
    fireEvent.click(screen.getByRole("button", { name: "Registrar ligação" }));
    const aoSalvar = ultimaJanela().aoSalvar as (salvo: { id: string; criado: boolean; desde: number }, tipo: string) => void;
    await act(async () => aoSalvar({ id: "lig-1", criado: true, desde: 0 }, "call"));
    expect(concluir).toHaveBeenCalledTimes(1);
    expect(concluir).toHaveBeenCalledWith({ id: "lig-1", completed: true, deal_id: "d1", contact_id: "c1" });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("\"Registrar ligação\" que não conclui: o erro vira aviso", async () => {
    concluir.mockRejectedValue(new Error("Sem conexão"));
    montar({ resumo: resumo({ conversas: [] }) });
    fireEvent.click(screen.getByRole("button", { name: "Registrar ligação" }));
    const aoSalvar = ultimaJanela().aoSalvar as (salvo: { id: string; criado: boolean; desde: number }, tipo: string) => void;
    await act(async () => aoSalvar({ id: "lig-1", criado: true, desde: 0 }, "call"));
    expect(toast.error).toHaveBeenCalledWith("Não foi possível registrar a ligação como feita: Sem conexão");
  });

  it("\"Criar tarefa\" e \"Tarefa\": a tarefa salva fica pendente", async () => {
    montar({ resumo: resumo({ atividades: [] }) });
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));
    let aoSalvar = ultimaJanela().aoSalvar as (salvo: { id: string; criado: boolean; desde: number }, tipo: string) => void;
    await act(async () => aoSalvar({ id: "t-1", criado: true, desde: 0 }, "task"));
    act(() => (ultimaJanela().onOpenChange as (aberta: boolean) => void)(false));

    fireEvent.click(screen.getByRole("button", { name: "Nova tarefa" }));
    aoSalvar = ultimaJanela().aoSalvar as typeof aoSalvar;
    await act(async () => aoSalvar({ id: "t-2", criado: true, desde: 0 }, "task"));

    expect(concluir).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("\"Abrir a conversa\" vai para a aba Conversa", () => {
    const props = montar({ resumo: resumo({ conversas: [conversa("2026-11-10T13:00:00Z")] }) });
    fireEvent.click(screen.getByRole("button", { name: "Abrir a conversa" }));
    expect(props.aoIrPara).toHaveBeenCalledWith("conversa");
  });

  it("\"Vincular contato\" abre a edição do negócio", () => {
    const deal = negocio({ contact_id: null, contact: null } as Partial<Deal>);
    const props = montar({ deal, resumo: resumo({ deal }) });
    fireEvent.click(screen.getByRole("button", { name: "Vincular contato" }));
    expect(props.aoEditarNegocio).toHaveBeenCalledWith("contact");
    expect(props.aoEditarNegocio).toHaveBeenCalledTimes(1);
  });

  it("\"Criar tarefa\" abre a janela com o tipo tarefa", () => {
    montar({ resumo: resumo({ atividades: [] }) });
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));
    expect(ultimaJanela()).toMatchObject({ lockedType: "task", presets: { dealId: "d1", contactId: "c1" }, hideLinks: true });
  });

  it("nenhuma sugestão: Tudo em dia", () => {
    montar();
    const bloco = screen.getByTestId("negocio-o-que-fazer");
    expect(bloco).toHaveTextContent("Tudo em dia. Nada atrasado neste negócio.");
    expect(within(bloco).queryByRole("list")).toBeNull();
  });

  it("antes de pronto: o esqueleto, sem sugestão nem Tudo em dia", () => {
    montar({ pronto: false, resumo: resumo({ conversas: [], atividades: [] }) });
    const bloco = screen.getByTestId("negocio-o-que-fazer");
    expect(within(bloco).getByRole("status", { name: "Carregando o que fazer agora" })).toBeInTheDocument();
    expect(within(bloco).queryByRole("list")).toBeNull();
    expect(bloco).not.toHaveTextContent("Tudo em dia");
    expect(bloco).not.toHaveTextContent("Nenhum contato registrado");
  });

  it("falhou: o aviso no lugar da lista", () => {
    montar({ falhou: true, resumo: resumo({ conversas: [], atividades: [] }) });
    const bloco = screen.getByTestId("negocio-o-que-fazer");
    expect(within(bloco).getByRole("alert")).toHaveTextContent(
      "Não deu para carregar as tarefas e as conversas agora. Tente de novo em instantes.",
    );
    expect(within(bloco).queryByRole("list")).toBeNull();
  });

  it("negócio fechado: sem o que fazer agora e sem pendências", () => {
    const deal = negocio({ status: "won", value: null, closed_at: "2026-11-19T12:00:00Z", close_date: "2026-11-01" });
    montar({
      deal,
      resumo: resumo({ deal, conversas: [], atividades: [], etapas: [etapa("s1", 0), etapa("s2", 1, [{ field: "deal.value" }])] }),
    });
    expect(screen.queryByTestId("negocio-o-que-fazer")).toBeNull();
    expect(screen.queryByTestId("negocio-pendencias")).toBeNull();
    expect(screen.getByTestId("negocio-proximas-tarefas")).toBeInTheDocument();
  });
});

describe("VisaoGeral: próximas tarefas", () => {
  const cinco = [
    atividade({ id: "a1", title: "Primeira", due_date: "2026-11-18" }),
    atividade({ id: "a2", title: "Segunda", due_date: "2026-11-20T15:00:00Z" }),
    atividade({ id: "a3", title: "Terceira", due_date: "2026-11-25" }),
    atividade({ id: "a4", title: "Quarta", due_date: "2026-11-26" }),
    atividade({ id: "a5", title: "Quinta" }),
  ];

  it("no máximo 3, na ordem, e o Ver todas (n) leva à aba Atividades", () => {
    const props = montar({ resumo: resumo({ atividades: cinco }) });
    const bloco = screen.getByTestId("negocio-proximas-tarefas");
    expect(within(bloco).getByRole("heading", { level: 2, name: "Próximas tarefas" })).toBeInTheDocument();
    const itens = within(bloco).getAllByRole("listitem");
    expect(itens.map((li) => li.textContent?.replace(/(Atrasada|Hoje|\d).*$/, ""))).toEqual(["Primeira", "Segunda", "Terceira"]);
    fireEvent.click(within(bloco).getByRole("button", { name: "Ver todas (5)" }));
    expect(props.aoIrPara).toHaveBeenCalledWith("atividades");
  });

  it("com até 3, sem o Ver todas", () => {
    montar({ resumo: resumo({ atividades: cinco.slice(0, 3) }) });
    expect(screen.queryByRole("button", { name: /Ver todas/ })).toBeNull();
  });

  it("os quatro prazos: atrasada, hoje, futura e sem prazo", () => {
    montar({ resumo: resumo({ atividades: [cinco[0], cinco[1], cinco[2], cinco[4]] }) });
    const itens = within(screen.getByTestId("negocio-proximas-tarefas")).getAllByRole("listitem");
    expect(itens[0]).toHaveTextContent("Atrasada desde 18 de nov.");
    expect(itens[1]).toHaveTextContent(/Hoje$/);
    expect(itens[2]).toHaveTextContent(/25 de nov\.$/);

    montar({ resumo: resumo({ atividades: [cinco[4]] }) });
    expect(screen.getAllByTestId("negocio-proximas-tarefas")[1]).toHaveTextContent("Sem prazo");
  });

  it("marcar como concluída chama a mutação com os ids, sem aviso de sucesso", async () => {
    montar({ resumo: resumo({ atividades: [atividade({ id: "a9", title: "Ligar", deal_id: "d1", contact_id: "c7" })] }) });
    await act(async () => fireEvent.click(screen.getByRole("checkbox", { name: "Marcar como concluída" })));
    expect(concluir).toHaveBeenCalledWith({ id: "a9", completed: true, deal_id: "d1", contact_id: "c7" });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("erro ao concluir vira aviso e a caixa volta a ficar livre", async () => {
    concluir.mockRejectedValue(new Error("Sem conexão"));
    montar({ resumo: resumo({ atividades: [atividade({ id: "a9", title: "Ligar" })] }) });
    const caixa = screen.getByRole("checkbox", { name: "Marcar como concluída" });
    await act(async () => fireEvent.click(caixa));
    expect(toast.error).toHaveBeenCalledWith("Não foi possível concluir: Sem conexão");
    expect(caixa).not.toBeDisabled();
    expect(caixa).toHaveAttribute("data-state", "unchecked");
  });

  it("nenhuma pendente: Nenhuma tarefa pendente.", () => {
    montar({ deal: negocio({ status: "lost" }), resumo: resumo({ deal: negocio({ status: "lost" }), atividades: [] }) });
    expect(screen.getByTestId("negocio-proximas-tarefas")).toHaveTextContent("Nenhuma tarefa pendente.");
  });

  it("antes de pronto: o esqueleto", () => {
    montar({ pronto: false });
    const bloco = screen.getByTestId("negocio-proximas-tarefas");
    expect(within(bloco).getByRole("status", { name: "Carregando as tarefas" })).toBeInTheDocument();
    expect(within(bloco).queryByRole("list")).toBeNull();
  });

  it("falhou: sem a lista (o aviso de cima já diz)", () => {
    montar({ falhou: true, resumo: resumo({ atividades: cinco }) });
    const bloco = screen.getByTestId("negocio-proximas-tarefas");
    expect(within(bloco).queryByRole("list")).toBeNull();
    expect(within(bloco).queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("falhou no negócio fechado: o aviso fica nas tarefas, que é o único lugar", () => {
    const deal = negocio({ status: "won" });
    montar({ deal, falhou: true, resumo: resumo({ deal, atividades: cinco }) });
    const bloco = screen.getByTestId("negocio-proximas-tarefas");
    expect(within(bloco).getByRole("alert")).toHaveTextContent("Não deu para carregar");
    expect(within(bloco).queryByRole("list")).toBeNull();
  });

  it("Nova tarefa abre a janela com o tipo tarefa; fechada, ela desmonta", () => {
    montar();
    expect(screen.queryByTestId("janela-atividade")).toBeNull();
    expect(janelas).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Nova tarefa" }));
    expect(ultimaJanela()).toMatchObject({
      open: true,
      lockedType: "task",
      presets: { dealId: "d1", contactId: "c1" },
      hideLinks: true,
    });
    act(() => (ultimaJanela().onOpenChange as (aberta: boolean) => void)(false));
    expect(screen.queryByTestId("janela-atividade")).toBeNull();
  });

  it("sem contato vinculado, a janela vai sem o contato", () => {
    const deal = negocio({ contact_id: null, contact: null } as Partial<Deal>);
    montar({ deal, resumo: resumo({ deal }) });
    fireEvent.click(screen.getByRole("button", { name: "Nova tarefa" }));
    expect(ultimaJanela().presets).toEqual({ dealId: "d1", contactId: undefined });
  });
});

describe("VisaoGeral: telemetria", () => {
  it("as sugestões e as próximas tarefas ficam dentro de uma máscara (os títulos podem ter nome de gente)", () => {
    const deal = negocio({ close_date: "2026-11-15" });
    montar({
      deal,
      resumo: resumo({ deal, conversas: [], atividades: [atividade({ id: "Ligar para a Marina", due_date: "2026-11-18" })] }),
    });
    const sugestoes = within(screen.getByTestId("negocio-o-que-fazer")).getAllByRole("listitem");
    expect(sugestoes.length).toBeGreaterThan(0);
    for (const item of sugestoes) expect(item.closest("[data-via-mask]")).not.toBeNull();
    const tarefa = within(screen.getByTestId("negocio-proximas-tarefas")).getByText("Ligar para a Marina");
    expect(tarefa.closest("[data-via-mask]")).not.toBeNull();
    // Nenhum botão com nome da telemetria dentro das máscaras.
    expect(document.querySelectorAll("[data-via-mask] [data-via-event]")).toHaveLength(0);
  });
});

describe("VisaoGeral: a ordem dos blocos", () => {
  it("pendências, o que fazer, tarefas, previsão da IA, produtos e qualificação", () => {
    const deal = negocio();
    montar({ deal, resumo: resumo({ deal, etapas: [etapa("s1", 0), etapa("s2", 1, [{ field: "deal.close_date" }])] }) });
    const ids = [
      "negocio-pendencias", "negocio-o-que-fazer", "negocio-proximas-tarefas",
      "cartao-previsao", "cartao-produtos", "cartao-qualificacao",
    ];
    const nos = ids.map((id) => screen.getByTestId(id));
    for (let i = 1; i < nos.length; i++) {
      expect(nos[i - 1].compareDocumentPosition(nos[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});
