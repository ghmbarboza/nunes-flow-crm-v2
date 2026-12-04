import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QualEscolher } from "./QualEscolher";
import { COMPARACAO, PERGUNTAS_DA_COMPARACAO, PROVEDORES } from "./provedores";

const link = () => screen.getByTestId("canal-qual-escolher");
const janela = () => screen.getByRole("dialog");

function abrir() {
  render(<QualEscolher />);
  link().focus();
  fireEvent.click(link());
  return janela();
}

describe("QualEscolher", () => {
  it("o link é um botão com nome em português e o ícone decorativo", () => {
    render(<QualEscolher />);
    expect(screen.getByRole("button", { name: "Qual escolher?" })).toBe(link());
    expect(link()).toHaveAttribute("type", "button");
    expect(link()).toHaveAttribute("aria-haspopup", "dialog");
    expect(link().querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("abre a janela com o título, a descrição e a identidade", () => {
    abrir();
    expect(janela()).toHaveAccessibleName("Qual escolher?");
    expect(janela()).toHaveAccessibleDescription(
      "As três ligam o WhatsApp à sua atendente. O que muda é o que cada uma pede.",
    );
    expect(janela()).toHaveAttribute("data-identidade", "via");
  });

  it("mostra as três formas, na ordem dos cartões do Canal, com as quatro perguntas e as respostas", () => {
    abrir();
    const formas = within(janela()).getAllByRole("listitem");
    expect(formas.map((f) => within(f).getByRole("heading", { level: 3 }).textContent)).toEqual(
      PROVEDORES.map((p) => p.titulo),
    );
    for (const p of PROVEDORES) {
      const forma = within(screen.getByRole("listitem", { name: p.titulo }));
      const rotulos = forma.getAllByRole("term").map((dt) => dt.textContent);
      expect(rotulos).toEqual(["Para quem é", "O que precisa ter", "Risco", "Tempo para ligar"]);
      const respostas = forma.getAllByRole("definition").map((dd) => dd.textContent);
      expect(respostas).toEqual(PERGUNTAS_DA_COMPARACAO.map((q) => COMPARACAO[p.id][q.chave]));
      expect(forma.getByText(p.dificuldade.rotulo)).toBeInTheDocument();
    }
    // os selos do jeito dos cartões: "Oficial" nas duas oficiais, o aviso na Evolution
    expect(within(screen.getByTestId("qual-escolher-zernio")).getByText("Oficial")).toBeInTheDocument();
    expect(within(screen.getByTestId("qual-escolher-meta_official")).getByText("Oficial")).toBeInTheDocument();
    const evolution = within(screen.getByTestId("qual-escolher-evolution"));
    expect(evolution.getByText("Pode ser bloqueado")).toBeInTheDocument();
    expect(evolution.queryByText("Oficial")).not.toBeInTheDocument();
  });

  it("não mostra preço (pedido do Pedro, 16/11)", () => {
    abrir();
    const texto = janela().textContent ?? "";
    expect(texto).not.toContain("R$");
    expect(texto.toLowerCase()).not.toContain("preço");
    expect(texto.toLowerCase()).not.toContain("valor");
  });

  it("não tem o X com o nome em inglês: o único botão é o Fechar", () => {
    abrir();
    expect(within(janela()).queryByRole("button", { name: /close/i })).not.toBeInTheDocument();
    expect(within(janela()).getAllByRole("button").map((b) => b.textContent)).toEqual(["Fechar"]);
    expect(within(janela()).getByRole("button", { name: "Fechar" })).toHaveAttribute("data-variante", "principal");
  });

  it("Fechar fecha a janela e devolve o foco ao link", async () => {
    abrir();
    fireEvent.click(within(janela()).getByRole("button", { name: "Fechar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(link()));
  });

  it("Esc fecha a janela e devolve o foco ao link", async () => {
    abrir();
    fireEvent.keyDown(janela(), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(link()));
  });

  it("clicar fora fecha a janela", async () => {
    abrir();
    // o Radix escuta o pointerdown fora só depois de um instante da abertura
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("abre e fecha pelo teclado: o foco entra na janela e volta ao link", async () => {
    render(<QualEscolher />);
    link().focus();
    // Enter ou Espaço no botão focado = clique
    fireEvent.click(document.activeElement!);
    await waitFor(() => expect(janela()).toContainElement(document.activeElement as HTMLElement));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(link()));
  });

  it("ao abrir, o foco vai para o começo das formas, e o Fechar fica fora da área que rola", async () => {
    abrir();
    const formas = screen.getByTestId("canal-qual-escolher-formas");
    await waitFor(() => expect(document.activeElement).toBe(formas));
    // O Fechar fica parado embaixo, sempre à vista: não está dentro da área que rola.
    expect(formas).not.toContainElement(screen.getByRole("button", { name: "Fechar" }));
    expect(formas).toContainElement(screen.getByTestId("qual-escolher-zernio"));
    expect(within(formas).getByRole("list")).toBeInTheDocument();
  });

  it("a área das formas entra no Tab: do Fechar, quem usa o teclado volta a ela para rolar", async () => {
    abrir();
    const formas = screen.getByTestId("canal-qual-escolher-formas");
    const fechar = screen.getByRole("button", { name: "Fechar" });
    await waitFor(() => expect(document.activeElement).toBe(formas));
    // O leitor de tela ouve o nome da área quando o foco entra nela.
    expect(screen.getByRole("region", { name: "As três formas de ligar" })).toBe(formas);
    expect(formas).toHaveAttribute("tabindex", "0");

    // A janela prende o Tab: depois do Fechar, ele volta para as formas, e o Shift+Tab faz o caminho de volta.
    fechar.focus();
    fireEvent.keyDown(fechar, { key: "Tab" });
    expect(document.activeElement).toBe(formas);
    fireEvent.keyDown(formas, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(fechar);
  });
});
