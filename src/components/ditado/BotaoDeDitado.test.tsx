import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Ditado } from "@/hooks/useDitado";
import { BotaoDeDitado } from "./BotaoDeDitado";

// O jsdom não aplica o CSS: as regras são lidas como texto (sem os comentários).
const css = readFileSync(resolve(__dirname, "BotaoDeDitado.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const ditado = (extra: Partial<Ditado> = {}): Ditado => ({
  suportado: true,
  ouvindo: false,
  alternar: vi.fn(),
  parar: vi.fn(),
  aviso: null,
  ...extra,
});

describe("BotaoDeDitado", () => {
  it("some sem o ditado no navegador", () => {
    const { container } = render(<BotaoDeDitado ditado={ditado({ suportado: false })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("rótulo fixo Ditar, com aria-pressed seguindo o ouvindo", () => {
    const { rerender } = render(<BotaoDeDitado ditado={ditado()} />);
    const botao = screen.getByRole("button", { name: "Ditar" });
    expect(botao).toHaveAttribute("aria-pressed", "false");
    rerender(<BotaoDeDitado ditado={ditado({ ouvindo: true })} />);
    expect(screen.getByRole("button", { name: "Ditar" })).toHaveAttribute("aria-pressed", "true");
  });

  it("dentro de um form, tocar não envia o formulário", () => {
    const enviar = vi.fn((e: React.FormEvent) => e.preventDefault());
    const d = ditado();
    render(
      <form onSubmit={enviar}>
        <BotaoDeDitado ditado={d} />
      </form>,
    );
    const botao = screen.getByTestId("ditado-botao");
    expect(botao).toHaveAttribute("type", "button");
    fireEvent.click(botao);
    expect(d.alternar).toHaveBeenCalledTimes(1);
    expect(enviar).not.toHaveBeenCalled();
  });

  it("o toque não tira o foco do campo (o teclado do celular fica aberto)", () => {
    render(<BotaoDeDitado ditado={ditado()} />);
    // fireEvent devolve false quando o evento teve o padrão cancelado.
    expect(fireEvent.mouseDown(screen.getByTestId("ditado-botao"))).toBe(false);
  });

  it("travado, o botão fica desligado", () => {
    render(<BotaoDeDitado ditado={ditado()} travado />);
    expect(screen.getByTestId("ditado-botao")).toBeDisabled();
  });

  it("o ícone é navy; o ciano é só o anel de quem ouve", () => {
    const base = css.slice(css.indexOf(".ditar {"), css.indexOf("}", css.indexOf(".ditar {")));
    expect(base).toContain("color: var(--via-tinta)");
    const anel = css.slice(css.indexOf('.ditar[aria-pressed="true"]::before,'));
    expect(anel.slice(0, anel.indexOf("}"))).toContain("var(--via-ciano-forte)");
    // Nenhuma regra pinta o ícone (color) de ciano.
    expect(css).not.toMatch(/(^|[^-])color:\s*var\(--via-ciano/m);
  });

  it("sem margem própria: quem usa passa a classe que alinha com o seu enviar", () => {
    const base = css.slice(css.indexOf(".ditar {"), css.indexOf("}", css.indexOf(".ditar {")));
    expect(base).not.toMatch(/margin/);
    render(<BotaoDeDitado ditado={ditado()} className="alinhado" />);
    const botao = screen.getByTestId("ditado-botao");
    expect(botao).toHaveClass("alinhado");
    expect(botao.classList.length).toBe(2);
  });

  it("com movimento reduzido, o anel não pulsa", () => {
    const bloco = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(bloco).toContain('.ditar[aria-pressed="true"]::before');
    expect(bloco).toMatch(/animation:\s*none/);
  });
});
