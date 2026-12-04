import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AREAS_DO_MODELO, areasDoMais, type AreaDoModelo } from "@/lib/modeloDoCRM";
import { AjustesDoModelo, type EtapaEmAjuste, type PropsAjustesDoModelo } from "./AjustesDoModelo";

const etapas = (...nomes: string[]): EtapaEmAjuste[] => nomes.map((nome, chave) => ({ chave, nome }));

function montar(props: Partial<PropsAjustesDoModelo> = {}) {
  const areas: AreaDoModelo[] = props.menu?.areas ?? ["negocios", "contatos"];
  const fns = {
    onAlternarArea: vi.fn(),
    onRenomear: vi.fn(),
    onTirar: vi.fn(),
    onAdicionar: vi.fn(),
    refDaEtapa: vi.fn(),
  };
  const elemento = (mais: Partial<PropsAjustesDoModelo>) => (
    <AjustesDoModelo
      idBase="a"
      ordem={[...areas, ...areasDoMais(areas)]}
      menu={{ areas, abre_em: areas[0] }}
      funilEditavel
      etapas={etapas("Novo", "Proposta", "Fechado")}
      erroDoFunil={null}
      indiceComProblema={null}
      parado={false}
      {...fns}
      {...props}
      {...mais}
    />
  );
  const r = render(elemento({}));
  return { ...fns, rerenderCom: (mais: Partial<PropsAjustesDoModelo>) => r.rerender(elemento(mais)) };
}

describe("AjustesDoModelo", () => {
  it("um interruptor por área, com o rótulo do menu: o Dashboard em primeiro e depois a ordem pedida", () => {
    montar();
    const chaves = screen.getAllByRole("switch");
    expect(chaves).toHaveLength(AREAS_DO_MODELO.length);
    expect(chaves[0]).toHaveAccessibleName("Dashboard");
    expect(chaves[1]).toHaveAccessibleName("Negócios");
    expect(chaves[2]).toHaveAccessibleName("Contatos");
    expect(chaves[1]).toBeChecked();
    expect(screen.getByRole("switch", { name: "Metas" })).not.toBeChecked();
    // A pontuação saiu do menu: não tem interruptor.
    expect(screen.queryByRole("switch", { name: /Lead Scoring|Pontuação/ })).not.toBeInTheDocument();
    expect(screen.getByText("Áreas do menu")).toBeInTheDocument();
  });

  it("teclado: o interruptor é um checkbox nativo com role switch (Espaço liga e desliga)", () => {
    const { onAlternarArea } = montar();
    const email = screen.getByTestId("ajuste-area-email");
    expect(email.tagName).toBe("INPUT");
    email.focus();
    expect(email).toHaveFocus();
    fireEvent.click(email);
    expect(onAlternarArea).toHaveBeenCalledWith("email", true);
    fireEvent.click(screen.getByTestId("ajuste-area-contatos"));
    expect(onAlternarArea).toHaveBeenCalledWith("contatos", false);
  });

  it("o Dashboard fica ligado e parado, com Sempre no menu, e continua no Tab", () => {
    // Mesmo com o menu e a ordem sem ele (modelo gravado antes do Dashboard fixo).
    const { onAlternarArea } = montar({ menu: { areas: ["voz"], abre_em: "voz" } });
    const dashboard = screen.getByTestId("ajuste-area-dashboard");
    expect(dashboard).toBeChecked();
    expect(dashboard).toHaveAttribute("aria-disabled", "true");
    expect(dashboard).not.toBeDisabled();
    expect(dashboard).toHaveAccessibleDescription("Sempre no menu");
    expect(screen.getAllByText("Sempre no menu")).toHaveLength(1);
    dashboard.focus();
    expect(dashboard).toHaveFocus();
    fireEvent.click(dashboard);
    expect(onAlternarArea).not.toHaveBeenCalled();
    expect(dashboard).toBeChecked();
  });

  it("a última área além do Dashboard desliga: nenhuma outra fica parada e não há dica de última", () => {
    const { onAlternarArea } = montar({ menu: { areas: ["dashboard", "voz"], abre_em: "voz" } });
    const voz = screen.getByTestId("ajuste-area-voz");
    expect(voz).not.toHaveAttribute("aria-disabled");
    expect(voz).not.toHaveAccessibleDescription();
    fireEvent.click(voz);
    expect(onAlternarArea).toHaveBeenCalledWith("voz", false);
    expect(screen.queryByText("Pelo menos uma área fica no menu.")).not.toBeInTheDocument();
    for (const c of screen.getAllByRole("switch").slice(1)) expect(c).not.toHaveAttribute("aria-disabled");
  });

  it("as etapas: rótulos, renomear, tirar e adicionar pelo teclado", () => {
    const { onRenomear, onTirar, onAdicionar } = montar();
    expect(screen.getByText("Etapas do funil")).toBeInTheDocument();
    const campo = screen.getByLabelText("Nome da etapa 2");
    expect(campo).toHaveAttribute("data-testid", "ajuste-etapa-2");
    expect(campo).toHaveValue("Proposta");
    fireEvent.change(campo, { target: { value: "Orçamento" } });
    expect(onRenomear).toHaveBeenCalledWith(1, "Orçamento");
    const tirar = screen.getByRole("button", { name: "Tirar a etapa Fechado" });
    expect(tirar).toHaveAttribute("data-testid", "ajuste-tirar-etapa-3");
    fireEvent.click(tirar);
    expect(onTirar).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar etapa" }));
    expect(onAdicionar).toHaveBeenCalledTimes(1);
  });

  it("etapa sem nome: o botão de tirar diz o número", () => {
    montar({ etapas: etapas("A", "", "C") });
    expect(screen.getByRole("button", { name: "Tirar a etapa 2" })).toBeInTheDocument();
  });

  it("os limites: tirar parado em 2, adicionar parado em 12, nome até 40", () => {
    montar({ etapas: etapas("A", "B") });
    expect(screen.getByTestId("ajuste-tirar-etapa-1")).toBeDisabled();
    expect(screen.getByTestId("ajuste-etapa-1")).toHaveAttribute("maxLength", "40");
  });

  it("no máximo, adicionar fica parado", () => {
    montar({ etapas: etapas(...Array.from({ length: 12 }, (_, i) => `E${i}`)) });
    expect(screen.getByTestId("ajuste-incluir-etapa")).toBeDisabled();
  });

  it("o erro mora numa região viva que já existia antes dele", () => {
    const { rerenderCom } = montar();
    const vivo = document.querySelector("[aria-live]");
    expect(vivo).toHaveAttribute("aria-live", "assertive");
    expect(screen.queryByTestId("ajuste-erro-funil")).not.toBeInTheDocument();
    rerenderCom({ erroDoFunil: "Dê um nome a cada etapa.", indiceComProblema: 0 });
    const erro = screen.getByTestId("ajuste-erro-funil");
    expect(erro).toHaveTextContent("Dê um nome a cada etapa.");
    expect(erro.parentElement).toBe(vivo);
  });

  it("o campo com problema fica aria-invalid e aponta o erro; os outros, não", () => {
    montar({ erroDoFunil: "Dê um nome a cada etapa.", indiceComProblema: 1 });
    const campo = screen.getByTestId("ajuste-etapa-2");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(campo).toHaveAttribute("aria-describedby", screen.getByTestId("ajuste-erro-funil").id);
    expect(campo).toHaveAccessibleDescription("Dê um nome a cada etapa.");
    expect(screen.getByTestId("ajuste-etapa-1")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByTestId("ajuste-etapa-1")).not.toHaveAttribute("aria-describedby");
  });

  it("a mesma mensagem numa nova tentativa entra como nó novo (o leitor anuncia de novo)", () => {
    const { rerenderCom } = montar({ erroDoFunil: "Dê um nome a cada etapa.", indiceComProblema: 0, vezDoErro: 1 });
    const primeiro = screen.getByTestId("ajuste-erro-funil");
    rerenderCom({ erroDoFunil: "Dê um nome a cada etapa.", indiceComProblema: 0, vezDoErro: 2 });
    expect(screen.getByTestId("ajuste-erro-funil")).not.toBe(primeiro);
  });

  it("os títulos seguem o nível pedido (h4 por padrão, h2 no onboarding)", () => {
    montar({ nivelDoTitulo: "h2" });
    expect(screen.getByRole("heading", { level: 2, name: "Áreas do menu" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Etapas do funil" })).toBeInTheDocument();
  });

  it("funil não editável: só o motivo", () => {
    montar({ funilEditavel: false, motivoDoFunil: "As etapas do funil se ajustam em Configurações › Funil." });
    expect(screen.getByText("As etapas do funil se ajustam em Configurações › Funil.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("parado: interruptores, campos e botões param", () => {
    montar({ parado: true });
    for (const c of screen.getAllByRole("switch")) expect(c).toBeDisabled();
    expect(screen.getByTestId("ajuste-etapa-1")).toBeDisabled();
    expect(screen.getByTestId("ajuste-tirar-etapa-1")).toBeDisabled();
    expect(screen.getByTestId("ajuste-incluir-etapa")).toBeDisabled();
  });
});
