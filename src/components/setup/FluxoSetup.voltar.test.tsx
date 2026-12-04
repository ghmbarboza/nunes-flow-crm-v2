import { createRef } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FluxoSetup, type ControleDoFluxo } from "./FluxoSetup";
import type { Fase } from "./fase";

/** O "Voltar" da barra: a fase anterior abre como revisão, e seguir dali volta para onde a pessoa estava. */

const { dados, avisos } = vi.hoisted(() => ({
  dados: {
    progresso: { completed_steps: [] as string[], current_step: "voce" } as { completed_steps: string[]; current_step: string } | undefined,
  },
  /** O último aviso de "pronto" de cada tela, para chamar depois que ela saiu. */
  avisos: {} as { modelo?: () => void; conversa?: () => void },
}));

vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useSetupProgress: () => ({ data: dados.progresso, isLoading: !dados.progresso }),
}));
vi.mock("@/hooks/useSetupChecklist", () => ({ useSetupChecklist: () => ({ canal: { ok: false } }) }));
vi.mock("@/components/setup/despertar", () => ({
  EtapaDespertar: ({ onContinuar, revisao }: { onContinuar: () => void; revisao?: boolean }) => (
    <div data-testid="despertar" data-revisao={String(!!revisao)}>
      <h1>Oi! Eu sou a sua assistente.</h1>
      <button onClick={onContinuar}>continuar</button>
    </div>
  ),
}));
vi.mock("@/components/setup/conversa/ConversaSetup", () => ({
  ConversaSetup: ({ onTerminar, parte, revisao }: { onTerminar: () => void; parte?: string; revisao?: boolean }) => {
    avisos.conversa = onTerminar;
    return (
      <div data-testid="conversa-chat" data-parte={String(parte)} data-revisao={String(!!revisao)}>
        <h1>Conversa com a assistente</h1>
        <button onClick={onTerminar}>terminar</button>
      </div>
    );
  },
}));
vi.mock("@/components/setup/modelo", () => ({
  TelaModelo: ({ onPronto }: { onPronto: () => void }) => {
    avisos.modelo = onPronto;
    return (
      <div data-testid="tela-modelo">
        <h1>O seu CRM vai ficar assim</h1>
        <button onClick={onPronto}>modelo pronto</button>
      </div>
    );
  },
}));
vi.mock("@/components/setup/dados", () => ({
  TelaDados: ({ onPronto }: { onPronto: () => void }) => (
    <div data-testid="dados-tela">
      <h1>Você já tem clientes em outro lugar?</h1>
      <button onClick={onPronto}>dados prontos</button>
    </div>
  ),
}));
vi.mock("@/components/setup/telas/TelaCanal", () => ({
  TelaCanal: ({ onPronto }: { onPronto: (r: { provedor: string | null }) => void }) => (
    <div data-testid="tela-canal">
      <h1>Conecte o canal de atendimento</h1>
      <button onClick={() => onPronto({ provedor: null })}>depois</button>
    </div>
  ),
}));
vi.mock("@/components/setup/preparando", () => ({
  EtapaPreparando: () => <div data-testid="preparando" />,
}));

const NEGOCIO = ["voce", "empresa", "publico"];
const MODELO = ["pipeline", "modelo"];

/** Os pedidos de "Voltar" chegam com mais de 400 ms entre eles (a guarda do clique duplo). */
let relogio = 1_000_000;
function montar(feitos: string[]) {
  dados.progresso = { completed_steps: feitos, current_step: "voce" };
  const ref = createRef<ControleDoFluxo>();
  const onFase = vi.fn<(f: Fase | null) => void>();
  const onAlcancada = vi.fn<(f: Fase | null) => void>();
  render(<FluxoSetup ref={ref} onFase={onFase} onAlcancada={onAlcancada} />);
  const voltar = () => {
    relogio += 1000;
    vi.spyOn(Date, "now").mockReturnValue(relogio);
    act(() => ref.current?.voltar());
  };
  return { ref, onFase, onAlcancada, voltar };
}

beforeEach(() => {
  vi.restoreAllMocks();
  avisos.modelo = undefined;
  avisos.conversa = undefined;
  window.sessionStorage.clear();
});

describe("FluxoSetup: o Voltar da barra", () => {
  it("de cada passo do 2 ao 6, volta para a fase anterior da trilha, como revisão quando é conversa", () => {
    const { voltar, onFase } = montar([...NEGOCIO, ...MODELO, "dados", "ia"]);
    expect(screen.getByTestId("tela-canal")).toBeInTheDocument();

    voltar();
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-revisao", "true");
    expect(onFase).toHaveBeenLastCalledWith("atendente");

    voltar();
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    voltar();
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    voltar();
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "negocio");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-revisao", "true");
    voltar();
    expect(screen.getByTestId("despertar")).toBeInTheDocument();
    expect(onFase).toHaveBeenLastCalledWith("despertar");

    // O despertar é o passo 1: não há para onde voltar.
    voltar();
    expect(screen.getByTestId("despertar")).toBeInTheDocument();
  });

  it("seguir de uma fase revisitada volta para onde a pessoa estava (a primeira fase aberta)", () => {
    const { voltar } = montar([...NEGOCIO, ...MODELO]);
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();

    voltar();
    voltar();
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-revisao", "true");
    fireEvent.click(screen.getByText("terminar"));
    // O CRM já foi aprovado: a conversa revista leva de volta aos dados, sem passar por ele.
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
  });

  it("a fase que chega pela trilha normal não é revisão, nem depois de um Voltar", () => {
    const { voltar } = montar([...NEGOCIO, ...MODELO, "dados"]);
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-revisao", "false");

    voltar();
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    fireEvent.click(screen.getByText("dados prontos"));
    // A atendente ainda está aberta: ela volta como a conversa de sempre.
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-revisao", "false");
  });

  it("o aviso de uma fase que já saiu não move o fluxo", () => {
    const { voltar } = montar([...NEGOCIO]);
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    const prontoAntigo = avisos.modelo!;

    voltar();
    expect(screen.getByTestId("conversa-chat")).toBeInTheDocument();
    // O "Aprovar" terminou de gravar depois do "Voltar": a conversa revista continua na tela.
    act(() => prontoAntigo());
    expect(screen.getByTestId("conversa-chat")).toBeInTheDocument();
    expect(screen.queryByTestId("dados-tela")).toBeNull();
  });

  it("o aviso atrasado de uma visita antiga não passa, nem com a mesma fase de volta na tela", () => {
    const { voltar } = montar([...NEGOCIO, ...MODELO, "dados"]);
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    const terminouAntiga = avisos.conversa!;

    voltar();
    fireEvent.click(screen.getByText("dados prontos"));
    // A atendente voltou à tela numa visita nova.
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    act(() => terminouAntiga());
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    expect(screen.queryByTestId("tela-canal")).toBeNull();
    // O aviso da visita de agora segue normalmente.
    act(() => avisos.conversa!());
    expect(screen.getByTestId("tela-canal")).toBeInTheDocument();
  });

  it("um clique duplo no Voltar volta uma fase só", () => {
    const { ref, voltar } = montar([...NEGOCIO, ...MODELO, "dados", "ia"]);
    voltar();
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    // O segundo clique, 100 ms depois do primeiro, não conta.
    vi.spyOn(Date, "now").mockReturnValue(relogio + 100);
    act(() => ref.current?.voltar());
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    // Um pedido de verdade, depois, volta de novo.
    voltar();
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
  });

  it("avisa a fase mais adiante alcançada, que o Voltar não muda", () => {
    const { voltar, onAlcancada } = montar([...NEGOCIO, ...MODELO, "dados", "ia"]);
    expect(onAlcancada).toHaveBeenLastCalledWith("canal");
    voltar();
    voltar();
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    expect(onAlcancada).toHaveBeenLastCalledWith("canal");
  });

  it("o despertar revisto sabe que é revisão; o de entrada, não", () => {
    const { voltar } = montar(["voce"]);
    expect(screen.getByTestId("conversa-chat")).toBeInTheDocument();
    voltar();
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-revisao", "true");
  });

  it("no preparo, o Voltar não faz nada", () => {
    const { voltar } = montar([...NEGOCIO, ...MODELO, "dados", "ia", "canal"]);
    expect(screen.getByTestId("preparando")).toBeInTheDocument();
    voltar();
    expect(screen.getByTestId("preparando")).toBeInTheDocument();
  });

  it("depois do Voltar, o foco sai da barra e vai para o título da fase", () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = "";
      const barra = document.createElement("button");
      barra.textContent = "Voltar";
      document.body.appendChild(barra);
      const { voltar } = montar([...NEGOCIO, ...MODELO]);
      barra.focus();
      expect(document.activeElement).toBe(barra);

      voltar();
      act(() => vi.advanceTimersByTime(150));
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "O seu CRM vai ficar assim" }));
    } finally {
      vi.useRealTimers();
    }
  });
});
