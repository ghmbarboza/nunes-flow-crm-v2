import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import { ListaEDetalhe } from "./ListaEDetalhe";

// matchMedia que avisa quem assina, para trocar de tamanho no meio do teste.
let celular = false;
const ouvintes = new Set<() => void>();
const original = window.matchMedia;

beforeEach(() => {
  celular = false;
  ouvintes.clear();
  window.matchMedia = ((consulta: string) => ({
    get matches() {
      return celular && consulta === CONSULTA_DO_CELULAR;
    },
    media: consulta,
    addEventListener: (_: string, f: () => void) => ouvintes.add(f),
    removeEventListener: (_: string, f: () => void) => ouvintes.delete(f),
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  window.matchMedia = original;
});

function noCelular(ligado: boolean) {
  celular = ligado;
  act(() => ouvintes.forEach((f) => f()));
}

/** A tela de teste: a lista abre a conversa da Ana, e o detalhe tem um campo de rascunho. */
function Tela({ inicio = null, aoVoltar }: { inicio?: string | null; aoVoltar?: () => void }) {
  const [aberto, setAberto] = useState<string | null>(inicio);
  return (
    <ListaEDetalhe
      rotuloLista="Conversas"
      rotuloDetalhe="Conversa aberta"
      lista={
        <>
          <input aria-label="Buscar conversas" />
          <button type="button" onClick={() => setAberto("Ana")}>
            Ana
          </button>
        </>
      }
      detalhe={
        aberto ? (
          <>
            <p>a conversa da {aberto}</p>
            <textarea aria-label="Mensagem" />
          </>
        ) : null
      }
      vazio={<p>Selecione uma conversa</p>}
      aoVoltar={() => {
        aoVoltar?.();
        setAberto(null);
      }}
      rotuloVoltar="Voltar para as conversas"
      testId="area"
    />
  );
}

describe("ListaEDetalhe no computador", () => {
  it("mostra a lista e, sem nada aberto, o vazio ao lado", () => {
    render(<Tela />);
    expect(screen.getByRole("region", { name: "Conversas" })).toHaveTextContent("Ana");
    expect(screen.getByRole("region", { name: "Conversa aberta" })).toHaveTextContent("Selecione uma conversa");
    expect(screen.queryByRole("button", { name: "Voltar para as conversas" })).toBeNull();
  });

  it("com um item aberto, a lista continua à vista e o item ocupa o lugar do vazio", () => {
    render(<Tela />);
    fireEvent.click(screen.getByRole("button", { name: "Ana" }));
    expect(screen.getByRole("region", { name: "Conversas" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Conversa aberta" })).toHaveTextContent("a conversa da Ana");
    expect(screen.queryByText("Selecione uma conversa")).toBeNull();
    expect(screen.queryByRole("button", { name: "Voltar para as conversas" })).toBeNull();
  });
});

describe("ListaEDetalhe no celular", () => {
  beforeEach(() => noCelular(true));

  it("sem nada aberto, só a lista", () => {
    render(<Tela />);
    expect(screen.getByRole("region", { name: "Conversas" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Conversa aberta" })).toBeNull();
    expect(screen.queryByText("Selecione uma conversa")).toBeNull();
  });

  it("com um item aberto, só o item, com o Voltar em cima", () => {
    const aoVoltar = vi.fn();
    render(<Tela aoVoltar={aoVoltar} />);
    fireEvent.click(screen.getByRole("button", { name: "Ana" }));
    expect(screen.queryByRole("region", { name: "Conversas" })).toBeNull();
    expect(screen.getByRole("region", { name: "Conversa aberta" })).toHaveTextContent("a conversa da Ana");
    fireEvent.click(screen.getByRole("button", { name: "Voltar para as conversas" }));
    expect(aoVoltar).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("region", { name: "Conversas" })).toBeInTheDocument();
  });

  it("abrir leva o foco ao item aberto, e voltar devolve o foco a quem abriu", () => {
    render(<Tela />);
    const ana = screen.getByRole("button", { name: "Ana" });
    fireEvent.click(ana);
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Conversa aberta" }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar para as conversas" }));
    expect(document.activeElement).toBe(ana);
  });

  it("se o conteúdo do item já pegou o foco, abrir não tira dele", () => {
    function ComFoco() {
      const [aberto, setAberto] = useState(false);
      return (
        <ListaEDetalhe
          rotuloLista="Conversas"
          rotuloDetalhe="Conversa aberta"
          lista={<button type="button" onClick={() => setAberto(true)}>Ana</button>}
          detalhe={aberto ? <textarea aria-label="Mensagem" autoFocus /> : null}
          vazio={null}
          aoVoltar={() => setAberto(false)}
          rotuloVoltar="Voltar para as conversas"
        />
      );
    }
    render(<ComFoco />);
    fireEvent.click(screen.getByRole("button", { name: "Ana" }));
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Mensagem" }));
  });

  it("voltar devolve a página ao ponto da lista onde a pessoa estava", () => {
    const pagina = document.scrollingElement ?? document.documentElement;
    let topo = 0;
    const definir = vi.fn((v: number) => {
      topo = v;
    });
    Object.defineProperty(pagina, "scrollTop", { configurable: true, get: () => topo, set: definir });
    try {
      render(<Tela />);
      topo = 640;
      fireEvent.scroll(window);
      fireEvent.click(screen.getByRole("button", { name: "Ana" }));
      topo = 0; // a lista sumiu e a página encolheu
      fireEvent.scroll(window);
      fireEvent.click(screen.getByRole("button", { name: "Voltar para as conversas" }));
      expect(definir).toHaveBeenLastCalledWith(640);
    } finally {
      delete (pagina as unknown as Record<string, unknown>).scrollTop;
    }
  });

  it("girar para deitado no meio do rascunho não apaga o texto, e a busca da lista continua", () => {
    render(<Tela />);
    fireEvent.change(screen.getByRole("textbox", { name: "Buscar conversas" }), { target: { value: "Ana" } });
    fireEvent.click(screen.getByRole("button", { name: "Ana" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Mensagem" }), { target: { value: "Oi, Ana!" } });
    noCelular(false);
    expect(screen.getByRole("textbox", { name: "Mensagem" })).toHaveValue("Oi, Ana!");
    expect(screen.getByRole("region", { name: "Conversas" })).toBeInTheDocument();
    noCelular(true);
    expect(screen.getByRole("textbox", { name: "Mensagem" })).toHaveValue("Oi, Ana!");
    fireEvent.click(screen.getByRole("button", { name: "Voltar para as conversas" }));
    expect(screen.getByRole("textbox", { name: "Buscar conversas" })).toHaveValue("Ana");
  });
});

describe("ListaEDetalhe.module.css", () => {
  const css = readFileSync(resolve(__dirname, "ListaEDetalhe.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const celularCss = css.slice(css.indexOf("@media (max-width: 899px)"));

  it("no computador, a altura vem da tela e cada coluna rola por dentro", () => {
    // 16 + 40 + 24 + 84 (o botão da assistente) + 4 de folga = 168 px = 10.5rem.
    expect(css).toMatch(/\.area \{[^}]*height: var\(--altura-da-area, calc\(100dvh - var\(--casca-topo, 0px\) - 10\.5rem\)\);/);
    expect(css).toMatch(/\.lista,\s*\.corpo \{[^}]*overflow-y: auto;/);
  });

  it("o hidden esconde de verdade (as classes têm display próprio)", () => {
    expect(css).toMatch(/\.lista\[hidden\],\s*\.detalhe\[hidden\] \{\s*display: none;/);
  });

  it("no celular, o item aberto fica preso entre o topo e a reserva do dock", () => {
    expect(celularCss).toMatch(/\.detalhe \{[^}]*position: fixed;[^}]*inset: var\(--casca-topo, 64px\) 0 var\(--via-reserva-dock\) 0;/);
  });

  it("a entrada só mexe na opacidade (um transform prenderia o detalhe fixo na caixa)", () => {
    const quadros = css.match(/@keyframes lista-e-detalhe-entra \{[\s\S]*?\}\s*\}/)?.[0] ?? "";
    expect(quadros).toContain("opacity: 0");
    expect(quadros).not.toContain("transform");
  });
});
