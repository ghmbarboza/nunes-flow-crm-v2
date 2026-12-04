import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BarraEtapas, passoClicavel, situacaoDoPasso, type SituacaoDoPasso } from "./BarraEtapas";
import type { EstadoDaImportacao } from "@/lib/importacaoTipos";
import type { Fase } from "./fase";

const { motor } = vi.hoisted(() => ({ motor: { estado: { fase: "parada" } as EstadoDaImportacao } }));
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({
  useImportacaoEmSegundoPlano: () => ({ estado: motor.estado, iniciar: () => false, limpar: () => {}, rodandoAqui: new Set() }),
}));

const RESUMO = { origem: { tipo: "planilha" as const, arquivo: "a.csv" }, porTipo: [], errosPorLinha: [] };

beforeEach(() => {
  motor.estado = { fase: "parada" };
});

describe("BarraEtapas", () => {
  it("sete passos na ordem nova, com o contador", () => {
    render(<BarraEtapas fase="canal" onDepois={() => {}} />);
    const rotulos = screen.getAllByRole("listitem").map((li) => li.querySelector("[data-texto]")?.getAttribute("data-texto"));
    expect(rotulos).toEqual(["Assistente", "Seu negócio", "Seu CRM", "Seus dados", "Atendente", "Canal", "Plataforma"]);
    expect(screen.getByTestId("setup-barra-contador")).toHaveTextContent("Passo 6 de 7");
    const passos = screen.getAllByRole("listitem").map((li) => li.querySelector("[data-passo]")?.getAttribute("data-passo"));
    expect(passos).toEqual(["despertar", "conversa", "modelo", "dados", "atendente", "canal", "preparando"]);
  });

  it.each([
    ["despertar", 1, "Assistente"],
    ["conversa", 2, "Seu negócio"],
    ["modelo", 3, "Seu CRM"],
    ["dados", 4, "Seus dados"],
    ["atendente", 5, "Atendente"],
    ["canal", 6, "Canal"],
    ["preparando", 7, "Plataforma"],
  ] as const)("a fase %s é o passo %i (%s); os de antes ficam feitos e os de depois, por vir", (fase, n, rotulo) => {
    render(<BarraEtapas fase={fase} onDepois={() => {}} />);
    expect(screen.getByTestId("setup-barra-contador")).toHaveTextContent(`Passo ${n} de 7`);
    const itens = screen.getAllByRole("listitem");
    const atual = itens.filter((li) => li.getAttribute("aria-current") === "step");
    expect(atual).toHaveLength(1);
    expect(atual[0]).toHaveTextContent(`Passo ${n} de 7, ${rotulo} (atual)`);
    const estados = itens.map((li) => li.querySelector("[data-estado]")?.getAttribute("data-estado"));
    expect(estados).toEqual(itens.map((_, i) => (i + 1 < n ? "feito" : i + 1 === n ? "atual" : "futuro")));
  });

  it("o passo 1 (Assistente) é só a apresentação: a chave de IA não tem passo", () => {
    render(<BarraEtapas fase="despertar" onDepois={() => {}} />);
    const primeiro = screen.getAllByRole("listitem")[0];
    expect(primeiro).toHaveAttribute("aria-current", "step");
    expect(primeiro.querySelector("[data-passo]")).toHaveAttribute("data-passo", "despertar");
    // Uma fase que não existe mais (a antiga "chave") não acende passo nenhum.
    const { container } = render(<BarraEtapas fase={"chave" as unknown as Fase} onDepois={() => {}} />);
    expect(container.querySelectorAll("[aria-current]")).toHaveLength(0);
    expect(container.querySelector("[data-testid='setup-barra-contador']")).toHaveTextContent("7 passos");
  });

  it("enquanto o progresso carrega (sem fase), nenhum passo é o atual e o contador diz o total", () => {
    render(<BarraEtapas fase={null} onDepois={() => {}} />);
    expect(screen.getByTestId("setup-barra-contador")).toHaveTextContent("7 passos");
    expect(screen.getAllByRole("listitem").some((li) => li.hasAttribute("aria-current"))).toBe(false);
  });

  it("sem importação nesta aba, nenhuma linha de andamento", () => {
    render(<BarraEtapas fase="dados" onDepois={() => {}} />);
    expect(screen.queryByTestId("setup-barra-importacao")).not.toBeInTheDocument();
    expect(screen.getByTestId("setup-barra")).not.toHaveAttribute("data-importando");
  });

  const rodando = (feitas: number, total: number | null): EstadoDaImportacao => ({
    fase: "rodando", origem: RESUMO.origem, feitas, total, importIds: [],
  });
  const barra = () => <BarraEtapas fase="conversa" onDepois={() => {}} />;

  it.each<[EstadoDaImportacao, string]>([
    [rodando(340, 1200), "Importando 340 de 1.200"],
    [rodando(340, null), "Importando: 340 registros"],
  ])("rodando (%#), mostra o andamento numa linha sem região viva", (estado, texto) => {
    motor.estado = estado;
    render(barra());
    const linha = screen.getByTestId("setup-barra-importacao");
    expect(linha.tagName).toBe("P");
    expect(linha).not.toHaveAttribute("role");
    expect(linha).not.toHaveAttribute("aria-live");
    expect(linha).toHaveTextContent(texto);
    expect(screen.getByTestId("setup-barra")).toHaveAttribute("data-importando");
  });

  it.each<[EstadoDaImportacao, string]>([
    [{ fase: "concluida", resumo: RESUMO }, "Seus dados chegaram"],
    [{ fase: "falhou", resumo: RESUMO, mensagem: "sem rede" }, "A importação parou"],
  ])("vista rodando, o fim (%#) aparece", (fim, texto) => {
    motor.estado = rodando(10, 100);
    const { rerender } = render(barra());
    motor.estado = fim;
    rerender(barra());
    expect(screen.getByTestId("setup-barra-importacao")).toHaveTextContent(texto);
    expect(screen.getByRole("status")).toHaveTextContent(texto);
  });

  it.each<[EstadoDaImportacao]>([
    [{ fase: "concluida", resumo: RESUMO }],
    [{ fase: "falhou", resumo: RESUMO, mensagem: "sem rede" }],
  ])("o fim de uma importação que a barra não viu rodar (%#) não aparece", (fim) => {
    motor.estado = fim;
    render(barra());
    expect(screen.queryByTestId("setup-barra-importacao")).not.toBeInTheDocument();
    expect(screen.getByTestId("setup-barra")).not.toHaveAttribute("data-importando");
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("o leitor de tela ouve só o começo, a metade e o fim, não cada lote", () => {
    motor.estado = { fase: "parada" };
    const { rerender } = render(barra());
    const anuncio = screen.getByRole("status");
    expect(anuncio).toHaveTextContent("");

    const ouvidos: string[] = [];
    const passar = (estado: EstadoDaImportacao) => {
      motor.estado = estado;
      rerender(barra());
      const texto = screen.getByRole("status").textContent ?? "";
      if (ouvidos[ouvidos.length - 1] !== texto) ouvidos.push(texto);
    };
    for (let feitas = 0; feitas <= 1200; feitas += 50) passar(rodando(feitas, 1200));
    passar({ fase: "concluida", resumo: RESUMO });

    expect(ouvidos).toEqual(["Importando 0 de 1.200", "Importando 600 de 1.200", "Seus dados chegaram"]);
    // A região viva é a mesma do começo ao fim (o leitor só anuncia mudança numa região que já existia).
    expect(screen.getByRole("status")).toBe(anuncio);
    expect(screen.getByTestId("setup-barra-importacao")).toHaveTextContent("Seus dados chegaram");
  });

  it("sem o total (CRM sem estimativa): só o começo e o fim", () => {
    const { rerender } = render(barra());
    const ouvidos: string[] = [];
    for (const feitas of [0, 100, 200, 300]) {
      motor.estado = rodando(feitas, null);
      rerender(barra());
      const texto = screen.getByRole("status").textContent ?? "";
      if (ouvidos[ouvidos.length - 1] !== texto) ouvidos.push(texto);
    }
    expect(ouvidos).toEqual(["Importando: 0 registros"]);
  });

  it("“Voltar” só aparece com onVoltar, antes de “Continuar depois”, e chama quem pediu", () => {
    const { rerender } = render(<BarraEtapas fase="modelo" onDepois={() => {}} />);
    expect(screen.queryByRole("button", { name: "Voltar" })).toBeNull();

    const onVoltar = vi.fn();
    rerender(<BarraEtapas fase="modelo" onDepois={() => {}} onVoltar={onVoltar} />);
    const voltar = screen.getByRole("button", { name: "Voltar" });
    expect(voltar).toHaveAttribute("data-testid", "setup-voltar");
    expect(voltar.compareDocumentPosition(screen.getByTestId("setup-depois")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(voltar);
    expect(onVoltar).toHaveBeenCalledTimes(1);
  });

  it("revendo um passo de trás, os passos até onde a pessoa estava continuam feitos, e lá ela parou", () => {
    render(<BarraEtapas fase="dados" alcancada="canal" onDepois={() => {}} />);
    const estados = screen.getAllByRole("listitem").map((li) => li.querySelector("[data-estado]")?.getAttribute("data-estado"));
    // Seus dados é o atual; a Atendente (já feita) continua feita; o Canal é onde ela parou.
    expect(estados).toEqual(["feito", "feito", "feito", "atual", "feito", "parou", "futuro"]);
    expect(screen.getAllByRole("listitem")[4]).toHaveTextContent("Passo 5 de 7, Atendente (feito)");
    expect(screen.getAllByRole("listitem")[5]).toHaveTextContent("Passo 6 de 7, Canal (onde você parou)");
  });
});

describe("situacaoDoPasso e passoClicavel", () => {
  // Os 7 passos (0 a 6) para um `indice` e um `ate`.
  const linha = (indice: number, ate: number) => Array.from({ length: 7 }, (_, i) => situacaoDoPasso(i, indice, ate));

  it("sem revisão (ate = indice): antes feito, o atual, depois futuro", () => {
    expect(linha(2, 2)).toEqual(["feito", "feito", "atual", "futuro", "futuro", "futuro", "futuro"]);
  });

  it("revendo (ate > indice): até o ate feito, o ate é onde parou, depois futuro", () => {
    expect(linha(1, 4)).toEqual(["feito", "atual", "feito", "feito", "parou", "futuro", "futuro"]);
  });

  it("revendo o passo 1: o atual é o primeiro, e onde parou é o ate", () => {
    expect(linha(0, 2)).toEqual(["atual", "feito", "parou", "futuro", "futuro", "futuro", "futuro"]);
  });

  it("ate atrás do indice vale como o indice: nada de parou atrás do atual", () => {
    expect(linha(3, 1)).toEqual(linha(3, 3));
    expect(linha(3, -1)).toEqual(["feito", "feito", "feito", "atual", "futuro", "futuro", "futuro"]);
  });

  it("indice -1 (carregando): tudo futuro, mesmo com um ate", () => {
    expect(linha(-1, -1)).toEqual(Array(7).fill("futuro"));
    expect(linha(-1, 3)).toEqual(Array(7).fill("futuro"));
  });

  it.each<[SituacaoDoPasso, boolean]>([
    ["feito", true],
    ["parou", true],
    ["atual", false],
    ["futuro", false],
  ])("passoClicavel(%s) = %s", (situacao, sim) => {
    expect(passoClicavel(situacao)).toBe(sim);
  });
});

describe("BarraEtapas: os passos clicáveis", () => {
  /** Os botões da lista de passos, pelo data-passo. */
  const botoesDosPassos = () =>
    Array.from(screen.getByRole("navigation", { name: "Etapas do onboarding" }).querySelectorAll("button")).map((b) =>
      b.getAttribute("data-passo"),
    );

  it("só os feitos e o de onde a pessoa parou são botões; o atual e os de depois, não", () => {
    render(<BarraEtapas fase="conversa" alcancada="dados" onDepois={() => {}} onIrPara={() => {}} />);
    expect(botoesDosPassos()).toEqual(["despertar", "modelo", "dados"]);
    const itens = screen.getAllByRole("listitem");
    // O atual continua sem botão e com o aria-current no <li>.
    expect(itens[1]).toHaveAttribute("aria-current", "step");
    expect(itens[1].querySelector("button")).toBeNull();
    for (const i of [4, 5, 6]) expect(itens[i].querySelector("button")).toBeNull();
  });

  it("o botão tem o texto do passo para o leitor de tela, com o de onde a pessoa parou", () => {
    render(<BarraEtapas fase="conversa" alcancada="dados" onDepois={() => {}} onIrPara={() => {}} />);
    expect(screen.getByRole("button", { name: "Passo 1 de 7, Assistente (feito)" })).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Passo 3 de 7, Seu CRM (feito)" })).toBeInTheDocument();
    const parou = screen.getByRole("button", { name: "Passo 4 de 7, Seus dados (onde você parou)" });
    expect(parou).toHaveAttribute("data-estado", "parou");
  });

  it("o clique chama onIrPara com a fase do passo", () => {
    const onIrPara = vi.fn();
    render(<BarraEtapas fase="conversa" alcancada="dados" onDepois={() => {}} onIrPara={onIrPara} />);
    fireEvent.click(screen.getByRole("button", { name: /Passo 1 de 7/ }));
    expect(onIrPara).toHaveBeenLastCalledWith("despertar");
    fireEvent.click(screen.getByRole("button", { name: /Passo 4 de 7/ }));
    expect(onIrPara).toHaveBeenLastCalledWith("dados");
    expect(onIrPara).toHaveBeenCalledTimes(2);
  });

  it("sem onIrPara, nenhum passo é botão", () => {
    render(<BarraEtapas fase="conversa" alcancada="dados" onDepois={() => {}} />);
    expect(botoesDosPassos()).toEqual([]);
  });

  it("sem revisão, os feitos são botões e não há parou", () => {
    render(<BarraEtapas fase="dados" onDepois={() => {}} onIrPara={() => {}} />);
    expect(botoesDosPassos()).toEqual(["despertar", "conversa", "modelo"]);
    expect(screen.queryByText(/onde você parou/)).toBeNull();
  });
});
