import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEXTOS_DO_DITADO } from "@/lib/ditado";
import { ReconhecedorFalso, instalarReconhecedorFalso } from "@/test/reconhecedorFalso";
import { Compositor, type PerguntaDoCompositor } from "./Compositor";
import { s } from "./estilos";

// O jsdom não aplica o CSS: as regras são lidas como texto (sem os comentários).
const css = readFileSync(resolve(__dirname, "Conversa.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const regra = (seletor: string) => {
  const i = css.indexOf(`${seletor} {`);
  return i < 0 ? "" : css.slice(i, css.indexOf("}", i));
};

const pergunta = (extra: Partial<PerguntaDoCompositor> = {}): PerguntaDoCompositor => ({
  turnoId: "negocio",
  obrigatorio: true,
  max: 500,
  valorInicial: "",
  ...extra,
});

function montar(p: PerguntaDoCompositor | null = pergunta(), ocupado = false, onEnviar = vi.fn()) {
  return render(<Compositor pergunta={p} travadoComo="Aguarde" focar={false} ocupado={ocupado} onEnviar={onEnviar} />);
}

let tirar: (() => void) | null = null;
beforeEach(() => {
  tirar = instalarReconhecedorFalso();
});
afterEach(() => {
  tirar?.();
  tirar = null;
});

describe("Compositor: responder falando", () => {
  it("o microfone fica antes do enviar", () => {
    montar();
    const ditar = screen.getByRole("button", { name: "Ditar" });
    const enviar = screen.getByTestId("conversa-enviar");
    expect(ditar.compareDocumentPosition(enviar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("o microfone tem a mesma margem do enviar (os dois na mesma linha)", () => {
    montar();
    expect(s.ditar).toMatch(/ditar/);
    expect(screen.getByTestId("ditado-botao")).toHaveClass(s.ditar);
    const margem = (r: string) => r.match(/margin-bottom:\s*([^;]+);/)?.[1];
    expect(margem(regra(".ditar"))).toBe("1px");
    expect(margem(regra(".ditar"))).toBe(margem(regra(".enviar")));
    expect(margem(regra('.pagina[data-leitura="ampla"] .ditar'))).toBe(margem(regra('.pagina[data-leitura="ampla"] .enviar')));
  });

  it("some sem a API do navegador", () => {
    tirar?.();
    tirar = null;
    montar();
    expect(screen.queryByTestId("ditado-botao")).toBeNull();
    expect(screen.getByTestId("conversa-enviar")).toBeInTheDocument();
  });

  it.each([
    ["secreta", { secreto: true }],
    ["da chave", { esconderChave: true as const }],
    ["da chave curta", { esconderChave: "campo-da-chave" as const }],
    ["da chave, de várias linhas", { esconderChave: true as const, multilinha: true }],
  ])("chave não se dita: some na pergunta %s", (_nome, extra) => {
    montar(pergunta(extra));
    expect(screen.queryByTestId("ditado-botao")).toBeNull();
  });

  it("o texto ditado vai para o campo, depois do que já estava escrito, e não envia sozinho", () => {
    const onEnviar = vi.fn();
    montar(pergunta({ valorInicial: "Vendo" }), false, onEnviar);
    fireEvent.click(screen.getByTestId("ditado-botao"));
    expect(screen.getByTestId("ditado-botao")).toHaveAttribute("aria-pressed", "true");
    act(() => ReconhecedorFalso.ultima.falar("cursos online"));
    act(() => ReconhecedorFalso.ultima.terminar());
    expect(screen.getByTestId("campo-negocio")).toHaveValue("Vendo cursos online");
    expect(screen.getByTestId("ditado-botao")).toHaveAttribute("aria-pressed", "false");
    expect(onEnviar).not.toHaveBeenCalled();
  });

  it("passar do limite da pergunta não corta nem para: o contador do limite já avisa", () => {
    montar(pergunta({ max: 20 }));
    fireEvent.click(screen.getByTestId("ditado-botao"));
    const r = ReconhecedorFalso.ultima;
    act(() => r.falar("uma clínica odontológica em Campinas"));
    expect(screen.getByTestId("campo-negocio")).toHaveValue("uma clínica odontológica em Campinas");
    expect(r.abortado).toBe(0);
    expect(screen.queryByText(TEXTOS_DO_DITADO.limite)).toBeNull();
    act(() => r.terminar());
    expect(screen.getByText("36/20")).toBeInTheDocument();
  });

  it("travar enquanto ouve para o ditado e desliga o botão", () => {
    const { rerender } = montar();
    fireEvent.click(screen.getByTestId("ditado-botao"));
    const r = ReconhecedorFalso.ultima;
    rerender(<Compositor pergunta={pergunta()} travadoComo="Aguarde" focar={false} ocupado onEnviar={vi.fn()} />);
    expect(r.abortado).toBe(1);
    expect(screen.getByTestId("ditado-botao")).toBeDisabled();
    expect(screen.getByTestId("ditado-botao")).toHaveAttribute("aria-pressed", "false");
  });

  it("o aviso aparece no lugar da dica, descreve o campo, e some quando a pessoa digita", () => {
    montar(pergunta({ ajuda: { texto: "Uma frase basta." } }));
    fireEvent.click(screen.getByTestId("ditado-botao"));
    act(() => ReconhecedorFalso.ultima.errar("not-allowed"));
    const aviso = screen.getByTestId("conversa-ditado-aviso");
    expect(aviso).toHaveTextContent(TEXTOS_DO_DITADO.semPermissao);
    expect(aviso).not.toHaveAttribute("role");
    expect(screen.queryByTestId("conversa-campo-ajuda")).toBeNull();
    // O campo passa a ser descrito pelo aviso.
    expect(screen.getByTestId("campo-negocio")).toHaveAttribute("aria-describedby", aviso.id);
    fireEvent.change(screen.getByTestId("campo-negocio"), { target: { value: "V" } });
    expect(screen.queryByTestId("conversa-ditado-aviso")).toBeNull();
    expect(screen.getByTestId("conversa-campo-ajuda")).toHaveTextContent("Uma frase basta.");
  });

  it("o leitor de tela ouve o aviso numa região que já estava montada", () => {
    montar();
    const anuncio = screen.getByRole("status");
    expect(anuncio).toHaveAttribute("data-testid", "conversa-ditado-anuncio");
    expect(anuncio).toHaveTextContent("");
    fireEvent.click(screen.getByTestId("ditado-botao"));
    act(() => ReconhecedorFalso.ultima.errar("audio-capture"));
    // A mesma região, agora com o aviso.
    expect(screen.getByRole("status")).toBe(anuncio);
    expect(anuncio).toHaveTextContent(TEXTOS_DO_DITADO.erro);
  });

  it("o aviso aparece também na pergunta sem dica, e some no próximo toque", () => {
    montar();
    fireEvent.click(screen.getByTestId("ditado-botao"));
    act(() => ReconhecedorFalso.ultima.errar("audio-capture"));
    expect(screen.getByTestId("conversa-ditado-aviso")).toHaveTextContent(TEXTOS_DO_DITADO.erro);
    expect(screen.getByRole("status")).toHaveTextContent(TEXTOS_DO_DITADO.erro);
    fireEvent.click(screen.getByTestId("ditado-botao"));
    expect(screen.queryByTestId("conversa-ditado-aviso")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("");
  });
});
