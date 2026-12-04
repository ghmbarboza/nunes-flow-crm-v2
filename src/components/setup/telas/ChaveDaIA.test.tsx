import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONSOLE_DA_ANTHROPIC, MSG_CHAVE_NAO_GUARDOU, PASSOS_DA_CHAVE, type ChaveGuardada } from "@/lib/chaveDaIA";
import { ChaveDaIA, ID_OLHO_DA_CHAVE, ID_TITULO_DA_CHAVE } from "./ChaveDaIA";
import s from "./Canal.module.css";

const { estado } = vi.hoisted(() => ({
  estado: {
    guardar: undefined as unknown as ReturnType<typeof vi.fn<(chave: string) => Promise<ChaveGuardada>>>,
    guardando: false,
  },
}));

vi.mock("@/hooks/useChaveDaIA", () => ({
  useGuardarChaveDaIA: () => ({ guardar: estado.guardar, guardando: estado.guardando }),
}));

const CHAVE = "sk-ant-teste-123";
const CONFERINDO = "Conferindo a chave com a Anthropic…";
const AVISO = "A chave está certa, mas a conta da Anthropic está sem crédito.";

beforeEach(() => {
  estado.guardar = vi.fn<(chave: string) => Promise<ChaveGuardada>>();
  estado.guardando = false;
});

function campo() {
  return screen.getByTestId("setup-chave-campo") as HTMLInputElement;
}

function digitar(valor: string) {
  fireEvent.change(campo(), { target: { value: valor } });
}

describe("ChaveDaIA", () => {
  it("mostra o olho, os 4 passos e o link do console em nova aba", () => {
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    expect(screen.getByTestId("setup-chave")).toBeInTheDocument();
    const olho = document.getElementById(ID_OLHO_DA_CHAVE);
    expect(olho).toHaveTextContent("Chave da Anthropic");
    expect(olho).toHaveAttribute("tabindex", "-1");

    const lista = screen.getByRole("list", { name: "Como criar a chave" });
    expect(lista.tagName).toBe("OL");
    const itens = within(lista).getAllByRole("listitem");
    expect(itens.map((i) => i.textContent)).toEqual([...PASSOS_DA_CHAVE]);
    expect(itens).toHaveLength(4);
    // O prefixo da chave não se parte no hífen ("sk-" numa linha e "ant-" na outra).
    expect(within(lista).getByText("sk-ant-").tagName).toBe("SPAN");

    const consoleLink = screen.getByTestId("setup-chave-console");
    expect(consoleLink).toHaveTextContent("Abrir o console da Anthropic");
    expect(consoleLink).toHaveAttribute("href", CONSOLE_DA_ANTHROPIC.chaves);
    expect(consoleLink).toHaveAttribute("target", "_blank");
    expect(consoleLink.getAttribute("rel")).toContain("noopener");
  });

  it("o campo tem o rótulo, a dica, o placeholder e o Mostrar da chave", () => {
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    const c = screen.getByLabelText("Chave da Anthropic");
    expect(c).toBe(campo());
    expect(c).toHaveAttribute("id", "setup-chave-campo");
    expect(c).toHaveAttribute("type", "password");
    expect(c).toHaveAttribute("autocomplete", "off");
    expect(c).toHaveAttribute("placeholder", "sk-ant-...");
    expect(screen.getByText("Ela fica guardada no cofre e não volta para a tela.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar chave" }));
    expect(c).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Ocultar chave" })).toBeInTheDocument();
  });

  it("botão desabilitado com o campo vazio e com só espaços", () => {
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    const botao = screen.getByTestId("setup-chave-guardar");
    expect(botao).toHaveTextContent("Conferir e guardar");
    expect(botao).toBeDisabled();
    digitar("   ");
    expect(botao).toBeDisabled();
    fireEvent.submit(botao.closest("form")!);
    expect(estado.guardar).not.toHaveBeenCalled();
    digitar(CHAVE);
    expect(botao).toBeEnabled();
  });

  it("enviar chama guardar com o que foi digitado, uma vez só mesmo com dois Enter seguidos", async () => {
    let resolver: (r: ChaveGuardada) => void = () => {};
    estado.guardar.mockImplementation(() => new Promise((r) => (resolver = r)));
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    digitar(CHAVE);
    const form = campo().closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(estado.guardar).toHaveBeenCalledTimes(1);
    expect(estado.guardar).toHaveBeenCalledWith(CHAVE);

    // Enviando: a linha de status, o botão ocupado e o campo só de leitura.
    expect(screen.getByRole("status")).toHaveTextContent(CONFERINDO);
    expect(screen.getByTestId("setup-chave-guardar")).toHaveAttribute("aria-busy", "true");
    expect(campo()).toHaveAttribute("readonly");
    await act(async () => resolver({ conferencia: "ok", aviso: null }));
    expect(estado.guardar).toHaveBeenCalledTimes(1);
  });

  it("com o guardando do hook ligado, o botão fica ocupado e a linha de status aparece", () => {
    estado.guardando = true;
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    expect(screen.getByTestId("setup-chave-guardar")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent(CONFERINDO);
  });

  it("a região que anuncia a conferência existe desde o começo, vazia; a linha visível não é lida duas vezes", async () => {
    let resolver: (r: ChaveGuardada) => void = () => {};
    estado.guardar.mockImplementation(() => new Promise((r) => (resolver = r)));
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    // Antes de qualquer envio: na árvore de acessibilidade, e vazia.
    const regiao = screen.getByRole("status");
    expect(regiao).toBeEmptyDOMElement();
    expect(regiao).toHaveClass(s.sr);
    expect(screen.queryByText(CONFERINDO)).not.toBeInTheDocument();

    digitar(CHAVE);
    fireEvent.submit(campo().closest("form")!);
    // A mesma região, agora com o texto; a linha visível fica escondida do leitor de tela.
    expect(screen.getByRole("status")).toBe(regiao);
    expect(regiao).toHaveTextContent(CONFERINDO);
    const linhas = screen.getAllByText(CONFERINDO);
    expect(linhas).toHaveLength(2);
    const visivel = linhas.find((l) => l !== regiao)!;
    expect(visivel).toHaveClass(s.chaveStatus);
    expect(visivel).toHaveAttribute("aria-hidden", "true");
    expect(visivel).not.toHaveAttribute("role");

    await act(async () => resolver({ conferencia: "ok", aviso: null }));
  });

  it("conferência ok: o bloco de sucesso com o Haiku 5.5 e o foco no título; Continuar segue", async () => {
    estado.guardar.mockResolvedValue({ conferencia: "ok", aviso: null });
    const onContinuar = vi.fn();
    render(<ChaveDaIA onContinuar={onContinuar} />);
    digitar(CHAVE);
    fireEvent.submit(campo().closest("form")!);

    const sucesso = await screen.findByTestId("setup-chave-sucesso");
    expect(within(sucesso).getByText("Chave conferida")).toBeInTheDocument();
    const titulo = within(sucesso).getByRole("heading", { level: 2, name: "Pronto, a chave está guardada." });
    expect(titulo).toHaveAttribute("id", ID_TITULO_DA_CHAVE);
    expect(within(sucesso).getByText("As respostas da atendente vão sair pelo Claude Haiku 5.5.")).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(titulo));
    // Nada da chave fica na tela.
    expect(screen.queryByTestId("setup-chave-campo")).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(CHAVE);

    fireEvent.click(within(sucesso).getByTestId("setup-chave-continuar"));
    expect(onContinuar).toHaveBeenCalledTimes(1);
  });

  it("guardada com aviso: mostra o aviso; Trocar a chave volta ao campo vazio, com o foco nele", async () => {
    estado.guardar.mockResolvedValue({ conferencia: "sem_saldo", aviso: AVISO });
    const onContinuar = vi.fn();
    const onEstado = vi.fn();
    render(<ChaveDaIA onContinuar={onContinuar} onEstado={onEstado} />);
    digitar(CHAVE);
    fireEvent.submit(campo().closest("form")!);

    const bloco = await screen.findByTestId("setup-chave-aviso");
    // O resultado entrou na tela: quem envolve tira o "Fazer depois".
    expect(onEstado.mock.calls).toEqual([["conferindo"], ["resultado"]]);
    expect(within(bloco).getByText("Chave guardada, com um aviso")).toBeInTheDocument();
    const titulo = within(bloco).getByRole("heading", { level: 2, name: "A chave está guardada." });
    await waitFor(() => expect(document.activeElement).toBe(titulo));
    expect(within(bloco).getByRole("alert")).toHaveTextContent(AVISO);
    expect(screen.queryByTestId("setup-chave-sucesso")).not.toBeInTheDocument();

    fireEvent.click(within(bloco).getByTestId("setup-chave-continuar"));
    expect(onContinuar).toHaveBeenCalledTimes(1);

    fireEvent.click(within(bloco).getByTestId("setup-chave-trocar"));
    expect(screen.queryByTestId("setup-chave-aviso")).not.toBeInTheDocument();
    expect(campo().value).toBe("");
    await waitFor(() => expect(document.activeElement).toBe(campo()));
    // De volta ao campo: o "Fazer depois" volta.
    expect(onEstado.mock.calls).toEqual([["conferindo"], ["resultado"], ["pedindo"]]);
  });

  it("erro: mostra o texto do servidor, limpa o campo e devolve o foco; some quando volta a digitar", async () => {
    const texto = "A Anthropic não reconheceu esta chave. A chave não foi guardada.";
    estado.guardar.mockRejectedValue(new Error(texto));
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    digitar(CHAVE);
    fireEvent.submit(campo().closest("form")!);

    const erro = await screen.findByTestId("setup-chave-erro");
    expect(within(erro).getByRole("alert")).toHaveTextContent(texto);
    expect(campo().value).toBe("");
    expect(campo()).not.toHaveAttribute("readonly");
    await waitFor(() => expect(document.activeElement).toBe(campo()));
    expect(screen.getByTestId("setup-chave-guardar")).not.toHaveAttribute("aria-busy");
    expect(document.body.innerHTML).not.toContain(CHAVE);

    digitar("s");
    expect(screen.queryByTestId("setup-chave-erro")).not.toBeInTheDocument();
  });

  it("erro sem texto mostra a falha genérica", async () => {
    estado.guardar.mockRejectedValue(new Error(""));
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    digitar(CHAVE);
    fireEvent.submit(campo().closest("form")!);
    expect(await screen.findByTestId("setup-chave-erro")).toHaveTextContent(MSG_CHAVE_NAO_GUARDOU);
  });

  it("o estado avisado: conferindo e depois resultado num envio que dá certo", async () => {
    estado.guardar.mockResolvedValue({ conferencia: "ok", aviso: null });
    const onEstado = vi.fn();
    render(<ChaveDaIA onContinuar={vi.fn()} onEstado={onEstado} />);
    expect(onEstado).not.toHaveBeenCalled();
    digitar(CHAVE);
    fireEvent.submit(campo().closest("form")!);
    expect(onEstado.mock.calls).toEqual([["conferindo"]]);
    await screen.findByTestId("setup-chave-sucesso");
    expect(onEstado.mock.calls).toEqual([["conferindo"], ["resultado"]]);
  });

  it("o estado avisado: conferindo e de volta a pedindo num envio que dá erro", async () => {
    estado.guardar.mockRejectedValue(new Error("A Anthropic não reconheceu esta chave."));
    const onEstado = vi.fn();
    render(<ChaveDaIA onContinuar={vi.fn()} onEstado={onEstado} />);
    digitar(CHAVE);
    fireEvent.submit(campo().closest("form")!);
    await screen.findByTestId("setup-chave-erro");
    expect(onEstado.mock.calls).toEqual([["conferindo"], ["pedindo"]]);
  });

  it("erro com sk-ant- no texto: o prefixo fica inteiro numa linha, e o texto continua legível", async () => {
    const texto = "Esta não parece uma chave da Anthropic. Copie a chave inteira no console (ela começa com sk-ant-) e cole de novo. A chave não foi guardada.";
    estado.guardar.mockRejectedValue(new Error(texto));
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    digitar(CHAVE);
    fireEvent.submit(campo().closest("form")!);
    const erro = await screen.findByTestId("setup-chave-erro");
    expect(erro).toHaveTextContent(texto);
    const prefixo = within(erro).getByText("sk-ant-");
    expect(prefixo.tagName).toBe("SPAN");
    expect(s.semQuebra).toBeTruthy();
    expect(prefixo).toHaveClass(s.semQuebra);
  });

  it("depois do erro dá para tentar de novo, e o segundo pedido sai", async () => {
    estado.guardar.mockRejectedValueOnce(new Error("Não deu para conferir.")).mockResolvedValueOnce({ conferencia: "ok", aviso: null });
    render(<ChaveDaIA onContinuar={vi.fn()} />);
    digitar(CHAVE);
    fireEvent.submit(campo().closest("form")!);
    await screen.findByTestId("setup-chave-erro");
    digitar("sk-ant-teste-outra");
    fireEvent.submit(campo().closest("form")!);
    expect(await screen.findByTestId("setup-chave-sucesso")).toBeInTheDocument();
    expect(estado.guardar).toHaveBeenNthCalledWith(2, "sk-ant-teste-outra");
  });
});
