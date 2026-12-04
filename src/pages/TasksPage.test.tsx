import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import type { Activity } from "@/hooks/useActivities";
import TasksPage from "./TasksPage";

// 02:00 UTC de 19/11 ainda é 18/11 (23h) em Brasília: o "hoje" da tela é o dia 18.
const AGORA = new Date("2026-11-19T02:00:00Z");

const banco = vi.hoisted(() => ({
  estado: { data: [] as unknown[] | undefined, dataUpdatedAt: 0 },
  toggle: vi.fn(),
  excluir: vi.fn(),
  criar: vi.fn(),
  atualizar: vi.fn(),
  consultas: [] as unknown[],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useContacts", () => ({ useContacts: () => ({ data: [] }) }));
vi.mock("@/hooks/useDeals", () => ({ useDeals: () => ({ data: [] }) }));
vi.mock("@/hooks/useActivities", async (original) => {
  const real = await original<typeof import("@/hooks/useActivities")>();
  const mut = (fn: ReturnType<typeof vi.fn>) => ({ mutateAsync: fn, isPending: false });
  return {
    ...real,
    // Como o servidor: com tipo, só ele; sem tipo, tudo menos o histórico de etapa.
    useActivities: (filtros: { type?: string }) => {
      banco.consultas.push(filtros);
      const data = banco.estado.data?.filter((a) => {
        const tipo = (a as { type: string }).type;
        return filtros.type ? tipo === filtros.type : tipo !== "stage_change";
      });
      return { ...banco.estado, data, isLoading: false, error: null };
    },
    useToggleActivityComplete: () => mut(banco.toggle),
    useDeleteActivity: () => mut(banco.excluir),
    useCreateActivity: () => mut(banco.criar),
    useUpdateActivity: () => mut(banco.atualizar),
  };
});

function atividade(id: string, titulo: string, extra: Partial<Activity> = {}): Activity {
  return {
    id, title: titulo, type: "task", due_date: null, completed_at: null, body: null,
    contact_id: null, deal_id: null, company_id: null, contact: null, deal: null, company: null,
    org_id: "org-1", user_id: null, created_at: "2026-11-01T12:00:00Z",
    ...extra,
  } as Activity;
}

const BASE = [
  atividade("t1", "Ligar para a Ana", { due_date: "2026-11-17T15:00:00.000Z" }),
  // Dia 18 às 15h UTC: em UTC já seria "ontem" para o relógio de 19/11; em Brasília é hoje.
  atividade("t2", "Mandar proposta", { due_date: "2026-11-18T15:00:00.000Z" }),
  atividade("t3", "Enviar contrato", { due_date: "2026-11-10T15:00:00.000Z", completed_at: "2026-11-11T10:00:00Z" }),
  atividade("n1", "Anotação da reunião", { type: "note" }),
];

const tela = () => (
  <MemoryRouter>
    <TasksPage />
  </MemoryRouter>
);

const linhas = () => screen.queryAllByTestId("task-row");
const linha = (titulo: string) => linhas().find((l) => l.textContent?.includes(titulo))!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  banco.estado = { data: [...BASE], dataUpdatedAt: AGORA.getTime() - 60_000 };
  banco.consultas = [];
  for (const fn of [banco.toggle, banco.excluir, banco.criar, banco.atualizar]) fn.mockReset().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockClear();
});
const matchMediaOriginal = window.matchMedia;
afterEach(() => {
  vi.useRealTimers();
  window.matchMedia = matchMediaOriginal;
});

function celularLigado() {
  window.matchMedia = ((consulta: string) => ({
    matches: consulta === CONSULTA_DO_CELULAR,
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe("TasksPage: situação e contagens", () => {
  it("abre em Pendentes, só com tarefas, e conta cada situação", () => {
    render(tela());
    expect(screen.getByRole("heading", { level: 1, name: "Tarefas" })).toBeInTheDocument();
    expect(linhas().map((l) => l.textContent)).toEqual([
      expect.stringContaining("Ligar para a Ana"),
      expect.stringContaining("Mandar proposta"),
    ]);
    const grupo = screen.getByRole("radiogroup", { name: "Filtrar por situação" });
    expect(within(grupo).getByRole("radio", { name: "Pendentes, 2" })).toHaveAttribute("aria-checked", "true");
    expect(within(grupo).getByRole("radio", { name: "Concluídas, 1" })).toBeInTheDocument();
    expect(within(grupo).getByRole("radio", { name: "Todas, 3" })).toBeInTheDocument();
    expect(screen.getByText("2 pendentes · 1 atrasada")).toBeInTheDocument();
  });

  it("o tipo vai para a consulta; a situação fica na tela", () => {
    render(tela());
    expect(banco.consultas.at(-1)).toEqual({ type: "task" });
    fireEvent.click(screen.getByRole("radio", { name: "Concluídas, 1" }));
    // Trocar a situação não muda a consulta: as duas já vieram, para as contagens.
    expect(banco.consultas.at(-1)).toEqual({ type: "task" });
    fireEvent.change(screen.getByRole("combobox", { name: "Filtrar por tipo" }), { target: { value: "__all__" } });
    // "Todos os tipos" vai sem tipo.
    expect(banco.consultas.at(-1)).toEqual({ type: undefined });
    expect(linhas()).toHaveLength(1);
    expect(linhas()[0]).toHaveTextContent("Enviar contrato");
    // Com "Todos os tipos", o tipo aparece embaixo do título.
    expect(linhas()[0]).toHaveTextContent("Tarefa");
  });

  it("escolher o tipo Etapa leva a situação para Todas e pede a etapa ao servidor", () => {
    banco.estado.data = [...BASE, atividade("e1", "Mudou para Proposta", { type: "stage_change" })];
    render(tela());
    fireEvent.change(screen.getByRole("combobox", { name: "Filtrar por tipo" }), { target: { value: "stage_change" } });
    expect(banco.consultas.at(-1)).toEqual({ type: "stage_change" });
    expect(screen.getByRole("radio", { name: "Todas, 1" })).toHaveAttribute("aria-checked", "true");
    expect(linhas().map((l) => l.textContent)).toEqual([expect.stringContaining("Mudou para Proposta")]);
  });

  it("sem atrasada, o resumo não fala de atraso; uma só, no singular", () => {
    banco.estado.data = [atividade("t2", "Mandar proposta", { due_date: "2026-11-18T15:00:00.000Z" })];
    render(tela());
    expect(screen.getByText("1 pendente")).toBeInTheDocument();
  });

  it("tela padrão com tudo concluído: \"Nenhuma tarefa pendente\", com Ver concluídas e Nova tarefa", () => {
    banco.estado.data = [BASE[2]];
    render(tela());
    expect(screen.getByRole("heading", { name: "Nenhuma tarefa pendente" })).toBeInTheDocument();
    expect(screen.queryByText("Nada pendente com estes filtros")).toBeNull();
    expect(screen.queryByRole("button", { name: "Limpar filtros" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ver concluídas" }));
    expect(screen.getByRole("radio", { name: "Concluídas, 1" })).toHaveAttribute("aria-checked", "true");
    expect(linhas()).toHaveLength(1);
  });

  it("o \"Nova tarefa\" do vazio abre a janela", () => {
    banco.estado.data = [BASE[2]];
    render(tela());
    const vazio = screen.getByRole("heading", { name: "Nenhuma tarefa pendente" }).parentElement!.parentElement!;
    fireEvent.click(within(vazio.parentElement!).getByRole("button", { name: "Nova tarefa" }));
    expect(screen.getByTestId("activity-dialog")).toBeInTheDocument();
  });

  it("vazio por filtro (fora da tela padrão) oferece limpar e volta a mostrar tudo", () => {
    banco.estado.data = [BASE[0], BASE[1], BASE[2]];
    render(tela());
    fireEvent.change(screen.getByRole("combobox", { name: "Filtrar por tipo" }), { target: { value: "call" } });
    expect(screen.getByText("Nada pendente com estes filtros")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(linhas()).toHaveLength(3);
    expect(screen.getByRole("radio", { name: "Todas, 3" })).toHaveAttribute("aria-checked", "true");
  });
});

describe("TasksPage: prazo pelo dia de Brasília", () => {
  it("o prazo de hoje em Brasília é Hoje, não Atrasada; o de antes é Atrasada", () => {
    render(tela());
    expect(linha("Mandar proposta")).toHaveTextContent("Hoje");
    expect(linha("Mandar proposta")).not.toHaveTextContent("Atrasada");
    expect(linha("Ligar para a Ana")).toHaveTextContent("Atrasada");
    expect(linha("Ligar para a Ana")).toHaveTextContent("17 de nov.");
  });

  it("concluída não fica atrasada e aparece apagada e riscada", () => {
    render(tela());
    fireEvent.click(screen.getByRole("radio", { name: "Concluídas, 1" }));
    const feita = linha("Enviar contrato");
    expect(feita).toHaveAttribute("data-apagada");
    expect(feita).not.toHaveTextContent("Atrasada");
    expect(within(feita).getByText("Enviar contrato")).toHaveStyle({ textDecoration: "line-through" });
  });
});

describe("TasksPage: ordem", () => {
  const ORDEM = [
    atividade("a", "Prazo perto", { due_date: "2026-11-20T15:00:00.000Z", created_at: "2026-11-01T12:00:00Z" }),
    atividade("b", "Sem prazo", { created_at: "2026-11-03T12:00:00Z" }),
    atividade("c", "Prazo longe", { due_date: "2026-12-20T15:00:00.000Z", created_at: "2026-11-02T12:00:00Z" }),
  ];
  // Como vem do servidor: criadas recentemente primeiro.
  const DO_SERVIDOR = [ORDEM[1], ORDEM[2], ORDEM[0]];
  const titulos = () => linhas().map((l) => within(l).getByRole("button", { name: /^Prazo|^Sem prazo/ }).textContent);
  const ordenar = (valor: string) =>
    fireEvent.change(screen.getByRole("combobox", { name: "Ordenar tarefas" }), { target: { value: valor } });

  it("abre por prazo mais próximo, com as sem prazo no fim", () => {
    banco.estado.data = DO_SERVIDOR;
    render(tela());
    expect(titulos()).toEqual(["Prazo perto", "Prazo longe", "Sem prazo"]);
  });

  it("\"Prazo mais distante\" inverte, e as sem prazo seguem no fim", () => {
    banco.estado.data = DO_SERVIDOR;
    render(tela());
    ordenar("due_desc");
    expect(titulos()).toEqual(["Prazo longe", "Prazo perto", "Sem prazo"]);
  });

  it("\"Criadas recentemente\" mantém a ordem de criação do servidor", () => {
    banco.estado.data = DO_SERVIDOR;
    render(tela());
    ordenar("created_desc");
    expect(titulos()).toEqual(["Sem prazo", "Prazo longe", "Prazo perto"]);
  });
});

describe("TasksPage: linha", () => {
  it("a caixa de concluir diz de qual tarefa é, e tem área de toque maior que o desenho", () => {
    render(tela());
    const caixa = within(linha("Ligar para a Ana")).getByRole("checkbox", { name: "Concluir: Ligar para a Ana" });
    expect(caixa).toHaveClass("relative", "after:absolute", "after:-inset-1", "after:content-['']");
    fireEvent.click(screen.getByRole("radio", { name: "Concluídas, 1" }));
    expect(within(linha("Enviar contrato")).getByRole("checkbox", { name: "Reabrir: Enviar contrato" })).toBeChecked();
  });

  it("o vínculo de contato leva à ficha; o de empresa, à lista de empresas", () => {
    banco.estado.data = [
      atividade("t1", "Ligar para a Ana", { contact: { id: "c9", first_name: "Ana", last_name: "Souza" } }),
      atividade("t2", "Visitar a Acme", { company: { id: "e1", name: "Acme" } }),
    ];
    render(tela());
    expect(within(linha("Ligar para a Ana")).getByRole("link", { name: "Ana Souza" })).toHaveAttribute("href", "/contacts/c9");
    expect(within(linha("Visitar a Acme")).getByRole("link", { name: "Acme" })).toHaveAttribute("href", "/companies");
  });

  it("no celular, a atrasada mostra só \"Atrasada\" ao lado, e a data vai para o detalhe", () => {
    celularLigado();
    banco.estado.data = [
      atividade("t1", "Ligar para a Ana", {
        due_date: "2026-11-17T15:00:00.000Z",
        contact: { id: "c9", first_name: "Ana", last_name: null },
      }),
      atividade("t2", "Mandar proposta", { due_date: "2026-11-25T15:00:00.000Z" }),
    ];
    render(tela());
    const atrasada = linha("Ligar para a Ana");
    expect(atrasada.tagName).toBe("LI");
    const estado = within(atrasada).getByText("Atrasada");
    // O lado não repete a data: ela está no detalhe, junto do vínculo.
    expect(estado.parentElement).not.toHaveTextContent("17 de nov.");
    expect(within(atrasada).getByText("17 de nov. · Ana")).toBeInTheDocument();
    // A que não está atrasada segue com a data ao lado.
    expect(linha("Mandar proposta")).toHaveTextContent("25 de nov.");
    expect(within(linha("Mandar proposta")).queryByText("Atrasada")).toBeNull();
  });
});

describe("TasksPage: ações da linha", () => {
  it("marcar como concluída grava e não abre a janela da linha", async () => {
    render(tela());
    fireEvent.click(within(linha("Ligar para a Ana")).getByRole("checkbox", { name: "Concluir: Ligar para a Ana" }));
    await waitFor(() => expect(banco.toggle).toHaveBeenCalledWith(expect.objectContaining({ id: "t1", completed: true })));
    expect(screen.queryByTestId("activity-dialog")).toBeNull();
  });

  it("o título abre a janela de edição", () => {
    render(tela());
    fireEvent.click(within(linha("Ligar para a Ana")).getByRole("button", { name: "Ligar para a Ana" }));
    expect(screen.getByTestId("activity-dialog")).toBeInTheDocument();
  });

  it("excluir pede confirmação e não dá aviso de sucesso", async () => {
    render(tela());
    fireEvent.keyDown(screen.getByRole("button", { name: "Ações para Ligar para a Ana" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
    expect(banco.excluir).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(banco.excluir).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" })));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("TasksPage: aviso ao salvar", () => {
  async function criar(nova: Activity) {
    const r = render(tela());
    banco.criar.mockResolvedValue({ id: nova.id });
    fireEvent.click(screen.getByTestId("task-new"));
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: nova.title } });
    fireEvent.click(screen.getByTestId("activity-submit"));
    await waitFor(() => expect(banco.criar).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId("activity-dialog")).toBeNull());
    // A lista recarrega depois de gravar e já traz o novo registro.
    banco.estado = { data: [nova, ...BASE], dataUpdatedAt: AGORA.getTime() + 1000 };
    act(() => r.rerender(tela()));
    return r;
  }

  it("visível: a linha nova acende, sem aviso", async () => {
    await criar(atividade("nova", "Tarefa nova", { due_date: "2026-11-20T15:00:00.000Z" }));
    expect(linha("Tarefa nova").className).toMatch(/linhaDestaque/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("escondida pela situação: avisa", async () => {
    await criar(atividade("nova", "Tarefa feita", { completed_at: "2026-11-18T20:00:00Z" }));
    expect(toast.success).toHaveBeenCalledWith("Tarefa criada. Ela não aparece com o filtro de agora.");
  });

  it("de outro tipo, não vem na consulta: avisa pelo tipo gravado assim que a lista recarrega", async () => {
    const r = render(tela());
    banco.criar.mockResolvedValue({ id: "nova" });
    fireEvent.click(screen.getByTestId("task-new"));
    // O primeiro seletor da janela é o Tipo (o de teste não liga o rótulo).
    fireEvent.change(within(screen.getByTestId("activity-dialog")).getAllByRole("combobox")[0], { target: { value: "note" } });
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Anotação nova" } });
    fireEvent.click(screen.getByTestId("activity-submit"));
    await waitFor(() => expect(banco.criar).toHaveBeenCalledWith(expect.objectContaining({ type: "note" })));
    await waitFor(() => expect(screen.queryByTestId("activity-dialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
    // A recarga da consulta de tarefas não traz a anotação: decide na hora, sem esperar 4 s.
    banco.estado = { data: [atividade("nova", "Anotação nova", { type: "note" }), ...BASE], dataUpdatedAt: AGORA.getTime() + 1000 };
    act(() => r.rerender(tela()));
    expect(toast.success).toHaveBeenCalledWith("Atividade criada.");
    expect(linhas().some((l) => l.textContent?.includes("Anotação nova"))).toBe(false);
  });
});
