import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OUTRO_SISTEMA, type ConteudoConexao } from "../conteudo";
import { BotoesResposta } from "./BotoesResposta";
import { CartaoArquivo } from "./CartaoArquivo";
import { CartaoConferencia } from "./CartaoConferencia";
import { CartaoErro } from "./CartaoErro";
import { CartaoGanhos } from "./CartaoGanhos";
import { CartaoGuia } from "./CartaoGuia";
import { CartaoMensagem } from "./CartaoMensagem";
import { CartaoSistemas } from "./CartaoSistemas";
import { ConteudoDaConversa } from "./ConteudoDaConversa";
import { c } from "./estilos";
import { fraseDeArquivoRecusado, fraseSemNumero, inicialDe, tamanhoLegivel, tipoAceito, TEMPO_COPIADA_MS } from "./util";

const SISTEMAS = [
  { id: "bling", nome: "Bling" },
  { id: "omie", nome: "Omie" },
  { id: "tiny", nome: "Tiny" },
];

const GANHOS = {
  sistema: "Bling",
  ver: [
    { area: "clientes", rotulo: "Seus clientes", dados: "Nome, telefone e cidade de cada cliente.", exemplo: "A atendente já sabe quem está falando.", marcado: true },
    { area: "produtos", rotulo: "Seus produtos e o estoque", dados: "Nome, preço e quanto tem de cada um.", marcado: false },
  ],
  fazer: [
    { acao: "lancar_venda", titulo: "Lançar a venda no Bling quando você fecha um negócio", marcado: true },
    { acao: "cadastrar_cliente", titulo: "Cadastrar no Bling os clientes novos que chegam pelo WhatsApp", marcado: false },
  ],
  naoLibera: [{ titulo: "Notas fiscais", motivo: "O Bling não deixa outro programa emitir nota.", oQueFazer: "Continue emitindo pelo Bling, como hoje." }],
};

describe("CartaoSistemas", () => {
  it("mostra cada sistema com o nome e a inicial, mais Outro sistema, e devolve o id tocado", () => {
    const onEscolher = vi.fn();
    render(<CartaoSistemas sistemas={SISTEMAS} onEscolher={onEscolher} />);
    const grupo = screen.getByRole("group", { name: "Escolha o seu sistema" });
    const botoes = within(grupo).getAllByRole("button");
    expect(botoes.map((b) => b.textContent)).toEqual(["BBling", "OOmie", "TTiny", "Outro sistema"]);
    // A inicial é enfeite: o nome acessível é só o nome.
    expect(screen.getByRole("button", { name: "Bling" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Omie" }));
    fireEvent.click(screen.getByRole("button", { name: "Outro sistema" }));
    expect(onEscolher.mock.calls).toEqual([["omie"], [OUTRO_SISTEMA]]);
  });

  it("marca o escolhido e, travado, não aceita outro toque", () => {
    const onEscolher = vi.fn();
    render(<CartaoSistemas sistemas={SISTEMAS} onEscolher={onEscolher} escolhido="tiny" travado />);
    expect(screen.getByRole("button", { name: "Tiny" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Bling" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Bling" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Bling" }));
    expect(onEscolher).not.toHaveBeenCalled();
  });
});

describe("CartaoGuia", () => {
  it("numera os passos e só mostra imagem quando o passo tem uma", () => {
    render(
      <CartaoGuia
        titulo="Como criar a chave no Bling"
        passos={[
          { texto: "Entre no Bling com o seu usuário." },
          { texto: "Abra Preferências e depois Integrações.", imagem: { src: "/x.png", alt: "Menu Preferências do Bling" } },
        ]}
      />,
    );
    const lista = screen.getByRole("list");
    expect(lista.tagName).toBe("OL");
    const itens = within(lista).getAllByRole("listitem");
    expect(itens).toHaveLength(2);
    expect(itens[0]).toHaveTextContent("Passo 1: Entre no Bling com o seu usuário.");
    expect(within(itens[0]).queryByRole("img")).toBeNull();
    expect(within(itens[1]).getByRole("img", { name: "Menu Preferências do Bling" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Como criar a chave no Bling" })).toBeInTheDocument();
  });
});

describe("CartaoMensagem", () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  afterEach(() => {
    if (original) Object.defineProperty(navigator, "clipboard", original);
    else delete (navigator as { clipboard?: unknown }).clipboard;
    // Limpa aqui (e não no fim do teste): se um expect falhar, nada vaza para o próximo.
    delete (document as { execCommand?: unknown }).execCommand;
    vi.useRealTimers();
  });

  it("copia o texto, mostra Copiada, avisa o leitor de tela e volta depois de um instante", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onCopiar = vi.fn();
    render(<CartaoMensagem texto="Olá, suporte do Bling. Preciso da chave de acesso." onCopiar={onCopiar} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copiar mensagem" })); });
    expect(writeText).toHaveBeenCalledWith("Olá, suporte do Bling. Preciso da chave de acesso.");
    expect(screen.getByRole("button", { name: "Copiada" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Mensagem copiada.");
    expect(onCopiar).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(TEMPO_COPIADA_MS); });
    expect(screen.getByRole("button", { name: "Copiar mensagem" })).toBeInTheDocument();
  });

  it("o link de volta: \"Copiar link\" e o leitor de tela ouve \"Link copiado.\" (aria-live), não \"Mensagem copiada.\"", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    render(
      <ConteudoDaConversa
        conteudo={{ tipo: "mensagem", titulo: "Link de volta", texto: "https://x.supabase.co/functions/v1/conexao-oauth", rotuloCopiar: "Copiar link", avisoCopiado: "Link copiado." }}
        acoes={{}}
      />,
    );
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copiar link" })); });
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent("Link copiado.");
    expect(status).not.toHaveTextContent("Mensagem copiada.");
  });

  it("sem área de transferência, não quebra: deixa o texto marcado e diz como seguir", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    const onCopiar = vi.fn();
    render(<CartaoMensagem texto="Mensagem pronta" onCopiar={onCopiar} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copiar mensagem" })); });
    expect(screen.getByRole("status")).toHaveTextContent("Não deu para copiar sozinha. Deixei o texto marcado");
    expect(window.getSelection()?.toString()).toBe("Mensagem pronta");
    expect(onCopiar).not.toHaveBeenCalled();
  });

  it("se a área de transferência recusar, tenta o jeito antigo antes de desistir", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("negado")) }, configurable: true });
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    render(<CartaoMensagem texto="Mensagem pronta" />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copiar mensagem" })); });
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(screen.getByRole("button", { name: "Copiada" })).toBeInTheDocument();
  });

  it("anuncia a cópia uma vez só: a troca do rótulo do botão fica fora do leitor de tela, e copiar de novo anuncia de novo", async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    render(<CartaoMensagem texto="Mensagem pronta" />);
    const botao = screen.getByTestId("cartao-mensagem-copiar");
    await act(async () => { fireEvent.click(botao); });
    // À vista, o botão diz "Copiada"; esse texto é escondido do leitor (o nome vem do aria-label, que não é anunciado).
    const rotulo = within(botao).getByText("Copiada");
    expect(rotulo.closest("[aria-hidden='true']")).not.toBeNull();
    expect(botao).toHaveAttribute("aria-label", "Copiada");
    // O único texto anunciável que fala da cópia é o do status.
    const anunciaveis = [...document.body.querySelectorAll("*")].filter(
      (n) => [...n.childNodes].some((x) => x.nodeType === 3 && /cop/i.test(x.textContent ?? "")) && !n.closest("[aria-hidden='true']"),
    );
    expect(anunciaveis).toHaveLength(1);
    expect(anunciaveis[0].closest("[role='status']")).not.toBeNull();
    const primeiro = within(screen.getByRole("status")).getByText("Mensagem copiada.");
    await act(async () => { fireEvent.click(botao); });
    const segundo = within(screen.getByRole("status")).getByText("Mensagem copiada.");
    // Nó novo: o leitor de tela anuncia de novo, mesmo com o mesmo texto.
    expect(segundo).not.toBe(primeiro);
    expect(primeiro.isConnected).toBe(false);
  });
});

describe("CartaoArquivo", () => {
  const pdf = (bytes = 1000, nome = "manual-bling.pdf", tipo = "application/pdf") => {
    const f = new File(["x"], nome, { type: tipo });
    Object.defineProperty(f, "size", { value: bytes });
    return f;
  };

  it("o botão grande abre a escolha, e o arquivo aceito volta inteiro", () => {
    const onArquivo = vi.fn();
    render(<CartaoArquivo aceita={[".pdf", ".txt"]} descricao="PDF ou texto, até 2 MB" maxBytes={2 * 1024 * 1024} onArquivo={onArquivo} />);
    const campo = screen.getByTestId("cartao-arquivo-campo") as HTMLInputElement;
    expect(campo).toHaveAttribute("accept", ".pdf,.txt");
    const abrir = vi.spyOn(campo, "click");
    const botao = screen.getByRole("button", { name: "Enviar arquivo" });
    expect(botao).toHaveAccessibleDescription("PDF ou texto, até 2 MB");
    fireEvent.click(botao);
    expect(abrir).toHaveBeenCalled();
    const arquivo = pdf(340 * 1024);
    fireEvent.change(campo, { target: { files: [arquivo] } });
    expect(onArquivo).toHaveBeenCalledWith(arquivo);
    expect(screen.getByTestId("cartao-arquivo-escolhido")).toHaveTextContent("manual-bling.pdf · 340 KB");
  });

  it("recusa outro tipo e arquivo grande demais, dizendo o que fazer", () => {
    const onArquivo = vi.fn();
    render(<CartaoArquivo aceita={[".pdf", ".txt"]} descricao="PDF ou texto, até 2 MB" maxBytes={2 * 1024 * 1024} onArquivo={onArquivo} />);
    const campo = screen.getByTestId("cartao-arquivo-campo");
    fireEvent.change(campo, { target: { files: [pdf(1000, "foto.jpg", "image/jpeg")] } });
    expect(screen.getByTestId("cartao-arquivo-erro")).toHaveTextContent("Não deu para usar esse arquivo. Envie um PDF ou um arquivo de texto de até 2 MB.");
    fireEvent.change(campo, { target: { files: [pdf(5 * 1024 * 1024)] } });
    expect(screen.getByTestId("cartao-arquivo-erro")).toHaveTextContent(
      "Não deu para usar esse arquivo, porque ele tem 5 MB. Envie um PDF ou um arquivo de texto de até 2 MB.",
    );
    expect(onArquivo).not.toHaveBeenCalled();
  });

  it("travado ou lendo, não abre outra escolha", () => {
    const { rerender } = render(<CartaoArquivo aceita={[".pdf"]} descricao="PDF" onArquivo={vi.fn()} travado />);
    expect(screen.getByRole("button", { name: "Enviar arquivo" })).toBeDisabled();
    rerender(<CartaoArquivo aceita={[".pdf"]} descricao="PDF" onArquivo={vi.fn()} ocupado />);
    expect(screen.getByRole("button", { name: "Enviar arquivo" })).toHaveAttribute("aria-busy", "true");
  });
});

describe("CartaoGanhos", () => {
  it("começa como veio, cada toque avisa e o botão entrega a escolha", () => {
    const onMudar = vi.fn();
    const onConfirmar = vi.fn();
    render(<CartaoGanhos {...GANHOS} onMudar={onMudar} onConfirmar={onConfirmar} />);
    const clientes = screen.getByRole("switch", { name: "Liberar Seus clientes" });
    const produtos = screen.getByRole("switch", { name: "Liberar Seus produtos e o estoque" });
    expect(clientes).toHaveAttribute("aria-checked", "true");
    expect(produtos).toHaveAttribute("aria-checked", "false");
    expect(clientes).toHaveTextContent("Liberar");
    const venda = screen.getByRole("checkbox", { name: "Lançar a venda no Bling quando você fecha um negócio" });
    const cadastro = screen.getByRole("checkbox", { name: "Cadastrar no Bling os clientes novos que chegam pelo WhatsApp" });
    expect(venda).toBeChecked();
    expect(cadastro).not.toBeChecked();

    fireEvent.click(produtos);
    expect(produtos).toHaveAttribute("aria-checked", "true");
    expect(onMudar).toHaveBeenLastCalledWith({ ver: ["clientes", "produtos"], fazer: ["lancar_venda"] });
    fireEvent.click(venda);
    fireEvent.click(cadastro);
    expect(onMudar).toHaveBeenLastCalledWith({ ver: ["clientes", "produtos"], fazer: ["cadastrar_cliente"] });

    fireEvent.click(screen.getByRole("button", { name: "Liberar o que marquei" }));
    expect(onConfirmar).toHaveBeenCalledWith({ ver: ["clientes", "produtos"], fazer: ["cadastrar_cliente"] });
  });

  it("o rótulo do botão vem do conteúdo, quando a conversa quiser outro", () => {
    render(<ConteudoDaConversa conteudo={{ tipo: "ganhos", ...GANHOS, rotuloConfirmar: "Guardar o que marquei" }} acoes={{ confirmarGanhos: vi.fn() }} />);
    expect(screen.getByRole("button", { name: "Guardar o que marquei" })).toBeInTheDocument();
  });

  it("na retomada, mostra o que ele já tinha marcado e acompanha quando a conversa regrava", () => {
    const onConfirmar = vi.fn();
    const props = { ...GANHOS, onConfirmar };
    const { rerender } = render(<CartaoGanhos {...props} escolha={{ ver: ["produtos"], fazer: ["cadastrar_cliente", "acao_que_sumiu"] }} />);
    expect(screen.getByRole("switch", { name: "Liberar Seus clientes" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("switch", { name: "Liberar Seus produtos e o estoque" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("checkbox", { name: /Lançar a venda/ })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Cadastrar no Bling/ })).toBeChecked();
    rerender(<CartaoGanhos {...props} escolha={{ ver: ["clientes"], fazer: [] }} />);
    expect(screen.getByRole("switch", { name: "Liberar Seus clientes" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "Liberar Seus produtos e o estoque" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("checkbox", { name: /Cadastrar no Bling/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Liberar o que marquei" }));
    // Só as chaves que o cartão mostra.
    expect(onConfirmar).toHaveBeenCalledWith({ ver: ["clientes"], fazer: [] });
  });

  it("com tudo desmarcado, o botão desliga e o cartão diz o porquê", () => {
    const onConfirmar = vi.fn();
    render(<CartaoGanhos {...GANHOS} onConfirmar={onConfirmar} />);
    const botao = screen.getByRole("button", { name: "Liberar o que marquei" });
    expect(botao).toBeEnabled();
    expect(screen.getByTestId("cartao-ganhos-nada")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("switch", { name: "Liberar Seus clientes" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Lançar a venda/ }));
    expect(botao).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Marque pelo menos uma área ou ação.");
    expect(botao).toHaveAccessibleDescription("Marque pelo menos uma área ou ação.");
    fireEvent.click(botao);
    expect(onConfirmar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Cadastrar no Bling/ }));
    expect(botao).toBeEnabled();
    expect(screen.getByTestId("cartao-ganhos-nada")).toBeEmptyDOMElement();
  });

  it("mostra o que a conexão não libera e a frase fixa de garantia", () => {
    render(<CartaoGanhos {...GANHOS} />);
    expect(screen.getByRole("heading", { name: "O que essa conexão não libera" })).toBeInTheDocument();
    expect(screen.getByText("Notas fiscais")).toBeInTheDocument();
    expect(screen.getByText("Continue emitindo pelo Bling, como hoje.")).toBeInTheDocument();
    expect(screen.getByTestId("cartao-ganhos-garantia").textContent).toBe("Nada muda no seu Bling sem você marcar aqui. Dá para mudar isso depois.");
    // Sem onConfirmar, sem botão: a conversa segue por outro caminho.
    expect(screen.queryByRole("button", { name: "Liberar o que marquei" })).toBeNull();
  });

  it("travado, fica só para ver", () => {
    const onMudar = vi.fn();
    render(<CartaoGanhos {...GANHOS} onMudar={onMudar} travado />);
    for (const s of screen.getAllByRole("switch")) expect(s).toBeDisabled();
    for (const cx of screen.getAllByRole("checkbox")) expect(cx).toBeDisabled();
  });
});

describe("CartaoConferencia", () => {
  it("uma linha por área, com o número em pt-BR e o detalhe; sem total, diz que achou, sem número", () => {
    render(
      <CartaoConferencia
        sistema="Bling"
        linhas={[
          { area: "clientes", rotulo: "Clientes", numero: 1240, detalhe: "O mais recente é Maria Souza, cadastrada ontem." },
          { area: "produtos", rotulo: "Produtos", numero: null },
        ]}
      />,
    );
    expect(screen.getByText("O que encontrei no seu Bling")).toBeInTheDocument();
    expect(screen.getByTestId("cartao-conferencia-clientes")).toHaveTextContent("Clientes1.240O mais recente é Maria Souza, cadastrada ontem.");
    expect(screen.getByTestId("cartao-conferencia-produtos").textContent).toBe("ProdutosEncontrei os seus produtos.");
    expect(screen.getByTestId("cartao-conferencia-produtos").textContent).not.toMatch(/\d|Sem total/);
    // Só leitura: nada para tocar.
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("CartaoErro", () => {
  it("diz o que houve, tenta de novo e pede ajuda", () => {
    const onAcao = vi.fn();
    const onAjuda = vi.fn();
    render(<CartaoErro mensagem="Não deu para entrar no Bling. Confira se a chave foi copiada inteira." onAcao={onAcao} onAjuda={onAjuda} />);
    expect(screen.getByRole("region", { name: "Algo deu errado" })).toHaveTextContent("Não deu para entrar no Bling.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    fireEvent.click(screen.getByRole("button", { name: "Pedir ajuda" }));
    expect(onAcao).toHaveBeenCalledTimes(1);
    expect(onAjuda).toHaveBeenCalledTimes(1);
  });

  it("um caminho a mais (\"Trazer por planilha\"): só com rótulo e ação; o toque chama só ele", () => {
    const onAcao = vi.fn();
    const onExtra = vi.fn();
    const { unmount } = render(<CartaoErro mensagem="A chave não pode ver os clientes." onAcao={onAcao} rotuloExtra="Trazer por planilha" onExtra={onExtra} onAjuda={vi.fn()} />);
    const botoes = screen.getAllByRole("button").map((b) => b.textContent);
    expect(botoes).toEqual(["Tentar de novo", "Trazer por planilha", "Pedir ajuda"]);
    fireEvent.click(screen.getByRole("button", { name: "Trazer por planilha" }));
    expect(onExtra).toHaveBeenCalledTimes(1);
    expect(onAcao).not.toHaveBeenCalled();
    unmount();
    render(<CartaoErro mensagem="x" onAcao={onAcao} onExtra={onExtra} />);
    expect(screen.queryByTestId("cartao-erro-extra")).toBeNull();
  });

  it("sem ajuda configurada, o botão de ajuda não aparece; o rótulo principal pode mudar", () => {
    render(<CartaoErro mensagem="Não deu para ler o manual." rotuloAcao="Mandar outro arquivo" onAcao={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Mandar outro arquivo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pedir ajuda" })).toBeNull();
  });
});

describe("BotoesResposta", () => {
  it("de 1 a 3 botões; o principal é navy e o toque devolve o valor", () => {
    const onEscolher = vi.fn();
    render(
      <BotoesResposta
        opcoes={[
          { valor: "sim", rotulo: "Sim, já tenho", principal: true },
          { valor: "nao", rotulo: "Ainda não" },
          { valor: "ajuda", rotulo: "Me explica de novo" },
          { valor: "quarta", rotulo: "Não cabe" },
        ]}
        onEscolher={onEscolher}
      />,
    );
    const botoes = within(screen.getByRole("group", { name: "Respostas rápidas" })).getAllByRole("button");
    expect(botoes.map((b) => b.textContent)).toEqual(["Sim, já tenho", "Ainda não", "Me explica de novo"]);
    expect(botoes[0]).toHaveAttribute("data-variante", "principal");
    expect(botoes[1]).toHaveAttribute("data-variante", "contorno");
    fireEvent.click(botoes[1]);
    expect(onEscolher).toHaveBeenCalledWith("nao");
  });

  it("depois de respondido, mostra a escolha à vista (navy com check, as outras claras) e trava", () => {
    // "Não" era a principal; ele respondeu "Sim": a escolhida é que fica navy.
    render(<BotoesResposta opcoes={[{ valor: "sim", rotulo: "Sim" }, { valor: "nao", rotulo: "Não", principal: true }]} onEscolher={vi.fn()} escolhido="sim" travado />);
    const sim = screen.getByRole("button", { name: "Sim" });
    const nao = screen.getByRole("button", { name: "Não" });
    expect(sim).toHaveAttribute("aria-pressed", "true");
    expect(nao).toHaveAttribute("aria-pressed", "false");
    expect(sim).toBeDisabled();
    // O que aparece: a classe que pinta de navy (mesmo travado), o check e a variante.
    expect(c.escolhida).toBeTruthy();
    expect(sim.classList.contains(c.escolhida)).toBe(true);
    expect(nao.classList.contains(c.escolhida)).toBe(false);
    expect(sim).toHaveAttribute("data-variante", "principal");
    expect(nao).toHaveAttribute("data-variante", "contorno");
    expect(sim.querySelector("svg")).not.toBeNull();
    expect(nao.querySelector("svg")).toBeNull();
    expect(screen.getByTestId("botoes-resposta")).toHaveAttribute("data-respondido");
  });
});

describe("ConteudoDaConversa", () => {
  it("o erro com `extra` responde com o valor dele; a mensagem leva o rótulo de copiar", () => {
    const responder = vi.fn();
    const { unmount } = render(
      <ConteudoDaConversa conteudo={{ tipo: "erro", mensagem: "Não deu.", acao: "Tentar de novo", extra: { valor: "planilha", rotulo: "Trazer por planilha" } }} acoes={{ responder, tentarDeNovo: vi.fn() }} />,
    );
    fireEvent.click(screen.getByTestId("cartao-erro-extra"));
    expect(responder).toHaveBeenCalledWith("planilha");
    unmount();
    render(<ConteudoDaConversa conteudo={{ tipo: "mensagem", titulo: "Link de volta", texto: "https://x.supabase.co/functions/v1/conexao-oauth", rotuloCopiar: "Copiar link" }} />);
    expect(screen.getByTestId("cartao-mensagem-copiar")).toHaveAccessibleName("Copiar link");
  });

  const TODOS: ConteudoConexao[] = [
    { tipo: "sistemas", sistemas: SISTEMAS },
    { tipo: "guia", passos: [{ texto: "Entre no Bling." }] },
    { tipo: "mensagem", texto: "Olá" },
    { tipo: "arquivo", aceita: [".pdf"], descricao: "PDF, até 2 MB" },
    { tipo: "ganhos", ...GANHOS },
    { tipo: "conferencia", sistema: "Bling", linhas: [{ area: "clientes", rotulo: "Clientes", numero: 3 }] },
    { tipo: "erro", mensagem: "Não deu para conferir." },
    { tipo: "respostas", opcoes: [{ valor: "sim", rotulo: "Sim" }] },
    { tipo: "andamento", texto: "Lendo o manual…" },
    { tipo: "link", url: "https://example.com", rotulo: "Abrir o Bling" },
  ];
  const TESTIDS = ["cartao-sistemas", "cartao-guia", "cartao-mensagem", "cartao-arquivo", "cartao-ganhos", "cartao-conferencia", "cartao-erro", "botoes-resposta", "conversa-andamento", "conversa-link"];

  afterEach(() => cleanup());

  it("mostra cada tipo com o seu cartão, sem travessão em nenhum texto", () => {
    TODOS.forEach((conteudo, i) => {
      const { container, unmount } = render(<ConteudoDaConversa conteudo={conteudo} />);
      expect(screen.getByTestId(TESTIDS[i])).toBeInTheDocument();
      expect(container.textContent).not.toMatch(/[—–]/);
      unmount();
    });
  });

  it("liga os toques às ações de quem monta a conversa", () => {
    const acoes = { escolherSistema: vi.fn(), responder: vi.fn(), tentarDeNovo: vi.fn(), pedirAjuda: vi.fn() };
    const { unmount } = render(<ConteudoDaConversa conteudo={TODOS[0]} acoes={acoes} />);
    fireEvent.click(screen.getByRole("button", { name: "Bling" }));
    unmount();
    render(<ConteudoDaConversa conteudo={{ tipo: "erro", mensagem: "Não deu para conferir.", acao: "Conferir de novo" }} acoes={acoes} />);
    fireEvent.click(screen.getByRole("button", { name: "Conferir de novo" }));
    fireEvent.click(screen.getByRole("button", { name: "Pedir ajuda" }));
    expect(acoes.escolherSistema).toHaveBeenCalledWith("bling");
    expect(acoes.tentarDeNovo).toHaveBeenCalledTimes(1);
    expect(acoes.pedirAjuda).toHaveBeenCalledTimes(1);
  });
});

describe("funções dos cartões", () => {
  beforeEach(() => vi.useRealTimers());
  it("inicial, tamanho e tipo do arquivo", () => {
    expect(inicialDe(" omie")).toBe("O");
    expect(inicialDe("")).toBe("?");
    expect(tamanhoLegivel(500)).toBe("1 KB");
    expect(tamanhoLegivel(1.8 * 1024 * 1024)).toBe("1,8 MB");
    expect(tipoAceito(new File([""], "Manual.PDF"), [".pdf"])).toBe(true);
    expect(tipoAceito(new File([""], "a.md", { type: "text/markdown" }), ["text/*"])).toBe(true);
    expect(tipoAceito(new File([""], "a.png", { type: "image/png" }), [".pdf", "text/*"])).toBe(false);
  });
});

describe("andamento com etapas", () => {
  it("lista as etapas, com a de agora em destaque", () => {
    render(
      <ConteudoDaConversa
        conteudo={{
          tipo: "andamento",
          texto: "Lendo o manual do Bling. Leva cerca de 1 minuto.",
          etapas: [
            { texto: "Abrindo o manual", feita: true },
            { texto: "Procurando o que a IA pode ver", feita: false },
            { texto: "Separando por área da empresa", feita: false },
          ],
        }}
      />,
    );
    const balao = screen.getByTestId("conversa-andamento");
    expect(balao).toHaveTextContent("Lendo o manual do Bling. Leva cerca de 1 minuto.");
    const lista = within(balao).getByRole("list");
    expect(lista.tagName).toBe("OL");
    const etapas = within(lista).getAllByRole("listitem");
    expect(etapas.map((e) => e.getAttribute("data-situacao"))).toEqual(["feita", "agora", "falta"]);
    expect(etapas[0]).toHaveTextContent("Feito: Abrindo o manual");
    expect(etapas[1]).toHaveAttribute("aria-current", "step");
    expect(etapas[1]).toHaveTextContent("Agora: Procurando o que a IA pode ver");
    expect(etapas[2]).not.toHaveAttribute("aria-current");
  });

  it("sem etapas, é o balão comum de sempre", () => {
    render(<ConteudoDaConversa conteudo={{ tipo: "andamento", texto: "Lendo o manual…" }} />);
    const balao = screen.getByTestId("conversa-andamento");
    expect(balao.tagName).toBe("P");
    expect(within(balao).queryByRole("list")).toBeNull();
  });
});

describe("cartões sem a ação ligada", () => {
  afterEach(() => cleanup());

  it("sistemas, respostas e arquivo ficam travados: tocar não faria nada", () => {
    render(<ConteudoDaConversa conteudo={{ tipo: "sistemas", sistemas: SISTEMAS }} />);
    for (const b of screen.getAllByRole("button")) expect(b).toBeDisabled();
    cleanup();
    render(<ConteudoDaConversa conteudo={{ tipo: "respostas", opcoes: [{ valor: "sim", rotulo: "Sim" }] }} />);
    expect(screen.getByRole("button", { name: "Sim" })).toBeDisabled();
    cleanup();
    render(<ConteudoDaConversa conteudo={{ tipo: "arquivo", aceita: [".pdf"], descricao: "PDF" }} />);
    expect(screen.getByRole("button", { name: "Enviar arquivo" })).toBeDisabled();
  });

  it("com a ação, ficam livres", () => {
    render(<ConteudoDaConversa conteudo={{ tipo: "sistemas", sistemas: SISTEMAS }} acoes={{ escolherSistema: vi.fn() }} />);
    for (const b of screen.getAllByRole("button")) expect(b).toBeEnabled();
    cleanup();
    render(<ConteudoDaConversa conteudo={{ tipo: "respostas", opcoes: [{ valor: "sim", rotulo: "Sim" }] }} acoes={{ responder: vi.fn() }} />);
    expect(screen.getByRole("button", { name: "Sim" })).toBeEnabled();
  });
});

describe("focar", () => {
  afterEach(() => cleanup());
  const acoes = {
    escolherSistema: vi.fn(), responder: vi.fn(), enviarArquivo: vi.fn(), confirmarGanhos: vi.fn(), tentarDeNovo: vi.fn(), pedirAjuda: vi.fn(),
  };
  const casos: [string, ConteudoConexao, string][] = [
    ["sistemas: o primeiro sistema", { tipo: "sistemas", sistemas: SISTEMAS }, "cartao-sistema-bling"],
    ["respostas: a principal", { tipo: "respostas", opcoes: [{ valor: "nao", rotulo: "Ainda não" }, { valor: "sim", rotulo: "Sim", principal: true }] }, "botoes-resposta-sim"],
    ["respostas sem principal: a primeira", { tipo: "respostas", opcoes: [{ valor: "a", rotulo: "A" }, { valor: "b", rotulo: "B" }] }, "botoes-resposta-a"],
    ["ganhos: o primeiro interruptor", { tipo: "ganhos", ...GANHOS }, "cartao-ganhos-liberar-clientes"],
    ["ganhos só com ações: a primeira caixa", { tipo: "ganhos", ...GANHOS, ver: [] }, "cartao-ganhos-caixa-lancar_venda"],
    ["arquivo: o botão de enviar", { tipo: "arquivo", aceita: [".pdf"], descricao: "PDF" }, "cartao-arquivo-enviar"],
    ["mensagem: copiar", { tipo: "mensagem", texto: "Olá" }, "cartao-mensagem-copiar"],
    ["erro: o botão principal", { tipo: "erro", mensagem: "Não deu para conferir." }, "cartao-erro-acao"],
  ];
  it.each(casos)("%s", (_nome, conteudo, alvo) => {
    render(<ConteudoDaConversa conteudo={conteudo} acoes={acoes} focar />);
    expect(document.activeElement).toBe(screen.getByTestId(alvo));
  });

  it("sem focar, ou travado, o foco não se mexe", () => {
    render(<ConteudoDaConversa conteudo={{ tipo: "sistemas", sistemas: SISTEMAS }} acoes={acoes} />);
    expect(document.activeElement).toBe(document.body);
    cleanup();
    render(<ConteudoDaConversa conteudo={{ tipo: "respostas", opcoes: [{ valor: "a", rotulo: "A" }] }} acoes={acoes} focar travado />);
    expect(document.activeElement).toBe(document.body);
  });
});

describe("frases dos cartões", () => {
  it("sem número e arquivo recusado", () => {
    expect(fraseSemNumero("Clientes")).toBe("Encontrei os seus clientes.");
    expect(fraseSemNumero("Seus produtos e o estoque")).toBe("Encontrei os seus produtos e o estoque.");
    expect(fraseDeArquivoRecusado(2 * 1024 * 1024)).toBe("Não deu para usar esse arquivo. Envie um PDF ou um arquivo de texto de até 2 MB.");
    expect(fraseDeArquivoRecusado()).toBe("Não deu para usar esse arquivo. Envie um PDF ou um arquivo de texto.");
  });
});
