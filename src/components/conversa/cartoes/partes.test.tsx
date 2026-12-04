import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PassoDoGuia } from "../conteudo";
import { BotoesResposta } from "./BotoesResposta";
import { CartaoErro } from "./CartaoErro";
import { CartaoGanhos } from "./CartaoGanhos";
import { CartaoGuia } from "./CartaoGuia";
import { ConteudoDaConversa } from "./ConteudoDaConversa";
import { ID_ENTRADA_CHAT } from "../estilos";
import { FRASE_NADA_MARCADO, TEMPO_COPIADA_MS } from "./util";

/* As peças novas da jornada de conectar o sistema: o passo a passo por partes,
   o "Ver detalhes" do erro, a resposta discreta e o "nada marcado vale". */

const OMIE: PassoDoGuia[] = [
  { texto: "Entre no Omie com o usuário de administrador. Só ele vê a chave.", abrir: { rotulo: "Abrir o Omie", url: "https://app.omie.com.br/login/" } },
  { texto: "Em “Meus Aplicativos”, toque na engrenagem do cartão da sua empresa.", imagem: { src: "/omie-2.png", alt: "A engrenagem no cartão da empresa" } },
  { texto: "No fim da página, copie a “App Key” e cole aqui embaixo.", campo: { nome: "app_key", rotulo: "App Key" } },
  { texto: "Toque em “exibir”, copie a “App Secret” e cole aqui embaixo.", campo: { nome: "app_secret", rotulo: "App Secret" } },
];

const BLING_3: PassoDoGuia = {
  texto: "Preencha assim. Categoria e descrição: as que você quiser.",
  copiar: [
    { rotulo: "Nome", valor: "Flow CRM" },
    { rotulo: "Link de redirecionamento", valor: "https://x.supabase.co/functions/v1/conexao-oauth" },
  ],
};

const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");

afterEach(() => {
  cleanup();
  if (original) Object.defineProperty(navigator, "clipboard", original);
  else delete (navigator as { clipboard?: unknown }).clipboard;
  delete (document as { execCommand?: unknown }).execCommand;
  vi.useRealTimers();
});

describe("CartaoGuia por partes", () => {
  it("mostra o título, a parte de agora e a lista inteira, com feita, atual e falta", () => {
    render(<CartaoGuia titulo="Onde fica a chave do Omie" passos={OMIE} atual={1} onAcao={vi.fn()} />);
    const cartao = screen.getByRole("region", { name: "Onde fica a chave do Omie" });
    expect(cartao).toHaveAttribute("data-modo", "partes");
    expect(screen.getByTestId("cartao-guia-parte")).toHaveTextContent("Parte 2 de 4");
    const lista = within(cartao).getByRole("list");
    expect(lista.tagName).toBe("OL");
    const itens = within(lista).getAllByRole("listitem");
    expect(itens.map((i) => i.getAttribute("data-situacao"))).toEqual(["feita", "atual", "falta", "falta"]);
    expect(itens[1]).toHaveAttribute("aria-current", "step");
    expect(itens[0]).not.toHaveAttribute("aria-current");
    // A feita tem o check no lugar do número; a de agora e as que faltam, o número.
    expect(itens[0].querySelector("svg")).not.toBeNull();
    expect(itens[1]).toHaveTextContent(/^2/);
    expect(itens[0]).toHaveTextContent("Parte 1, feita: Entre no Omie");
    expect(itens[1]).toHaveTextContent("Parte 2, agora: Em “Meus Aplicativos”");
    expect(itens[2]).toHaveTextContent("Parte 3: No fim da página");
    // Só a de agora mostra a imagem e as ações.
    expect(within(itens[1]).getByRole("img", { name: "A engrenagem no cartão da empresa" })).toBeInTheDocument();
    for (const i of [0, 2, 3]) {
      expect(within(itens[i]).queryByRole("button")).toBeNull();
      expect(within(itens[i]).queryByRole("link")).toBeNull();
    }
    expect(within(itens[1]).getByTestId("cartao-guia-pronto")).toBeInTheDocument();
  });

  it("as partes fechadas ficam numa linha só; a aberta, com o texto inteiro", () => {
    const { container } = render(<CartaoGuia passos={OMIE} atual={1} onAcao={vi.fn()} />);
    const linhas = container.querySelectorAll("li[data-situacao] > p");
    // Fechadas: o `p` de uma linha (a classe com reticências); a aberta não tem `p` direto.
    expect(linhas).toHaveLength(3);
    const aberta = container.querySelector("li[data-situacao='atual']")!;
    expect(aberta.querySelector(":scope > p")).toBeNull();
    expect(within(aberta as HTMLElement).getByText(/toque na engrenagem do cartão da sua empresa\./)).toBeInTheDocument();
  });

  it("com `atual` igual ao total: \"Tudo pronto\", tudo feito e nada aberto", () => {
    render(<CartaoGuia passos={OMIE} atual={4} onAcao={vi.fn()} video />);
    expect(screen.getByTestId("cartao-guia-parte")).toHaveTextContent("Tudo pronto");
    const itens = screen.getAllByTestId("cartao-guia-passo");
    expect(itens.every((i) => i.getAttribute("data-situacao") === "feita")).toBe(true);
    expect(screen.queryByTestId("cartao-guia-pronto")).toBeNull();
    expect(screen.queryByTestId("cartao-guia-nao-achei")).toBeNull();
    // `atual` acima do total conta como tudo feito.
    cleanup();
    render(<CartaoGuia passos={OMIE} atual={9} onAcao={vi.fn()} />);
    expect(screen.getByTestId("cartao-guia-parte")).toHaveTextContent("Tudo pronto");
  });

  it("com `abrir`: um link de verdade em aba nova, que também avisa \"abrir\"; e [Não achei]", () => {
    const onAcao = vi.fn();
    render(<CartaoGuia passos={OMIE} atual={0} onAcao={onAcao} />);
    const abrir = screen.getByTestId("cartao-guia-abrir");
    expect(abrir.tagName).toBe("A");
    expect(abrir).toHaveAttribute("href", "https://app.omie.com.br/login/");
    expect(abrir).toHaveAttribute("target", "_blank");
    expect(abrir).toHaveAttribute("rel", "noopener noreferrer");
    expect(abrir).toHaveAccessibleName("Abrir o Omie");
    expect(abrir).toHaveAttribute("data-tamanho", "grande");
    expect(screen.queryByTestId("cartao-guia-pronto")).toBeNull();
    fireEvent.click(abrir);
    fireEvent.click(screen.getByRole("button", { name: "Não achei" }));
    expect(onAcao.mock.calls).toEqual([["abrir"], ["nao_achei"]]);
  });

  it("com `campo`: nenhum botão de avançar, só [Não achei]", () => {
    const onAcao = vi.fn();
    render(<CartaoGuia passos={OMIE} atual={2} onAcao={onAcao} />);
    const aberta = screen.getAllByTestId("cartao-guia-passo")[2];
    expect(within(aberta).getAllByRole("button").map((b) => b.textContent)).toEqual(["Não achei"]);
    expect(screen.queryByTestId("cartao-guia-pronto")).toBeNull();
    expect(screen.queryByTestId("cartao-guia-abrir")).toBeNull();
    // O cartão não mostra o nome do campo no cofre.
    expect(aberta).not.toHaveTextContent("app_key");
  });

  it("sem `abrir` nem `campo`: [Pronto] principal e [Não achei] em contorno, os dois grandes", () => {
    const onAcao = vi.fn();
    render(<CartaoGuia passos={OMIE} atual={1} onAcao={onAcao} />);
    const pronto = screen.getByTestId("cartao-guia-pronto");
    const naoAchei = screen.getByTestId("cartao-guia-nao-achei");
    expect(pronto).toHaveTextContent("Pronto");
    expect(pronto).toHaveAttribute("data-variante", "principal");
    expect(naoAchei).toHaveAttribute("data-variante", "contorno");
    expect(pronto).toHaveAttribute("data-tamanho", "grande");
    expect(naoAchei).toHaveAttribute("data-tamanho", "grande");
    fireEvent.click(pronto);
    fireEvent.click(naoAchei);
    expect(onAcao.mock.calls).toEqual([["pronto"], ["nao_achei"]]);
  });

  it("`copiar`: cada valor numa linha com o seu [Copiar], que copia e avisa \"Copiado.\"", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<CartaoGuia passos={[BLING_3]} atual={0} onAcao={vi.fn()} />);
    const linhas = screen.getAllByTestId("cartao-guia-valor").map((v) => v.parentElement!.textContent);
    expect(linhas).toEqual(["Nome: Flow CRM", "Link de redirecionamento: https://x.supabase.co/functions/v1/conexao-oauth"]);
    const botoes = screen.getAllByTestId("cartao-guia-copiar");
    expect(botoes.map((b) => b.textContent)).toEqual(["Copiar", "Copiar"]);
    expect(botoes[1]).toHaveAccessibleName("Copiar Link de redirecionamento");
    const status = screen.getByTestId("cartao-guia-copiado");
    expect(status).toHaveAttribute("role", "status");
    expect(status).toHaveAttribute("aria-live", "polite");
    await act(async () => { fireEvent.click(botoes[1]); });
    expect(writeText).toHaveBeenCalledWith("https://x.supabase.co/functions/v1/conexao-oauth");
    expect(status).toHaveTextContent("Copiado.");
    // Copiar de novo troca o nó do aviso: o leitor de tela anuncia de novo.
    const primeiro = within(status).getByText("Copiado.");
    await act(async () => { fireEvent.click(botoes[0]); });
    expect(writeText).toHaveBeenLastCalledWith("Flow CRM");
    expect(within(status).getByText("Copiado.")).not.toBe(primeiro);
    act(() => { vi.advanceTimersByTime(TEMPO_COPIADA_MS); });
    expect(status.textContent).toBe("");
  });

  it("`copiar` sem área de transferência: não quebra, marca o valor e diz como seguir", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    render(<CartaoGuia passos={[BLING_3]} atual={0} onAcao={vi.fn()} />);
    await act(async () => { fireEvent.click(screen.getAllByTestId("cartao-guia-copiar")[0]); });
    expect(screen.getByTestId("cartao-guia-copiado")).toHaveTextContent("Não deu para copiar sozinha. Deixei o texto marcado");
    expect(window.getSelection()?.toString()).toBe("Flow CRM");
  });

  it("`copiar` com a área recusando: tenta o jeito antigo", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("negado")) }, configurable: true });
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    render(<CartaoGuia passos={[BLING_3]} atual={0} onAcao={vi.fn()} />);
    await act(async () => { fireEvent.click(screen.getAllByTestId("cartao-guia-copiar")[0]); });
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(screen.getByTestId("cartao-guia-copiado")).toHaveTextContent("Copiado.");
  });

  it("`video`: [Ver em vídeo] discreto no alto, que avisa \"video\"; sem `video`, não aparece", () => {
    const onAcao = vi.fn();
    const { unmount } = render(<CartaoGuia titulo="Onde fica a chave do Omie" passos={OMIE} atual={1} video onAcao={onAcao} />);
    const video = screen.getByTestId("cartao-guia-video");
    expect(video).toHaveTextContent("Ver em vídeo");
    expect(video).toHaveAttribute("data-variante", "discreto");
    // No alto: antes da lista das partes.
    expect(video.compareDocumentPosition(screen.getByRole("list")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(video);
    expect(onAcao).toHaveBeenCalledWith("video");
    unmount();
    render(<CartaoGuia passos={OMIE} atual={1} onAcao={onAcao} />);
    expect(screen.queryByTestId("cartao-guia-video")).toBeNull();
  });

  it("travado: só para ver (sem ações nem vídeo); o Copiar fica", () => {
    const onAcao = vi.fn();
    render(<CartaoGuia passos={[OMIE[0], BLING_3]} atual={0} video onAcao={onAcao} travado />);
    expect(screen.queryByTestId("cartao-guia-abrir")).toBeNull();
    expect(screen.queryByTestId("cartao-guia-nao-achei")).toBeNull();
    expect(screen.queryByTestId("cartao-guia-video")).toBeNull();
    cleanup();
    render(<CartaoGuia passos={[BLING_3]} atual={0} onAcao={onAcao} travado />);
    expect(screen.queryByTestId("cartao-guia-pronto")).toBeNull();
    expect(screen.getAllByTestId("cartao-guia-copiar")).toHaveLength(2);
  });

  it("focar: o foco vai para a ação principal da parte; na parte do campo, fica com o campo", () => {
    render(<CartaoGuia passos={OMIE} atual={0} onAcao={vi.fn()} focar />);
    expect(document.activeElement).toBe(screen.getByTestId("cartao-guia-abrir"));
    cleanup();
    render(<CartaoGuia passos={OMIE} atual={1} onAcao={vi.fn()} focar />);
    expect(document.activeElement).toBe(screen.getByTestId("cartao-guia-pronto"));
    cleanup();
    render(<CartaoGuia passos={OMIE} atual={2} onAcao={vi.fn()} focar />);
    expect(document.activeElement).toBe(document.body);
    cleanup();
    render(<CartaoGuia passos={OMIE} atual={1} onAcao={vi.fn()} focar travado />);
    expect(document.activeElement).toBe(document.body);
  });

  it("troca de parte: o foco que estava no cartão ou solto vai para a parte nova; na do campo, para o campo da conversa", () => {
    const entrada = document.createElement("input");
    entrada.id = ID_ENTRADA_CHAT;
    document.body.appendChild(entrada);
    try {
      const ui = (atual: number) => <CartaoGuia passos={OMIE} atual={atual} onAcao={vi.fn()} />;
      // Ao montar sem `focar`, nada muda.
      const { rerender } = render(ui(0));
      expect(document.activeElement).toBe(document.body);
      // Foco no cartão (o link de abrir): segue para o [Pronto] da parte nova.
      screen.getByTestId("cartao-guia-abrir").focus();
      rerender(ui(1));
      expect(document.activeElement).toBe(screen.getByTestId("cartao-guia-pronto"));
      // O [Pronto] tocado some com a parte (o foco fica solto): vai para o campo da conversa.
      rerender(ui(2));
      expect(document.activeElement).toBe(entrada);
      // Solto no body também segue a parte nova.
      entrada.blur();
      rerender(ui(1));
      expect(document.activeElement).toBe(screen.getByTestId("cartao-guia-pronto"));
      // Foco fora do cartão (o campo, outro lugar) fica onde está.
      const fora = document.createElement("button");
      document.body.appendChild(fora);
      fora.focus();
      rerender(ui(0));
      expect(document.activeElement).toBe(fora);
      fora.remove();
    } finally {
      entrada.remove();
    }
  });

  it("troca de parte travado não mexe no foco; tudo feito também não", () => {
    const entrada = document.createElement("input");
    entrada.id = ID_ENTRADA_CHAT;
    document.body.appendChild(entrada);
    try {
      const { rerender } = render(<CartaoGuia passos={OMIE} atual={0} onAcao={vi.fn()} travado />);
      rerender(<CartaoGuia passos={OMIE} atual={2} onAcao={vi.fn()} travado />);
      expect(document.activeElement).toBe(document.body);
      rerender(<CartaoGuia passos={OMIE} atual={4} onAcao={vi.fn()} />);
      expect(document.activeElement).toBe(document.body);
    } finally {
      entrada.remove();
    }
  });

  it("\"Parte X de N\" fica numa região viva, para a troca ser anunciada", () => {
    const { rerender } = render(<CartaoGuia passos={OMIE} atual={0} onAcao={vi.fn()} />);
    const parte = screen.getByTestId("cartao-guia-parte");
    expect(parte).toHaveAttribute("role", "status");
    expect(parte).toHaveAttribute("aria-live", "polite");
    rerender(<CartaoGuia passos={OMIE} atual={1} onAcao={vi.fn()} />);
    // A mesma região, com o texto novo.
    expect(screen.getByRole("status")).toBe(parte);
    expect(parte).toHaveTextContent("Parte 2 de 4");
  });

  it("o link de abrir também conta o clique do meio (e o abrir em nova aba)", () => {
    const onAcao = vi.fn();
    render(<CartaoGuia passos={OMIE} atual={0} onAcao={onAcao} />);
    fireEvent(screen.getByTestId("cartao-guia-abrir"), new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
    expect(onAcao).toHaveBeenCalledWith("abrir");
  });

  it("os rótulos do cartão não têm travessão", () => {
    const { container } = render(<CartaoGuia titulo="Como criar o aplicativo no Bling" passos={[BLING_3, OMIE[1]]} atual={0} video onAcao={vi.fn()} />);
    expect(container.textContent).not.toMatch(/[—–]/);
  });
});

describe("CartaoGuia sem `atual` (o modo antigo)", () => {
  const PASSOS: PassoDoGuia[] = [
    { texto: "Entre no Bling com o seu usuário." },
    { texto: "Abra Preferências.", imagem: { src: "/x.png", alt: "Menu" }, abrir: { rotulo: "Abrir o Bling", url: "https://bling.com.br" }, copiar: [{ rotulo: "Nome", valor: "Flow CRM" }] },
  ];

  it("não muda de jeito nenhum, travado ou não, com vídeo, ação ou foco", () => {
    const base = render(<CartaoGuia titulo="Como criar a chave" passos={PASSOS} />);
    const html = base.container.innerHTML;
    base.unmount();
    for (const extra of [{ travado: true }, { travado: false }, { video: true, onAcao: vi.fn(), focar: true }]) {
      const { container, unmount } = render(<CartaoGuia titulo="Como criar a chave" passos={PASSOS} {...extra} />);
      expect(container.innerHTML).toBe(html);
      unmount();
    }
    // A lista simples: sem botões, sem link, sem contador de partes.
    render(<CartaoGuia titulo="Como criar a chave" passos={PASSOS} travado={false} video onAcao={vi.fn()} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByTestId("cartao-guia-parte")).toBeNull();
    expect(screen.getByTestId("cartao-guia")).not.toHaveAttribute("data-modo");
  });

  it("pela conversa, sem a ação do guia, continua igual", () => {
    const a = render(<CartaoGuia titulo="Como criar a chave" passos={PASSOS} />);
    const html = a.container.innerHTML;
    a.unmount();
    const { container } = render(<ConteudoDaConversa conteudo={{ tipo: "guia", titulo: "Como criar a chave", passos: PASSOS }} travado />);
    expect(container.innerHTML).toBe(html);
  });
});

describe("ConteudoDaConversa com o guia por partes", () => {
  it("liga os toques à ação `guia`; sem ela, o cartão fica só para ver", () => {
    const guia = vi.fn();
    const { unmount } = render(<ConteudoDaConversa conteudo={{ tipo: "guia", titulo: "Onde fica a chave do Omie", passos: OMIE, atual: 1, video: true }} acoes={{ guia }} />);
    fireEvent.click(screen.getByTestId("cartao-guia-pronto"));
    fireEvent.click(screen.getByTestId("cartao-guia-video"));
    expect(guia.mock.calls).toEqual([["pronto"], ["video"]]);
    unmount();
    render(<ConteudoDaConversa conteudo={{ tipo: "guia", passos: OMIE, atual: 1, video: true }} />);
    expect(screen.getByTestId("cartao-guia-parte")).toHaveTextContent("Parte 2 de 4");
    expect(screen.queryByTestId("cartao-guia-pronto")).toBeNull();
    expect(screen.queryByTestId("cartao-guia-video")).toBeNull();
  });

  it("travado pela conversa: sem ações", () => {
    render(<ConteudoDaConversa conteudo={{ tipo: "guia", passos: OMIE, atual: 1 }} acoes={{ guia: vi.fn() }} travado />);
    expect(screen.queryByTestId("cartao-guia-pronto")).toBeNull();
  });
});

describe("CartaoErro com `detalhe`", () => {
  const DETALHE = "O sistema respondeu 401 em app.omie.com.br, às 14:32.";

  it("\"Ver detalhes\" abre e fecha o lado técnico, recolhido no começo", () => {
    render(<CartaoErro mensagem="O Omie não aceitou a chave." onAcao={vi.fn()} onAjuda={vi.fn()} detalhe={DETALHE} />);
    const botao = screen.getByTestId("cartao-erro-detalhes");
    const detalhe = screen.getByTestId("cartao-erro-detalhe");
    expect(botao).toHaveTextContent("Ver detalhes");
    expect(botao).toHaveAttribute("aria-expanded", "false");
    expect(botao).toHaveAttribute("aria-controls", detalhe.id);
    expect(botao).toHaveAttribute("data-variante", "discreto");
    expect(detalhe).not.toBeVisible();
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-expanded", "true");
    expect(detalhe).toBeVisible();
    expect(detalhe).toHaveTextContent(DETALHE);
    fireEvent.click(botao);
    expect(detalhe).not.toBeVisible();
  });

  it("depois das ações, sem roubar o foco do botão principal", () => {
    render(<CartaoErro mensagem="Não deu." onAcao={vi.fn()} detalhe={DETALHE} focar />);
    expect(document.activeElement).toBe(screen.getByTestId("cartao-erro-acao"));
    const botoes = screen.getAllByRole("button").map((b) => b.textContent);
    expect(botoes).toEqual(["Tentar de novo", "Ver detalhes"]);
  });

  it("travado, ainda dá para ver o detalhe (não mexe na conversa)", () => {
    render(<CartaoErro mensagem="Não deu." onAcao={vi.fn()} detalhe={DETALHE} travado />);
    fireEvent.click(screen.getByTestId("cartao-erro-detalhes"));
    expect(screen.getByTestId("cartao-erro-detalhe")).toBeVisible();
  });

  it("sem `detalhe`, nada muda; pela conversa, o `detalhe` chega ao cartão", () => {
    const { unmount } = render(<CartaoErro mensagem="Não deu." onAcao={vi.fn()} />);
    expect(screen.queryByTestId("cartao-erro-detalhes")).toBeNull();
    expect(screen.queryByTestId("cartao-erro-detalhe")).toBeNull();
    unmount();
    render(<ConteudoDaConversa conteudo={{ tipo: "erro", mensagem: "Não deu.", detalhe: DETALHE }} acoes={{ tentarDeNovo: vi.fn() }} />);
    fireEvent.click(screen.getByTestId("cartao-erro-detalhes"));
    expect(screen.getByTestId("cartao-erro-detalhe")).toHaveTextContent(DETALHE);
  });
});

describe("BotoesResposta com `discreto` e `maximo`", () => {
  it("a discreta vira botão de texto, sempre depois das outras, e não conta no máximo", () => {
    const onEscolher = vi.fn();
    render(
      <BotoesResposta
        opcoes={[
          { valor: "depois", rotulo: "Fazer depois", discreto: true },
          { valor: "tenho", rotulo: "Já tenho" },
          { valor: "ajuda", rotulo: "Me ajuda a encontrar" },
          { valor: "terceira", rotulo: "Terceira" },
        ]}
        maximo={2}
        onEscolher={onEscolher}
      />,
    );
    const botoes = within(screen.getByRole("group")).getAllByRole("button");
    expect(botoes.map((b) => b.textContent)).toEqual(["Já tenho", "Me ajuda a encontrar", "Fazer depois"]);
    expect(botoes[2]).toHaveAttribute("data-variante", "discreto");
    expect(botoes[0]).toHaveAttribute("data-variante", "contorno");
    fireEvent.click(botoes[2]);
    expect(onEscolher).toHaveBeenCalledWith("depois");
  });

  it("`maximo` aceita até 5", () => {
    const opcoes = Array.from({ length: 7 }, (_, i) => ({ valor: `o${i}`, rotulo: `Opção ${i}` }));
    const { unmount } = render(<BotoesResposta opcoes={opcoes} maximo={5} onEscolher={vi.fn()} />);
    expect(screen.getAllByRole("button")).toHaveLength(5);
    unmount();
    render(<BotoesResposta opcoes={opcoes} maximo={9} onEscolher={vi.fn()} />);
    expect(screen.getAllByRole("button")).toHaveLength(5);
  });

  it("o foco vai para a primeira que não é discreta, e a discreta escolhida fica navy com o check", () => {
    const opcoes = [{ valor: "depois", rotulo: "Fazer depois", discreto: true }, { valor: "tenho", rotulo: "Já tenho" }];
    const { unmount } = render(<BotoesResposta opcoes={opcoes} onEscolher={vi.fn()} focar />);
    expect(document.activeElement).toBe(screen.getByTestId("botoes-resposta-tenho"));
    unmount();
    render(<BotoesResposta opcoes={opcoes} onEscolher={vi.fn()} escolhido="depois" travado />);
    const depois = screen.getByTestId("botoes-resposta-depois");
    expect(depois).toHaveAttribute("data-variante", "principal");
    expect(depois).toHaveAttribute("aria-pressed", "true");
    expect(depois.querySelector("svg")).not.toBeNull();
    expect(screen.getByTestId("botoes-resposta-tenho")).toHaveAttribute("data-variante", "contorno");
  });

  it("travado sem escolha (respondido de outro jeito), o discreto fica apagado como os outros", () => {
    // O jsdom não aplica o CSS: a regra é lida como texto (sem os comentários).
    const css = readFileSync(resolve(__dirname, "Cartoes.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const seletor = '.respostas .acao[data-variante="discreto"]:not(.escolhida)[data-tamanho]:disabled';
    const i = css.indexOf(seletor);
    expect(i).toBeGreaterThan(-1);
    const corpo = css.slice(css.indexOf("{", i), css.indexOf("}", i));
    expect(corpo).toMatch(/background: transparent;/);
    expect(corpo).toMatch(/color: var\(--via-tinta-3\);/);
    // E o cartão travado sem escolha deixa o discreto desligado (o `:disabled` da regra).
    render(<BotoesResposta opcoes={[{ valor: "tenho", rotulo: "Já tenho" }, { valor: "depois", rotulo: "Fazer depois", discreto: true }]} onEscolher={vi.fn()} travado />);
    expect(screen.getByTestId("botoes-resposta-depois")).toBeDisabled();
    expect(screen.getByTestId("botoes-resposta-depois")).toHaveAttribute("data-variante", "discreto");
  });

  it("respondida outra, a discreta continua de texto", () => {
    render(<BotoesResposta opcoes={[{ valor: "tenho", rotulo: "Já tenho" }, { valor: "depois", rotulo: "Fazer depois", discreto: true }]} onEscolher={vi.fn()} escolhido="tenho" travado />);
    expect(screen.getByTestId("botoes-resposta-depois")).toHaveAttribute("data-variante", "discreto");
  });
});

describe("CartaoGanhos com `permiteNada`", () => {
  const FAZER = [{ acao: "lancar_venda", titulo: "Lançar a venda no Omie", marcado: false }];

  it("com tudo desmarcado, o botão fica ligado e a frase não aparece", () => {
    const onConfirmar = vi.fn();
    render(<CartaoGanhos sistema="Omie" ver={[]} fazer={FAZER} naoLibera={[]} onConfirmar={onConfirmar} permiteNada />);
    const botao = screen.getByTestId("cartao-ganhos-confirmar");
    expect(botao).toBeEnabled();
    expect(screen.getByTestId("cartao-ganhos-nada").textContent).toBe("");
    expect(screen.queryByText(FRASE_NADA_MARCADO)).toBeNull();
    fireEvent.click(botao);
    expect(onConfirmar).toHaveBeenCalledWith({ ver: [], fazer: [] });
  });

  it("sem ele, igual a hoje: desligado e com a frase", () => {
    render(<CartaoGanhos sistema="Omie" ver={[]} fazer={FAZER} naoLibera={[]} onConfirmar={vi.fn()} />);
    expect(screen.getByTestId("cartao-ganhos-confirmar")).toBeDisabled();
    expect(screen.getByTestId("cartao-ganhos-nada")).toHaveTextContent(FRASE_NADA_MARCADO);
  });

  it("pela conversa, o `permiteNada` chega ao cartão", () => {
    render(<ConteudoDaConversa conteudo={{ tipo: "ganhos", sistema: "Omie", ver: [], fazer: FAZER, naoLibera: [], permiteNada: true }} acoes={{ confirmarGanhos: vi.fn() }} />);
    expect(screen.getByTestId("cartao-ganhos-confirmar")).toBeEnabled();
  });
});
