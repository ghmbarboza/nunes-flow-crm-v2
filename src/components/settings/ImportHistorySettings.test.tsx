import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ImportHistorySettings from "./ImportHistorySettings";
import { TEXTO_CONVERSAS } from "./importacao/textos";
import { dataCurta, quandoComHora } from "@/lib/format";
import { bloco, lerCss } from "@/test/css";

const { h, toast } = vi.hoisted(() => ({
  h: {
    imports: [] as unknown[] | undefined,
    isLoading: false,
    erro: null as Error | null,
    recarregar: vi.fn(),
    importar: vi.fn(),
    isPending: false,
  },
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useConversationImport", () => ({
  useConversationImports: () => ({ data: h.imports, isLoading: h.isLoading, error: h.erro, refetch: h.recarregar }),
  useRunConversationImport: () => ({ mutateAsync: h.importar, isPending: h.isPending }),
}));

const original = window.matchMedia;
function celular() {
  window.matchMedia = ((consulta: string) => ({
    matches: consulta === "(max-width: 899px)", media: consulta, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
afterEach(() => {
  window.matchMedia = original;
});

// Uma importação com arquivo e outra sem: a origem aparece uma vez em cada uma.
const COM_ARQUIVO = {
  id: "c1", file_name: "chatwoot.csv", source_platform: "chatwoot", status: "completed", total_conversations: 3, total_messages: 1,
  error_msg: null, started_at: "2026-11-20T12:00:00Z",
};
const SEM_ARQUIVO = {
  id: "c2", file_name: null, source_platform: "zendesk", status: "failed", total_conversations: 0, total_messages: 0,
  error_msg: "Telefone inválido", started_at: "2026-11-21T12:00:00Z",
};
const vezes = (texto: string | null, trecho: string) => (texto ?? "").split(trecho).length - 1;

const CSV = ["Telefone;Data;Direcao;Mensagem;Nome", "5511999998888;2026-07-01 09:00;recebida;Oi;Maria", "5511999998888;2026-07-01 09:05;enviada;Olá!;Maria"].join("\n");

function arquivo(nome: string, texto: string) {
  const f = new File([texto], nome, { type: "text/csv" });
  Object.defineProperty(f, "text", { value: () => Promise.resolve(texto) });
  return f;
}

const TRAVESSAO = /[—–]/;

async function ateAsColunas() {
  render(<ImportHistorySettings />);
  fireEvent.click(screen.getByTestId("import-history-abrir"));
  fireEvent.click(await screen.findByTestId("import-next"));
  fireEvent.change(screen.getByTestId("import-file"), { target: { files: [arquivo("chatwoot.csv", CSV)] } });
  await screen.findByTestId("import-history-arquivo");
}

beforeEach(() => {
  vi.clearAllMocks();
  h.imports = [];
  h.isLoading = false;
  h.erro = null;
  h.isPending = false;
  h.importar.mockResolvedValue({ imported: 1, messages: 2 });
});

describe("Importação › Conversas", () => {
  it("no celular, a linha diz a situação, a conta com o ponto do milhar e o dia curto de Brasília; o arquivo vai embaixo", () => {
    celular();
    // 2h em UTC é 23h da véspera em Brasília.
    const QUANDO = "2026-10-31T02:00:00Z";
    h.imports = [
      { id: "c1", file_name: "chatwoot.csv", source_platform: "chatwoot", status: "completed", total_conversations: 214, total_messages: 3870, error_msg: null, started_at: QUANDO },
    ];
    render(<ImportHistorySettings />);
    expect(dataCurta(QUANDO)).toMatch(/^30 de out\./);
    const linha = screen.getByTestId("import-history-linha");
    expect(within(linha).getByText(`Concluída · 214 conversas, 3.870 mensagens · ${dataCurta(QUANDO)}`)).toBeInTheDocument();
    // O arquivo numa linha própria: a de cima corta com reticências, e ele não some.
    const arquivo = within(linha).getByText("chatwoot.csv");
    expect(arquivo.className).toMatch(/detalheArquivo/);
  });

  it("no computador, a coluna Quando tem o dia e a hora de Brasília", () => {
    const QUANDO = "2026-10-31T02:00:00Z";
    h.imports = [{ ...COM_ARQUIVO, started_at: QUANDO }];
    render(<ImportHistorySettings />);
    const celula = within(screen.getByTestId("import-history-linha")).getAllByRole("cell")[3];
    expect(celula).toHaveTextContent(quandoComHora(QUANDO));
    expect(celula.textContent).toMatch(/^30 de out\..*, 23:00$/);
  });

  it("no computador, a origem aparece uma vez: sem arquivo é o nome da linha; com arquivo, vem embaixo dele", () => {
    h.imports = [COM_ARQUIVO, SEM_ARQUIVO];
    render(<ImportHistorySettings />);
    const [com, sem] = screen.getAllByTestId("import-history-linha");
    expect(vezes(com.textContent, "chatwoot.csv")).toBe(1);
    expect(vezes(com.textContent, "Chatwoot")).toBe(1);
    expect(vezes(sem.textContent, "Zendesk")).toBe(1);
  });

  it("no celular, a origem aparece uma vez, com arquivo e sem: ela é o nome, e o arquivo vem embaixo", () => {
    celular();
    h.imports = [COM_ARQUIVO, SEM_ARQUIVO];
    render(<ImportHistorySettings />);
    const [com, sem] = within(screen.getByRole("list", { name: "Conversas importadas" })).getAllByTestId("import-history-linha");
    expect(vezes(com.textContent, "Chatwoot")).toBe(1);
    expect(vezes(com.textContent, "chatwoot.csv")).toBe(1);
    // O nome é a origem; o arquivo fecha o item, numa linha própria.
    expect(within(com).getByText("Chatwoot")).toBeInTheDocument();
    expect(com.textContent).toMatch(/chatwoot\.csv$/);
    expect(vezes(sem.textContent, "Zendesk")).toBe(1);
    expect(sem).toHaveTextContent("Falhou · Telefone inválido");
  });

  it("a lista que não carrega mostra o erro com Tentar de novo, e não o vazio; importar segue à mão", () => {
    h.imports = undefined;
    h.erro = new Error("Sem rede");
    render(<ImportHistorySettings />);
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as conversas importadas");
    expect(screen.queryByText("Nenhuma conversa importada ainda")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(h.recarregar).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("import-history-abrir")).toBeEnabled();
  });

  it("o botão é Importar conversas, e o texto não tem travessão nem inglês", () => {
    render(<ImportHistorySettings />);
    expect(screen.getByTestId("import-history-abrir")).toHaveTextContent("Importar conversas");
    expect(screen.queryByText("Importar histórico")).toBeNull();
    expect(screen.getByText(TEXTO_CONVERSAS)).toBeInTheDocument();
    const secao = screen.getByTestId("import-conversas");
    expect(secao.textContent).not.toMatch(TRAVESSAO);
    expect(secao.textContent).not.toMatch(/inbox/i);
    expect(screen.getByRole("heading", { level: 2, name: "Conversas de outro atendimento" })).toBeInTheDocument();
  });

  it("sem importação, o vazio; com importações, a tabela com a situação e o que entrou", () => {
    const { unmount } = render(<ImportHistorySettings />);
    expect(screen.getByText("Nenhuma conversa importada ainda")).toBeInTheDocument();
    unmount();
    h.imports = [
      { id: "c1", file_name: "chatwoot.csv", source_platform: "chatwoot", status: "completed", total_conversations: 3, total_messages: 1, error_msg: null, started_at: "2026-11-20T12:00:00Z" },
      { id: "c2", file_name: null, source_platform: "zendesk", status: "failed", total_conversations: 0, total_messages: 0, error_msg: "Telefone inválido", started_at: "2026-11-21T12:00:00Z" },
    ];
    render(<ImportHistorySettings />);
    const linhas = screen.getAllByTestId("import-history-linha");
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toHaveTextContent("chatwoot.csv");
    expect(linhas[0]).toHaveTextContent("Concluída");
    expect(linhas[0]).toHaveTextContent("3 conversas, 1 mensagem");
    expect(linhas[1]).toHaveTextContent("Zendesk");
    expect(linhas[1]).toHaveTextContent("Falhou");
    expect(linhas[1]).toHaveTextContent("Telefone inválido");
  });

  it("a janela: as colunas vêm reconhecidas, cada escolha com o rótulo do kit, e importa o que foi lido", async () => {
    await ateAsColunas();
    const janela = screen.getByTestId("import-history-dialog");
    expect(janela).toHaveTextContent("Importar conversas · passo 2 de 3");
    expect(janela.textContent).not.toMatch(TRAVESSAO);
    // O nome de cada escolha vem do rótulo à vista (CampoDeEscolha), sem aria-label.
    expect((screen.getByLabelText("Telefone") as HTMLSelectElement).value).toBe("0");
    expect((screen.getByLabelText("Data e hora") as HTMLSelectElement).value).toBe("1");
    expect((screen.getByLabelText("Direção (recebida ou enviada)") as HTMLSelectElement).value).toBe("2");
    expect((screen.getByLabelText("Mensagem") as HTMLSelectElement).value).toBe("3");
    expect(screen.getByLabelText("Telefone")).not.toHaveAttribute("aria-label");
    expect(within(screen.getByLabelText("Telefone")).getByRole("option", { name: "Não usar" })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("import-next"));
    const revisao = await screen.findByTestId("import-history-revisao");
    // Cada par da lista de definições: o termo (dt) antes do valor (dd).
    const pares = Array.from(revisao.children).map((par) => Array.from(par.children).map((el) => `${el.tagName}:${el.textContent}`));
    expect(pares).toEqual([
      ["DT:conversas", "DD:1"],
      ["DT:mensagens", "DD:2"],
      ["DT:linhas ignoradas", "DD:0"],
    ]);
    expect(screen.getByTestId("import-confirm")).toHaveTextContent("Importar 1 conversa");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await waitFor(() => expect(h.importar).toHaveBeenCalledTimes(1));
    expect(h.importar.mock.calls[0][0]).toMatchObject({ sourcePlatform: "flowcrm_csv", fileName: "chatwoot.csv", totalMessages: 2 });
    // A janela fecha e a importação aparece na lista: sem aviso de sucesso.
    await waitFor(() => expect(screen.queryByTestId("import-history-dialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("no celular, a linha de cima corta com reticências e o arquivo quebra onde precisar", () => {
    const css = lerCss("components/settings/importacao/Importacao.module.css");
    expect(bloco(css, ".detalheLinha")).toMatch(/text-overflow: ellipsis;/);
    const arquivo = bloco(css, ".detalheArquivo");
    expect(arquivo).toMatch(/white-space: normal;/);
    expect(arquivo).toMatch(/overflow-wrap: anywhere;/);
  });

  it("na revisão, o número fica em cima do termo pelo CSS (no HTML o termo vem antes)", () => {
    const css = lerCss("components/settings/importacao/Importacao.module.css");
    expect(bloco(css, ".numero dd")).toMatch(/grid-row: 1;/);
    expect(bloco(css, ".numero dt")).toMatch(/grid-row: 2;/);
  });

  it("sem uma coluna obrigatória, Revisar fica desligado e a tela diz o que falta", async () => {
    await ateAsColunas();
    expect(screen.queryByTestId("import-history-falta")).toBeNull();
    fireEvent.change(screen.getByLabelText("Telefone"), { target: { value: "-1" } });
    expect(screen.getByTestId("import-next")).toBeDisabled();
    expect(screen.getByTestId("import-history-falta")).toHaveTextContent("Telefone, data e hora, direção e mensagem são obrigatórios.");
  });

  it("a importação que falha avisa e a janela fica aberta", async () => {
    h.importar.mockRejectedValue(new Error("sem rede"));
    await ateAsColunas();
    fireEvent.click(screen.getByTestId("import-next"));
    fireEvent.click(await screen.findByTestId("import-confirm"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Falha na importação: sem rede"));
    expect(screen.getByTestId("import-history-dialog")).toBeInTheDocument();
  });

  it("o primeiro passo: a origem escolhida vai para a importação", async () => {
    render(<ImportHistorySettings />);
    fireEvent.click(screen.getByTestId("import-history-abrir"));
    const janela = await screen.findByTestId("import-history-dialog");
    expect(janela).toHaveTextContent("Importar conversas · passo 1 de 3");
    expect(janela.textContent).not.toMatch(TRAVESSAO);
    expect(screen.getByRole("group", { name: "De onde vêm as conversas?" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("import-source-chatwoot"));
    fireEvent.click(screen.getByTestId("import-next"));
    fireEvent.change(screen.getByTestId("import-file"), { target: { files: [arquivo("c.csv", CSV)] } });
    await screen.findByTestId("import-history-arquivo");
    fireEvent.click(screen.getByTestId("import-next"));
    fireEvent.click(await screen.findByTestId("import-confirm"));
    await waitFor(() => expect(h.importar).toHaveBeenCalledWith(expect.objectContaining({ sourcePlatform: "chatwoot" })));
  });
});
