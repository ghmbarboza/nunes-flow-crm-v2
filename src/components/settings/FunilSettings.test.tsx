// Configurações > Funil, o acabamento: cada seção no kit (as duas de interruptores em
// cartão, as etapas numa Tabela, sem cartão dentro de cartão), as janelas de etapa com os
// campos do kit, as confirmações com o Confirmar, sem "deal", "kanban" nem travessão, e o
// que é gravado igual ao de antes. Avisos pela regra de Vendas.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FunilSettings from "./FunilSettings";
import { atrasoDaMensagem, resumoDaEtapa } from "./funil/etapas";
import { bloco, lerCss } from "@/test/css";

vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const etapa = (id: string, name: string, order: number, extra: Record<string, unknown> = {}) => ({
  id, name, order, color: "#0ea5e9", win_probability: 10 * (order + 1), pipeline_id: "f1", org_id: "o1",
  auto_message_template: null, auto_message_delay_hours: 0, required_fields: [], move_on_reply: false,
  move_on_reply_from_stage_id: null, ...extra,
});

const h = vi.hoisted(() => ({
  org: { auto_create_deal_on_conversation: true, history_settings: null } as Record<string, unknown>,
  salvarOrg: vi.fn(),
  funis: [] as Record<string, unknown>[],
  escolher: vi.fn(),
  carregandoFunis: false,
  etapas: [] as Record<string, unknown>[],
  versao: 1,
  reordenar: vi.fn(),
  salvarConfig: vi.fn(),
  criarEtapa: vi.fn(),
  atualizarEtapa: vi.fn(),
  excluirEtapa: vi.fn(),
  uso: { negocios: 0, formularios: 0, perfisDeOrigem: 0, gatilhosDeResposta: 0 } as Record<string, number> | undefined,
  usoCarregando: false,
  tornarPadrao: vi.fn(),
  excluirFunil: vi.fn(),
  criarFunil: vi.fn(),
  renomearFunil: vi.fn(),
  erroFunis: null as Error | null,
  recarregarFunis: vi.fn(),
  erroEtapas: null as Error | null,
  recarregarEtapas: vi.fn(),
}));

vi.mock("@/hooks/useSetup", () => ({
  useOrganization: () => ({ data: h.org }),
  useUpdateOrganization: () => ({ mutateAsync: h.salvarOrg, isPending: false }),
}));
vi.mock("@/hooks/usePipelines", () => ({
  useFunilAtivo: () => ({
    funis: h.erroFunis ? [] : h.funis,
    funil: h.erroFunis ? null : h.funis[0] ?? null,
    funilId: h.erroFunis ? null : (h.funis[0]?.id as string | undefined) ?? null,
    escolher: h.escolher,
    isLoading: h.carregandoFunis,
  }),
  usePipelines: () => ({ data: h.erroFunis ? undefined : h.funis, error: h.erroFunis, refetch: h.recarregarFunis }),
  useSetDefaultPipeline: () => ({ mutateAsync: h.tornarPadrao, isPending: false }),
  useDeletePipeline: () => ({ mutateAsync: h.excluirFunil, isPending: false }),
  useCreatePipeline: () => ({ mutateAsync: h.criarFunil, isPending: false }),
  useRenamePipeline: () => ({ mutateAsync: h.renomearFunil, isPending: false }),
}));
vi.mock("@/hooks/useDeals", () => ({
  useStages: () => ({
    data: h.erroEtapas ? undefined : h.etapas, isLoading: false, dataUpdatedAt: h.versao, error: h.erroEtapas, refetch: h.recarregarEtapas,
  }),
  useUpdateStageConfig: () => ({ mutateAsync: h.salvarConfig, isPending: false }),
}));
vi.mock("@/hooks/usePipelineStages", () => ({
  useReorderStages: () => ({ mutate: h.reordenar, isPending: false }),
  useCreateStage: () => ({ mutateAsync: h.criarEtapa, isPending: false }),
  useUpdateStage: () => ({ mutateAsync: h.atualizarEtapa, isPending: false }),
  useDeleteStage: () => ({ mutateAsync: h.excluirEtapa, isPending: false }),
  useStageUsage: () => ({ data: h.uso, isLoading: h.usoCarregando, error: null }),
}));

const montar = () => render(<MemoryRouter><FunilSettings /></MemoryRouter>);
const abrirMenu = (indice: number) => fireEvent.keyDown(screen.getByTestId(`pipeline-stage-acoes-${indice}`), { key: "Enter" });

/**
 * No navegador, mover na página o nó que tem o foco (o React move a linha da etapa) tira o
 * foco dele; o jsdom não faz isso. Aqui passa a fazer, para o teste ver o que a pessoa vê.
 */
function moverTiraOFoco() {
  const tirar = (no: Node) => {
    const ativo = document.activeElement;
    if (no.isConnected && ativo instanceof HTMLElement && no.contains(ativo)) ativo.blur();
  };
  const inserir = Node.prototype.insertBefore;
  const anexar = Node.prototype.appendChild;
  const espioes = [
    vi.spyOn(Node.prototype, "insertBefore").mockImplementation(function (this: Node, no: Node, antes: Node | null) {
      tirar(no);
      return inserir.call(this, no, antes);
    } as never),
    vi.spyOn(Node.prototype, "appendChild").mockImplementation(function (this: Node, no: Node) {
      tirar(no);
      return anexar.call(this, no);
    } as never),
  ];
  return () => espioes.forEach((e) => e.mockRestore());
}

beforeEach(() => {
  toast.success.mockClear();
  toast.error.mockClear();
  h.org = { auto_create_deal_on_conversation: true, history_settings: null };
  h.funis = [{ id: "f1", name: "Vendas", is_default: true }, { id: "f2", name: "Parcerias", is_default: false }];
  h.carregandoFunis = false;
  h.etapas = [
    etapa("e1", "Novo", 0, { auto_message_template: "Oi {{contact.first_name}}", auto_message_delay_hours: 2 }),
    etapa("e2", "Proposta", 1, { required_fields: [{ field: "contact.email" }] }),
    etapa("e3", "Fechamento", 2, { move_on_reply: true }),
  ];
  h.versao = 1;
  h.uso = { negocios: 0, formularios: 0, perfisDeOrigem: 0, gatilhosDeResposta: 0 };
  h.usoCarregando = false;
  h.erroFunis = null;
  h.erroEtapas = null;
  for (const fn of [h.salvarOrg, h.salvarConfig, h.criarEtapa, h.atualizarEtapa, h.excluirEtapa, h.tornarPadrao, h.excluirFunil, h.criarFunil, h.renomearFunil, h.recarregarFunis, h.recarregarEtapas]) {
    fn.mockReset().mockResolvedValue(undefined);
  }
  // Gravar a organização é ler de novo: o banco passa a ter o que foi gravado.
  h.salvarOrg.mockImplementation(async (patch: Record<string, unknown>) => {
    h.org = { ...h.org, ...patch };
  });
  h.reordenar.mockReset();
  h.escolher.mockReset();
});

describe("Funil: as seções", () => {
  it("Entrada e Histórico são cartões com o título h2; as etapas são uma seção de lista, sem caixa", () => {
    montar();
    const entrada = screen.getByTestId("funil-entrada");
    const historico = screen.getByTestId("funil-historico");
    expect(entrada).toHaveAttribute("data-tom", "branco");
    expect(historico).toHaveAttribute("data-tom", "branco");
    expect(within(entrada).getByRole("heading", { level: 2 })).toHaveTextContent("Entrada no funil");
    expect(within(historico).getByRole("heading", { level: 2 })).toHaveTextContent("Histórico automático");
    // A Tabela vira cartão no celular: a seção das etapas não é cartão.
    const etapas = screen.getByTestId("funil-etapas");
    expect(etapas).not.toHaveAttribute("data-tom");
    expect(within(etapas).getByRole("heading", { level: 2 })).toHaveTextContent("Etapas do funil");
    expect(within(etapas).getByRole("table", { name: "Etapas do funil Vendas" })).toBeInTheDocument();
  });

  it("sem cartão dentro de cartão e sem a caixa antiga (via-card)", () => {
    const { container } = montar();
    for (const cartao of Array.from(container.querySelectorAll("[data-tom='branco']"))) {
      expect(cartao.querySelector("[data-tom='branco']")).toBeNull();
      expect(cartao.querySelector("table")).toBeNull();
    }
    expect(container.querySelector(".via-card")).toBeNull();
  });

  it("os interruptores têm o nome do rótulo visível e os testids de hoje", () => {
    montar();
    expect(screen.getByTestId("toggle-negocio-automatico")).toHaveAccessibleName("Abrir negócio a cada conversa nova");
    expect(screen.getByTestId("historico-ai_notes")).toHaveAccessibleName("Anotações da IA");
    expect(screen.getByTestId("historico-settings")).toHaveTextContent("Movimentos feitos pela IA");
  });

  it("nenhum texto com deal, kanban ou travessão, nem com as janelas abertas", async () => {
    montar();
    const proibido = /\bdeals?\b|kanban|—|–/i;
    expect(document.body.textContent).not.toMatch(proibido);
    fireEvent.click(screen.getByRole("button", { name: "Novo" }));
    await screen.findByTestId("stage-config-dialog");
    fireEvent.click(screen.getByTestId("stage-move-on-reply"));
    expect(document.body.textContent).not.toMatch(proibido);
  });
});

describe("Funil: interruptores sem aviso de sucesso", () => {
  it("negócio automático grava na hora e o interruptor muda no toque", async () => {
    montar();
    const chave = screen.getByTestId("toggle-negocio-automatico");
    fireEvent.click(chave);
    await waitFor(() => expect(h.salvarOrg).toHaveBeenCalledWith({ auto_create_deal_on_conversation: false }));
    expect(chave).toHaveAttribute("aria-checked", "false");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("negócio automático: na falha avisa e o interruptor volta", async () => {
    h.salvarOrg.mockRejectedValue(new Error("Sem rede"));
    montar();
    const chave = screen.getByTestId("toggle-negocio-automatico");
    fireEvent.click(chave);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sem rede"));
    expect(chave).toHaveAttribute("aria-checked", "true");
  });

  it("negócio automático: depois de gravar, o interruptor volta a seguir o banco", async () => {
    const { rerender } = montar();
    const chave = screen.getByTestId("toggle-negocio-automatico");
    fireEvent.click(chave);
    await waitFor(() => expect(h.salvarOrg).toHaveBeenCalledWith({ auto_create_deal_on_conversation: false }));
    await waitFor(() => expect(chave).toHaveAttribute("aria-checked", "false"));
    // Outra pessoa liga de novo e a organização é lida outra vez: a tela mostra o banco.
    h.org = { ...h.org, auto_create_deal_on_conversation: true };
    rerender(<MemoryRouter><FunilSettings /></MemoryRouter>);
    expect(screen.getByTestId("toggle-negocio-automatico")).toHaveAttribute("aria-checked", "true");
  });

  it("histórico grava o mesmo de hoje, sem aviso de sucesso", async () => {
    montar();
    fireEvent.click(screen.getByTestId("historico-ai_notes"));
    await waitFor(() => expect(h.salvarOrg).toHaveBeenCalledTimes(1));
    const gravado = h.salvarOrg.mock.calls[0][0] as { history_settings: { ai_notes: boolean } };
    expect(gravado.history_settings.ai_notes).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Funil: as etapas na Tabela", () => {
  it("uma linha por etapa, com o resumo do que acontece ao entrar e a chance de ganho", () => {
    montar();
    const linhas = screen.getAllByTestId("pipeline-stage-row");
    expect(linhas.map((l) => within(l).getByTestId("pipeline-stage-nome").textContent)).toEqual(["Novo", "Proposta", "Fechamento"]);
    expect(linhas[0]).toHaveTextContent("Mensagem 2 h depois");
    expect(linhas[1]).toHaveTextContent("1 campo obrigatório");
    expect(linhas[2]).toHaveTextContent("Recebe o negócio quando o contato responde");
    expect(linhas[1]).toHaveTextContent("20%");
  });

  it("subir e descer gravam a ordem nova, e a primeira não sobe", () => {
    montar();
    expect(screen.getByTestId("pipeline-stage-subir-0")).toBeDisabled();
    expect(screen.getByTestId("pipeline-stage-descer-2")).toBeDisabled();
    fireEvent.click(screen.getByTestId("pipeline-stage-subir-2"));
    expect(h.reordenar).toHaveBeenCalledWith({ pipelineId: "f1", stageIds: ["e1", "e3", "e2"] }, expect.anything());
    expect(screen.getByRole("button", { name: "Subir a etapa Fechamento" })).toBeInTheDocument();
  });

  it("arrastar a linha grava a ordem nova; a alça mostra que arrasta", () => {
    montar();
    const linhas = screen.getAllByTestId("pipeline-stage-row");
    expect(linhas[0]).toHaveAttribute("draggable", "true");
    expect(linhas[0].querySelector("svg.lucide-grip-vertical")).not.toBeNull();
    fireEvent.dragStart(linhas[0]);
    fireEvent.dragOver(linhas[2]);
    fireEvent.drop(linhas[2]);
    expect(h.reordenar).toHaveBeenCalledWith({ pipelineId: "f1", stageIds: ["e2", "e3", "e1"] }, expect.anything());
    expect(screen.getByText(/Para mudar, arraste a linha ou use as setas\./)).toBeInTheDocument();
  });

  it("o menu da linha tem configurar, editar e excluir", async () => {
    montar();
    abrirMenu(1);
    expect(await screen.findByTestId("pipeline-stage-config-1")).toHaveTextContent("Configurar");
    // A janela edita nome, cor e chance de ganho: o item é "Editar etapa".
    expect(screen.getByTestId("pipeline-stage-editar-1")).toHaveTextContent(/^Editar etapa$/);
    expect(screen.getByTestId("pipeline-stage-excluir-1")).toHaveTextContent("Excluir");
    // No computador, subir e descer ficam na coluna, não no menu.
    expect(screen.getAllByTestId("pipeline-stage-subir-1")).toHaveLength(1);
  });

  it("subir e descer pelas setas: o foco fica na mesma seta, na posição nova", () => {
    const devolver = moverTiraOFoco();
    try {
      montar();
      const descer = screen.getByRole("button", { name: "Descer a etapa Novo" });
      descer.focus();
      fireEvent.click(descer);
      expect(h.reordenar).toHaveBeenCalledWith({ pipelineId: "f1", stageIds: ["e2", "e1", "e3"] }, expect.anything());
      expect(screen.getAllByTestId("pipeline-stage-nome").map((n) => n.textContent)).toEqual(["Proposta", "Novo", "Fechamento"]);
      expect(screen.getByRole("button", { name: "Descer a etapa Novo" })).toHaveFocus();
      expect(screen.getByTestId("pipeline-stage-descer-1")).toHaveFocus();
    } finally {
      devolver();
    }
  });

  it("a seta que ficou desligada na ponta passa o foco para a outra seta da mesma etapa", () => {
    const devolver = moverTiraOFoco();
    try {
      montar();
      const subir = screen.getByRole("button", { name: "Subir a etapa Proposta" });
      subir.focus();
      fireEvent.click(subir);
      expect(h.reordenar).toHaveBeenCalledWith({ pipelineId: "f1", stageIds: ["e2", "e1", "e3"] }, expect.anything());
      // Proposta chegou ao topo: o Subir dela desliga, e o foco vai para o Descer dela.
      expect(screen.getByRole("button", { name: "Subir a etapa Proposta" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Descer a etapa Proposta" })).toHaveFocus();
    } finally {
      devolver();
    }
  });

  it("a chance de ganho tem o mesmo nome na lista, na janela da etapa e ao copiar as etapas", async () => {
    montar();
    expect(screen.getByRole("columnheader", { name: "Chance de ganho" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("pipeline-stage-nova"));
    const janela = await screen.findByTestId("stage-form-dialog");
    expect(within(janela).getByLabelText("Chance de ganho (%)")).toHaveAttribute("id", "stage-probability");
    expect(janela).toHaveTextContent("O negócio assume essa chance ao entrar na etapa");
    expect(document.body.textContent).not.toMatch(/probabilidade/i);
    fireEvent.click(within(janela).getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByTestId("funil-novo"));
    const novo = await screen.findByTestId("funil-form-dialog");
    expect(novo).toHaveTextContent("Copia nome, cor e chance de ganho.");
    expect(document.body.textContent).not.toMatch(/probabilidade/i);
  });

  it("Nova etapa: campos do kit, nome repetido trava, e cria sem aviso (a linha brilha)", async () => {
    h.criarEtapa.mockImplementation(async () => {
      h.etapas = [...h.etapas, etapa("e4", "Contrato", 3)];
      h.versao = Date.now() + 1000;
    });
    montar();
    fireEvent.click(screen.getByTestId("pipeline-stage-nova"));
    const janela = await screen.findByTestId("stage-form-dialog");
    const nome = within(janela).getByLabelText("Nome");
    expect(nome).toHaveAttribute("id", "stage-name");
    fireEvent.change(nome, { target: { value: "proposta" } });
    expect(within(janela).getByText("Já existe uma etapa com esse nome.")).toBeInTheDocument();
    expect(nome).toHaveAttribute("aria-invalid", "true");
    expect(within(janela).getByTestId("stage-form-salvar")).toBeDisabled();
    fireEvent.change(nome, { target: { value: "Contrato" } });
    fireEvent.change(within(janela).getByLabelText("Chance de ganho (%)"), { target: { value: "40" } });
    expect(within(janela).getByRole("group", { name: "Cor" })).toBeInTheDocument();
    fireEvent.click(within(janela).getByTestId("stage-form-salvar"));
    await waitFor(() => expect(h.criarEtapa).toHaveBeenCalledWith({
      name: "Contrato", color: expect.any(String), win_probability: 40, pipelineId: "f1", order: 3,
    }));
    await waitFor(() => expect(screen.queryByTestId("stage-form-dialog")).toBeNull());
    await waitFor(() => {
      const nova = screen.getAllByTestId("pipeline-stage-row").find((l) => l.textContent?.includes("Contrato"));
      expect(nova?.className).toMatch(/linhaDestaque/);
    });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Editar etapa grava o mesmo de hoje, sem aviso", async () => {
    montar();
    abrirMenu(0);
    fireEvent.click(await screen.findByTestId("pipeline-stage-editar-0"));
    const janela = await screen.findByTestId("stage-form-dialog");
    fireEvent.change(within(janela).getByLabelText("Nome"), { target: { value: "Entrada" } });
    fireEvent.click(within(janela).getByTestId("stage-form-salvar"));
    await waitFor(() => expect(h.atualizarEtapa).toHaveBeenCalledWith({ id: "e1", name: "Entrada", color: "#0ea5e9", win_probability: 10 }));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Funil: configurar a etapa", () => {
  it("tocar na etapa abre a janela com os campos do kit, e salvar grava o mesmo de hoje", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Proposta" }));
    const janela = await screen.findByTestId("stage-config-dialog");
    const mensagem = within(janela).getByLabelText("Mensagem automática");
    expect(mensagem.tagName).toBe("TEXTAREA");
    expect(mensagem).toHaveAttribute("id", "stage-template");
    fireEvent.change(mensagem, { target: { value: "  Olá  " } });
    fireEvent.change(within(janela).getByLabelText("Enviar depois de (horas)"), { target: { value: "3" } });
    fireEvent.click(within(janela).getByTestId("stage-move-on-reply"));
    // O Select ganha o nome do rótulo à vista (CampoDeEscolha), sem aria-label.
    const origem = within(janela).getByLabelText("Só se o negócio estiver em");
    expect(origem).toHaveAttribute("id", "stage-move-from");
    expect(origem).not.toHaveAttribute("aria-label");
    fireEvent.change(origem, { target: { value: "e1" } });
    fireEvent.click(within(janela).getByTestId("stage-salvar"));
    await waitFor(() => expect(h.salvarConfig).toHaveBeenCalledWith({
      id: "e2",
      auto_message_template: "Olá",
      auto_message_delay_hours: 3,
      required_fields: [{ field: "contact.email" }],
      move_on_reply: true,
      move_on_reply_from_stage_id: "e1",
    }));
    await waitFor(() => expect(screen.queryByTestId("stage-config-dialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Remover a mensagem grava a mensagem vazia e o atraso zero, como antes", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Novo" }));
    fireEvent.click(await screen.findByTestId("stage-remover-mensagem"));
    await waitFor(() => expect(h.salvarConfig).toHaveBeenCalledWith(expect.objectContaining({
      id: "e1", auto_message_template: null, auto_message_delay_hours: 0,
    })));
  });
});

describe("Funil: excluir com o Confirmar", () => {
  it("pergunta, Voltar não exclui, e o confirmar exclui sem aviso", async () => {
    montar();
    abrirMenu(1);
    fireEvent.click(await screen.findByTestId("pipeline-stage-excluir-1"));
    const pergunta = await screen.findByRole("alertdialog", { name: 'Excluir a etapa "Proposta"?' });
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(h.excluirEtapa).not.toHaveBeenCalled();

    abrirMenu(1);
    fireEvent.click(await screen.findByTestId("pipeline-stage-excluir-1"));
    fireEvent.click(await screen.findByTestId("stage-delete-dialog-sim"));
    await waitFor(() => expect(h.excluirEtapa).toHaveBeenCalledWith("e2"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("na falha, avisa e a pergunta fica aberta", async () => {
    h.excluirEtapa.mockRejectedValue(new Error("Esta etapa tem negócios."));
    montar();
    abrirMenu(1);
    fireEvent.click(await screen.findByTestId("pipeline-stage-excluir-1"));
    fireEvent.click(await screen.findByTestId("stage-delete-dialog-sim"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Esta etapa tem negócios."));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("os efeitos aparecem na pergunta", async () => {
    h.uso = { negocios: 0, formularios: 2, perfisDeOrigem: 0, gatilhosDeResposta: 0 };
    montar();
    abrirMenu(1);
    fireEvent.click(await screen.findByTestId("pipeline-stage-excluir-1"));
    expect(await screen.findByTestId("stage-delete-efeito")).toHaveTextContent("2 formulários passam a entregar");
  });

  it("enquanto confere o que depende da etapa, só o Excluir espera: o Voltar já fecha", async () => {
    h.usoCarregando = true;
    h.uso = undefined;
    montar();
    abrirMenu(1);
    fireEvent.click(await screen.findByTestId("pipeline-stage-excluir-1"));
    expect(await screen.findByText("Conferindo o que depende desta etapa…")).toBeInTheDocument();
    expect(screen.getByTestId("stage-delete-dialog-sim")).toBeDisabled();
    expect(screen.getByTestId("stage-delete-dialog-sim")).toHaveAttribute("aria-busy", "true");
    const voltar = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Voltar" });
    expect(voltar).toBeEnabled();
    fireEvent.click(voltar);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(h.excluirEtapa).not.toHaveBeenCalled();
  });

  it("terminou de conferir: a mesma janela muda o texto e a ação, sem trocar de janela", async () => {
    h.usoCarregando = true;
    h.uso = undefined;
    const { rerender } = montar();
    abrirMenu(1);
    fireEvent.click(await screen.findByTestId("pipeline-stage-excluir-1"));
    const janela = await screen.findByRole("alertdialog", { name: 'Excluir a etapa "Proposta"?' });
    expect(janela).toHaveTextContent("Conferindo o que depende desta etapa…");

    // A etapa tem negócio: a janela explica e fica só com o Voltar.
    h.usoCarregando = false;
    h.uso = { negocios: 3, formularios: 0, perfisDeOrigem: 0, gatilhosDeResposta: 0 };
    rerender(<MemoryRouter><FunilSettings /></MemoryRouter>);
    expect(screen.getByRole("alertdialog")).toBe(janela);
    expect(within(janela).getByTestId("stage-delete-bloqueio")).toHaveTextContent("Esta etapa tem 3 negócios");
    expect(within(janela).getAllByRole("button").map((b) => b.textContent)).toEqual(["Voltar"]);
  });

  it("etapa com negócio: só explica e deixa voltar", async () => {
    h.uso = { negocios: 3, formularios: 0, perfisDeOrigem: 0, gatilhosDeResposta: 0 };
    montar();
    abrirMenu(1);
    fireEvent.click(await screen.findByTestId("pipeline-stage-excluir-1"));
    const pergunta = await screen.findByRole("alertdialog");
    expect(within(pergunta).getByTestId("stage-delete-bloqueio")).toHaveTextContent("Esta etapa tem 3 negócios");
    expect(within(pergunta).getAllByRole("button").map((b) => b.textContent)).toEqual(["Voltar"]);
  });
});

describe("Funil: a barra do funil", () => {
  it("a escolha do funil tem o rótulo à vista; as ações do funil moram no Mais ações", async () => {
    h.funis = [{ id: "f2", name: "Parcerias", is_default: false }, { id: "f1", name: "Vendas", is_default: true }];
    montar();
    const escolha = screen.getByLabelText("Funil em edição");
    expect(escolha).toHaveAttribute("data-testid", "funil-select");
    expect(escolha).not.toHaveAttribute("aria-label");
    expect(screen.getByTestId("funil-novo")).toHaveTextContent("Novo funil");
    fireEvent.keyDown(screen.getByTestId("funil-mais-acoes"), { key: "Enter" });
    expect(await screen.findByTestId("funil-tornar-padrao")).toHaveTextContent("Tornar padrão");
    expect(screen.getByTestId("funil-renomear")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("funil-excluir"));
    const pergunta = await screen.findByRole("alertdialog", { name: 'Excluir o funil "Parcerias"?' });
    expect(within(pergunta).getByRole("button", { name: "Voltar" })).toBeInTheDocument();
  });

  it("excluir funil com negócio: avisa e a pergunta fica aberta", async () => {
    h.funis = [{ id: "f2", name: "Parcerias", is_default: false }];
    h.excluirFunil.mockRejectedValue(new Error("Este funil tem negócios."));
    montar();
    fireEvent.keyDown(screen.getByTestId("funil-mais-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByTestId("funil-excluir"));
    fireEvent.click(await screen.findByTestId("funil-delete-dialog-sim"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Este funil tem negócios."));
    expect(h.excluirFunil).toHaveBeenCalledWith("f2");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("o funil padrão não oferece tornar padrão nem excluir", async () => {
    montar();
    expect(screen.getByText("Padrão")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId("funil-mais-acoes"), { key: "Enter" });
    await screen.findByTestId("funil-renomear");
    expect(screen.queryByTestId("funil-tornar-padrao")).toBeNull();
    expect(screen.queryByTestId("funil-excluir")).toBeNull();
  });

  it("Novo funil cria com as etapas copiadas e passa a editar o novo, sem aviso", async () => {
    h.criarFunil.mockResolvedValue("f9");
    montar();
    fireEvent.click(screen.getByTestId("funil-novo"));
    const janela = await screen.findByTestId("funil-form-dialog");
    fireEvent.change(within(janela).getByLabelText("Nome"), { target: { value: "Pós-venda" } });
    expect(within(janela).getByTestId("funil-copiar-etapas")).toHaveAttribute("data-state", "checked");
    fireEvent.click(within(janela).getByTestId("funil-form-salvar"));
    await waitFor(() => expect(h.criarFunil).toHaveBeenCalledWith({
      name: "Pós-venda",
      etapas: [
        { name: "Novo", color: "#0ea5e9", win_probability: 10 },
        { name: "Proposta", color: "#0ea5e9", win_probability: 20 },
        { name: "Fechamento", color: "#0ea5e9", win_probability: 30 },
      ],
    }));
    expect(h.escolher).toHaveBeenCalledWith("f9");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sem funil: o vazio explica, sem Nova etapa", () => {
    h.funis = [];
    montar();
    expect(screen.getByRole("heading", { level: 3, name: "Nenhum funil ainda" })).toBeInTheDocument();
    expect(screen.queryByTestId("pipeline-stage-nova")).toBeNull();
  });

  it("Tornar padrão grava sem aviso de sucesso: o selo mostra", async () => {
    h.funis = [{ id: "f2", name: "Parcerias", is_default: false }, { id: "f1", name: "Vendas", is_default: true }];
    montar();
    fireEvent.keyDown(screen.getByTestId("funil-mais-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByTestId("funil-tornar-padrao"));
    await waitFor(() => expect(h.tornarPadrao).toHaveBeenCalledWith("f2"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("Renomear grava sem aviso de sucesso: a janela fecha e a barra mostra o nome", async () => {
    montar();
    fireEvent.keyDown(screen.getByTestId("funil-mais-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByTestId("funil-renomear"));
    const janela = await screen.findByTestId("funil-form-dialog");
    fireEvent.change(within(janela).getByLabelText("Nome"), { target: { value: "Vendas diretas" } });
    fireEvent.click(within(janela).getByTestId("funil-form-salvar"));
    await waitFor(() => expect(h.renomearFunil).toHaveBeenCalledWith({ id: "f1", name: "Vendas diretas" }));
    await waitFor(() => expect(screen.queryByTestId("funil-form-dialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Excluir funil sem negócio exclui sem aviso de sucesso: o funil sai da barra", async () => {
    h.funis = [{ id: "f2", name: "Parcerias", is_default: false }, { id: "f1", name: "Vendas", is_default: true }];
    montar();
    fireEvent.keyDown(screen.getByTestId("funil-mais-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByTestId("funil-excluir"));
    fireEvent.click(await screen.findByTestId("funil-delete-dialog-sim"));
    await waitFor(() => expect(h.excluirFunil).toHaveBeenCalledWith("f2"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("com o funil padrão, o selo e as ações ficam na linha do gatilho: a escolha tem 240 px fixos", () => {
    const css = lerCss("components/settings/funil/Funil.module.css");
    const regra = bloco(css, ".barra .barraEscolha > [data-campo]");
    expect(regra).toMatch(/flex: none;/);
    expect(regra).toMatch(/width: 240px;/);
    // No celular a escolha não passa da tela.
    expect(regra).toMatch(/max-width: 100%;/);
    montar();
    const campo = screen.getByTestId("funil-toolbar").querySelector("[data-campo]");
    expect(campo?.parentElement?.className).toMatch(/barraEscolha/);
  });
});

describe("Funil: a lista que não carrega", () => {
  it("os funis não vieram: o erro com Tentar de novo, e não o vazio", () => {
    h.erroFunis = new Error("Sem rede");
    montar();
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar os funis");
    expect(erro).toHaveTextContent("Sem rede");
    expect(screen.queryByText("Nenhum funil ainda")).toBeNull();
    expect(screen.queryByTestId("funil-toolbar")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(h.recarregarFunis).toHaveBeenCalledTimes(1);
  });

  it("as etapas não vieram: o erro com Tentar de novo no lugar da lista; a barra fica e a Nova etapa sai", () => {
    h.erroEtapas = new Error("Sem rede");
    montar();
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as etapas");
    expect(screen.queryByText("Nenhuma etapa neste funil")).toBeNull();
    expect(screen.queryByTestId("pipeline-stage-nova")).toBeNull();
    expect(screen.getByTestId("funil-toolbar")).toBeInTheDocument();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(h.recarregarEtapas).toHaveBeenCalledTimes(1);
  });

  it("sem erro, nada de estado de erro na tela", () => {
    montar();
    expect(screen.queryByTestId("error-state")).toBeNull();
  });
});

describe("Funil no celular", () => {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((consulta: string) => ({
      matches: consulta === "(max-width: 899px)",
      media: consulta,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = original;
  });

  it("uma etapa por linha; subir e descer moram no menu", async () => {
    montar();
    const lista = screen.getByRole("list", { name: "Etapas do funil Vendas" });
    expect(within(lista).getAllByTestId("pipeline-stage-row")).toHaveLength(3);
    expect(screen.queryByTestId("pipeline-stage-subir-2")).toBeNull();
    abrirMenu(2);
    fireEvent.click(await screen.findByTestId("pipeline-stage-subir-2"));
    expect(h.reordenar).toHaveBeenCalledWith({ pipelineId: "f1", stageIds: ["e1", "e3", "e2"] }, expect.anything());
    // No toque não há arrastar: a nota aponta o menu.
    expect(within(lista).getAllByTestId("pipeline-stage-row")[0]).not.toHaveAttribute("draggable");
    expect(screen.getByText(/Para mudar, use Subir e Descer no menu da etapa\./)).toBeInTheDocument();
  });
});

describe("resumoDaEtapa", () => {
  it("junta a mensagem, os campos e o gatilho; sem nada, diz que nada é automático", () => {
    expect(atrasoDaMensagem(0)).toBe("na hora");
    expect(atrasoDaMensagem(5)).toBe("5 h depois");
    expect(resumoDaEtapa({ auto_message_template: "Oi", auto_message_delay_hours: 0, required_fields: [{ field: "value" }, { field: "contact" }], move_on_reply: true }))
      .toBe("Mensagem na hora · 2 campos obrigatórios · Recebe o negócio quando o contato responde");
    expect(resumoDaEtapa({ auto_message_template: null, auto_message_delay_hours: 0, required_fields: [], move_on_reply: false })).toBe("Nada automático");
  });
});
