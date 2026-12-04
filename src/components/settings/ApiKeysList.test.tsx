import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiKeysList } from "./ApiKeysList";

const m = vi.hoisted(() => ({
  invoke: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("sonner", () => ({ toast: { success: m.success, warning: m.warning, error: m.error } }));
const banco = vi.hoisted(() => ({
  linhas: [{ service_name: "anthropic", label: "anthropic", is_active: true }] as Record<string, unknown>[],
  erro: null as null | { message: string },
}));
vi.mock("@/integrations/supabase/client", () => {
  const consulta = () => {
    const p = Promise.resolve(banco.erro ? { data: null, error: banco.erro } : { data: banco.linhas, error: null });
    return Object.assign(p, { eq: () => consulta(), limit: () => consulta() });
  };
  return { supabase: { from: () => ({ select: () => consulta() }), functions: { invoke: m.invoke } } };
});

function montar(nomesDosSistemas?: Record<string, string>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ApiKeysList nomesDosSistemas={nomesDosSistemas} /></QueryClientProvider>);
}

/** A tabela depois de a leitura chegar (a seção aparece antes, com o esqueleto). */
const tabela = () => screen.findByRole("table", { name: "Chaves cadastradas" });

/** "Alterar", "Testar" e "Remover" moram no "..." da linha. */
async function escolherNoMenu(item: "chave-alterar" | "chave-testar" | "chave-remover") {
  fireEvent.keyDown(await screen.findByTestId("chave-acoes"), { key: "Enter" });
  fireEvent.click(await screen.findByTestId(item));
}

async function testar(resposta: unknown) {
  m.invoke.mockResolvedValue({ data: resposta, error: null });
  montar();
  await escolherNoMenu("chave-testar");
}

beforeEach(() => {
  vi.clearAllMocks();
  banco.linhas = [{ service_name: "anthropic", label: "anthropic", is_active: true }];
  banco.erro = null;
});

describe("ApiKeysList: Testar", () => {
  it("valid com aviso: toast de atenção, sem 'Chave válida', selo Ativa", async () => {
    await testar({ status: "valid", aviso: "Sem crédito." });
    await waitFor(() => expect(m.warning).toHaveBeenCalledWith("Sem crédito."));
    expect(m.success).not.toHaveBeenCalled();
    expect(screen.getByText("Ativa")).toBeTruthy();
  });

  it("valid sem aviso: 'Chave válida'", async () => {
    await testar({ status: "valid" });
    await waitFor(() => expect(m.success).toHaveBeenCalledWith("Chave válida"));
    expect(m.warning).not.toHaveBeenCalled();
  });

  it("error com aviso: mostra o aviso e o selo não vira Inválida", async () => {
    await testar({ status: "error", aviso: "Não deu para falar com a Anthropic." });
    await waitFor(() => expect(m.error).toHaveBeenCalledWith("Não deu para falar com a Anthropic."));
    expect(m.error).not.toHaveBeenCalledWith("Chave inválida");
    expect(screen.queryByText("Inválida")).toBeNull();
    expect(screen.getByText("Não verificada")).toBeTruthy();
  });

  it("error sem aviso: texto padrão", async () => {
    await testar({ status: "error" });
    await waitFor(() => expect(m.error).toHaveBeenCalledWith("Não deu para testar a chave agora. Tente de novo."));
    expect(screen.queryByText("Inválida")).toBeNull();
  });

  it("invalid: como antes", async () => {
    await testar({ status: "invalid" });
    await waitFor(() => expect(m.error).toHaveBeenCalledWith("Chave inválida"));
    expect(screen.getByText("Inválida")).toBeTruthy();
  });

  it("unconfigured: como antes", async () => {
    await testar({ status: "unconfigured" });
    await waitFor(() => expect(m.error).toHaveBeenCalledWith("Chave não configurada"));
    expect(screen.getByText("Não configurada")).toBeTruthy();
  });
});

describe("ApiKeysList: Testar com error depois de um veredito", () => {
  // Primeiro um Testar que dá o veredito; depois um que não consegue falar com o provedor.
  async function vereditoEDepoisErro(primeira: unknown, selo: string) {
    m.invoke.mockResolvedValueOnce({ data: primeira, error: null });
    m.invoke.mockResolvedValueOnce({ data: { status: "error", aviso: "Não deu para conferir a chave com a Anthropic agora." }, error: null });
    montar();
    await escolherNoMenu("chave-testar");
    expect(await screen.findByText(selo)).toBeTruthy();
    await escolherNoMenu("chave-testar");
    await waitFor(() => expect(m.error).toHaveBeenCalledWith("Não deu para conferir a chave com a Anthropic agora."));
  }

  it("já estava Ativa: o selo volta a Ativa", async () => {
    await vereditoEDepoisErro({ status: "valid" }, "Ativa");
    await waitFor(() => expect(screen.getByText("Ativa")).toBeTruthy());
    expect(screen.queryByText("Verificando…")).toBeNull();
    expect(screen.queryByText("Inválida")).toBeNull();
  });

  it("já estava Inválida: o selo volta a Inválida", async () => {
    await vereditoEDepoisErro({ status: "invalid" }, "Inválida");
    await waitFor(() => expect(screen.getByText("Inválida")).toBeTruthy());
    expect(screen.queryByText("Verificando…")).toBeNull();
    expect(screen.queryByText("Ativa")).toBeNull();
  });
});

describe("ApiKeysList: a lista", () => {
  it("fica na Tabela, com o nome do serviço que a pessoa lê, nunca o nome técnico (INT-26)", async () => {
    banco.linhas = [
      { service_name: "twilio_account_sid", label: "twilio_account_sid", is_active: true },
      { service_name: "anthropic", label: "anthropic", is_active: true },
    ];
    montar();
    const secao = await screen.findByTestId("chaves-cadastradas");
    expect(within(secao).getByRole("heading", { level: 2, name: "Chaves cadastradas" })).toBeInTheDocument();
    const lista = await tabela();
    expect(secao).toContainElement(lista);
    expect(within(lista).getByTestId("chave-twilio_account_sid")).toHaveTextContent("Twilio: Account SID");
    expect(within(lista).getByTestId("chave-anthropic")).toHaveTextContent("Anthropic (Claude)");
    expect(secao.textContent).not.toMatch(/twilio_account_sid/);
    expect(within(lista).getAllByText("Não verificada")).toHaveLength(2);
  });

  it("\"Alterar\" abre a janela com o nome legível no título", async () => {
    banco.linhas = [{ service_name: "twilio_auth_token", label: "twilio_auth_token", is_active: true }];
    montar();
    await escolherNoMenu("chave-alterar");
    expect(await screen.findByRole("dialog", { name: "Alterar a chave: Twilio: Auth Token" })).toBeInTheDocument();
  });

  it("a linha abre o \"Alterar\" da chave dela", async () => {
    banco.linhas = [
      { service_name: "twilio_auth_token", label: "twilio_auth_token", is_active: true },
      { service_name: "anthropic", label: "anthropic", is_active: true },
    ];
    montar();
    fireEvent.click(within(await tabela()).getByRole("button", { name: "Anthropic (Claude)" }));
    expect(await screen.findByRole("dialog", { name: "Alterar a chave: Anthropic (Claude)" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Serviço")).toBeNull();
  });
});

describe("ApiKeysList: a seção sempre à vista", () => {
  it("sem chave, mostra o vazio do kit, e o \"Nova chave\" fica no topo da seção", async () => {
    banco.linhas = [];
    montar();
    const secao = screen.getByTestId("chaves-cadastradas");
    expect(await within(secao).findByRole("heading", { level: 3, name: "Nenhuma chave cadastrada" })).toBeInTheDocument();
    expect(within(secao).queryByRole("table")).toBeNull();
    // O "Nova chave" é a ação do CartaoTopo da seção, ao lado do título.
    const topo = within(secao).getByRole("heading", { level: 2, name: "Chaves cadastradas" }).closest("header")!;
    const nova = within(topo).getByTestId("nova-chave-api");
    expect(nova).toHaveTextContent("Nova chave");
    fireEvent.click(nova);
    expect(await screen.findByRole("dialog", { name: "Nova chave" })).toBeInTheDocument();
  });

  it("a \"Nova chave\" de um serviço que já está na lista avisa que trocou a de antes", async () => {
    m.invoke.mockResolvedValue({ data: { success: true }, error: null });
    montar();
    await tabela();
    fireEvent.click(screen.getByTestId("nova-chave-api"));
    const janela = await screen.findByRole("dialog", { name: "Nova chave" });
    fireEvent.change(within(janela).getByLabelText("Serviço"), { target: { value: "anthropic" } });
    fireEvent.change(within(janela).getByLabelText("Chave de API"), { target: { value: "sk-ant-nova" } });
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(m.success).toHaveBeenCalledWith("Chave trocada. A de antes deixou de valer."));
  });

  it("com chave, o \"Nova chave\" continua no topo da seção", async () => {
    montar();
    await tabela();
    const topo = screen.getByRole("heading", { level: 2, name: "Chaves cadastradas" }).closest("header")!;
    expect(within(topo).getByTestId("nova-chave-api")).toBeInTheDocument();
  });

  it("a leitura que falha mostra o erro com \"Tentar de novo\", não o vazio", async () => {
    banco.erro = { message: "sem rede" };
    montar();
    const erro = await screen.findByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as chaves");
    expect(screen.queryByText("Nenhuma chave cadastrada")).toBeNull();
    // Tentar de novo relê: com o banco de volta, a lista aparece.
    banco.erro = null;
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(within(await tabela()).getByTestId("chave-anthropic")).toBeInTheDocument();
  });
});

describe("ApiKeysList: a chave de cada sistema da empresa", () => {
  const CONEXOES = [
    { service_name: "conexao_1a2b3c4d", label: "Bling (conexão)", is_active: true },
    { service_name: "conexao_5e6f7a8b", label: "Omie (conexão)", is_active: true },
  ];

  it("com o nome do sistema que a página sabe; o título do \"Alterar\" diz o mesmo", async () => {
    banco.linhas = CONEXOES;
    montar({ conexao_1a2b3c4d: "Bling" });
    const lista = await tabela();
    expect(within(lista).getByTestId("chave-conexao_1a2b3c4d")).toHaveTextContent("Sistema da empresa: Bling");
    // Sem o nome, o fim do id: duas chaves diferentes nunca têm o mesmo nome.
    expect(within(lista).getByTestId("chave-conexao_5e6f7a8b")).toHaveTextContent("Sistema da empresa (5e6f7a8b)");
    fireEvent.click(within(lista).getByRole("button", { name: "Sistema da empresa: Bling" }));
    expect(await screen.findByRole("dialog", { name: "Alterar a chave: Sistema da empresa: Bling" })).toBeInTheDocument();
  });

  it("sem os nomes, cada chave leva o fim do id dela", async () => {
    banco.linhas = CONEXOES;
    montar();
    const lista = await tabela();
    const nomes = within(lista).getAllByRole("button", { name: /^Sistema da empresa/ }).map((b) => b.textContent);
    expect(nomes).toEqual(["Sistema da empresa (1a2b3c4d)", "Sistema da empresa (5e6f7a8b)"]);
  });
});

describe("ApiKeysList: remover", () => {
  it("pergunta antes, com \"Voltar\"; voltar não remove nada", async () => {
    montar();
    await escolherNoMenu("chave-remover");
    const pergunta = await screen.findByRole("alertdialog", { name: 'Remover a chave "Anthropic (Claude)"?' });
    expect(pergunta).toHaveTextContent("O que usa esta chave para de funcionar até você cadastrar outra.");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(m.invoke).not.toHaveBeenCalled();
  });

  it("confirmar remove pelo cofre e fecha, sem aviso de sucesso (a linha sai da lista)", async () => {
    m.invoke.mockResolvedValue({ data: { success: true }, error: null });
    montar();
    await escolherNoMenu("chave-remover");
    fireEvent.click(await screen.findByTestId("chave-remover-confirmar-sim"));
    await waitFor(() => expect(m.invoke).toHaveBeenCalledWith("delete-api-key", { body: { service_name: "anthropic" } }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(m.success).not.toHaveBeenCalled();
  });

  it("a falha avisa e a confirmação fica aberta", async () => {
    m.invoke.mockResolvedValue({ data: null, error: new Error("Sem rede.") });
    montar();
    await escolherNoMenu("chave-remover");
    fireEvent.click(await screen.findByTestId("chave-remover-confirmar-sim"));
    await waitFor(() => expect(m.error).toHaveBeenCalled());
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});
