import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { Botao } from "./Botao";
import { BotaoIcone } from "./BotaoIcone";
import { BotaoLink } from "./BotaoLink";
import { Dica } from "./Dica";
import { bloco, lerCss } from "@/test/css";

describe("Botao", () => {
  it("é principal, padrão e type=button por padrão", () => {
    render(<Botao>Continuar</Botao>);
    const botao = screen.getByRole("button", { name: "Continuar" });
    expect(botao).toHaveAttribute("data-variante", "principal");
    expect(botao).toHaveAttribute("data-tamanho", "padrao");
    expect(botao).toHaveAttribute("type", "button");
  });

  it.each(["principal", "contorno", "suave", "discreto", "perigo"] as const)("variante %s", (variante) => {
    render(<Botao variante={variante}>Ação</Botao>);
    expect(screen.getByRole("button", { name: "Ação" })).toHaveAttribute("data-variante", variante);
  });

  it("tamanhos: normal é o mesmo que padrao", () => {
    const { rerender } = render(<Botao tamanho="grande">A</Botao>);
    expect(screen.getByRole("button")).toHaveAttribute("data-tamanho", "grande");
    rerender(<Botao tamanho="compacto">A</Botao>);
    expect(screen.getByRole("button")).toHaveAttribute("data-tamanho", "compacto");
    rerender(<Botao tamanho="normal">A</Botao>);
    expect(screen.getByRole("button")).toHaveAttribute("data-tamanho", "padrao");
  });

  it("largo marca data-largo", () => {
    render(<Botao largo>A</Botao>);
    expect(screen.getByRole("button")).toHaveAttribute("data-largo", "true");
  });

  it("carregando trava com aria-disabled (o foco fica nele), marca aria-busy e não dispara o clique", () => {
    const aoClicar = vi.fn();
    render(
      <Botao carregando onClick={aoClicar} icone={<span data-testid="icone" />}>
        Entrar
      </Botao>,
    );
    const botao = screen.getByRole("button", { name: "Entrar" });
    expect(botao).not.toBeDisabled();
    expect(botao).toHaveAttribute("aria-disabled", "true");
    expect(botao).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByTestId("icone")).toBeNull();
    botao.focus();
    expect(botao).toHaveFocus();
    fireEvent.click(botao);
    expect(aoClicar).not.toHaveBeenCalled();
  });

  it("carregando não envia o formulário", () => {
    const aoEnviar = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={aoEnviar}>
        <Botao type="submit" carregando>
          Entrar
        </Botao>
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(aoEnviar).not.toHaveBeenCalled();
  });

  it("o foco não cai no body quando o envio começa", () => {
    const { rerender } = render(<Botao>Entrar</Botao>);
    const botao = screen.getByRole("button", { name: "Entrar" });
    botao.focus();
    rerender(<Botao carregando>Entrar</Botao>);
    expect(botao).toHaveFocus();
  });

  it("o hover não sublinha: o `a:hover` global de index.css sublinharia o BotaoLink", () => {
    const regra = bloco(lerCss("components/via/Botao.module.css"), ".botao:hover");
    expect(regra).toMatch(/^\.botao:hover \{/);
    expect(regra).toMatch(/text-decoration:\s*none/);
  });

  it("disabled continua desabilitando de verdade", () => {
    render(<Botao disabled>Entrar</Botao>);
    expect(screen.getByRole("button", { name: "Entrar" })).toBeDisabled();
  });

  it("o discreto desligado não ganha o fundo do hover dele: só o texto clareia; as outras variantes seguem iguais", () => {
    const css = lerCss("components/via/Botao.module.css");
    // O hover do discreto pinta o canvas: o desligado com o mesmo fundo parecia aceso.
    expect(bloco(css, ".botao[data-variante='discreto']:hover:not(:disabled, [aria-busy])")).toContain("background: var(--via-canvas)");
    const discreto = bloco(css, ".botao[data-variante='discreto']:disabled:not([aria-busy])");
    expect(discreto).toContain("background: transparent");
    expect(discreto).toContain("color: var(--via-borda-campo)");
    // Contorno, suave, principal e perigo ficam com a regra de todos.
    const todos = bloco(css, ".botao:disabled:not([aria-busy])");
    expect(todos).toContain("background: var(--via-canvas)");
    expect(todos).toContain("color: var(--via-tinta-3)");
    render(<Botao variante="discreto" disabled>Descartar</Botao>);
    expect(screen.getByRole("button", { name: "Descartar" })).toHaveAttribute("data-variante", "discreto");
  });

  it("dispara o clique quando livre", () => {
    const aoClicar = vi.fn();
    render(<Botao onClick={aoClicar}>Ir</Botao>);
    fireEvent.click(screen.getByRole("button", { name: "Ir" }));
    expect(aoClicar).toHaveBeenCalledTimes(1);
  });

  it("repassa a ref ao <button>", () => {
    const ref = { current: null as HTMLButtonElement | null };
    render(<Botao ref={ref}>Foco</Botao>);
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });
});

describe("BotaoLink", () => {
  it("é um link do router com a forma do botão", () => {
    render(
      <MemoryRouter>
        <BotaoLink to="/dashboard" variante="contorno">
          Abrir
        </BotaoLink>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Abrir" });
    expect(link).toHaveAttribute("href", "/dashboard");
    expect(link).toHaveAttribute("data-variante", "contorno");
  });
});

describe("BotaoIcone", () => {
  it("carregando trava com aria-disabled e não dispara o clique", () => {
    const aoClicar = vi.fn();
    render(<BotaoIcone rotulo="Enviar" icone={<span />} carregando onClick={aoClicar} />);
    const botao = screen.getByRole("button", { name: "Enviar" });
    expect(botao).not.toBeDisabled();
    expect(botao).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(botao);
    expect(aoClicar).not.toHaveBeenCalled();
  });
});

describe("Dica", () => {
  it("Esc fecha a dica aberta pelo foco e ela volta depois que o foco sai", () => {
    const { container } = render(
      <Dica rotulo="Mais opções">
        <button type="button">Abrir</button>
      </Dica>,
    );
    const dica = container.firstElementChild!;
    const botao = screen.getByRole("button", { name: "Abrir" });
    fireEvent.focus(botao);
    expect(dica).not.toHaveAttribute("data-fechada");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(dica).toHaveAttribute("data-fechada");
    fireEvent.blur(botao);
    expect(dica).not.toHaveAttribute("data-fechada");
  });

  it("Esc fecha a dica aberta pelo ponteiro, venha a tecla de onde vier", () => {
    const { container } = render(
      <Dica rotulo="Mais opções">
        <button type="button">Abrir</button>
      </Dica>,
    );
    const dica = container.firstElementChild!;
    fireEvent.pointerEnter(dica);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(dica).toHaveAttribute("data-fechada");
    fireEvent.pointerLeave(dica);
    expect(dica).not.toHaveAttribute("data-fechada");
  });

  it("Esc sem a dica aberta não faz nada", () => {
    const { container } = render(
      <Dica rotulo="Mais opções">
        <button type="button">Abrir</button>
      </Dica>,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(container.firstElementChild).not.toHaveAttribute("data-fechada");
  });
});

