import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AvatarAssistente } from "./AvatarAssistente";
import { CabecalhoConversa } from "./CabecalhoConversa";
import { Compositor, type PerguntaDoCompositor } from "./Compositor";
import { ID_AVATAR_CHAT, s } from "./estilos";
import { PainelSaber, type ItemDoPainel } from "./PainelSaber";

// O jsdom não aplica o CSS: as regras são lidas como texto (sem os comentários).
const css = readFileSync(resolve(__dirname, "Conversa.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** O corpo da 1ª regra com este seletor exato (a partir de `desde`). */
function regra(seletor: string, desde = 0): string {
  const i = css.indexOf(`${seletor} {`, desde);
  if (i < 0) throw new Error(`sem a regra ${seletor}`);
  return css.slice(i, css.indexOf("}", i));
}

const pergunta = (extra: Partial<PerguntaDoCompositor> = {}): PerguntaDoCompositor => ({
  turnoId: "chave",
  obrigatorio: true,
  max: 500,
  valorInicial: "",
  ...extra,
});

describe("AvatarAssistente", () => {
  it("cada rosto leva o testid do lugar; sem testid, é o de sempre", () => {
    render(
      <>
        <AvatarAssistente testId="canto-rosto" />
        <AvatarAssistente />
      </>,
    );
    expect(screen.getByTestId("canto-rosto")).toBeInTheDocument();
    expect(screen.getByTestId("conversa-avatar")).toBeInTheDocument();
  });

  it("sem a foto, o rosto desenhado entra com o testid do lugar mais -reserva", () => {
    render(<AvatarAssistente testId="canto-rosto" tamanho={52} />);
    fireEvent.error(screen.getByTestId("canto-rosto").querySelector("img")!);
    expect(screen.getByTestId("canto-rosto-reserva")).toBeInTheDocument();
    expect(screen.queryByTestId("conversa-avatar-reserva")).toBeNull();
  });
});

describe("CabecalhoConversa", () => {
  it("sem extra, é o de sempre: a foto no lugar do avatar e o contador à direita", () => {
    const { container } = render(<CabecalhoConversa estado="online" escrevendo={false} contador="Pergunta 2 de 4" />);
    const cab = container.querySelector("header")!;
    expect(cab).not.toHaveAttribute("data-extra");
    expect(cab.querySelector(`#${ID_AVATAR_CHAT}`)).not.toBeNull();
    expect(within(cab).getByTestId("conversa-avatar")).toBeInTheDocument();
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 2 de 4");
    expect(screen.queryByTestId("conversa-cabecalho-extra")).toBeNull();
    // Só três filhos: avatar, nome e estado, contador.
    expect(cab.children).toHaveLength(3);
  });

  it("o rosto está sempre lá, no lugar que o voo mede, e o anel só acende enquanto ela escreve", () => {
    // Também com a faixa extra (a conversa de conectar o sistema): um padrão só, sem símbolo no cabeçalho.
    const { rerender } = render(<CabecalhoConversa estado="trabalhando…" escrevendo contador="" extra={<span>Passo 1 de 3</span>} />);
    const lugar = document.getElementById(ID_AVATAR_CHAT)!;
    expect(within(lugar).getByTestId("conversa-avatar")).toHaveClass("via-conversa-avatar-pulso");
    expect(lugar.querySelector("[data-desenho]")).toBeNull();
    rerender(<CabecalhoConversa estado="online" escrevendo={false} contador="" extra={<span>Passo 1 de 3</span>} />);
    expect(within(lugar).getByTestId("conversa-avatar")).not.toHaveClass("via-conversa-avatar-pulso");
  });

  it("com extra, a faixa entra embaixo, na largura toda; sem contador, o contador não aparece", () => {
    const { container } = render(
      <CabecalhoConversa
        estado="online"
        escrevendo={false}
        contador=""
        extra={
          <>
            <span>Passo 2 de 5</span>
            <button type="button">Precisa de ajuda?</button>
          </>
        }
      />,
    );
    const cab = container.querySelector("header")!;
    expect(cab).toHaveAttribute("data-extra");
    const faixa = screen.getByTestId("conversa-cabecalho-extra");
    expect(faixa).toHaveClass(s.cabExtra);
    expect(faixa).toHaveTextContent("Passo 2 de 5");
    expect(within(faixa).getByRole("button", { name: "Precisa de ajuda?" })).toBeInTheDocument();
    expect(screen.queryByTestId("conversa-contador")).toBeNull();
  });

  it("com extra e contador, os dois aparecem", () => {
    render(<CabecalhoConversa estado="online" escrevendo={false} contador="Passo 2 de 5" extra={<span>ajuda</span>} />);
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Passo 2 de 5");
    expect(screen.getByTestId("conversa-cabecalho-extra")).toHaveTextContent("ajuda");
  });
});

describe("Compositor", () => {
  it("campo secreto: mascarado e com autocomplete new-password (o navegador não oferece salvar a senha)", () => {
    render(<Compositor pergunta={pergunta({ secreto: true })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    const campo = screen.getByTestId("campo-chave");
    expect(campo).toHaveAttribute("type", "password");
    expect(campo).toHaveAttribute("autocomplete", "new-password");
  });

  it("campo comum continua com autocomplete off", () => {
    render(<Compositor pergunta={pergunta()} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    const campo = screen.getByTestId("campo-chave");
    expect(campo).toHaveAttribute("type", "text");
    expect(campo).toHaveAttribute("autocomplete", "off");
  });
});

describe("Compositor com `esconderChave`", () => {
  // Chave de mentira, com cara de chave (letras e números, 24 caracteres).
  const CHAVE = "a1B2c3D4e5F6g7H8i9J0k1L2";
  const digitar = (campo: HTMLElement, valor: string) => fireEvent.change(campo, { target: { value: valor } });

  it("palavras ficam à vista; a chave colada vira pontos pelo CSS, sem virar senha (o navegador não oferece salvar)", () => {
    render(<Compositor pergunta={pergunta({ esconderChave: true })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    const campo = screen.getByTestId("campo-chave");
    digitar(campo, "o que é isso?");
    expect(campo).toHaveAttribute("type", "text");
    expect(campo).not.toHaveAttribute("data-escondido");
    digitar(campo, `a chave é ${CHAVE}`);
    // Nunca "password": é ele que faz o navegador perguntar "Salvar senha?".
    expect(campo).toHaveAttribute("type", "text");
    expect(campo).toHaveAttribute("data-escondido");
    // Apagou a chave: volta a mostrar.
    digitar(campo, "Omie");
    expect(campo).not.toHaveAttribute("data-escondido");
  });

  it("o campo da chave nunca tem corretor, maiúscula automática nem sugestões", () => {
    render(<Compositor pergunta={pergunta({ esconderChave: true })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    const campo = screen.getByTestId("campo-chave");
    for (const valor of ["Omie", CHAVE]) {
      digitar(campo, valor);
      expect(campo).toHaveAttribute("autocomplete", "off");
      expect(campo).toHaveAttribute("autocorrect", "off");
      expect(campo).toHaveAttribute("autocapitalize", "off");
      expect(campo).toHaveAttribute("spellcheck", "false");
    }
  });

  it("escondido, o CSS troca as letras por pontos (-webkit-text-security)", () => {
    expect(regra(".entrada[data-escondido]")).toMatch(/-webkit-text-security: disc;/);
  });

  it("\"campo-da-chave\" também esconde o bloco curto que não é palavra; `true` não", () => {
    const { unmount } = render(<Compositor pergunta={pergunta({ esconderChave: "campo-da-chave" })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    digitar(screen.getByTestId("campo-chave"), "xY7#kq2!");
    expect(screen.getByTestId("campo-chave")).toHaveAttribute("data-escondido");
    digitar(screen.getByTestId("campo-chave"), "Omie");
    expect(screen.getByTestId("campo-chave")).not.toHaveAttribute("data-escondido");
    unmount();
    render(<Compositor pergunta={pergunta({ esconderChave: true })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    digitar(screen.getByTestId("campo-chave"), "xY7#kq2!");
    expect(screen.getByTestId("campo-chave")).not.toHaveAttribute("data-escondido");
  });

  it("o que foi escrito vai inteiro para quem chama, escondido ou não", () => {
    const onEnviar = vi.fn();
    render(<Compositor pergunta={pergunta({ esconderChave: true })} travadoComo="" focar={false} ocupado={false} onEnviar={onEnviar} />);
    digitar(screen.getByTestId("campo-chave"), CHAVE);
    fireEvent.click(screen.getByTestId("conversa-enviar"));
    expect(onEnviar).toHaveBeenCalledWith(CHAVE);
  });

  it("na pergunta de várias linhas, é ignorado (a caixa de texto não mascara)", () => {
    render(<Compositor pergunta={pergunta({ esconderChave: true, multilinha: true })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    const campo = screen.getByTestId("campo-chave");
    digitar(campo, CHAVE);
    expect(campo.tagName).toBe("TEXTAREA");
    expect(campo).toHaveAttribute("autocomplete", "off");
    expect(campo).not.toHaveAttribute("data-escondido");
  });

  it("sem `esconderChave`, a chave fica como hoje (à vista)", () => {
    render(<Compositor pergunta={pergunta()} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    digitar(screen.getByTestId("campo-chave"), CHAVE);
    expect(screen.getByTestId("campo-chave")).toHaveAttribute("type", "text");
    expect(screen.getByTestId("campo-chave")).not.toHaveAttribute("data-escondido");
    expect(screen.getByTestId("campo-chave")).not.toHaveAttribute("autocorrect");
  });

  it("o `secreto` (o campo do erro, o onboarding) continua senha de verdade", () => {
    render(<Compositor pergunta={pergunta({ secreto: true, esconderChave: "campo-da-chave" })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    expect(screen.getByTestId("campo-chave")).toHaveAttribute("type", "password");
    expect(screen.getByTestId("campo-chave")).toHaveAttribute("autocomplete", "new-password");
  });
});

describe("Compositor com `ajuda`", () => {
  it("uma linha embaixo do campo; \"Ver detalhes\" mostra o detalhe recolhido", () => {
    render(
      <Compositor
        pergunta={pergunta({ ajuda: { texto: "Fica guardada com segurança e só vai para o Omie.", detalhe: "app.omie.com.br" } })}
        travadoComo=""
        focar={false}
        ocupado={false}
        onEnviar={vi.fn()}
      />,
    );
    const ajuda = screen.getByTestId("conversa-campo-ajuda");
    expect(ajuda).toHaveTextContent("Fica guardada com segurança e só vai para o Omie.");
    // Embaixo do campo.
    expect(screen.getByTestId("conversa-campo").compareDocumentPosition(ajuda) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const botao = screen.getByTestId("conversa-campo-detalhes");
    const detalhe = screen.getByTestId("conversa-campo-detalhe");
    expect(botao).toHaveTextContent("Ver detalhes");
    expect(botao.tagName).toBe("BUTTON");
    expect(botao).toHaveAttribute("aria-expanded", "false");
    expect(botao).toHaveAttribute("aria-controls", detalhe.id);
    expect(detalhe).not.toBeVisible();
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-expanded", "true");
    expect(detalhe).toBeVisible();
    expect(detalhe).toHaveTextContent("app.omie.com.br");
  });

  it("o campo é descrito pela linha de ajuda (o leitor de tela lê junto)", () => {
    const { unmount } = render(<Compositor pergunta={pergunta({ ajuda: { texto: "Fica guardada com segurança.", detalhe: "app.omie.com.br" } })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    expect(screen.getByTestId("campo-chave")).toHaveAccessibleDescription("Fica guardada com segurança.");
    unmount();
    render(<Compositor pergunta={pergunta({ multilinha: true, ajuda: { texto: "Fica guardada com segurança." } })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    expect(screen.getByTestId("campo-chave").tagName).toBe("TEXTAREA");
    expect(screen.getByTestId("campo-chave")).toHaveAccessibleDescription("Fica guardada com segurança.");
  });

  it("sem `ajuda`, o campo não aponta para descrição nenhuma", () => {
    render(<Compositor pergunta={pergunta()} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    expect(screen.getByTestId("campo-chave")).not.toHaveAttribute("aria-describedby");
  });

  it("\"Ver detalhes\" tem alvo de toque de 44 px", () => {
    expect(regra(".ajudaBotao")).toMatch(/min-height: 44px;/);
  });

  it("no celular, o exemplo do campo da leitura ampla fica em 16 px (em 18 px ele é cortado em 390)", () => {
    const celular = css.indexOf("@media (max-width: 599px)", css.indexOf('.pagina[data-leitura="ampla"]'));
    expect(celular).toBeGreaterThan(-1);
    expect(regra('.pagina[data-leitura="ampla"] .entrada::placeholder', celular)).toMatch(/font-size: 1rem;/);
  });

  it("sem `detalhe`, só a linha; sem `ajuda`, nada embaixo", () => {
    const { unmount } = render(<Compositor pergunta={pergunta({ ajuda: { texto: "Fica guardada com segurança." } })} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    expect(screen.getByTestId("conversa-campo-ajuda")).toHaveTextContent("Fica guardada com segurança.");
    expect(screen.queryByTestId("conversa-campo-detalhes")).toBeNull();
    expect(screen.queryByTestId("conversa-campo-detalhe")).toBeNull();
    unmount();
    const { container } = render(<Compositor pergunta={pergunta()} travadoComo="" focar={false} ocupado={false} onEnviar={vi.fn()} />);
    expect(screen.queryByTestId("conversa-campo-ajuda")).toBeNull();
    // Só a pílula do campo (o onboarding usa assim).
    expect(container.children).toHaveLength(1);
  });
});

describe("PainelSaber com `acao`", () => {
  const itens = (acao?: ItemDoPainel["acao"]): ItemDoPainel[] => [
    { chave: "sistema", rotulo: "Sistema · Omie", situacao: "feito", estado: "Aprendido", acao },
    { chave: "acesso", rotulo: "Acesso", situacao: "atual", estado: "Agora" },
  ];

  it("mostra o botão pequeno na linha, que chama a ação e é alcançável pelo teclado", () => {
    const onClick = vi.fn();
    render(<PainelSaber itens={itens({ rotulo: "Trocar", onClick })} feitos={1} total={3} ultimo="" />);
    const linha = screen.getByTestId("conversa-painel-sistema");
    const botao = within(linha).getByRole("button", { name: "Trocar" });
    expect(botao).toHaveAttribute("data-testid", "conversa-painel-sistema-acao");
    expect(botao).toHaveAttribute("type", "button");
    expect(botao).toHaveClass(s.saberAcao);
    botao.focus();
    expect(document.activeElement).toBe(botao);
    fireEvent.click(botao);
    expect(onClick).toHaveBeenCalledTimes(1);
    // A outra linha não tem ação.
    expect(within(screen.getByTestId("conversa-painel-acesso")).queryByRole("button")).toBeNull();
  });

  it("com `descricao`, ela é o nome do botão para o leitor de tela; sem ela, o rótulo", () => {
    const { unmount } = render(<PainelSaber itens={itens({ rotulo: "Trocar", onClick: vi.fn(), descricao: "Trocar o sistema" })} feitos={1} total={3} ultimo="" />);
    const botao = screen.getByTestId("conversa-painel-sistema-acao");
    expect(botao).toHaveAccessibleName("Trocar o sistema");
    expect(botao).toHaveTextContent("Trocar");
    unmount();
    render(<PainelSaber itens={itens({ rotulo: "Trocar", onClick: vi.fn() })} feitos={1} total={3} ultimo="" />);
    expect(screen.getByTestId("conversa-painel-sistema-acao")).not.toHaveAttribute("aria-label");
  });

  it("o botão da linha tem alvo de toque de 44 px", () => {
    expect(regra(".saberAcao")).toMatch(/min-height: 44px;/);
  });

  it("com `testid` próprio, usa ele; sem `acao`, a linha fica como antes", () => {
    const { unmount } = render(<PainelSaber itens={itens({ rotulo: "Trocar", onClick: vi.fn(), testid: "trocar-sistema" })} feitos={1} total={3} ultimo="" />);
    expect(screen.getByTestId("trocar-sistema")).toHaveTextContent("Trocar");
    unmount();
    render(<PainelSaber itens={itens()} feitos={1} total={3} ultimo="" />);
    const linha = screen.getByTestId("conversa-painel-sistema");
    expect(within(linha).queryByRole("button")).toBeNull();
    expect(linha).not.toHaveAttribute("data-acao");
  });
});
