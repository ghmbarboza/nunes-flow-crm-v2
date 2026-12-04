import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderWizard } from "./ProviderWizard";

const { salvar, estado, toast } = vi.hoisted(() => ({
  salvar: vi.fn(),
  // O isPending do useSetProvider; cada teste liga quando precisa.
  estado: { isPending: false },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/useWhatsAppConfig", () => ({
  useSetProvider: () => ({ mutateAsync: salvar, isPending: estado.isPending }),
}));
// As telas de conexão têm testes próprios: aqui só o caminho do assistente.
const { telaFalsa } = vi.hoisted(() => ({
  telaFalsa: (nome: string) =>
    function TelaFalsa({
      onConnected, onBack, guiado, instanciaId, onLater, onTrocarParaZernio,
    }: {
      onConnected: () => void;
      onBack?: () => void;
      guiado?: boolean;
      instanciaId?: string | null;
      onLater?: () => void;
      onTrocarParaZernio?: () => void;
    }) {
      return (
        <div data-testid={`tela-${nome}`} data-guiado={guiado ? "" : undefined} data-instancia={instanciaId ?? ""}>
          <button type="button" onClick={onConnected}>Conectou {nome}</button>
          <button type="button" onClick={onBack}>Voltar de {nome}</button>
          {onLater && <button type="button" onClick={onLater}>Depois em {nome}</button>}
          {onTrocarParaZernio && <button type="button" onClick={onTrocarParaZernio}>Zernio a partir de {nome}</button>}
        </div>
      );
    },
}));
vi.mock("@/components/whatsapp/EvolutionSetup", () => ({ EvolutionSetup: telaFalsa("evolution") }));
vi.mock("@/components/whatsapp/MetaSetup", () => ({ MetaSetup: telaFalsa("meta") }));
vi.mock("@/components/whatsapp/ZernioSetup", () => ({ ZernioSetup: telaFalsa("zernio") }));

beforeEach(() => {
  vi.clearAllMocks();
  estado.isPending = false;
  salvar.mockResolvedValue(undefined);
});

const passo = (chave: string) => screen.getByTestId(`wizard-passo-${chave}`);

async function irAteOFim(provedor = "evolution", nome = "evolution", props: Partial<Parameters<typeof ProviderWizard>[0]> = {}) {
  const onDone = vi.fn();
  render(<ProviderWizard onDone={onDone} {...props} />);
  fireEvent.click(screen.getByTestId(`wizard-provedor-${provedor}`));
  fireEvent.click(await screen.findByRole("button", { name: `Conectou ${nome}` }));
  return onDone;
}

describe("ProviderWizard: topo e passos", () => {
  it("título, frase e os passos: o atual marcado como passo atual, os feitos com o check e o “(feito)” para o leitor", async () => {
    render(<ProviderWizard onDone={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1, name: "Configurar WhatsApp" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Etapas" })).toBeInTheDocument();
    expect(passo("choose")).toHaveAttribute("aria-current", "step");
    expect(passo("choose")).toHaveAttribute("data-estado", "atual");
    expect(passo("setup")).toHaveAttribute("data-estado", "proximo");
    expect(passo("done")).toHaveAttribute("data-estado", "proximo");

    fireEvent.click(screen.getByTestId("wizard-provedor-meta_official"));
    await screen.findByTestId("tela-meta");
    // Na conexão, a barra é a do jeito escolhido (dentro da tela dele): uma barra só.
    expect(screen.queryByRole("list", { name: "Etapas" })).not.toBeInTheDocument();
    expect(screen.getByTestId("wizard-provedor-escolhido")).toHaveTextContent("WhatsApp Business API oficial");

    fireEvent.click(screen.getByRole("button", { name: "Conectou meta" }));
    expect(passo("choose")).toHaveAttribute("data-estado", "feito");
    expect(passo("choose")).toHaveTextContent("Provedor (feito)");
    expect(passo("setup")).toHaveAttribute("data-estado", "feito");
    expect(passo("done")).toHaveAttribute("aria-current", "step");
  });

  it("avisa quem hospeda cada troca de passo, e o “Voltar” da conexão volta à escolha", async () => {
    const onStepChange = vi.fn();
    render(<ProviderWizard onDone={vi.fn()} onStepChange={onStepChange} />);
    fireEvent.click(screen.getByTestId("wizard-provedor-zernio"));
    await screen.findByTestId("tela-zernio");
    expect(salvar).toHaveBeenCalledWith("zernio");
    expect(onStepChange).toHaveBeenLastCalledWith("setup");
    fireEvent.click(screen.getByRole("button", { name: "Voltar de zernio" }));
    expect(onStepChange).toHaveBeenLastCalledWith("choose");
    expect(screen.getByTestId("wizard-provedor-evolution")).toBeInTheDocument();
  });
});

describe("ProviderWizard: cartões de escolha", () => {
  it("a mesma lista do onboarding: cada cartão é um botão com o nome, a frase e os selos, sem travessão nem “inbox”", () => {
    render(<ProviderWizard onDone={vi.fn()} />);
    const lista = screen.getByRole("list", { name: "Como você quer conectar o WhatsApp?" });
    const ordem = [...lista.querySelectorAll("button")].map((b) => b.getAttribute("data-testid"));
    expect(ordem).toEqual(["wizard-provedor-zernio", "wizard-provedor-meta_official", "wizard-provedor-evolution"]);
    for (const [valor, titulo, selo] of [
      ["zernio", "Vários canais pela Zernio", "Fácil"],
      ["meta_official", "WhatsApp Business API oficial", "Difícil"],
      ["evolution", "WhatsApp com um número que já tenho", "Pode ser bloqueado"],
    ]) {
      const cartao = screen.getByTestId(`wizard-provedor-${valor}`);
      expect(cartao.tagName).toBe("BUTTON");
      expect(cartao).toHaveAccessibleName(expect.stringContaining(titulo));
      expect(cartao).toHaveTextContent(selo);
      expect(cartao).not.toHaveAttribute("aria-disabled");
    }
    expect(screen.getByRole("button", { name: /Qual escolher/ })).toBeInTheDocument();
    const textos = lista.textContent ?? "";
    expect(textos).not.toContain("—");
    expect(textos.toLowerCase()).not.toContain("inbox");
    expect(textos).not.toContain("OAuth");
  });

  it("salvando a escolha: todos travam (sem perder o foco), o escolhido mostra que está salvando e o clique não grava de novo", () => {
    estado.isPending = true;
    salvar.mockReturnValue(new Promise(() => {}));
    const { rerender } = render(<ProviderWizard onDone={vi.fn()} />);
    // Com o isPending ligado desde o começo, o primeiro clique também não grava.
    fireEvent.click(screen.getByTestId("wizard-provedor-evolution"));
    expect(salvar).not.toHaveBeenCalled();

    estado.isPending = false;
    rerender(<ProviderWizard onDone={vi.fn()} />);
    fireEvent.click(screen.getByTestId("wizard-provedor-meta_official"));
    expect(salvar).toHaveBeenCalledTimes(1);

    estado.isPending = true;
    rerender(<ProviderWizard onDone={vi.fn()} />);
    const escolhido = screen.getByTestId("wizard-provedor-meta_official");
    for (const valor of ["evolution", "meta_official", "zernio"]) {
      const cartao = screen.getByTestId(`wizard-provedor-${valor}`);
      expect(cartao).toHaveAttribute("aria-disabled", "true");
      // `aria-disabled`, não `disabled`: o foco continua no cartão.
      expect(cartao).not.toBeDisabled();
    }
    expect(escolhido).toHaveAttribute("data-escolhido", "true");
    expect(escolhido).toHaveAttribute("aria-busy", "true");
    expect(escolhido).toHaveTextContent("Salvando a escolha…");
    expect(screen.getByTestId("wizard-provedor-zernio")).not.toHaveAttribute("data-escolhido");

    fireEvent.click(screen.getByTestId("wizard-provedor-zernio"));
    expect(salvar).toHaveBeenCalledTimes(1);
  });

  it("falhou ao salvar: avisa o motivo e fica na escolha", async () => {
    salvar.mockRejectedValue(new Error("Sem permissão para mudar o provedor."));
    render(<ProviderWizard onDone={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByTestId("wizard-provedor-evolution"));
    });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sem permissão para mudar o provedor."));
    expect(screen.getByTestId("wizard-provedor-evolution")).toBeInTheDocument();
    expect(screen.queryByTestId("tela-evolution")).not.toBeInTheDocument();
    // Sem o passo do formulário, sem guia.
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();
  });
});

describe("ProviderWizard: guia em vídeo", () => {
  it("abre sozinho no passo do formulário, com o título e o vídeo da forma e o foco no X; fechado, o foco vai ao botão do canto", async () => {
    render(<ProviderWizard onDone={vi.fn()} />);
    // Na escolha, nada de guia.
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("wizard-provedor-zernio"));
    await screen.findByTestId("tela-zernio");
    const popup = screen.getByTestId("guia-popup");
    expect(popup).toHaveAccessibleName("Como conectar o WhatsApp pela Zernio");
    expect(screen.getByTestId("guia-titulo")).toHaveTextContent("Como conectar o WhatsApp pela Zernio");
    expect(screen.getByTestId("guia-video").getAttribute("src")).toMatch(/guias\/guia-canal-zernio\.mp4$/);
    expect(document.activeElement).toBe(screen.getByTestId("guia-fechar"));

    fireEvent.click(screen.getByTestId("guia-fechar"));
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("guia-reabrir")));
  });

  it("Voltar e a mesma forma: só o botão do canto; outra forma: abre sozinho", async () => {
    render(<ProviderWizard onDone={vi.fn()} />);
    fireEvent.click(screen.getByTestId("wizard-provedor-evolution"));
    expect(await screen.findByTestId("guia-titulo")).toHaveTextContent("Como conectar o WhatsApp pela Evolution");
    fireEvent.click(screen.getByTestId("guia-fechar"));
    fireEvent.click(screen.getByRole("button", { name: "Voltar de evolution" }));
    // Na escolha, o guia sai.
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("wizard-provedor-evolution"));
    await screen.findByTestId("tela-evolution");
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    expect(screen.getByTestId("guia-reabrir")).toHaveAccessibleName("Ver o guia em vídeo: Como conectar o WhatsApp pela Evolution");

    fireEvent.click(screen.getByRole("button", { name: "Voltar de evolution" }));
    fireEvent.click(screen.getByTestId("wizard-provedor-meta_official"));
    await screen.findByTestId("tela-meta");
    expect(screen.getByTestId("guia-titulo")).toHaveTextContent("Como conectar o WhatsApp pela API oficial da Meta");
  });

  it("no passo final não há guia: nem popup nem botão do canto", async () => {
    await irAteOFim("meta_official", "meta");
    expect(screen.getByTestId("wizard-final")).toBeInTheDocument();
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();
  });
});

describe("ProviderWizard: tela final", () => {
  it("uma conclusão só, com o símbolo e o próximo passo, sem travessão nem “inbox”; o botão padrão é “Abrir as conversas”", async () => {
    const onDone = await irAteOFim("zernio", "zernio");
    const final = screen.getByTestId("wizard-final");
    const titulo = screen.getByRole("heading", { name: "Tudo certo, canal conectado pela Zernio." });
    await waitFor(() => expect(document.activeElement).toBe(titulo));
    expect(final).toHaveTextContent("Conectado");
    expect(screen.getByTestId("wizard-outro-canal")).toHaveTextContent("Conectar outro canal");
    expect(final.textContent).not.toContain("—");
    expect(final.textContent?.toLowerCase()).not.toContain("inbox");
    expect(screen.queryByRole("button", { name: "Abrir inbox" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir as conversas" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("API oficial: a conclusão diz que o WhatsApp está conectado", async () => {
    const onDone = vi.fn();
    render(<ProviderWizard onDone={onDone} inicial={{ provider: "meta_official" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Conectou meta" }));
    expect(screen.getByRole("heading", { name: "Tudo certo, WhatsApp conectado." })).toBeInTheDocument();
  });

  it("Evolution: a conclusão lembra o cuidado para o número não ser bloqueado", async () => {
    await irAteOFim("evolution", "evolution");
    expect(screen.getByTestId("wizard-final")).toHaveTextContent("Para não ser bloqueado");
  });

  it("com `proximo` (Canais), o próximo passo é ver as conversas e o `doneLabel` fica de saída", async () => {
    const onDone = vi.fn();
    render(
      <MemoryRouter>
        <ProviderWizard onDone={onDone} inicial={{ provider: "evolution" }} doneLabel="Voltar para as contas" proximo={{ rotulo: "Próximo: ver as conversas", para: "/whatsapp" }} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Conectou evolution" }));
    expect(screen.getByTestId("wizard-proximo")).toHaveAttribute("href", "/whatsapp");
    fireEvent.click(screen.getByRole("button", { name: "Voltar para as contas" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("o `doneLabel` de Configurações › Canais continua valendo", async () => {
    const onDone = await irAteOFim("meta_official", "meta", { doneLabel: "Voltar para as contas" });
    expect(screen.queryByRole("button", { name: "Abrir as conversas" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar para as contas" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

/** Tira os comentários: as regras são conferidas no CSS que vale, não no texto ao lado. */
const lerCss = (arquivo: string) => readFileSync(resolve(__dirname, arquivo), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** O corpo da primeira regra cujo seletor é exatamente `seletor`. */
const regra = (css: string, seletor: string) => {
  const escapado = seletor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`(?:^|\\})\\s*${escapado}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
};

describe("ProviderWizard.module.css", () => {
  const css = lerCss("ProviderWizard.module.css");

  it("o cartão de escolha responde como o Cartao do kit: a sombra cresce no hover, o foco soma o anel, nada se mexe", () => {
    expect(regra(css, ".opcao")).toMatch(/box-shadow: var\(--via-sombra-card\)/);
    expect(regra(css, ".opcao")).toMatch(/transition: box-shadow var\(--via-tr-toque\)/);
    expect(regra(css, ".opcao")).toMatch(/cursor: pointer/);
    expect(regra(css, ".opcao:hover:not([aria-disabled='true'])")).toMatch(/box-shadow: var\(--via-sombra-flutuante\)/);
    expect(regra(css, ".opcao:focus-visible")).toMatch(/box-shadow: var\(--via-anel\), var\(--via-sombra-flutuante\)/);
    expect(css).not.toMatch(/\.opcao[^{]*:hover[^{]*\{[^}]*transform/);
  });

  it("travado durante o salvamento: recua no tom (não na opacidade) e o escolhido fica em destaque", () => {
    expect(regra(css, ".opcao[aria-disabled='true']:not([data-escolhido])")).toMatch(/background: var\(--via-canvas\)/);
    expect(regra(css, ".opcao[aria-disabled='true']:not([data-escolhido])")).toMatch(/box-shadow: none/);
    expect(regra(css, ".opcao[data-escolhido]")).toMatch(/inset 0 0 0 2px var\(--via-tinta\)/);
    expect(css).not.toMatch(/opacity/);
  });

  it("os passos: o atual em navy, o feito em menta; a linha quebra antes de sair da tela em 390 px", () => {
    expect(regra(css, ".passo[data-estado='atual'] .marca")).toMatch(/background: var\(--via-tinta\)/);
    expect(regra(css, ".passo[data-estado='feito'] .marca")).toMatch(/background: var\(--via-menta\)/);
    expect(regra(css, ".passos")).toMatch(/flex-wrap: wrap/);
    expect(regra(css, ".opcoes")).toMatch(/minmax\(min\(100%, 13rem\), 1fr\)/);
  });

  it("o ciano nunca é cor de texto", () => {
    expect(css).not.toMatch(/(?:^|[^-])color: var\(--via-ciano/m);
  });
});

describe("Conexao.module.css (Evolution, Meta e Zernio)", () => {
  const css = lerCss("Conexao.module.css");

  it("campos com a altura do controle do kit (40 no computador, 44 no celular) e o anel no foco", () => {
    expect(regra(css, ".entrada")).toMatch(/height: var\(--via-controle\)/);
    expect(regra(css, ".entrada")).toMatch(/border-radius: var\(--via-r-controle\)/);
    expect(regra(css, ".entrada:focus-visible")).toMatch(/box-shadow: var\(--via-anel\)/);
    expect(regra(css, ".entrada")).toMatch(/min-width: 0/);
  });

  it("os cartões de escolha (modo e instância) respondem ao hover pela sombra, têm anel de foco e, fechados, recuam no tom", () => {
    expect(regra(css, ".opcao")).toMatch(/transition: box-shadow var\(--via-tr-toque\)/);
    expect(regra(css, ".opcao:hover:not(:disabled)")).toMatch(/box-shadow: var\(--via-sombra-flutuante\)/);
    expect(regra(css, ".opcao:focus-visible")).toMatch(/var\(--via-anel\)/);
    expect(regra(css, ".opcao:disabled")).toMatch(/background: var\(--via-canvas\)/);
    expect(regra(css, ".opcao[aria-pressed='true']")).toMatch(/inset 0 0 0 2px var\(--via-tinta\)/);
    expect(css).not.toMatch(/opacity/);
  });

  it("em 390 px nada sai da tela: o QR encolhe com a coluna, o valor de copiar corta com reticências, os botões quebram linha", () => {
    expect(regra(css, ".qrImagem")).toMatch(/width: min\(224px, 100%\)/);
    expect(regra(css, ".copiar > code")).toMatch(/min-width: 0/);
    expect(regra(css, ".copiar > code")).toMatch(/text-overflow: ellipsis/);
    expect(regra(css, ".acoes")).toMatch(/flex-wrap: wrap/);
    expect(regra(css, ".linhaCampo")).toMatch(/flex-wrap: wrap/);
    expect(regra(css, ".grade")).toMatch(/grid-template-columns: minmax\(0, 1fr\)/);
  });

  it("o ciano nunca é cor de texto", () => {
    expect(css).not.toMatch(/(?:^|[^-])color: var\(--via-ciano/m);
  });
});

describe("ProviderWizard: guia de cada jeito e abertura no passo que falta", () => {
  it("na escolha, a assistente diz qual é o caminho mais rápido", () => {
    render(<ProviderWizard onDone={vi.fn()} />);
    expect(screen.getByTestId("guia-fala")).toHaveTextContent("a Zernio é o caminho mais rápido");
  });

  it("as telas de conexão abrem no modo guiado", async () => {
    render(<ProviderWizard onDone={vi.fn()} />);
    fireEvent.click(screen.getByTestId("wizard-provedor-meta_official"));
    expect(await screen.findByTestId("tela-meta")).toHaveAttribute("data-guiado");
  });

  it("aberto com um jeito (o passo que falta), vai direto à conexão sem gravar a escolha de novo", () => {
    render(<ProviderWizard onDone={vi.fn()} inicial={{ provider: "evolution", instanciaId: "e1" }} />);
    expect(screen.getByTestId("tela-evolution")).toHaveAttribute("data-instancia", "e1");
    expect(screen.getByTestId("wizard-provedor-escolhido")).toHaveTextContent("WhatsApp com um número que já tenho");
    expect(salvar).not.toHaveBeenCalled();
  });

  it("depois de reabrir uma instância, trocar o jeito e voltar à Evolution começa do zero", async () => {
    render(<ProviderWizard onDone={vi.fn()} inicial={{ provider: "evolution", instanciaId: "e1" }} />);
    fireEvent.click(screen.getByTestId("wizard-trocar-jeito"));
    fireEvent.click(screen.getByTestId("wizard-provedor-evolution"));
    expect(await screen.findByTestId("tela-evolution")).toHaveAttribute("data-instancia", "");
  });

  it("“Vou terminar depois” da Evolution volta para quem abriu o assistente", () => {
    const onDone = vi.fn();
    render(<ProviderWizard onDone={onDone} inicial={{ provider: "evolution" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Depois em evolution" }));
    expect(onDone).toHaveBeenCalled();
  });

  it("“Vou terminar depois” da Meta volta para quem abriu o assistente", () => {
    const onDone = vi.fn();
    render(<ProviderWizard onDone={onDone} inicial={{ provider: "meta_official" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Depois em meta" }));
    expect(onDone).toHaveBeenCalled();
  });

  it("a saída do “Antes de começar” leva à Zernio", async () => {
    render(<ProviderWizard onDone={vi.fn()} inicial={{ provider: "meta_official" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Zernio a partir de meta" }));
    expect(await screen.findByTestId("tela-zernio")).toBeInTheDocument();
    expect(salvar).toHaveBeenCalledWith("zernio");
  });
});
