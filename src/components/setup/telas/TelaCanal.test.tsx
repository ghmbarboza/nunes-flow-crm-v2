import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { TelaCanal } from "./TelaCanal";

const { setProvider, salvarEtapa, pularEtapa, toast, voo, tempos } = vi.hoisted(() => ({
  /** Liga os tempos de fora dos testes: a troca de vista (180 ms) e a marca do provedor (1,5 s). */
  tempos: { reais: false },
  setProvider: vi.fn(),
  salvarEtapa: vi.fn(),
  pularEtapa: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  voo: {
    ativo: false,
    pousar: vi.fn(),
    voar: vi.fn(() => Promise.resolve()),
    mudarEstado: vi.fn(),
    legenda: vi.fn(),
    soltar: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/useSetup", () => ({
  useSaveSetupStep: () => ({ mutateAsync: salvarEtapa, isPending: false }),
  useSkipSetupStep: () => ({ mutateAsync: pularEtapa, isPending: false }),
}));
vi.mock("@/hooks/useWhatsAppConfig", () => ({ useSetProvider: () => ({ mutateAsync: setProvider }) }));
vi.mock("./Painel", async (importOriginal) => {
  const real = await importOriginal<typeof import("./Painel")>();
  return { ...real, useTrocaSuave: <T,>(alvo: T, d?: number) => real.useTrocaSuave(alvo, d ?? (tempos.reais ? 180 : 0)) };
});
vi.mock("./ApresentacaoDoProvedor", async () => {
  const { useEffect } = await import("react");
  return {
    get APRESENTACAO_MS() {
      return tempos.reais ? 1500 : 0;
    },
    // A marca do provedor na frente do painel, pelo tempo de verdade (1,5 s + 360 ms de saída).
    ApresentacaoDoProvedor: ({ onFim }: { onFim: () => void }) => {
      useEffect(() => {
        const t = setTimeout(onFim, 1860);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return <div data-testid="setup-canal-apresentacao" />;
    },
  };
});
vi.mock("@/components/via/simbolo/VooSimbolo", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/via/simbolo/VooSimbolo")>();
  return { ...real, useVooSimbolo: () => voo };
});
// Os formulários de cada provedor têm vida própria (Configurações › Canais); aqui só o encaixe.
vi.mock("@/components/whatsapp/EvolutionSetup", () => ({
  EvolutionSetup: ({ onConnected }: { onConnected: () => void }) => (
    <div>
      <span>stub evolution</span>
      <button onClick={onConnected}>conectar</button>
    </div>
  ),
}));
vi.mock("@/components/whatsapp/MetaSetup", () => ({ MetaSetup: () => <span>stub meta</span> }));
vi.mock("@/components/whatsapp/ZernioSetup", () => ({
  ZernioSetup: ({ onConnected }: { onConnected: () => void }) => (
    <div>
      <span>stub zernio</span>
      <button onClick={onConnected}>conectar</button>
    </div>
  ),
}));

function reduzirMovimento(sim: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: sim && query.includes("reduce"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

/** O jsdom não mede: todo elemento passa a ter 96 px, a 100 px do topo (cabe na tela). */
function medirTudo() {
  return vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    x: 100, y: 100, left: 100, top: 100, right: 196, bottom: 196, width: 96, height: 96, toJSON: () => ({}),
  } as DOMRect);
}

afterEach(() => {
  tempos.reais = false;
  reduzirMovimento(false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

beforeEach(() => {
  vi.clearAllMocks();
  voo.ativo = false;
  setProvider.mockResolvedValue(undefined);
  salvarEtapa.mockResolvedValue(undefined);
  pularEtapa.mockResolvedValue(undefined);
});

describe("TelaCanal", () => {
  it("mostra as três formas de conectar, cada uma com o selo de dificuldade", () => {
    render(<TelaCanal onPronto={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1, name: "Conecte o canal de atendimento" })).toBeInTheDocument();
    expect(screen.getByText("É por ele que a sua atendente vai conversar com os clientes.")).toBeInTheDocument();
    expect(screen.getByText("Escolha como conectar")).toBeInTheDocument();

    const zernio = within(screen.getByTestId("setup-canal-zernio"));
    expect(zernio.getByText("Vários canais pela Zernio")).toBeInTheDocument();
    expect(zernio.getByText("Fácil")).toBeInTheDocument();
    expect(zernio.getByText("Oficial")).toBeInTheDocument();

    const meta = within(screen.getByTestId("setup-canal-meta_official"));
    expect(meta.getByText("WhatsApp Business API oficial")).toBeInTheDocument();
    expect(meta.getByText("Difícil")).toBeInTheDocument();
    expect(meta.getByText("Oficial")).toBeInTheDocument();
    // como na janela "Qual escolher?": a conta Business verificada
    expect(meta.getByText("Direto na Meta, com a conta Business verificada.")).toBeInTheDocument();

    const evolution = within(screen.getByTestId("setup-canal-evolution"));
    expect(evolution.getByText("WhatsApp com um número que já tenho")).toBeInTheDocument();
    expect(evolution.getByText("Médio")).toBeInTheDocument();
    expect(evolution.getByText("Pode ser bloqueado")).toBeInTheDocument();
  });

  it("o Qual escolher? fica na linha do olho da lista, abre a comparação e devolve o foco ao fechar", async () => {
    render(<TelaCanal onPronto={vi.fn()} />);
    const link = screen.getByTestId("canal-qual-escolher");
    expect(link).toHaveAccessibleName("Qual escolher?");
    // na mesma linha do olho, que continua sendo o rótulo da lista
    expect(link.parentElement).toContainElement(document.getElementById("canal-olho"));
    expect(screen.getByRole("list", { name: "Escolha como conectar" })).toContainElement(screen.getByTestId("setup-canal-zernio"));

    link.focus();
    fireEvent.click(link);
    const janela = await screen.findByRole("dialog", { name: "Qual escolher?" });
    expect(within(janela).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Vários canais pela Zernio",
      "WhatsApp Business API oficial",
      "WhatsApp com um número que já tenho",
    ]);
    expect(within(janela).getAllByRole("term")).toHaveLength(12);
    expect(janela.textContent).not.toContain("R$");
    expect(janela.textContent?.toLowerCase()).not.toContain("preço");
    // a janela não escolhe nada
    expect(setProvider).not.toHaveBeenCalled();

    fireEvent.keyDown(janela, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(link));
  });

  it("o Qual escolher? só aparece na lista: no painel do provedor ele sai", async () => {
    render(<TelaCanal onPronto={vi.fn()} />);
    expect(screen.getByTestId("canal-qual-escolher")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("setup-canal-zernio"));
    expect(await screen.findByText("stub zernio")).toBeInTheDocument();
    expect(screen.queryByTestId("canal-qual-escolher")).not.toBeInTheDocument();
  });

  it("escolher grava o provedor na hora e abre o painel com o formulário; Voltar volta à lista", async () => {
    render(<TelaCanal onPronto={vi.fn()} />);
    fireEvent.click(screen.getByTestId("setup-canal-evolution"));
    await waitFor(() => expect(setProvider).toHaveBeenCalledWith("evolution"));
    expect(await screen.findByText("stub evolution")).toBeInTheDocument();
    expect(within(screen.getByTestId("setup-canal-cartao")).getByText("stub evolution")).toBeInTheDocument();
    expect(screen.getByText("WhatsApp com um número que já tenho")).toBeInTheDocument();
    expect(screen.getByTestId("setup-skip-channel-cartao")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("setup-canal-trocar"));
    expect(await screen.findByTestId("setup-canal-zernio")).toBeInTheDocument();
  });

  it("falha ao registrar o provedor avisa, fica na lista e não abre o painel", async () => {
    setProvider.mockRejectedValueOnce(new Error("Sem conexão"));
    render(<TelaCanal onPronto={vi.fn()} />);
    fireEvent.click(screen.getByTestId("setup-canal-meta_official"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByText("stub meta")).not.toBeInTheDocument();
    expect(screen.getByTestId("setup-canal-meta_official")).toBeInTheDocument();
  });

  it("“Fazer depois” marca a etapa como pulada e segue sem provedor", async () => {
    const onPronto = vi.fn();
    render(<TelaCanal onPronto={onPronto} />);
    fireEvent.click(screen.getByTestId("setup-skip-channel"));
    await waitFor(() => expect(pularEtapa).toHaveBeenCalledWith({ step: "canal" }));
    expect(onPronto).toHaveBeenCalledWith({ provedor: null });
    expect(salvarEtapa).not.toHaveBeenCalled();
  });

  it("“Fazer depois” de dentro do painel também segue sem provedor", async () => {
    const onPronto = vi.fn();
    render(<TelaCanal onPronto={onPronto} />);
    fireEvent.click(screen.getByTestId("setup-canal-zernio"));
    fireEvent.click(await screen.findByTestId("setup-skip-channel-cartao"));
    await waitFor(() => expect(onPronto).toHaveBeenCalledWith({ provedor: null }));
  });

  it("conectou: grava a etapa, mostra o sucesso, e “Continuar” segue com o provedor", async () => {
    const onPronto = vi.fn();
    render(<TelaCanal onPronto={onPronto} />);
    fireEvent.click(screen.getByTestId("setup-canal-zernio"));
    fireEvent.click(await screen.findByRole("button", { name: "conectar" }));
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalledWith({ step: "canal" }));

    const sucesso = await screen.findByTestId("canal-sucesso");
    expect(within(sucesso).getByText("Conectado")).toBeInTheDocument();
    expect(within(sucesso).getByRole("heading", { level: 2, name: "Tudo certo, Zernio conectado." })).toBeInTheDocument();
    expect(within(sucesso).getByText("A sua atendente já pode receber as mensagens que chegarem.")).toBeInTheDocument();
    expect(document.getElementById("canal-check")).not.toBeNull();
    expect(onPronto).not.toHaveBeenCalled();
    expect(screen.getByTestId("canal-acordar")).toHaveTextContent("Continuar");
    expect(screen.queryByText("Acordar a assistente")).not.toBeInTheDocument();

    // jsdom não mede (largura 0): sem ponto para a fusão, segue direto.
    fireEvent.click(screen.getByTestId("canal-acordar"));
    await waitFor(() => expect(onPronto).toHaveBeenCalledWith({ provedor: "zernio" }));
  });

  it("no sucesso do WhatsApp, “Trocar conexão” volta à lista", async () => {
    render(<TelaCanal onPronto={vi.fn()} />);
    fireEvent.click(screen.getByTestId("setup-canal-evolution"));
    fireEvent.click(await screen.findByRole("button", { name: "conectar" }));
    const sucesso = await screen.findByTestId("canal-sucesso");
    expect(within(sucesso).getByText("Tudo certo, WhatsApp conectado.")).toBeInTheDocument();
    fireEvent.click(within(sucesso).getByRole("button", { name: "Trocar conexão" }));
    expect(await screen.findByTestId("setup-canal-evolution")).toBeInTheDocument();
  });

  it("com os tempos de verdade, o foco vai ao “Voltar” quando o painel entra, ao X quando o guia abre e ao botão do canto quando ele fecha (nunca fica no body)", async () => {
    tempos.reais = true;
    vi.useFakeTimers();
    // A gravação da escolha leva um instante: a linha não pode perder o foco enquanto isso.
    setProvider.mockImplementationOnce(() => new Promise((r) => setTimeout(r, 50)));
    render(<TelaCanal onPronto={vi.fn()} />);
    const linha = screen.getByTestId("setup-canal-zernio");
    linha.focus();
    fireEvent.click(linha);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    // Gravando: a linha fica marcada como ocupada, sem `disabled` (que tiraria o foco).
    expect(linha).toHaveAttribute("aria-disabled", "true");
    expect(document.activeElement).toBe(linha);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80);
    });
    // A lista ainda está saindo: o foco continua na linha clicada, e o guia segue a vista (ainda não entrou).
    expect(document.activeElement).toBe(linha);
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    for (const ms of [300, 600]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
      // A marca do provedor está na frente: o popup espera, e o "Voltar" segura o foco.
      expect(screen.getByTestId("setup-canal-apresentacao")).toBeInTheDocument();
      expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
      // Nem o botão do canto: ele ficaria por baixo da marca, alcançável pelo Tab.
      expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.id).toBe("canal-voltar");
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    // A marca saiu da frente: o guia da Zernio abre sozinho, com o foco no X.
    expect(screen.queryByTestId("setup-canal-apresentacao")).not.toBeInTheDocument();
    expect(screen.getByTestId("guia-titulo")).toHaveTextContent("Como conectar o WhatsApp pela Zernio");
    expect(document.activeElement).toBe(screen.getByTestId("guia-fechar"));
    // Os relógios andam e o popup continua aberto: só a pessoa fecha.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(screen.getByTestId("guia-popup")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId("guia-fechar"));

    // Fechado, o foco vai para o botão do canto, que fica na tela.
    fireEvent.click(screen.getByTestId("guia-fechar"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId("guia-reabrir"));

    // "Voltar" leva o foco de volta à linha do provedor, depois da troca, e o guia sai com o painel.
    fireEvent.click(screen.getByTestId("setup-canal-trocar"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(document.activeElement?.id).toBe("canal-linha-zernio");
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();
  });

  it("com os tempos de verdade, Voltar e a mesma forma: quando a marca sai, fica só o botão do canto; outra forma abre sozinho", async () => {
    tempos.reais = true;
    vi.useFakeTimers();
    render(<TelaCanal onPronto={vi.fn()} />);
    // Em passos curtos: dentro do act, o React só desenha no fim, e os relógios da marca nascem nos efeitos.
    const andar = async (ms: number) => {
      for (let feito = 0; feito < ms; feito += 100) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(Math.min(100, ms - feito));
        });
      }
    };
    fireEvent.click(screen.getByTestId("setup-canal-evolution"));
    await andar(2500);
    expect(screen.getByTestId("guia-popup")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("guia-fechar"));
    fireEvent.click(screen.getByTestId("setup-canal-trocar"));
    await andar(400);

    fireEvent.click(screen.getByTestId("setup-canal-evolution"));
    await andar(600);
    expect(screen.getByTestId("setup-canal-apresentacao")).toBeInTheDocument();
    // Com a marca na frente, nem o botão do canto (ele piscaria quando ela sai).
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();
    await andar(1900);
    expect(screen.queryByTestId("setup-canal-apresentacao")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    expect(screen.getByTestId("guia-reabrir")).toHaveAccessibleName("Ver o guia em vídeo: Como conectar o WhatsApp pela Evolution");
    // Sem o popup, o foco fica no "Voltar".
    expect(document.activeElement?.id).toBe("canal-voltar");

    fireEvent.click(screen.getByTestId("setup-canal-trocar"));
    await andar(400);
    fireEvent.click(screen.getByTestId("setup-canal-meta_official"));
    await andar(600);
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    await andar(1900);
    expect(screen.getByTestId("guia-titulo")).toHaveTextContent("Como conectar o WhatsApp pela API oficial da Meta");
    expect(document.activeElement).toBe(screen.getByTestId("guia-fechar"));
  });

  it("escolher abre o guia em vídeo da forma, com o título dela e o foco no X; fechado, o foco vai ao botão do canto", async () => {
    render(<TelaCanal onPronto={vi.fn()} />);
    fireEvent.click(screen.getByTestId("setup-canal-meta_official"));
    const popup = await screen.findByTestId("guia-popup");
    expect(popup).toHaveAccessibleName("Como conectar o WhatsApp pela API oficial da Meta");
    expect(within(popup).getByTestId("guia-titulo")).toHaveTextContent("Como conectar o WhatsApp pela API oficial da Meta");
    expect(within(popup).getByTestId("guia-video").getAttribute("src")).toMatch(/guias\/guia-canal-meta\.mp4$/);
    expect(within(popup).getByTestId("guia-video").getAttribute("poster")).toMatch(/guias\/guia-canal-meta\.jpg$/);
    // Sem a marca na frente, o popup abre junto com o painel: o "Voltar" não rouba o foco do X.
    await waitFor(() => expect(screen.getByTestId("setup-canal-trocar")).toBeInTheDocument());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(document.activeElement).toBe(screen.getByTestId("guia-fechar"));

    fireEvent.click(screen.getByTestId("guia-fechar"));
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("guia-reabrir")));
    // O botão do canto abre de novo.
    fireEvent.click(screen.getByTestId("guia-reabrir"));
    expect(screen.getByTestId("guia-popup")).toBeInTheDocument();
  });

  it("na lista e no sucesso não há guia: nem popup nem botão do canto", async () => {
    render(<TelaCanal onPronto={vi.fn()} />);
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("setup-canal-zernio"));
    fireEvent.click(await screen.findByTestId("guia-fechar"));
    expect(screen.getByTestId("guia-reabrir")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "conectar" }));
    await screen.findByTestId("canal-sucesso");
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("canal-trocar-conexao"));
    await screen.findByTestId("setup-canal-zernio");
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    expect(screen.queryByTestId("guia-reabrir")).not.toBeInTheDocument();
  });

  it("Voltar e a mesma forma: só o botão do canto, com o foco no “Voltar”; outra forma: o guia abre sozinho", async () => {
    render(<TelaCanal onPronto={vi.fn()} />);
    fireEvent.click(screen.getByTestId("setup-canal-zernio"));
    expect(await screen.findByTestId("guia-titulo")).toHaveTextContent("Como conectar o WhatsApp pela Zernio");
    fireEvent.click(screen.getByTestId("guia-fechar"));
    fireEvent.click(screen.getByTestId("setup-canal-trocar"));

    fireEvent.click(await screen.findByTestId("setup-canal-zernio"));
    const reabrir = await screen.findByTestId("guia-reabrir");
    expect(reabrir).toHaveAccessibleName("Ver o guia em vídeo: Como conectar o WhatsApp pela Zernio");
    expect(screen.queryByTestId("guia-popup")).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement?.id).toBe("canal-voltar"));

    fireEvent.click(screen.getByTestId("setup-canal-trocar"));
    fireEvent.click(await screen.findByTestId("setup-canal-evolution"));
    expect(await screen.findByTestId("guia-titulo")).toHaveTextContent("Como conectar o WhatsApp pela Evolution");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("guia-fechar")));
  });

  it("“Fazer depois” com erro avisa e não segue", async () => {
    pularEtapa.mockRejectedValueOnce(new Error("Sem conexão"));
    const onPronto = vi.fn();
    render(<TelaCanal onPronto={onPronto} />);
    fireEvent.click(screen.getByTestId("setup-skip-channel"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não deu para registrar a etapa. Confira a sua internet e tente de novo."));
    expect(onPronto).not.toHaveBeenCalled();
    expect(screen.getByTestId("tela-canal")).toBeInTheDocument();
  });

  it("com movimento: “Continuar” roda a fusão e só no fim pousa o símbolo e segue", async () => {
    medirTudo();
    vi.useFakeTimers();
    const onPronto = vi.fn();
    render(<TelaCanal onPronto={onPronto} />);
    fireEvent.click(screen.getByTestId("setup-canal-zernio"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    fireEvent.click(screen.getByRole("button", { name: "conectar" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    fireEvent.click(screen.getByTestId("canal-acordar"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByTestId("fusao")).toBeInTheDocument();
    // A cena é aria-hidden: o leitor de tela ouve para onde ela leva.
    expect(screen.getByRole("status")).toHaveTextContent("Canal conectado. Preparando a sua plataforma.");
    expect(onPronto).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(voo.pousar).toHaveBeenCalledWith(expect.objectContaining({ tamanho: 96 }), "acordada");
    expect(onPronto).toHaveBeenCalledWith({ provedor: "zernio" });
    expect(voo.pousar.mock.invocationCallOrder[0]).toBeLessThan(onPronto.mock.invocationCallOrder[0]);
  });

  it("com movimento reduzido: “Continuar” segue na hora, sem fusão e sem pousar o símbolo", async () => {
    medirTudo();
    reduzirMovimento(true);
    const onPronto = vi.fn();
    render(<TelaCanal onPronto={onPronto} />);
    fireEvent.click(screen.getByTestId("setup-canal-zernio"));
    fireEvent.click(await screen.findByRole("button", { name: "conectar" }));
    fireEvent.click(await screen.findByTestId("canal-acordar"));
    await waitFor(() => expect(onPronto).toHaveBeenCalledWith({ provedor: "zernio" }));
    expect(screen.queryByTestId("fusao")).not.toBeInTheDocument();
    expect(voo.pousar).not.toHaveBeenCalled();
  });

  it("chegando com o símbolo em voo, o cartão espera por ele", () => {
    voo.ativo = true;
    render(<TelaCanal onPronto={vi.fn()} />);
    expect(screen.getByTestId("setup-canal-painel")).toHaveAttribute("data-chegada", "espera");
  });

  it("abre direto na lista, sem o pedido da chave e sem guarda: o primeiro clique numa linha vale na hora", async () => {
    render(<TelaCanal onPronto={vi.fn()} />);
    expect(screen.queryByTestId("setup-chave")).not.toBeInTheDocument();
    expect(screen.queryByTestId("setup-chave-depois")).not.toBeInTheDocument();
    expect(screen.queryByText("Ligue a IA da sua atendente")).not.toBeInTheDocument();
    expect(screen.getByTestId("tela-canal")).not.toHaveAttribute("data-assentando");
    expect(screen.getByTestId("setup-skip-channel")).toBeEnabled();
    fireEvent.click(screen.getByTestId("setup-canal-zernio"));
    await waitFor(() => expect(setProvider).toHaveBeenCalledWith("zernio"));
  });

  it("a prop da chave não existe mais", () => {
    // @ts-expect-error o Canal não pede a chave (ela fica na conversa e em Configurações).
    render(<TelaCanal onPronto={vi.fn()} pedirChave />);
    expect(screen.queryByTestId("setup-chave")).not.toBeInTheDocument();
    expect(screen.getByTestId("setup-canal-zernio")).toBeInTheDocument();
  });

  it("chegando com o símbolo em voo e movimento reduzido, solta o símbolo e o foco vai à primeira linha", async () => {
    reduzirMovimento(true);
    voo.ativo = true;
    render(<TelaCanal onPronto={vi.fn()} />);
    expect(voo.soltar).toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement?.id).toBe("canal-linha-zernio"));
  });
});

describe("TelaCanal: folga para o botão do guia no celular", () => {
  it("com o botão do guia na tela, o celular ganha folga embaixo para o fim do cartão sair de baixo dele", () => {
    const css = lerCss("components/setup/telas/Canal.module.css");
    const midia = css.slice(css.indexOf("@media (max-width: 899px)"));
    expect(css).toContain("@media (max-width: 899px)");
    expect(bloco(midia, ":global(body:has([data-acima-do-canto])) .pagina")).toMatch(/padding-bottom:\s*168px/);
  });
});
