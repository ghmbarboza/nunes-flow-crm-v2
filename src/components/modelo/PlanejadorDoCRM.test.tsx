import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AVISO_FUNIL_DOS_DADOS,
  MOTIVO_FUNIL_COM_NEGOCIOS,
  MOTIVO_FUNIL_EM_CONFIGURACOES,
  areasDoMais,
  montarModelo,
  type AreaDoModelo,
  type FunilDaPrevia,
  type ModeloDoCRM,
} from "@/lib/modeloDoCRM";
import { ANUNCIO_DO_ERRO_MS, PlanejadorDoCRM, type PropsPlanejadorDoCRM } from "./PlanejadorDoCRM";

// A miniatura é de outro agente: aqui um marcador que mostra as props que recebeu.
vi.mock("./PreviaDoCRM", () => ({
  PreviaDoCRM: (p: { areas: string[]; abreEm: string; etapas: string[]; setor: string | null | undefined; empresa?: string | null }) => (
    <div
      data-testid="previa-marcador"
      data-areas={p.areas.join(",")}
      data-abre-em={p.abreEm}
      data-etapas={p.etapas.join("|")}
      data-setor={p.setor ?? ""}
      data-empresa={p.empresa ?? ""}
    />
  ),
}));

const FUNIL: FunilDaPrevia = { etapas: ["Novo", "Proposta", "Fechado"], editavel: true };
const FUNIL_TRAVADO: FunilDaPrevia = { etapas: ["Lead", "Ganho"], editavel: false, motivo: MOTIVO_FUNIL_COM_NEGOCIOS };

const SUB_PREVIA = "Clique numa área para ver um exemplo e ajuste no painel. Nada é gravado até você aprovar.";

const INICIAL: ModeloDoCRM = {
  versao: 1,
  objetivos: ["vender", "numeros"],
  principal: "numeros",
  texto_livre: "Quero vender mais",
  areas: ["dashboard", "metas", "negocios"],
  abre_em: "metas",
  aprovado_em: "2026-11-01T12:00:00.000Z",
  aprovado_por: "u1",
};

function montarTela(props: Partial<PropsPlanejadorDoCRM> = {}) {
  const onAprovar = vi.fn();
  const todas: PropsPlanejadorDoCRM = {
    setor: "outro",
    empresa: "Loja Teste",
    inicial: null,
    funil: FUNIL,
    guardando: false,
    erro: null,
    onAprovar,
    ...props,
  };
  const r = render(<PlanejadorDoCRM {...todas} />);
  return { ...r, onAprovar, rerenderCom: (mais: Partial<PropsPlanejadorDoCRM>) => r.rerender(<PlanejadorDoCRM {...todas} {...mais} />) };
}

const raiz = () => screen.getByTestId("planejador-do-crm");
const previa = () => screen.getByTestId("previa-marcador");
const marcar = (id: string) => fireEvent.click(screen.getByTestId(`modelo-objetivo-${id}`));
const montar = () => fireEvent.click(screen.getByTestId("modelo-montar"));
const aprovar = () => fireEvent.click(screen.getByTestId("modelo-aprovar"));
const naoEIsso = () => fireEvent.click(screen.getByTestId("modelo-nao-e-isso"));

/** As áreas dos interruptores, na ordem da tela. */
const ordemDosInterruptores = () =>
  screen.getAllByRole("switch").map((i) => i.getAttribute("data-testid")!.replace("ajuste-area-", ""));

/** A ordem que o painel tira ao abrir: o Dashboard, as áreas do menu e as do "Mais". */
const ordemAoAbrir = (areas: readonly AreaDoModelo[]) => [
  "dashboard",
  ...[...areas, ...areasDoMais(areas)].filter((a) => a !== "dashboard"),
];

const areasDaPrevia = () => previa().getAttribute("data-areas")!.split(",") as AreaDoModelo[];

/** O painel está à vista, sem os botões da vista de ajustes que acabou. */
function esperarPainelAVista() {
  expect(raiz()).toHaveAttribute("data-vista", "previa");
  expect(previa()).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Áreas do menu" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Etapas do funil" })).toBeInTheDocument();
  expect(screen.getAllByRole("switch").length).toBeGreaterThan(1);
  expect(screen.getByTestId("modelo-aprovar")).toBeInTheDocument();
  expect(screen.getByTestId("modelo-nao-e-isso")).toBeInTheDocument();
  expect(screen.queryByTestId("modelo-ajustar")).not.toBeInTheDocument();
  expect(screen.queryByTestId("ajuste-pronto")).not.toBeInTheDocument();
  expect(screen.queryByText("Ajuste do seu jeito")).not.toBeInTheDocument();
}

describe("PlanejadorDoCRM: objetivos", () => {
  it("abre nos objetivos, sem nada marcado, com o título e as 4 opções", () => {
    montarTela();
    expect(raiz()).toHaveAttribute("data-vista", "objetivos");
    expect(screen.getByRole("heading", { level: 1, name: "Para que você vai usar o CRM?" })).toBeInTheDocument();
    for (const id of ["vender", "atender", "produtos", "numeros"]) {
      expect(screen.getByTestId(`modelo-objetivo-${id}`)).not.toBeChecked();
    }
    expect(screen.queryByText("Qual é o principal?")).not.toBeInTheDocument();
  });

  it("sem opção marcada: mostra o erro numa região viva e não sai da vista", () => {
    montarTela();
    const vivo = screen.getByTestId("modelo-montar").closest("[data-testid=planejador-do-crm]")!.querySelector("[aria-live]");
    expect(vivo).toBeInTheDocument();
    montar();
    expect(screen.getByTestId("modelo-erro-objetivos")).toHaveTextContent("Marque pelo menos uma opção.");
    expect(vivo).toContainElement(screen.getByTestId("modelo-erro-objetivos"));
    expect(raiz()).toHaveAttribute("data-vista", "objetivos");
  });

  it("marcar uma opção tira o erro; uma só não pergunta o principal", () => {
    montarTela();
    montar();
    marcar("atender");
    expect(screen.queryByTestId("modelo-erro-objetivos")).not.toBeInTheDocument();
    expect(screen.queryByText("Qual é o principal?")).not.toBeInTheDocument();
  });

  it("com 2 ou mais: pergunta o principal, padrão a primeira na ordem da lista", () => {
    montarTela();
    marcar("numeros");
    marcar("atender");
    expect(screen.getByText("Qual é o principal?")).toBeInTheDocument();
    expect(screen.getByText("Ele decide a tela que abre primeiro e a ordem do menu.")).toBeInTheDocument();
    expect(screen.getByTestId("modelo-principal-atender")).toBeChecked();
    expect(screen.getByTestId("modelo-principal-numeros")).not.toBeChecked();
    expect(screen.queryByTestId("modelo-principal-vender")).not.toBeInTheDocument();
  });

  it("desmarcar o principal passa a vez ao 1º marcado; marcar de novo não o devolve", () => {
    montarTela();
    marcar("vender");
    marcar("atender");
    marcar("numeros");
    fireEvent.click(screen.getByTestId("modelo-principal-numeros"));
    marcar("numeros");
    expect(screen.getByTestId("modelo-principal-vender")).toBeChecked();
    marcar("numeros");
    expect(screen.getByTestId("modelo-principal-vender")).toBeChecked();
  });

  it("o campo livre leva o limite de 500", () => {
    montarTela();
    const campo = screen.getByTestId("modelo-texto-livre");
    expect(campo).toHaveAttribute("maxLength", "500");
    expect(screen.getByLabelText("Quer contar com as suas palavras? (opcional)")).toBe(campo);
    expect(campo).toHaveAttribute("placeholder", "Ex.: quero parar de perder cliente por demora na resposta.");
  });

  it("Montar leva à prévia com o modelo das regras", () => {
    montarTela();
    marcar("vender");
    marcar("numeros");
    fireEvent.click(screen.getByTestId("modelo-principal-numeros"));
    montar();
    expect(raiz()).toHaveAttribute("data-vista", "previa");
    const esperado = montarModelo(["vender", "numeros"], "numeros");
    expect(previa()).toHaveAttribute("data-areas", esperado.areas.join(","));
    expect(previa()).toHaveAttribute("data-abre-em", esperado.abre_em);
    expect(previa()).toHaveAttribute("data-setor", "outro");
    expect(previa()).toHaveAttribute("data-empresa", "Loja Teste");
  });
});

describe("PlanejadorDoCRM: prévia", () => {
  it("Montar abre a prévia já com o painel ao lado, sem Ajustar nem Pronto", () => {
    montarTela();
    marcar("vender");
    montar();
    esperarPainelAVista();
    expect(screen.getByTestId("ajuste-etapa-1")).toHaveValue("Novo");
  });

  it("mostra o título, o subtítulo que aponta o painel, a linha do funil e o aviso do funil editável", () => {
    montarTela();
    marcar("vender");
    montar();
    expect(screen.getByRole("heading", { level: 1, name: "O seu CRM vai ficar assim" })).toBeInTheDocument();
    expect(screen.getByText(SUB_PREVIA)).toBeInTheDocument();
    expect(screen.getByTestId("previa-funil")).toHaveTextContent("Seu funil: Novo → Proposta → Fechado");
    expect(screen.getByTestId("previa-aviso-funil")).toHaveTextContent(AVISO_FUNIL_DOS_DADOS);
    expect(previa()).toHaveAttribute("data-etapas", "Novo|Proposta|Fechado");
  });

  it("funil não editável: o mesmo subtítulo, sem aviso embaixo do funil, e o motivo só no painel", () => {
    montarTela({ funil: FUNIL_TRAVADO });
    marcar("vender");
    montar();
    expect(screen.getByText(SUB_PREVIA)).toBeInTheDocument();
    expect(screen.queryByTestId("previa-aviso-funil")).not.toBeInTheDocument();
    expect(screen.queryByText(AVISO_FUNIL_DOS_DADOS)).not.toBeInTheDocument();
    // O motivo aparece uma vez só, no bloco Etapas do funil do painel.
    expect(screen.getAllByText(MOTIVO_FUNIL_COM_NEGOCIOS)).toHaveLength(1);
    expect(within(screen.getByRole("region", { name: "Etapas do funil" })).getByText(MOTIVO_FUNIL_COM_NEGOCIOS)).toBeInTheDocument();
    expect(screen.getByTestId("previa-funil")).toHaveTextContent("Seu funil: Lead → Ganho");
  });

  it("Não é isso volta aos objetivos com tudo como estava", () => {
    montarTela();
    marcar("vender");
    marcar("produtos");
    fireEvent.click(screen.getByTestId("modelo-principal-produtos"));
    fireEvent.change(screen.getByTestId("modelo-texto-livre"), { target: { value: "Meu texto" } });
    montar();
    naoEIsso();
    expect(raiz()).toHaveAttribute("data-vista", "objetivos");
    expect(screen.getByTestId("modelo-objetivo-vender")).toBeChecked();
    expect(screen.getByTestId("modelo-objetivo-produtos")).toBeChecked();
    expect(screen.getByTestId("modelo-principal-produtos")).toBeChecked();
    expect(screen.getByTestId("modelo-texto-livre")).toHaveValue("Meu texto");
  });

  it("voltar e montar com as mesmas escolhas mantém os ajustes; mudar o principal remonta", () => {
    montarTela();
    marcar("vender");
    marcar("atender");
    montar();
    fireEvent.click(screen.getByTestId("ajuste-area-empresas"));
    expect(previa().getAttribute("data-areas")).not.toContain("empresas");
    naoEIsso();
    montar();
    expect(previa().getAttribute("data-areas")).not.toContain("empresas");

    naoEIsso();
    fireEvent.click(screen.getByTestId("modelo-principal-atender"));
    montar();
    expect(previa()).toHaveAttribute("data-areas", montarModelo(["vender", "atender"], "atender").areas.join(","));
  });

  it("mudar os objetivos remonta do zero", () => {
    montarTela();
    marcar("vender");
    montar();
    fireEvent.click(screen.getByTestId("ajuste-area-email"));
    naoEIsso();
    marcar("produtos");
    montar();
    expect(previa()).toHaveAttribute("data-areas", montarModelo(["vender", "produtos"], "vender").areas.join(","));
  });

  it("rotuloAprovar troca o texto do botão principal", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa", rotuloAprovar: "Guardar" });
    expect(screen.getByTestId("modelo-aprovar")).toHaveTextContent("Guardar");
  });

  it("guardando: Aprovar gira; os interruptores, os campos de etapa e o Não é isso param", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa", guardando: true });
    expect(screen.getByTestId("modelo-aprovar")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("modelo-nao-e-isso")).toBeDisabled();
    for (const interruptor of screen.getAllByRole("switch")) expect(interruptor).toBeDisabled();
    for (const n of [1, 2, 3]) {
      expect(screen.getByTestId(`ajuste-etapa-${n}`)).toBeDisabled();
      expect(screen.getByTestId(`ajuste-tirar-etapa-${n}`)).toBeDisabled();
    }
    expect(screen.getByTestId("ajuste-incluir-etapa")).toBeDisabled();
  });

  it("guardando: clicar em Aprovar não aprova de novo", () => {
    const { onAprovar } = montarTela({ inicial: INICIAL, vistaInicial: "previa", guardando: true });
    aprovar();
    expect(onAprovar).not.toHaveBeenCalled();
  });

  it("guardando nos objetivos: as opções e o botão param", () => {
    montarTela({ inicial: INICIAL, guardando: true });
    expect(screen.getByTestId("modelo-objetivo-vender")).toBeDisabled();
    expect(screen.getByTestId("modelo-texto-livre")).toBeDisabled();
    expect(screen.getByTestId("modelo-montar")).toBeDisabled();
  });

  it("erro: aparece na prévia, com a saída quando vem", () => {
    const saida = vi.fn();
    montarTela({
      inicial: INICIAL,
      vistaInicial: "previa",
      erro: "Não consegui guardar o seu CRM agora. Confira a sua internet e tente de novo.",
      saidaDoErro: { rotulo: "Seguir e ajustar depois", onClick: saida },
    });
    const erro = screen.getByTestId("modelo-erro");
    expect(erro).toHaveTextContent("Não consegui guardar o seu CRM agora.");
    fireEvent.click(within(erro).getByTestId("modelo-seguir-sem-guardar"));
    expect(saida).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("modelo-seguir-sem-guardar")).toHaveTextContent("Seguir e ajustar depois");
  });

  it("erro sem saída: só o texto", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa", erro: "Falhou." });
    expect(screen.getByTestId("modelo-erro")).toHaveTextContent("Falhou.");
    expect(screen.queryByTestId("modelo-seguir-sem-guardar")).not.toBeInTheDocument();
  });
});

describe("PlanejadorDoCRM: o inicial", () => {
  it("abre com as escolhas do modelo guardado", () => {
    montarTela({ inicial: INICIAL });
    expect(screen.getByTestId("modelo-objetivo-vender")).toBeChecked();
    expect(screen.getByTestId("modelo-objetivo-numeros")).toBeChecked();
    expect(screen.getByTestId("modelo-objetivo-atender")).not.toBeChecked();
    expect(screen.getByTestId("modelo-principal-numeros")).toBeChecked();
    expect(screen.getByTestId("modelo-texto-livre")).toHaveValue("Quero vender mais");
    montar();
    expect(previa()).toHaveAttribute("data-areas", "dashboard,metas,negocios");
    expect(previa()).toHaveAttribute("data-abre-em", "metas");
  });

  it("vistaInicial prévia abre na prévia com o menu guardado e o painel à vista", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa" });
    esperarPainelAVista();
    expect(previa()).toHaveAttribute("data-areas", "dashboard,metas,negocios");
    expect(screen.getByText(SUB_PREVIA)).toBeInTheDocument();
  });

  it("vistaInicial prévia sem inicial fica nos objetivos (não há menu a mostrar)", () => {
    montarTela({ vistaInicial: "previa" });
    expect(raiz()).toHaveAttribute("data-vista", "objetivos");
  });
});

describe("PlanejadorDoCRM: o resultado do Aprovar", () => {
  it("um objetivo", () => {
    const { onAprovar } = montarTela();
    marcar("atender");
    fireEvent.change(screen.getByTestId("modelo-texto-livre"), { target: { value: "  com espaço  " } });
    montar();
    aprovar();
    const menu = montarModelo(["atender"], "atender");
    expect(onAprovar).toHaveBeenCalledTimes(1);
    expect(onAprovar).toHaveBeenCalledWith({
      rascunho: { objetivos: ["atender"], principal: "atender", texto_livre: "com espaço", areas: menu.areas, abre_em: menu.abre_em },
      etapas: ["Novo", "Proposta", "Fechado"],
    });
  });

  it("dois, com o principal trocado (objetivos na ordem da lista)", () => {
    const { onAprovar } = montarTela();
    marcar("numeros");
    marcar("vender");
    fireEvent.click(screen.getByTestId("modelo-principal-numeros"));
    montar();
    aprovar();
    const menu = montarModelo(["vender", "numeros"], "numeros");
    expect(onAprovar.mock.calls[0][0].rascunho).toEqual({
      objetivos: ["vender", "numeros"],
      principal: "numeros",
      texto_livre: "",
      areas: menu.areas,
      abre_em: "dashboard",
    });
  });

  it("o inicial sem mexer sai igual ao guardado", () => {
    const { onAprovar } = montarTela({ inicial: INICIAL });
    montar();
    aprovar();
    expect(onAprovar.mock.calls[0][0].rascunho).toEqual({
      objetivos: INICIAL.objetivos,
      principal: INICIAL.principal,
      texto_livre: INICIAL.texto_livre,
      areas: INICIAL.areas,
      abre_em: INICIAL.abre_em,
    });
  });

  it("área desligada (e a tela inicial passa a vez)", () => {
    const { onAprovar } = montarTela({ inicial: INICIAL, vistaInicial: "previa" });
    fireEvent.click(screen.getByTestId("ajuste-area-metas"));
    aprovar();
    expect(onAprovar.mock.calls[0][0].rascunho.areas).toEqual(["dashboard", "negocios"]);
    expect(onAprovar.mock.calls[0][0].rascunho.abre_em).toBe("dashboard");
  });

  it("etapa renomeada (sai limpa)", () => {
    const { onAprovar } = montarTela({ inicial: INICIAL, vistaInicial: "previa" });
    fireEvent.change(screen.getByTestId("ajuste-etapa-2"), { target: { value: "  Proposta   enviada " } });
    aprovar();
    expect(onAprovar.mock.calls[0][0].etapas).toEqual(["Novo", "Proposta enviada", "Fechado"]);
  });

  it("funil não editável: etapas null", () => {
    const { onAprovar } = montarTela({ inicial: INICIAL, vistaInicial: "previa", funil: FUNIL_TRAVADO });
    aprovar();
    expect(onAprovar.mock.calls[0][0].etapas).toBeNull();
  });

  it("Aprovar com etapa inválida: o erro no painel, o foco no campo, continua na prévia e não aprova", () => {
    const { onAprovar } = montarTela({
      inicial: INICIAL,
      vistaInicial: "previa",
      funil: { etapas: ["Novo", "novo", "Fim"], editavel: true },
    });
    aprovar();
    expect(onAprovar).not.toHaveBeenCalled();
    expect(raiz()).toHaveAttribute("data-vista", "previa");
    const erro = screen.getByTestId("ajuste-erro-funil");
    expect(erro).toHaveTextContent("Duas etapas com o mesmo nome: novo.");
    expect(screen.getByRole("region", { name: "Etapas do funil" })).toContainElement(erro);
    expect(screen.getByTestId("ajuste-etapa-2")).toHaveFocus();
  });
});

describe("PlanejadorDoCRM: o painel na prévia", () => {
  const abrirPrevia = (props: Partial<PropsPlanejadorDoCRM> = {}) =>
    montarTela({ inicial: INICIAL, vistaInicial: "previa", ...props });

  it("abre sem clique, com o título da prévia e um interruptor por área (as do modelo primeiro)", () => {
    abrirPrevia();
    expect(raiz()).toHaveAttribute("data-vista", "previa");
    expect(screen.getByRole("heading", { level: 1, name: "O seu CRM vai ficar assim" })).toBeInTheDocument();
    expect(previa()).toBeInTheDocument();
    const interruptores = screen.getAllByRole("switch");
    // As 11 áreas do modelo (a pontuação saiu do menu).
    expect(interruptores).toHaveLength(11);
    expect(interruptores.slice(0, 3).map((i) => i.getAttribute("data-testid"))).toEqual([
      "ajuste-area-dashboard",
      "ajuste-area-metas",
      "ajuste-area-negocios",
    ]);
    // Com o inicial, a ordem é tirada na montagem, do menu guardado.
    expect(ordemDosInterruptores()).toEqual(ordemAoAbrir(INICIAL.areas));
    expect(screen.getByRole("switch", { name: "Produtos/Serviços" })).not.toBeChecked();
    expect(screen.getByText("As áreas desligadas não somem: ficam no grupo Mais.")).toBeInTheDocument();
  });

  it("ligar e desligar muda a prévia no mesmo render, e a ordem dos interruptores não pula", () => {
    abrirPrevia();
    const antes = ordemDosInterruptores();
    fireEvent.click(screen.getByTestId("ajuste-area-email"));
    expect(previa()).toHaveAttribute("data-areas", "dashboard,metas,negocios,email");
    fireEvent.click(screen.getByTestId("ajuste-area-metas"));
    expect(previa()).toHaveAttribute("data-areas", "dashboard,negocios,email");
    expect(screen.getAllByRole("switch").slice(0, 2).map((i) => i.getAttribute("data-testid"))).toEqual([
      "ajuste-area-dashboard",
      "ajuste-area-metas",
    ]);
    expect(ordemDosInterruptores()).toEqual(antes);
  });

  it("mexer no painel não troca de vista nem tira o foco do interruptor", () => {
    abrirPrevia();
    const email = screen.getByTestId("ajuste-area-email");
    email.focus();
    fireEvent.click(email);
    expect(raiz()).toHaveAttribute("data-vista", "previa");
    expect(email).toHaveFocus();
  });

  it("o Dashboard não desliga: fica ligado, com Sempre no menu, e a prévia não muda", () => {
    abrirPrevia();
    const dashboard = screen.getByTestId("ajuste-area-dashboard");
    expect(dashboard).toHaveAttribute("aria-disabled", "true");
    expect(dashboard).toHaveAccessibleDescription("Sempre no menu");
    fireEvent.click(dashboard);
    expect(dashboard).toBeChecked();
    expect(previa()).toHaveAttribute("data-areas", "dashboard,metas,negocios");
  });

  it("desligar a área que abre primeiro passa a vez; a prévia mostra", () => {
    abrirPrevia();
    fireEvent.click(screen.getByTestId("ajuste-area-metas"));
    expect(previa()).toHaveAttribute("data-abre-em", "dashboard");
  });

  it("o menu pode ficar só com o Dashboard, que passa a abrir; o Dashboard continua parado", () => {
    abrirPrevia();
    fireEvent.click(screen.getByTestId("ajuste-area-metas"));
    const ultima = screen.getByTestId("ajuste-area-negocios");
    expect(ultima).not.toHaveAttribute("aria-disabled");
    fireEvent.click(ultima);
    expect(ultima).not.toBeChecked();
    expect(previa()).toHaveAttribute("data-areas", "dashboard");
    expect(previa()).toHaveAttribute("data-abre-em", "dashboard");
    expect(screen.queryByText("Pelo menos uma área fica no menu.")).not.toBeInTheDocument();
    const dashboard = screen.getByTestId("ajuste-area-dashboard");
    // parado, mas no Tab: aria-disabled, não disabled
    expect(dashboard).toHaveAttribute("aria-disabled", "true");
    expect(dashboard).not.toBeDisabled();
    fireEvent.click(dashboard);
    expect(dashboard).toBeChecked();
    expect(previa()).toHaveAttribute("data-areas", "dashboard");
  });

  it("renomear, tirar e adicionar etapa mudam a prévia na hora", () => {
    abrirPrevia();
    fireEvent.change(screen.getByLabelText("Nome da etapa 1"), { target: { value: "Entrada" } });
    expect(previa()).toHaveAttribute("data-etapas", "Entrada|Proposta|Fechado");
    expect(screen.getByTestId("previa-funil")).toHaveTextContent("Seu funil: Entrada → Proposta → Fechado");
    fireEvent.click(screen.getByRole("button", { name: "Tirar a etapa Proposta" }));
    expect(previa()).toHaveAttribute("data-etapas", "Entrada|Fechado");
    fireEvent.click(screen.getByTestId("ajuste-incluir-etapa"));
    expect(screen.getByTestId("ajuste-etapa-3")).toHaveFocus();
    fireEvent.change(screen.getByTestId("ajuste-etapa-3"), { target: { value: "Pós-venda" } });
    expect(previa()).toHaveAttribute("data-etapas", "Entrada|Fechado|Pós-venda");
  });

  it("Tirar fica parado no mínimo; Adicionar fica parado no máximo; o nome corta em 40", () => {
    abrirPrevia({ funil: { etapas: ["A", "B"], editavel: true } });
    expect(screen.getByTestId("ajuste-tirar-etapa-1")).toBeDisabled();
    expect(screen.getByTestId("ajuste-tirar-etapa-2")).toBeDisabled();
    expect(screen.getByTestId("ajuste-etapa-1")).toHaveAttribute("maxLength", "40");
    for (let i = 0; i < 10; i++) fireEvent.click(screen.getByTestId("ajuste-incluir-etapa"));
    expect(screen.getAllByLabelText(/^Nome da etapa \d+$/)).toHaveLength(12);
    expect(screen.getByTestId("ajuste-incluir-etapa")).toBeDisabled();
    expect(screen.getByTestId("ajuste-tirar-etapa-1")).not.toBeDisabled();
  });

  it("Aprovar com etapa vazia: erro, continua na prévia e foca o campo", () => {
    const { onAprovar } = abrirPrevia();
    fireEvent.change(screen.getByTestId("ajuste-etapa-3"), { target: { value: "   " } });
    aprovar();
    expect(onAprovar).not.toHaveBeenCalled();
    expect(raiz()).toHaveAttribute("data-vista", "previa");
    expect(screen.getByTestId("ajuste-erro-funil")).toHaveTextContent("Dê um nome a cada etapa.");
    expect(screen.getByTestId("ajuste-etapa-3")).toHaveFocus();
  });

  it("etapa repetida (sem diferenciar maiúscula): o erro com o nome", () => {
    const { onAprovar } = abrirPrevia({ funil: { etapas: ["Um", "Dois"], editavel: true } });
    fireEvent.change(screen.getByTestId("ajuste-etapa-2"), { target: { value: "UM" } });
    aprovar();
    expect(onAprovar).not.toHaveBeenCalled();
    expect(screen.getByTestId("ajuste-erro-funil")).toHaveTextContent("Duas etapas com o mesmo nome: UM.");
  });

  it("funil com uma etapa só: o erro de poucas etapas", () => {
    const { onAprovar } = abrirPrevia({ funil: { etapas: ["Só"], editavel: true } });
    aprovar();
    expect(onAprovar).not.toHaveBeenCalled();
    expect(screen.getByTestId("ajuste-erro-funil")).toHaveTextContent("O funil precisa de pelo menos 2 etapas.");
  });

  it("funil com 13 etapas: o erro de etapas demais, e foco na que passou", () => {
    const treze = Array.from({ length: 13 }, (_, i) => `E${i + 1}`);
    const { onAprovar } = abrirPrevia({ funil: { etapas: treze, editavel: true } });
    aprovar();
    expect(onAprovar).not.toHaveBeenCalled();
    expect(screen.getByTestId("ajuste-erro-funil")).toHaveTextContent("O funil vai até 12 etapas.");
    expect(screen.getByTestId("ajuste-etapa-13")).toHaveFocus();
  });

  it("nome longo vindo do banco: o erro de nome longo", () => {
    const { onAprovar } = abrirPrevia({ funil: { etapas: ["A", "x".repeat(41)], editavel: true } });
    aprovar();
    expect(onAprovar).not.toHaveBeenCalled();
    expect(screen.getByTestId("ajuste-erro-funil")).toHaveTextContent("O nome da etapa vai até 40 letras.");
    expect(screen.getByTestId("ajuste-etapa-2")).toHaveFocus();
  });

  it("o erro some quando a etapa muda; Aprovar com tudo certo aprova", () => {
    const { onAprovar } = abrirPrevia();
    fireEvent.change(screen.getByTestId("ajuste-etapa-1"), { target: { value: "" } });
    aprovar();
    expect(screen.getByTestId("ajuste-erro-funil")).toBeInTheDocument();
    expect(onAprovar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("ajuste-etapa-1"), { target: { value: "Início" } });
    expect(screen.queryByTestId("ajuste-erro-funil")).not.toBeInTheDocument();
    aprovar();
    expect(onAprovar).toHaveBeenCalledTimes(1);
    expect(onAprovar.mock.calls[0][0].etapas).toEqual(["Início", "Proposta", "Fechado"]);
    expect(raiz()).toHaveAttribute("data-vista", "previa");
  });

  it("funil não editável: só o motivo, sem campos", () => {
    abrirPrevia({ funil: FUNIL_TRAVADO });
    expect(screen.getByText(MOTIVO_FUNIL_COM_NEGOCIOS)).toBeInTheDocument();
    expect(screen.queryByTestId("ajuste-etapa-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ajuste-incluir-etapa")).not.toBeInTheDocument();
    expect(previa()).toHaveAttribute("data-etapas", "Lead|Ganho");
  });

  it("guardando depois de mexer: o que se mexeu continua na prévia, e o interruptor mexido para", () => {
    const r = abrirPrevia();
    fireEvent.click(screen.getByTestId("ajuste-area-email"));
    r.rerenderCom({ inicial: INICIAL, vistaInicial: "previa", guardando: true });
    // Os outros controles parados já estão no teste do guardando da prévia.
    expect(previa()).toHaveAttribute("data-areas", "dashboard,metas,negocios,email");
    expect(screen.getByTestId("ajuste-area-email")).toBeDisabled();
  });

  it("a ordem da tela é prévia, painel e só depois os botões: quem lê ou usa o Tab ajusta antes de aprovar", () => {
    abrirPrevia();
    const depois = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const painel = screen.getByRole("heading", { name: "Áreas do menu" });
    const aprovar = screen.getByTestId("modelo-aprovar");
    expect(depois(previa(), painel)).toBe(true);
    expect(depois(painel, aprovar)).toBe(true);
    expect(depois(screen.getByTestId("ajuste-incluir-etapa"), aprovar)).toBe(true);
    expect(depois(aprovar, screen.getByTestId("modelo-nao-e-isso"))).toBe(true);
  });
});

describe("PlanejadorDoCRM: a ordem dos interruptores é tirada ao abrir a prévia", () => {
  it("no Montar; e de novo depois de Não é isso e um Montar com outros objetivos", () => {
    montarTela();
    marcar("vender");
    montar();
    const vender = montarModelo(["vender"], "vender").areas;
    expect(ordemDosInterruptores()).toEqual(ordemAoAbrir(vender));

    naoEIsso();
    marcar("vender");
    marcar("atender");
    montar();
    const atender = montarModelo(["atender"], "atender").areas;
    // Sem isso o teste não provaria nada: as duas ordens precisam ser diferentes.
    expect(ordemAoAbrir(atender)).not.toEqual(ordemAoAbrir(vender));
    expect(ordemDosInterruptores()).toEqual(ordemAoAbrir(atender));
  });

  it("não pula ao ligar; um Montar com as mesmas escolhas tira de novo, com a área ligada no lugar dela", () => {
    montarTela();
    marcar("vender");
    montar();
    const vender = montarModelo(["vender"], "vender").areas;
    const antes = ordemDosInterruptores();
    expect(antes).toEqual(ordemAoAbrir(vender));
    // A última do "Mais": ligada, ela sobe no menu, mas o interruptor fica onde está.
    const extra = areasDoMais(vender).at(-1)!;
    fireEvent.click(screen.getByTestId(`ajuste-area-${extra}`));
    expect(areasDaPrevia()).toContain(extra);
    expect(ordemDosInterruptores()).toEqual(antes);

    naoEIsso();
    montar();
    // As mesmas escolhas: o menu fica, com a área ligada; a ordem é tirada dele.
    expect(areasDaPrevia()).toContain(extra);
    expect(ordemDosInterruptores()).toEqual(ordemAoAbrir(areasDaPrevia()));
    expect(ordemDosInterruptores()).not.toEqual(antes);
  });
});

describe("PlanejadorDoCRM: lugar e foco", () => {
  it("onboarding: h1 com o selo Seu CRM; o foco não vai ao título na montagem", () => {
    montarTela();
    const titulo = screen.getByRole("heading", { level: 1 });
    expect(titulo).toHaveAttribute("tabIndex", "-1");
    expect(within(raiz()).getByText("Seu CRM")).toBeInTheDocument();
    expect(titulo).not.toHaveFocus();
  });

  it("onboarding: o foco vai ao título quando a vista muda", () => {
    montarTela();
    marcar("vender");
    montar();
    expect(screen.getByRole("heading", { level: 1, name: "O seu CRM vai ficar assim" })).toHaveFocus();
    naoEIsso();
    expect(screen.getByRole("heading", { level: 1, name: "Para que você vai usar o CRM?" })).toHaveFocus();
  });

  it("configuracoes: h3, sem selo, e o foco acompanha a troca de vista", () => {
    montarTela({ lugar: "configuracoes", inicial: INICIAL });
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Para que você vai usar o CRM?" })).toBeInTheDocument();
    expect(within(raiz()).queryByText("Seu CRM")).not.toBeInTheDocument();
    expect(raiz()).toHaveAttribute("data-lugar", "configuracoes");
    montar();
    expect(screen.getByRole("heading", { level: 3, name: "O seu CRM vai ficar assim" })).toHaveFocus();
  });
});

describe("PlanejadorDoCRM: desligar e religar uma área (P1)", () => {
  const ligarDesligar = (area: string) => {
    fireEvent.click(screen.getByTestId(`ajuste-area-${area}`));
    fireEvent.click(screen.getByTestId(`ajuste-area-${area}`));
  };

  it("depois de Montar: Negócios volta ao lugar e à vez de abrir primeiro", () => {
    const { onAprovar } = montarTela();
    marcar("vender");
    montar();
    ligarDesligar("negocios");
    aprovar();
    const regras = montarModelo(["vender"], "vender");
    expect(onAprovar.mock.calls[0][0].rascunho.abre_em).toBe("negocios");
    expect(onAprovar.mock.calls[0][0].rascunho.areas).toEqual(regras.areas);
  });

  it("abrindo com o inicial: o mesmo, pelo menu das regras dos objetivos guardados", () => {
    const regras = montarModelo(["vender"], "vender");
    const inicial: ModeloDoCRM = { ...INICIAL, objetivos: ["vender"], principal: "vender", ...regras };
    const { onAprovar } = montarTela({ inicial, vistaInicial: "previa" });
    ligarDesligar("negocios");
    expect(previa()).toHaveAttribute("data-abre-em", "negocios");
    aprovar();
    expect(onAprovar.mock.calls[0][0].rascunho.abre_em).toBe("negocios");
    expect(onAprovar.mock.calls[0][0].rascunho.areas).toEqual(regras.areas);
  });

  it("uma área que as regras não dão vai para o fim, e lá fica", () => {
    const { onAprovar } = montarTela();
    marcar("vender");
    montar();
    fireEvent.click(screen.getByTestId("ajuste-area-voz"));
    ligarDesligar("negocios");
    aprovar();
    expect(onAprovar.mock.calls[0][0].rascunho.areas).toEqual([...montarModelo(["vender"], "vender").areas, "voz"]);
    expect(onAprovar.mock.calls[0][0].rascunho.abre_em).toBe("negocios");
  });
});

describe("PlanejadorDoCRM: a troca de vista leva o começo à vista (P3)", () => {
  const original = HTMLElement.prototype.scrollIntoView;
  const rolar = vi.fn();
  beforeEach(() => {
    rolar.mockClear();
    HTMLElement.prototype.scrollIntoView = rolar;
  });
  afterEach(() => {
    HTMLElement.prototype.scrollIntoView = original;
  });

  it("não rola na montagem; rola a raiz, sem animação, antes de focar o título", () => {
    montarTela();
    expect(rolar).not.toHaveBeenCalled();
    marcar("vender");
    montar();
    expect(rolar).toHaveBeenCalledTimes(1);
    expect(rolar.mock.instances[0]).toBe(raiz());
    expect(rolar).toHaveBeenCalledWith({ block: "start" });
    expect(screen.getByRole("heading", { level: 1, name: "O seu CRM vai ficar assim" })).toHaveFocus();
    // Mexer no painel não troca a vista: nada rola.
    fireEvent.click(screen.getByTestId("ajuste-area-email"));
    expect(rolar).toHaveBeenCalledTimes(1);
    naoEIsso();
    expect(rolar).toHaveBeenCalledTimes(2);
  });

  it("em Configurações também, e não na montagem com a prévia aberta", () => {
    montarTela({ lugar: "configuracoes", inicial: INICIAL, vistaInicial: "previa" });
    expect(rolar).not.toHaveBeenCalled();
    naoEIsso();
    expect(rolar).toHaveBeenCalledTimes(1);
  });

  it("erro de etapa no Aprovar: o foco vai ao campo e nada rola", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa", funil: { etapas: ["Novo", ""], editavel: true } });
    aprovar();
    expect(raiz()).toHaveAttribute("data-vista", "previa");
    expect(screen.getByTestId("ajuste-etapa-2")).toHaveFocus();
    expect(rolar).not.toHaveBeenCalled();
  });
});

describe("PlanejadorDoCRM: o erro das etapas (P4)", () => {
  it("o campo com problema fica aria-invalid e aponta o erro; um segundo Aprovar anuncia de novo", () => {
    const { onAprovar } = montarTela({ inicial: INICIAL, vistaInicial: "previa" });
    fireEvent.change(screen.getByTestId("ajuste-etapa-2"), { target: { value: " " } });
    aprovar();
    const campo = screen.getByTestId("ajuste-etapa-2");
    const erro1 = screen.getByTestId("ajuste-erro-funil");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(campo).toHaveAttribute("aria-describedby", erro1.id);
    expect(campo).toHaveAccessibleDescription("Dê um nome a cada etapa.");
    expect(screen.getByTestId("ajuste-etapa-1")).not.toHaveAttribute("aria-invalid");
    aprovar();
    const erro2 = screen.getByTestId("ajuste-erro-funil");
    expect(erro2).toHaveTextContent("Dê um nome a cada etapa.");
    expect(erro2).not.toBe(erro1);
    expect(onAprovar).not.toHaveBeenCalled();
    // corrigiu: o campo deixa de ser inválido
    fireEvent.change(screen.getByTestId("ajuste-etapa-2"), { target: { value: "Proposta" } });
    expect(screen.getByTestId("ajuste-etapa-2")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByTestId("ajuste-etapa-2")).not.toHaveAttribute("aria-describedby");
  });
});

describe("PlanejadorDoCRM: o erro ao guardar numa região viva fixa (P5)", () => {
  const ERRO = "Não consegui guardar o seu CRM agora. Confira a sua internet e tente de novo.";
  const regiao = () => raiz().querySelector(":scope > [aria-live]");

  it("a região existe antes do erro, fora das vistas, e o texto entra quando o erro chega", () => {
    const r = montarTela({ inicial: INICIAL, vistaInicial: "previa" });
    const antes = regiao();
    expect(antes).toHaveAttribute("aria-live", "assertive");
    expect(antes).toHaveTextContent("");
    r.rerenderCom({ inicial: INICIAL, vistaInicial: "previa", erro: ERRO });
    expect(regiao()).toBe(antes);
    expect(antes).toHaveTextContent(ERRO);
    expect(screen.getByTestId("modelo-erro")).toHaveTextContent(ERRO);
  });

  it("voltar à prévia não recria a região (nada a anunciar de novo); o erro visível fica só na prévia", () => {
    const saida = vi.fn();
    montarTela({ inicial: INICIAL, vistaInicial: "previa", erro: ERRO, saidaDoErro: { rotulo: "Seguir e ajustar depois", onClick: saida } });
    const antes = regiao();
    naoEIsso();
    // Nos objetivos o texto continua na região: se saísse e voltasse, seria anunciado de novo.
    expect(antes).toHaveTextContent(ERRO);
    expect(screen.queryByTestId("modelo-erro")).not.toBeInTheDocument();
    expect(screen.queryByTestId("modelo-seguir-sem-guardar")).not.toBeInTheDocument();
    montar();
    expect(regiao()).toBe(antes);
    expect(antes).toHaveTextContent(ERRO);
    expect(screen.getByTestId("modelo-erro")).toHaveTextContent(ERRO);
    fireEvent.click(screen.getByTestId("modelo-seguir-sem-guardar"));
    expect(saida).toHaveBeenCalledTimes(1);
  });

  it("depois de anunciado, o texto sai da região e fica só na caixa visível; uma nova falha anuncia de novo", () => {
    vi.useFakeTimers();
    try {
      const r = montarTela({ inicial: INICIAL, vistaInicial: "previa", erro: ERRO });
      const viva = regiao();
      expect(viva).toHaveTextContent(ERRO);
      act(() => {
        vi.advanceTimersByTime(ANUNCIO_DO_ERRO_MS - 1);
      });
      expect(viva).toHaveTextContent(ERRO);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(viva).toHaveTextContent("");
      expect(screen.getByTestId("modelo-erro")).toHaveTextContent(ERRO);

      // Ir aos objetivos e voltar não traz o texto de volta à região.
      naoEIsso();
      montar();
      expect(regiao()).toBe(viva);
      expect(viva).toHaveTextContent("");
      expect(screen.getByTestId("modelo-erro")).toHaveTextContent(ERRO);

      // Nova tentativa: quem usa o planejador zera o erro e, se falhar de novo, manda o mesmo texto.
      r.rerenderCom({ inicial: INICIAL, vistaInicial: "previa", erro: null, guardando: true });
      expect(viva).toHaveTextContent("");
      r.rerenderCom({ inicial: INICIAL, vistaInicial: "previa", erro: ERRO });
      expect(viva).toHaveTextContent(ERRO);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ao desmontar, o relógio do anúncio não fica para trás", () => {
    vi.useFakeTimers();
    try {
      const r = montarTela({ inicial: INICIAL, vistaInicial: "previa", erro: ERRO });
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      r.unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("PlanejadorDoCRM: os títulos do painel seguem o lugar (P7)", () => {
  it("onboarding: h2 abaixo do h1", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa" });
    expect(screen.getByRole("heading", { level: 2, name: "Áreas do menu" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Etapas do funil" })).toBeInTheDocument();
  });

  it("Configurações: h4 abaixo do h3, com Guardar e o painel desde o começo", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa", lugar: "configuracoes", rotuloAprovar: "Guardar" });
    expect(screen.getByRole("heading", { level: 3, name: "O seu CRM vai ficar assim" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "Áreas do menu" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "Etapas do funil" })).toBeInTheDocument();
    expect(screen.getByTestId("modelo-aprovar")).toHaveTextContent("Guardar");
    expect(screen.queryByTestId("modelo-ajustar")).not.toBeInTheDocument();
  });
});

describe("PlanejadorDoCRM: as etapas que a prévia recebe (P10, K6)", () => {
  it("a etapa sem nome não vira coluna na prévia, como na linha Seu funil", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa" });
    fireEvent.change(screen.getByTestId("ajuste-etapa-2"), { target: { value: "" } });
    expect(previa()).toHaveAttribute("data-etapas", "Novo|Fechado");
    expect(screen.getByTestId("previa-funil")).toHaveTextContent("Seu funil: Novo → Fechado");
  });

  it("sem nenhuma etapa com nome, a linha Seu funil não aparece; o aviso do funil editável continua", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa", funil: { etapas: ["A", "B"], editavel: true } });
    fireEvent.change(screen.getByTestId("ajuste-etapa-1"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("ajuste-etapa-2"), { target: { value: "" } });
    expect(screen.queryByTestId("previa-funil")).not.toBeInTheDocument();
    expect(screen.queryByText(/Seu funil/)).not.toBeInTheDocument();
    expect(screen.getByTestId("previa-aviso-funil")).toHaveTextContent(AVISO_FUNIL_DOS_DADOS);
  });

  it("empresa sem funil, travado: nem a linha Seu funil nem o aviso; o motivo fica no painel", () => {
    montarTela({ inicial: INICIAL, vistaInicial: "previa", funil: { etapas: [], editavel: false, motivo: MOTIVO_FUNIL_EM_CONFIGURACOES } });
    expect(screen.queryByTestId("previa-funil")).not.toBeInTheDocument();
    expect(screen.queryByText(/Seu funil/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("previa-aviso-funil")).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Etapas do funil" })).getByText(MOTIVO_FUNIL_EM_CONFIGURACOES)).toBeInTheDocument();
  });
});

describe("PlanejadorDoCRM: funil travado e foco depois de tirar (P15)", () => {
  const SALVO: ModeloDoCRM = { ...INICIAL, objetivos: ["vender"], principal: "vender", areas: ["negocios", "contatos"], abre_em: "negocios" };

  it.each([
    ["13 etapas", Array.from({ length: 13 }, (_, i) => `E${i}`)],
    ["1 etapa", ["Só"]],
    ["repetidas", ["Novo", "novo"]],
  ])("Configurações com funil travado e inválido (%s): Guardar entrega, sem erro de etapa", (_, etapas) => {
    const { onAprovar } = montarTela({
      inicial: SALVO,
      vistaInicial: "previa",
      lugar: "configuracoes",
      rotuloAprovar: "Guardar",
      funil: { etapas, editavel: false, motivo: MOTIVO_FUNIL_EM_CONFIGURACOES },
    });
    aprovar();
    expect(onAprovar).toHaveBeenCalledTimes(1);
    expect(onAprovar.mock.calls[0][0].etapas).toBeNull();
    expect(raiz()).toHaveAttribute("data-vista", "previa");
    expect(screen.queryByTestId("ajuste-erro-funil")).not.toBeInTheDocument();
  });

  it("tirar etapa: o foco vai ao campo que ficou no lugar", () => {
    montarTela({ inicial: SALVO, vistaInicial: "previa", funil: { etapas: ["A", "B", "C"], editavel: true } });
    fireEvent.click(screen.getByTestId("ajuste-tirar-etapa-2"));
    expect(screen.getByTestId("ajuste-etapa-2")).toHaveValue("C");
    expect(screen.getByTestId("ajuste-etapa-2")).toHaveFocus();
  });
});
