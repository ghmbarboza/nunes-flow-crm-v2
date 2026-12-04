import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EtapaDespertar, TEMPOS_DESPERTAR } from "./EtapaDespertar";

const { voo, reduzido, motor } = vi.hoisted(() => ({
  reduzido: { sim: true },
  motor: { fase: "parada" as "parada" | "rodando" | "concluida" | "falhou" },
  voo: {
    ativo: false,
    pousar: vi.fn(),
    voar: vi.fn(() => Promise.resolve()),
    mudarEstado: vi.fn(),
    legenda: vi.fn(),
    soltar: vi.fn(),
  },
}));

vi.mock("@/components/via/simbolo/VooSimbolo", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/via/simbolo/VooSimbolo")>();
  return { ...real, useVooSimbolo: () => voo };
});

// O motor da importação desta aba: aqui só a fase interessa.
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({
  useImportacaoEmSegundoPlano: () => ({ estado: { fase: motor.fase }, iniciar: vi.fn(), limpar: vi.fn(), rodandoAqui: new Set() }),
}));

const matchMediaOriginal = window.matchMedia;

beforeEach(() => {
  vi.clearAllMocks();
  voo.ativo = false;
  reduzido.sim = true;
  motor.fase = "parada";
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: reduzido.sim && query.includes("prefers-reduced-motion: reduce"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

afterEach(() => {
  Object.defineProperty(window, "matchMedia", { writable: true, configurable: true, value: matchMediaOriginal });
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** O jsdom não mede: o símbolo de 144 fica a 100 px do topo (cabe na tela). */
function medirTudo() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    x: 600, y: 100, left: 600, top: 100, right: 744, bottom: 244, width: 144, height: 144, toJSON: () => ({}),
  } as DOMRect);
}

describe("EtapaDespertar (com movimento)", () => {
  it("chegando da fusão, o viajante voa até o símbolo de 144, é solto e ela acorda; “Vamos conversar” o pousa e segue", async () => {
    reduzido.sim = false;
    voo.ativo = true;
    medirTudo();
    vi.useFakeTimers();
    const onContinuar = vi.fn();
    render(<EtapaDespertar conectado onContinuar={onContinuar} />);
    // O símbolo daqui fica escondido enquanto o viajante não chega.
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-fase", "chega");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TEMPOS_DESPERTAR.mira + 20);
    });
    expect(voo.voar).toHaveBeenCalledWith({ x: 672, y: 172, tamanho: 144 }, { estado: "acordada" });
    expect(voo.soltar).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("despertar")).not.toHaveAttribute("data-fase", "chega");
    // O convite entra no fim da fala; o foco vai ao botão logo depois (dentro do
    // act o React só desenha no fim, então o tempo anda em dois trechos).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TEMPOS_DESPERTAR.fim + 10);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    const botao = screen.getByTestId("despertar-continuar");
    expect(document.activeElement).toBe(botao);
    fireEvent.click(botao);
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-fase", "sai");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TEMPOS_DESPERTAR.sai + 10);
    });
    expect(voo.pousar).toHaveBeenCalledWith({ x: 672, y: 172, tamanho: 144 }, "acordada");
    expect(onContinuar).toHaveBeenCalledTimes(1);
    expect(voo.pousar.mock.invocationCallOrder[0]).toBeLessThan(onContinuar.mock.invocationCallOrder[0]);
  });

  it("“Pular animação” solta o viajante e vai direto ao convite", async () => {
    reduzido.sim = false;
    voo.ativo = true;
    medirTudo();
    vi.useFakeTimers();
    // O voo não termina: o pulo acontece no meio dele.
    voo.voar.mockImplementationOnce(() => new Promise(() => {}));
    render(<EtapaDespertar conectado={false} onContinuar={vi.fn()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TEMPOS_DESPERTAR.mira + 20);
    });
    expect(voo.voar).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Pular animação" }));
    expect(voo.soltar).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-fase", "fim");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(document.activeElement).toBe(screen.getByTestId("despertar-continuar"));
    expect(screen.queryByRole("button", { name: "Pular animação" })).not.toBeInTheDocument();
  });
});

describe("EtapaDespertar (movimento reduzido)", () => {
  it("mostra o título e o convite; o botão chama onContinuar uma vez", async () => {
    const onContinuar = vi.fn();
    render(<EtapaDespertar conectado onContinuar={onContinuar} />);
    expect(screen.getByTestId("despertar")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Oi! Eu sou a sua assistente." })).toBeInTheDocument();
    const botao = await screen.findByTestId("despertar-continuar");
    expect(botao).toHaveTextContent("Vamos conversar");
    expect(
      screen.getByText("O canal já está conectado. Agora quero conhecer o seu negócio e montar o CRM do seu jeito."),
    ).toBeInTheDocument();
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(onContinuar).toHaveBeenCalledTimes(1);
  });

  it("sem canal e sem importação: conhecer o negócio, e o canal depois", async () => {
    render(<EtapaDespertar conectado={false} onContinuar={vi.fn()} />);
    await screen.findByTestId("despertar-continuar");
    expect(
      screen.getByText("Quero conhecer o seu negócio e montar o CRM do seu jeito. Depois, ligamos o canal de atendimento."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/O canal já está conectado/)).toBeNull();
  });

  it("com a importação rodando nesta aba: enquanto os dados chegam", async () => {
    motor.fase = "rodando";
    render(<EtapaDespertar conectado={false} onContinuar={vi.fn()} />);
    await screen.findByTestId("despertar-continuar");
    expect(
      screen.getByText("Enquanto os seus dados chegam, quero conhecer o seu negócio e montar o CRM do seu jeito."),
    ).toBeInTheDocument();
  });

  it("importação que já terminou não muda o texto; canal conectado vence a importação", async () => {
    motor.fase = "concluida";
    const { unmount } = render(<EtapaDespertar conectado={false} onContinuar={vi.fn()} />);
    await screen.findByTestId("despertar-continuar");
    expect(screen.getByText(/Depois, ligamos o canal de atendimento\./)).toBeInTheDocument();
    unmount();

    motor.fase = "rodando";
    render(<EtapaDespertar conectado onContinuar={vi.fn()} />);
    await screen.findByTestId("despertar-continuar");
    expect(screen.getByText(/O canal já está conectado/)).toBeInTheDocument();
    expect(screen.queryByText(/Enquanto os seus dados chegam/)).toBeNull();
  });

  it("sem símbolo em voo (o caminho normal agora): o símbolo começa dormindo e acende, sem voar", async () => {
    reduzido.sim = false;
    vi.useFakeTimers();
    render(<EtapaDespertar conectado={false} onContinuar={vi.fn()} />);
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-fase", "dorme");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TEMPOS_DESPERTAR.dorme + 10);
    });
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-fase", "acende");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TEMPOS_DESPERTAR.fim + 10);
    });
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-fase", "fim");
    expect(voo.voar).not.toHaveBeenCalled();
  });

  it("revisto pelo “Voltar”: já abre no fim, sem a apresentação, e o botão diz “Seguir”", () => {
    reduzido.sim = false;
    const onContinuar = vi.fn();
    render(<EtapaDespertar conectado={false} revisao onContinuar={onContinuar} />);
    expect(screen.getByTestId("despertar")).toHaveAttribute("data-fase", "fim");
    const botao = screen.getByTestId("despertar-continuar");
    expect(botao).toHaveTextContent("Seguir");
    expect(screen.queryByText("Pular animação")).toBeNull();
  });
});
