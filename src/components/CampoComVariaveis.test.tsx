import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { CampoComVariaveis } from "./CampoComVariaveis";
import { VARIAVEIS_FOLLOWUP } from "@/lib/messageVars";

/**
 * O campo de mensagem com variáveis, no kit: o `AreaTexto` (que repassa o `ref` da inserção
 * no cursor), as variáveis em `Botao` compacto de contorno, a prévia num `<p>` dentro de um
 * bloco canvas, sem `<Label>` solto, e os testids de hoje.
 */
function Controlado({ inicial = "", testId }: { inicial?: string; testId?: string }) {
  const [valor, setValor] = useState(inicial);
  return (
    <CampoComVariaveis
      id="msg"
      label="Mensagem"
      descricao="Sai pelo WhatsApp."
      value={valor}
      onChange={setValor}
      variaveis={VARIAVEIS_FOLLOWUP}
      valores={{ nome: "Ana", empresa: "Acme", agente: "Sabrina" }}
      testId={testId}
    />
  );
}

describe("CampoComVariaveis: o campo do kit", () => {
  it("o AreaTexto do kit com o rótulo, a dica ligada e o testid de hoje", () => {
    render(<Controlado testId="followup-template-e-1" />);
    const campo = screen.getByLabelText("Mensagem");
    expect(campo.tagName).toBe("TEXTAREA");
    expect(campo).toHaveAttribute("data-testid", "followup-template-e-1");
    expect(campo.closest("[data-campo]")).not.toBeNull();
    expect(campo).toHaveAccessibleDescription("Sai pelo WhatsApp.");
    // Um rótulo só: o do campo (a prévia e as variáveis não usam <label>).
    expect(document.querySelectorAll("label")).toHaveLength(1);
  });

  it("as variáveis são botões compactos de contorno, num grupo com nome, com os testids var-*", () => {
    render(<Controlado />);
    const grupo = screen.getByRole("group", { name: "Inserir:" });
    const botoes = within(grupo).getAllByRole("button");
    expect(botoes.map((b) => b.textContent)).toEqual(["Primeiro nome", "Empresa", "Atendente"]);
    expect(botoes.map((b) => b.getAttribute("data-testid"))).toEqual(["var-nome", "var-empresa", "var-agente"]);
    for (const b of botoes) {
      expect(b).toHaveAttribute("data-variante", "contorno");
      expect(b).toHaveAttribute("data-tamanho", "compacto");
    }
  });

  it("a variável entra onde está o cursor (o ref chega ao textarea) e o foco volta ao campo", async () => {
    render(<Controlado inicial="Olá , tudo bem?" />);
    const campo = screen.getByLabelText("Mensagem") as HTMLTextAreaElement;
    campo.focus();
    campo.setSelectionRange(4, 4);
    // O clique leva o foco ao botão, como no navegador.
    const variavel = screen.getByTestId("var-nome");
    variavel.focus();
    fireEvent.click(variavel);
    expect(campo.value).toBe("Olá {{nome}}, tudo bem?");
    await waitFor(() => expect(document.activeElement).toBe(campo));
    await waitFor(() => expect(campo.selectionStart).toBe(4 + "{{nome}}".length));
  });
});

describe("CampoComVariaveis: a prévia", () => {
  it("mostra a mensagem com os valores num <p> dentro do bloco canvas, com o título sem travessão", () => {
    render(<Controlado inicial="Olá {{nome}}" />);
    expect(screen.getByText("Prévia: como o cliente vai receber").tagName).toBe("P");
    const previa = screen.getByTestId("campo-previa");
    expect(previa.tagName).toBe("P");
    expect(previa).toHaveTextContent("Olá Ana");
    expect(previa.parentElement?.className).toMatch(/previa/);
    expect(document.body.textContent).not.toMatch(/[—–]/);
    const css = lerCss("components/CampoComVariaveis.module.css");
    expect(bloco(css, ".previa")).toContain("background: var(--via-canvas)");
  });

  it("com testId, a prévia leva `${testId}-previa`", () => {
    render(<Controlado inicial="Oi {{empresa}}" testId="agendar-mensagem" />);
    expect(screen.getByTestId("agendar-mensagem-previa")).toHaveTextContent("Oi Acme");
    expect(screen.queryByTestId("campo-previa")).not.toBeInTheDocument();
  });

  it("sem texto, sem prévia", () => {
    render(<Controlado inicial="   " />);
    expect(screen.queryByText("Prévia: como o cliente vai receber")).not.toBeInTheDocument();
    expect(screen.queryByTestId("campo-previa")).not.toBeInTheDocument();
  });
});
