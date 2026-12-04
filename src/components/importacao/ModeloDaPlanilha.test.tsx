import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSULTA_DO_TIPO_EM_LISTA, ModeloDaPlanilha } from "./ModeloDaPlanilha";
import { TEXTO_BAIXAR_MODELO, TEXTO_RESPONSAVEL_NO_MODELO, TITULO_MODELO } from "./textos";
import { MODELOS_DA_PLANILHA, csvDoModelo } from "@/lib/planilhaModelo";
import type { ImportKind } from "@/lib/importacao";

const { downloadCsv } = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock("@/lib/csv", async (original) => ({ ...(await original<typeof import("@/lib/csv")>()), downloadCsv }));
// O Select do Radix não abre no jsdom: no celular a escolha vira um <select> nativo com as mesmas opções.
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));

const TODOS: ImportKind[] = ["contacts", "companies", "deals", "activities"];
// Os tipos são o Segmentado do kit: um grupo de rádio, escolha única à vista.
const abas = () => screen.getAllByRole("radio").map((t) => t.textContent);
const abrirAba = (nome: string) => fireEvent.click(screen.getByRole("radio", { name: nome }));
// O bloco do tipo escolhido (só ele fica na tela).
const painelAberto = () => screen.getByTestId(/^modelo-(deals|contacts|companies|activities)$/);

beforeEach(() => vi.clearAllMocks());

describe("ModeloDaPlanilha", () => {
  it("o título e as abas na ordem, com Negócios aberta", () => {
    render(<ModeloDaPlanilha tipos={TODOS} />);
    expect(screen.getByRole("region", { name: TITULO_MODELO })).toBeInTheDocument();
    expect(abas()).toEqual(["Negócios", "Contatos", "Empresas", "Atividades"]);
    expect(screen.getByRole("radio", { name: "Negócios" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radiogroup", { name: "Tipo da planilha" })).toBeInTheDocument();
  });

  it("no onboarding (sem Atividades), só as três abas", () => {
    render(<ModeloDaPlanilha tipos={["contacts", "companies", "deals"]} />);
    expect(abas()).toEqual(["Negócios", "Contatos", "Empresas"]);
  });

  it("sem Negócios entre os tipos, a primeira aba é a de Contatos", () => {
    render(<ModeloDaPlanilha tipos={["contacts", "companies"]} />);
    expect(abas()).toEqual(["Contatos", "Empresas"]);
    expect(screen.getByRole("radio", { name: "Contatos" })).toHaveAttribute("aria-checked", "true");
  });

  it.each(TODOS)("%s: as colunas na ordem, cada uma com o nome e o exemplo", (tipo) => {
    render(<ModeloDaPlanilha tipos={TODOS} />);
    const nome = { deals: "Negócios", contacts: "Contatos", companies: "Empresas", activities: "Atividades" }[tipo];
    if (tipo !== "deals") abrirAba(nome);
    const lista = within(painelAberto()).getByRole("list", { name: `Colunas da planilha de ${nome.toLowerCase()}, na ordem` });
    const { colunas, nota } = MODELOS_DA_PLANILHA[tipo];
    expect(lista.tagName).toBe("OL");
    expect(lista).toHaveAttribute("role", "list");
    expect(within(lista).getAllByRole("listitem").map((c) => c.textContent)).toEqual(colunas.map((c) => `${c.nome}Exemplo: ${c.exemplo}`));
    expect(painelAberto()).toHaveTextContent(nota);
    expect(painelAberto()).toHaveTextContent(TEXTO_RESPONSAVEL_NO_MODELO);
  });

  it("todas as colunas ficam à vista: a lista quebra em linhas, sem rolagem de lado", () => {
    render(<ModeloDaPlanilha tipos={TODOS} />);
    const lista = within(painelAberto()).getByRole("list");
    expect(lista.className).toMatch(/grid-cols-\[repeat\(auto-fill,minmax\(8rem,1fr\)\)\]/);
    expect(lista.className).not.toMatch(/overflow-x/);
  });

  it("Baixar planilha modelo baixa o arquivo da aba aberta, com o CSV dela", () => {
    render(<ModeloDaPlanilha tipos={TODOS} />);
    fireEvent.click(within(painelAberto()).getByRole("button", { name: TEXTO_BAIXAR_MODELO }));
    expect(downloadCsv).toHaveBeenLastCalledWith("modelo-negocios.csv", csvDoModelo("deals"));
    abrirAba("Contatos");
    fireEvent.click(within(painelAberto()).getByRole("button", { name: TEXTO_BAIXAR_MODELO }));
    expect(downloadCsv).toHaveBeenLastCalledWith("modelo-contatos.csv", csvDoModelo("contacts"));
    expect(downloadCsv).toHaveBeenCalledTimes(2);
  });

  it("trocar de tipo mostra só o bloco do tipo escolhido, com o botão dele", () => {
    render(<ModeloDaPlanilha tipos={TODOS} />);
    abrirAba("Atividades");
    expect(screen.getByRole("radio", { name: "Atividades" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("modelo-activities")).toBeInTheDocument();
    expect(screen.queryByTestId("modelo-deals")).toBeNull();
    expect(screen.getByTestId("modelo-baixar-activities")).toBeInTheDocument();
  });

  it("os tipos mudam e a aba aberta sai: volta para a primeira", () => {
    const { rerender } = render(<ModeloDaPlanilha tipos={TODOS} />);
    abrirAba("Atividades");
    expect(screen.getByRole("radio", { name: "Atividades" })).toHaveAttribute("aria-checked", "true");
    rerender(<ModeloDaPlanilha tipos={["contacts", "companies", "deals"]} />);
    expect(screen.getByRole("radio", { name: "Negócios" })).toHaveAttribute("aria-checked", "true");
    expect(within(painelAberto()).getByRole("button", { name: TEXTO_BAIXAR_MODELO })).toBeInTheDocument();
  });

  it("e-mail e site quebram depois do @ e do //, não no meio do domínio", () => {
    render(<ModeloDaPlanilha tipos={TODOS} />);
    const email = within(painelAberto()).getByText((_, el) => el?.tagName === "SPAN" && el.textContent === "Exemplo: marina@exemplo.com.br");
    expect(email.innerHTML).toMatch(/@<wbr>exemplo\.com\.br/);
    abrirAba("Empresas");
    const site = within(painelAberto()).getByText((_, el) => el?.tagName === "SPAN" && el.textContent === "Exemplo: https://exemplo.com.br");
    expect(site.innerHTML).toMatch(/https:\/\/<wbr>exemplo\.com\.br/);
  });

  it("sem tipos, não mostra nada", () => {
    const { container } = render(<ModeloDaPlanilha tipos={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ModeloDaPlanilha no celular (abaixo de 640 px)", () => {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((consulta: string) => ({
      matches: consulta === "(max-width: 639px)", media: consulta, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = original;
  });

  it("a escolha do tipo é uma lista com todos os tipos: nenhum fica escondido no fim de uma faixa que rola", () => {
    expect(CONSULTA_DO_TIPO_EM_LISTA).toBe("(max-width: 639px)");
    render(<ModeloDaPlanilha tipos={TODOS} />);
    // Sem o Segmentado: com quatro tipos, ele rolava de lado e "Atividades" ficava cortada.
    expect(screen.queryByRole("radiogroup")).toBeNull();
    const tipo = screen.getByLabelText("Tipo da planilha");
    expect(tipo.tagName).toBe("SELECT");
    expect(tipo).not.toHaveAttribute("aria-label");
    expect(within(tipo).getAllByRole("option").map((o) => o.textContent)).toEqual(["Negócios", "Contatos", "Empresas", "Atividades"]);
    expect(tipo).toHaveValue("deals");
    expect(painelAberto()).toHaveAttribute("data-testid", "modelo-deals");
  });

  it("escolher na lista mostra o bloco do tipo, com o botão dele", () => {
    render(<ModeloDaPlanilha tipos={TODOS} />);
    fireEvent.change(screen.getByLabelText("Tipo da planilha"), { target: { value: "activities" } });
    expect(screen.getByTestId("modelo-activities")).toBeInTheDocument();
    expect(screen.queryByTestId("modelo-deals")).toBeNull();
    fireEvent.click(within(painelAberto()).getByRole("button", { name: TEXTO_BAIXAR_MODELO }));
    expect(downloadCsv).toHaveBeenLastCalledWith(MODELOS_DA_PLANILHA.activities.arquivo, csvDoModelo("activities"));
  });

  it("no onboarding (sem Atividades), a lista tem os três tipos", () => {
    render(<ModeloDaPlanilha tipos={["contacts", "companies", "deals"]} />);
    expect(within(screen.getByLabelText("Tipo da planilha")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Negócios", "Contatos", "Empresas"]);
  });
});
