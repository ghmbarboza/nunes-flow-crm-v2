import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OBJETIVOS, type ObjetivoId } from "@/lib/modeloDoCRM";
import { EscolhaDeObjetivos, type PropsEscolhaDeObjetivos } from "./EscolhaDeObjetivos";

function montar(props: Partial<PropsEscolhaDeObjetivos> = {}) {
  const fns = { onAlternar: vi.fn(), onPrincipal: vi.fn(), onTexto: vi.fn() };
  render(
    <>
      <h1 id="t">Para que você vai usar o CRM?</h1>
      <EscolhaDeObjetivos idTitulo="t" marcados={[]} principal={null} texto="" parado={false} {...fns} {...props} />
    </>,
  );
  return fns;
}

describe("EscolhaDeObjetivos", () => {
  it("as 4 opções com título e frase, num grupo com o nome do título", () => {
    montar();
    expect(screen.getByRole("group", { name: "Para que você vai usar o CRM?" })).toBeInTheDocument();
    for (const o of OBJETIVOS) {
      const caixa = screen.getByRole("checkbox", { name: o.titulo });
      expect(caixa).toHaveAccessibleDescription(o.frase);
      expect(caixa).toHaveAttribute("data-testid", `modelo-objetivo-${o.id}`);
    }
    expect(screen.getByText("Prospectar e vender")).toBeInTheDocument();
    expect(screen.getByText("Ver e responder o que tem e quanto custa. O controle continua no seu sistema.")).toBeInTheDocument();
  });

  it("o grupo fica em volta da lista: a lista continua lista, com as 4 opções como itens", () => {
    montar();
    const grupo = screen.getByRole("group", { name: "Para que você vai usar o CRM?" });
    expect(grupo.tagName).toBe("DIV");
    const lista = within(grupo).getByRole("list");
    expect(within(lista).getAllByRole("listitem")).toHaveLength(OBJETIVOS.length);
  });

  it("teclado: cada opção é um checkbox nativo, focável (Espaço marca e desmarca)", () => {
    const { onAlternar } = montar({ marcados: ["vender"], principal: "vender" });
    const vender = screen.getByTestId("modelo-objetivo-vender");
    expect(vender.tagName).toBe("INPUT");
    expect(vender).toHaveAttribute("type", "checkbox");
    expect(vender).not.toHaveAttribute("tabindex");
    vender.focus();
    expect(vender).toHaveFocus();
    // Espaço num checkbox nativo dispara o clique.
    fireEvent.click(vender);
    expect(onAlternar).toHaveBeenCalledWith("vender", false);
    fireEvent.click(screen.getByTestId("modelo-objetivo-atender"));
    expect(onAlternar).toHaveBeenCalledWith("atender", true);
  });

  it("a marca de selecionado não depende só de cor: o cartão marcado desenha o check", () => {
    montar({ marcados: ["produtos"], principal: "produtos" });
    const cartao = screen.getByTestId("modelo-objetivo-produtos").closest("label")!;
    expect(cartao).toHaveAttribute("data-marcado");
    expect(cartao.querySelector("svg")).not.toBeNull();
    const outro = screen.getByTestId("modelo-objetivo-vender").closest("label")!;
    expect(outro.querySelector("svg")).toBeNull();
  });

  it("o principal: rádios do mesmo grupo (as setas trocam), só com 2 ou mais", () => {
    const marcados: ObjetivoId[] = ["vender", "numeros"];
    const { onPrincipal } = montar({ marcados, principal: "vender" });
    const grupo = screen.getByRole("group", { name: "Qual é o principal?" });
    expect(grupo).toHaveAccessibleDescription("Ele decide a tela que abre primeiro e a ordem do menu.");
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(new Set(radios.map((r) => r.getAttribute("name"))).size).toBe(1);
    expect(screen.getByRole("radio", { name: "Prospectar e vender" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Acompanhar números para decidir" }));
    expect(onPrincipal).toHaveBeenCalledWith("numeros");
  });

  it("uma só marcada: sem a pergunta do principal", () => {
    montar({ marcados: ["vender"], principal: "vender" });
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("o campo livre: rótulo, dica, limite e o valor sobe", () => {
    const { onTexto } = montar();
    const campo = screen.getByLabelText("Quer contar com as suas palavras? (opcional)");
    expect(campo).toHaveAttribute("maxLength", "500");
    expect(screen.getByText("Fica guardado junto com o seu CRM.")).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: "oi" } });
    expect(onTexto).toHaveBeenCalledWith("oi");
  });

  it("parado: tudo desabilitado", () => {
    montar({ marcados: ["vender", "atender"], principal: "vender", parado: true });
    for (const c of screen.getAllByRole("checkbox")) expect(c).toBeDisabled();
    for (const r of screen.getAllByRole("radio")) expect(r).toBeDisabled();
    expect(screen.getByTestId("modelo-texto-livre")).toBeDisabled();
  });
});
