import type { ReactElement, ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EvolutionSetup } from "./EvolutionSetup";

const { listar, conectar, toast, pendente, statusEvo, banco } = vi.hoisted(() => ({
  listar: vi.fn(),
  conectar: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  // O isPending de cada mutation; cada teste liga o que precisa.
  pendente: { listar: false, conectar: false },
  // O que o poll do status devolve (null = ainda nada).
  statusEvo: {
    data: null as null | undefined | { status: string; phone_number?: string | null; qr_code?: string | null },
    isFetchedAfterMount: true,
  },
  // A linha de evolution_configs que a instância reaberta lê (endereço e nome, nunca a chave).
  banco: {
    linha: null as null | { id: string; server_url: string; instance_name: string; status: string },
    colunas: [] as string[],
  },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/settings/ApiKeyTutorialDialog", () => ({ ApiKeyTutorialDialog: () => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: (colunas: string) => {
        banco.colunas.push(colunas);
        return { eq: () => ({ maybeSingle: async () => ({ data: banco.linha, error: null }) }) };
      },
    }),
  },
}));
vi.mock("@/hooks/useWhatsAppConfig", () => ({
  useConnectEvolution: () => ({ mutateAsync: conectar, isPending: pendente.conectar }),
  useEvolutionInstances: () => ({ mutateAsync: listar, isPending: pendente.listar }),
  useSyncEvolutionStatus: () => ({ mutate: vi.fn() }),
  useEvolutionStatus: () => statusEvo,
}));

beforeEach(() => {
  vi.clearAllMocks();
  pendente.listar = false;
  pendente.conectar = false;
  statusEvo.data = null;
  banco.linha = null;
  banco.colunas = [];
});

/** A tela lê a instância reaberta com o React Query: cada teste com o seu cliente. */
function renderizar(ui: ReactElement) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Envolve = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
  return render(ui, { wrapper: Envolve });
}

/** Preenche URL e chave e passa no "Testar conexão" com as instâncias dadas. */
async function chaveAceita(instancias: unknown[] = []) {
  listar.mockResolvedValue(instancias);
  fireEvent.change(screen.getByLabelText("URL do servidor Evolution"), { target: { value: "https://evo.exemplo.com" } });
  fireEvent.change(screen.getByTestId("evolution-api-key"), { target: { value: "chave-global" } });
  fireEvent.click(screen.getByTestId("evolution-test"));
  await screen.findByTestId("evolution-servidor-ok");
}

describe("EvolutionSetup", () => {
  it("a chave precisa ser aceita pelo servidor (Testar conexão) antes de criar ou escolher instância", async () => {
    listar.mockResolvedValue([]);
    renderizar(<EvolutionSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    const url = screen.getByLabelText("URL do servidor Evolution");
    const chave = screen.getByTestId("evolution-api-key");
    expect(chave).toHaveAttribute("type", "password");
    fireEvent.change(url, { target: { value: "https://evo.exemplo.com/manager" } });
    fireEvent.change(chave, { target: { value: "chave-global" } });

    // Sem testar, os caminhos ficam fechados.
    expect(screen.getByTestId("evolution-modo-create")).toBeDisabled();
    expect(screen.getByText("Teste a conexão para validar a chave antes de seguir.")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("evolution-test"));
    await waitFor(() => expect(listar).toHaveBeenCalledWith({ server_url: "https://evo.exemplo.com", api_key: "chave-global" }));
    await screen.findByTestId("evolution-servidor-ok");
    expect(screen.getByTestId("evolution-modo-create")).toBeEnabled();

    // Mudou a chave: o teste não vale mais.
    fireEvent.change(chave, { target: { value: "outra" } });
    expect(screen.getByTestId("evolution-modo-create")).toBeDisabled();
  });

  it("chave recusada fica na tela, com a causa", async () => {
    listar.mockRejectedValue(new Error("401: chave inválida"));
    renderizar(<EvolutionSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("URL do servidor Evolution"), { target: { value: "https://evo.exemplo.com" } });
    fireEvent.change(screen.getByTestId("evolution-api-key"), { target: { value: "errada" } });
    fireEvent.click(screen.getByTestId("evolution-test"));
    expect(await screen.findByTestId("evolution-erro-servidor")).toHaveTextContent("401: chave inválida");
    expect(screen.getByTestId("evolution-modo-create")).toBeDisabled();
  });

  it("textos curtos, sem travessão: a dica da URL (no “Onde acho?”) e a contagem de instâncias", async () => {
    renderizar(<EvolutionSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    expect(document.body.textContent).not.toContain("—");
    fireEvent.click(screen.getByTestId("onde-acho-server_url_onde"));
    expect(screen.getByLabelText("URL do servidor Evolution")).toHaveAttribute("aria-describedby", "server_url_onde");
    expect(document.getElementById("server_url_onde")).toHaveTextContent(
      "É o endereço que abre o painel da Evolution (o Manager), sem o /manager no fim. Ex.: https://evolution.suaempresa.com",
    );
    await chaveAceita([{ instance_name: "loja", state: "open", profile_name: null, phone_number: null }]);
    expect(screen.getByTestId("evolution-modo-existing")).toHaveTextContent("1 instância(s) neste servidor. Escolha uma para conectar ao CRM.");
    expect(document.body.textContent).not.toContain("—");
  });

  it("testando a chave: o botão mostra que está trabalhando e um segundo clique não testa de novo", () => {
    pendente.listar = true;
    renderizar(<EvolutionSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("URL do servidor Evolution"), { target: { value: "https://evo.exemplo.com" } });
    fireEvent.change(screen.getByTestId("evolution-api-key"), { target: { value: "chave-global" } });
    const testar = screen.getByTestId("evolution-test");
    expect(testar).toHaveAttribute("aria-busy", "true");
    fireEvent.click(testar);
    expect(listar).not.toHaveBeenCalled();
  });

  it("o modo escolhido fica marcado (aria-pressed) e abre os campos da nova instância", async () => {
    renderizar(<EvolutionSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    await chaveAceita();
    const criar = screen.getByTestId("evolution-modo-create");
    expect(criar).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(criar);
    expect(criar).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("evolution-modo-existing")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByLabelText("Nome da instância")).toBeInTheDocument();
  });

  it("falha ao criar a instância: o aviso de erro do kit fica na tela, com o título e a causa", async () => {
    conectar.mockRejectedValue(new Error("O servidor recusou o webhook."));
    renderizar(<EvolutionSetup onConnected={vi.fn()} onBack={vi.fn()} />);
    await chaveAceita();
    fireEvent.click(screen.getByTestId("evolution-modo-create"));
    fireEvent.change(screen.getByLabelText("Nome da instância"), { target: { value: "loja" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar e gerar QR" }));
    const erro = await screen.findByTestId("evolution-erro-conexao");
    const alerta = within(erro).getByRole("alert");
    expect(alerta).toHaveTextContent("Não foi possível conectar");
    expect(alerta).toHaveTextContent("O servidor recusou o webhook.");
  });

  it("número pareado: o aviso de sucesso com o número, e só então “Continuar”", async () => {
    conectar.mockResolvedValue({ instance_id: "i1", qr_code: null, status: "connecting", warning: null });
    const onConnected = vi.fn();
    const { rerender } = renderizar(<EvolutionSetup onConnected={onConnected} onBack={vi.fn()} />);
    await chaveAceita();
    fireEvent.click(screen.getByTestId("evolution-modo-create"));
    fireEvent.change(screen.getByLabelText("Nome da instância"), { target: { value: "loja" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar e gerar QR" }));
    await screen.findByTestId("evolution-credenciais-resumo");
    expect(screen.queryByRole("button", { name: "Continuar" })).not.toBeInTheDocument();

    statusEvo.data = { status: "connected", phone_number: "+55 11 99999-0000" };
    rerender(<EvolutionSetup onConnected={onConnected} onBack={vi.fn()} />);
    const ok = within(screen.getByTestId("evolution-conectado")).getByRole("status");
    expect(ok).toHaveTextContent("WhatsApp conectado");
    expect(ok).toHaveTextContent("+55 11 99999-0000");
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(onConnected).toHaveBeenCalledTimes(1);
  });
});

describe("EvolutionSetup: guia no assistente “Configurar WhatsApp”", () => {
  const fala = () => screen.getByTestId("guia-fala");
  const passoAtual = () => within(screen.getByTestId("guia-passos")).getByRole("listitem", { current: "step" });

  it("guiado: primeiro o “Antes de começar”, com o risco e a saída para a Zernio; depois o formulário", () => {
    const trocar = vi.fn();
    renderizar(<EvolutionSetup guiado onConnected={vi.fn()} onBack={vi.fn()} onTrocarParaZernio={trocar} />);
    const antes = screen.getByTestId("evolution-antes");
    expect(passoAtual()).toHaveTextContent("Antes de começar");
    expect(fala()).toHaveTextContent("Este jeito usa o número que você já tem, lendo um QR Code com o celular.");
    const itens = within(screen.getByTestId("guia-antes")).getAllByRole("listitem");
    expect(itens.map((i) => i.textContent)).toEqual([
      expect.stringContaining("Um servidor Evolution no ar"),
      expect.stringContaining("O celular com o número"),
      expect.stringContaining("Saber do risco"),
    ]);
    expect(itens[2].querySelector("[data-risco]")).not.toBeNull();
    expect(antes).toHaveTextContent("Não tem servidor Evolution? A Zernio conecta o WhatsApp sem servidor, pela conexão oficial.");
    expect(screen.queryByLabelText("URL do servidor Evolution")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("evolution-usar-zernio"));
    expect(trocar).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Tenho tudo, continuar" }));
    expect(screen.getByLabelText("URL do servidor Evolution")).toBeInTheDocument();
    expect(passoAtual()).toHaveTextContent("Servidor");
    expect(fala()).toHaveTextContent("O endereço e a chave do seu servidor. Eu testo os dois antes de seguir.");

    // O "Voltar" do formulário volta ao "Antes de começar".
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByTestId("evolution-antes")).toBeInTheDocument();
  });

  it("sem a troca para a Zernio, o texto da saída fica e o botão não aparece", () => {
    renderizar(<EvolutionSetup guiado onConnected={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByTestId("evolution-antes")).toHaveTextContent("Não tem servidor Evolution?");
    expect(screen.queryByTestId("evolution-usar-zernio")).not.toBeInTheDocument();
  });

  it("no onboarding (sem guiado): direto ao formulário, sem passos, sem fala e sem “Antes de começar”", () => {
    renderizar(<EvolutionSetup onConnected={vi.fn()} />);
    expect(screen.getByLabelText("URL do servidor Evolution")).toBeInTheDocument();
    expect(screen.queryByTestId("guia-passos")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-fala")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-antes")).not.toBeInTheDocument();
    // As dicas de campo valem nos dois.
    expect(screen.getByTestId("onde-acho-server_url_onde")).toBeInTheDocument();
    expect(screen.getByTestId("onde-acho-api_key_onde")).toBeInTheDocument();
  });

  it("“Onde acho?” abre e fecha a dica da chave, ligada ao campo", () => {
    renderizar(<EvolutionSetup onConnected={vi.fn()} />);
    const botao = screen.getByTestId("onde-acho-api_key_onde");
    expect(botao).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("api_key_onde")).toBeNull();
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("api_key_onde")).toHaveTextContent("É a AUTHENTICATION_API_KEY do servidor");
    expect(screen.getByTestId("evolution-api-key").getAttribute("aria-describedby")).toContain("api_key_onde");
    fireEvent.click(botao);
    expect(document.getElementById("api_key_onde")).toBeNull();
  });

  it("o endereço com /manager: o CRM tira e diz o que tirou; outro ajuste tem a frase genérica; mexer apaga a linha", async () => {
    listar.mockResolvedValue([]);
    renderizar(<EvolutionSetup onConnected={vi.fn()} />);
    const url = screen.getByLabelText("URL do servidor Evolution");
    fireEvent.change(url, { target: { value: "https://evo.exemplo.com/manager/" } });
    fireEvent.blur(url);
    expect(url).toHaveValue("https://evo.exemplo.com");
    expect(screen.getByTestId("evolution-url-ajustada")).toHaveTextContent("Tirei o /manager do fim. Aqui vai só o endereço do servidor.");

    fireEvent.change(url, { target: { value: "https://evo.exemplo.com/" } });
    expect(screen.queryByTestId("evolution-url-ajustada")).not.toBeInTheDocument();
    fireEvent.blur(url);
    expect(screen.getByTestId("evolution-url-ajustada")).toHaveTextContent("Ajustei o endereço: aqui vai só o endereço do servidor.");

    // Endereço já certo: nada a dizer.
    fireEvent.change(url, { target: { value: "https://outro.exemplo.com" } });
    fireEvent.blur(url);
    expect(screen.queryByTestId("evolution-url-ajustada")).not.toBeInTheDocument();
  });

  it("401 (a mensagem real da function): diz que parece a chave de uma instância e qual usar", async () => {
    listar.mockRejectedValue(new Error(
      "O servidor Evolution recusou a API Key (401). Use a chave GLOBAL do servidor, a mesma que abre o /manager.",
    ));
    renderizar(<EvolutionSetup onConnected={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("URL do servidor Evolution"), { target: { value: "https://evo.exemplo.com" } });
    fireEvent.change(screen.getByTestId("evolution-api-key"), { target: { value: "chave-da-instancia" } });
    fireEvent.click(screen.getByTestId("evolution-test"));
    const erro = await screen.findByTestId("evolution-erro-servidor");
    expect(erro).toHaveTextContent("recusou a API Key (401)");
    expect(within(erro).getByTestId("evolution-erro-proximo-passo")).toHaveTextContent(
      "Ela parece ser a chave de uma instância, não a global. Use a AUTHENTICATION_API_KEY, a mesma que abre o Manager.",
    );
  });

  it.each([
    "O servidor Evolution em https://evo.exemplo.com não respondeu a tempo.",
    "Não foi possível alcançar o servidor Evolution em https://evo.exemplo.com. Detalhe técnico: error sending request",
    "Falha ao listar instâncias. (HTTP 502)",
  ])("servidor sem resposta (%s): manda abrir o endereço no navegador", async (mensagem) => {
    listar.mockRejectedValue(new Error(mensagem));
    renderizar(<EvolutionSetup onConnected={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("URL do servidor Evolution"), { target: { value: "https://evo.exemplo.com" } });
    fireEvent.change(screen.getByTestId("evolution-api-key"), { target: { value: "chave" } });
    fireEvent.click(screen.getByTestId("evolution-test"));
    expect(await screen.findByTestId("evolution-erro-proximo-passo")).toHaveTextContent(
      "Abra o endereço no navegador para ver se o servidor está no ar. Se não abrir, fale com quem instalou a Evolution.",
    );
  });

  it("outro erro (sessão expirada, 403): só a causa, sem próximo passo inventado", async () => {
    listar.mockRejectedValue(new Error("O servidor Evolution não permitiu listar as instâncias com essa chave (403)."));
    renderizar(<EvolutionSetup onConnected={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("URL do servidor Evolution"), { target: { value: "https://evo.exemplo.com" } });
    fireEvent.change(screen.getByTestId("evolution-api-key"), { target: { value: "chave" } });
    fireEvent.click(screen.getByTestId("evolution-test"));
    await screen.findByTestId("evolution-erro-servidor");
    expect(screen.queryByTestId("evolution-erro-proximo-passo")).not.toBeInTheDocument();
  });

  it("guiado: a fala acompanha a instância (antes de escolher, criar e usar existente)", async () => {
    renderizar(<EvolutionSetup guiado onConnected={vi.fn()} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Tenho tudo, continuar" }));
    await chaveAceita([{ instance_name: "loja", state: "open", profile_name: null, phone_number: null }]);
    expect(passoAtual()).toHaveTextContent("Instância");
    expect(fala()).toHaveTextContent("Servidor respondeu e a chave foi aceita.");
    expect(fala()).toHaveTextContent("Crie uma nova ou use uma que já existe lá.");
    fireEvent.click(screen.getByTestId("evolution-modo-create"));
    expect(fala()).toHaveTextContent("Dê um nome para a instância. O nome de exibição é o que a equipe vê nas conversas.");
    fireEvent.click(screen.getByTestId("evolution-modo-existing"));
    await waitFor(() => expect(fala()).toHaveTextContent("Escolha a instância. Se ela já estiver conectada, entra direto."));
  });

  it("QR na tela: os três passos no celular e a espera ao vivo, sem o “Aguardando pareamento…” de antes", async () => {
    conectar.mockResolvedValue({ instance_id: "i1", qr_code: "QRBASE64", status: "connecting", warning: null });
    renderizar(<EvolutionSetup guiado onConnected={vi.fn()} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Tenho tudo, continuar" }));
    await chaveAceita();
    fireEvent.click(screen.getByTestId("evolution-modo-create"));
    fireEvent.change(screen.getByLabelText("Nome da instância"), { target: { value: "loja" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar e gerar QR" }));
    const qr = await screen.findByTestId("evolution-qr");
    const passos = within(screen.getByTestId("evolution-qr-passos")).getAllByRole("listitem");
    expect(passos).toHaveLength(3);
    expect(passos[0]).toHaveTextContent("No celular, abra o WhatsApp deste número.");
    expect(passos[1]).toHaveTextContent("Toque em Configurações › Aparelhos conectados. No Android: os três pontinhos no alto › Aparelhos conectados.");
    expect(passos[2]).toHaveTextContent("Toque em Conectar um aparelho e aponte a câmera para o código.");
    expect(within(qr).getByRole("img")).toHaveAttribute("src", "data:image/png;base64,QRBASE64");
    const espera = screen.getByTestId("evolution-espera-leitura");
    expect(espera).toHaveAttribute("role", "status");
    expect(espera).toHaveTextContent("Esperando a leitura do código…");
    expect(espera).toHaveTextContent("O código vale poucos segundos e se renova sozinho. Escaneie o que estiver na tela.");
    expect(screen.queryByText("Aguardando pareamento…")).not.toBeInTheDocument();
    expect(passoAtual()).toHaveTextContent("QR Code");
    expect(fala()).toHaveTextContent("Pegue o celular com este número e leia o código. Ele se renova sozinho aqui.");
  });

  it("sessão expirada: o aviso de hoje fica e a fala manda gerar outro", async () => {
    conectar.mockResolvedValue({ instance_id: "i1", qr_code: "QR", status: "connecting", warning: null });
    const { rerender } = renderizar(<EvolutionSetup guiado onConnected={vi.fn()} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Tenho tudo, continuar" }));
    await chaveAceita();
    fireEvent.click(screen.getByTestId("evolution-modo-create"));
    fireEvent.change(screen.getByLabelText("Nome da instância"), { target: { value: "loja" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar e gerar QR" }));
    await screen.findByTestId("evolution-qr");
    statusEvo.data = { status: "disconnected", qr_code: null };
    rerender(<EvolutionSetup guiado onConnected={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByTestId("evolution-qr-expirado")).toHaveTextContent("A sessão de pareamento expirou");
    expect(fala()).toHaveTextContent("O código parou de valer. Deixe o celular pronto e gere outro.");
  });
});

describe("EvolutionSetup: reabrir uma instância pelos Canais (instanciaId)", () => {
  const linha = { id: "inst-1", server_url: "https://evo.exemplo.com", instance_name: "loja", status: "connecting" };

  it("com QR válido no banco: vai direto ao código (sem “Antes de começar”, mesmo guiado), com o servidor e a instância lidos do banco", async () => {
    banco.linha = linha;
    statusEvo.data = { status: "connecting", qr_code: "QRDOBANCO" };
    renderizar(<EvolutionSetup guiado instanciaId="inst-1" onConnected={vi.fn()} onBack={vi.fn()} />);
    expect(screen.queryByTestId("evolution-antes")).not.toBeInTheDocument();
    const qr = screen.getByTestId("evolution-qr");
    expect(within(qr).getByRole("img")).toHaveAttribute("src", "data:image/png;base64,QRDOBANCO");
    expect(within(screen.getByTestId("guia-passos")).getByRole("listitem", { current: "step" })).toHaveTextContent("QR Code");
    expect(await screen.findByText(/Servidor evo\.exemplo\.com · instância loja/)).toBeInTheDocument();
    // O navegador lê endereço e nome, nunca a chave.
    expect(banco.colunas).toEqual(["id, server_url, instance_name, status"]);
    expect(screen.queryByTestId("evolution-confirmar-chave")).not.toBeInTheDocument();
  });

  it("sem código válido (sessão encerrada): pede a chave de novo e “Gerar QR novamente” reconecta a mesma instância", async () => {
    banco.linha = { ...linha, status: "disconnected" };
    statusEvo.data = { status: "disconnected", qr_code: null };
    conectar.mockResolvedValue({ instance_id: "inst-1", qr_code: "QRNOVO", status: "connecting", warning: null });
    const { rerender } = renderizar(<EvolutionSetup guiado instanciaId="inst-1" onConnected={vi.fn()} onBack={vi.fn()} />);

    expect(screen.getByTestId("guia-fala")).toHaveTextContent("Para gerar um código novo, confirme a chave do servidor.");
    expect(screen.getByTestId("evolution-confirmar-chave")).toBeInTheDocument();
    // O aviso de "expirou" do pareamento não serve para quem só veio reconectar.
    expect(screen.queryByTestId("evolution-qr-expirado")).not.toBeInTheDocument();
    const gerar = screen.getByTestId("evolution-gerar-qr");
    expect(gerar).toBeDisabled();

    const chave = screen.getByTestId("evolution-api-key");
    expect(chave).toHaveAttribute("type", "password");
    fireEvent.change(chave, { target: { value: "chave-global" } });
    await waitFor(() => expect(gerar).toBeEnabled());
    fireEvent.click(gerar);
    await waitFor(() =>
      expect(conectar).toHaveBeenCalledWith({
        server_url: "https://evo.exemplo.com",
        api_key: "chave-global",
        instance_name: "loja",
        display_name: "loja",
        mode: "existing",
      }),
    );
    // O banco relido diz "connecting" e o código novo vem do retorno da conexão.
    statusEvo.data = { status: "connecting", qr_code: null };
    rerender(<EvolutionSetup guiado instanciaId="inst-1" onConnected={vi.fn()} onBack={vi.fn()} />);
    const qr = await screen.findByTestId("evolution-qr");
    expect(within(qr).getByRole("img")).toHaveAttribute("src", "data:image/png;base64,QRNOVO");
    expect(screen.queryByTestId("evolution-confirmar-chave")).not.toBeInTheDocument();
    expect(screen.getByText(/Servidor evo\.exemplo\.com · chave aceita/)).toBeInTheDocument();
  });

  it("no onboarding (sem guiado), o pedido da chave vira uma dica ligada ao botão", async () => {
    banco.linha = linha;
    statusEvo.data = { status: "connecting", qr_code: null };
    renderizar(<EvolutionSetup instanciaId="inst-1" onConnected={vi.fn()} />);
    expect(screen.queryByTestId("guia-fala")).not.toBeInTheDocument();
    expect(document.getElementById("api_key_confirmar")).toHaveTextContent("Para gerar um código novo, confirme a chave do servidor.");
    expect(screen.getByTestId("evolution-gerar-qr")).toHaveAttribute("aria-describedby", "api_key_confirmar");
  });

  it("ainda lendo o estado da instância: diz que está buscando o código", () => {
    banco.linha = linha;
    statusEvo.data = undefined;
    renderizar(<EvolutionSetup instanciaId="inst-1" onConnected={vi.fn()} />);
    expect(screen.getByText("Buscando o código da instância…")).toBeInTheDocument();
    expect(screen.queryByTestId("evolution-confirmar-chave")).not.toBeInTheDocument();
  });

  it("no guia, o celular leu o código: a conexão termina sozinha (uma vez só), sem o “Continuar” a mais", async () => {
    banco.linha = linha;
    statusEvo.data = { status: "connecting", qr_code: "QRDOBANCO" };
    const onConnected = vi.fn();
    const { rerender } = renderizar(<EvolutionSetup guiado instanciaId="inst-1" onConnected={onConnected} onBack={vi.fn()} />);
    expect(onConnected).not.toHaveBeenCalled();
    statusEvo.data = { status: "connected", phone_number: "+55 11 99999-0000" };
    rerender(<EvolutionSetup guiado instanciaId="inst-1" onConnected={onConnected} onBack={vi.fn()} />);
    rerender(<EvolutionSetup guiado instanciaId="inst-1" onConnected={() => onConnected()} onBack={vi.fn()} />);
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
  });

  it("“Vou terminar depois” no passo do QR Code devolve a pessoa para quem abriu o guia", () => {
    banco.linha = linha;
    statusEvo.data = { status: "connecting", qr_code: "QRDOBANCO" };
    const onLater = vi.fn();
    renderizar(<EvolutionSetup guiado instanciaId="inst-1" onConnected={vi.fn()} onLater={onLater} />);
    fireEvent.click(screen.getByTestId("evolution-terminar-depois"));
    expect(onLater).toHaveBeenCalled();
  });
});
