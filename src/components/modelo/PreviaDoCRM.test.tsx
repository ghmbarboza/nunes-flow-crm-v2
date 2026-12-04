import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AREAS } from "@/components/casca/areas";
import { AREAS_DO_MODELO, type AreaDoModelo } from "@/lib/modeloDoCRM";
import { PreviaDoCRM, type PropsPreviaDoCRM } from "./PreviaDoCRM";

// Os exemplos vêm do módulo: aqui um conjunto próprio, para provar que a prévia usa o que ele devolve.
const exemplos = vi.hoisted(() => ({
  chamadoCom: [] as unknown[],
  dados: {
    contatos: [
      { nome: "Zélia Quaresma", detalhe: "Contato de teste A" },
      { nome: "Ubirajara Lins", detalhe: "Contato de teste B" },
    ],
    empresas: [{ nome: "Vidraçaria Teste", detalhe: "Empresa de teste" }],
    negocios: [
      { titulo: "Negócio Teste Um", valor: "R$ 1.000" },
      { titulo: "Negócio Teste Dois", valor: "R$ 3.000" },
      { titulo: "Negócio Teste Três", valor: "R$ 2.000" },
      { titulo: "Negócio Teste Quatro", valor: "R$ 500" },
    ],
    tarefas: [
      { titulo: "Tarefa de teste hoje", quando: "Hoje, 9h" },
      { titulo: "Tarefa de teste amanhã", quando: "Amanhã" },
    ],
    agenda: [{ hora: "08:15", titulo: "Compromisso de teste" }],
    produtos: [{ nome: "Produto de teste", preco: "R$ 77" }],
    conversas: [
      { nome: "Zélia Quaresma", ultima: "Mensagem de teste um" },
      { nome: "Ubirajara Lins", ultima: "Mensagem de teste dois" },
    ],
  },
}));
vi.mock("./exemplos", () => ({
  exemplosDoSetor: (setor: unknown) => {
    exemplos.chamadoCom.push(setor);
    return exemplos.dados;
  },
}));

const ETAPAS = ["Novo", "Em conversa", "Proposta", "Ganho"];
const BASE: PropsPreviaDoCRM = {
  areas: ["negocios", "contatos", "whatsapp"],
  abreEm: "negocios",
  etapas: ETAPAS,
  setor: "saude",
  empresa: "Clínica Sorriso Teste",
};

const matchMediaOriginal = window.matchMedia;
function celular(sim: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: sim && q.includes("max-width: 899px"),
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

afterEach(() => {
  window.matchMedia = matchMediaOriginal;
  exemplos.chamadoCom.length = 0;
});

const areaDe = (id: string) => AREAS.find((a) => a.id === id)!;
const tela = () => screen.getByTestId("previa-tela");
const grupo = (titulo: string) => screen.getByRole("group", { name: titulo });
const idsDoGrupo = (titulo: string) =>
  within(grupo(titulo))
    .getAllByRole("button")
    .map((b) => b.getAttribute("data-testid")!.replace("previa-area-", ""));

describe("PreviaDoCRM no computador", () => {
  it("mostra os grupos Seu CRM (na ordem das áreas) e Mais (o resto, na ordem de sempre)", () => {
    render(<PreviaDoCRM {...BASE} />);
    const raiz = screen.getByTestId("modelo-previa");
    expect(raiz).toHaveAttribute("data-variante", "computador");
    // O Dashboard vem em primeiro no Seu CRM, mesmo que o rascunho não o traga, e nunca no Mais.
    expect(BASE.areas).not.toContain("dashboard");
    expect(idsDoGrupo("Seu CRM")).toEqual(["dashboard", "negocios", "contatos", "whatsapp"]);
    expect(idsDoGrupo("Mais")).toEqual(AREAS_DO_MODELO.filter((a) => a !== "dashboard" && !BASE.areas.includes(a)));
    expect(screen.getByText("Clínica Sorriso Teste")).toBeInTheDocument();
  });

  it("rascunho sem área: o menu sem modelo, com o Dashboard no topo sem título vazio", () => {
    render(<PreviaDoCRM {...BASE} areas={[]} abreEm="dashboard" />);
    const topo = document.querySelector('[data-grupo="inicio"]')!;
    expect(topo).not.toBeNull();
    expect(topo).not.toHaveAttribute("role");
    expect(topo).not.toHaveAttribute("aria-labelledby");
    expect(topo.querySelector("p")).toBeNull();
    expect(within(topo as HTMLElement).getAllByRole("button").map((b) => b.getAttribute("data-testid"))).toEqual(["previa-area-dashboard"]);
    expect(idsDoGrupo("Vendas")[0]).toBe("negocios");
  });

  it("abre na abreEm, com o selo Abre aqui só nela", () => {
    render(<PreviaDoCRM {...BASE} areas={["contatos", "negocios"]} />);
    expect(tela()).toHaveAttribute("data-area", "negocios");
    const selos = screen.getAllByTestId("previa-abre-aqui");
    expect(selos).toHaveLength(1);
    expect(selos[0]).toHaveTextContent("Abre aqui");
    expect(screen.getByTestId("previa-area-negocios")).toContainElement(selos[0]);
    expect(screen.getByTestId("previa-area-negocios")).toHaveAttribute("aria-current", "true");
  });

  it.each(AREAS_DO_MODELO)("clicar em %s mostra a tela dela com nome, descrição e o aviso do exemplo", (id) => {
    render(<PreviaDoCRM {...BASE} abreEm={id === "dashboard" ? "negocios" : "dashboard"} areas={["dashboard", "negocios"]} />);
    fireEvent.click(screen.getByTestId(`previa-area-${id}`));
    const t = tela();
    expect(t).toHaveAttribute("data-area", id);
    expect(t).toHaveAccessibleName(areaDe(id).rotulo);
    expect(within(t).getByText(areaDe(id).descricao)).toBeInTheDocument();
    expect(within(t).getByText("Exemplo com dados fictícios")).toBeInTheDocument();
    expect(screen.getByTestId(`previa-area-${id}`)).toHaveAttribute("aria-current", "true");
  });

  it.each(["Enter", " "])("a tecla %j escolhe a área", (tecla) => {
    render(<PreviaDoCRM {...BASE} />);
    for (const id of AREAS_DO_MODELO) {
      const botao = screen.getByTestId(`previa-area-${id}`);
      fireEvent.keyDown(botao, { key: tecla });
      expect(tela()).toHaveAttribute("data-area", id);
    }
  });

  it("todas as áreas são botões no Tab, e as setas andam entre elas", () => {
    render(<PreviaDoCRM {...BASE} />);
    for (const id of AREAS_DO_MODELO) {
      const botao = screen.getByTestId(`previa-area-${id}`);
      expect(botao.tagName).toBe("BUTTON");
      expect(botao).not.toHaveAttribute("tabindex", "-1");
      expect(botao).toBeEnabled();
    }
    const primeira = screen.getByTestId("previa-area-dashboard");
    primeira.focus();
    fireEvent.keyDown(primeira, { key: "ArrowDown" });
    expect(screen.getByTestId("previa-area-negocios")).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(screen.getByTestId("previa-area-metas")).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(primeira).toHaveFocus();
  });

  it("Negócios mostra uma coluna por etapa e acompanha a troca das etapas", () => {
    const { rerender } = render(<PreviaDoCRM {...BASE} />);
    const colunas = () =>
      Array.from(tela().querySelectorAll("[data-etapa]")).map((c) => c.getAttribute("data-etapa"));
    expect(colunas()).toEqual(ETAPAS);
    expect(within(tela()).getByRole("group", { name: "Novo" })).toHaveTextContent("Negócio Teste Um");
    expect(within(tela()).getByText("R$ 3.000")).toBeInTheDocument();
    rerender(<PreviaDoCRM {...BASE} etapas={["Lead", "Fechado"]} />);
    expect(colunas()).toEqual(["Lead", "Fechado"]);
  });

  it("trocar as áreas move a área de grupo sem fechar a tela aberta", () => {
    const { rerender } = render(<PreviaDoCRM {...BASE} />);
    fireEvent.click(screen.getByTestId("previa-area-agenda"));
    expect(idsDoGrupo("Mais")).toContain("agenda");
    rerender(<PreviaDoCRM {...BASE} areas={[...BASE.areas, "agenda"]} />);
    expect(idsDoGrupo("Seu CRM")).toEqual(["dashboard", "negocios", "contatos", "whatsapp", "agenda"]);
    expect(idsDoGrupo("Mais")).not.toContain("agenda");
    expect(tela()).toHaveAttribute("data-area", "agenda");
  });

  it("trocar a abreEm abre a nova e move o selo", () => {
    const { rerender } = render(<PreviaDoCRM {...BASE} />);
    fireEvent.click(screen.getByTestId("previa-area-agenda"));
    rerender(<PreviaDoCRM {...BASE} abreEm="whatsapp" />);
    expect(tela()).toHaveAttribute("data-area", "whatsapp");
    const selos = screen.getAllByTestId("previa-abre-aqui");
    expect(selos).toHaveLength(1);
    expect(screen.getByTestId("previa-area-whatsapp")).toContainElement(selos[0]);
  });

  it("os exemplos vêm de exemplosDoSetor(setor)", () => {
    render(<PreviaDoCRM {...BASE} />);
    expect(exemplos.chamadoCom).toContain("saude");
    fireEvent.click(screen.getByTestId("previa-area-contatos"));
    expect(within(tela()).getByText("Zélia Quaresma")).toBeInTheDocument();
    expect(within(tela()).getByText("Contato de teste B")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("previa-area-whatsapp"));
    expect(within(tela()).getAllByText("Mensagem de teste um").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId("previa-area-produtos"));
    expect(within(tela()).getByText("R$ 77")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("previa-area-agenda"));
    expect(within(tela()).getByText("08:15")).toBeInTheDocument();
  });

  it("o Dashboard tira os números das quantidades do exemplo", () => {
    render(<PreviaDoCRM {...BASE} abreEm="dashboard" areas={["dashboard"]} />);
    const numeros = within(tela()).getByRole("list", { name: "Números de exemplo" });
    const itens = within(numeros).getAllByRole("listitem").map((li) => li.textContent);
    // Cada número bate com a lista da área de mesmo nome (2 tarefas no exemplo, uma só para hoje).
    expect(itens).toEqual(["4Negócios", "2Conversas", "2Tarefas"]);
  });

  it("sob cada barra do Dashboard, só o valor (o nome do negócio fica para o leitor de tela)", () => {
    render(<PreviaDoCRM {...BASE} abreEm="dashboard" areas={["dashboard"]} />);
    const barras = within(tela()).getByText("Negócios por valor").nextElementSibling as HTMLElement;
    const rotulos = within(barras).getAllByRole("listitem").map((li) => li.lastElementChild!);
    expect(rotulos.map((r) => r.lastChild!.textContent)).toEqual(["R$ 1.000", "R$ 3.000", "R$ 2.000", "R$ 500"]);
    expect(rotulos[0]).toHaveTextContent("Negócio Teste Um: R$ 1.000");
  });

  it("clicar em outra área não muda o selo Abre aqui: ele fica na abreEm", () => {
    render(<PreviaDoCRM {...BASE} />);
    fireEvent.click(screen.getByTestId("previa-area-contatos"));
    expect(tela()).toHaveAttribute("data-area", "contatos");
    const selos = screen.getAllByTestId("previa-abre-aqui");
    expect(selos).toHaveLength(1);
    expect(screen.getByTestId("previa-area-negocios")).toContainElement(selos[0]);
    expect(screen.getByTestId("previa-area-contatos")).not.toContainElement(selos[0]);
  });

  it("no computador, a tela de exemplo não repete o selo (ele já está no menu)", () => {
    render(<PreviaDoCRM {...BASE} />);
    expect(within(tela()).queryByText("Abre aqui")).not.toBeInTheDocument();
  });

  it("matchMedia só com addListener (Safari antigo): assina e solta sem quebrar", () => {
    const ouvintes = new Set<unknown>();
    window.matchMedia = ((q: string) => ({
      matches: false,
      media: q,
      addListener: (f: unknown) => ouvintes.add(f),
      removeListener: (f: unknown) => ouvintes.delete(f),
    })) as unknown as typeof window.matchMedia;
    const { unmount } = render(<PreviaDoCRM {...BASE} />);
    expect(screen.getByTestId("modelo-previa")).toHaveAttribute("data-variante", "computador");
    expect(ouvintes.size).toBeGreaterThan(0);
    unmount();
    expect(ouvintes.size).toBe(0);
  });
});

describe("PreviaDoCRM no celular", () => {
  it("mostra o dock com as 4 primeiras e Mais; Mais lista as outras; escolher uma mostra a tela", () => {
    celular(true);
    render(<PreviaDoCRM {...BASE} />);
    expect(screen.getByTestId("modelo-previa")).toHaveAttribute("data-variante", "celular");
    const dock = screen.getByRole("group", { name: "Menu da prévia" });
    const doDock = within(dock)
      .getAllByRole("button")
      .map((b) => b.getAttribute("data-testid"));
    // o Dashboard em primeiro e as 3 do modelo ocupam as 4 vagas
    expect(doDock).toEqual([
      "previa-area-dashboard",
      "previa-area-negocios",
      "previa-area-contatos",
      "previa-area-whatsapp",
      "previa-mais",
    ]);
    expect(within(dock).getByText("Dashboard")).toBeInTheDocument();
    expect(tela()).toHaveAttribute("data-area", "negocios");

    const mais = screen.getByTestId("previa-mais");
    expect(mais).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(mais);
    expect(mais).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByTestId("previa-tela")).not.toBeInTheDocument();
    const outras = AREAS_DO_MODELO.filter((a) => !["negocios", "contatos", "whatsapp", "dashboard"].includes(a));
    for (const id of outras) expect(screen.getByTestId(`previa-area-${id}`)).toBeInTheDocument();
    expect(screen.getByTestId("previa-area-empresas")).toHaveFocus();

    fireEvent.click(screen.getByTestId("previa-area-voz"));
    expect(mais).toHaveAttribute("aria-expanded", "false");
    expect(tela()).toHaveAttribute("data-area", "voz");
    expect(within(tela()).getByText(areaDe("voz").descricao)).toBeInTheDocument();
  });

  it("toda área é escolhível pelo teclado no celular (dock e Mais)", () => {
    celular(true);
    render(<PreviaDoCRM {...BASE} />);
    const alcancadas = new Set<AreaDoModelo>();
    for (const id of ["negocios", "contatos", "whatsapp", "dashboard"] as AreaDoModelo[]) {
      fireEvent.keyDown(screen.getByTestId(`previa-area-${id}`), { key: "Enter" });
      expect(tela()).toHaveAttribute("data-area", id);
      alcancadas.add(id);
    }
    const outras = AREAS_DO_MODELO.filter((a) => !alcancadas.has(a));
    for (const id of outras) {
      fireEvent.click(screen.getByTestId("previa-mais"));
      const botao = screen.getByTestId(`previa-area-${id}`);
      expect(botao.tagName).toBe("BUTTON");
      fireEvent.keyDown(botao, { key: " " });
      expect(tela()).toHaveAttribute("data-area", id);
      alcancadas.add(id);
    }
    expect(alcancadas.size).toBe(AREAS_DO_MODELO.length);
  });

  it("escolher uma área dentro do Mais devolve o foco ao botão Mais (pelo clique e pelo teclado)", () => {
    celular(true);
    render(<PreviaDoCRM {...BASE} />);
    const mais = screen.getByTestId("previa-mais");
    fireEvent.click(mais);
    fireEvent.click(screen.getByTestId("previa-area-voz"));
    expect(tela()).toHaveAttribute("data-area", "voz");
    expect(mais).toHaveFocus();
    expect(mais).toHaveAttribute("data-ativo");
    fireEvent.click(mais);
    const agenda = screen.getByTestId("previa-area-agenda");
    agenda.focus();
    fireEvent.keyDown(agenda, { key: "Enter" });
    expect(tela()).toHaveAttribute("data-area", "agenda");
    expect(mais).toHaveFocus();
  });

  it("com o Mais aberto, o item do dock da área aberta deixa de ser o atual", () => {
    celular(true);
    render(<PreviaDoCRM {...BASE} />);
    const negocios = screen.getByTestId("previa-area-negocios");
    expect(negocios).toHaveAttribute("aria-current", "true");
    fireEvent.click(screen.getByTestId("previa-mais"));
    expect(negocios).not.toHaveAttribute("aria-current");
    expect(negocios).not.toHaveAttribute("data-ativo");
    fireEvent.keyDown(screen.getByTestId("previa-area-agenda"), { key: "Escape" });
    expect(negocios).toHaveAttribute("aria-current", "true");
  });

  it("o texto Abre aqui aparece ao lado do nome da tela que abre primeiro (e só nela)", () => {
    celular(true);
    render(<PreviaDoCRM {...BASE} />);
    expect(within(tela()).getByText("Abre aqui")).toBeInTheDocument();
    expect(tela()).toHaveAccessibleName("Negócios");
    fireEvent.click(screen.getByTestId("previa-area-contatos"));
    expect(within(tela()).queryByText("Abre aqui")).not.toBeInTheDocument();
  });

  it("Esc fecha o Mais e devolve o foco ao botão", () => {
    celular(true);
    render(<PreviaDoCRM {...BASE} />);
    const mais = screen.getByTestId("previa-mais");
    fireEvent.click(mais);
    fireEvent.keyDown(screen.getByTestId("previa-area-agenda"), { key: "Escape" });
    expect(mais).toHaveAttribute("aria-expanded", "false");
    expect(mais).toHaveFocus();
    expect(tela()).toHaveAttribute("data-area", "negocios");
  });

  it("o selo Abre aqui fica na abreEm também no celular", () => {
    celular(true);
    render(<PreviaDoCRM {...BASE} abreEm="whatsapp" />);
    const selos = screen.getAllByTestId("previa-abre-aqui");
    expect(selos).toHaveLength(1);
    expect(screen.getByTestId("previa-area-whatsapp")).toContainElement(selos[0]);
    expect(selos[0]).toHaveTextContent("Abre aqui");
  });

  it("acompanha a mudança do corte de 900 px", () => {
    const ouvintes: (() => void)[] = [];
    let sim = false;
    window.matchMedia = ((q: string) => ({
      matches: sim,
      media: q,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: (_: string, f: () => void) => ouvintes.push(f),
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    render(<PreviaDoCRM {...BASE} />);
    expect(screen.getByTestId("modelo-previa")).toHaveAttribute("data-variante", "computador");
    sim = true;
    act(() => ouvintes.forEach((f) => f()));
    expect(screen.getByTestId("modelo-previa")).toHaveAttribute("data-variante", "celular");
  });
});

describe("PreviaDoCRM: o quadro do funil no Tab só quando rola (P10)", () => {
  const larguras = (scroll: number, cliente: number) => {
    const sw = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(scroll);
    const cw = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(cliente);
    return () => {
      sw.mockRestore();
      cw.mockRestore();
    };
  };
  const quadro = () => within(tela()).getByRole("region", { name: "Funil de exemplo" });

  it("cabe tudo: o quadro não entra no Tab", () => {
    const soltar = larguras(400, 400);
    render(<PreviaDoCRM {...BASE} />);
    expect(quadro()).not.toHaveAttribute("tabindex");
    soltar();
  });

  it("as colunas passam da largura: o quadro entra no Tab, para rolar pelo teclado", () => {
    const soltar = larguras(1800, 600);
    render(<PreviaDoCRM {...BASE} />);
    expect(quadro()).toHaveAttribute("tabindex", "0");
    soltar();
  });

  describe("quando a largura do quadro muda", () => {
    const Original = globalThis.ResizeObserver;
    afterEach(() => {
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = Original;
      vi.restoreAllMocks();
    });

    it("mede de novo quando o quadro muda de largura, e solta o observador ao desmontar", () => {
      const observar = vi.fn();
      const desligar = vi.fn();
      let avisar: (() => void) | null = null;
      class Observador {
        constructor(aoMudar: () => void) {
          avisar = aoMudar;
        }
        observe = observar;
        unobserve() {}
        disconnect = desligar;
      }
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = Observador;
      let largura = 400;
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => largura);
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);

      const { unmount } = render(<PreviaDoCRM {...BASE} />);
      expect(quadro()).not.toHaveAttribute("tabindex");
      expect(observar).toHaveBeenCalledWith(quadro());

      // A janela encolheu (ou as colunas cresceram): agora rola.
      largura = 1800;
      act(() => avisar!());
      expect(quadro()).toHaveAttribute("tabindex", "0");

      unmount();
      expect(desligar).toHaveBeenCalled();
    });

    it("navegador sem ResizeObserver: mede uma vez e não quebra", () => {
      delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(1800);
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
      const { unmount } = render(<PreviaDoCRM {...BASE} />);
      expect(quadro()).toHaveAttribute("tabindex", "0");
      expect(() => unmount()).not.toThrow();
    });
  });
});
