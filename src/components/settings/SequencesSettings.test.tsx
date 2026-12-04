import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Sequências de e-mail: a lista na Tabela; excluir à vista no celular e no teclado (INT-25)
 * e com a pergunta do `Confirmar`; criar e ligar sem aviso de sucesso, com a falha avisada.
 */
const banco = vi.hoisted(() => ({
  sequencias: [] as unknown[],
  salvar: vi.fn(),
  salvarJa: vi.fn(),
  excluir: vi.fn(),
}));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/hooks/useEmailSequences", () => ({
  useEmailSequences: () => ({ data: banco.sequencias, isLoading: false, error: null }),
  useSaveSequence: () => ({ mutateAsync: banco.salvar, mutate: banco.salvarJa, isPending: false }),
  useDeleteSequence: () => ({ mutateAsync: banco.excluir, isPending: false }),
}));
vi.mock("@/components/email/SequenceSheet", () => ({
  SequenceSheet: ({ sequence }: { sequence: { name: string } | null }) =>
    sequence ? <div data-testid="gaveta-da-sequencia">{sequence.name}</div> : null,
}));

import SequencesSettings from "./SequencesSettings";

const seq = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, is_active: true, stepCount: 3, enrolledCount: 1, ...extra,
});

function abrir() {
  return render(
    <MemoryRouter>
      <SequencesSettings />
    </MemoryRouter>,
  );
}

async function escolherNoMenu(rotuloDoMenu: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: rotuloDoMenu }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

const matchMediaOriginal = window.matchMedia;
function noCelular() {
  window.matchMedia = ((query: string) => ({
    matches: query === "(max-width: 899px)",
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

beforeEach(() => {
  banco.sequencias = [seq("s-1", "Boas-vindas"), seq("s-2", "Reativação", { stepCount: 1, enrolledCount: 0 })];
  banco.salvar.mockReset();
  banco.salvarJa.mockReset();
  banco.excluir.mockReset();
  avisos.success.mockReset();
  avisos.error.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  window.matchMedia = matchMediaOriginal;
});

describe("Sequências: a lista", () => {
  it("a Tabela com as etapas e os inscritos, sob o h2 de hoje", () => {
    abrir();
    expect(screen.getByRole("heading", { level: 2, name: "Sequências de e-mail" })).toBeInTheDocument();
    const linhas = within(screen.getByRole("table", { name: "Sequências de e-mail" })).getAllByTestId("sequence-row");
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toHaveTextContent("Boas-vindas");
    fireEvent.click(within(linhas[0]).getByRole("button", { name: "Boas-vindas" }));
    expect(screen.getByTestId("gaveta-da-sequencia")).toHaveTextContent("Boas-vindas");
  });

  it("excluir fica no '...' de cada linha, sem a lixeira escondida (INT-25)", () => {
    const { container } = abrir();
    expect(screen.getByRole("button", { name: "Ações para Boas-vindas" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ações para Reativação" })).toBeInTheDocument();
    expect(container.querySelector(".opacity-0")).toBeNull();
  });

  it("no celular, o '...' está em cada item da lista, e as etapas abrem por ele", async () => {
    noCelular();
    abrir();
    const lista = screen.getByRole("list", { name: "Sequências de e-mail" });
    const itens = within(lista).getAllByTestId("sequence-row");
    expect(within(itens[0]).getByRole("button", { name: "Ações para Boas-vindas" })).toBeInTheDocument();
    expect(itens[1]).toHaveTextContent("1 etapa · 0 inscritos");
    await escolherNoMenu("Ações para Reativação", "Ver etapas");
    expect(screen.getByTestId("gaveta-da-sequencia")).toHaveTextContent("Reativação");
  });

  it("o Ativa grava na hora e avisa quando falha", () => {
    banco.salvarJa.mockImplementation((_v: unknown, o: { onError: () => void }) => o.onError());
    abrir();
    fireEvent.click(screen.getByRole("switch", { name: "Ativar a sequência Boas-vindas" }));
    expect(banco.salvarJa).toHaveBeenCalledWith({ id: "s-1", name: "Boas-vindas", is_active: false }, expect.anything());
    expect(avisos.error).toHaveBeenCalledWith('Não foi possível desligar a sequência "Boas-vindas". Tente de novo.');
  });
});

describe("Sequências: excluir pede confirmação", () => {
  it("Voltar não exclui; Excluir sequência exclui, sem aviso de sucesso", async () => {
    banco.excluir.mockResolvedValue(undefined);
    abrir();
    await escolherNoMenu("Ações para Boas-vindas", "Excluir");
    const pergunta = await screen.findByTestId("sequence-excluir-confirmar");
    expect(pergunta).toHaveTextContent("Excluir esta sequência?");
    expect(pergunta).toHaveTextContent("os contatos inscritos deixam de receber");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    expect(banco.excluir).not.toHaveBeenCalled();

    await escolherNoMenu("Ações para Boas-vindas", "Excluir");
    await act(async () => {
      fireEvent.click(await screen.findByTestId("sequence-excluir-confirmar-sim"));
    });
    expect(banco.excluir).toHaveBeenCalledWith("s-1");
    await waitFor(() => expect(screen.queryByTestId("sequence-excluir-confirmar")).not.toBeInTheDocument());
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("a falha ao excluir avisa e a pergunta fica aberta", async () => {
    banco.excluir.mockRejectedValue(new Error("Sem conexão."));
    abrir();
    await escolherNoMenu("Ações para Boas-vindas", "Excluir");
    await act(async () => {
      fireEvent.click(await screen.findByTestId("sequence-excluir-confirmar-sim"));
    });
    expect(avisos.error).toHaveBeenCalledWith("Sem conexão.");
    expect(screen.getByTestId("sequence-excluir-confirmar")).toBeInTheDocument();
  });
});

describe("Sequências: criar", () => {
  it("sem nome, o erro no campo e nada gravado; com nome, grava e destaca a linha, sem aviso", async () => {
    banco.salvar.mockImplementation(async () => {
      banco.sequencias = [seq("s-3", "Nutrição", { is_active: false, stepCount: 0, enrolledCount: 0 }), ...banco.sequencias];
      return "s-3";
    });
    const { rerender } = abrir();
    fireEvent.click(screen.getByRole("button", { name: "Nova sequência" }));
    const janela = screen.getByRole("dialog");
    expect(janela).toHaveTextContent("As etapas de e-mail entram depois");
    expect(janela.textContent).not.toMatch(/\bemail\b|[—–]/i);
    await act(async () => {
      fireEvent.click(within(janela).getByRole("button", { name: "Criar sequência" }));
    });
    expect(banco.salvar).not.toHaveBeenCalled();
    expect(within(janela).getByLabelText("Nome da sequência")).toHaveAttribute("aria-invalid", "true");
    expect(janela).toHaveTextContent("Informe o nome da sequência.");

    fireEvent.change(within(janela).getByLabelText("Nome da sequência"), { target: { value: " Nutrição " } });
    await act(async () => {
      fireEvent.click(within(janela).getByRole("button", { name: "Criar sequência" }));
    });
    expect(banco.salvar).toHaveBeenCalledWith({ name: "Nutrição" });
    rerender(
      <MemoryRouter>
        <SequencesSettings />
      </MemoryRouter>,
    );
    const nova = screen.getAllByTestId("sequence-row").find((l) => l.getAttribute("data-nome") === "Nutrição")!;
    expect(nova.className).toMatch(/linhaDestaque/);
    expect(avisos.success).not.toHaveBeenCalled();
  });
});
