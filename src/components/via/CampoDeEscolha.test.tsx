import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { bloco, lerCss } from "@/test/css";
import { CampoDeEscolha } from "./CampoDeEscolha";
import { classesCampo } from "./Campo";

function montar(extra: Partial<Parameters<typeof CampoDeEscolha>[0]> = {}) {
  return render(
    <CampoDeEscolha id="papel" rotulo="Papel" {...extra}>
      <Select defaultValue="admin">
        <SelectTrigger id="papel" className={classesCampo.gatilho} data-testid="papel">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="admin">Administrador</SelectItem>
          <SelectItem value="membro">Membro</SelectItem>
        </SelectContent>
      </Select>
    </CampoDeEscolha>,
  );
}

describe("CampoDeEscolha", () => {
  it("o rótulo à vista dá o nome ao gatilho (sem aria-label)", () => {
    montar();
    const gatilho = screen.getByRole("combobox", { name: "Papel" });
    expect(gatilho).toBe(screen.getByTestId("papel"));
    expect(gatilho).not.toHaveAttribute("aria-label");
    expect(screen.getByText("Papel")).toHaveAttribute("id", "papel-rotulo");
    expect(screen.getByText("Papel")).toHaveClass(classesCampo.rotulo);
  });

  it("a dica e o erro ficam embaixo, com os ids do Campo; o erro marca o grupo", () => {
    const { rerender } = montar({ dica: "Quem vê o quê." });
    expect(screen.getByText("Quem vê o quê.")).toHaveAttribute("id", "papel-dica");
    rerender(
      <CampoDeEscolha id="papel" rotulo="Papel" erro="Escolha um papel.">
        <span />
      </CampoDeEscolha>,
    );
    expect(screen.getByText("Escolha um papel.")).toHaveAttribute("id", "papel-erro");
    expect(screen.queryByText("Quem vê o quê.")).not.toBeInTheDocument();
    expect(screen.getByText("Papel").closest("[data-campo]")).toHaveAttribute("data-invalido");
  });

  it("com erro, o gatilho marcado fica com a borda e o anel do erro, e o leitor de tela ouve a mensagem", () => {
    render(
      <CampoDeEscolha id="etapa" rotulo="Etapa" erro="Escolha a etapa.">
        <Select>
          <SelectTrigger id="etapa" className={classesCampo.gatilho} aria-invalid aria-describedby="etapa-erro">
            <SelectValue placeholder="Escolha" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">A</SelectItem>
          </SelectContent>
        </Select>
      </CampoDeEscolha>,
    );
    expect(screen.getByRole("combobox", { name: "Etapa" })).toHaveAccessibleDescription("Escolha a etapa.");
    const css = lerCss("components/via/Campo.module.css");
    expect(bloco(css, ".gatilho.gatilho[aria-invalid='true']")).toContain("border-color: var(--via-erro)");
    expect(bloco(css, ".gatilho.gatilho[aria-invalid='true']:focus-visible")).toContain("0 0 0 4px var(--via-erro)");
  });

  it("com erro, o hover não tira a borda vermelha: a regra do erro no hover pesa mais que a do hover", () => {
    const css = lerCss("components/via/Campo.module.css");
    const hover = ".gatilho.gatilho:enabled:hover";
    const hoverComErro = ".gatilho.gatilho[aria-invalid='true']:enabled:hover";
    expect(bloco(css, hover)).toContain("border-color: var(--via-tinta-3)");
    expect(bloco(css, hoverComErro)).toContain("border-color: var(--via-erro)");
    // Classes, atributos e pseudo-classes (os seletores aqui não têm id nem elemento).
    const peso = (seletor: string) => (seletor.match(/\.[\w-]+|\[[^\]]+\]|:[\w-]+/g) ?? []).length;
    expect(peso(hoverComErro)).toBeGreaterThan(peso(hover));
  });

  it("a largura média não estica a linha; o rótulo não mostra a mãozinha", () => {
    montar({ largura: "media" });
    expect(screen.getByText("Papel").closest("[data-campo]")).toHaveAttribute("data-largura", "media");
    const css = lerCss("components/via/CampoDeEscolha.module.css");
    expect(bloco(css, ".escolha[data-largura='media']")).toContain("width: min(100%, 240px)");
    expect(bloco(css, ".escolha > .topo > label")).toContain("cursor: default");
    expect(bloco(css, ".escolha")).toContain("min-width: 0");
  });
});
