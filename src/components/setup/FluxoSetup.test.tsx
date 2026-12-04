import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FluxoSetup } from "./FluxoSetup";
import { abrirConexaoPelosPrimeirosPassos, conexaoVeioDosPrimeirosPassos, voltarAosPrimeirosPassos, voltouDaConversa } from "@/lib/voltaDaConexao";

const { dados, esquecer } = vi.hoisted(() => ({
  dados: {
    progresso: { completed_steps: [] as string[], current_step: "voce" } as { completed_steps: string[]; current_step: string } | null | undefined,
    canalOk: false,
    /**
     * A leitura da chave da Anthropic, para provar que o fluxo não depende dela:
     * sem chave por padrão (o caso em que a antiga tela da chave aparecia).
     */
    chave: { data: false, isLoading: false } as { data: boolean | undefined; isLoading: boolean },
  },
  esquecer: { vezes: 0 },
}));

// O de verdade, contando as chamadas.
vi.mock("@/lib/voltaDaConexao", async (original) => {
  const real = await original<typeof import("@/lib/voltaDaConexao")>();
  return {
    ...real,
    esquecerPrimeirosPassos: () => {
      esquecer.vezes += 1;
      real.esquecerPrimeirosPassos();
    },
  };
});

vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  // `null` é a leitura que voltou sem linha: não está carregando.
  useSetupProgress: () => ({ data: dados.progresso, isLoading: dados.progresso === undefined }),
}));
// Lido a cada renderização: o teste troca a leitura entre uma e outra.
vi.mock("@/hooks/useChaveDaIA", () => ({
  useTemChaveDaIA: () => dados.chave,
}));
vi.mock("@/hooks/useSetupChecklist", () => ({
  useSetupChecklist: () => ({ canal: { ok: dados.canalOk } }),
}));
vi.mock("@/components/setup/despertar", () => ({
  EtapaDespertar: ({ conectado, onContinuar }: { conectado: boolean; onContinuar: () => void }) => (
    <div data-testid="despertar" data-conectado={String(conectado)}>
      <button onClick={onContinuar}>continuar</button>
    </div>
  ),
}));
vi.mock("@/components/setup/conversa/ConversaSetup", () => ({
  ConversaSetup: ({ onTerminar, atraso, parte, retomada }: { onTerminar: () => void; atraso?: number; parte?: string; retomada?: boolean }) => (
    <div data-testid="conversa-chat" data-atraso={String(atraso)} data-parte={String(parte)} data-retomada={String(retomada)}>
      <button onClick={onTerminar}>terminar</button>
    </div>
  ),
}));
vi.mock("@/components/setup/modelo", () => ({
  TelaModelo: ({ onPronto }: { onPronto: () => void }) => (
    <div data-testid="tela-modelo">
      <button onClick={onPronto}>modelo pronto</button>
    </div>
  ),
}));
vi.mock("@/components/setup/dados", () => ({
  TelaDados: ({ onPronto, guardarChegada }: { onPronto: () => void; guardarChegada?: boolean }) => (
    <div data-testid="dados-tela" data-guardar-chegada={String(!!guardarChegada)}>
      <button onClick={onPronto}>dados prontos</button>
    </div>
  ),
}));
vi.mock("@/components/setup/telas/TelaCanal", () => ({
  TelaCanal: ({ onPronto, ...resto }: { onPronto: (r: { provedor: string | null }) => void }) => (
    <div data-testid="tela-canal" data-props={Object.keys(resto).join(",")}>
      <button onClick={() => onPronto({ provedor: "zernio" })}>conectar</button>
      <button onClick={() => onPronto({ provedor: null })}>depois</button>
    </div>
  ),
}));
vi.mock("@/components/setup/preparando", () => ({
  EtapaPreparando: ({ provedor, onRecolherBarra }: { provedor?: string | null; onRecolherBarra?: (s: boolean) => void }) => (
    <div data-testid="preparando" data-provedor={String(provedor)}>
      <button onClick={() => onRecolherBarra?.(true)}>puxar</button>
    </div>
  ),
}));

const NEGOCIO = ["voce", "empresa", "publico"];
/** O que aprovar o modelo grava: a etapa do funil e a marca. */
const MODELO = ["pipeline", "modelo"];
/** A conversa inteira da ordem antiga (antes do CRM planejado). */
const CONVERSA_ANTIGA = ["voce", "empresa", "publico", "ia", "pipeline"];

const conversa = () => screen.getByTestId("conversa-chat");

beforeEach(() => {
  dados.progresso = { completed_steps: [], current_step: "dados" };
  dados.canalOk = false;
  dados.chave = { data: false, isLoading: false };
  esquecer.vezes = 0;
  window.sessionStorage.clear();
});

describe("FluxoSetup", () => {
  it("do zero, sem chave: despertar → negócio → modelo → dados → atendente → canal → preparo, avisando a fase", () => {
    const onFase = vi.fn();
    render(<FluxoSetup onFase={onFase} />);
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-conectado", "false");
    expect(onFase).toHaveBeenLastCalledWith("despertar");

    fireEvent.click(screen.getByText("continuar"));
    // A pausa entre balões fica desligada nos testes.
    expect(conversa()).toHaveAttribute("data-atraso", "0");
    expect(conversa()).toHaveAttribute("data-parte", "negocio");
    expect(conversa()).toHaveAttribute("data-retomada", "false");
    expect(onFase).toHaveBeenLastCalledWith("conversa");

    fireEvent.click(screen.getByText("terminar"));
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    expect(onFase).toHaveBeenLastCalledWith("modelo");

    fireEvent.click(screen.getByText("modelo pronto"));
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    expect(onFase).toHaveBeenLastCalledWith("dados");

    fireEvent.click(screen.getByText("dados prontos"));
    expect(conversa()).toHaveAttribute("data-parte", "atendente");
    expect(conversa()).toHaveAttribute("data-retomada", "false");
    expect(conversa()).toHaveAttribute("data-atraso", "0");
    expect(onFase).toHaveBeenLastCalledWith("atendente");

    fireEvent.click(screen.getByText("terminar"));
    // O canal não recebe nada sobre a chave: ela fica na conversa e em Configurações.
    expect(screen.getByTestId("tela-canal")).toHaveAttribute("data-props", "");
    expect(onFase).toHaveBeenLastCalledWith("canal");

    fireEvent.click(screen.getByText("conectar"));
    expect(screen.getByTestId("preparando")).toHaveAttribute("data-provedor", "zernio");
    expect(onFase).toHaveBeenLastCalledWith("preparando");
    // Uma fase por vez, sem a da chave no meio (o `null` é o progresso carregando).
    expect(onFase.mock.calls.map(([f]) => f).filter((f) => f !== null)).toEqual(["despertar", "conversa", "modelo", "dados", "atendente", "canal", "preparando"]);
  });

  it("“Fazer depois” no canal: o preparo sabe que não há canal", () => {
    dados.progresso = { completed_steps: [...NEGOCIO, ...MODELO, "dados", "ia"], current_step: "canal" };
    render(<FluxoSetup />);
    fireEvent.click(screen.getByText("depois"));
    expect(screen.getByTestId("preparando")).toHaveAttribute("data-provedor", "null");
  });

  it("no Refazer, com o canal já conectado de antes, o despertar diz que está conectado", () => {
    dados.canalOk = true;
    dados.progresso = { completed_steps: ["funil:planilha"], current_step: "dados" };
    render(<FluxoSetup />);
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-conectado", "true");
  });

  it("“Seus dados” segura os cliques da chegada quando vem do “Seu CRM”, e não numa reabertura", () => {
    dados.progresso = { completed_steps: NEGOCIO, current_step: "ia" };
    const tela = render(<FluxoSetup />);
    fireEvent.click(screen.getByText("modelo pronto"));
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-guardar-chegada", "true");
    tela.unmount();

    dados.progresso = { completed_steps: [...NEGOCIO, ...MODELO], current_step: "dados" };
    render(<FluxoSetup />);
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-guardar-chegada", "false");
  });

  it("cada fase leva à primeira ainda aberta depois dela, pulando o que já está fechado", () => {
    // Conta antiga: dados e canal feitos antes de a conversa terminar.
    dados.progresso = { completed_steps: ["dados", "canal", "voce"], current_step: "empresa" };
    render(<FluxoSetup />);
    expect(conversa()).toHaveAttribute("data-parte", "negocio");
    fireEvent.click(screen.getByText("terminar"));
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    fireEvent.click(screen.getByText("modelo pronto"));
    // Os dados já estavam fechados: direto à atendente.
    expect(conversa()).toHaveAttribute("data-parte", "atendente");
    fireEvent.click(screen.getByText("terminar"));
    // O canal também: direto ao preparo.
    expect(screen.getByTestId("preparando")).toBeInTheDocument();
  });

  it("conta antiga com a conversa toda feita: vê o modelo uma vez e volta para onde estava", () => {
    dados.progresso = { completed_steps: ["dados", ...CONVERSA_ANTIGA], current_step: "canal" };
    const { unmount } = render(<FluxoSetup />);
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    fireEvent.click(screen.getByText("modelo pronto"));
    expect(screen.getByTestId("tela-canal")).toBeInTheDocument();
    unmount();

    dados.progresso = { completed_steps: ["dados", ...CONVERSA_ANTIGA, "pulado:canal"], current_step: "canal" };
    render(<FluxoSetup />);
    fireEvent.click(screen.getByText("modelo pronto"));
    expect(screen.getByTestId("preparando")).toBeInTheDocument();
  });

  it("reabrir no meio cai na fase certa, e a conversa sabe que é uma reabertura", () => {
    dados.progresso = { completed_steps: ["voce"], current_step: "empresa" };
    let tela = render(<FluxoSetup />);
    expect(conversa()).toHaveAttribute("data-parte", "negocio");
    expect(conversa()).toHaveAttribute("data-retomada", "true");
    tela.unmount();

    dados.progresso = { completed_steps: NEGOCIO, current_step: "ia" };
    tela = render(<FluxoSetup />);
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    tela.unmount();

    dados.progresso = { completed_steps: [...NEGOCIO, ...MODELO], current_step: "canal" };
    tela = render(<FluxoSetup />);
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    tela.unmount();

    dados.progresso = { completed_steps: [...NEGOCIO, ...MODELO, "pulado:dados"], current_step: "voce" };
    tela = render(<FluxoSetup />);
    expect(conversa()).toHaveAttribute("data-parte", "atendente");
    expect(conversa()).toHaveAttribute("data-retomada", "true");
    tela.unmount();

    dados.progresso = { completed_steps: [...NEGOCIO, ...MODELO, "dados", "ia", "canal"], current_step: "voz" };
    render(<FluxoSetup />);
    expect(screen.getByTestId("preparando")).toBeInTheDocument();
  });

  it("a atendente que chega dos dados, na mesma visita, não é uma reabertura", () => {
    dados.progresso = { completed_steps: [...NEGOCIO, ...MODELO], current_step: "canal" };
    render(<FluxoSetup />);
    fireEvent.click(screen.getByText("dados prontos"));
    expect(conversa()).toHaveAttribute("data-parte", "atendente");
    expect(conversa()).toHaveAttribute("data-retomada", "false");
  });

  it("na troca de fase, com o título ainda escondido, o foco fica na fase e não cai no body", () => {
    vi.useFakeTimers();
    try {
      render(<FluxoSetup />);
      const botao = screen.getByText("continuar");
      botao.focus();
      fireEvent.click(botao);
      // A conversa falsa não tem h1: o foco de reserva vai para a própria fase.
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement).toHaveAttribute("data-fase", "conversa");
    } finally {
      vi.useRealTimers();
    }
  });

  describe("a ida e a volta da conversa “Conectar meu sistema”", () => {
    it("abrindo em outra fase que não “Seus dados”, esquece uma ida e uma volta velhas, uma vez (StrictMode)", () => {
      voltarAosPrimeirosPassos("org-1", true);
      dados.progresso = { completed_steps: ["voce"], current_step: "empresa" };
      render(<StrictMode><FluxoSetup /></StrictMode>);
      expect(conversa()).toBeInTheDocument();
      expect(voltouDaConversa("org-1")).toBe(false);
      expect(esquecer.vezes).toBe(1);
    });

    it("a ida velha também sai", () => {
      abrirConexaoPelosPrimeirosPassos("org-1");
      dados.progresso = { completed_steps: [...NEGOCIO, ...MODELO, "dados", "ia", "canal"], current_step: "voz" };
      render(<FluxoSetup />);
      expect(screen.getByTestId("preparando")).toBeInTheDocument();
      expect(conexaoVeioDosPrimeirosPassos("org-1")).toBe(false);
      expect(esquecer.vezes).toBe(1);
    });

    it("abrindo em “Seus dados”, não mexe: quem lê a volta é a própria etapa", () => {
      voltarAosPrimeirosPassos("org-1", true);
      dados.progresso = { completed_steps: [...NEGOCIO, ...MODELO], current_step: "canal" };
      render(<FluxoSetup />);
      expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
      expect(voltouDaConversa("org-1")).toBe(true);
      // Depois dos dados, a fase seguinte não é "a primeira": nada a esquecer.
      fireEvent.click(screen.getByText("dados prontos"));
      expect(conversa()).toBeInTheDocument();
      expect(esquecer.vezes).toBe(0);
    });
  });

  it("enquanto o progresso carrega, mostra a espera; o preparo pode recolher a barra", () => {
    dados.progresso = undefined;
    const onRecolherBarra = vi.fn();
    const { rerender } = render(<FluxoSetup onRecolherBarra={onRecolherBarra} />);
    expect(screen.getByTestId("setup-step-loading")).toBeInTheDocument();
    dados.progresso = { completed_steps: ["concluido"], current_step: "concluido" };
    rerender(<FluxoSetup onRecolherBarra={onRecolherBarra} />);
    act(() => fireEvent.click(screen.getByText("puxar")));
    expect(onRecolherBarra).toHaveBeenCalledWith(true);
  });
});

describe("FluxoSetup com o progresso nulo", () => {
  it("progresso null vale como vazio: abre no despertar, sem ficar parado na espera", () => {
    dados.progresso = null;
    render(<FluxoSetup />);
    expect(screen.queryByTestId("setup-step-loading")).not.toBeInTheDocument();
    expect(screen.getByTestId("despertar")).toBeInTheDocument();
  });
});

describe("FluxoSetup e a chave da Anthropic (que não é mais fase)", () => {
  /** A fase nunca foi "chave": nem avisada à barra, nem no `data-fase`, nem com o cartão da chave na tela. */
  const semFaseDaChave = (onFase: ReturnType<typeof vi.fn>) => {
    expect(onFase).not.toHaveBeenCalledWith("chave");
    expect(document.querySelector("[data-fase='chave']")).toBeNull();
    expect(screen.queryByTestId("setup-chave")).not.toBeInTheDocument();
    expect(screen.queryByTestId("setup-chave-depois")).not.toBeInTheDocument();
  };

  it.each([
    ["sem a chave", { data: false, isLoading: false }],
    ["com erro na leitura", { data: undefined, isLoading: false }],
    ["com a leitura ainda carregando", { data: undefined, isLoading: true }],
    ["com a chave", { data: true, isLoading: false }],
  ] as const)("%s, a apresentação vai direto à conversa, sem espera e sem a tela da chave", (_, chave) => {
    dados.chave = { ...chave };
    const onFase = vi.fn();
    render(<FluxoSetup onFase={onFase} />);
    fireEvent.click(screen.getByText("continuar"));
    expect(screen.queryByTestId("setup-step-loading")).not.toBeInTheDocument();
    expect(conversa()).toHaveAttribute("data-parte", "negocio");
    expect(conversa()).toHaveAttribute("data-retomada", "false");
    expect(onFase).toHaveBeenLastCalledWith("conversa");
    semFaseDaChave(onFase);
  });

  it("progresso de quem parou na antiga tela da chave (nada da conversa feito): abre no despertar, e dele vai à conversa", () => {
    dados.chave = { data: false, isLoading: false };
    // A tela da chave não deixava marca: o progresso é o do começo.
    dados.progresso = { completed_steps: ["funil:planilha"], current_step: "voce" };
    const onFase = vi.fn();
    render(<FluxoSetup onFase={onFase} />);
    expect(screen.getByTestId("despertar")).toBeInTheDocument();
    expect(onFase).toHaveBeenLastCalledWith("despertar");
    fireEvent.click(screen.getByText("continuar"));
    expect(conversa()).toHaveAttribute("data-parte", "negocio");
    semFaseDaChave(onFase);
  });

  it("reabrindo no meio da conversa, sem a chave, a conversa abre direto (ela oferece a chave na hora que faltar)", () => {
    dados.chave = { data: false, isLoading: false };
    dados.progresso = { completed_steps: ["voce"], current_step: "empresa" };
    const onFase = vi.fn();
    render(<FluxoSetup onFase={onFase} />);
    expect(conversa()).toHaveAttribute("data-retomada", "true");
    semFaseDaChave(onFase);
  });
});
