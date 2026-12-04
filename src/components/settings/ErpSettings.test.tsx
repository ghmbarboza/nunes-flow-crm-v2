// SEG-5 e INT-2 na tela do ERP: a credencial salva aparece como salva, nunca
// volta para o campo, e só vai no salvar quando a pessoa digita uma nova. A URL
// de saída só aceita https. INT-18: trocar o token pergunta antes. INT-26: os
// textos em português, sem travessão e sem emoji.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { quandoComHora } from "@/lib/format";
import { bloco, lerCss } from "@/test/css";
import ErpSettings from "./ErpSettings";
import { CONFIRMAR_TOKEN, ERRO_URL_HTTP, SUCESSO_TESTE } from "./erp/textos";

const estado = vi.hoisted(() => ({
  config: null as Record<string, unknown> | null | undefined,
  logs: [] as Record<string, unknown>[] | undefined,
  erroConfig: false,
  erroLogs: false,
  releConfig: vi.fn(),
  releLogs: vi.fn(),
  salvar: vi.fn(),
  regenerar: vi.fn(),
  testar: vi.fn(),
  erro: vi.fn(),
  sucesso: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: estado.sucesso, error: estado.erro } }));
// O Select do Radix não abre no jsdom: o <select> de teste lista as opções.
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useErpIntegration", async (original) => {
  const real = await original<typeof import("@/hooks/useErpIntegration")>();
  return {
    ...real,
    useErpConfig: () => ({ data: estado.config, isLoading: false, isError: estado.erroConfig, isFetching: false, refetch: estado.releConfig }),
    useErpLogs: () => ({ data: estado.logs, isLoading: false, isError: estado.erroLogs, isFetching: false, refetch: estado.releLogs }),
    useSaveErpConfig: () => ({ mutateAsync: estado.salvar, isPending: false }),
    useRegenerateErpToken: () => ({ mutateAsync: estado.regenerar, isPending: false }),
    useTestErpConnection: () => ({ mutateAsync: estado.testar, isPending: false }),
  };
});

const CONFIG = {
  id: "e1", org_id: "org-1", is_active: true, outbound_url: "https://erp.cliente.com/webhook",
  outbound_auth_type: "bearer", outbound_events: ["deal_ganho"], outbound_field_mappings: {},
  inbound_token: "sk_erp_x", inbound_event_handlers: {},
};

beforeEach(() => {
  estado.config = { ...CONFIG };
  estado.logs = [];
  estado.erroConfig = false;
  estado.erroLogs = false;
  estado.releConfig.mockReset();
  estado.releLogs.mockReset();
  estado.salvar.mockReset().mockResolvedValue(undefined);
  estado.regenerar.mockReset().mockResolvedValue("sk_erp_novo");
  estado.testar.mockReset().mockResolvedValue(undefined);
  estado.erro.mockReset();
  estado.sucesso.mockReset();
});

describe("ErpSettings", () => {
  it("mostra a credencial como salva, com o campo vazio", () => {
    render(<ErpSettings />);
    expect(screen.getByTestId("erp-credencial-salva")).toBeTruthy();
    const token = screen.getByLabelText("Token") as HTMLInputElement;
    expect(token.value).toBe("");
    expect(token.placeholder).toBe("Salvo. Digite para trocar.");
  });

  it("salvar sem digitar não manda a credencial", async () => {
    render(<ErpSettings />);
    fireEvent.click(screen.getByTestId("erp-salvar"));
    await waitFor(() => expect(estado.salvar).toHaveBeenCalledTimes(1));
    const patch = estado.salvar.mock.calls[0][0] as Record<string, unknown>;
    expect(patch).not.toHaveProperty("outbound_auth_config");
    expect(patch.outbound_auth_type).toBe("bearer");
  });

  it("credencial nova digitada vai no salvar", async () => {
    render(<ErpSettings />);
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "token-novo" } });
    fireEvent.click(screen.getByTestId("erp-salvar"));
    await waitFor(() => expect(estado.salvar).toHaveBeenCalledTimes(1));
    expect(estado.salvar.mock.calls[0][0]).toMatchObject({ outbound_auth_config: { token: "token-novo" } });
  });

  it("o salvar grava as mesmas colunas de antes", async () => {
    render(<ErpSettings />);
    fireEvent.click(screen.getByTestId("erp-salvar"));
    await waitFor(() => expect(estado.salvar).toHaveBeenCalledTimes(1));
    expect(Object.keys(estado.salvar.mock.calls[0][0] as object).sort()).toEqual([
      "inbound_event_handlers", "is_active", "outbound_auth_type", "outbound_events", "outbound_field_mappings", "outbound_url",
    ]);
    expect(estado.salvar.mock.calls[0][0]).toMatchObject({ outbound_events: ["deal_ganho"], outbound_url: "https://erp.cliente.com/webhook" });
  });

  it("URL de saída sem https não é salva; o aviso chama o campo pelo nome dele", async () => {
    render(<ErpSettings />);
    fireEvent.change(screen.getByTestId("erp-url"), { target: { value: "http://erp.cliente.com/webhook" } });
    fireEvent.click(screen.getByTestId("erp-salvar"));
    await waitFor(() => expect(estado.erro).toHaveBeenCalledWith("O endereço de destino precisa começar com https://."));
    expect(estado.salvar).not.toHaveBeenCalled();
  });

  it("\"Testar\" sem endereço pede o endereço de destino, sem dizer \"URL\"", async () => {
    estado.config = { ...CONFIG, outbound_url: null };
    render(<ErpSettings />);
    fireEvent.click(screen.getByTestId("erp-testar"));
    await waitFor(() => expect(estado.erro).toHaveBeenCalledWith("Informe e salve o endereço de destino antes de testar."));
    expect(estado.testar).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Endereço de destino")).toBeInTheDocument();
  });

  it("URL gravada com http: o campo mostra o erro ligado a ele, e o erro some ao trocar", () => {
    estado.config = { ...CONFIG, outbound_url: "http://erp.cliente.com/webhook" };
    render(<ErpSettings />);
    const campo = screen.getByLabelText("Endereço de destino");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(campo).toHaveAttribute("aria-describedby", "erp-url-erro");
    expect(document.getElementById("erp-url-erro")).toHaveTextContent(ERRO_URL_HTTP);
    expect(ERRO_URL_HTTP).toContain("Troque o começo para https://");
    fireEvent.change(screen.getByTestId("erp-url"), { target: { value: "https://erp.cliente.com/webhook" } });
    expect(document.getElementById("erp-url-erro")).toBeNull();
    expect(campo).not.toHaveAttribute("aria-invalid");
  });

  it("URL com https não mostra o erro de http", () => {
    render(<ErpSettings />);
    expect(document.getElementById("erp-url-erro")).toBeNull();
  });

  it("sem credencial salva, não mostra o aviso de salva", () => {
    estado.config = { ...CONFIG, outbound_auth_type: "none" };
    render(<ErpSettings />);
    expect(screen.queryByTestId("erp-credencial-salva")).toBeNull();
  });
});

describe("ErpSettings · trocar o token de entrada (INT-18)", () => {
  it("pergunta antes, dizendo que o ERP passa a ser recusado; Voltar não troca", async () => {
    render(<ErpSettings />);
    fireEvent.click(screen.getByTestId("erp-trocar-token"));
    const janela = await screen.findByRole("alertdialog");
    expect(janela).toHaveTextContent(CONFIRMAR_TOKEN.titulo);
    expect(janela).toHaveTextContent("o ERP passa a ser recusado");
    expect(estado.regenerar).not.toHaveBeenCalled();
    fireEvent.click(within(janela).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(estado.regenerar).not.toHaveBeenCalled();
  });

  it("confirmar troca o token e fecha, sem aviso de sucesso (o token novo aparece no campo)", async () => {
    render(<ErpSettings />);
    fireEvent.click(screen.getByTestId("erp-trocar-token"));
    fireEvent.click(await screen.findByTestId("erp-trocar-token-confirmar-sim"));
    await waitFor(() => expect(estado.regenerar).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(estado.sucesso).not.toHaveBeenCalled();
  });

  it("se a troca falha, avisa o erro e a pergunta fica aberta", async () => {
    estado.regenerar.mockRejectedValue(new Error("Sem permissão."));
    render(<ErpSettings />);
    fireEvent.click(screen.getByTestId("erp-trocar-token"));
    fireEvent.click(await screen.findByTestId("erp-trocar-token-confirmar-sim"));
    await waitFor(() => expect(estado.erro).toHaveBeenCalledWith("Sem permissão."));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("sem configuração salva, não há token para trocar", () => {
    estado.config = null;
    render(<ErpSettings />);
    expect(screen.getByTestId("erp-trocar-token")).toBeDisabled();
  });
});

describe("ErpSettings · textos (INT-26)", () => {
  it("a autenticação em português: Token, Usuário e senha, Chave no cabeçalho", () => {
    render(<ErpSettings />);
    const select = screen.getByLabelText("Autenticação") as HTMLSelectElement;
    // O CampoDeEscolha do kit: o gatilho leva o id do rótulo e a classe do campo.
    expect(select.id).toBe("erp-auth");
    expect(select.className).toMatch(/gatilho/);
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["Nenhuma", "Token", "Usuário e senha", "Chave no cabeçalho"]);
    // O valor gravado não muda.
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["none", "bearer", "basic", "api_key"]);
  });

  it("chave no cabeçalho pede o nome do cabeçalho e a chave", () => {
    estado.config = { ...CONFIG, outbound_auth_type: "api_key" };
    render(<ErpSettings />);
    expect(screen.getByLabelText("Nome do cabeçalho")).toBeInTheDocument();
    expect(screen.getByLabelText("Chave")).toBeInTheDocument();
  });

  it("os eventos dizem Negócio, não Deal, e a tela não tem travessão nem inglês", () => {
    const { container } = render(<ErpSettings />);
    expect(screen.getAllByText("Negócio ganho (valor, produtos, contato)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Negócio perdido (motivo)").length).toBeGreaterThan(0);
    expect(screen.getByText("Marcar o negócio como ganho")).toBeInTheDocument();
    const texto = container.textContent ?? "";
    expect(texto).not.toMatch(/[—–]/);
    // Os nomes técnicos dos campos (deal.title) ficam: são o que o ERP recebe.
    expect(texto).not.toMatch(/\bDeal\b/);
    expect(texto).not.toMatch(/Bearer|Basic Auth|API Key|header|payload|pipeline/i);
  });

  it("o aviso do teste que deu certo não tem emoji", async () => {
    render(<ErpSettings />);
    fireEvent.click(screen.getByTestId("erp-testar"));
    await waitFor(() => expect(estado.sucesso).toHaveBeenCalledWith(SUCESSO_TESTE));
    expect(SUCESSO_TESTE).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe("ErpSettings · últimas chamadas na Tabela", () => {
  it("cada chamada é uma linha da tabela, com a situação em texto", () => {
    estado.logs = [
      { id: "l1", org_id: "org-1", direction: "outbound", event_type: "deal_ganho", status: "success", error_msg: null, payload: {}, created_at: "2026-11-20T12:00:00Z" },
      { id: "l2", org_id: "org-1", direction: "inbound", event_type: "pedido_faturado", status: "failed", error_msg: "Token inválido", payload: {}, created_at: "2026-11-20T12:05:00Z" },
    ];
    render(<ErpSettings />);
    const tabela = screen.getByRole("table", { name: "Últimas chamadas do ERP" });
    const linhas = within(tabela).getAllByTestId("erp-log-row");
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toHaveTextContent("Saída");
    expect(linhas[0]).toHaveTextContent("Deu certo");
    expect(linhas[1]).toHaveTextContent("Entrada");
    expect(linhas[1]).toHaveTextContent("Falhou");
    expect(linhas[1]).toHaveTextContent("Token inválido");
    // A data das listas: o dia de Brasília, curta, com a hora.
    expect(linhas[0]).toHaveTextContent(quandoComHora("2026-11-20T12:00:00Z"));
  });

  it("sem chamadas, diz que ainda não houve nenhuma", () => {
    render(<ErpSettings />);
    expect(screen.getByText("Nenhuma chamada ainda")).toBeInTheDocument();
  });

  it("a leitura que falha mostra o erro com \"Tentar de novo\", não a lista vazia", () => {
    estado.logs = undefined;
    estado.erroLogs = true;
    render(<ErpSettings />);
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as últimas chamadas");
    expect(screen.queryByText("Nenhuma chamada ainda")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(estado.releLogs).toHaveBeenCalledTimes(1);
    // O resto do cartão continua: só a lista não foi lida.
    expect(screen.getByTestId("erp-salvar")).toBeInTheDocument();
  });
});

describe("ErpSettings · a leitura da configuração que falha", () => {
  it("mostra o erro com \"Tentar de novo\" no lugar do formulário: nada de salvar o padrão por cima", () => {
    estado.config = undefined;
    estado.erroConfig = true;
    render(<ErpSettings />);
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar a integração ERP");
    expect(screen.queryByTestId("erp-salvar")).toBeNull();
    expect(screen.queryByLabelText("Endereço de destino")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(estado.releConfig).toHaveBeenCalledTimes(1);
    expect(estado.salvar).not.toHaveBeenCalled();
  });

  it("a releitura que falha depois de ler mantém o formulário com o que foi lido", () => {
    estado.erroConfig = true;
    render(<ErpSettings />);
    expect(screen.queryByTestId("error-state")).toBeNull();
    expect(screen.getByTestId("erp-url")).toHaveValue("https://erp.cliente.com/webhook");
  });

  it("nada salvo ainda (sem erro) é o formulário, para configurar pela primeira vez", () => {
    estado.config = null;
    render(<ErpSettings />);
    expect(screen.queryByTestId("error-state")).toBeNull();
    expect(screen.getByTestId("erp-salvar")).toBeInTheDocument();
  });
});

describe("ErpSettings · o mapeamento no celular", () => {
  const css = lerCss("components/settings/webhooks/pecas.module.css");

  it("abaixo de 640 px cada linha empilha: o campo do CRM em cima e o do ERP na largura toda, sem a seta", () => {
    expect(bloco(css, ".mapaLinha")).toMatch(/grid-template-columns: minmax\(0, 1fr\);/);
    expect(bloco(css, ".seta")).toMatch(/display: none;/);
  });

  it("a partir de 640 px volta a ficar lado a lado, com a seta", () => {
    const largo = css.slice(css.indexOf("@media (min-width: 640px) {\n  .mapa {"));
    expect(bloco(largo, ".mapaLinha")).toMatch(/grid-template-columns: minmax\(0, 11rem\) auto minmax\(0, 1fr\);/);
    expect(bloco(largo, ".seta")).toMatch(/display: inline;/);
  });

  it("cada linha do mapa é o código do campo do CRM e o campo do ERP, nessa ordem", () => {
    render(<ErpSettings />);
    const [linha] = within(screen.getByRole("list", { name: "Campos do evento" })).getAllByRole("listitem");
    expect(linha.className).toMatch(/mapaLinha/);
    expect(linha.firstElementChild).toHaveTextContent("deal.id");
    expect(linha.lastElementChild).toContainElement(screen.getByLabelText("Campo do ERP para deal.id"));
  });
});
