import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PipelineStage } from "@/hooks/useDeals";
import { ReguaDeEtapas, type PropsReguaDeEtapas } from "./ReguaDeEtapas";

const etapa = (id: string, name: string, order: number) => ({ id, name, order }) as unknown as PipelineStage;

const etapas = [
  etapa("s1", "Novo", 1),
  etapa("s2", "Qualificado", 2),
  etapa("s3", "Proposta", 3),
  etapa("s4", "Reunião", 4),
  etapa("s5", "Negociação", 5),
  etapa("s6", "Fechamento", 6),
];

function desenhar(props: Partial<PropsReguaDeEtapas> = {}) {
  const aoEscolher = vi.fn();
  const base: PropsReguaDeEtapas = {
    etapas,
    etapaAtualId: "s5",
    etapaAtualNome: "Negociação",
    estadoDasEtapas: "pronto",
    funilNome: null,
    diasNaEtapa: 4,
    somenteLeitura: false,
    travada: false,
    aoEscolher,
    ...props,
  };
  const r = render(<ReguaDeEtapas {...base} />);
  return {
    ...r,
    aoEscolher,
    /** Desenha de novo com as mesmas props e as mudanças pedidas. */
    mudar: (mais: Partial<PropsReguaDeEtapas>) => r.rerender(<ReguaDeEtapas {...base} {...mais} />),
  };
}

const item = (id: string) => screen.getAllByTestId("deal-etapa").find((e) => e.getAttribute("data-etapa-id") === id)!;

describe("ReguaDeEtapas: a linha de cima", () => {
  it("etapa atual, posição e dias na etapa", () => {
    desenhar();
    expect(screen.getByText("Negociação", { selector: "p span" })).toBeInTheDocument();
    expect(screen.getByText("Etapa 5 de 6 · 4 dias na etapa")).toBeInTheDocument();
  });

  it("1 dia: no singular", () => {
    desenhar({ diasNaEtapa: 1 });
    expect(screen.getByText("Etapa 5 de 6 · 1 dia na etapa")).toBeInTheDocument();
  });

  it("0 dias: entrou hoje", () => {
    desenhar({ diasNaEtapa: 0 });
    expect(screen.getByText("Etapa 5 de 6 · entrou hoje")).toBeInTheDocument();
  });

  it("sem número de dias: só a posição", () => {
    desenhar({ diasNaEtapa: null });
    expect(screen.getByText("Etapa 5 de 6")).toBeInTheDocument();
    expect(screen.queryByText(/na etapa|entrou hoje/)).toBeNull();
  });

  it("com o nome do funil: Funil X · etapa", () => {
    desenhar({ funilNome: "Vendas" });
    expect(screen.getByTestId("deal-funil-nome")).toHaveTextContent("Funil Vendas");
    expect(screen.getByTestId("deal-funil-nome").parentElement).toHaveTextContent("Funil Vendas · Negociação");
  });

  it("o funil que já se chama Funil não repete a palavra", () => {
    desenhar({ funilNome: "Funil de parcerias" });
    expect(screen.getByTestId("deal-funil-nome")).toHaveTextContent(/^Funil de parcerias$/);
  });

  it("sem funil: sem o nome do funil", () => {
    desenhar({ funilNome: null });
    expect(screen.queryByTestId("deal-funil-nome")).toBeNull();
  });

  it("sem etapa atual: Sem etapa, sem posição e nenhuma atual", () => {
    desenhar({ etapaAtualId: null, etapaAtualNome: null });
    expect(screen.getByText("Sem etapa")).toBeInTheDocument();
    expect(screen.queryByText(/^Etapa \d/)).toBeNull();
    expect(screen.getByTestId("deal-regua").querySelector('[aria-current="step"]')).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(6);
  });

  it("sem etapas: não há lista", () => {
    desenhar({ etapas: [], etapaAtualId: null, etapaAtualNome: null });
    expect(screen.queryByTestId("deal-regua")).toBeNull();
    expect(screen.getByText("Sem etapa")).toBeInTheDocument();
  });
});

describe("ReguaDeEtapas: as etapas ainda não chegaram", () => {
  it("carregando: o nome da etapa do negócio e o esqueleto no lugar da lista, sem Sem etapa", () => {
    desenhar({ etapas: [], estadoDasEtapas: "carregando" });
    expect(screen.getByText("Negociação")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Carregando as etapas" })).toBeInTheDocument();
    expect(screen.queryByTestId("deal-regua")).toBeNull();
    expect(screen.queryByText("Sem etapa")).toBeNull();
    expect(screen.queryByText(/^Etapa \d/)).toBeNull();
  });

  it("carregando sem o nome guardado: esqueleto também no nome, nada de Sem etapa", () => {
    desenhar({ etapas: [], estadoDasEtapas: "carregando", etapaAtualNome: null });
    expect(screen.queryByText("Sem etapa")).toBeNull();
    expect(screen.getByRole("status", { name: "Carregando as etapas" })).toBeInTheDocument();
  });

  it("carregando mesmo com etapas em mãos: ainda não desenha a lista", () => {
    desenhar({ estadoDasEtapas: "carregando" });
    expect(screen.queryByTestId("deal-regua")).toBeNull();
  });

  it("falhou: uma linha dizendo isso no lugar da lista, com o nome da etapa", () => {
    desenhar({ etapas: [], estadoDasEtapas: "falhou" });
    expect(screen.getByText("Não deu para carregar as etapas agora.")).toBeInTheDocument();
    expect(screen.getByText("Negociação")).toBeInTheDocument();
    expect(screen.queryByTestId("deal-regua")).toBeNull();
    expect(screen.queryByText("Sem etapa")).toBeNull();
  });

  it("a etapa que não está no funil lido: vale o nome guardado no negócio", () => {
    desenhar({ etapaAtualId: "outra", etapaAtualNome: "Triagem" });
    expect(screen.getByText("Triagem", { selector: "p span" })).toBeInTheDocument();
    expect(screen.queryByText("Sem etapa")).toBeNull();
  });
});

describe("ReguaDeEtapas: a régua", () => {
  it("um item por etapa, na ordem, com o nome inteiro no title", () => {
    desenhar();
    const regua = screen.getByRole("list", { name: "Etapas do funil" });
    expect(regua).toHaveAttribute("data-testid", "deal-regua");
    const itens = within(regua).getAllByTestId("deal-etapa");
    expect(itens.map((e) => e.getAttribute("data-etapa-id"))).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(itens.map((e) => e.getAttribute("title"))).toEqual(etapas.map((e) => e.name));
  });

  it("a atual tem aria-current no elemento do testid e não é botão", () => {
    desenhar();
    const atual = screen.getByTestId("deal-regua").querySelector('[data-testid="deal-etapa"][aria-current="step"]');
    expect(atual).not.toBeNull();
    expect(atual).toHaveAttribute("data-etapa-id", "s5");
    expect(atual!.tagName).not.toBe("BUTTON");
    expect(screen.queryByRole("button", { name: "Mover para Negociação" })).toBeNull();
  });

  it("as anteriores levam o check; as próximas, não", () => {
    desenhar();
    expect(item("s1").querySelector("svg")).not.toBeNull();
    expect(item("s4").querySelector("svg")).not.toBeNull();
    expect(item("s5").querySelector("svg")).toBeNull();
    expect(item("s6").querySelector("svg")).toBeNull();
    expect(item("s1")).toHaveAttribute("data-posicao", "antes");
    expect(item("s6")).toHaveAttribute("data-posicao", "depois");
  });

  it("clicar noutra etapa chama aoEscolher com o id", () => {
    const { aoEscolher } = desenhar();
    fireEvent.click(screen.getByRole("button", { name: "Mover para Fechamento" }));
    expect(aoEscolher).toHaveBeenCalledWith("s6");
    fireEvent.click(screen.getByRole("button", { name: "Mover para Novo" }));
    expect(aoEscolher).toHaveBeenLastCalledWith("s1");
  });

  it("clicar na atual não chama", () => {
    const { aoEscolher } = desenhar();
    fireEvent.click(item("s5"));
    expect(aoEscolher).not.toHaveBeenCalled();
  });

  it("a atual recebe foco só pelo código (tabIndex -1)", () => {
    desenhar();
    expect(item("s5")).toHaveAttribute("tabindex", "-1");
    expect(item("s6")).not.toHaveAttribute("tabindex");
  });

  it("somente leitura (negócio fechado): nenhum botão, a atual com aria-current", () => {
    const { aoEscolher } = desenhar({ somenteLeitura: true });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^Mover para/ })).toBeNull();
    const itens = screen.getAllByTestId("deal-etapa");
    expect(itens).toHaveLength(6);
    for (const e of itens) expect(e.tagName).toBe("SPAN");
    expect(item("s5")).toHaveAttribute("aria-current", "step");
    expect(item("s6")).not.toHaveAttribute("aria-current");
    // Só a atual entra no foco pelo código; as outras não são focáveis.
    expect(item("s6")).not.toHaveAttribute("tabindex");
    fireEvent.click(item("s6"));
    expect(aoEscolher).not.toHaveBeenCalled();
  });

  it("travada: os botões ficam disabled e nada é chamado", () => {
    const { aoEscolher } = desenhar({ travada: true });
    const botoes = screen.getAllByRole("button");
    expect(botoes).toHaveLength(5);
    for (const b of botoes) expect(b).toBeDisabled();
    fireEvent.click(item("s6"));
    expect(aoEscolher).not.toHaveBeenCalled();
  });
});

describe("ReguaDeEtapas: no estreito, a atual aparece", () => {
  const medidas: Array<[keyof HTMLElement, PropertyDescriptor | undefined]> = [];

  function medir(nome: "scrollWidth" | "clientWidth" | "offsetLeft" | "offsetWidth", valor: (el: HTMLElement) => number) {
    medidas.push([nome, Object.getOwnPropertyDescriptor(HTMLElement.prototype, nome)]);
    Object.defineProperty(HTMLElement.prototype, nome, {
      configurable: true,
      get(this: HTMLElement) {
        return valor(this);
      },
    });
  }

  afterEach(() => {
    for (const [nome, descritor] of medidas.splice(0)) {
      if (descritor) Object.defineProperty(HTMLElement.prototype, nome, descritor);
    }
  });

  // 6 etapas de 124 px (120 + 4 de espaço) numa lista de 300 px.
  function lista360() {
    medir("scrollWidth", (el) => (el.tagName === "OL" ? 6 * 124 - 4 : 0));
    medir("clientWidth", (el) => (el.tagName === "OL" ? 300 : 0));
    medir("offsetWidth", (el) => (el.tagName === "LI" ? 120 : 0));
    medir("offsetLeft", (el) => {
      if (el.tagName !== "LI") return 0;
      return Array.from(el.parentElement!.children).indexOf(el) * 124;
    });
  }

  it("ao montar, a lista rola de lado até a atual, sem rolar a janela", () => {
    lista360();
    const rolarJanela = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = rolarJanela;
    try {
      desenhar({ etapaAtualId: "s5" });
      // A 5ª começa em 496: centrada, 496 - (300 - 120) / 2 = 406.
      expect(screen.getByTestId("deal-regua").scrollLeft).toBe(406);
      expect(rolarJanela).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("quando a etapa muda, rola de novo (sem passar do fim)", () => {
    lista360();
    const { mudar } = desenhar({ etapaAtualId: "s1" });
    expect(screen.getByTestId("deal-regua").scrollLeft).toBe(0);
    mudar({ etapaAtualId: "s6", diasNaEtapa: 0 });
    // O fim da rolagem é 740 - 300 = 440.
    expect(screen.getByTestId("deal-regua").scrollLeft).toBe(440);
  });
});

describe("ReguaDeEtapas: o foco de quem move pelo teclado", () => {
  it("escolheu na régua: durante a mudança e depois dela, o foco fica na etapa atual", () => {
    const { aoEscolher, mudar } = desenhar();
    const destino = item("s6");
    destino.focus();
    fireEvent.click(destino);
    expect(aoEscolher).toHaveBeenCalledWith("s6");

    // A mudança a caminho: o botão fica desativado.
    mudar({ travada: true });
    expect(item("s6")).toBeDisabled();

    // A trava solta antes de o negócio reler: o foco não se perde, vai para a atual.
    act(() => mudar({ travada: false }));
    expect(document.activeElement).toBe(item("s5"));

    // O negócio chega na etapa nova: o botão vira a atual, e o foco vai com ela.
    act(() => mudar({ etapaAtualId: "s6" }));
    expect(item("s6")).toHaveAttribute("aria-current", "step");
    expect(document.activeElement).toBe(item("s6"));
  });

  it("o foco que caiu no body volta para a atual", () => {
    const { mudar } = desenhar();
    fireEvent.click(item("s6"));
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    act(() => mudar({ etapaAtualId: "s6" }));
    expect(document.activeElement).toBe(item("s6"));
  });

  it("se a pessoa já foi para outro lugar, o foco não volta para a régua", () => {
    const fora = document.createElement("button");
    document.body.appendChild(fora);
    try {
      const { mudar } = desenhar();
      item("s6").focus();
      fireEvent.click(item("s6"));
      fora.focus();
      act(() => mudar({ etapaAtualId: "s6" }));
      expect(document.activeElement).toBe(fora);
    } finally {
      fora.remove();
    }
  });

  it("mudança que não saiu da régua (o realtime): o foco não se mexe", () => {
    const { mudar } = desenhar();
    expect(document.activeElement).toBe(document.body);
    act(() => mudar({ etapaAtualId: "s6" }));
    expect(document.activeElement).toBe(document.body);
  });
});
