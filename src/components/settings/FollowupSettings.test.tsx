import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatDateTime, quandoComHora } from "@/lib/format";

/**
 * Follow-up de WhatsApp: as etapas na Tabela, cada uma na janela dela (a mensagem no campo
 * do kit, com as variáveis); "Remover etapa" pede confirmação (INT-18); o que é gravado é o
 * de antes; "Notificar atendente" (INT-26); a falha ao ler a configuração ou as etapas
 * mostra o erro, sem o formulário; as conversas com a data das listas.
 */
type Etapa = Record<string, unknown> & { id: string };
const CONFIG = { is_active: true, max_attempts: 3, on_limit_reached: "notify_agent" };
const banco = vi.hoisted(() => ({
  steps: [] as Etapa[] | undefined,
  erroDasEtapas: null as unknown,
  lerEtapas: vi.fn(),
  execucoes: [] as unknown[],
  salvarEtapa: vi.fn(),
  removerEtapa: vi.fn(),
  salvarConfig: vi.fn(),
  // Estável como o dado do react-query: um objeto novo a cada render regravaria o formulário sem parar.
  config: undefined as Record<string, unknown> | null | undefined,
  erroDaConfig: null as unknown,
  lerConfig: vi.fn(),
}));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useFollowup", async (original) => ({
  ...(await original<typeof import("@/hooks/useFollowup")>()),
  useFollowupConfig: () => ({ data: banco.config, isLoading: false, error: banco.erroDaConfig, refetch: banco.lerConfig }),
  useFollowupSteps: () => ({ data: banco.steps, isLoading: false, error: banco.erroDasEtapas, refetch: banco.lerEtapas }),
  useSaveFollowupStep: () => ({ mutateAsync: banco.salvarEtapa, isPending: false }),
  useDeleteFollowupStep: () => ({ mutateAsync: banco.removerEtapa, isPending: false }),
  useUploadFollowupMedia: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpsertFollowupConfig: () => ({ mutateAsync: banco.salvarConfig, isPending: false }),
  useFollowupExecutions: () => ({ data: banco.execucoes, isLoading: false, error: null, refetch: vi.fn() }),
}));

import FollowupSettings from "./FollowupSettings";

const etapa = (id: string, order: number, message_template: string, extra: Record<string, unknown> = {}): Etapa => ({
  id, order, message_template, delay_hours: 24,
  media_type: null, media_path: null, media_url: null, media_filename: null,
  ...extra,
});

function abrir() {
  return render(
    <MemoryRouter>
      <FollowupSettings />
    </MemoryRouter>,
  );
}

async function escolherNoMenu(rotuloDoMenu: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: rotuloDoMenu }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

// A Tabela vira lista abaixo de 900 px: o celular é a consulta que casa.
const matchMediaOriginal = window.matchMedia;
function noCelular() {
  window.matchMedia = ((query: string) => ({
    matches: query === "(max-width: 899px)",
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

beforeEach(() => {
  banco.steps = [etapa("e-1", 0, "Oi {{nome}}, ainda posso ajudar?"), etapa("e-2", 1, "", { delay_hours: 48 })];
  banco.erroDasEtapas = null;
  banco.lerEtapas = vi.fn();
  banco.execucoes = [];
  banco.salvarEtapa.mockReset().mockResolvedValue(undefined);
  banco.removerEtapa.mockReset();
  banco.salvarConfig.mockReset().mockResolvedValue(undefined);
  banco.config = CONFIG;
  banco.erroDaConfig = null;
  banco.lerConfig = vi.fn();
  avisos.success.mockReset();
  avisos.error.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  window.matchMedia = matchMediaOriginal;
});

describe("Follow-up: as etapas na lista", () => {
  it("a Tabela com a ordem, quando sai e a mensagem; a etapa sem mensagem avisa", () => {
    abrir();
    expect(screen.getByRole("heading", { level: 2, name: "Etapas do follow-up" })).toBeInTheDocument();
    const linhas = within(screen.getByRole("table", { name: "Etapas do follow-up" })).getAllByTestId("followup-etapa");
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toHaveTextContent("1ª");
    expect(linhas[0]).toHaveTextContent("Após 24 horas");
    expect(linhas[1]).toHaveTextContent("Após 48 horas");
    expect(linhas[1]).toHaveTextContent("Sem mensagem ainda");
    expect(screen.getByRole("button", { name: "Ações da 2ª etapa" })).toBeInTheDocument();
  });

  it("editar na janela grava o mesmo de antes e destaca a linha, sem aviso de sucesso", async () => {
    abrir();
    await escolherNoMenu("Ações da 1ª etapa", "Editar");
    const janela = await screen.findByTestId("followup-etapa-dialog");
    fireEvent.change(within(janela).getByLabelText("Enviar após (horas)"), { target: { value: "12" } });
    fireEvent.change(within(janela).getByTestId("followup-template-e-1"), { target: { value: " Olá de novo " } });
    await act(async () => {
      fireEvent.click(within(janela).getByRole("button", { name: "Salvar etapa" }));
    });
    expect(banco.salvarEtapa).toHaveBeenCalledWith({
      id: "e-1", delay_hours: 12, message_template: "Olá de novo", order: 0,
      media_type: null, media_path: null, media_url: null, media_filename: null,
    });
    expect(avisos.success).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId("followup-etapa-dialog")).not.toBeInTheDocument());
    expect(screen.getAllByTestId("followup-etapa")[0].className).toMatch(/linhaDestaque/);
  });

  it("anexo sem arquivo nem link: o erro no campo do link e nada gravado", async () => {
    abrir();
    await escolherNoMenu("Ações da 1ª etapa", "Editar");
    const janela = await screen.findByTestId("followup-etapa-dialog");
    fireEvent.change(within(janela).getByLabelText("Anexo"), { target: { value: "image" } });
    await act(async () => {
      fireEvent.click(within(janela).getByRole("button", { name: "Salvar etapa" }));
    });
    expect(banco.salvarEtapa).not.toHaveBeenCalled();
    expect(within(janela).getByLabelText("Ou o link do arquivo")).toHaveAttribute("aria-invalid", "true");
    expect(janela).toHaveTextContent("Escolha um arquivo ou informe o link do anexo.");
  });

  it("a mensagem da etapa é o campo do kit com as variáveis: a variável entra e é gravada", async () => {
    abrir();
    await escolherNoMenu("Ações da 2ª etapa", "Editar");
    const janela = await screen.findByTestId("followup-etapa-dialog");
    const campo = within(janela).getByLabelText("Mensagem") as HTMLTextAreaElement;
    expect(campo).toBe(within(janela).getByTestId("followup-template-e-2"));
    expect(campo.closest("[data-campo]")).not.toBeNull();
    fireEvent.change(campo, { target: { value: "Oi , tudo bem?" } });
    campo.setSelectionRange(3, 3);
    fireEvent.click(within(janela).getByTestId("var-nome"));
    expect(within(janela).getByTestId("followup-template-e-2-previa")).toHaveTextContent("Oi Maria, tudo bem?");
    await act(async () => {
      fireEvent.click(within(janela).getByRole("button", { name: "Salvar etapa" }));
    });
    expect(banco.salvarEtapa).toHaveBeenCalledWith(
      expect.objectContaining({ id: "e-2", message_template: "Oi {{nome}}, tudo bem?", delay_hours: 48, order: 1 }),
    );
  });

  it("Nova etapa grava como antes e abre a janela da etapa nova", async () => {
    banco.salvarEtapa.mockImplementation(async () => {
      banco.steps = [...(banco.steps ?? []), etapa("e-3", 2, "")];
    });
    abrir();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Nova etapa" }));
    });
    expect(banco.salvarEtapa).toHaveBeenCalledWith({ delay_hours: 24, message_template: "", order: 2 });
    const janela = await screen.findByTestId("followup-etapa-dialog");
    expect(within(janela).getByRole("heading", { name: "3ª etapa do follow-up" })).toBeInTheDocument();
    expect(within(janela).getByTestId("followup-template-e-3")).toBeInTheDocument();
  });
});

describe("Follow-up: remover etapa pede confirmação (INT-18)", () => {
  it("Voltar não remove; Remover etapa remove, sem aviso de sucesso", async () => {
    banco.removerEtapa.mockResolvedValue(undefined);
    abrir();
    await escolherNoMenu("Ações da 1ª etapa", "Remover etapa");
    const pergunta = await screen.findByTestId("followup-remover-confirmar");
    expect(pergunta).toHaveTextContent("Remover esta etapa?");
    expect(pergunta).toHaveTextContent("A 1ª mensagem deixa de sair");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    expect(banco.removerEtapa).not.toHaveBeenCalled();

    await escolherNoMenu("Ações da 1ª etapa", "Remover etapa");
    await act(async () => {
      fireEvent.click(await screen.findByTestId("followup-remover-confirmar-sim"));
    });
    expect(banco.removerEtapa).toHaveBeenCalledWith("e-1");
    await waitFor(() => expect(screen.queryByTestId("followup-remover-confirmar")).not.toBeInTheDocument());
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("a falha ao remover avisa e a pergunta fica aberta", async () => {
    banco.removerEtapa.mockRejectedValue(new Error("Sem conexão."));
    abrir();
    await escolherNoMenu("Ações da 2ª etapa", "Remover etapa");
    await act(async () => {
      fireEvent.click(await screen.findByTestId("followup-remover-confirmar-sim"));
    });
    expect(avisos.error).toHaveBeenCalledWith("Sem conexão.");
    expect(screen.getByTestId("followup-remover-confirmar")).toBeInTheDocument();
  });
});

describe("Follow-up: a configuração e os textos", () => {
  it("'Ao atingir o limite' diz 'Notificar atendente', sem 'agente', e grava o mesmo valor", async () => {
    abrir();
    const escolha = screen.getByLabelText("Ao atingir o limite") as HTMLSelectElement;
    const nomes = Array.from(escolha.options).map((o) => o.textContent);
    expect(nomes).toContain("Notificar atendente");
    expect(nomes.join(" ")).not.toMatch(/agente/i);
    await act(async () => {
      fireEvent.change(escolha, { target: { value: "both" } });
    });
    expect(banco.salvarConfig).toHaveBeenCalledWith({ is_active: true, max_attempts: 3, on_limit_reached: "both" });
  });

  it("o interruptor tem o nome à vista e grava na hora", async () => {
    abrir();
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: "Ativar o follow-up automático" }));
    });
    expect(banco.salvarConfig).toHaveBeenCalledWith({ is_active: false, max_attempts: 3, on_limit_reached: "notify_agent" });
  });

  it("as conversas no follow-up na Tabela, sem travessão na tela toda", () => {
    banco.execucoes = [{
      id: "x-1", status: "completed", step_order: 0, attempts: 2, next_attempt_at: null,
      conversation: { phone_number: "5511999990000", channel_contact_name: null, contact: { first_name: "Ana", last_name: "Souza" } },
    }];
    const { container } = abrir();
    const tabela = screen.getByRole("table", { name: "Conversas no follow-up" });
    expect(tabela).toHaveTextContent("Ana Souza");
    expect(tabela).toHaveTextContent("Concluída");
    expect(tabela).toHaveTextContent("Nenhuma");
    expect(container.textContent).not.toMatch(/[—–]/);
  });
});

describe("Follow-up: a falha ao ler", () => {
  it("a configuração: o Aviso de erro com o tentar de novo, e o formulário não aparece (não grava o padrão)", () => {
    banco.config = undefined;
    banco.erroDaConfig = new Error("Sem conexão.");
    abrir();
    const cartao = screen.getByTestId("followup-config");
    const erro = within(cartao).getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar a configuração do follow-up");
    expect(erro).toHaveTextContent("Sem conexão.");
    expect(screen.queryByRole("switch", { name: "Ativar o follow-up automático" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Número máximo de tentativas")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Ao atingir o limite")).not.toBeInTheDocument();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(banco.lerConfig).toHaveBeenCalled();
    expect(banco.salvarConfig).not.toHaveBeenCalled();
  });

  it("sem configuração ainda (nenhuma linha), o formulário aparece com o padrão: não é erro", () => {
    banco.config = null;
    abrir();
    expect(screen.queryByTestId("error-state")).not.toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Ativar o follow-up automático" })).not.toBeChecked();
  });

  it("as etapas: o Aviso de erro com o tentar de novo, e não 'Nenhuma etapa ainda' nem a 'Nova etapa'", () => {
    banco.steps = undefined;
    banco.erroDasEtapas = new Error("Sem conexão.");
    abrir();
    const secao = screen.getByTestId("followup-etapas");
    const erro = within(secao).getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as etapas");
    expect(screen.queryByRole("heading", { name: "Nenhuma etapa ainda" })).not.toBeInTheDocument();
    // A etapa nova nasceria com a ordem 0, por cima da primeira.
    expect(screen.queryByTestId("followup-nova-etapa")).not.toBeInTheDocument();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(banco.lerEtapas).toHaveBeenCalled();
  });
});

describe("Follow-up: as conversas, com a data das listas", () => {
  const PROXIMA = "2026-03-05T17:30:00Z";
  const pendente = {
    id: "x-2", status: "pending", step_order: 1, attempts: 1, next_attempt_at: PROXIMA,
    conversation: { phone_number: "5511999990001", channel_contact_name: null, contact: { first_name: "Marina", last_name: "Albuquerque" } },
  };
  const concluida = {
    id: "x-3", status: "completed", step_order: 3, attempts: 3, next_attempt_at: null,
    conversation: { phone_number: "5511999990002", channel_contact_name: null, contact: { first_name: "Ana", last_name: "Ferreira" } },
  };

  it("a próxima tentativa no dia de Brasília, curta, e não a data longa de antes", () => {
    banco.execucoes = [pendente];
    abrir();
    const linha = within(screen.getByRole("table", { name: "Conversas no follow-up" })).getAllByRole("row")[1];
    const celula = linha.querySelector("td[data-coluna='proxima']");
    expect(celula).toHaveTextContent(quandoComHora(PROXIMA));
    expect(celula?.textContent).not.toBe(formatDateTime(PROXIMA));
  });

  it("no celular, a próxima tentativa vem antes da etapa e das tentativas; sem ela, só a etapa e as tentativas", () => {
    noCelular();
    banco.execucoes = [pendente, concluida];
    abrir();
    const [primeira, segunda] = within(screen.getByRole("list", { name: "Conversas no follow-up" })).getAllByRole("listitem");
    expect(primeira).toHaveTextContent(`Próxima: ${quandoComHora(PROXIMA)} · 2ª etapa · 1 tentativa`);
    expect(segunda).toHaveTextContent("4ª etapa · 3 tentativas");
    expect(segunda).not.toHaveTextContent(/próxima/i);
    expect(segunda).toHaveTextContent("Concluída");
  });
});
