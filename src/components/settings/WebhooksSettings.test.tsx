import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { DURACAO_DO_DESTAQUE } from "@/hooks/useResultadoNaLista";
import { dataCurta, quandoComHora } from "@/lib/format";
import { prepararCombobox } from "@/test/combobox";
import { bloco, lerCss } from "@/test/css";
import WebhooksSettingsSemRota from "./WebhooksSettings";
import { CONFIRMAR_SEGREDO, CONFIRMAR_TESTE } from "./webhooks/textos";

/** O link do Studio é um Link do react-router: a tela vive dentro do roteador. */
const WebhooksSettings = () => <MemoryRouter><WebhooksSettingsSemRota /></MemoryRouter>;

// vi.mock é içado para o topo do arquivo; o que a fábrica usa precisa vir de vi.hoisted.
const { fn, previaMutate, estado, RECEITA, DESTINO_RECEITA, DESTINO_N8N } = vi.hoisted(() => {
  const RECEITA = {
    versao: 1, nome: "Tiny ERP", base_url: "https://api.tiny.com.br/api2",
    auth: { tipo: "api_key", em: "query", nome: "token", segredo: "tiny" },
    eventos: { "deal.won": [{ id: "incluir_pedido", metodo: "POST", url: "/pedido.incluir.php" }] },
    teste: { evento: "deal.won", data: {} },
  };
  const base = {
    org_id: "org-1", headers: null, is_active: true, consecutive_failures: 0, last_success_at: null, last_failure_at: null,
    created_at: "2026-11-05T12:00:00Z", updated_at: "2026-11-05T12:00:00Z", created_by: null,
  };
  return {
    fn: {
      testar: vi.fn(), salvar: vi.fn(), excluir: vi.fn(), regenerar: vi.fn(), criarChave: vi.fn(), alternarChave: vi.fn(),
      reenviar: vi.fn(), relerDestinos: vi.fn(), relerChaves: vi.fn(), relerLogs: vi.fn(), relerEntregas: vi.fn(),
    },
    previaMutate: vi.fn(),
    estado: {
      previaData: undefined as unknown,
      statusEntrega: "success" as string,
      comEntrega: true,
      destinos: [] as unknown[],
      chaves: [] as unknown[],
      logs: [] as unknown[],
      /** A leitura que falhou (sem dado), por lista. */
      erro: { destinos: false, chaves: false, logs: false, entregas: false },
    },
    RECEITA,
    DESTINO_RECEITA: {
      ...base, id: "ep-1", name: "Meu ERP", url: "https://api.tiny.com.br/api2", events: ["deal.won"],
      format: "receita", recipe: RECEITA, secret: "s3cr3t",
    },
    DESTINO_N8N: {
      ...base, id: "ep-2", name: "Fluxo n8n", url: "https://n8n.empresa.com/webhook/crm", events: ["*"],
      format: "flowcrm", recipe: null, secret: "abcdef123456",
    },
  };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("@/hooks/useWebhooks", () => ({
  WEBHOOK_EVENTOS_SAIDA: [{ value: "deal.won", label: "Negócio ganho" }],
  WEBHOOK_EVENTOS_PAINEL: ["deal.won"],
  WEBHOOK_ACOES_ENTRADA: [{ value: "lead.created", label: "Lead novo: cria o contato", example: "{}" }],
  RECEITAS_EXEMPLOS: [{ value: "tiny-erp", label: "Tiny ERP", json: JSON.stringify(RECEITA, null, 2) }],
  useWebhookEndpoints: () => ({
    isLoading: false, isError: estado.erro.destinos, isFetching: false, refetch: fn.relerDestinos,
    data: estado.erro.destinos ? undefined : estado.destinos,
  }),
  // A lista que o refetch de 15 s traz: o status e a presença da linha mudam entre renderizações.
  useWebhookDeliveries: () => ({
    isLoading: false, isError: estado.erro.entregas, isFetching: false, refetch: fn.relerEntregas,
    data: estado.erro.entregas ? undefined : !estado.comEntrega ? [] : [{
      id: "d-1", endpoint_id: "ep-1", org_id: "org-1", event: "deal.won", event_id: "e-1", status: estado.statusEntrega, attempts: 1,
      last_status_code: 200, last_response: "{}", last_error: null, payload: {}, next_attempt_at: "", delivered_at: "", created_at: "2026-11-05T12:00:00Z", updated_at: "",
      trace: [
        { id: "buscar_cliente", metodo: "POST", url: "https://api.tiny.com.br/api2/contatos.pesquisa.php?token=***", status: 200, ms: 120, tratamento: "continuar", captura: {} },
        { id: "incluir_pedido", metodo: "POST", url: "https://api.tiny.com.br/api2/pedido.incluir.php?token=***", status: 200, ms: 300, tratamento: "continuar", captura: { pedido_id: 900 } },
      ],
    }],
  }),
  useTestWebhookEndpoint: () => ({ mutateAsync: fn.testar, isPending: false }),
  useSaveWebhookEndpoint: () => ({ mutateAsync: fn.salvar, isPending: false }),
  usePreviewReceita: () => ({ mutate: previaMutate, data: estado.previaData, isPending: false, isError: false, error: null }),
  useSalvarSegredoReceita: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRedeliverWebhook: () => ({ mutateAsync: fn.reenviar, isPending: false }),
  useReconstruirEntrega: () => ({ isPending: true, isError: false, data: undefined, isFetching: true, refetch: vi.fn() }),
  useDeleteWebhookEndpoint: () => ({ mutateAsync: fn.excluir, isPending: false }),
  useRegenerateWebhookSecret: () => ({ mutateAsync: fn.regenerar, isPending: false }),
  useWebhookInboundKeys: () => ({
    data: estado.erro.chaves ? undefined : estado.chaves, isLoading: false, isError: estado.erro.chaves, isFetching: false, refetch: fn.relerChaves,
  }),
  useWebhookInboundLogs: () => ({
    data: estado.erro.logs ? undefined : estado.logs, isLoading: false, isError: estado.erro.logs, isFetching: false, refetch: fn.relerLogs,
  }),
  useCreateWebhookKey: () => ({ mutateAsync: fn.criarChave, isPending: false }),
  useSetWebhookKeyActive: () => ({ mutateAsync: fn.alternarChave, isPending: false }),
}));

/** O "..." do Radix abre pelo teclado no jsdom. */
const abrirMenu = (rotulo: string) => fireEvent.keyDown(screen.getByRole("button", { name: rotulo }), { key: "Enter" });
/** A linha do destino abre o detalhe (o segredo e as últimas entregas). */
const abrirDestino = (nome: RegExp) => fireEvent.click(within(screen.getByRole("table", { name: "Destinos" })).getByRole("button", { name: nome }));
const abrirEntregas = () => fireEvent.click(screen.getByRole("button", { name: /Últimas entregas/ }));
const menuDaEntrega = () => screen.getByTestId("webhook-entrega-acoes");
const verEnvio = () => {
  fireEvent.keyDown(menuDaEntrega(), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "Ver o que foi enviado" }));
};

beforeEach(() => {
  estado.destinos = [DESTINO_RECEITA];
  estado.chaves = [];
  estado.logs = [];
  estado.previaData = undefined;
  estado.erro = { destinos: false, chaves: false, logs: false, entregas: false };
  for (const f of Object.values(fn)) f.mockReset().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
});

/** O celular (abaixo de 900 px): a Tabela vira lista. */
function noCelular() {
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
}

/** O "Editar" do "..." de um destino. */
const editarPeloMenu = (nome: string) => {
  abrirMenu(`Ações para ${nome}`);
  fireEvent.click(screen.getByRole("menuitem", { name: "Editar" }));
};

/** Deixa o menu terminar de fechar (o Radix devolve o foco num `setTimeout`). */
const menuFechar = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

describe("WebhooksSettings · Implementação", () => {
  it("a Implementação (o Studio técnico) fica num link discreto, para a equipe", () => {
    render(<WebhooksSettings />);
    const link = screen.getByRole("link", { name: "Implementação (equipe técnica)" });
    expect(link).toHaveAttribute("href", "/integracoes/implementacao");
    expect(screen.queryByText(/Studio/)).not.toBeInTheDocument();
  });
});

describe("WebhooksSettings · os destinos na Tabela", () => {
  it("cada destino é uma linha, com o formato, os eventos e a situação; o '...' tem Testar, Editar e Excluir", () => {
    estado.destinos = [DESTINO_RECEITA, { ...DESTINO_N8N, consecutive_failures: 4 }];
    render(<WebhooksSettings />);
    const tabela = screen.getByRole("table", { name: "Destinos" });
    const linhas = within(tabela).getAllByTestId("webhook-endpoint");
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toHaveTextContent("Receita · Tiny ERP");
    expect(linhas[0]).toHaveTextContent("1 evento");
    expect(linhas[0]).toHaveTextContent("Ativo");
    expect(linhas[1]).toHaveTextContent("Todos os eventos");
    expect(linhas[1]).toHaveTextContent("4 falhas seguidas");
    abrirMenu("Ações para Fluxo n8n");
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Testar", "Editar", "Excluir"]);
  });

  it("sem destino, diz o que falta", () => {
    estado.destinos = [];
    render(<WebhooksSettings />);
    expect(screen.getByText("Nenhum destino cadastrado")).toBeInTheDocument();
  });

  it("Excluir pergunta antes; confirmar exclui sem aviso de sucesso (a linha some)", async () => {
    render(<WebhooksSettings />);
    abrirMenu("Ações para Meu ERP");
    fireEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
    const janela = await screen.findByRole("alertdialog");
    expect(janela).toHaveTextContent('Excluir o destino "Meu ERP"?');
    expect(fn.excluir).not.toHaveBeenCalled();
    fireEvent.click(within(janela).getByRole("button", { name: "Excluir destino" }));
    await waitFor(() => expect(fn.excluir).toHaveBeenCalledWith("ep-1"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("novo destino: salvar destaca a linha nova, sem aviso de sucesso", async () => {
    fn.salvar.mockResolvedValue({ id: "ep-1" });
    render(<WebhooksSettings />);
    fireEvent.click(screen.getByTestId("webhook-new-endpoint"));
    const form = screen.getByTestId("webhook-form");
    // Os campos do kit: o Formato é um CampoDeEscolha (o rótulo dá o nome ao gatilho, sem aria-label).
    const formato = within(form).getByLabelText("Formato");
    expect(formato).toHaveAttribute("id", "wh-formato");
    expect(formato).toHaveAttribute("data-testid", "webhook-format");
    expect(formato).not.toHaveAttribute("aria-label");
    expect(formato.className).toMatch(/gatilho/);
    fireEvent.change(within(form).getByLabelText("Nome"), { target: { value: "Novo" } });
    fireEvent.change(within(form).getByLabelText("Endereço de destino"), { target: { value: "https://x.com/h" } });
    fireEvent.click(screen.getByTestId("webhook-salvar"));
    await waitFor(() => expect(fn.salvar).toHaveBeenCalledWith(expect.objectContaining({ name: "Novo", url: "https://x.com/h", format: "flowcrm" })));
    await waitFor(() => expect(screen.queryByTestId("webhook-form")).toBeNull());
    expect(screen.getAllByTestId("webhook-endpoint")[0].className).toMatch(/linhaDestaque/);
    expect(toast.success).not.toHaveBeenCalled();
    // Abriu pelo "Novo destino": o foco volta para ele.
    expect(document.activeElement).toBe(screen.getByTestId("webhook-new-endpoint"));
  });
});

describe("WebhooksSettings · trocar o segredo (INT-18)", () => {
  beforeEach(() => { estado.destinos = [DESTINO_N8N]; });

  it("pergunta antes, dizendo que o destino passa a recusar; Voltar não troca", async () => {
    render(<WebhooksSettings />);
    abrirDestino(/^Fluxo n8n/);
    expect(screen.getByTestId("webhook-segredo")).toHaveTextContent("abcdef••••••");
    fireEvent.click(screen.getByTestId("webhook-trocar-segredo"));
    const janela = await screen.findByRole("alertdialog");
    expect(janela).toHaveTextContent(CONFIRMAR_SEGREDO.titulo);
    expect(janela).toHaveTextContent("o destino passa a recusar");
    fireEvent.click(within(janela).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(fn.regenerar).not.toHaveBeenCalled();
  });

  it("confirmar troca o segredo do destino, sem aviso de sucesso", async () => {
    render(<WebhooksSettings />);
    abrirDestino(/^Fluxo n8n/);
    fireEvent.click(screen.getByTestId("webhook-trocar-segredo"));
    fireEvent.click(await screen.findByTestId("webhook-trocar-segredo-confirmar-sim"));
    await waitFor(() => expect(fn.regenerar).toHaveBeenCalledWith("ep-2"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("se a troca falha, avisa e a pergunta fica aberta", async () => {
    fn.regenerar.mockRejectedValue(new Error("Sem permissão."));
    render(<WebhooksSettings />);
    abrirDestino(/^Fluxo n8n/);
    fireEvent.click(screen.getByTestId("webhook-trocar-segredo"));
    fireEvent.click(await screen.findByTestId("webhook-trocar-segredo-confirmar-sim"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sem permissão."));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});

describe("WebhooksSettings · destino com receita", () => {
  it("mostra o destino como receita, sem o segredo da assinatura, e o passo a passo da entrega", () => {
    render(<WebhooksSettings />);
    expect(screen.getByText(/Receita · Tiny ERP/)).toBeInTheDocument();
    abrirDestino(/^Meu ERP/);
    expect(screen.getByTestId("webhook-detalhe")).toBeInTheDocument();
    expect(screen.queryByText(/Segredo da assinatura/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("webhook-trocar-segredo")).toBeNull();

    abrirEntregas();
    expect(screen.getByText("passo a passo (2)")).toBeInTheDocument();
    fireEvent.click(screen.getByText("passo a passo (2)"));
    expect(screen.getByText(/incluir_pedido: POST .*pedido\.incluir\.php\?token=\*\*\* → 200 \(300 ms\) · continuar/)).toBeInTheDocument();
    expect(screen.getByText(/capturou \{"pedido_id":900\}/)).toBeInTheDocument();
  });

  it("as entregas ficam na Tabela; a que já saiu tem “Ver o que foi enviado” no '...', que abre o diálogo", () => {
    render(<WebhooksSettings />);
    abrirDestino(/^Meu ERP/);
    abrirEntregas();
    const entregas = within(screen.getByRole("table", { name: "Últimas entregas" })).getAllByTestId("webhook-delivery-row");
    expect(entregas).toHaveLength(1);
    // A data das listas: o dia de Brasília, curta, com a hora.
    expect(entregas[0]).toHaveTextContent(quandoComHora("2026-11-05T12:00:00Z"));
    verEnvio();
    expect(screen.getByRole("dialog", { name: "O que foi enviado" })).toHaveTextContent("Montando o envio…");
  });

  it("entrega que falhou tem Reenviar no '...', sem aviso de sucesso (a linha muda)", async () => {
    estado.statusEntrega = "failed";
    try {
      render(<WebhooksSettings />);
      abrirDestino(/^Meu ERP/);
      abrirEntregas();
      fireEvent.keyDown(menuDaEntrega(), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitem", { name: "Reenviar" }));
      await waitFor(() => expect(fn.reenviar).toHaveBeenCalledWith({ id: "d-1", endpoint_id: "ep-1" }));
      expect(toast.success).not.toHaveBeenCalled();
    } finally {
      estado.statusEntrega = "success";
    }
  });

  describe("2. o diálogo não depende de a linha continuar na lista", () => {
    beforeEach(() => { estado.statusEntrega = "retrying"; estado.comEntrega = true; });
    afterEach(() => { estado.statusEntrega = "success"; estado.comEntrega = true; });

    it("a entrega passa para 'sending' no refetch: o diálogo fica; ao fechar, o foco vai para “Últimas entregas”", async () => {
      const { rerender } = render(<WebhooksSettings />);
      abrirDestino(/^Meu ERP/);
      const secao = screen.getByRole("button", { name: /Últimas entregas/ });
      fireEvent.click(secao);
      verEnvio();
      expect(screen.getByRole("dialog", { name: "O que foi enviado" })).toBeInTheDocument();
      estado.statusEntrega = "sending";
      rerender(<WebhooksSettings />);
      expect(screen.queryByTestId("webhook-entrega-acoes")).toBeNull();
      const dialogo = screen.getByRole("dialog", { name: "O que foi enviado" });
      expect(within(dialogo).getByText("deal.won")).toBeInTheDocument();
      fireEvent.keyDown(dialogo, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(secao));
    });

    it("a linha sai da lista (limit 30): o diálogo fica aberto", () => {
      const { rerender } = render(<WebhooksSettings />);
      abrirDestino(/^Meu ERP/);
      abrirEntregas();
      verEnvio();
      estado.comEntrega = false;
      rerender(<WebhooksSettings />);
      expect(screen.getByRole("dialog", { name: "O que foi enviado" })).toBeInTheDocument();
    });

    it("a lista fica vazia com o diálogo aberto: é o mesmo diálogo, sem montar de novo", () => {
      const { rerender } = render(<WebhooksSettings />);
      abrirDestino(/^Meu ERP/);
      abrirEntregas();
      verEnvio();
      const antes = screen.getByRole("dialog", { name: "O que foi enviado" });
      estado.comEntrega = false;
      rerender(<WebhooksSettings />);
      expect(screen.getByText("Nenhuma entrega ainda")).toBeInTheDocument();
      expect(screen.getByRole("dialog", { name: "O que foi enviado" })).toBe(antes);
    });

    it("a linha continua: ao fechar, o foco volta ao '...' dela", async () => {
      render(<WebhooksSettings />);
      abrirDestino(/^Meu ERP/);
      abrirEntregas();
      verEnvio();
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(menuDaEntrega()));
    });
  });

  it("Testar pede confirmação antes de rodar a receita de verdade", async () => {
    fn.testar.mockResolvedValue({ ok: true, status_code: 200 });
    render(<WebhooksSettings />);
    abrirMenu("Ações para Meu ERP");
    fireEvent.click(screen.getByTestId("webhook-testar"));
    const janela = await screen.findByRole("alertdialog");
    expect(janela).toHaveTextContent(CONFIRMAR_TESTE.titulo);
    expect(fn.testar).not.toHaveBeenCalled();
    fireEvent.click(within(janela).getByRole("button", { name: "Testar agora" }));
    await waitFor(() => expect(fn.testar).toHaveBeenCalledWith("ep-1"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("Testar um destino sem receita roda direto e diz o resultado", async () => {
    estado.destinos = [DESTINO_N8N];
    fn.testar.mockResolvedValue({ ok: true, status_code: 204 });
    render(<WebhooksSettings />);
    abrirMenu("Ações para Fluxo n8n");
    fireEvent.click(screen.getByTestId("webhook-testar"));
    await waitFor(() => expect(fn.testar).toHaveBeenCalledWith("ep-2"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("O destino aceitou o teste (HTTP 204)."));
  });

  it("ao editar, o editor abre com a receita, Validar manda o JSON ao dispatcher e Salvar envia formato receita", async () => {
    estado.previaData = { ok: true, evento: "deal.won", autenticacao: 'chave no parâmetro "token" (segredo "tiny")', passos: [{ id: "incluir_pedido", metodo: "POST", url: "https://api.tiny.com.br/api2/pedido.incluir.php", headers: {}, corpo: "formato=json", quando: null }] };
    fn.salvar.mockResolvedValue({ id: "ep-1" });
    render(<WebhooksSettings />);
    abrirMenu("Ações para Meu ERP");
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar" }));

    const editor = screen.getByTestId("receita-json") as HTMLTextAreaElement;
    expect(editor.value).toContain('"nome": "Tiny ERP"');
    // Sem campo de endereço nem lista de eventos: vêm da receita.
    expect(within(screen.getByTestId("webhook-form")).queryByLabelText("Endereço de destino")).not.toBeInTheDocument();
    expect(screen.queryByText("Negócio ganho")).not.toBeInTheDocument();
    // O segredo citado pela receita ganha o campo do cofre, sem "Vault" na tela.
    expect(screen.getByTestId("receita-segredo")).toHaveTextContent("tiny");
    expect(screen.getByTestId("receita-segredo")).toHaveTextContent("no cofre");
    expect(screen.getByRole("button", { name: "Salvar no cofre" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Vault/);

    fireEvent.click(screen.getByTestId("receita-validar"));
    expect(previaMutate).toHaveBeenCalledWith(editor.value);
    expect(screen.getByTestId("receita-previa")).toHaveTextContent("Receita válida");
    expect(screen.getByText(/incluir_pedido · POST https:\/\/api\.tiny\.com\.br/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Salvar destino" }));
    await waitFor(() => expect(fn.salvar).toHaveBeenCalledTimes(1));
    expect(fn.salvar.mock.calls[0][0]).toMatchObject({ id: "ep-1", format: "receita", recipe: editor.value });
  });
});

describe("WebhooksSettings · receber", () => {
  const CHAVE = {
    id: "k-1", org_id: "org-1", name: "TypeFlow", key_prefix: "fcrm_1234abcd", key_hash: "x", is_active: true,
    last_used_at: null, created_at: "2026-11-05T12:00:00Z", created_by: null,
  };

  it("“Criar chave” só com o nome preenchido (INT-27)", async () => {
    fn.criarChave.mockResolvedValue({ id: "k-2", key: "fcrm_nova" });
    render(<WebhooksSettings />);
    const criar = screen.getByTestId("webhook-key-criar");
    expect(criar).toBeDisabled();
    fireEvent.change(screen.getByTestId("webhook-key-name"), { target: { value: "   " } });
    expect(criar).toBeDisabled();
    // Enter no campo vazio também não cria.
    fireEvent.submit(criar.closest("form")!);
    expect(fn.criarChave).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("webhook-key-name"), { target: { value: "TypeFlow" } });
    expect(criar).toBeEnabled();
    fireEvent.click(criar);
    await waitFor(() => expect(fn.criarChave).toHaveBeenCalledWith("TypeFlow"));
    expect(await screen.findByTestId("webhook-new-key")).toHaveTextContent("Copie a chave agora");
  });

  it("as chaves ficam na Tabela; Revogar pergunta antes e grava a mesma coisa de antes, sem aviso de sucesso", async () => {
    estado.chaves = [CHAVE];
    render(<WebhooksSettings />);
    const linha = within(screen.getByRole("table", { name: "Chaves de entrada" })).getByTestId("webhook-key-row");
    expect(linha).toHaveTextContent("TypeFlow");
    expect(linha).toHaveTextContent("fcrm_1234abcd…");
    expect(linha).toHaveTextContent("Ativa");
    abrirMenu("Ações para a chave TypeFlow");
    fireEvent.click(screen.getByRole("menuitem", { name: "Revogar" }));
    const janela = await screen.findByRole("alertdialog");
    expect(janela).toHaveTextContent('Revogar a chave "TypeFlow"?');
    expect(janela).toHaveTextContent("passam a ser recusadas");
    expect(fn.alternarChave).not.toHaveBeenCalled();
    fireEvent.click(within(janela).getByRole("button", { name: "Revogar chave" }));
    await waitFor(() => expect(fn.alternarChave).toHaveBeenCalledWith({ id: "k-1", ativa: false }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("chave revogada se reativa pelo '...', direto", async () => {
    estado.chaves = [{ ...CHAVE, is_active: false }];
    render(<WebhooksSettings />);
    expect(screen.getByTestId("webhook-key-row")).toHaveTextContent("Revogada");
    abrirMenu("Ações para a chave TypeFlow");
    fireEvent.click(screen.getByRole("menuitem", { name: "Reativar" }));
    await waitFor(() => expect(fn.alternarChave).toHaveBeenCalledWith({ id: "k-1", ativa: true }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("as chamadas recebidas ficam na Tabela, com o resultado em texto", () => {
    estado.logs = [{ id: "l-1", org_id: "org-1", key_id: "k-1", action: "lead.created", status: "failed", http_status: 422, error: "Falta e-mail", created_at: "2026-11-05T12:00:00Z" }];
    render(<WebhooksSettings />);
    const linha = within(screen.getByRole("table", { name: "Últimas chamadas recebidas" })).getByTestId("webhook-inbound-log-row");
    expect(linha).toHaveTextContent("lead.created");
    expect(linha).toHaveTextContent("Erro 422");
    expect(linha).toHaveTextContent("Falta e-mail");
    // A data das listas: o dia de Brasília, curta, com a hora.
    expect(linha).toHaveTextContent(quandoComHora("2026-11-05T12:00:00Z"));
  });

  it("o último uso da chave tem a data das listas", () => {
    estado.chaves = [{ ...CHAVE, last_used_at: "2026-11-05T12:00:00Z" }];
    render(<WebhooksSettings />);
    expect(screen.getByTestId("webhook-key-row")).toHaveTextContent(`Usada ${quandoComHora("2026-11-05T12:00:00Z")}`);
  });
});

describe("WebhooksSettings · textos", () => {
  it("sem travessão e sem 'Secret' nem 'headers' na tela", () => {
    estado.destinos = [DESTINO_N8N];
    render(<WebhooksSettings />);
    abrirDestino(/^Fluxo n8n/);
    const texto = document.body.textContent ?? "";
    expect(texto).not.toMatch(/[—–]/);
    expect(texto).not.toMatch(/\bSecret\b|\bheaders?\b/);
    expect(texto).toMatch(/Segredo da assinatura/);
  });
});

describe("WebhooksSettings · o formulário do destino: a vista e o foco", () => {
  const rolar = vi.fn();
  beforeEach(() => {
    rolar.mockReset();
    // O jsdom não rola: a espia diz quem pediu para vir para a vista.
    Element.prototype.scrollIntoView = rolar;
  });
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("\"Novo destino\" traz o formulário para a vista, com o foco no nome; Cancelar devolve o foco ao \"Novo destino\"", async () => {
    render(<WebhooksSettings />);
    fireEvent.click(screen.getByTestId("webhook-new-endpoint"));
    const form = screen.getByTestId("webhook-form");
    expect(rolar).toHaveBeenCalled();
    // Rola até o campo do nome, com o rótulo (não o formulário inteiro, que pode ser mais alto que a tela).
    expect(rolar.mock.contexts).toContain(within(form).getByLabelText("Nome").closest("[data-campo]"));
    expect(document.activeElement).toBe(within(form).getByLabelText("Nome"));
    fireEvent.click(within(form).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("webhook-form")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("webhook-new-endpoint"));
  });

  it("Esc fecha o formulário, como o Cancelar, e o foco volta ao \"Novo destino\"", () => {
    render(<WebhooksSettings />);
    fireEvent.click(screen.getByTestId("webhook-new-endpoint"));
    fireEvent.keyDown(screen.getByLabelText("Nome"), { key: "Escape" });
    expect(screen.queryByTestId("webhook-form")).toBeNull();
    expect(fn.salvar).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByTestId("webhook-new-endpoint"));
  });

  it("com mudança por salvar, o Esc não fecha nem descarta o que foi digitado", () => {
    render(<WebhooksSettings />);
    fireEvent.click(screen.getByTestId("webhook-new-endpoint"));
    const campo = screen.getByLabelText("Nome");
    fireEvent.change(campo, { target: { value: "Meu destino" } });
    fireEvent.keyDown(campo, { key: "Escape" });
    expect(screen.getByTestId("webhook-form")).toBeInTheDocument();
    expect(screen.getByLabelText("Nome")).toHaveValue("Meu destino");
  });

  it("o campo do nome desconta o topo preso e o dock do celular ao vir para a vista", () => {
    const css = lerCss("components/settings/webhooks/pecas.module.css");
    const regra = bloco(css, ".formulario :global([data-campo])");
    expect(regra).toMatch(/scroll-margin-top: calc\(var\(--casca-topo, 0px\) \+ 16px\);/);
    expect(css).toMatch(/@media \(max-width: 899px\) \{\s*\.formulario :global\(\[data-campo\]\) \{\s*scroll-margin-bottom: calc\(var\(--via-dock-altura\) \+ 16px\);/);
    render(<WebhooksSettings />);
    fireEvent.click(screen.getByTestId("webhook-new-endpoint"));
    expect(screen.getByTestId("webhook-form").parentElement?.className).toMatch(/formulario/);
  });

  it("o Esc da lista do Formato (aberta por cima, fora do formulário) fecha só a lista", async () => {
    prepararCombobox();
    render(<WebhooksSettings />);
    fireEvent.click(screen.getByTestId("webhook-new-endpoint"));
    fireEvent.keyDown(screen.getByTestId("webhook-format"), { key: "ArrowDown" });
    const lista = await screen.findByRole("listbox");
    expect(screen.getByTestId("webhook-form")).not.toContainElement(lista);
    fireEvent.keyDown(lista, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(screen.getByTestId("webhook-form")).toBeInTheDocument();
  });

  it("\"Editar\" no \"...\" abre com o foco no nome (o menu não o puxa de volta); Cancelar devolve ao \"...\" da linha", async () => {
    estado.destinos = [DESTINO_RECEITA, DESTINO_N8N];
    render(<WebhooksSettings />);
    editarPeloMenu("Fluxo n8n");
    const form = screen.getByTestId("webhook-form");
    expect(rolar.mock.contexts).toContain(within(form).getByLabelText("Nome").closest("[data-campo]"));
    await menuFechar();
    expect(document.activeElement).toBe(within(form).getByLabelText("Nome"));
    fireEvent.click(within(form).getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ações para Fluxo n8n" }));
  });

  it("Salvar a edição devolve o foco ao \"...\" da linha de onde veio", async () => {
    estado.destinos = [DESTINO_RECEITA, DESTINO_N8N];
    fn.salvar.mockResolvedValue({ id: "ep-2" });
    render(<WebhooksSettings />);
    editarPeloMenu("Fluxo n8n");
    await menuFechar();
    fireEvent.click(screen.getByTestId("webhook-salvar"));
    await waitFor(() => expect(screen.queryByTestId("webhook-form")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ações para Fluxo n8n" }));
  });

  it("os outros itens do \"...\" seguem devolvendo o foco ao \"...\"", async () => {
    estado.destinos = [DESTINO_N8N];
    fn.testar.mockResolvedValue({ ok: true, status_code: 200 });
    render(<WebhooksSettings />);
    abrirMenu("Ações para Fluxo n8n");
    fireEvent.click(screen.getByRole("menuitem", { name: "Testar" }));
    await menuFechar();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ações para Fluxo n8n" }));
  });
});

describe("WebhooksSettings · o destaque do destino salvo", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const linha = () => screen.getAllByTestId("webhook-endpoint")[0];
  const salvarPeloMenu = async () => {
    editarPeloMenu("Fluxo n8n");
    fireEvent.click(screen.getByTestId("webhook-salvar"));
    await waitFor(() => expect(screen.queryByTestId("webhook-form")).toBeNull());
  };

  it("apaga sozinho, e salvar o mesmo destino de novo destaca outra vez", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    estado.destinos = [DESTINO_N8N];
    fn.salvar.mockResolvedValue({ id: "ep-2" });
    render(<WebhooksSettings />);
    await salvarPeloMenu();
    await waitFor(() => expect(linha().className).toMatch(/linhaDestaque/));
    act(() => { vi.advanceTimersByTime(DURACAO_DO_DESTAQUE); });
    expect(linha().className).not.toMatch(/linhaDestaque/);
    await salvarPeloMenu();
    await waitFor(() => expect(linha().className).toMatch(/linhaDestaque/));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("salvar de novo com a linha ainda acesa acende outra vez, com o tempo todo de novo", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    estado.destinos = [DESTINO_N8N];
    fn.salvar.mockResolvedValue({ id: "ep-2" });
    render(<WebhooksSettings />);
    await salvarPeloMenu();
    await waitFor(() => expect(linha().className).toMatch(/linhaDestaque/));
    act(() => { vi.advanceTimersByTime(DURACAO_DO_DESTAQUE - 600); });
    // Guarda cada troca de classe da linha: a animação só recomeça se ela apagar antes.
    const classes: string[] = [];
    const observador = new MutationObserver(() => classes.push(linha().className));
    observador.observe(linha(), { attributes: true, attributeFilter: ["class"] });
    await salvarPeloMenu();
    act(() => { vi.advanceTimersByTime(100); });
    await waitFor(() => expect(linha().className).toMatch(/linhaDestaque/));
    observador.disconnect();
    expect(classes.some((c) => !/linhaDestaque/.test(c))).toBe(true);
    // O primeiro brilho venceria aqui: o segundo segue aceso.
    act(() => { vi.advanceTimersByTime(800); });
    expect(linha().className).toMatch(/linhaDestaque/);
    act(() => { vi.advanceTimersByTime(DURACAO_DO_DESTAQUE); });
    expect(linha().className).not.toMatch(/linhaDestaque/);
  });
});

describe("WebhooksSettings · o detalhe do destino", () => {
  const DESTINO_COM_ENTREGA = { ...DESTINO_N8N, last_success_at: "2026-11-20T09:00:00Z" };

  it("abre com o foco no título; a linha aberta fica marcada com o fundo e a barra, não só o atributo", () => {
    estado.destinos = [DESTINO_RECEITA, DESTINO_N8N];
    render(<WebhooksSettings />);
    abrirDestino(/^Fluxo n8n/);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 4, name: "Fluxo n8n" }));
    const [receita, n8n] = screen.getAllByTestId("webhook-endpoint");
    expect(n8n).toHaveAttribute("data-aberto");
    expect(receita).not.toHaveAttribute("data-aberto");
    expect(screen.getByTestId("webhook-destinos").className).toMatch(/destinos/);
    const css = lerCss("components/settings/webhooks/pecas.module.css");
    expect(bloco(css, ".destinos tr[data-aberto]")).toMatch(/background: var\(--via-ciano-nevoa\);/);
    expect(bloco(css, ".destinos tr[data-aberto] > td:first-child")).toMatch(/box-shadow: inset 3px 0 0 var\(--via-ciano-forte\);/);
    expect(bloco(css, ".destinos li[data-aberto]")).toMatch(/background: var\(--via-ciano-nevoa\);/);
  });

  it("fechar pelo \"X\" devolve o foco ao botão da linha", () => {
    estado.destinos = [DESTINO_RECEITA, DESTINO_N8N];
    render(<WebhooksSettings />);
    abrirDestino(/^Fluxo n8n/);
    fireEvent.click(screen.getByRole("button", { name: "Fechar o detalhe" }));
    expect(screen.queryByTestId("webhook-detalhe")).toBeNull();
    const botaoDaLinha = within(screen.getByRole("table", { name: "Destinos" })).getByRole("button", { name: /^Fluxo n8n/ });
    expect(document.activeElement).toBe(botaoDaLinha);
    expect(screen.getAllByTestId("webhook-endpoint")[1]).not.toHaveAttribute("data-aberto");
  });

  it("mostra a última entrega, que a lista esconde abaixo de 1440 px", () => {
    estado.destinos = [DESTINO_RECEITA, DESTINO_COM_ENTREGA];
    render(<WebhooksSettings />);
    abrirDestino(/^Fluxo n8n/);
    expect(screen.getByTestId("webhook-detalhe-ultima-entrega")).toHaveTextContent(`Última entrega: ${quandoComHora("2026-11-20T09:00:00Z")}`);
    fireEvent.click(screen.getByRole("button", { name: "Fechar o detalhe" }));
    abrirDestino(/^Meu ERP/);
    expect(screen.getByTestId("webhook-detalhe-ultima-entrega")).toHaveTextContent("Última entrega: nenhuma ainda");
  });

  describe("no celular", () => {
    noCelular();

    it("o item mostra a última entrega, e a linha aberta fica marcada", () => {
      estado.destinos = [DESTINO_COM_ENTREGA];
      render(<WebhooksSettings />);
      const lista = screen.getByRole("list", { name: "Destinos" });
      const [item] = within(lista).getAllByTestId("webhook-endpoint");
      // A última entrega vem primeiro, com o dia curto: a linha corta no fim.
      expect(item).toHaveTextContent(new RegExp(`^Fluxo n8nÚltima entrega: ${dataCurta("2026-11-20T09:00:00Z")} · `));
      fireEvent.click(within(item).getByRole("button", { name: /^Fluxo n8n/ }));
      expect(item).toHaveAttribute("data-aberto");
      expect(lista.className).toMatch(/destinos/);
    });

    it("as entregas no detalhe não viram uma caixa branca dentro do bloco canvas", () => {
      render(<WebhooksSettings />);
      fireEvent.click(within(screen.getByRole("list", { name: "Destinos" })).getByRole("button", { name: /^Meu ERP/ }));
      expect(screen.getByTestId("webhook-detalhe")).toHaveAttribute("data-tom", "canvas");
      abrirEntregas();
      const entregas = screen.getByRole("list", { name: "Últimas entregas" });
      expect(entregas.className).toMatch(/tabelaNoDetalhe/);
      expect(entregas.className).not.toMatch(/tabelaNoCartao/);
      const regra = bloco(lerCss("components/settings/webhooks/pecas.module.css"), "ul.tabelaNoDetalhe");
      expect(regra).toMatch(/background: transparent;/);
      expect(regra).toMatch(/box-shadow: none;/);
      expect(regra).toMatch(/border-radius: 0;/);
    });
  });
});

describe("WebhooksSettings · caixa dentro de caixa", () => {
  it("o segredo da receita é uma parte do formulário, separada pela linha fina: nenhum cartão dentro dele", () => {
    render(<WebhooksSettings />);
    editarPeloMenu("Meu ERP");
    const form = screen.getByTestId("webhook-form");
    const segredo = within(form).getByTestId("receita-segredo");
    expect(segredo).toHaveAccessibleName("Segredo da receita");
    expect(segredo).not.toHaveAttribute("data-tom");
    expect(segredo.className).toMatch(/parte/);
    // `data-recheio` só o Cartao do kit tem: nenhum cartão dentro do formulário.
    expect(form.querySelectorAll("[data-recheio]")).toHaveLength(0);
    expect(bloco(lerCss("components/settings/webhooks/pecas.module.css"), ".parte")).toMatch(/border-top: 1px solid var\(--via-linha\);/);
  });
});

describe("WebhooksSettings · textos de quem programa e caminhos", () => {
  it("o HMAC, o sha256 e o 2xx ficam num recolhível fechado, \"Para quem programa o destino\"", () => {
    render(<WebhooksSettings />);
    const recolhivel = screen.getByTestId("webhooks-para-quem-programa");
    expect(recolhivel.tagName).toBe("DETAILS");
    expect(recolhivel).not.toHaveAttribute("open");
    expect(within(recolhivel).getByText("Para quem programa o destino")).toBeInTheDocument();
    for (const termo of ["HMAC", "sha256", "2xx"]) expect(recolhivel).toHaveTextContent(termo);
    // Depois da lista dos destinos, para não parecer o título dela.
    const lista = screen.getByTestId("webhook-destinos");
    expect(lista.compareDocumentPosition(recolhivel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Fora dele, a seção não fala de HMAC.
    const fora = screen.getByTestId("webhooks-enviar").cloneNode(true) as HTMLElement;
    fora.querySelector('[data-testid="webhooks-para-quem-programa"]')!.remove();
    expect(fora.textContent).not.toMatch(/HMAC|sha256|2xx/);
  });

  it("o caminho do Painel Preditivo usa ›, não >", async () => {
    estado.destinos = [{ ...DESTINO_N8N, name: "Painel", format: "painel_preditivo", events: ["deal.won"] }];
    render(<WebhooksSettings />);
    editarPeloMenu("Painel");
    const dica = document.getElementById("wh-formato-dica")!;
    expect(dica).toHaveTextContent("Configurações › Integrações › CRM");
    expect(dica.textContent).not.toMatch(/>/);
  });
});

describe("WebhooksSettings · a leitura que falha", () => {
  it("dos destinos: o erro com \"Tentar de novo\", não \"Nenhum destino cadastrado\"", () => {
    estado.erro.destinos = true;
    render(<WebhooksSettings />);
    const erro = within(screen.getByTestId("webhooks-enviar")).getByTestId("error-state");
    expect(erro).toHaveTextContent("Não foi possível carregar os destinos");
    expect(screen.queryByText("Nenhum destino cadastrado")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(fn.relerDestinos).toHaveBeenCalledTimes(1);
    // Criar um destino novo não grava por cima de nada: o botão fica.
    expect(screen.getByTestId("webhook-new-endpoint")).toBeInTheDocument();
  });

  it("das chaves de entrada: o erro com \"Tentar de novo\", não \"Nenhuma chave ainda\"", () => {
    estado.erro.chaves = true;
    render(<WebhooksSettings />);
    const erro = within(screen.getByTestId("webhooks-receber")).getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as chaves de entrada");
    expect(screen.queryByText("Nenhuma chave ainda")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(fn.relerChaves).toHaveBeenCalledTimes(1);
    expect(fn.relerLogs).not.toHaveBeenCalled();
  });

  it("dos registros: o erro com \"Tentar de novo\", não \"Nenhuma chamada ainda\"", () => {
    estado.erro.logs = true;
    render(<WebhooksSettings />);
    const erro = within(screen.getByTestId("webhooks-receber")).getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as últimas chamadas recebidas");
    expect(screen.queryByText("Nenhuma chamada ainda")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(fn.relerLogs).toHaveBeenCalledTimes(1);
    // As chaves foram lidas: a tabela delas continua.
    expect(screen.getByText("Nenhuma chave ainda")).toBeInTheDocument();
  });

  it("das entregas: o erro com \"Tentar de novo\" no detalhe, não \"Nenhuma entrega ainda\"", () => {
    estado.erro.entregas = true;
    render(<WebhooksSettings />);
    abrirDestino(/^Meu ERP/);
    abrirEntregas();
    const erro = within(screen.getByTestId("webhook-detalhe")).getByTestId("error-state");
    expect(erro).toHaveTextContent("Não foi possível carregar as últimas entregas");
    expect(screen.queryByText("Nenhuma entrega ainda")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(fn.relerEntregas).toHaveBeenCalledTimes(1);
  });
});

describe("WebhooksSettings · a chave nova", () => {
  it("o \"copie agora\" é um aviso de atenção, lido na hora", async () => {
    fn.criarChave.mockResolvedValue({ id: "k-2", key: "fcrm_nova" });
    render(<WebhooksSettings />);
    fireEvent.change(screen.getByTestId("webhook-key-name"), { target: { value: "TypeFlow" } });
    fireEvent.click(screen.getByTestId("webhook-key-criar"));
    const nova = await screen.findByTestId("webhook-new-key");
    const aviso = within(nova).getByRole("alert");
    expect(aviso).toHaveTextContent("Copie a chave agora: ela não aparece de novo.");
    expect(aviso).toHaveAttribute("data-tom", "atencao");
    expect(nova).toHaveAccessibleName("Copie a chave agora: ela não aparece de novo.");
    expect(within(nova).getByLabelText("Chave nova")).toHaveValue("fcrm_nova");
  });
});
