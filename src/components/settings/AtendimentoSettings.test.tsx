// Respostas rápidas (CFG-25): as respostas vêm primeiro, na Tabela, com "Nova resposta" e
// o importar no topo da seção; depois o tempo de resposta (SLA) e a pesquisa de
// satisfação (NPS), cada um na sua seção e gravando só no "Salvar". O formato da
// planilha não muda.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AtendimentoSettings from "./AtendimentoSettings";
import { FRASE_DAS_COLUNAS, fraseDaImportacao } from "./atendimento/importacao";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const h = vi.hoisted(() => ({
  respostas: [] as Record<string, unknown>[],
  // O dataUpdatedAt da consulta: passa do "desde" do salvar quando a lista recarrega.
  versao: 1,
  importando: false,
  salvar: vi.fn(),
  salvarNaHora: vi.fn(),
  excluir: vi.fn(),
  importar: vi.fn(),
  salvarSla: vi.fn(),
  salvarNps: vi.fn(),
  // Objetos estáveis: a tela refaz o formulário quando a configuração muda.
  sla: { is_active: true, first_response_minutes: 30, resolution_hours: 24, alert_threshold_percent: 80, active_channels: ["whatsapp"] },
  nps: { is_active: false, message: "De 0 a 10, qual a nota?", thank_you_message: "Obrigado!", delay_minutes: 5, active_channels: ["whatsapp"] },
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/useActiveChannels", () => ({ useActiveChannels: () => ({ channels: ["whatsapp"], isLoading: false }) }));
vi.mock("@/hooks/useQuickReplies", () => ({
  normalizarAtalho: (s: string) => s.trim().replace(/^\//, "").toLowerCase(),
  useQuickReplies: () => ({ data: h.respostas, isLoading: false, dataUpdatedAt: h.versao }),
  useSaveQuickReply: () => ({ mutateAsync: h.salvar, mutate: h.salvarNaHora, isPending: false }),
  useDeleteQuickReply: () => ({ mutateAsync: h.excluir, isPending: false }),
  useImportQuickReplies: () => ({ mutateAsync: h.importar, isPending: h.importando }),
}));
vi.mock("@/hooks/useSla", () => ({
  SLA_CHANNELS: ["whatsapp", "instagram"],
  useSlaConfig: () => ({ data: h.sla, isLoading: false }),
  useSaveSlaConfig: () => ({ mutateAsync: h.salvarSla, isPending: false }),
}));
vi.mock("@/hooks/useNps", () => ({
  NPS_CHANNELS: ["whatsapp"],
  useNpsConfig: () => ({ data: h.nps, isLoading: false }),
  useSaveNpsConfig: () => ({ mutateAsync: h.salvarNps, isPending: false }),
}));

const RESPOSTA = {
  id: "r1", org_id: "o1", shortcut: "preco", title: "Tabela de preço", message: "Oi {{contact.first_name}}, segue o preço.",
  category: "Vendas", is_active: true, created_by: null, created_at: "2026-11-01", updated_at: "2026-11-01",
};

function arquivo(csv: string): File {
  const f = new File([csv], "respostas.csv", { type: "text/csv" });
  // O jsdom daqui não tem Blob.text().
  Object.defineProperty(f, "text", { value: () => Promise.resolve(csv) });
  return f;
}

const montar = () => render(<MemoryRouter><AtendimentoSettings /></MemoryRouter>);

beforeEach(() => {
  toast.success.mockClear();
  toast.error.mockClear();
  h.respostas = [RESPOSTA];
  h.versao = 1;
  h.importando = false;
  for (const fn of [h.salvar, h.excluir, h.importar, h.salvarSla, h.salvarNps]) fn.mockReset().mockResolvedValue(undefined);
  h.salvarNaHora.mockReset();
});

describe("Respostas rápidas: a ordem das seções", () => {
  it("as respostas primeiro, depois o tempo de resposta e a pesquisa de satisfação", () => {
    montar();
    expect(screen.getAllByRole("heading", { level: 2 }).map((t) => t.textContent)).toEqual([
      "Suas respostas",
      "Tempo de resposta",
      "Pesquisa de satisfação",
    ]);
  });

  it("Nova resposta e o importar ficam no topo da seção das respostas, antes da lista", () => {
    montar();
    const secao = screen.getByTestId("atendimento-respostas");
    // O topo da seção é o <header> do CartaoTopo.
    const topo = secao.querySelector("header")!;
    expect(within(topo).getByTestId("quick-reply-nova")).toHaveTextContent("Nova resposta");
    // O importar é um botão de contorno à vista, não um item de um menu de um item só.
    const importar = within(topo).getByTestId("quick-reply-importar");
    expect(importar.tagName).toBe("BUTTON");
    expect(importar).toHaveAccessibleName("Importar planilha");
    expect(importar).toHaveAttribute("data-variante", "contorno");
    expect(within(topo).queryByTestId("quick-reply-mais")).toBeNull();
    const tabela = within(secao).getByRole("table", { name: "Respostas rápidas" });
    expect(topo.compareDocumentPosition(tabela) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(tabela).getAllByTestId("quick-reply-row")).toHaveLength(1);
  });

  it("sem resposta: o vazio ensina e cria a primeira, e o 'Nova resposta' do topo sai (um botão principal só)", () => {
    h.respostas = [];
    montar();
    expect(screen.queryByTestId("quick-reply-nova")).toBeNull();
    expect(screen.getByTestId("quick-reply-importar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Criar a primeira" }));
    expect(screen.getByRole("dialog", { name: "Nova resposta rápida" })).toBeInTheDocument();
  });
});

describe("Respostas rápidas: a lista", () => {
  it("criar grava o mesmo de hoje e não solta aviso: a lista destaca a linha", async () => {
    montar();
    fireEvent.click(screen.getByTestId("quick-reply-nova"));
    fireEvent.change(screen.getByTestId("quick-reply-shortcut"), { target: { value: "boas" } });
    fireEvent.change(screen.getByTestId("quick-reply-title"), { target: { value: "Boas-vindas" } });
    fireEvent.change(screen.getByTestId("quick-reply-message"), { target: { value: "Olá!" } });
    fireEvent.click(screen.getByTestId("quick-reply-salvar"));
    await waitFor(() => expect(h.salvar).toHaveBeenCalledWith({
      id: undefined, shortcut: "boas", title: "Boas-vindas", message: "Olá!", category: null, is_active: true,
    }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  const linhaDe = (atalho: string) =>
    screen.getAllByTestId("quick-reply-row").find((l) => l.textContent?.includes(`/${atalho}`)) as HTMLElement;

  it("criar: quando a lista recarrega com a resposta nova, a linha dela brilha", async () => {
    const NOVA = { ...RESPOSTA, id: "r2", shortcut: "boas", title: "Boas-vindas", message: "Olá!", category: null };
    h.salvar.mockImplementation(async () => {
      // A consulta recarrega depois do "desde" do salvar, já com a resposta nova.
      h.respostas = [RESPOSTA, NOVA];
      h.versao = Date.now() + 1000;
    });
    montar();
    fireEvent.click(screen.getByTestId("quick-reply-nova"));
    fireEvent.change(screen.getByTestId("quick-reply-shortcut"), { target: { value: "boas" } });
    fireEvent.change(screen.getByTestId("quick-reply-title"), { target: { value: "Boas-vindas" } });
    fireEvent.change(screen.getByTestId("quick-reply-message"), { target: { value: "Olá!" } });
    fireEvent.click(screen.getByTestId("quick-reply-salvar"));
    await waitFor(() => expect(linhaDe("boas").className).toMatch(/linhaDestaque/));
    expect(linhaDe("preco").className).not.toMatch(/linhaDestaque/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("editar: a linha editada brilha quando a lista recarrega", async () => {
    h.salvar.mockImplementation(async () => {
      h.respostas = [{ ...RESPOSTA, title: "Preço novo" }];
      h.versao = Date.now() + 1000;
    });
    montar();
    fireEvent.keyDown(screen.getByTestId("quick-reply-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByTestId("quick-reply-editar"));
    fireEvent.change(screen.getByTestId("quick-reply-title"), { target: { value: "Preço novo" } });
    fireEvent.click(screen.getByTestId("quick-reply-salvar"));
    await waitFor(() => expect(h.salvar).toHaveBeenCalledWith(expect.objectContaining({ id: "r1", title: "Preço novo" })));
    await waitFor(() => expect(linhaDe("preco").className).toMatch(/linhaDestaque/));
    expect(linhaDe("preco")).toHaveTextContent("Preço novo");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("excluir mora no menu da linha e pede confirmação, sem aviso de sucesso", async () => {
    montar();
    fireEvent.keyDown(screen.getByTestId("quick-reply-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByTestId("quick-reply-excluir"));
    const pergunta = await screen.findByRole("alertdialog", { name: "Excluir esta resposta?" });
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(h.excluir).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByTestId("quick-reply-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByTestId("quick-reply-excluir"));
    fireEvent.click(await screen.findByTestId("quick-reply-excluir-confirmar"));
    await waitFor(() => expect(h.excluir).toHaveBeenCalledWith("r1"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o interruptor Ativa grava na hora, como hoje", () => {
    montar();
    fireEvent.click(screen.getByRole("switch", { name: "Ativar a resposta /preco" }));
    expect(h.salvarNaHora).toHaveBeenCalledWith({
      id: "r1", shortcut: "preco", title: "Tabela de preço", message: RESPOSTA.message, category: "Vendas", is_active: false,
    });
  });
});

describe("Respostas rápidas: a planilha", () => {
  it("o formato não muda: lê shortcut, title, message e category", async () => {
    h.importar.mockResolvedValue({ importadas: 1, ignoradas: 1 });
    montar();
    const csv = ["shortcut,title,message,category", "preco,Preço,Custa R$ 10,Vendas", ",sem atalho,,"].join("\n");
    fireEvent.change(screen.getByTestId("quick-reply-arquivo"), { target: { files: [arquivo(csv)] } });
    await waitFor(() => expect(h.importar).toHaveBeenCalledTimes(1));
    expect(h.importar.mock.calls[0][0]).toEqual([
      { shortcut: "preco", title: "Preço", message: "Custa R$ 10", category: "Vendas" },
      { shortcut: "", title: "sem atalho", message: "", category: "" },
    ]);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("1 resposta importada. 1 linha incompleta ficou de fora."));
  });

  it("o botão 'Importar planilha' abre o seletor de arquivo e gira enquanto importa", () => {
    const { unmount } = montar();
    const seletor = screen.getByTestId("quick-reply-arquivo") as HTMLInputElement;
    const abriu = vi.fn();
    seletor.addEventListener("click", abriu);
    fireEvent.click(screen.getByTestId("quick-reply-importar"));
    expect(abriu).toHaveBeenCalledTimes(1);
    unmount();
    h.importando = true;
    montar();
    const importando = screen.getByTestId("quick-reply-importar");
    expect(importando).toHaveAttribute("aria-busy", "true");
    expect(importando).toHaveAttribute("aria-disabled", "true");
  });

  it("sem as colunas, a frase diz o que cada uma é", async () => {
    montar();
    fireEvent.change(screen.getByTestId("quick-reply-arquivo"), { target: { files: [arquivo("atalho,titulo\nx,y")] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(FRASE_DAS_COLUNAS));
    expect(h.importar).not.toHaveBeenCalled();
  });

  it("a frase da importação no plural e no singular", () => {
    expect(fraseDaImportacao(3, 0)).toBe("3 respostas importadas.");
    expect(fraseDaImportacao(1, 2)).toBe("1 resposta importada. 2 linhas incompletas ficaram de fora.");
  });
});

describe("Tempo de resposta e pesquisa de satisfação", () => {
  it("o tempo de resposta só grava no Salvar", async () => {
    montar();
    fireEvent.click(screen.getByRole("switch", { name: "Acompanhar o tempo de resposta" }));
    fireEvent.change(screen.getByTestId("sla-first-response"), { target: { value: "15" } });
    expect(h.salvarSla).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("sla-salvar"));
    await waitFor(() => expect(h.salvarSla).toHaveBeenCalledWith({
      is_active: false, first_response_minutes: 15, resolution_hours: 24, alert_threshold_percent: 80, active_channels: ["whatsapp"],
    }));
    expect(toast.success).toHaveBeenCalledWith("Tempo de resposta salvo.");
  });

  it("a pesquisa só grava no Salvar", async () => {
    montar();
    fireEvent.click(screen.getByRole("switch", { name: "Enviar a pesquisa ao encerrar a conversa" }));
    expect(h.salvarNps).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("nps-salvar"));
    await waitFor(() => expect(h.salvarNps).toHaveBeenCalledWith({
      is_active: true, message: "De 0 a 10, qual a nota?", thank_you_message: "Obrigado!", delay_minutes: 5, active_channels: ["whatsapp"],
    }));
    expect(toast.success).toHaveBeenCalledWith("Pesquisa de satisfação salva.");
  });

  it("os nomes em português no título; a sigla só no apoio", () => {
    montar();
    const sla = screen.getByTestId("atendimento-sla");
    expect(within(sla).getByRole("heading", { level: 2 }).textContent).not.toMatch(/SLA/);
    expect(sla.textContent).toMatch(/SLA/);
    const nps = screen.getByTestId("atendimento-nps");
    expect(within(nps).getByRole("heading", { level: 2 }).textContent).not.toMatch(/NPS/);
  });
});

describe("Respostas rápidas: os textos", () => {
  it("sem travessão na tela, nem no vazio", () => {
    const { container, unmount } = montar();
    expect(container.textContent).not.toMatch(/[—–]/);
    unmount();
    h.respostas = [];
    const vazio = montar();
    expect(vazio.container.textContent).not.toMatch(/[—–]/);
    expect(FRASE_DAS_COLUNAS).not.toMatch(/[—–]/);
  });
});
