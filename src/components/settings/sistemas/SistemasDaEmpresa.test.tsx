import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SistemasDaEmpresa } from "./SistemasDaEmpresa";
import { reiniciarFerramentasDoBanco, relerFerramentas } from "@/lib/ferramentaExterna";
import { bloco, lerCss } from "@/test/css";
import { criarBancoFalso } from "@/lib/ferramentaExterna.falso";
import { abrirConexaoPelosPrimeirosPassos, conexaoVeioDosPrimeirosPassos, voltarAosPrimeirosPassos, voltouDaConversa } from "@/lib/voltaDaConexao";

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
const { falso, invocar } = vi.hoisted(() => ({
  falso: { atual: null as ReturnType<typeof criarBancoFalso> | null },
  invocar: { fn: null as null | ((nome: string, op: { body: Record<string, unknown> }) => Promise<{ data: unknown; error: unknown }>) },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => falso.atual!.from(t),
    functions: { invoke: (nome: string, op: { body: Record<string, unknown> }) => invocar.fn!(nome, op) },
  },
}));
falso.atual = criarBancoFalso();
const banco = falso.atual;
const assentar = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
/** O menu do "..." devolve (ou não) o foco num `setTimeout`, depois de fechar. */
const esperarOMenuFechar = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

const linha = (campos: Record<string, unknown>) => ({
  id: "00000000-0000-4000-8000-0000000000a1", org_id: "org-1", nome: "Bling", tipo: "erp", sistema: "bling", origem: "conversa",
  status: "conectada", webhook_endpoint_id: "ep-1", created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z", ...campos,
});
const OMIE = "00000000-0000-4000-8000-0000000000a2";
const GESTOR = "00000000-0000-4000-8000-0000000000a3";
const omieFaltando = (campos: Record<string, unknown> = {}) =>
  linha({ id: OMIE, nome: "omie erp", sistema: "omie", status: "conectando", webhook_endpoint_id: null, created_at: "2026-11-06T11:00:00.000Z", ...campos });
const gestorDesligado = (campos: Record<string, unknown> = {}) =>
  linha({ id: GESTOR, nome: "Gestor Pro", sistema: null, status: "desconectada", webhook_endpoint_id: null, created_at: "2026-11-06T09:00:00.000Z", ...campos });
/** A conexão ligada pela conversa (a chave no cofre dela): é a única que desconecta daqui. */
const ligadaPelaConversa = () => linha({ segredo: "conexao_00000000" });

const montar = () =>
  render(
    <MemoryRouter>
      <SistemasDaEmpresa />
    </MemoryRouter>,
  );

/** O celular: o `useMidia(CONSULTA_DO_CELULAR)` casa. */
function comoCelular() {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: query === "(max-width: 899px)", media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  return () => { window.matchMedia = original; };
}

/** Abre o "..." da linha pelo teclado (no jsdom, o clique depende de pointer events) e escolhe "Desconectar". */
async function escolherDesconectar(item: HTMLElement, nome: string) {
  const mais = within(item).getByRole("button", { name: `Mais ações do ${nome}` });
  mais.focus();
  fireEvent.keyDown(mais, { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "Desconectar" }));
  await esperarOMenuFechar();
  return mais;
}

beforeEach(() => {
  banco.limpar();
  reiniciarFerramentasDoBanco();
  invocar.fn = vi.fn(async () => ({ data: { ok: true }, error: null }));
});
afterEach(() => vi.restoreAllMocks());

describe("Configurações › Integrações › Sistemas da sua empresa", () => {
  it("sem sistemas: título, texto aprovado e o convite com o botão principal para a conversa; nada do Studio", async () => {
    montar();
    await assentar();
    const cartao = screen.getByTestId("integration-sistemas");
    expect(cartao).toHaveAccessibleName("Sistemas da sua empresa");
    expect(cartao).toHaveTextContent(
      "Conecte o programa onde você cadastra clientes, produtos e pedidos, como Bling, Omie ou Tiny. A IA passa a trabalhar com esses dados.",
    );
    const conectar = screen.getByRole("link", { name: "Conectar meu sistema" });
    expect(conectar).toHaveAttribute("href", "/integracoes/conectar");
    expect(conectar).toHaveAttribute("data-variante", "principal");
    expect(screen.queryByRole("link", { name: "Conectar outro sistema" })).toBeNull();
    expect(screen.queryByTestId("integration-sistemas-lista")).toBeNull();
    expect(cartao.textContent).not.toMatch(/Studio|API|webhook|—/i);
    // O tour aponta para este cartão.
    expect(document.getElementById("integracoes-ferramentas")).toContainElement(cartao);
  });

  it("com sistemas: o que falta terminar primeiro, um botão por linha para a conversa dela e o nome sem link", async () => {
    // A ordem do banco (a mais nova primeiro) é outra: desconectado, conectado, falta terminar.
    banco.linhas.push(
      linha({ created_at: "2026-11-06T10:00:00.000Z" }),
      omieFaltando({ created_at: "2026-11-06T08:00:00.000Z" }),
      gestorDesligado({ created_at: "2026-11-06T12:00:00.000Z" }),
      // Só a resposta do onboarding ou o "Agora não": ainda não é conexão, não entra na lista.
      linha({ id: "00000000-0000-4000-8000-0000000000a4", nome: "Tiny", sistema: "tiny", origem: "onboarding", status: "a_conectar", webhook_endpoint_id: null }),
      linha({ id: "00000000-0000-4000-8000-0000000000a5", nome: "Conta Azul", sistema: null, status: "dispensada", webhook_endpoint_id: null }),
      linha({ id: "00000000-0000-4000-8000-0000000000b1", org_id: "org-2", nome: "SAP", sistema: null }),
    );
    montar();
    await assentar();
    const itens = screen.getAllByTestId("integration-sistema");
    expect(itens).toHaveLength(3);
    expect(itens.map((i) => i.dataset.situacao)).toEqual(["falta_terminar", "conectado", "desconectado"]);
    const [omie, bling, gestor] = itens;

    // O nome do catálogo vale sobre o que a pessoa escreveu; a inicial vem do nome.
    expect(within(omie).getByTestId("integration-sistema-inicial")).toHaveTextContent("O");
    expect(omie).toHaveTextContent("Omie");
    expect(omie).toHaveTextContent("Falta terminar");
    expect(within(omie).getAllByRole("link")).toHaveLength(1);
    expect(within(omie).getByRole("link", { name: "Continuar a conexão do Omie" })).toHaveAttribute("href", `/integracoes/conectar?ferramenta_id=${OMIE}`);
    expect(within(omie).getByRole("link")).toHaveTextContent("Continuar");

    expect(within(bling).getByTestId("integration-sistema-inicial")).toHaveTextContent("B");
    expect(bling).toHaveTextContent("Conectado");
    expect(within(bling).getAllByRole("link")).toHaveLength(1);
    expect(within(bling).getByRole("link", { name: "Gerenciar a conexão do Bling" })).toHaveAttribute(
      "href", "/integracoes/conectar?ferramenta_id=00000000-0000-4000-8000-0000000000a1",
    );

    expect(within(gestor).getByTestId("integration-sistema-inicial")).toHaveTextContent("G");
    expect(gestor).toHaveTextContent("Desconectado");
    expect(within(gestor).getAllByRole("link")).toHaveLength(1);
    expect(within(gestor).getByRole("link", { name: "Conectar de novo o Gestor Pro" })).toHaveAttribute("href", `/integracoes/conectar?ferramenta_id=${GESTOR}`);

    // O nome é texto: o caminho da linha é o botão.
    for (const nome of ["Omie", "Bling", "Gestor Pro"]) expect(screen.queryByRole("link", { name: nome })).toBeNull();
    // Os botões das linhas são os do kit, no tamanho padrão, sem destaque.
    for (const botao of within(screen.getByTestId("integration-sistemas-lista")).getAllByRole("link")) {
      expect(botao).toHaveAttribute("data-variante", "contorno");
      expect(botao).toHaveAttribute("data-tamanho", "padrao");
    }
  });

  it("o que falta terminar diz onde parou, com o passo que a conversa guarda", async () => {
    banco.linhas.push(
      omieFaltando({ jornada: { v: 1, passo: "chave" } }),
      linha({ id: "00000000-0000-4000-8000-0000000000a6", nome: "Pipedrive", sistema: null, status: "conectando", webhook_endpoint_id: null, jornada: {} }),
    );
    montar();
    await assentar();
    const [omie, pipedrive] = screen.getAllByTestId("integration-sistema");
    expect(omie).toHaveTextContent("Falta terminar. Parou no passo 2 de 3: Acesso");
    // Sem o passo (a jornada nova, a leitura que falhou), só "Falta terminar".
    expect(pipedrive).toHaveTextContent("Falta terminar");
    expect(pipedrive).not.toHaveTextContent("Parou");
  });

  it("volta da conversa: a linha diz o passo de agora (a leitura do passo é feita de novo ao abrir a tela)", async () => {
    banco.linhas.push(omieFaltando({ jornada: { v: 1, passo: "sistema" } }));
    const primeira = montar();
    await assentar();
    expect(screen.getByTestId("integration-sistema")).toHaveTextContent("Parou no passo 1 de 3: Seu sistema");
    primeira.unmount();

    // A conversa andou; a lista da tela (no cache) ainda é a de antes.
    banco.linhas[0].jornada = { v: 1, passo: "conferir" };
    montar();
    await assentar();
    expect(screen.getByTestId("integration-sistema")).toHaveTextContent("Parou no passo 3 de 3: Conferência");
  });

  it("com sistemas, “Conectar outro sistema” fica no topo, sem destaque, e o principal some", async () => {
    banco.linhas.push(omieFaltando());
    montar();
    await assentar();
    const outro = screen.getByRole("link", { name: "Conectar outro sistema" });
    expect(outro).toHaveAttribute("href", "/integracoes/conectar");
    expect(outro).toHaveAttribute("data-variante", "contorno");
    expect(screen.getAllByRole("link", { name: "Conectar outro sistema" })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "Conectar meu sistema" })).toBeNull();
    // No computador, antes da lista (a ordem do leitor de tela e do Tab é a da tela).
    const lista = screen.getByTestId("integration-sistemas-lista");
    expect(outro.compareDocumentPosition(lista) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("no celular, “Conectar outro sistema” vem embaixo da lista, no tamanho do texto, como os botões das linhas", async () => {
    const desfazer = comoCelular();
    try {
      banco.linhas.push(omieFaltando());
      montar();
      await assentar();
      const outro = screen.getByRole("link", { name: "Conectar outro sistema" });
      expect(screen.getAllByRole("link", { name: "Conectar outro sistema" })).toHaveLength(1);
      const lista = screen.getByTestId("integration-sistemas-lista");
      expect(lista.compareDocumentPosition(outro) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(outro).not.toHaveAttribute("data-largo");
    } finally {
      desfazer();
    }
  });

  it("com alguma linha com o “...”, a linha sem ele guarda o lugar dele: os botões ficam numa coluna só", async () => {
    banco.linhas.push(omieFaltando(), ligadaPelaConversa());
    montar();
    await assentar();
    const [omie, bling] = screen.getAllByTestId("integration-sistema");
    const vaga = within(omie).getByTestId("integration-sistema-vaga-do-menu");
    expect(vaga).toHaveAttribute("aria-hidden", "true");
    // Ela fica depois do botão, onde o "..." estaria.
    expect(within(omie).getByRole("link").compareDocumentPosition(vaga) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A linha com o "..." não tem vaga.
    expect(within(bling).getByRole("button", { name: "Mais ações do Bling" })).toBeInTheDocument();
    expect(within(bling).queryByTestId("integration-sistema-vaga-do-menu")).toBeNull();
  });

  it("sem nenhuma linha com o “...”, nenhuma vaga", async () => {
    banco.linhas.push(omieFaltando(), linha({}), gestorDesligado());
    montar();
    await assentar();
    expect(screen.getAllByTestId("integration-sistema")).toHaveLength(3);
    expect(screen.queryByTestId("integration-sistema-vaga-do-menu")).toBeNull();
  });

  it("a vaga tem a largura do “...” e some na lista estreita", () => {
    const css = lerCss("components/settings/sistemas/SistemasDaEmpresa.module.css");
    expect(bloco(css, ".vagaDoMenu")).toMatch(/width:\s*var\(--via-controle-compacto\)/);
    const estreita = css.slice(css.indexOf("@container sistemas (max-width: 520px)"));
    expect(estreita).not.toBe(css);
    expect(bloco(estreita, ".vagaDoMenu")).toMatch(/display:\s*none/);
  });

  it("C11: sem a tabela no banco, diz que a parte está sendo preparada e não leva à conversa", async () => {
    banco.semTabela = true;
    montar();
    await assentar();
    expect(screen.queryByRole("link", { name: "Conectar meu sistema" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Conectar outro sistema" })).toBeNull();
    expect(screen.getByTestId("integrations-sistemas-preparando")).toHaveTextContent("Esta parte ainda está sendo preparada. Volte em breve.");
    expect(screen.queryByTestId("integration-sistemas-lista")).toBeNull();
  });

  it("no tamanho das outras telas: nada de botão de 56 nem texto de 18", async () => {
    banco.linhas.push(omieFaltando(), ligadaPelaConversa());
    montar();
    await assentar();
    const cartao = screen.getByTestId("integration-sistemas");
    expect(cartao.querySelector('[style*="56"]')).toBeNull();
    expect(cartao.querySelector('.text-lg, [class*="text-[1.375rem]"]')).toBeNull();
    for (const botao of cartao.querySelectorAll("a[data-tamanho], button[data-tamanho]")) {
      expect(botao.getAttribute("data-tamanho")).not.toBe("grande");
    }
  });

  // B2: o dono desliga a conexão daqui, com a confirmação em palavras simples. Só a conexão desta jornada (a do Studio, não).
  it("B2: o “...” da conexão da conversa tem Desconectar, que pede confirmação, chama conexao desconectar e a lista se atualiza (C12)", async () => {
    banco.linhas.push(ligadaPelaConversa(), linha({ id: "00000000-0000-4000-8000-0000000000a9", nome: "Tiny", sistema: "tiny", origem: "studio", segredo: null }));
    invocar.fn = vi.fn(async () => {
      // O servidor desliga: a linha fica desconectada.
      banco.linhas[0].status = "desconectada";
      return { data: { ok: true }, error: null };
    });
    montar();
    await assentar();
    const itens = screen.getAllByTestId("integration-sistema");
    const bling = itens.find((l) => l.textContent?.includes("Bling"))!;
    const tiny = itens.find((l) => l.textContent?.includes("Tiny"))!;
    // A conexão do Studio não desconecta daqui: nada de "...".
    expect(within(tiny).queryByRole("button", { name: /Mais ações/ })).toBeNull();
    expect(within(tiny).getByRole("link", { name: "Gerenciar a conexão do Tiny" })).toBeInTheDocument();

    const mais = await escolherDesconectar(bling, "Bling");
    const confirmar = within(bling).getByTestId("integration-sistema-confirmar");
    expect(confirmar).toHaveAccessibleName(
      "Desconectar o Bling? A IA para de ver os seus clientes e produtos do Bling e para de lançar vendas lá. Nada é apagado no Bling.",
    );
    // O foco vai para o "Desconectar" da confirmação (e não volta ao "...").
    expect(document.activeElement).toBe(within(confirmar).getByTestId("integration-sistema-desconectar-sim"));
    expect(invocar.fn).not.toHaveBeenCalled();

    // Cancelar fecha e devolve o foco ao "...".
    fireEvent.click(within(confirmar).getByTestId("integration-sistema-desconectar-cancelar"));
    expect(within(bling).queryByTestId("integration-sistema-confirmar")).toBeNull();
    expect(document.activeElement).toBe(mais);

    await escolherDesconectar(bling, "Bling");
    await act(async () => { fireEvent.click(screen.getByTestId("integration-sistema-desconectar-sim")); });
    expect(invocar.fn).toHaveBeenCalledWith("conexao", { body: { action: "desconectar", ferramenta_id: "00000000-0000-4000-8000-0000000000a1" } });
    await assentar();
    await waitFor(() => expect(screen.getAllByTestId("integration-sistema").find((l) => l.textContent?.includes("Bling"))).toHaveTextContent("Desconectado"));
    expect(screen.queryByRole("button", { name: "Mais ações do Bling" })).toBeNull();
    expect(screen.queryByTestId("integration-sistema-confirmar")).toBeNull();
    // Desconectado, a linha oferece ligar de novo.
    expect(screen.getByRole("link", { name: "Conectar de novo o Bling" })).toBeInTheDocument();
  });

  it("N3: depois de Desconectar, o foco vai para o título do cartão (não cai no body)", async () => {
    banco.linhas.push(ligadaPelaConversa());
    invocar.fn = vi.fn(async () => {
      banco.linhas[0].status = "desconectada";
      return { data: { ok: true }, error: null };
    });
    montar();
    await assentar();
    // A região do aviso já existe, vazia: o leitor de tela só lê o que muda numa região que já estava lá.
    const aviso = screen.getByTestId("integration-sistemas-aviso");
    expect(aviso).toHaveAttribute("role", "status");
    expect(aviso).toHaveAttribute("aria-live", "polite");
    expect(aviso).toBeEmptyDOMElement();
    await escolherDesconectar(screen.getByTestId("integration-sistema"), "Bling");
    expect(aviso).toBeEmptyDOMElement();
    await act(async () => { fireEvent.click(screen.getByTestId("integration-sistema-desconectar-sim")); });
    await assentar();
    await waitFor(() => expect(screen.queryByTestId("integration-sistema-confirmar")).toBeNull());
    const titulo = screen.getByRole("heading", { name: "Sistemas da sua empresa" });
    expect(document.activeElement).toBe(titulo);
    expect(document.activeElement).not.toBe(document.body);
    // E o leitor de tela ouve que deu certo.
    expect(screen.getByTestId("integration-sistemas-aviso")).toHaveTextContent("O Bling foi desconectado.");
  });

  it("sem nome, o aviso diz “O seu sistema foi desconectado.”", async () => {
    banco.linhas.push(linha({ segredo: "conexao_00000000", nome: null, sistema: null }));
    invocar.fn = vi.fn(async () => {
      banco.linhas[0].status = "desconectada";
      return { data: { ok: true }, error: null };
    });
    montar();
    await assentar();
    await escolherDesconectar(screen.getByTestId("integration-sistema"), "seu sistema");
    await act(async () => { fireEvent.click(screen.getByTestId("integration-sistema-desconectar-sim")); });
    await assentar();
    await waitFor(() => expect(screen.getByTestId("integration-sistemas-aviso")).toHaveTextContent("O seu sistema foi desconectado."));
  });

  it("o mesmo aviso de novo também é lido: a região se esvazia antes de cada aviso", async () => {
    banco.linhas.push(ligadaPelaConversa());
    invocar.fn = vi.fn(async () => {
      banco.linhas[0].status = "desconectada";
      return { data: { ok: true }, error: null };
    });
    montar();
    await assentar();
    const aviso = screen.getByTestId("integration-sistemas-aviso");
    await escolherDesconectar(screen.getByTestId("integration-sistema"), "Bling");
    await act(async () => { fireEvent.click(screen.getByTestId("integration-sistema-desconectar-sim")); });
    await assentar();
    await waitFor(() => expect(aviso).toHaveTextContent("O Bling foi desconectado."));

    // Ligado de novo pela conversa, e desligado outra vez daqui.
    banco.linhas[0].status = "conectada";
    await act(async () => { await relerFerramentas("org-1"); });
    await assentar();
    await escolherDesconectar(screen.getByTestId("integration-sistema"), "Bling");
    let soltar = () => {};
    banco.segurarProximaLeitura = new Promise<void>((r) => { soltar = r; });
    await act(async () => { fireEvent.click(screen.getByTestId("integration-sistema-desconectar-sim")); });
    await assentar();
    // Enquanto a lista é relida, a região fica vazia; depois, o mesmo texto volta e é lido de novo.
    expect(aviso.textContent).toBe("");
    soltar();
    await assentar();
    await waitFor(() => expect(aviso).toHaveTextContent("O Bling foi desconectado."));
  });

  it("a linha relida no meio (outra aba desconectou): a confirmação fecha, o foco vai ao título e ela não volta sozinha", async () => {
    banco.linhas.push(ligadaPelaConversa());
    montar();
    await assentar();
    await escolherDesconectar(screen.getByTestId("integration-sistema"), "Bling");
    expect(screen.getByTestId("integration-sistema-confirmar")).toBeInTheDocument();

    // Outra aba desconectou: a lista relida traz a linha desconectada.
    banco.linhas[0].status = "desconectada";
    await act(async () => { await relerFerramentas("org-1"); });
    await assentar();
    expect(screen.getByTestId("integration-sistema")).toHaveTextContent("Desconectado");
    expect(screen.queryByTestId("integration-sistema-confirmar")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Sistemas da sua empresa" }));

    // A conversa liga de novo: o "..." volta, a confirmação não.
    banco.linhas[0].status = "conectada";
    await act(async () => { await relerFerramentas("org-1"); });
    await assentar();
    expect(screen.getByTestId("integration-sistema")).toHaveTextContent("Conectado");
    expect(screen.getByRole("button", { name: "Mais ações do Bling" })).toBeInTheDocument();
    expect(screen.queryByTestId("integration-sistema-confirmar")).toBeNull();
  });

  it("B2: a falha ao desconectar diz o que houve e deixa tentar de novo", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    banco.linhas.push(ligadaPelaConversa());
    invocar.fn = vi.fn(async () => ({ data: { ok: false, erro: "Não deu" }, error: null }));
    montar();
    await assentar();
    await escolherDesconectar(screen.getByTestId("integration-sistema"), "Bling");
    await act(async () => { fireEvent.click(screen.getByTestId("integration-sistema-desconectar-sim")); });
    expect(await screen.findByTestId("integration-sistema-desconectar-erro")).toHaveTextContent("Não deu para desconectar o Bling agora. Tente de novo em alguns minutos.");
    expect(screen.getByTestId("integration-sistema-desconectar-sim")).toHaveTextContent("Tentar de novo");
    expect(document.activeElement).toBe(screen.getByTestId("integration-sistema-desconectar-sim"));
    expect(screen.getByTestId("integration-sistema-desconectar-cancelar")).toBeEnabled();
  });

  it("escolher Desconectar de novo com a confirmação aberta só devolve o foco a ela", async () => {
    banco.linhas.push(ligadaPelaConversa());
    montar();
    await assentar();
    const item = screen.getByTestId("integration-sistema");
    await escolherDesconectar(item, "Bling");
    await escolherDesconectar(item, "Bling");
    expect(within(item).getAllByTestId("integration-sistema-confirmar")).toHaveLength(1);
    expect(document.activeElement).toBe(within(item).getByTestId("integration-sistema-desconectar-sim"));
  });
});

// B7: quem abre a conversa por aqui não volta aos Primeiros passos, nem com uma marca antiga na aba.
describe("Configurações › Integrações › os links da conversa esquecem os Primeiros passos", () => {
  beforeEach(() => window.sessionStorage.clear());

  it.each([
    ["“Continuar”", () => [omieFaltando()], { name: "Continuar a conexão do Omie" }],
    ["“Gerenciar”", () => [linha({})], { name: "Gerenciar a conexão do Bling" }],
    ["“Conectar de novo”", () => [gestorDesligado()], { name: "Conectar de novo o Gestor Pro" }],
    ["“Conectar outro sistema”", () => [omieFaltando()], { name: "Conectar outro sistema" }],
    ["“Conectar meu sistema”", () => [], { name: "Conectar meu sistema" }],
  ])("%s apaga a ida e a volta antigas", async (_, linhas, alvo) => {
    banco.linhas.push(...linhas());
    montar();
    await assentar();
    abrirConexaoPelosPrimeirosPassos("org-1");
    fireEvent.click(screen.getByRole("link", alvo));
    expect(conexaoVeioDosPrimeirosPassos("org-1")).toBe(false);
    voltarAosPrimeirosPassos("org-1", true);
    fireEvent.click(screen.getByRole("link", alvo));
    expect(voltouDaConversa("org-1")).toBe(false);
  });
});
