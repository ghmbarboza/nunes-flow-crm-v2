import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { REGRA_REPETIDA, REGRA_REPETIDA_SEM_CANAL, type ScoringRule } from "@/hooks/useLeadScoring";
import { DICA_EVENTO_ANTIGO, ERRO_NOME, ERRO_PONTOS, ERRO_PONTOS_LIMITE, JanelaDaRegra } from "./JanelaDaRegra";

const h = vi.hoisted(() => ({
  salvar: vi.fn(),
  pendente: false,
  canais: ["whatsapp", "instagram"] as string[],
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: h.toast }));
// O Select do Radix não abre no jsdom: um <select> nativo com o mesmo id e testid.
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useActiveChannels", () => ({ useActiveChannels: () => ({ channels: h.canais, isLoading: false }) }));
vi.mock("@/hooks/useLeadScoring", async (original) => ({
  ...(await original<typeof import("@/hooks/useLeadScoring")>()),
  useSaveScoringRule: () => ({ mutateAsync: h.salvar, isPending: h.pendente }),
}));

function regra(parcial: Partial<ScoringRule>): ScoringRule {
  return {
    id: "r0",
    org_id: "o",
    label: "Regra",
    event_type: "message_received",
    channel: null,
    points: 10,
    is_active: true,
    created_at: "2026-11-01T12:00:00Z",
    ...parcial,
  };
}

const MENSAGEM_WHATS = regra({ id: "r1", label: "Mensagem no WhatsApp", event_type: "message_received", channel: "whatsapp" });
const MENSAGEM_INSTA = regra({ id: "r2", label: "Mensagem no Instagram", event_type: "message_received", channel: "instagram" });
const CONVERSA_TODOS = regra({ id: "r3", label: "Conversa nova", event_type: "conversation_started", channel: null });
const IA = regra({ id: "r4", label: "Qualificado", event_type: "ai_qualified", channel: null, points: 20 });
const ANTIGA = regra({ id: "r5", label: "Abriu o e-mail", event_type: "email_opened", channel: "whatsapp", points: 5 });

function montar(props: { regra?: ScoringRule | null; regras?: ScoringRule[] } = {}) {
  const onOpenChange = vi.fn();
  const aoSalvar = vi.fn();
  render(
    <JanelaDaRegra
      open
      onOpenChange={onOpenChange}
      regra={props.regra ?? null}
      regras={props.regras ?? []}
      aoSalvar={aoSalvar}
    />,
  );
  return { onOpenChange, aoSalvar };
}

const nome = () => screen.getByTestId("regra-nome");
const pontos = () => screen.getByTestId("regra-pontos");
const evento = () => screen.getByTestId("regra-evento");
const canal = () => screen.queryByTestId("regra-canal");
const salvarClique = () => fireEvent.click(screen.getByTestId("regra-salvar"));

beforeEach(() => {
  vi.clearAllMocks();
  h.salvar.mockReset().mockResolvedValue(undefined);
  h.pendente = false;
  h.canais = ["whatsapp", "instagram"];
});

describe("JanelaDaRegra: os textos", () => {
  it("nova: título, descrição, campos com rótulo e o botão Criar regra", () => {
    montar();
    const janela = screen.getByTestId("regra-janela");
    expect(within(janela).getByRole("heading", { name: "Nova regra" })).toBeInTheDocument();
    expect(janela).toHaveTextContent("A regra soma ou tira pontos do contato quando o evento acontece.");
    expect(screen.getByLabelText("Nome da regra")).toHaveAttribute("placeholder", "Ex.: Mandou mensagem");
    expect(screen.getByLabelText("Quando")).toBe(evento());
    expect(screen.getByLabelText("Canal")).toBe(canal());
    expect(screen.getByLabelText("Pontos")).toHaveAttribute("type", "number");
    expect(janela).toHaveTextContent("Use um número negativo para tirar pontos.");
    expect(screen.getByTestId("regra-salvar")).toHaveTextContent("Criar regra");
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
    // Sem os nomes antigos da tela.
    expect(janela.textContent).not.toMatch(/Lead Scoring|Score|pts|Rótulo/);
  });

  it("Quando oferece só os 3 eventos que pontuam; Canal tem Todos os canais e os conectados", () => {
    montar();
    expect(within(evento()).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Mensagem recebida",
      "Conversa nova",
      "A IA qualificou o contato",
    ]);
    expect(within(canal()!).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Todos os canais",
      "WhatsApp",
      "Instagram",
    ]);
  });

  it("edição: título Editar regra, os valores da regra e o botão Salvar", () => {
    montar({ regra: MENSAGEM_INSTA, regras: [MENSAGEM_INSTA] });
    expect(screen.getByRole("heading", { name: "Editar regra" })).toBeInTheDocument();
    expect(nome()).toHaveValue("Mensagem no Instagram");
    expect(evento()).toHaveValue("message_received");
    expect(canal()).toHaveValue("instagram");
    expect(pontos()).toHaveValue(10);
    expect(screen.getByTestId("regra-salvar")).toHaveTextContent("Salvar");
  });

  it("o canal gravado que não está mais conectado continua no seletor", () => {
    h.canais = ["whatsapp"];
    montar({ regra: MENSAGEM_INSTA, regras: [MENSAGEM_INSTA] });
    expect(canal()).toHaveValue("instagram");
    expect(within(canal()!).getByRole("option", { name: "Instagram" })).toBeInTheDocument();
  });
});

describe("JanelaDaRegra: os erros no campo", () => {
  it("sem nome: o erro fica no campo do nome e nada é salvo", async () => {
    montar();
    salvarClique();
    expect(await screen.findByText(ERRO_NOME)).toHaveAttribute("id", "regra-nome-erro");
    expect(nome()).toHaveAttribute("aria-invalid", "true");
    expect(h.salvar).not.toHaveBeenCalled();
    // O erro some quando a pessoa digita o nome.
    fireEvent.change(nome(), { target: { value: "Mandou mensagem" } });
    expect(screen.queryByText(ERRO_NOME)).not.toBeInTheDocument();
  });

  it.each([
    ["vazio", ""],
    ["zero", "0"],
    ["com casas decimais", "2.5"],
  ])("pontos %s: o erro fica no campo dos pontos e nada é salvo", async (_caso, valor) => {
    montar();
    fireEvent.change(nome(), { target: { value: "Mandou mensagem" } });
    fireEvent.change(pontos(), { target: { value: valor } });
    salvarClique();
    expect(await screen.findByText(ERRO_PONTOS)).toHaveAttribute("id", "regra-pontos-erro");
    expect(pontos()).toHaveAttribute("aria-invalid", "true");
    expect(h.salvar).not.toHaveBeenCalled();
  });

  it.each([
    ["acima de 1.000", "1001"],
    ["abaixo de -1.000", "-1001"],
    ["gigante", "99999999999999999999"],
  ])("pontos %s: o erro do limite fica no campo e nada é salvo", async (_caso, valor) => {
    montar();
    fireEvent.change(nome(), { target: { value: "Mandou mensagem" } });
    fireEvent.change(pontos(), { target: { value: valor } });
    salvarClique();
    expect(await screen.findByText(ERRO_PONTOS_LIMITE)).toHaveAttribute("id", "regra-pontos-erro");
    expect(ERRO_PONTOS_LIMITE).toBe("Use um número entre -1.000 e 1.000.");
    expect(pontos()).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText(ERRO_PONTOS)).not.toBeInTheDocument();
    expect(h.salvar).not.toHaveBeenCalled();
  });

  it.each([["1000"], ["-1000"]])("pontos no limite (%s) valem", async (valor) => {
    montar();
    fireEvent.change(nome(), { target: { value: "Mandou mensagem" } });
    fireEvent.change(pontos(), { target: { value: valor } });
    salvarClique();
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1));
    expect(h.salvar.mock.calls[0][0]).toMatchObject({ points: Number(valor) });
    expect(screen.queryByText(ERRO_PONTOS_LIMITE)).not.toBeInTheDocument();
  });

  it("pontos negativos valem: a regra tira pontos", async () => {
    const { onOpenChange } = montar();
    fireEvent.change(nome(), { target: { value: "Pediu para sair" } });
    fireEvent.change(pontos(), { target: { value: "-5" } });
    salvarClique();
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1));
    expect(h.salvar.mock.calls[0][0]).toMatchObject({ points: -5 });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

describe("JanelaDaRegra: o evento sem canal", () => {
  it("a IA qualificou: o campo Canal some e a regra grava sem canal", async () => {
    montar();
    fireEvent.change(nome(), { target: { value: "Qualificado" } });
    // Escolhe um canal antes: ao trocar para a IA, ele não pode ir junto.
    fireEvent.change(canal()!, { target: { value: "whatsapp" } });
    fireEvent.change(evento(), { target: { value: "ai_qualified" } });
    expect(canal()).not.toBeInTheDocument();
    expect(screen.queryByText("Canal")).not.toBeInTheDocument();
    salvarClique();
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1));
    expect(h.salvar).toHaveBeenCalledWith({
      id: undefined,
      label: "Qualificado",
      event_type: "ai_qualified",
      points: 10,
      channel: null,
    });
  });

  it("com o canal escolhido, a regra grava o canal; Todos os canais grava null", async () => {
    montar();
    fireEvent.change(nome(), { target: { value: "WhatsApp" } });
    fireEvent.change(canal()!, { target: { value: "whatsapp" } });
    salvarClique();
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1));
    expect(h.salvar.mock.calls[0][0]).toMatchObject({ event_type: "message_received", channel: "whatsapp" });
  });
});

describe("JanelaDaRegra: a regra repetida", () => {
  it("nova, com canal: o erro vai no Canal, não salva e não fecha; some ao trocar o canal", async () => {
    const { onOpenChange } = montar({ regras: [MENSAGEM_WHATS] });
    fireEvent.change(nome(), { target: { value: "Outra" } });
    fireEvent.change(canal()!, { target: { value: "whatsapp" } });
    salvarClique();
    expect(await screen.findByText(REGRA_REPETIDA)).toHaveAttribute("id", "regra-canal-erro");
    expect(screen.queryByText(REGRA_REPETIDA_SEM_CANAL)).not.toBeInTheDocument();
    expect(h.salvar).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.change(canal()!, { target: { value: "instagram" } });
    expect(screen.queryByText(REGRA_REPETIDA)).not.toBeInTheDocument();
  });

  it("nova, com Todos os canais repetindo outra de todos os canais: o erro vai no Canal", async () => {
    montar({ regras: [CONVERSA_TODOS] });
    fireEvent.change(nome(), { target: { value: "Outra" } });
    fireEvent.change(evento(), { target: { value: "conversation_started" } });
    salvarClique();
    expect(await screen.findByText(REGRA_REPETIDA)).toHaveAttribute("id", "regra-canal-erro");
    expect(h.salvar).not.toHaveBeenCalled();
  });

  it("nova, sem canal (a IA): o erro vai no Quando, não salva; some ao trocar o evento", async () => {
    const { onOpenChange } = montar({ regras: [IA] });
    fireEvent.change(nome(), { target: { value: "Outra da IA" } });
    fireEvent.change(evento(), { target: { value: "ai_qualified" } });
    salvarClique();
    expect(await screen.findByText(REGRA_REPETIDA_SEM_CANAL)).toHaveAttribute("id", "regra-evento-erro");
    expect(h.salvar).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.change(evento(), { target: { value: "message_received" } });
    expect(screen.queryByText(REGRA_REPETIDA_SEM_CANAL)).not.toBeInTheDocument();
  });

  it("editada, com canal: trocar para o canal de outra regra mostra o erro no Canal e não salva", async () => {
    montar({ regra: MENSAGEM_INSTA, regras: [MENSAGEM_WHATS, MENSAGEM_INSTA] });
    fireEvent.change(canal()!, { target: { value: "whatsapp" } });
    salvarClique();
    expect(await screen.findByText(REGRA_REPETIDA)).toHaveAttribute("id", "regra-canal-erro");
    expect(h.salvar).not.toHaveBeenCalled();
  });

  it("editada, sem canal: trocar para a IA quando já há regra da IA mostra o erro no Quando", async () => {
    montar({ regra: CONVERSA_TODOS, regras: [CONVERSA_TODOS, IA] });
    fireEvent.change(evento(), { target: { value: "ai_qualified" } });
    salvarClique();
    expect(await screen.findByText(REGRA_REPETIDA_SEM_CANAL)).toHaveAttribute("id", "regra-evento-erro");
    expect(h.salvar).not.toHaveBeenCalled();
  });

  it("editada sem mudar evento e canal: a própria regra não conta como repetida", async () => {
    const { onOpenChange, aoSalvar } = montar({ regra: MENSAGEM_INSTA, regras: [MENSAGEM_WHATS, MENSAGEM_INSTA] });
    fireEvent.change(nome(), { target: { value: "Instagram" } });
    salvarClique();
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1));
    expect(h.salvar).toHaveBeenCalledWith({
      id: "r2",
      label: "Instagram",
      event_type: "message_received",
      points: 10,
      channel: "instagram",
    });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(aoSalvar).toHaveBeenCalledWith({ id: "r2", event_type: "message_received", channel: "instagram" });
  });
});

describe("JanelaDaRegra: a regra antiga", () => {
  it("o evento que não pontua aparece desabilitado, com a dica; salvar sem trocar mantém o evento", async () => {
    montar({ regra: ANTIGA, regras: [ANTIGA] });
    expect(evento()).toHaveValue("email_opened");
    expect(within(evento()).getByRole("option", { name: "E-mail aberto, ainda não pontua" })).toBeInTheDocument();
    expect(screen.getByText(DICA_EVENTO_ANTIGO)).toHaveAttribute("id", "regra-evento-dica");
    salvarClique();
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1));
    expect(h.salvar.mock.calls[0][0]).toMatchObject({ id: "r5", event_type: "email_opened", channel: "whatsapp", points: 5 });
  });

  it("trocar para um evento que pontua e salvar manda o evento novo", async () => {
    const { aoSalvar } = montar({ regra: ANTIGA, regras: [ANTIGA] });
    fireEvent.change(evento(), { target: { value: "conversation_started" } });
    salvarClique();
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1));
    expect(h.salvar).toHaveBeenCalledWith({
      id: "r5",
      label: "Abriu o e-mail",
      event_type: "conversation_started",
      points: 5,
      channel: "whatsapp",
    });
    expect(aoSalvar).toHaveBeenCalledWith({ id: "r5", event_type: "conversation_started", channel: "whatsapp" });
  });

  it("trocar para um evento que pontua tira a dica", () => {
    montar({ regra: ANTIGA, regras: [ANTIGA] });
    fireEvent.change(evento(), { target: { value: "conversation_started" } });
    expect(screen.queryByText(DICA_EVENTO_ANTIGO)).not.toBeInTheDocument();
  });

  it("a regra nova não oferece evento antigo nem mostra a dica", () => {
    montar();
    expect(within(evento()).queryByRole("option", { name: /ainda não pontua/ })).not.toBeInTheDocument();
    expect(screen.queryByText(DICA_EVENTO_ANTIGO)).not.toBeInTheDocument();
  });
});

describe("JanelaDaRegra: salvar", () => {
  it("deu certo: fecha, entrega a regra salva e não avisa (a linha aparece na lista)", async () => {
    const { onOpenChange, aoSalvar } = montar();
    fireEvent.change(nome(), { target: { value: "Mandou mensagem" } });
    salvarClique();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(aoSalvar).toHaveBeenCalledWith({ id: undefined, event_type: "message_received", channel: null });
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it("o banco recusou (inclusive a repetida): avisa e a janela fica aberta com o que foi digitado", async () => {
    h.salvar.mockRejectedValue(new Error(REGRA_REPETIDA));
    const { onOpenChange, aoSalvar } = montar();
    fireEvent.change(nome(), { target: { value: "Mandou mensagem" } });
    fireEvent.change(pontos(), { target: { value: "15" } });
    salvarClique();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(REGRA_REPETIDA));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(aoSalvar).not.toHaveBeenCalled();
    expect(nome()).toHaveValue("Mandou mensagem");
    expect(pontos()).toHaveValue(15);
  });

  it("Cancelar fecha sem salvar", () => {
    const { onOpenChange } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(h.salvar).not.toHaveBeenCalled();
  });

  it("com o salvar em curso, o Enter não manda de novo", () => {
    h.pendente = true;
    montar();
    fireEvent.change(nome(), { target: { value: "Mandou mensagem" } });
    fireEvent.submit(nome().closest("form")!);
    expect(h.salvar).not.toHaveBeenCalled();
  });
});
