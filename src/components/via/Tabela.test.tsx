import { act, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DURACAO_DO_DESTAQUE } from "@/hooks/useResultadoNaLista";
import { CONSULTA_DO_CELULAR, TIPO_DO_ARRASTO, Tabela, type ColunaDaTabela } from "./Tabela";

type Pessoa = { id: string; nome: string; email: string; cidade: string; feito?: boolean };

const PESSOAS: Pessoa[] = [
  { id: "p1", nome: "Ana Souza", email: "ana@exemplo.com", cidade: "Recife" },
  { id: "p2", nome: "Bruno Lima", email: "bruno@exemplo.com", cidade: "Natal", feito: true },
];

const COLUNAS: ColunaDaTabela<Pessoa>[] = [
  { id: "nome", titulo: "Nome", principal: true, celula: (p) => <span>{p.nome}</span> },
  { id: "cidade", titulo: "Cidade", esconderAbaixoDe: 1440, celula: (p) => p.cidade },
  {
    id: "marcar",
    titulo: "Marcar",
    tituloOculto: true,
    interativa: true,
    celula: (p) => <input type="checkbox" aria-label={`Marcar ${p.nome}`} />,
  },
];

function tabela(props: Partial<Parameters<typeof Tabela<Pessoa>>[0]> = {}) {
  const aoAbrir = vi.fn();
  const utils = render(
    <Tabela<Pessoa>
      rotulo="Pessoas"
      linhas={PESSOAS}
      chave={(p) => p.id}
      colunas={COLUNAS}
      vazio={<p>Ninguém ainda</p>}
      aoAbrir={aoAbrir}
      acoes={(p) => <button type="button">Ações para {p.nome}</button>}
      celular={{ titulo: (p) => p.nome, detalhe: (p) => p.email, lado: (p) => p.cidade, inicio: () => <span>●</span> }}
      atributosDaLinha={(p) => ({ "data-testid": "pessoa", "data-nome": p.nome })}
      apagada={(p) => !!p.feito}
      data-via-mask
      {...props}
    />,
  );
  return { aoAbrir, ...utils };
}

function celularLigado(ligado: boolean) {
  window.matchMedia = ((consulta: string) => ({
    matches: ligado && consulta === CONSULTA_DO_CELULAR,
    media: consulta,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const original = window.matchMedia;
const rolarOriginal = Element.prototype.scrollIntoView;
beforeEach(() => celularLigado(false));
afterEach(() => {
  window.matchMedia = original;
  Element.prototype.scrollIntoView = rolarOriginal;
});

describe("Tabela no computador", () => {
  it("mostra o cabeçalho, o título oculto só para o leitor de tela e as linhas com os atributos", () => {
    tabela();
    const t = screen.getByRole("table", { name: "Pessoas" });
    expect(within(t).getByRole("columnheader", { name: "Nome" })).toBeInTheDocument();
    expect(within(t).getByRole("columnheader", { name: "Marcar" }).querySelector(".sr-only")).not.toBeNull();
    expect(within(t).getByRole("columnheader", { name: "Ações" })).toBeInTheDocument();
    const linhas = screen.getAllByTestId("pessoa");
    expect(linhas.map((l) => l.getAttribute("data-nome"))).toEqual(["Ana Souza", "Bruno Lima"]);
    expect(linhas[1]).toHaveAttribute("data-apagada", "");
    expect(linhas[0]).not.toHaveAttribute("data-apagada");
  });

  it("abre a linha pelo clique em qualquer célula e pelo botão do nome, uma vez só", () => {
    const { aoAbrir } = tabela();
    fireEvent.click(screen.getByRole("cell", { name: "Recife" }));
    expect(aoAbrir).toHaveBeenLastCalledWith(PESSOAS[0]);
    fireEvent.click(screen.getByRole("button", { name: "Bruno Lima" }));
    expect(aoAbrir).toHaveBeenCalledTimes(2);
    expect(aoAbrir).toHaveBeenLastCalledWith(PESSOAS[1]);
  });

  it("não abre a linha pelo clique na célula interativa nem no menu da linha", () => {
    const { aoAbrir } = tabela();
    fireEvent.click(screen.getByRole("checkbox", { name: "Marcar Ana Souza" }));
    fireEvent.click(screen.getByRole("button", { name: "Ações para Ana Souza" }));
    expect(aoAbrir).not.toHaveBeenCalled();
  });

  it("sem aoAbrir, o nome não vira botão", () => {
    tabela({ aoAbrir: undefined });
    expect(screen.queryByRole("button", { name: "Ana Souza" })).toBeNull();
    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
  });

  it("repassa a máscara da telemetria ao corpo da tabela, e só quando pedida", () => {
    const { unmount } = tabela();
    expect(screen.getAllByTestId("pessoa")[0].closest("tbody")).toHaveAttribute("data-via-mask", "");
    unmount();
    tabela({ "data-via-mask": false });
    expect(screen.getAllByTestId("pessoa")[0].closest("tbody")).not.toHaveAttribute("data-via-mask");
  });

  it("marca a coluna que sai em tela menor, no título e nas células", () => {
    tabela();
    expect(screen.getByRole("columnheader", { name: "Cidade" })).toHaveAttribute("data-esconder", "1440");
    expect(screen.getByRole("cell", { name: "Recife" })).toHaveAttribute("data-esconder", "1440");
  });

  it("destaca a linha salva e a traz para a vista, uma vez só", () => {
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    tabela({ destaque: "p2" });
    const [ana, bruno] = screen.getAllByTestId("pessoa");
    expect(bruno.className).toMatch(/linhaDestaque/);
    expect(ana.className).not.toMatch(/linhaDestaque/);
    expect(rolar).toHaveBeenCalledTimes(1);
    expect(rolar.mock.contexts[0]).toBe(bruno);
  });

  it("espera a linha chegar para rolar: destaque que chega no carregando rola depois", () => {
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    const props = { rotulo: "Pessoas", chave: (p: Pessoa) => p.id, colunas: COLUNAS, vazio: <p>Ninguém</p>, celular: { titulo: (p: Pessoa) => p.nome } };
    const { rerender } = render(<Tabela<Pessoa> {...props} linhas={[]} carregando destaque="p2" />);
    expect(rolar).not.toHaveBeenCalled();
    rerender(<Tabela<Pessoa> {...props} linhas={PESSOAS} destaque="p2" />);
    expect(rolar).toHaveBeenCalledTimes(1);
    rerender(<Tabela<Pessoa> {...props} linhas={[...PESSOAS]} destaque="p2" />);
    expect(rolar).toHaveBeenCalledTimes(1);
  });

  it("quem arrasta para copiar um texto da linha não a abre", () => {
    const { aoAbrir } = tabela();
    const selecao = vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "Recife" } as Selection);
    fireEvent.click(screen.getByRole("cell", { name: "Recife" }));
    expect(aoAbrir).not.toHaveBeenCalled();
    selecao.mockRestore();
  });

  it("avisa no desenvolvimento quando a linha abre sem coluna principal (o teclado não abriria)", () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    tabela({ colunas: COLUNAS.map((c) => ({ ...c, principal: false })) });
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining('Tabela "Pessoas"'));
    aviso.mockRestore();
  });

  it("a cascata de entrada para de atrasar depois da 14ª linha", () => {
    const muitas = Array.from({ length: 20 }, (_, i) => ({ id: `x${i}`, nome: `Pessoa ${i}`, email: "", cidade: "" }));
    tabela({ linhas: muitas });
    const linhas = screen.getAllByTestId("pessoa");
    expect(linhas[3].style.getPropertyValue("--i")).toBe("3");
    expect(linhas[19].style.getPropertyValue("--i")).toBe("14");
  });

  it("arrastar: a linha que vai fica marcada, o traço mostra onde cai e soltar devolve as posições", () => {
    const aoSoltar = vi.fn();
    const tres = [...PESSOAS, { id: "p3", nome: "Carla Dias", email: "", cidade: "Olinda" }];
    tabela({ linhas: tres, arrastar: { aoSoltar } });
    const linhas = screen.getAllByTestId("pessoa");
    expect(linhas.every((l) => l.getAttribute("draggable") === "true")).toBe(true);

    fireEvent.dragStart(linhas[0]);
    expect(linhas[0]).toHaveAttribute("data-arrastando", "");
    fireEvent.dragOver(linhas[2]);
    expect(linhas[2]).toHaveAttribute("data-alvo", "depois");
    fireEvent.drop(linhas[2]);
    expect(aoSoltar).toHaveBeenCalledWith(0, 2);
    expect(linhas[0]).not.toHaveAttribute("data-arrastando");
    expect(linhas[2]).not.toHaveAttribute("data-alvo");

    // Subindo, o traço fica acima; soltar na própria linha não muda nada.
    fireEvent.dragStart(linhas[2]);
    fireEvent.dragOver(linhas[1]);
    expect(linhas[1]).toHaveAttribute("data-alvo", "antes");
    fireEvent.dragOver(linhas[2]);
    fireEvent.drop(linhas[2]);
    expect(aoSoltar).toHaveBeenCalledTimes(1);

    // Sair sem soltar limpa a marca.
    fireEvent.dragStart(linhas[1]);
    fireEvent.dragEnd(linhas[1]);
    expect(linhas[1]).not.toHaveAttribute("data-arrastando");
  });

  it("arrastar: o traço sai quando o arrasto deixa o corpo (cabeçalho ou fora), e não pisca de uma linha para outra", () => {
    const tres = [...PESSOAS, { id: "p3", nome: "Carla Dias", email: "", cidade: "Olinda" }];
    tabela({ linhas: tres, arrastar: { aoSoltar: vi.fn() } });
    const linhas = screen.getAllByTestId("pessoa");
    // O dragleave diz para onde o arrasto foi no relatedTarget.
    const sair = (de: HTMLElement, para: Element | null) => {
      const evento = createEvent.dragLeave(de);
      Object.defineProperty(evento, "relatedTarget", { value: para });
      fireEvent(de, evento);
    };

    fireEvent.dragStart(linhas[0]);
    fireEvent.dragOver(linhas[2]);
    expect(linhas[2]).toHaveAttribute("data-alvo", "depois");
    // De uma linha para a outra o destino segue no corpo: o traço fica.
    sair(linhas[2], within(linhas[1]).getByRole("cell", { name: "Natal" }));
    expect(linhas[2]).toHaveAttribute("data-alvo", "depois");
    // Para o cabeçalho, o traço sai; a linha que vai segue marcada (o arrasto continua).
    sair(linhas[2], screen.getByRole("columnheader", { name: "Nome" }));
    expect(screen.getAllByTestId("pessoa").some((l) => l.hasAttribute("data-alvo"))).toBe(false);
    expect(linhas[0]).toHaveAttribute("data-arrastando", "");
    // Volta a uma linha: o traço volta; sai da tabela: some de novo.
    fireEvent.dragOver(linhas[1]);
    expect(linhas[1]).toHaveAttribute("data-alvo", "depois");
    sair(linhas[1], null);
    expect(linhas[1]).not.toHaveAttribute("data-alvo");
  });

  it("arrastar: um dragleave sem destino (o Safari antigo) no mesmo instante de um dragover não apaga o traço", () => {
    const tres = [...PESSOAS, { id: "p3", nome: "Carla Dias", email: "", cidade: "Olinda" }];
    tabela({ linhas: tres, arrastar: { aoSoltar: vi.fn() } });
    const linhas = screen.getAllByTestId("pessoa");
    fireEvent.dragStart(linhas[0]);
    fireEvent.dragOver(linhas[2]);
    expect(linhas[2]).toHaveAttribute("data-alvo", "depois");
    // Os dois no mesmo lote, sem renderizar no meio: o dragover tem que ler o estado de agora.
    act(() => {
      const saida = createEvent.dragLeave(linhas[2]);
      Object.defineProperty(saida, "relatedTarget", { value: null });
      linhas[2].dispatchEvent(saida);
      linhas[2].dispatchEvent(createEvent.dragOver(linhas[2]));
    });
    expect(linhas[2]).toHaveAttribute("data-alvo", "depois");
  });

  it("arrastar: o dado do arrasto é de um tipo próprio, para a chave não cair como texto num campo", () => {
    tabela({ arrastar: { aoSoltar: vi.fn() } });
    const setData = vi.fn();
    fireEvent.dragStart(screen.getAllByTestId("pessoa")[0], { dataTransfer: { setData, effectAllowed: "uninitialized" } });
    expect(TIPO_DO_ARRASTO).toBe("application/x-via-linha");
    expect(setData).toHaveBeenCalledWith("application/x-via-linha", "p1");
    expect(setData).not.toHaveBeenCalledWith("text/plain", expect.anything());
  });

  it("sem arrastar, a linha não arrasta e não aceita o que passa por cima", () => {
    tabela();
    const [ana] = screen.getAllByTestId("pessoa");
    expect(ana).not.toHaveAttribute("draggable");
    expect(fireEvent.dragOver(ana)).toBe(true);
  });

  it("um arquivo arrastado por cima não cai na lista", () => {
    const aoSoltar = vi.fn();
    tabela({ arrastar: { aoSoltar } });
    const [, bruno] = screen.getAllByTestId("pessoa");
    // dragOver sem preventDefault: o navegador não deixa soltar.
    expect(fireEvent.dragOver(bruno)).toBe(true);
    fireEvent.drop(bruno);
    expect(aoSoltar).not.toHaveBeenCalled();
  });

  it("mostra o vazio sem linhas e o carregando enquanto busca", () => {
    const { rerender } = render(
      <Tabela<Pessoa> rotulo="Pessoas" linhas={[]} chave={(p) => p.id} colunas={COLUNAS} vazio={<p>Ninguém ainda</p>} celular={{ titulo: (p) => p.nome }} />,
    );
    expect(screen.getByText("Ninguém ainda")).toBeInTheDocument();
    rerender(
      <Tabela<Pessoa> rotulo="Pessoas" linhas={[]} carregando chave={(p) => p.id} colunas={COLUNAS} vazio={<p>Ninguém ainda</p>} celular={{ titulo: (p) => p.nome }} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Carregando pessoas");
    expect(screen.queryByText("Ninguém ainda")).toBeNull();
  });
});

describe("Tabela no celular", () => {
  it("não arrasta: no toque a tela dá outro caminho para mudar a ordem", () => {
    celularLigado(true);
    tabela({ arrastar: { aoSoltar: vi.fn() } });
    const [ana] = screen.getAllByTestId("pessoa");
    expect(ana.tagName).toBe("LI");
    expect(ana).not.toHaveAttribute("draggable");
  });

  it("vira lista com início, título, detalhe, lado e ações, com a máscara e os atributos", () => {
    celularLigado(true);
    const { aoAbrir } = tabela();
    expect(screen.queryByRole("table")).toBeNull();
    const lista = screen.getByRole("list", { name: "Pessoas" });
    expect(lista).toHaveAttribute("role", "list");
    expect(lista).toHaveAttribute("data-via-mask", "");
    const itens = within(lista).getAllByTestId("pessoa");
    expect(itens).toHaveLength(2);
    expect(itens[1]).toHaveAttribute("data-apagada", "");
    const abrir = within(itens[0]).getByRole("button", { name: /^Ana Souza/ });
    expect(abrir).toHaveTextContent("ana@exemplo.com");
    expect(abrir).toHaveTextContent("Recife");
    fireEvent.click(abrir);
    expect(aoAbrir).toHaveBeenCalledWith(PESSOAS[0]);
    expect(within(itens[0]).getByRole("button", { name: "Ações para Ana Souza" })).toBeInTheDocument();
    // O início (avatar, caixa de concluir) fica fora do botão que abre: não é parte do nome.
    expect(abrir).not.toHaveTextContent("●");
    expect(itens[0]).toHaveTextContent("●");
  });

  it("destaca o item salvo no celular", () => {
    celularLigado(true);
    Element.prototype.scrollIntoView = vi.fn();
    tabela({ destaque: "p1" });
    const [ana, bruno] = screen.getAllByTestId("pessoa");
    expect(ana.className).toMatch(/linhaDestaque/);
    expect(bruno.className).not.toMatch(/linhaDestaque/);
  });

  it("sem aoAbrir, o item não vira botão", () => {
    celularLigado(true);
    tabela({ aoAbrir: undefined });
    const [ana] = screen.getAllByTestId("pessoa");
    expect(within(ana).queryByRole("button", { name: /^Ana Souza/ })).toBeNull();
    expect(ana).toHaveTextContent("Ana Souza");
  });
});

describe("Tabela.module.css", () => {
  const css = readFileSync(resolve(__dirname, "Tabela.module.css"), "utf8");

  it("tira as colunas de apoio antes de a tabela rolar de lado", () => {
    expect(css).toMatch(/@media \(max-width: 1439px\)\s*\{\s*\.tabela \[data-esconder='1440'\]\s*\{\s*display: none;/);
    expect(css).toMatch(/@media \(max-width: 1279px\)\s*\{\s*\.tabela \[data-esconder='1280'\]\s*\{\s*display: none;/);
  });

  it("arrastar: a linha que vai fica pela metade e o traço navy (a tinta do kit) marca onde cai", () => {
    expect(css).toMatch(/\.linha\[data-arrastando\] \{\s*opacity: 0\.5;/);
    expect(css).toMatch(/\.linha\[data-alvo='antes'\] > td \{\s*box-shadow: inset 0 2px 0 var\(--via-tinta\);/);
    expect(css).toMatch(/\.linha\[data-alvo='depois'\] > td \{\s*box-shadow: inset 0 -2px 0 var\(--via-tinta\);/);
    // O kit só lê os tokens do jornada.css: o --via-navy é do index.css antigo.
    expect(css).not.toMatch(/--via-navy\b/);
  });

  it("deixa o menu da linha sempre à vista no toque", () => {
    expect(css).toMatch(/@media \(hover: none\)\s*\{\s*\.tabela td\[data-acoes\] > \*\s*\{\s*opacity: 1;/);
  });

  it("o '...' continua à vista com o foco na linha e com o menu aberto", () => {
    expect(css).toMatch(/\.linha:focus-within td\[data-acoes\] > \*/);
    expect(css).toMatch(/\.tabela td\[data-acoes\] > \[data-state='open'\]/);
  });

  it("o destaque não recomeça a entrada da linha quando sai, e dura o mesmo que o hook", () => {
    const regra = css.slice(css.indexOf(".linhaDestaque {"), css.indexOf("}", css.indexOf(".linhaDestaque {")));
    expect(regra).toMatch(/animation-name: entra, acendeLinha;/);
    expect(regra).toMatch(new RegExp(`animation-duration: var\\(--via-t-revelar\\), ${DURACAO_DO_DESTAQUE}ms;`));
    expect(css).toMatch(new RegExp(`\\.destaque \\{\\s*animation: acendeContorno ${DURACAO_DO_DESTAQUE}ms`));
  });

  it("o contorno do destaque fica por dentro, para a coluna que rola não cortar", () => {
    const quadros = css.slice(css.indexOf("@keyframes acendeContorno"));
    expect(quadros).toMatch(/outline-offset: -2px;/);
    expect(quadros).not.toMatch(/outline-offset: 2px;/);
  });

  it("sem movimento quando a pessoa pede, e o destaque vira fundo parado", () => {
    const calmo = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(calmo).toMatch(/\.linha,\s*\.item\s*\{\s*animation: none;/);
    expect(calmo).toMatch(/\.linhaDestaque\s*\{\s*animation: none;\s*background-color: var\(--via-ciano-nevoa\);/);
  });
});
