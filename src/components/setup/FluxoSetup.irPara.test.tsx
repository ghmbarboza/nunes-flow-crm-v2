import { createRef } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FluxoSetup, type ControleDoFluxo } from "./FluxoSetup";
import type { Fase } from "./fase";

/**
 * Os passos clicáveis da barra (`irPara`): o feito abre como revisão, o de onde a pessoa
 * parou volta em modo normal; o atual, os de depois, o preparo e o clique duplo, nada.
 */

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
  ConversaSetup: ({
    onTerminar,
    parte,
    revisao,
    retomada,
  }: {
    onTerminar: () => void;
    parte?: string;
    revisao?: boolean;
    retomada?: boolean;
  }) => {
    avisos.conversa = onTerminar;
    return (
      <div data-testid="conversa-chat" data-parte={String(parte)} data-revisao={String(!!revisao)} data-retomada={String(retomada)}>
        <h1>Conversa com a assistente</h1>
        <button onClick={onTerminar}>terminar</button>
      </div>
    );
  },
}));
vi.mock("@/components/setup/modelo", () => ({
  TelaModelo: ({ onPronto, aoGravar }: { onPronto: () => void; aoGravar?: (gravando: boolean) => void }) => {
    avisos.modelo = onPronto;
    return (
      <div data-testid="tela-modelo">
        <h1>O seu CRM vai ficar assim</h1>
        <button onClick={onPronto}>modelo pronto</button>
        <button onClick={() => aoGravar?.(true)}>começou a gravar</button>
        <button onClick={() => aoGravar?.(false)}>terminou de gravar</button>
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

/** Cada pedido chega mais de 400 ms depois do anterior (a guarda do clique duplo). */
let relogio = 1_000_000;
function montar(feitos: string[]) {
  dados.progresso = { completed_steps: feitos, current_step: "voce" };
  const ref = createRef<ControleDoFluxo>();
  const onFase = vi.fn<(f: Fase | null) => void>();
  const onAlcancada = vi.fn<(f: Fase | null) => void>();
  render(<FluxoSetup ref={ref} onFase={onFase} onAlcancada={onAlcancada} />);
  const depois = () => {
    relogio += 1000;
    vi.spyOn(Date, "now").mockReturnValue(relogio);
  };
  const voltar = () => {
    depois();
    act(() => ref.current?.voltar());
  };
  const irPara = (fase: Fase) => {
    depois();
    act(() => ref.current?.irPara(fase));
  };
  return { ref, onFase, onAlcancada, voltar, irPara };
}

/** Tudo fechado até a atendente: o canal é a fase aberta (a mais adiante). */
const ATE_ATENDENTE = [...NEGOCIO, ...MODELO, "dados", "ia"];

beforeEach(() => {
  vi.restoreAllMocks();
  avisos.modelo = undefined;
  avisos.conversa = undefined;
  window.sessionStorage.clear();
});

describe("FluxoSetup: os passos da barra (irPara)", () => {
  it("um passo feito abre como revisão, e a fase mais adiante não muda", () => {
    const { irPara, onAlcancada, onFase } = montar(ATE_ATENDENTE);
    expect(screen.getByTestId("tela-canal")).toBeInTheDocument();

    irPara("conversa");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "negocio");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-revisao", "true");
    expect(onFase).toHaveBeenLastCalledWith("conversa");

    irPara("despertar");
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-revisao", "true");
    expect(onAlcancada).toHaveBeenLastCalledWith("canal");
  });

  it("revendo o 2, um clique no 4 (feito) abre o 4, e um no 5 abre a atendente como revisão", () => {
    const { irPara, onAlcancada } = montar(ATE_ATENDENTE);
    irPara("conversa");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "negocio");

    irPara("dados");
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    expect(onAlcancada).toHaveBeenLastCalledWith("canal");

    irPara("conversa");
    irPara("atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-revisao", "true");
    expect(onAlcancada).toHaveBeenLastCalledWith("canal");
  });

  it("o passo onde a pessoa parou volta em modo normal", () => {
    // A atendente é a fase aberta: é onde a pessoa parou.
    const { voltar, irPara, onFase } = montar([...NEGOCIO, ...MODELO, "dados"]);
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    voltar();
    voltar();
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();

    irPara("atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-revisao", "false");
    expect(onFase).toHaveBeenLastCalledWith("atendente");
  });

  it("Seu CRM, dados e canal montam a tela normal; seguir dali leva à primeira fase aberta", () => {
    const { irPara } = montar(ATE_ATENDENTE);
    irPara("modelo");
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    irPara("dados");
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    // O canal é onde a pessoa parou: volta a ele pelo passo.
    irPara("canal");
    expect(screen.getByTestId("tela-canal")).toBeInTheDocument();

    // Do Seu CRM revisto, seguir leva ao canal, a primeira fase aberta.
    irPara("modelo");
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    fireEvent.click(screen.getByText("modelo pronto"));
    expect(screen.getByTestId("tela-canal")).toBeInTheDocument();
  });

  it("o atual e os passos de depois não mudam nada", () => {
    const { irPara, onFase } = montar([...NEGOCIO, ...MODELO]);
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    const chamadas = onFase.mock.calls.length;

    irPara("dados");
    irPara("atendente");
    irPara("canal");
    irPara("preparando");
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    expect(onFase).toHaveBeenCalledTimes(chamadas);
  });

  it("revendo um passo, os de depois do onde parou continuam fora", () => {
    const { irPara } = montar([...NEGOCIO, ...MODELO]);
    irPara("conversa");
    irPara("atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "negocio");
  });

  it("no preparo, nenhum passo muda nada", () => {
    const { irPara } = montar([...ATE_ATENDENTE, "canal"]);
    expect(screen.getByTestId("preparando")).toBeInTheDocument();
    irPara("canal");
    irPara("despertar");
    expect(screen.getByTestId("preparando")).toBeInTheDocument();
  });

  it("um clique duplo num passo conta um só", () => {
    const { ref, irPara } = montar(ATE_ATENDENTE);
    irPara("dados");
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    // O segundo, 100 ms depois, não conta.
    vi.spyOn(Date, "now").mockReturnValue(relogio + 100);
    act(() => ref.current?.irPara("conversa"));
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();
    // Um pedido de verdade, depois, conta.
    irPara("conversa");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "negocio");
  });

  it("um Voltar e um clique num passo, colados, contam um só (nos dois sentidos)", () => {
    const { ref, voltar, irPara } = montar(ATE_ATENDENTE);
    voltar();
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    vi.spyOn(Date, "now").mockReturnValue(relogio + 100);
    act(() => ref.current?.irPara("despertar"));
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");

    irPara("modelo");
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    vi.spyOn(Date, "now").mockReturnValue(relogio + 100);
    act(() => ref.current?.voltar());
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
  });

  it("depois de um irPara, a conversa não é mais uma reabertura (retomada falsa)", () => {
    // A atendente é a fase aberta: ela abre como reabertura.
    const { irPara } = montar([...NEGOCIO, ...MODELO, "dados"]);
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-retomada", "true");

    irPara("modelo");
    irPara("atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-retomada", "false");
  });

  it("irPara da fase atual não muda nada: o Continuar da tela ainda leva à fase seguinte", () => {
    // "Seus dados" é a fase aberta (onde a pessoa parou).
    const { irPara } = montar([...NEGOCIO, ...MODELO]);
    irPara("modelo");
    irPara("dados");
    expect(screen.getByTestId("dados-tela")).toBeInTheDocument();

    // Com a retomada já falsa, um irPara da fase atual sem a guarda não daria render,
    // e o "Continuar" da tela ficaria com a visita velha.
    irPara("dados");
    fireEvent.click(screen.getByText("dados prontos"));
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "atendente");
  });

  it("enquanto o Seu CRM grava o Aprovar, a barra e o Voltar não trocam de fase; depois, trocam", () => {
    const { irPara, voltar } = montar(ATE_ATENDENTE);
    irPara("modelo");
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();

    fireEvent.click(screen.getByText("começou a gravar"));
    irPara("conversa");
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();
    voltar();
    expect(screen.getByTestId("tela-modelo")).toBeInTheDocument();

    fireEvent.click(screen.getByText("terminou de gravar"));
    irPara("conversa");
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-parte", "negocio");
  });

  it("depois do clique num passo, o foco sai da barra e vai para o título da fase", () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = "";
      const passo = document.createElement("button");
      passo.textContent = "Passo 3 de 7, Seu CRM (feito)";
      document.body.appendChild(passo);
      const { irPara } = montar(ATE_ATENDENTE);
      passo.focus();
      expect(document.activeElement).toBe(passo);

      irPara("modelo");
      act(() => vi.advanceTimersByTime(150));
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "O seu CRM vai ficar assim" }));
    } finally {
      vi.useRealTimers();
    }
  });
});
