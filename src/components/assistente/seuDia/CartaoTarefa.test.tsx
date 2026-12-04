import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { chaveDoSeuDia } from "@/hooks/useSeuDia";
import { dataParaISO } from "@/lib/format";
import { NOTA_DO_SEU_DIA, type TarefaSugerida } from "@/lib/assistente/seuDia";
import { CartaoTarefa, ERRO_AO_CRIAR, ERRO_SEM_TITULO } from "./CartaoTarefa";

const { criar, auth, pedidos } = vi.hoisted(() => ({
  criar: vi.fn(),
  auth: { user: { id: "u1" } as { id: string } | null, profile: { org_id: "o1" as string | null } },
  pedidos: { negocio: [] as Array<string | null>, contato: [] as Array<string | null> },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/useActivities", () => ({ useCreateActivity: () => ({ mutateAsync: criar, isPending: false }) }));
// Os nomes do vínculo vêm na sugestão: o cartão não lê o negócio (o useDeal abre um canal em
// tempo real) nem o contato. Se voltar a ler, os pedidos aparecem aqui.
vi.mock("@/hooks/useDeals", async (original) => ({
  ...(await original<typeof import("@/hooks/useDeals")>()),
  useDeal: (id: string | null) => {
    pedidos.negocio.push(id);
    return { data: undefined, isLoading: false, error: null };
  },
}));
vi.mock("@/hooks/useContacts", () => ({
  useContact: (id: string | null) => {
    pedidos.contato.push(id);
    return { data: undefined };
  },
}));

const SUGESTAO: TarefaSugerida = {
  titulo: "Falar com Carla",
  quando: "2026-11-20",
  negocioId: "d1",
  contatoId: "p1",
  negocioNome: "Contrato Acme",
  contatoNome: "Carla Dias",
};

function montar(sugestao: TarefaSugerida = SUGESTAO) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const recarregar = vi.spyOn(queryClient, "invalidateQueries");
  const aoCancelar = vi.fn();
  const aoConcluir = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <CartaoTarefa titulo="Criar tarefa" sugestao={sugestao} aoCancelar={aoCancelar} aoConcluir={aoConcluir} />
    </QueryClientProvider>,
  );
  return { recarregar, aoCancelar, aoConcluir };
}

const criarAgora = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
  });
};

beforeEach(() => {
  criar.mockReset().mockResolvedValue({ id: "a1" });
  vi.mocked(toast.success).mockClear();
  auth.user = { id: "u1" };
  auth.profile = { org_id: "o1" };
  pedidos.negocio.length = 0;
  pedidos.contato.length = 0;
});

describe("CartaoTarefa: preenchido e editável", () => {
  it("abre com o título, o prazo e o vínculo da sugestão, e o foco no título do cartão", () => {
    montar();
    expect(screen.getByRole("heading", { name: "Criar tarefa" })).toHaveFocus();
    expect(screen.getByLabelText("Título")).toHaveValue("Falar com Carla");
    expect(screen.getByLabelText("Prazo")).toHaveValue("2026-11-20");
    expect(screen.getByRole("checkbox", { name: "Negócio: Contrato Acme" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Contato: Carla Dias" })).toBeChecked();
  });

  it("os nomes vêm da sugestão: nem o negócio (o useDeal abre um canal em tempo real) nem o contato são lidos", () => {
    montar();
    expect(pedidos.negocio).toEqual([]);
    expect(pedidos.contato).toEqual([]);
  });

  it("sem os nomes na sugestão, o vínculo diz só Negócio e Contato", () => {
    montar({ ...SUGESTAO, negocioNome: undefined, contatoNome: null });
    expect(screen.getByRole("checkbox", { name: "Negócio" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Contato" })).toBeChecked();
    // Nome em branco também conta como sem nome.
    cleanup();
    montar({ ...SUGESTAO, negocioNome: "   ", contatoNome: "" });
    expect(screen.getByRole("checkbox", { name: "Negócio" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Contato" })).toBeInTheDocument();
  });

  it("só com o contato: o nome dele, sem o vínculo de negócio", () => {
    montar({ ...SUGESTAO, negocioId: null, negocioNome: null, contatoId: "p2", contatoNome: "Davi Reis" });
    expect(screen.getByRole("checkbox", { name: "Contato: Davi Reis" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: /Negócio/ })).toBeNull();
  });

  it("sem vínculo na sugestão, sem a escolha de vínculo", () => {
    montar({ ...SUGESTAO, negocioId: null, contatoId: null });
    expect(screen.queryByRole("group", { name: "Vínculo" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("CartaoTarefa: o Esc", () => {
  it("Esc num campo fecha só o cartão: chama o Cancelar e marca a tecla como usada (o painel em volta não fecha)", () => {
    const { aoCancelar } = montar();
    const titulo = screen.getByLabelText("Título");
    titulo.focus();
    // fireEvent devolve false quando a tecla foi marcada como usada (preventDefault).
    expect(fireEvent.keyDown(titulo, { key: "Escape" })).toBe(false);
    expect(aoCancelar).toHaveBeenCalledTimes(1);
    expect(criar).not.toHaveBeenCalled();
  });

  it("o Esc já usado por quem está por cima (um diálogo, que ouve antes no documento) não fecha o cartão; outra tecla também não", () => {
    const { aoCancelar } = montar();
    const titulo = screen.getByLabelText("Título");
    // Como o diálogo do Radix: ouve no documento, em captura, e usa a tecla para fechar a si mesmo.
    const dialogo = (ev: KeyboardEvent) => ev.preventDefault();
    document.addEventListener("keydown", dialogo, true);
    try {
      fireEvent.keyDown(titulo, { key: "Escape" });
    } finally {
      document.removeEventListener("keydown", dialogo, true);
    }
    fireEvent.keyDown(titulo, { key: "Enter" });
    expect(aoCancelar).not.toHaveBeenCalled();
  });
});

describe("CartaoTarefa: criar", () => {
  it("grava a tarefa do usuário, com o prazo pelo dataParaISO (meio-dia, sem trocar de dia)", async () => {
    montar();
    await criarAgora();
    expect(criar).toHaveBeenNthCalledWith(1, {
      type: "task",
      title: "Falar com Carla",
      due_date: dataParaISO("2026-11-20"),
      deal_id: "d1",
      contact_id: "p1",
      user_id: "u1",
    });
    // Meio-dia de Brasília: meia-noite UTC voltaria um dia na tela de Tarefas.
    expect(criar.mock.calls[0][0].due_date).toBe("2026-11-20T15:00:00.000Z");
  });

  it("grava o que a pessoa editou: título, prazo e vínculo", async () => {
    montar();
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "  Ligar para a Carla  " } });
    fireEvent.change(screen.getByLabelText("Prazo"), { target: { value: "2026-11-23" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Contato: Carla Dias" }));
    expect(screen.getByRole("checkbox", { name: "Contato: Carla Dias" })).not.toBeChecked();
    await criarAgora();
    expect(criar).toHaveBeenNthCalledWith(1, expect.objectContaining({
      title: "Ligar para a Carla",
      due_date: dataParaISO("2026-11-23"),
      deal_id: "d1",
      contact_id: null,
    }));
    // A nota fica onde a tarefa ficou.
    expect(criar).toHaveBeenNthCalledWith(2, expect.objectContaining({ type: "note", deal_id: "d1", contact_id: null }));
  });

  it("sem prazo, grava sem prazo", async () => {
    montar();
    fireEvent.change(screen.getByLabelText("Prazo"), { target: { value: "" } });
    await criarAgora();
    expect(criar).toHaveBeenNthCalledWith(1, expect.objectContaining({ due_date: null }));
  });

  it("deixa a nota do Seu dia no negócio e no contato", async () => {
    montar();
    await criarAgora();
    expect(criar).toHaveBeenCalledTimes(2);
    expect(criar).toHaveBeenNthCalledWith(2, {
      type: "note",
      title: "Anotação",
      body: "Pela assistente: tarefa criada.",
      deal_id: "d1",
      contact_id: "p1",
      user_id: "u1",
    });
    expect(criar.mock.calls[1][0].body.startsWith(NOTA_DO_SEU_DIA)).toBe(true);
  });

  it("avisa, recarrega o Seu dia (sem a meta) e fecha", async () => {
    const { recarregar, aoConcluir } = montar();
    await criarAgora();
    expect(toast.success).toHaveBeenCalledWith("Tarefa criada.");
    expect(recarregar).toHaveBeenCalledWith(expect.objectContaining({ queryKey: chaveDoSeuDia("u1") }));
    // A IA de ontem não é relida: o número de ontem não muda, e a conta é a mais cara.
    const chamada = recarregar.mock.calls.find(([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(chaveDoSeuDia("u1")));
    const filtro = (chamada?.[0] as unknown as { predicate?: (q: { queryKey: unknown[] }) => boolean } | undefined)?.predicate;
    expect(filtro).toBeTypeOf("function");
    expect(filtro!({ queryKey: [...chaveDoSeuDia("u1"), "2026-11-20", "ia-ontem"] })).toBe(false);
    expect(filtro!({ queryKey: [...chaveDoSeuDia("u1"), "2026-11-20", "numero"] })).toBe(true);
    expect(filtro!({ queryKey: [...chaveDoSeuDia("u1"), "2026-11-20", "esperam-outros"] })).toBe(true);
    expect(recarregar).not.toHaveBeenCalledWith({ queryKey: ["sales-goals", "o1"] });
    expect(aoConcluir).toHaveBeenCalledTimes(1);
    // A releitura vem depois da nota: ela já vê o movimento.
    expect(criar.mock.invocationCallOrder[1]).toBeLessThan(recarregar.mock.invocationCallOrder[0]);
  });

  it("sem vínculo marcado, não há onde deixar nota: só a tarefa", async () => {
    const { aoConcluir } = montar();
    fireEvent.click(screen.getByRole("checkbox", { name: "Negócio: Contrato Acme" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Contato: Carla Dias" }));
    await criarAgora();
    expect(criar).toHaveBeenCalledTimes(1);
    expect(criar).toHaveBeenCalledWith(expect.objectContaining({ type: "task", deal_id: null, contact_id: null }));
    expect(toast.success).toHaveBeenCalledWith("Tarefa criada.");
    expect(aoConcluir).toHaveBeenCalled();
  });

  it("a nota que falha não desfaz a tarefa: avisa o sucesso e fecha", async () => {
    criar.mockResolvedValueOnce({ id: "a1" }).mockRejectedValueOnce(new Error("sem rede"));
    const { aoConcluir } = montar();
    await criarAgora();
    expect(toast.success).toHaveBeenCalledWith("Tarefa criada.");
    expect(aoConcluir).toHaveBeenCalled();
  });

  it("sem título, não grava e diz o que falta", async () => {
    montar();
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "   " } });
    await criarAgora();
    expect(criar).not.toHaveBeenCalled();
    expect(screen.getByText(ERRO_SEM_TITULO)).toBeInTheDocument();
    expect(screen.getByLabelText("Título")).toHaveAttribute("aria-invalid", "true");
  });

  it("erro ao gravar: avisa no cartão, sem nota, sem sucesso e sem fechar", async () => {
    criar.mockRejectedValueOnce(new Error("permission denied"));
    const { recarregar, aoConcluir } = montar();
    await criarAgora();
    expect(screen.getByRole("alert")).toHaveTextContent(ERRO_AO_CRIAR);
    expect(screen.queryByText(/permission denied/)).toBeNull();
    expect(criar).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(recarregar).not.toHaveBeenCalled();
    expect(aoConcluir).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Criar" })).not.toHaveAttribute("aria-busy");
  });

  it("enquanto grava, o Criar fica ocupado e um segundo clique não cria outra", async () => {
    let terminar!: (v: { id: string }) => void;
    criar.mockReturnValueOnce(new Promise((r) => { terminar = r; }));
    montar();
    await criarAgora();
    expect(screen.getByRole("button", { name: "Criar" })).toHaveAttribute("aria-busy", "true");
    await criarAgora();
    expect(criar).toHaveBeenCalledTimes(1);
    await act(async () => {
      terminar({ id: "a1" });
    });
    expect(criar).toHaveBeenCalledTimes(2);
  });

  it("sem a organização carregada, o Criar espera", () => {
    auth.profile = { org_id: null };
    montar();
    expect(screen.getByRole("button", { name: "Criar" })).toBeDisabled();
  });

  it("Cancelar fecha sem gravar", () => {
    const { aoCancelar } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(aoCancelar).toHaveBeenCalledTimes(1);
    expect(criar).not.toHaveBeenCalled();
  });
});
