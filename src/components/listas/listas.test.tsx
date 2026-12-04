import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useEffect, useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { BuscaDaLista } from "./BuscaDaLista";
import { MaisAcoes } from "./MaisAcoes";
import { MenuDaLinha } from "./MenuDaLinha";

/** O menu do Radix abre pelo teclado no jsdom (o clique depende de pointer events). */
function abrir(gatilho: HTMLElement) {
  fireEvent.keyDown(gatilho, { key: "Enter" });
}

describe("MenuDaLinha", () => {
  it("é o '...' com o nome da linha e abre os itens", () => {
    const editar = vi.fn();
    render(
      <MenuDaLinha rotulo="Ações para Ana Souza" testId="linha-acoes">
        <DropdownMenuItem onSelect={editar}>Editar</DropdownMenuItem>
      </MenuDaLinha>,
    );
    const gatilho = screen.getByRole("button", { name: "Ações para Ana Souza" });
    expect(gatilho).toHaveAttribute("data-testid", "linha-acoes");
    abrir(gatilho);
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar" }));
    expect(editar).toHaveBeenCalledTimes(1);
  });

  /**
   * Uma linha cujo item abre uma confirmação embaixo dela, com o foco no botão da
   * confirmação. Com o menu aberto, o foco fica preso nele: a escolha só marca, e a
   * confirmação abre quando o menu fecha (no `aoFecharFoco`).
   */
  function LinhaComConfirmacao({ aoFechar }: { aoFechar?: (evento: Event) => void }) {
    const [aberta, setAberta] = useState(false);
    const escolheu = useRef(false);
    const confirmar = useRef<HTMLButtonElement>(null);
    useEffect(() => {
      if (aberta) confirmar.current?.focus();
    }, [aberta]);
    return (
      <>
        <MenuDaLinha
          rotulo="Ações do Bling"
          aoFecharFoco={(evento) => {
            aoFechar?.(evento);
            if (!escolheu.current) return;
            escolheu.current = false;
            evento.preventDefault();
            setAberta(true);
          }}
        >
          <DropdownMenuItem onSelect={() => { escolheu.current = true; }}>Desconectar</DropdownMenuItem>
          <DropdownMenuItem>Outra coisa</DropdownMenuItem>
        </MenuDaLinha>
        {aberta && <button ref={confirmar}>Confirmar</button>}
      </>
    );
  }

  /** O menu devolve o foco num `setTimeout`, depois de fechar. */
  const esperarOFoco = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

  it("refDoBotao recebe o '...'", () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <MenuDaLinha rotulo="Ações do Bling" refDoBotao={ref}>
        <DropdownMenuItem>Desconectar</DropdownMenuItem>
      </MenuDaLinha>,
    );
    expect(ref.current).toBe(screen.getByRole("button", { name: "Ações do Bling" }));
  });

  it("sem aoFecharFoco, o foco volta ao '...' quando o menu fecha", async () => {
    render(
      <MenuDaLinha rotulo="Ações do Bling">
        <DropdownMenuItem>Desconectar</DropdownMenuItem>
      </MenuDaLinha>,
    );
    const gatilho = screen.getByRole("button", { name: "Ações do Bling" });
    gatilho.focus();
    abrir(gatilho);
    fireEvent.click(screen.getByRole("menuitem", { name: "Desconectar" }));
    await esperarOFoco();
    expect(document.activeElement).toBe(gatilho);
  });

  it("aoFecharFoco com preventDefault deixa o foco no que a escolha abriu", async () => {
    const aoFechar = vi.fn();
    render(<LinhaComConfirmacao aoFechar={aoFechar} />);
    const gatilho = screen.getByRole("button", { name: "Ações do Bling" });
    gatilho.focus();
    abrir(gatilho);
    fireEvent.click(screen.getByRole("menuitem", { name: "Desconectar" }));
    await esperarOFoco();
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Confirmar" }));
  });

  it("a outra escolha não abre nada, e o foco volta ao '...'", async () => {
    render(<LinhaComConfirmacao />);
    const gatilho = screen.getByRole("button", { name: "Ações do Bling" });
    gatilho.focus();
    abrir(gatilho);
    fireEvent.click(screen.getByRole("menuitem", { name: "Outra coisa" }));
    await esperarOFoco();
    expect(screen.queryByRole("button", { name: "Confirmar" })).toBeNull();
    expect(document.activeElement).toBe(gatilho);
  });

  it("o Esc fecha o menu sem abrir nada, e o foco volta ao '...'", async () => {
    render(<LinhaComConfirmacao />);
    const gatilho = screen.getByRole("button", { name: "Ações do Bling" });
    gatilho.focus();
    abrir(gatilho);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await esperarOFoco();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirmar" })).toBeNull();
    expect(document.activeElement).toBe(gatilho);
  });
});

describe("MaisAcoes", () => {
  it("é o botão 'Mais ações' do cabeçalho e abre os itens", () => {
    render(
      <MaisAcoes testId="tela-mais">
        <DropdownMenuItem>Importar</DropdownMenuItem>
      </MaisAcoes>,
    );
    const gatilho = screen.getByRole("button", { name: "Mais ações" });
    expect(gatilho).toHaveAttribute("data-testid", "tela-mais");
    abrir(gatilho);
    expect(screen.getByRole("menuitem", { name: "Importar" })).toBeInTheDocument();
  });

  it("o nome pode dizer de quê são as ações (o topo de uma conversa)", () => {
    render(
      <MaisAcoes rotulo="Mais ações da conversa">
        <DropdownMenuItem>Transferir</DropdownMenuItem>
      </MaisAcoes>,
    );
    expect(screen.getByRole("button", { name: "Mais ações da conversa" })).toBeInTheDocument();
  });

  it("ao lado de botões compactos, fica compacto também (a fila tem uma altura só)", () => {
    render(
      <>
        <MaisAcoes rotulo="Mais ações do negócio" tamanho="compacto">
          <DropdownMenuItem>Editar</DropdownMenuItem>
        </MaisAcoes>
        <MaisAcoes>
          <DropdownMenuItem>Importar</DropdownMenuItem>
        </MaisAcoes>
      </>,
    );
    expect(screen.getByRole("button", { name: "Mais ações do negócio" })).toHaveAttribute("data-tamanho", "compacto");
    expect(screen.getByRole("button", { name: "Mais ações" })).toHaveAttribute("data-tamanho", "padrao");
    // O ícone acompanha: 18 px no compacto, 20 no padrão.
    expect(screen.getByRole("button", { name: "Mais ações do negócio" }).querySelector("svg")).toHaveAttribute("width", "18");
    expect(screen.getByRole("button", { name: "Mais ações" }).querySelector("svg")).toHaveAttribute("width", "20");
  });
});

function Busca({ inicial = "" }: { inicial?: string }) {
  const [valor, setValor] = useState(inicial);
  return (
    <>
      <input aria-label="Outro campo" />
      <BuscaDaLista id="busca" rotulo="Buscar contatos" placeholder="Nome ou e-mail" valor={valor} aoMudar={setValor} testId="busca" />
    </>
  );
}

describe("BuscaDaLista", () => {
  it("o '/' leva à busca de qualquer ponto da tela", () => {
    render(<Busca />);
    fireEvent.keyDown(document.body, { key: "/" });
    expect(screen.getByRole("textbox", { name: "Buscar contatos" })).toHaveFocus();
  });

  it("o '/' não rouba a tecla de quem está escrevendo em outro campo", () => {
    render(<Busca />);
    const outro = screen.getByRole("textbox", { name: "Outro campo" });
    outro.focus();
    fireEvent.keyDown(outro, { key: "/" });
    expect(outro).toHaveFocus();
  });

  it("o '/' não age com janela, confirmação ou menu abertos, nem com Ctrl, Cmd ou Alt", () => {
    render(
      <>
        <Busca />
        <div role="dialog"><button type="button">Na janela</button></div>
        <div role="alertdialog"><button type="button">Excluir</button></div>
        <div role="menu"><button type="button">Item</button></div>
      </>,
    );
    const busca = screen.getByRole("textbox", { name: "Buscar contatos" });
    for (const nome of ["Na janela", "Excluir", "Item"]) {
      const botao = screen.getByRole("button", { name: nome });
      botao.focus();
      fireEvent.keyDown(botao, { key: "/" });
      expect(busca).not.toHaveFocus();
    }
    for (const tecla of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      fireEvent.keyDown(document.body, { key: "/", ...tecla });
      expect(busca).not.toHaveFocus();
    }
  });

  it("o Esc sem texto segue para quem mais ouve (a janela, o painel)", () => {
    render(<Busca />);
    const ouvinte = vi.fn();
    document.addEventListener("keydown", ouvinte);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Buscar contatos" }), { key: "Escape" });
    document.removeEventListener("keydown", ouvinte);
    expect(ouvinte).toHaveBeenCalledTimes(1);
    expect(ouvinte.mock.calls[0][0].defaultPrevented).toBe(false);
  });

  it("o Esc limpa o que foi digitado, e a dica do '/' some enquanto há texto", () => {
    render(<Busca inicial="ana" />);
    const campo = screen.getByRole("textbox", { name: "Buscar contatos" });
    expect(document.querySelector("kbd")).toBeNull();
    fireEvent.keyDown(campo, { key: "Escape" });
    expect(campo).toHaveValue("");
    expect(document.querySelector("kbd")).toHaveTextContent("/");
  });
});
