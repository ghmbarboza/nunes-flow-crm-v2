// Configurações › Canais › Contas conectadas: uma linha por conta dentro de um
// cartão, o estado com o `Estado` do kit, as ações no "..." da linha, desligar
// com confirmação e sem aviso de sucesso quando a linha já mostra o resultado.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { ChannelAccountsPanel } from "./ChannelAccountsPanel";
import type { ContaDeCanal } from "@/hooks/useChannelAccounts";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/components/whatsapp/ProviderWizard", () => ({
  ProviderWizard: ({ inicial }: { inicial?: { provider: string; instanciaId?: string | null } }) => (
    <div data-testid="assistente-de-conexao" data-provider={inicial?.provider ?? ""} data-instancia={inicial?.instanciaId ?? ""} />
  ),
}));

const banco = vi.hoisted(() => ({
  contas: [] as unknown[],
  carregando: false,
  erro: null as Error | null,
  admin: true,
  atualizar: vi.fn(),
  avisos: vi.fn(),
  desligar: vi.fn(),
  religar: vi.fn(),
  refetch: vi.fn(),
  pedeLogin: new Set<string>(),
  zernio: null as null | { id: string },
}));

vi.mock("@/hooks/useZernioConfig", () => ({
  useZernioPedeLogin: () => banco.pedeLogin,
  useZernioConfig: () => ({ data: banco.zernio }),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: banco.admin }) }));
vi.mock("@/hooks/useChannelAccounts", async (original) => {
  const real = await original<typeof import("@/hooks/useChannelAccounts")>();
  const mut = (fn: typeof banco.atualizar) => () => ({ mutateAsync: fn, isPending: false });
  return {
    ...real,
    useChannelAccounts: () => ({
      data: banco.contas, isLoading: banco.carregando, error: banco.erro, refetch: banco.refetch, isFetching: false,
    }),
    useUpdateChannelAccount: mut(banco.atualizar),
    useSetNotificationsAccount: mut(banco.avisos),
    useDisconnectChannelAccount: mut(banco.desligar),
    useReactivateChannelAccount: mut(banco.religar),
  };
});

function conta(extra: Partial<ContaDeCanal> = {}): ContaDeCanal {
  return {
    id: "c1", label: "Comercial", detalhe: "+55 11 99999-0000", channel: "whatsapp", provider: "evolution",
    estado: "conectada", is_active: true, role: "ambos", ai_enabled: true, ai_instruction: "", ai_funnel_mode: "inherit",
    notifications_default: false, created_at: "2026-11-01T00:00:00Z",
    evolution_config_id: "e1", meta_config_id: "", zernio_account_id: "",
    ...extra,
  } as ContaDeCanal;
}

const abrir = (endereco = "/settings/canais") =>
  render(
    <MemoryRouter initialEntries={[endereco]}>
      <ChannelAccountsPanel />
    </MemoryRouter>,
  );

/** O menu do Radix abre pelo teclado no jsdom. */
const abrirMenu = (nome: string) =>
  fireEvent.keyDown(screen.getByRole("button", { name: `Mais ações de ${nome}` }), { key: "Enter" });

beforeEach(() => {
  banco.contas = [conta()];
  banco.carregando = false;
  banco.erro = null;
  banco.admin = true;
  banco.pedeLogin = new Set<string>();
  banco.zernio = null;
  for (const fn of [banco.atualizar, banco.avisos, banco.desligar, banco.religar, banco.refetch]) fn.mockReset().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
});

describe("Contas conectadas", () => {
  it("é uma seção do kit, com uma linha por conta numa lista", () => {
    abrir();
    const secao = screen.getByTestId("channel-accounts");
    expect(within(secao).getByRole("heading", { level: 2, name: "Contas conectadas" })).toBeInTheDocument();
    const lista = within(secao).getByRole("list", { name: "Contas ativas" });
    const linha = within(lista).getByTestId("channel-account-c1");
    expect(linha.tagName).toBe("LI");
    expect(linha).toHaveTextContent("Comercial");
    expect(linha).toHaveTextContent("Evolution API · WhatsApp · +55 11 99999-0000");
    expect(screen.getByTestId("channel-accounts-add")).toHaveTextContent("Adicionar canal");
  });

  it.each([
    ["conectada", "evolution", "Conectada", "sucesso"],
    ["aguardando", "evolution", "Falta ler o QR Code", "atencao"],
    ["desconectada", "evolution", "Desconectada", "erro"],
    ["aguardando", "meta_official", "Falta o webhook na Meta", "atencao"],
    // Um jeito que a tela não sabe explicar fica com o texto de sempre.
    ["aguardando", "zernio", "Aguardando pareamento", "atencao"],
  ])("o estado %s (%s) aparece com o Estado do kit: o texto diz, a cor reforça", (estado, provider, rotulo, tom) => {
    banco.contas = [conta({ estado, provider: provider as ContaDeCanal["provider"] })];
    abrir();
    const status = screen.getByTestId("status-conta");
    expect(status).toHaveTextContent(rotulo);
    expect(status.querySelector("[data-tom]")).toHaveAttribute("data-tom", tom);
  });

  it("conta desligada vai para Desligadas, com o estado neutro e Religar à vista", async () => {
    banco.contas = [conta(), conta({ id: "c2", label: "Loja", provider: "meta_official", is_active: false, estado: "desligada" })];
    abrir();
    const desligadas = screen.getByRole("list", { name: "Desligadas" });
    const linha = within(desligadas).getByTestId("channel-account-c2");
    expect(linha).toHaveAttribute("data-desligada");
    expect(within(linha).getByTestId("status-conta").querySelector("[data-tom]")).toHaveAttribute("data-tom", "neutro");
    fireEvent.click(within(linha).getByTestId("channel-account-reactivate"));
    await waitFor(() => expect(banco.religar).toHaveBeenCalledWith(expect.objectContaining({ id: "c2" })));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Evolution desligado volta pelo QR, que abre o assistente de conexão", () => {
    banco.contas = [conta({ is_active: false, estado: "desligada" })];
    abrir();
    fireEvent.click(screen.getByTestId("channel-account-reconnect"));
    expect(screen.getByTestId("channel-accounts-wizard")).toBeInTheDocument();
    expect(screen.getByTestId("assistente-de-conexao")).toBeInTheDocument();
  });

  it("API oficial esperando o webhook: Terminar a conexão abre o guia da Meta (Editar fica ao lado)", () => {
    banco.contas = [conta({ provider: "meta_official", estado: "aguardando", evolution_config_id: null, meta_config_id: "m1" })];
    abrir();
    expect(screen.getByTestId("channel-account-edit")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("channel-account-resolver"));
    expect(screen.getByTestId("assistente-de-conexao")).toHaveAttribute("data-provider", "meta_official");
  });

  it("Evolution que caiu: Reconectar pelo QR Code abre o QR da própria instância", () => {
    banco.contas = [conta({ estado: "desconectada" })];
    abrir();
    expect(screen.getByTestId("channel-account-resolver")).toHaveTextContent("Reconectar pelo QR Code");
    fireEvent.click(screen.getByTestId("channel-account-resolver"));
    const assistente = screen.getByTestId("assistente-de-conexao");
    expect(assistente).toHaveAttribute("data-provider", "evolution");
    expect(assistente).toHaveAttribute("data-instancia", "e1");
  });

  it("Evolution esperando o QR: Mostrar o QR Code", () => {
    banco.contas = [conta({ estado: "aguardando" })];
    abrir();
    expect(screen.getByTestId("channel-account-resolver")).toHaveTextContent("Mostrar o QR Code");
  });

  it("conta da Zernio que pede login de novo: o estado diz e Entrar de novo abre a Zernio", () => {
    banco.contas = [conta({ provider: "zernio", estado: "conectada", evolution_config_id: null, zernio_account_id: "z1" })];
    banco.pedeLogin = new Set(["z1"]);
    abrir();
    expect(screen.getByTestId("status-conta")).toHaveTextContent("Precisa entrar de novo");
    fireEvent.click(screen.getByTestId("channel-account-resolver"));
    expect(screen.getByTestId("assistente-de-conexao")).toHaveAttribute("data-provider", "zernio");
  });

  it("Zernio salva e nenhuma conta: a lista vazia diz o que falta e abre a Zernio", () => {
    banco.contas = [];
    banco.zernio = { id: "z" };
    abrir();
    expect(screen.getByText("Falta conectar um canal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("channel-accounts-add"));
    expect(screen.getByTestId("assistente-de-conexao")).toHaveAttribute("data-provider", "zernio");
  });

  it("conta conectada não mostra botão de pendência", () => {
    abrir();
    expect(screen.queryByTestId("channel-account-resolver")).not.toBeInTheDocument();
  });

  it("o endereço abre o guia no passo certo (o topo, o tour e o convite levam para cá)", () => {
    abrir("/settings/canais?guia=evolution&instancia=e9");
    const assistente = screen.getByTestId("assistente-de-conexao");
    expect(assistente).toHaveAttribute("data-provider", "evolution");
    expect(assistente).toHaveAttribute("data-instancia", "e9");
  });

  it("?guia=escolher abre o assistente na escolha do jeito de conectar", () => {
    abrir("/settings/canais?guia=escolher");
    expect(screen.getByTestId("assistente-de-conexao")).toHaveAttribute("data-provider", "");
  });

  it("quem não é admin não abre o guia pelo endereço", () => {
    banco.admin = false;
    abrir("/settings/canais?guia=meta_official");
    expect(screen.queryByTestId("assistente-de-conexao")).not.toBeInTheDocument();
  });

  it("o '...' da linha tem Usar para avisos e Desligar", () => {
    abrir();
    abrirMenu("Comercial");
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Usar para avisos", "Desligar"]);
  });

  it("Usar para avisos grava e não dá aviso de sucesso (o selo aparece na linha)", async () => {
    abrir();
    abrirMenu("Comercial");
    fireEvent.click(screen.getByRole("menuitem", { name: "Usar para avisos" }));
    await waitFor(() => expect(banco.avisos).toHaveBeenCalledWith("c1"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("a conta dos avisos mostra o selo e não oferece de novo", () => {
    banco.contas = [conta({ notifications_default: true })];
    abrir();
    expect(screen.getByTestId("channel-account-notifications-badge")).toHaveTextContent("Envia os avisos");
    abrirMenu("Comercial");
    expect(screen.queryByRole("menuitem", { name: "Usar para avisos" })).toBeNull();
  });

  it("Desligar pede confirmação; Voltar não desliga", async () => {
    abrir();
    abrirMenu("Comercial");
    fireEvent.click(screen.getByRole("menuitem", { name: "Desligar" }));
    const confirmacao = await screen.findByRole("alertdialog");
    expect(confirmacao).toHaveTextContent('Desligar "Comercial"?');
    expect(confirmacao.textContent).not.toMatch(/[—–]/);
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(banco.desligar).not.toHaveBeenCalled();
  });

  it("confirmar desliga a conta, sem aviso de sucesso (a linha vai para Desligadas)", async () => {
    abrir();
    abrirMenu("Comercial");
    fireEvent.click(screen.getByRole("menuitem", { name: "Desligar" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Desligar" }));
    await waitFor(() => expect(banco.desligar).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" })));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao desligar continua avisando", async () => {
    banco.desligar.mockRejectedValue(new Error("caiu"));
    abrir();
    abrirMenu("Comercial");
    fireEvent.click(screen.getByRole("menuitem", { name: "Desligar" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Desligar" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("caiu"));
  });

  it("o papel muda pela linha e não dá aviso de sucesso (o seletor mostra o novo)", async () => {
    abrir();
    fireEvent.change(screen.getByTestId("channel-account-role"), { target: { value: "passivo" } });
    await waitFor(() => expect(banco.atualizar).toHaveBeenCalledWith({ id: "c1", role: "passivo" }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Editar abre as regras do número com os campos do kit", () => {
    abrir();
    fireEvent.click(screen.getByTestId("channel-account-edit"));
    const janela = screen.getByRole("dialog");
    expect(within(janela).getByLabelText("Nome na tela")).toHaveValue("Comercial");
    expect(within(janela).getByLabelText("Instrução extra da IA neste número")).toBeInTheDocument();
    // O nome de cada escolha começa pelo rótulo à vista (quem usa comando de voz acha pelo que lê).
    expect(within(janela).getByRole("combobox", { name: "Como a IA age no funil" })).toHaveAttribute("id", "conta-modo");
    expect(within(janela).getByRole("combobox", { name: /^Papel/ })).toHaveAttribute("id", "conta-papel");
  });

  it("salvar as regras do número avisa 'Conta atualizada.' (a instrução e o modo não aparecem na linha)", async () => {
    abrir();
    fireEvent.click(screen.getByTestId("channel-account-edit"));
    const janela = screen.getByRole("dialog");
    fireEvent.change(within(janela).getByLabelText("Instrução extra da IA neste número"), { target: { value: "Só suporte." } });
    fireEvent.click(within(janela).getByTestId("channel-account-save"));
    await waitFor(() =>
      expect(banco.atualizar).toHaveBeenCalledWith({
        id: "c1", label: "Comercial", ai_instruction: "Só suporte.", ai_funnel_mode: "inherit", role: "ambos", ai_enabled: true,
      }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Conta atualizada."));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("erro ao salvar as regras do número avisa o erro, sem o de sucesso, e a janela fica", async () => {
    banco.atualizar.mockRejectedValue(new Error("sem permissão"));
    abrir();
    fireEvent.click(screen.getByTestId("channel-account-edit"));
    fireEvent.click(within(screen.getByRole("dialog")).getByTestId("channel-account-save"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("sem permissão"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("lista estreita: o interruptor da IA desce sem a margem de alinhar com o Select (que só vale lado a lado)", async () => {
    const { lerCss } = await import("@/test/css");
    const css = lerCss("components/settings/canais/Canais.module.css");
    const base = css.indexOf(".controles .interruptor {");
    const estreita = css.indexOf("@container canais-lista (max-width: 560px)", base);
    // A regra da lista estreita vem depois da de lado a lado, para valer sobre ela.
    expect(base).toBeGreaterThan(-1);
    expect(estreita).toBeGreaterThan(base);
    const bloco = css.slice(estreita, css.indexOf("\n}\n", estreita));
    expect(bloco).toMatch(/\.controles \{\s*flex-direction: column;/);
    expect(bloco).toMatch(/\.controles \.interruptor \{\s*margin-top: 0;/);
  });

  it("sem conta: o vazio que ensina, com o botão que abre o assistente", () => {
    banco.contas = [];
    abrir();
    expect(screen.getByRole("heading", { name: "Nenhum canal conectado" })).toBeInTheDocument();
    const adicionar = screen.getAllByTestId("channel-accounts-add");
    expect(adicionar).toHaveLength(1);
    fireEvent.click(adicionar[0]);
    expect(screen.getByTestId("channel-accounts-wizard")).toBeInTheDocument();
  });

  it("erro ao carregar: o aviso de erro do kit, com o testid que os e2e procuram", () => {
    banco.erro = new Error("sem rede");
    abrir();
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as contas");
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(banco.refetch).toHaveBeenCalled();
  });

  it("sem travessão nem inglês na tela", () => {
    banco.contas = [conta({ provider: "meta_official" })];
    abrir();
    const texto = screen.getByTestId("channel-accounts").textContent ?? "";
    expect(texto).not.toMatch(/[—–]/);
    expect(texto).toContain("API oficial da Meta");
  });
});
