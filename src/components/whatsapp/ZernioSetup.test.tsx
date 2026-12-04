import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZernioSetup } from "./ZernioSetup";

const { verificar, conectar, toast, contas, config, ouvinte } = vi.hoisted(() => ({
  verificar: vi.fn(),
  conectar: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  // O que o useZernioAccounts devolve; cada teste troca o que precisa.
  contas: { data: [] as unknown[] | undefined, isFetching: false, refetch: vi.fn(), error: null as Error | null },
  // A config salva (null = ainda não tem Zernio).
  config: { data: null as { id: string } | null },
  // O aviso da aba do login (BroadcastChannel), capturado para o teste disparar.
  ouvinte: { cb: null as null | ((r: { ok: boolean; platform: string; username?: string }) => void) },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/settings/ApiKeyTutorialDialog", () => ({ ApiKeyTutorialDialog: () => null }));
vi.mock("@/lib/conexaoZernio", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/conexaoZernio")>()),
  ouvirConexaoZernio: (cb: (r: { ok: boolean; platform: string }) => void) => { ouvinte.cb = cb; return () => { ouvinte.cb = null; }; },
}));
vi.mock("@/hooks/useZernioConfig", () => ({
  useZernioConfig: () => config,
  useSaveZernioConfig: () => ({ mutateAsync: verificar, isPending: false }),
  useZernioAccounts: () => contas,
  useConnectZernioChannel: () => ({ mutateAsync: conectar, isPending: false }),
}));

/** Uma aba aberta por window.open: guarda a ordem do que o código faz com ela. */
function abaFalsa() {
  const eventos: string[] = [];
  const janela = {
    opener: {} as unknown,
    location: {} as { href?: string },
    document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
    close: vi.fn(() => { eventos.push("close"); }),
  };
  Object.defineProperty(janela.location, "href", { set(v: string) { eventos.push(`href=${v}`); }, get() { return ""; } });
  Object.defineProperty(janela, "opener", { set(v: unknown) { eventos.push(v === null ? "opener=null" : "opener=?"); }, get() { return {}; } });
  return { janela: janela as unknown as Window, eventos };
}

beforeEach(() => {
  vi.clearAllMocks();
  contas.data = [];
  contas.error = null;
  contas.isFetching = false;
  config.data = null;
  ouvinte.cb = null;
});

describe("ZernioSetup", () => {
  it("a chave vai mascarada para a verificação; recusada, o erro fica na tela e a pessoa não sai das credenciais", async () => {
    verificar.mockRejectedValue(new Error("O Zernio recusou a API Key. Confira a chave no painel do Zernio (Dashboard › API Keys)."));
    render(<ZernioSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    const chave = screen.getByTestId("zernio-api-key");
    expect(chave).toHaveAttribute("type", "password");
    expect(chave).toHaveAttribute("autocomplete", "off");
    fireEvent.change(chave, { target: { value: "zk_errada" } });
    fireEvent.change(screen.getByTestId("zernio-profile-id"), { target: { value: "perfil-1" } });
    fireEvent.click(screen.getByTestId("zernio-verify"));

    // A verificação recebe o que foi digitado (e é ela quem grava, só se o Zernio aceitar).
    await waitFor(() => expect(verificar).toHaveBeenCalledWith({ api_key: "zk_errada", profile_id: "perfil-1" }));
    expect(await screen.findByTestId("zernio-erro")).toHaveTextContent("recusou a API Key");
    expect(screen.getByTestId("zernio-verify")).toBeInTheDocument();
    expect(screen.queryByText("Selecione os canais que deseja ativar")).not.toBeInTheDocument();

    // Mexer na chave limpa o erro antigo.
    fireEvent.change(chave, { target: { value: "zk_live_outra" } });
    expect(screen.queryByTestId("zernio-erro")).not.toBeInTheDocument();
  });

  it("chave aceita: diz quantas contas o perfil tem e passa aos canais", async () => {
    verificar.mockResolvedValue({ ok: true, contas: 2, webhook: { url: "https://x/functions/v1/zernio-webhook", atualizado: false } });
    render(<ZernioSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    fireEvent.change(screen.getByTestId("zernio-api-key"), { target: { value: "zk_live_certa" } });
    fireEvent.change(screen.getByTestId("zernio-profile-id"), { target: { value: "perfil-1" } });
    fireEvent.click(screen.getByTestId("zernio-verify"));
    expect(await screen.findByText("Selecione os canais que deseja ativar")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Chave aceita: 2 conta(s) nesse perfil. Agora ative os canais.");
  });
});

describe("ZernioSetup — Conectar abre o login em outra aba", () => {
  const renderizarCanais = () => {
    verificar.mockResolvedValue({ ok: true, contas: 0, webhook: { url: "https://x/functions/v1/zernio-webhook", atualizado: false } });
    render(<ZernioSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    fireEvent.change(screen.getByTestId("zernio-api-key"), { target: { value: "zk_live_certa" } });
    fireEvent.change(screen.getByTestId("zernio-profile-id"), { target: { value: "perfil-1" } });
    fireEvent.click(screen.getByTestId("zernio-verify"));
    return screen.findByText("Selecione os canais que deseja ativar");
  };

  it("aponta a URL do Zernio na aba já aberta e só depois solta o opener (a ordem inversa é bloqueada em iframe com sandbox)", async () => {
    await renderizarCanais();
    const { janela, eventos } = abaFalsa();
    const open = vi.spyOn(window, "open").mockReturnValue(janela);
    conectar.mockResolvedValue("https://zernio.com/connect/whatsapp/authorize?x=1");

    fireEvent.click(screen.getAllByRole("button", { name: /Conectar/ })[0]);

    await waitFor(() => expect(eventos).toContain("opener=null"));
    expect(open).toHaveBeenCalledWith("", "_blank");
    expect(conectar).toHaveBeenCalledWith("whatsapp");
    expect(eventos).toEqual(["href=https://zernio.com/connect/whatsapp/authorize?x=1", "opener=null"]);
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("em outra aba"));
    open.mockRestore();
  });

  it("se a function falhar, fecha a aba e mostra o motivo", async () => {
    await renderizarCanais();
    const { janela, eventos } = abaFalsa();
    const open = vi.spyOn(window, "open").mockReturnValue(janela);
    conectar.mockRejectedValue(new Error("O Profile ID salvo não existe no Zernio. Confira o _id do profile em Configurações › Canais."));

    fireEvent.click(screen.getAllByRole("button", { name: /Conectar/ })[0]);

    await waitFor(() => expect(eventos).toEqual(["close"]));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Profile ID"));
    open.mockRestore();
  });

  it("só oferece canais que o Zernio conecta pelo login e entrega no inbox", async () => {
    await renderizarCanais();
    for (const nome of ["WhatsApp", "Instagram Direct", "Facebook Messenger", "X (Twitter)", "TikTok", "Reddit"]) {
      expect(screen.getByText(nome)).toBeInTheDocument();
    }
    for (const nome of ["Telegram", "YouTube", "Bluesky DMs", "Threads DMs"]) {
      expect(screen.queryByText(nome)).not.toBeInTheDocument();
    }
    expect(screen.getByTestId("zernio-outros-canais")).toHaveTextContent("Telegram e Bluesky");
  });
});

describe("ZernioSetup — Continuar só com canal conectado", () => {
  const conta = (platform: string, extra: Record<string, unknown> = {}) => ({
    id: `acc-${platform}`, platform, username: "loja", displayName: "Loja", profilePicture: null,
    isActive: true, needsReconnection: false, ...extra,
  });
  const irAosCanais = async (onConnected = vi.fn()) => {
    verificar.mockResolvedValue({ ok: true, contas: 0, webhook: { url: "https://x/functions/v1/zernio-webhook", atualizado: false } });
    render(<ZernioSetup onConnected={onConnected} onBack={vi.fn()} />);
    fireEvent.change(screen.getByTestId("zernio-api-key"), { target: { value: "zk_live_certa" } });
    fireEvent.change(screen.getByTestId("zernio-profile-id"), { target: { value: "perfil-1" } });
    fireEvent.click(screen.getByTestId("zernio-verify"));
    await screen.findByText("Selecione os canais que deseja ativar");
    return onConnected;
  };

  it("só a chave aceita, sem canal: Continuar fica desligado, com o aviso, e não dá como conectado", async () => {
    const onConnected = await irAosCanais();
    const continuar = screen.getByTestId("zernio-continuar");
    expect(continuar).toBeDisabled();
    expect(screen.getByTestId("zernio-falta-canal")).toHaveTextContent("Conecte pelo menos um canal para continuar. Já conectou? Clique em Atualizar.");
    expect(continuar).toHaveAttribute("aria-describedby", "zernio-falta-canal");
    fireEvent.click(continuar);
    expect(onConnected).not.toHaveBeenCalled();
  });

  it("com um canal conectado: mostra Conectado e o Continuar segue", async () => {
    contas.data = [conta("whatsapp")];
    const onConnected = await irAosCanais();
    expect(screen.getByText("Conectado")).toBeInTheDocument();
    expect(screen.queryByTestId("zernio-falta-canal")).not.toBeInTheDocument();
    const continuar = screen.getByTestId("zernio-continuar");
    expect(continuar).toBeEnabled();
    expect(continuar).not.toHaveAttribute("aria-describedby");
    fireEvent.click(continuar);
    expect(onConnected).toHaveBeenCalledTimes(1);
  });

  it("conta só de publicação (LinkedIn, YouTube) não é canal de atendimento: não libera", async () => {
    contas.data = [conta("linkedin"), conta("youtube"), conta("pinterest")];
    await irAosCanais();
    expect(screen.getByTestId("zernio-continuar")).toBeDisabled();
    expect(screen.getByTestId("zernio-falta-canal")).toBeInTheDocument();
    expect(screen.queryByTestId("zernio-fora-da-grade")).not.toBeInTheDocument();
  });

  it("canal de atendimento fora da grade (Telegram) libera e aparece numa linha", async () => {
    contas.data = [conta("telegram")];
    await irAosCanais();
    expect(screen.getByTestId("zernio-continuar")).toBeEnabled();
    expect(screen.getByTestId("zernio-fora-da-grade")).toHaveTextContent("Também conectado no Zernio: Telegram.");
  });

  it("conta que pede reconexão ou inativa não conta como conectada", async () => {
    contas.data = [conta("whatsapp", { needsReconnection: true }), conta("instagram", { isActive: false })];
    await irAosCanais();
    expect(screen.queryByText("Conectado")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reconectar/ })).toBeInTheDocument();
    expect(screen.getByTestId("zernio-continuar")).toBeDisabled();
  });

  it("enquanto a lista carrega: diz que está buscando, sem o aviso de falta de canal", async () => {
    contas.data = undefined;
    await irAosCanais();
    expect(screen.getByTestId("zernio-buscando")).toHaveTextContent("Buscando os canais conectados…");
    expect(screen.queryByTestId("zernio-falta-canal")).not.toBeInTheDocument();
    const continuar = screen.getByTestId("zernio-continuar");
    expect(continuar).toBeDisabled();
    expect(continuar).toHaveAttribute("aria-describedby", "zernio-buscando");
  });

  it("falha ao listar os canais: mostra o motivo, aponta Atualizar e Voltar, e não deixa seguir", async () => {
    contas.data = undefined;
    contas.error = new Error("O Zernio recusou a API Key salva.");
    await irAosCanais();
    const erro = screen.getByTestId("zernio-erro-contas");
    expect(erro).toHaveTextContent("O Zernio recusou a API Key salva. Clique em Atualizar, ou em Voltar para trocar a chave.");
    expect(erro).toHaveAttribute("role", "alert");
    const continuar = screen.getByTestId("zernio-continuar");
    expect(continuar).toBeDisabled();
    expect(continuar).toHaveAttribute("aria-describedby", "zernio-erro-contas");
  });

  it("quem já tem a chave salva cai direto nos canais, e sem canal também não segue", async () => {
    config.data = { id: "cfg-1" };
    const onConnected = vi.fn();
    render(<ZernioSetup onConnected={onConnected} onBack={vi.fn()} />);
    expect(await screen.findByText("Selecione os canais que deseja ativar")).toBeInTheDocument();
    expect(verificar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("zernio-continuar"));
    expect(onConnected).not.toHaveBeenCalled();
  });

  it("o aviso da aba do login atualiza a lista sozinho", async () => {
    await irAosCanais();
    await waitFor(() => expect(ouvinte.cb).not.toBeNull());
    act(() => ouvinte.cb!({ ok: true, platform: "whatsapp", username: "loja" }));
    expect(contas.refetch).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("WhatsApp conectado (loja).");
  });
});

describe("ZernioSetup: acabamento do kit", () => {
  it("chave recusada: o aviso de erro do kit, com título e a causa", async () => {
    verificar.mockRejectedValue(new Error("O Zernio recusou a API Key."));
    render(<ZernioSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    fireEvent.change(screen.getByTestId("zernio-api-key"), { target: { value: "zk_errada" } });
    fireEvent.change(screen.getByTestId("zernio-profile-id"), { target: { value: "perfil-1" } });
    fireEvent.click(screen.getByTestId("zernio-verify"));
    const alerta = within(await screen.findByTestId("zernio-erro")).getByRole("alert");
    expect(alerta).toHaveTextContent("A chave não foi aceita");
    expect(alerta).toHaveTextContent("O Zernio recusou a API Key.");
  });

  it("a dica do Profile ID fica ligada ao campo (no “Onde acho?”), sem travessão na tela", () => {
    render(<ZernioSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByTestId("zernio-profile-id")).toHaveAttribute("aria-describedby", "zernio_profile_id_ajuda");
    expect(document.getElementById("zernio_profile_id_ajuda")).toHaveTextContent("A chave é testada no Zernio antes de ser guardada.");
    fireEvent.click(screen.getByTestId("onde-acho-zernio_profile_id_onde"));
    expect(screen.getByTestId("zernio-profile-id")).toHaveAttribute("aria-describedby", "zernio_profile_id_onde zernio_profile_id_ajuda");
    expect(document.getElementById("zernio_profile_id_onde")).toHaveTextContent(
      "Em Dashboard › Profiles, copie o _id do perfil que vai atender. São 24 letras e números.",
    );
    expect(document.body.textContent).not.toContain("—");
  });

  it("atualizando a lista: “Atualizar” mostra que está trabalhando e não busca de novo", async () => {
    config.data = { id: "cfg-1" };
    contas.isFetching = true;
    render(<ZernioSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    const atualizar = await screen.findByRole("button", { name: "Atualizar" });
    expect(atualizar).toHaveAttribute("aria-busy", "true");
    fireEvent.click(atualizar);
    expect(contas.refetch).not.toHaveBeenCalled();
  });

  it("os canais são uma lista com nome, e o conectado aparece como estado, não como botão", async () => {
    config.data = { id: "cfg-1" };
    contas.data = [{ id: "a", platform: "whatsapp", username: "loja", displayName: "Loja", profilePicture: null, isActive: true, needsReconnection: false }];
    render(<ZernioSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    const lista = await screen.findByRole("list", { name: "Canais do Zernio" });
    expect(within(lista).getAllByRole("listitem")).toHaveLength(6);
    expect(within(lista).getByText("Conectado").closest("button")).toBeNull();
    expect(within(lista).getAllByRole("button", { name: "Conectar" })).toHaveLength(5);
  });
});


describe("ZernioSetup: guia no assistente “Configurar WhatsApp”", () => {
  const fala = () => screen.getByTestId("guia-fala");
  const passoAtual = () => within(screen.getByTestId("guia-passos")).getByRole("listitem", { current: "step" });

  it("guiado, sem a Zernio salva: primeiro o “Antes de começar”, com a conta a criar; depois a chave", () => {
    const onBack = vi.fn();
    render(<ZernioSetup guiado onConnected={vi.fn()} onBack={onBack} />);
    expect(screen.getByTestId("zernio-antes")).toBeInTheDocument();
    expect(passoAtual()).toHaveTextContent("Antes de começar");
    expect(fala()).toHaveTextContent("Com a Zernio, você conecta o WhatsApp e outras redes sem servidor e sem mexer no painel da Meta.");
    const itens = within(screen.getByTestId("guia-antes")).getAllByRole("listitem");
    expect(itens).toHaveLength(2);
    expect(itens[0]).toHaveTextContent("Uma conta na Zernio");
    expect(itens[1]).toHaveTextContent("Acesso à conta que vai atender");
    const criar = screen.getByRole("link", { name: /Criar conta na Zernio/ });
    expect(criar).toHaveAttribute("href", "https://zernio.com");
    expect(criar).toHaveAttribute("target", "_blank");
    expect(criar.getAttribute("rel")).toContain("noopener");
    expect(screen.queryByTestId("zernio-api-key")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Tenho a conta, continuar" }));
    expect(screen.getByTestId("zernio-api-key")).toBeInTheDocument();
    expect(passoAtual()).toHaveTextContent("Chave da Zernio");
    expect(fala()).toHaveTextContent("Cole a chave e o Profile ID do painel da Zernio. Cada campo tem um “Onde acho?”.");

    // O "Voltar" da chave volta ao "Antes de começar"; o de lá, ao provedor.
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByTestId("zernio-antes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("no onboarding (sem guiado): direto à chave, sem passos, sem fala e sem “Antes de começar”", () => {
    render(<ZernioSetup onConnected={vi.fn()} />);
    expect(screen.getByTestId("zernio-api-key")).toBeInTheDocument();
    expect(screen.queryByTestId("guia-passos")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-fala")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-antes")).not.toBeInTheDocument();
  });

  it("guiado com a Zernio já salva: direto aos canais, com a fala do primeiro canal", async () => {
    config.data = { id: "cfg-1" };
    render(<ZernioSetup guiado onConnected={vi.fn()} onBack={vi.fn()} />);
    expect(await screen.findByText("Selecione os canais que deseja ativar")).toBeInTheDocument();
    expect(screen.queryByTestId("zernio-antes")).not.toBeInTheDocument();
    expect(passoAtual()).toHaveTextContent("Canais");
    expect(fala()).toHaveTextContent("Agora, o canal. Comece pelo WhatsApp: abre uma aba da Zernio, você entra na conta e volta para cá.");
    expect(screen.getByTestId("zernio-o-que-acontece")).toHaveTextContent(
      "O que acontece na aba da Zernio: você entra na conta da rede, escolhe o número ou a conta que vai atender e autoriza. Depois, é só voltar para esta aba.",
    );
  });

  it("com um canal conectado, a fala oferece ligar mais um", async () => {
    config.data = { id: "cfg-1" };
    contas.data = [{ id: "a", platform: "whatsapp", username: "loja", displayName: "Loja", profilePicture: null, isActive: true, needsReconnection: false }];
    render(<ZernioSetup guiado onConnected={vi.fn()} onBack={vi.fn()} />);
    await screen.findByText("Selecione os canais que deseja ativar");
    expect(fala()).toHaveTextContent("Pronto. Quer ligar mais um canal?");
  });

  it("“Onde acho?” da chave abre e fecha a dica, ligada ao campo", () => {
    render(<ZernioSetup onConnected={vi.fn()} />);
    const botao = screen.getByTestId("onde-acho-zernio_api_key_onde");
    expect(botao).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("zernio-api-key")).not.toHaveAttribute("aria-describedby");
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("zernio_api_key_onde")).toHaveTextContent(
      "No painel da Zernio, abra Dashboard › API Keys e crie uma chave completa (começa com sk_). Se for restrita (zrk_), ela precisa dos grupos accounts, webhooks e messages.",
    );
    expect(screen.getByTestId("zernio-api-key")).toHaveAttribute("aria-describedby", "zernio_api_key_onde");
    fireEvent.click(botao);
    expect(document.getElementById("zernio_api_key_onde")).toBeNull();
  });
});

describe("ZernioSetup: a espera do login, a aba bloqueada e o login que não conectou", () => {
  const conta = (platform: string) => ({
    id: `acc-${platform}`, platform, username: "loja", displayName: "Loja", profilePicture: null, isActive: true, needsReconnection: false,
  });
  const abrirCanais = async (guiado = false) => {
    config.data = { id: "cfg-1" };
    const tela = render(<ZernioSetup guiado={guiado} onConnected={vi.fn()} onBack={vi.fn()} />);
    await screen.findByText("Selecione os canais que deseja ativar");
    return tela;
  };
  const linhaDo = (platform: string) => screen.getByTestId(`zernio-canal-${platform}`);

  it("login aberto: a linha diz “Esperando o login”, a espera ao vivo aparece e a fala muda; “Abrir de novo” abre outra aba", async () => {
    await abrirCanais(true);
    const { janela } = abaFalsa();
    const open = vi.spyOn(window, "open").mockReturnValue(janela);
    conectar.mockResolvedValue("https://zernio.com/connect/whatsapp/authorize?x=1");

    fireEvent.click(within(linhaDo("whatsapp")).getByRole("button", { name: "Conectar" }));

    const espera = await screen.findByTestId("zernio-espera-login");
    expect(espera).toHaveTextContent("Esperando você entrar na conta do WhatsApp…");
    expect(espera).toHaveTextContent("Quando o login terminar na outra aba, esta tela muda sozinha.");
    expect(espera).toHaveAttribute("role", "status");
    expect(linhaDo("whatsapp")).toHaveTextContent("Esperando o login");
    expect(within(linhaDo("whatsapp")).queryByRole("button")).toBeNull();
    expect(screen.getByTestId("guia-fala")).toHaveTextContent("Entre na conta do WhatsApp na aba da Zernio. Quando terminar, esta tela muda sozinha.");

    fireEvent.click(screen.getByTestId("zernio-abrir-de-novo"));
    await waitFor(() => expect(conectar).toHaveBeenCalledTimes(2));
    expect(open).toHaveBeenCalledTimes(2);
    expect(conectar).toHaveBeenLastCalledWith("whatsapp");
    open.mockRestore();
  });

  it("o aviso da aba (conectou) tira a espera", async () => {
    await abrirCanais();
    const { janela } = abaFalsa();
    const open = vi.spyOn(window, "open").mockReturnValue(janela);
    conectar.mockResolvedValue("https://zernio.com/connect/instagram/authorize");
    fireEvent.click(within(linhaDo("instagram")).getByRole("button", { name: "Conectar" }));
    await screen.findByTestId("zernio-espera-login");
    expect(screen.getByTestId("zernio-espera-login")).toHaveTextContent("Esperando você entrar na conta do Instagram…");
    act(() => ouvinte.cb!({ ok: true, platform: "instagram", username: "loja" }));
    expect(screen.queryByTestId("zernio-espera-login")).not.toBeInTheDocument();
    open.mockRestore();
  });

  it("a conta aparece na lista conectada: a espera some mesmo sem o aviso da aba", async () => {
    const { rerender } = await abrirCanais();
    const { janela } = abaFalsa();
    const open = vi.spyOn(window, "open").mockReturnValue(janela);
    conectar.mockResolvedValue("https://zernio.com/connect/whatsapp/authorize");
    fireEvent.click(within(linhaDo("whatsapp")).getByRole("button", { name: "Conectar" }));
    await screen.findByTestId("zernio-espera-login");
    contas.data = [conta("whatsapp")];
    rerender(<ZernioSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    expect(screen.queryByTestId("zernio-espera-login")).not.toBeInTheDocument();
    expect(linhaDo("whatsapp")).toHaveTextContent("Conectado");
    open.mockRestore();
  });

  it("aba bloqueada pelo navegador: a página não sai daqui; o aviso abre a aba pelo clique da pessoa", async () => {
    await abrirCanais();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    conectar.mockResolvedValue("https://zernio.com/connect/whatsapp/authorize?x=1");
    fireEvent.click(within(linhaDo("whatsapp")).getByRole("button", { name: "Conectar" }));

    const aviso = await screen.findByTestId("zernio-aba-bloqueada");
    const alerta = within(aviso).getByRole("alert");
    expect(alerta).toHaveTextContent("O navegador bloqueou a aba da Zernio");
    expect(alerta).toHaveTextContent("Clique no botão abaixo: a aba abre pelo seu clique.");
    expect(screen.getByText("Selecione os canais que deseja ativar")).toBeInTheDocument();

    const { janela, eventos } = abaFalsa();
    open.mockReturnValue(janela);
    fireEvent.click(within(aviso).getByRole("button", { name: "Abrir a aba da Zernio" }));
    expect(open).toHaveBeenLastCalledWith("https://zernio.com/connect/whatsapp/authorize?x=1", "_blank");
    expect(eventos).toEqual(["opener=null"]);
    expect(screen.queryByTestId("zernio-aba-bloqueada")).not.toBeInTheDocument();
    expect(screen.getByTestId("zernio-espera-login")).toHaveTextContent("Esperando você entrar na conta do WhatsApp…");
    open.mockRestore();
  });

  it("login que voltou sem conectar: além do toast, o motivo e o próximo passo ficam na tela até tentar de novo", async () => {
    await abrirCanais();
    await waitFor(() => expect(ouvinte.cb).not.toBeNull());
    act(() => ouvinte.cb!({ ok: false, platform: "whatsapp" }));
    expect(toast.error).toHaveBeenCalledWith("O Zernio não conectou o WhatsApp.");
    const falha = screen.getByTestId("zernio-falha-login");
    expect(within(falha).getByRole("alert")).toHaveTextContent("A Zernio não conectou o WhatsApp");
    expect(falha).toHaveTextContent(
      "O login foi cancelado ou a conta não deu a permissão. Clique em Conectar de novo e, na aba da Zernio, autorize tudo o que ela pedir.",
    );

    const { janela } = abaFalsa();
    const open = vi.spyOn(window, "open").mockReturnValue(janela);
    conectar.mockResolvedValue("https://zernio.com/connect/whatsapp/authorize");
    fireEvent.click(within(linhaDo("whatsapp")).getByRole("button", { name: "Conectar" }));
    expect(screen.queryByTestId("zernio-falha-login")).not.toBeInTheDocument();
    await screen.findByTestId("zernio-espera-login");
    open.mockRestore();
  });
});
