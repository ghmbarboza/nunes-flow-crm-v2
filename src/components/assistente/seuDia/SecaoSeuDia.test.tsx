import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  RODAPE_DESLIGAR, RODAPE_RELIGAR, TEXTO_DESLIGADO_SEM_USO, TEXTO_DIA_VAZIO, TEXTO_JANELA_FECHADA,
  rotaDaConversa, type LinhaDoDia, type SeuDia, type TarefaSugerida,
} from "@/lib/assistente/seuDia";
import { pedirRascunho } from "@/lib/assistente/rascunho";
import type { PropsDoCartaoEtapa } from "./CartaoEtapa";
import type { PropsDoCartaoTarefa } from "./CartaoTarefa";
import { ERRO_DO_CARTAO, ERRO_DO_RASCUNHO } from "./regras";
import { SecaoSeuDia, type PropsDaSecaoSeuDia } from "./SecaoSeuDia";

// O rascunho é da T6: aqui, só a resposta simulada.
vi.mock("@/lib/assistente/rascunho", () => ({ pedirRascunho: vi.fn() }));

// Os cartões têm testes próprios; aqui importa que abrem com a ação certa e fecham. Eles vêm
// sob demanda (lazy): depois do clique, o teste espera o cartão com findBy.
const cartoes = vi.hoisted(() => ({
  tarefa: null as PropsDoCartaoTarefa | null,
  etapa: null as PropsDoCartaoEtapa | null,
  /** O cartão de tarefa quebra ao desenhar (como um pedaço do site que não carregou). */
  falhar: false,
}));
vi.mock("./CartaoTarefa", () => ({
  CartaoTarefa: (p: PropsDoCartaoTarefa) => {
    if (cartoes.falhar) throw new Error("Failed to fetch dynamically imported module: CartaoTarefa.js");
    cartoes.tarefa = p;
    return (
      <div data-testid="cartao-tarefa">
        <button type="button" onClick={p.aoCancelar}>Cancelar do cartão</button>
        <button type="button" onClick={p.aoConcluir}>Concluir do cartão</button>
      </div>
    );
  },
}));
vi.mock("./CartaoEtapa", () => ({
  CartaoEtapa: (p: PropsDoCartaoEtapa) => {
    cartoes.etapa = p;
    return (
      <div data-testid="cartao-etapa">
        <button type="button" onClick={p.aoCancelar}>Cancelar do cartão</button>
        <button type="button" onClick={p.aoConcluir}>Concluir do cartão</button>
        <button type="button" onClick={() => p.aoNavegar("/deals?negocio=d1")}>Abrir o negócio do cartão</button>
      </div>
    );
  },
}));

const SUGESTAO: TarefaSugerida = { titulo: "Falar com Carla", quando: "2026-11-20", negocioId: "d1", contatoId: "p1" };
const PREPARAR = "Me ajuda a preparar a reunião Demo Acme de hoje?";
const PODE_FECHAR = "Quais negócios podem fechar este mês para bater a meta?";

const ESPERANDO: LinhaDoDia = {
  tipo: "esperando",
  titulo: "Esperando você",
  itens: [
    {
      id: "c1",
      titulo: "Bruno Lima",
      detalhe: "Esperando há 2 h",
      acoes: [
        { tipo: "rascunho", rotulo: "Sugerir resposta", conversaId: "c1" },
        { tipo: "navegar", rotulo: "Responder", rota: rotaDaConversa("c1") },
      ],
    },
  ],
  acoes: [{ tipo: "navegar", rotulo: "Ver conversas", rota: "/whatsapp" }],
};
const REUNIOES: LinhaDoDia = {
  tipo: "reunioes",
  titulo: "Reuniões de hoje",
  itens: [
    { id: "r1", titulo: "10:00 Demo Acme", detalhe: null, acoes: [{ tipo: "perguntar", rotulo: "Preparar", pergunta: PREPARAR }] },
  ],
  acoes: [],
};
const TAREFAS: LinhaDoDia = {
  tipo: "tarefas",
  titulo: "Tarefas",
  itens: [{ id: "t1", titulo: "Enviar proposta", detalhe: "Atrasada desde ontem", acoes: [] }],
  acoes: [{ tipo: "navegar", rotulo: "Ver tarefas", rota: "/tasks" }],
};
const PARADOS: LinhaDoDia = {
  tipo: "parados",
  titulo: "Negócios parados",
  itens: [
    {
      id: "d1",
      titulo: "Contrato Acme",
      detalhe: "R$ 12.500,00 · 9 dias sem movimento",
      acoes: [
        { tipo: "rascunho", rotulo: "Escrever follow-up", conversaId: "c9" },
        { tipo: "criar_tarefa", rotulo: "Criar tarefa", sugestao: SUGESTAO },
        { tipo: "mover_etapa", rotulo: "Mover etapa", negocioId: "d1", funilId: "f1", etapaId: "e2" },
      ],
    },
  ],
  acoes: [],
};
const META: LinhaDoDia = {
  tipo: "meta",
  titulo: "Meta do mês",
  itens: [{ id: "g1", titulo: "Faltam R$ 5.000,00", detalhe: null, acoes: [] }],
  acoes: [{ tipo: "perguntar", rotulo: "Ver o que pode fechar", pergunta: PODE_FECHAR }],
};

const SEU_DIA: SeuDia = {
  dia: "2026-11-20",
  saudacao: "Bom dia, Ana. Hoje:",
  linhas: [ESPERANDO, REUNIOES, TAREFAS, PARADOS, META],
  pendentes: 3,
};

function montar(mudar: Partial<PropsDaSecaoSeuDia> = {}) {
  const aoUsar = vi.fn();
  const aoNavegar = vi.fn();
  const aoPerguntar = vi.fn();
  const aoAlternarAbertura = vi.fn();
  const props: PropsDaSecaoSeuDia = {
    seuDia: SEU_DIA,
    carregando: false,
    erro: null,
    primeiroNome: "Ana",
    desligado: null,
    aoUsar,
    aoNavegar,
    aoPerguntar,
    aoAlternarAbertura,
    ...mudar,
  };
  const tela = render(<SecaoSeuDia {...props} />);
  return { aoUsar, aoNavegar, aoPerguntar, aoAlternarAbertura, ...tela };
}

/** O item pelo título, para achar os botões dele. */
const item = (titulo: string) => screen.getByText(titulo).closest("li") as HTMLElement;

/** Uma promessa que o teste resolve na hora que quiser. */
function adiada<T>() {
  let resolver!: (v: T) => void;
  const promessa = new Promise<T>((r) => {
    resolver = r;
  });
  return { promessa, resolver };
}

/** A primeira chamada de `a` veio antes da primeira de `b`. */
type ComChamadas = { mock: { invocationCallOrder: number[] } };
const antes = (a: ComChamadas, b: ComChamadas) =>
  expect(a.mock.invocationCallOrder[0]).toBeLessThan(b.mock.invocationCallOrder[0]);

beforeEach(() => {
  vi.mocked(pedirRascunho).mockReset();
  cartoes.tarefa = null;
  cartoes.etapa = null;
  cartoes.falhar = false;
});

describe("SecaoSeuDia: o dia", () => {
  it("a saudação do resumo, as linhas na ordem e cada item com título, detalhe e ações", () => {
    montar();
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Bom dia, Ana. Hoje:");
    expect(screen.getAllByTestId("seu-dia-linha").map((l) => l.getAttribute("data-tipo"))).toEqual([
      "esperando", "reunioes", "tarefas", "parados", "meta",
    ]);
    expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual([
      "Esperando você", "Reuniões de hoje", "Tarefas", "Negócios parados", "Meta do mês",
    ]);

    const bruno = item("Bruno Lima");
    expect(within(bruno).getByText("Esperando há 2 h")).toBeInTheDocument();
    expect(within(bruno).getAllByRole("button").map((b) => b.textContent)).toEqual(["Sugerir resposta", "Responder"]);
    expect(within(bruno).getByRole("group", { name: "Bruno Lima" })).toBeInTheDocument();

    const acme = item("Contrato Acme");
    expect(within(acme).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Escrever follow-up", "Criar tarefa", "Mover etapa",
    ]);
    // Sem detalhe, nenhum parágrafo vazio.
    expect(item("10:00 Demo Acme").querySelectorAll("p")).toHaveLength(1);
  });

  it("segue a ordem que vem no resumo", () => {
    montar({ seuDia: { ...SEU_DIA, linhas: [META, TAREFAS, ESPERANDO] } });
    expect(screen.getAllByTestId("seu-dia-linha").map((l) => l.getAttribute("data-tipo"))).toEqual([
      "meta", "tarefas", "esperando",
    ]);
  });

  it("as ações da linha ficam depois dos itens", () => {
    montar();
    const tarefas = screen.getAllByTestId("seu-dia-linha")[2];
    const verTarefas = within(tarefas).getByRole("button", { name: "Ver tarefas" });
    expect(within(tarefas).getByRole("group", { name: "Tarefas" })).toContainElement(verTarefas);
    expect(
      within(tarefas).getByText("Enviar proposta").compareDocumentPosition(verTarefas) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("com o dia cheio, sem o texto do dia vazio", () => {
    montar();
    expect(screen.queryByText(TEXTO_DIA_VAZIO)).toBeNull();
  });

  it("dia vazio: a saudação e o texto do dia vazio, com o rodapé", () => {
    montar({ seuDia: { ...SEU_DIA, linhas: [], pendentes: 0 } });
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Bom dia, Ana. Hoje:");
    expect(screen.getByTestId("seu-dia-vazio")).toHaveTextContent(TEXTO_DIA_VAZIO);
    expect(screen.queryAllByTestId("seu-dia-linha")).toHaveLength(0);
    expect(screen.getByRole("button", { name: RODAPE_DESLIGAR })).toBeInTheDocument();
  });

  it("dia só com a meta: o texto do dia vazio e a meta embaixo; com reunião, sem o texto", () => {
    const { unmount } = montar({ seuDia: { ...SEU_DIA, linhas: [META], pendentes: 0 } });
    expect(screen.getByText(TEXTO_DIA_VAZIO)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "Meta do mês" })).toBeInTheDocument();
    unmount();

    montar({ seuDia: { ...SEU_DIA, linhas: [REUNIOES], pendentes: 0 } });
    expect(screen.queryByText(TEXTO_DIA_VAZIO)).toBeNull();
  });
});

describe("SecaoSeuDia: carregando, erro e sem resumo", () => {
  it("carregando: um esqueleto da seção, sem saudação nem rodapé", () => {
    montar({ seuDia: null, carregando: true });
    const esqueleto = screen.getByTestId("seu-dia-esqueleto");
    expect(esqueleto).toHaveAttribute("aria-busy", "true");
    expect(within(esqueleto).getByRole("status")).toHaveTextContent("Carregando o seu dia");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("carregando com o resumo já lido: mostra o resumo, sem piscar o esqueleto", () => {
    montar({ carregando: true });
    expect(screen.queryByTestId("seu-dia-esqueleto")).toBeNull();
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Bom dia, Ana. Hoje:");
  });

  it("erro: só a saudação de hoje, mesmo com um resumo antigo", () => {
    montar({ erro: new Error("falhou") });
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Oi, Ana. Em que posso te ajudar?");
    expect(screen.queryAllByTestId("seu-dia-linha")).toHaveLength(0);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByTestId("seu-dia-esqueleto")).toBeNull();
  });

  it("erro sem nome: a saudação sem o nome", () => {
    montar({ erro: new Error("falhou"), primeiroNome: null });
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Oi. Em que posso te ajudar?");
  });

  it("sem resumo e sem carregar: a saudação de hoje", () => {
    montar({ seuDia: null });
    expect(screen.getByTestId("seu-dia-saudacao-de-hoje")).toHaveTextContent("Oi, Ana. Em que posso te ajudar?");
  });
});

describe("SecaoSeuDia: o rodapé", () => {
  it("abertura ligada: 'Não abrir sozinho' alterna, sem contar como uso", () => {
    const { aoAlternarAbertura, aoUsar } = montar();
    fireEvent.click(screen.getByRole("button", { name: RODAPE_DESLIGAR }));
    expect(aoAlternarAbertura).toHaveBeenCalledTimes(1);
    expect(aoUsar).not.toHaveBeenCalled();
    expect(screen.queryByText(TEXTO_DESLIGADO_SEM_USO)).toBeNull();
  });

  it("desligada pela pessoa: 'Abrir sozinho todo dia', sem o aviso de falta de uso", () => {
    const { aoAlternarAbertura } = montar({ desligado: "pessoa" });
    expect(screen.queryByRole("button", { name: RODAPE_DESLIGAR })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: RODAPE_RELIGAR }));
    expect(aoAlternarAbertura).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(TEXTO_DESLIGADO_SEM_USO)).toBeNull();
  });

  it("desligada por falta de uso: o aviso antes do 'Abrir sozinho todo dia'", () => {
    montar({ desligado: "sem_uso" });
    const aviso = screen.getByText(TEXTO_DESLIGADO_SEM_USO);
    const religar = screen.getByRole("button", { name: RODAPE_RELIGAR });
    expect(aviso.compareDocumentPosition(religar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("o rodapé fica por último, depois das linhas", () => {
    montar();
    const botoes = screen.getAllByRole("button");
    expect(botoes[botoes.length - 1]).toHaveTextContent(RODAPE_DESLIGAR);
  });
});

describe("SecaoSeuDia: as ações", () => {
  it("'Responder' (rota de conversa) marca o uso e fecha o painel", () => {
    const { aoUsar, aoNavegar } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Responder" }));
    expect(aoNavegar).toHaveBeenCalledWith(rotaDaConversa("c1"), { fecharPainel: true });
    antes(aoUsar, aoNavegar);
  });

  it("'Ver tarefas' e 'Ver conversas' navegam sem fechar o painel", () => {
    const { aoUsar, aoNavegar } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Ver tarefas" }));
    expect(aoNavegar).toHaveBeenLastCalledWith("/tasks", { fecharPainel: false });
    fireEvent.click(screen.getByRole("button", { name: "Ver conversas" }));
    expect(aoNavegar).toHaveBeenLastCalledWith("/whatsapp", { fecharPainel: false });
    expect(aoUsar).toHaveBeenCalledTimes(2);
    antes(aoUsar, aoNavegar);
  });

  it("'Preparar' e 'Ver o que pode fechar' mandam a pergunta pronta, depois de marcar o uso", () => {
    const { aoUsar, aoPerguntar, aoNavegar } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Preparar" }));
    expect(aoPerguntar).toHaveBeenLastCalledWith(PREPARAR);
    antes(aoUsar, aoPerguntar);
    fireEvent.click(screen.getByRole("button", { name: "Ver o que pode fechar" }));
    expect(aoPerguntar).toHaveBeenLastCalledWith(PODE_FECHAR);
    expect(aoNavegar).not.toHaveBeenCalled();
  });

  it("'Criar tarefa' marca o uso e abre o cartão com a sugestão; de novo, fecha", async () => {
    const { aoUsar } = montar();
    const botao = screen.getByRole("button", { name: "Criar tarefa" });
    expect(botao).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(botao);
    expect(aoUsar).toHaveBeenCalledTimes(1);
    expect(await within(item("Contrato Acme")).findByTestId("cartao-tarefa")).toBeInTheDocument();
    expect(cartoes.tarefa).toMatchObject({ titulo: "Criar tarefa", sugestao: SUGESTAO });
    expect(botao).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(botao.getAttribute("aria-controls")!)).toContainElement(screen.getByTestId("cartao-tarefa"));

    fireEvent.click(botao);
    expect(screen.queryByTestId("cartao-tarefa")).toBeNull();
    expect(botao).toHaveAttribute("aria-expanded", "false");
  });

  it("'Mover etapa' marca o uso e abre o cartão do negócio; um cartão por vez", async () => {
    const { aoUsar } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));
    await screen.findByTestId("cartao-tarefa");
    fireEvent.click(screen.getByRole("button", { name: "Mover etapa" }));
    expect(aoUsar).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("cartao-tarefa")).toBeNull();
    expect(await screen.findByTestId("cartao-etapa")).toBeInTheDocument();
    expect(cartoes.etapa).toMatchObject({ titulo: "Mover etapa", negocioId: "d1", funilId: "f1", etapaId: "e2" });
  });

  it("cancelar o cartão fecha e devolve o foco ao botão que o abriu", async () => {
    montar();
    const botao = screen.getByRole("button", { name: "Mover etapa" });
    fireEvent.click(botao);
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar do cartão" }));
    expect(screen.queryByTestId("cartao-etapa")).toBeNull();
    expect(botao).toHaveFocus();
  });

  it("concluir o cartão fecha e leva o foco ao topo do Seu dia (o item vai sumir)", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));
    const concluir = await screen.findByRole("button", { name: "Concluir do cartão" });
    concluir.focus();
    fireEvent.click(concluir);
    expect(screen.queryByTestId("cartao-tarefa")).toBeNull();
    expect(screen.getByRole("heading", { level: 3 })).toHaveFocus();
  });

  it("o cartão que termina de gravar depois de outro abrir não fecha o novo", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));
    await screen.findByTestId("cartao-tarefa");
    const concluirTarefa = cartoes.tarefa!.aoConcluir;
    fireEvent.click(screen.getByRole("button", { name: "Mover etapa" }));
    expect(screen.queryByTestId("cartao-tarefa")).toBeNull();
    await screen.findByTestId("cartao-etapa");
    act(() => concluirTarefa());
    expect(screen.getByTestId("cartao-etapa")).toBeInTheDocument();
  });

  it("concluir com o foco em outro lugar (a pessoa saiu do cartão enquanto gravava) não rouba o foco", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));
    const concluir = await screen.findByRole("button", { name: "Concluir do cartão" });
    const responder = screen.getByRole("button", { name: "Responder" });
    responder.focus();
    fireEvent.click(concluir);
    expect(screen.queryByTestId("cartao-tarefa")).toBeNull();
    expect(responder).toHaveFocus();
  });

  it("'Abrir o negócio' do cartão de etapa marca o uso e abre a janela do negócio, fechando o painel (ela é modal)", async () => {
    const { aoUsar, aoNavegar } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Mover etapa" }));
    fireEvent.click(await screen.findByRole("button", { name: "Abrir o negócio do cartão" }));
    expect(aoNavegar).toHaveBeenCalledWith("/deals?negocio=d1", { fecharPainel: true });
    expect(aoUsar).toHaveBeenCalledTimes(2);
    antes(aoUsar, aoNavegar);
  });

  it("o cartão que não abre (o pedaço do site não carregou) mostra o aviso com o Fechar, e o resto do Seu dia segue", async () => {
    const erroDoConsole = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      cartoes.falhar = true;
      montar();
      const botao = screen.getByRole("button", { name: "Criar tarefa" });
      fireEvent.click(botao);
      const aviso = await within(item("Contrato Acme")).findByRole("alert");
      expect(aviso).toHaveTextContent(ERRO_DO_CARTAO);
      expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Bom dia, Ana. Hoje:");
      expect(screen.getByRole("button", { name: "Responder" })).toBeInTheDocument();
      // O outro cartão do mesmo item abre com o próprio limite: a falha de um não passa ao outro.
      fireEvent.click(screen.getByRole("button", { name: "Mover etapa" }));
      expect(await screen.findByTestId("cartao-etapa")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
      // De volta ao que falha: o Fechar fecha o lugar dele e devolve o foco a quem o abriu.
      fireEvent.click(botao);
      const deNovo = await within(item("Contrato Acme")).findByRole("alert");
      const fechar = within(deNovo).getByRole("button", { name: "Fechar" });
      fechar.focus();
      fireEvent.click(fechar);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(botao).toHaveAttribute("aria-expanded", "false");
      expect(botao).toHaveFocus();
    } finally {
      erroDoConsole.mockRestore();
    }
  });
});

describe("SecaoSeuDia: o 'Mais N.' da linha", () => {
  const conversa = (id: string) => ({ id, titulo: `Cliente ${id}`, detalhe: null, acoes: [] });

  it("com mais itens do que a lista mostra, a linha diz quantos faltam, antes das ações dela", () => {
    const esperando: LinhaDoDia = { ...ESPERANDO, itens: ["c1", "c2", "c3", "c4", "c5"].map(conversa), total: 8 };
    montar({ seuDia: { ...SEU_DIA, linhas: [esperando, TAREFAS] } });
    const linha = screen.getAllByTestId("seu-dia-linha")[0];
    expect(within(linha).getAllByTestId("seu-dia-item")).toHaveLength(5);
    const mais = within(linha).getByTestId("seu-dia-mais");
    expect(mais).toHaveTextContent(/^Mais 3\.$/);
    const verConversas = within(linha).getByRole("button", { name: "Ver conversas" });
    expect(mais.compareDocumentPosition(verConversas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(linha).getAllByTestId("seu-dia-item")[4].compareDocumentPosition(mais) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Só nessa linha: a de tarefas mostra tudo o que tem.
    expect(within(screen.getAllByTestId("seu-dia-linha")[1]).queryByTestId("seu-dia-mais")).toBeNull();
  });

  it("sem o total, ou com o total igual ao que a lista mostra, nada a mais", () => {
    const tarefas: LinhaDoDia = { ...TAREFAS, total: 1 };
    montar({ seuDia: { ...SEU_DIA, linhas: [ESPERANDO, tarefas] } });
    expect(screen.queryByTestId("seu-dia-mais")).toBeNull();
  });
});

describe("SecaoSeuDia: o rascunho", () => {
  it("com o texto: marca o uso, pede o rascunho e abre a conversa com o texto no state, fechando o painel", async () => {
    vi.mocked(pedirRascunho).mockResolvedValue({ rascunho: "Oi, Bruno! Consegue falar hoje?" });
    const { aoUsar, aoNavegar } = montar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sugerir resposta" }));
    });
    expect(pedirRascunho).toHaveBeenCalledWith("c1");
    expect(aoNavegar).toHaveBeenCalledWith(rotaDaConversa("c1"), {
      fecharPainel: true,
      state: { rascunho: { conversaId: "c1", texto: "Oi, Bruno! Consegue falar hoje?" } },
    });
    expect(aoUsar.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(pedirRascunho).mock.invocationCallOrder[0]);
  });

  it("enquanto pede, o botão fica ocupado, um segundo clique não pede de novo e o outro rascunho espera", async () => {
    const { promessa, resolver } = adiada<{ rascunho: string }>();
    vi.mocked(pedirRascunho).mockReturnValue(promessa);
    montar();
    const sugerir = screen.getByRole("button", { name: "Sugerir resposta" });
    await act(async () => {
      fireEvent.click(sugerir);
    });
    expect(sugerir).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Escrever follow-up" })).toBeDisabled();
    fireEvent.click(sugerir);
    expect(pedirRascunho).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolver({ rascunho: "Oi!" });
    });
    expect(sugerir).not.toHaveAttribute("aria-busy");
    expect(screen.getByRole("button", { name: "Escrever follow-up" })).toBeEnabled();
  });

  it("janela fechada: o item diz o motivo e oferece 'Abrir conversa', sem navegar sozinho", async () => {
    vi.mocked(pedirRascunho).mockResolvedValue({ janela_fechada: true });
    const { aoUsar, aoNavegar } = montar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sugerir resposta" }));
    });
    const bruno = item("Bruno Lima");
    expect(within(bruno).getByText(TEXTO_JANELA_FECHADA)).toBeInTheDocument();
    expect(aoNavegar).not.toHaveBeenCalled();
    // O rascunho sai; o foco vai para o "Abrir conversa".
    expect(within(bruno).queryByRole("button", { name: "Sugerir resposta" })).toBeNull();
    const abrir = within(bruno).getByRole("button", { name: "Abrir conversa" });
    expect(abrir).toHaveFocus();

    fireEvent.click(abrir);
    expect(aoNavegar).toHaveBeenCalledWith(rotaDaConversa("c1"), { fecharPainel: true });
    expect(aoUsar).toHaveBeenCalledTimes(2);
  });

  it("janela fechada com o foco em outro lugar: o foco fica onde a pessoa está", async () => {
    const { promessa, resolver } = adiada<{ janela_fechada: true }>();
    vi.mocked(pedirRascunho).mockReturnValue(promessa);
    montar();
    const sugerir = screen.getByRole("button", { name: "Sugerir resposta" });
    sugerir.focus();
    await act(async () => {
      fireEvent.click(sugerir);
    });
    const preparar = screen.getByRole("button", { name: "Preparar" });
    preparar.focus();
    await act(async () => {
      resolver({ janela_fechada: true });
    });
    expect(screen.getByRole("button", { name: "Abrir conversa" })).not.toHaveFocus();
    expect(preparar).toHaveFocus();
  });

  it("janela fechada com o foco no botão do rascunho: o foco vai para o 'Abrir conversa'", async () => {
    vi.mocked(pedirRascunho).mockResolvedValue({ janela_fechada: true });
    montar();
    const sugerir = screen.getByRole("button", { name: "Sugerir resposta" });
    sugerir.focus();
    await act(async () => {
      fireEvent.click(sugerir);
    });
    expect(screen.getByRole("button", { name: "Abrir conversa" })).toHaveFocus();
  });

  it("erro: o texto do erro no item, sem navegar; tentar de novo limpa o erro", async () => {
    vi.mocked(pedirRascunho).mockRejectedValueOnce(new Error("A cota do assistente acabou por hoje."));
    const { aoNavegar } = montar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Escrever follow-up" }));
    });
    const acme = item("Contrato Acme");
    expect(within(acme).getByRole("alert")).toHaveTextContent("A cota do assistente acabou por hoje.");
    expect(aoNavegar).not.toHaveBeenCalled();
    const escrever = within(acme).getByRole("button", { name: "Escrever follow-up" });
    expect(escrever).not.toHaveAttribute("aria-busy");

    vi.mocked(pedirRascunho).mockReturnValueOnce(new Promise(() => {}));
    await act(async () => {
      fireEvent.click(escrever);
    });
    expect(within(acme).queryByText("A cota do assistente acabou por hoje.")).toBeNull();
    expect(pedirRascunho).toHaveBeenLastCalledWith("c9");
  });

  it("erro sem mensagem, ou rascunho vazio: o texto padrão", async () => {
    vi.mocked(pedirRascunho).mockRejectedValueOnce("sem forma de erro");
    const { aoNavegar } = montar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sugerir resposta" }));
    });
    expect(within(item("Bruno Lima")).getByRole("alert")).toHaveTextContent(ERRO_DO_RASCUNHO);

    vi.mocked(pedirRascunho).mockResolvedValueOnce({ rascunho: "   " });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Escrever follow-up" }));
    });
    expect(within(item("Contrato Acme")).getByRole("alert")).toHaveTextContent(ERRO_DO_RASCUNHO);
    expect(aoNavegar).not.toHaveBeenCalled();
  });

  it("o rascunho que chega depois de o painel fechar não abre a conversa", async () => {
    const { promessa, resolver } = adiada<{ rascunho: string }>();
    vi.mocked(pedirRascunho).mockReturnValue(promessa);
    const { aoNavegar, unmount } = montar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sugerir resposta" }));
    });
    unmount();
    await act(async () => {
      resolver({ rascunho: "Oi!" });
    });
    expect(aoNavegar).not.toHaveBeenCalled();
  });
});
