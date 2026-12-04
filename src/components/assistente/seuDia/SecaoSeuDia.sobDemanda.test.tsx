import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinhaDoDia, SeuDia } from "@/lib/assistente/seuDia";
import type { PropsDoCartaoEtapa } from "./CartaoEtapa";
import type { PropsDoCartaoTarefa } from "./CartaoTarefa";
import type { PropsDaSecaoSeuDia } from "./SecaoSeuDia";

/* Os cartões vêm sob demanda (React.lazy): o painel monta acima das rotas, e eles e os hooks
   deles não podem entrar no pacote principal. Aqui cada teste começa com os módulos zerados
   (vi.resetModules) e os cartões simulados de novo (vi.doMock), como uma página que acabou de
   abrir: o lazy guarda o que já carregou, e o vi.mock só monta o módulo simulado uma vez. */

const cargas = vi.hoisted(() => ({
  tarefa: 0,
  etapa: 0,
  /** Segura a chegada do cartão de tarefa até o teste soltar. */
  portao: null as Promise<void> | null,
  /** O pedaço do cartão de tarefa não chega (sem rede, ou o site mudou de versão). */
  falhar: false,
}));

vi.mock("@/lib/assistente/rascunho", () => ({ pedirRascunho: vi.fn() }));

function simularCartoes() {
  vi.doMock("./CartaoTarefa", async () => {
    cargas.tarefa += 1;
    if (cargas.portao) await cargas.portao;
    if (cargas.falhar) throw new Error("Failed to fetch dynamically imported module: CartaoTarefa.js");
    return {
      CartaoTarefa: (p: PropsDoCartaoTarefa) => (
        <div data-testid="cartao-tarefa">
          <button type="button" onClick={p.aoCancelar}>Cancelar do cartão</button>
        </div>
      ),
    };
  });
  vi.doMock("./CartaoEtapa", async () => {
    cargas.etapa += 1;
    return {
      CartaoEtapa: (p: PropsDoCartaoEtapa) => (
        <div data-testid="cartao-etapa">
          <button type="button" onClick={p.aoCancelar}>Cancelar do cartão</button>
        </div>
      ),
    };
  });
}

const PARADOS: LinhaDoDia = {
  tipo: "parados",
  titulo: "Negócios parados",
  itens: [{
    id: "d1",
    titulo: "Contrato Acme",
    detalhe: "R$ 12.500,00 · 9 dias sem movimento",
    acoes: [
      { tipo: "criar_tarefa", rotulo: "Criar tarefa", sugestao: { titulo: "Falar com Carla", quando: "2026-11-20", negocioId: "d1", contatoId: "p1" } },
      { tipo: "mover_etapa", rotulo: "Mover etapa", negocioId: "d1", funilId: "f1", etapaId: "e2" },
    ],
  }],
  acoes: [],
};
const SEU_DIA: SeuDia = { dia: "2026-11-20", saudacao: "Bom dia, Ana. Hoje:", linhas: [PARADOS], pendentes: 1 };

async function montar() {
  const { SecaoSeuDia } = await import("./SecaoSeuDia");
  const props: PropsDaSecaoSeuDia = {
    seuDia: SEU_DIA, carregando: false, erro: null, primeiroNome: "Ana", desligado: null,
    aoUsar: vi.fn(), aoNavegar: vi.fn(), aoPerguntar: vi.fn(), aoAlternarAbertura: vi.fn(),
  };
  return render(<SecaoSeuDia {...props} />);
}

const item = () => screen.getByText("Contrato Acme").closest("li") as HTMLElement;

beforeEach(() => {
  vi.resetModules();
  simularCartoes();
  cargas.tarefa = 0;
  cargas.etapa = 0;
  cargas.portao = null;
  cargas.falhar = false;
});

describe("SecaoSeuDia: os cartões sob demanda", () => {
  it("a seção não traz os cartões junto: nada carrega até a pessoa chegar a um botão de cartão", async () => {
    await montar();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(cargas.tarefa).toBe(0);
    expect(cargas.etapa).toBe(0);
  });

  it("o ponteiro sobre o botão adianta o cartão dele, e o foco também (só o daquele botão)", async () => {
    await montar();
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Criar tarefa" }));
    await waitFor(() => expect(cargas.tarefa).toBe(1));
    expect(cargas.etapa).toBe(0);
    fireEvent.focus(screen.getByRole("button", { name: "Mover etapa" }));
    await waitFor(() => expect(cargas.etapa).toBe(1));
    // Abrir depois não carrega de novo.
    fireEvent.click(screen.getByRole("button", { name: "Mover etapa" }));
    expect(await screen.findByTestId("cartao-etapa")).toBeInTheDocument();
    expect(cargas.etapa).toBe(1);
  });

  it("até o cartão chegar, o lugar dele diz Carregando…", async () => {
    let soltar!: () => void;
    cargas.portao = new Promise<void>((r) => {
      soltar = r;
    });
    await montar();
    const botao = screen.getByRole("button", { name: "Criar tarefa" });
    // Só o clique: um segundo pedido do mesmo módulo, com o simulado ainda a caminho, o vitest
    // atende com o módulo de verdade (no navegador, os dois pedidos esperam a mesma carga).
    fireEvent.click(botao);
    const carregando = within(item()).getByRole("status");
    expect(carregando).toHaveTextContent("Carregando…");
    expect(botao).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(botao.getAttribute("aria-controls")!)).toContainElement(carregando);
    await act(async () => {
      soltar();
    });
    expect(await within(item()).findByTestId("cartao-tarefa")).toBeInTheDocument();
    expect(within(item()).queryByRole("status")).toBeNull();
  });

  it("o pedaço do cartão que não chega vira o aviso com o Fechar, sem derrubar o Seu dia", async () => {
    cargas.falhar = true;
    const erroDoConsole = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await montar();
      const botao = screen.getByRole("button", { name: "Criar tarefa" });
      fireEvent.click(botao);
      const aviso = await within(item()).findByRole("alert");
      expect(aviso).toHaveTextContent("Não foi possível abrir. Recarregue a página e tente de novo.");
      expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Bom dia, Ana. Hoje:");
      fireEvent.click(within(aviso).getByRole("button", { name: "Fechar" }));
      expect(within(item()).queryByRole("alert")).toBeNull();
      expect(botao).toHaveAttribute("aria-expanded", "false");
    } finally {
      erroDoConsole.mockRestore();
    }
  });

  it("Esc no botão que abriu o cartão, com ele ainda carregando, fecha só o cartão", async () => {
    let soltar!: () => void;
    cargas.portao = new Promise<void>((r) => {
      soltar = r;
    });
    await montar();
    const botao = screen.getByRole("button", { name: "Criar tarefa" });
    fireEvent.click(botao);
    expect(within(item()).getByRole("status")).toHaveTextContent("Carregando…");
    botao.focus();
    const tecla = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => {
      botao.dispatchEvent(tecla);
    });
    expect(tecla.defaultPrevented).toBe(true);
    expect(within(item()).queryByRole("status")).toBeNull();
    expect(botao).toHaveAttribute("aria-expanded", "false");
    await act(async () => {
      soltar();
    });
  });

  it("Esc no aviso do cartão que não chegou fecha só o cartão, e a tecla não sobe ao painel", async () => {
    cargas.falhar = true;
    const erroDoConsole = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await montar();
      const botao = screen.getByRole("button", { name: "Criar tarefa" });
      fireEvent.click(botao);
      const aviso = await within(item()).findByRole("alert");
      const fechar = within(aviso).getByRole("button", { name: "Fechar" });
      fechar.focus();
      // O painel só fecha com Esc que ninguém tratou (defaultPrevented falso).
      const tecla = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      act(() => {
        fechar.dispatchEvent(tecla);
      });
      expect(tecla.defaultPrevented).toBe(true);
      expect(within(item()).queryByRole("alert")).toBeNull();
      expect(botao).toHaveAttribute("aria-expanded", "false");
    } finally {
      erroDoConsole.mockRestore();
    }
  });
});
