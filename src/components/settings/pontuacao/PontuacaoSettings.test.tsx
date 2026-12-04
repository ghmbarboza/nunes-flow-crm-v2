import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import type { ScoringRule } from "@/hooks/useLeadScoring";
import { DURACAO_DO_DESTAQUE } from "@/hooks/useResultadoNaLista";
import PontuacaoSettings from "./PontuacaoSettings";

const h = vi.hoisted(() => ({
  regras: [] as unknown[] | undefined,
  carregando: false,
  erro: null as Error | null,
  refetch: vi.fn(),
  ligar: vi.fn(),
  salvar: vi.fn(),
  excluir: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useActiveChannels", () => ({ useActiveChannels: () => ({ channels: ["whatsapp"], isLoading: false }) }));
vi.mock("@/hooks/useLeadScoring", async (original) => ({
  ...(await original<typeof import("@/hooks/useLeadScoring")>()),
  useScoringRules: () => ({ data: h.regras, isLoading: h.carregando, error: h.erro, refetch: h.refetch }),
  useSaveScoringRule: () => ({ mutate: h.salvar, mutateAsync: h.salvar, isPending: false }),
  useToggleScoringRule: () => ({ mutate: h.ligar, mutateAsync: h.ligar, isPending: false }),
  useDeleteScoringRule: () => ({ mutateAsync: h.excluir, isPending: false }),
}));

function regra(parcial: Partial<ScoringRule>): ScoringRule {
  return {
    id: "r0",
    org_id: "o",
    label: "Regra",
    event_type: "message_received",
    channel: null,
    points: 10,
    is_active: true,
    created_at: "2026-11-01T12:00:00Z",
    ...parcial,
  };
}

const MENSAGEM = regra({ id: "r1", label: "Mandou mensagem", event_type: "message_received", channel: "whatsapp", points: 10 });
// A regra da IA gravada com canal (só por SQL): a function pontua sem canal, e ela não vale.
const IA = regra({ id: "r2", label: "Qualificado pela IA", event_type: "ai_qualified", channel: "instagram", points: 20 });
const ANTIGA = regra({ id: "r3", label: "Abriu o e-mail", event_type: "email_opened", channel: null, points: -5, is_active: false });

beforeEach(() => {
  vi.clearAllMocks();
  h.regras = [MENSAGEM, IA, ANTIGA];
  h.carregando = false;
  h.erro = null;
  h.excluir.mockReset().mockResolvedValue(undefined);
  h.salvar.mockReset().mockResolvedValue(undefined);
  h.ligar.mockReset().mockResolvedValue(undefined);
});

function montar() {
  return render(
    <MemoryRouter>
      <PontuacaoSettings />
    </MemoryRouter>,
  );
}

/** A tela abaixo de 900 px: a Tabela vira lista. */
function noCelular() {
  const original = window.matchMedia;
  window.matchMedia = ((consulta: string) => ({
    matches: consulta === CONSULTA_DO_CELULAR,
    media: consulta,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

const linhas = () => screen.getAllByTestId("regra-linha");
const linhaDe = (nome: string) => linhas().find((l) => l.textContent?.includes(nome))!;

/** Abre o "..." da regra e escolhe um item. */
async function escolherNoMenu(nome: string, item: "regra-editar" | "regra-excluir") {
  fireEvent.keyDown(screen.getByRole("button", { name: `Ações da regra ${nome}` }), { key: "Enter" });
  fireEvent.click(await screen.findByTestId(item));
}

describe("PontuacaoSettings: a lista", () => {
  it("a seção Regras: h2, a frase de apoio, Nova regra e o link para os contatos pela pontuação", () => {
    montar();
    expect(screen.getByRole("heading", { level: 2, name: "Regras" })).toBeInTheDocument();
    expect(screen.getByText("Cada regra soma ou tira pontos do contato quando o evento acontece.")).toBeInTheDocument();
    expect(screen.getByTestId("regra-nova")).toHaveTextContent("Nova regra");
    const link = screen.getByRole("link", { name: "Ver os contatos pela pontuação" });
    expect(link).toHaveAttribute("href", "/contacts?ordem=pontuacao");
  });

  it("as colunas Regra, Quando, Canal, Pontos e Ativa", () => {
    montar();
    const tabela = screen.getByRole("table", { name: "Regras da pontuação" });
    const titulos = within(tabela).getAllByRole("columnheader").map((c) => c.textContent);
    expect(titulos).toEqual(expect.arrayContaining(["Regra", "Quando", "Canal", "Pontos", "Ativa"]));
  });

  it("cada linha: o nome, o evento, o canal e os pontos com o sinal", () => {
    montar();
    const msg = linhaDe("Mandou mensagem");
    expect(msg).toHaveTextContent("Mensagem recebida");
    expect(msg).toHaveTextContent("WhatsApp");
    expect(msg).toHaveTextContent("+10");
    const antiga = linhaDe("Abriu o e-mail");
    expect(antiga).toHaveTextContent("E-mail aberto");
    expect(antiga).toHaveTextContent("Todos os canais");
    expect(antiga).toHaveTextContent("-5");
  });

  it("a regra da IA gravada com canal mostra o canal gravado e o selo Ainda não pontua", () => {
    montar();
    const ia = linhaDe("Qualificado pela IA");
    expect(ia).toHaveTextContent("A IA qualificou o contato");
    expect(ia).toHaveTextContent("Instagram");
    expect(ia).not.toHaveTextContent("Todos os canais");
    expect(within(ia).getByText("Ainda não pontua")).toBeInTheDocument();
  });

  it("a regra da IA sem canal vale: Todos os canais e sem selo", () => {
    h.regras = [regra({ id: "r8", label: "IA sem canal", event_type: "ai_qualified", channel: null })];
    montar();
    const ia = linhaDe("IA sem canal");
    expect(ia).toHaveTextContent("Todos os canais");
    expect(within(ia).queryByText("Ainda não pontua")).not.toBeInTheDocument();
  });

  it("o selo Ainda não pontua em toda regra que não vale: o evento antigo e a da IA presa a um canal", () => {
    montar();
    expect(within(linhaDe("Abriu o e-mail")).getByText("Ainda não pontua")).toBeInTheDocument();
    expect(within(linhaDe("Qualificado pela IA")).getByText("Ainda não pontua")).toBeInTheDocument();
    expect(within(linhaDe("Mandou mensagem")).queryByText("Ainda não pontua")).not.toBeInTheDocument();
    expect(screen.getAllByText("Ainda não pontua")).toHaveLength(2);
  });

  it("o link para os contatos se alinha ao texto da lista só no computador", () => {
    // A Tabela do computador não tem recuo, e o botão discreto tem: a margem negativa
    // tira o recuo. No celular a lista já tem o mesmo recuo do botão.
    const css = readFileSync(resolve(__dirname, "Pontuacao.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const computador = css.match(/@media \(min-width: 900px\)\s*\{([\s\S]*?\})\s*\}/);
    expect(computador?.[1]).toMatch(/\.verContatos\s*\{[^}]*margin-left:\s*calc\(-1 \* var\(--via-esp-4\)\)/);
    // Fora do @media, nada de margem no link: em 390 ele continua onde está.
    const foraDoMedia = css.replace(/@media[^{]*\{[\s\S]*?\}\s*\}/g, "");
    expect(foraDoMedia).not.toMatch(/\.verContatos\s*\{[^}]*margin/);
    expect(screen.queryByTestId("regra-ver-contatos")).toBeNull();
    montar();
    expect(screen.getByTestId("regra-ver-contatos").className).toMatch(/verContatos/);
  });

  it("sem os nomes antigos da tela", () => {
    const { container } = montar();
    expect(container.textContent).not.toMatch(/Lead Scoring|Score|pts|Rótulo/);
  });
});

describe("PontuacaoSettings: o interruptor", () => {
  it("manda só o ligado, pelo hook do interruptor", async () => {
    montar();
    const chave = screen.getByRole("switch", { name: 'Ativar a regra "Mandou mensagem"' });
    expect(chave).toHaveAttribute("data-testid", "regra-ativa");
    expect(chave).toBeChecked();
    fireEvent.click(chave);
    await waitFor(() => expect(h.ligar).toHaveBeenCalledTimes(1));
    expect(h.ligar.mock.calls[0][0]).toEqual({ id: "r1", ativa: false });
    // O salvar da janela mandaria nome, evento e pontos de novo: não é ele.
    expect(h.salvar).not.toHaveBeenCalled();
  });

  it("a regra da IA gravada com canal: só o ligado vai, e o canal fica como está", async () => {
    montar();
    fireEvent.click(screen.getByRole("switch", { name: 'Ativar a regra "Qualificado pela IA"' }));
    await waitFor(() => expect(h.ligar).toHaveBeenCalledTimes(1));
    const [enviado] = h.ligar.mock.calls[0];
    expect(enviado).toEqual({ id: "r2", ativa: false });
    expect(enviado).not.toHaveProperty("channel");
    expect(enviado).not.toHaveProperty("event_type");
    expect(h.salvar).not.toHaveBeenCalled();
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it("liga a regra desligada", async () => {
    montar();
    const chave = screen.getByRole("switch", { name: 'Ativar a regra "Abriu o e-mail"' });
    expect(chave).not.toBeChecked();
    fireEvent.click(chave);
    await waitFor(() => expect(h.ligar).toHaveBeenCalledWith({ id: "r3", ativa: true }));
  });

  it("a falha avisa", async () => {
    h.ligar.mockRejectedValue(new Error("Sem permissão."));
    montar();
    fireEvent.click(screen.getByRole("switch", { name: 'Ativar a regra "Mandou mensagem"' }));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith('Não foi possível desativar a regra "Mandou mensagem". Tente de novo.'),
    );
  });

  it("duas regras seguidas, a primeira falha: o aviso é da primeira, e a segunda não avisa", async () => {
    // A primeira demora e falha depois que a segunda já foi: o onError do mutate só valeria
    // para a última chamada.
    let falharPrimeira: (e: Error) => void = () => {};
    h.ligar
      .mockImplementationOnce(() => new Promise((_ok, falha) => (falharPrimeira = falha)))
      .mockImplementationOnce(() => Promise.resolve());
    montar();
    fireEvent.click(screen.getByRole("switch", { name: 'Ativar a regra "Mandou mensagem"' }));
    fireEvent.click(screen.getByRole("switch", { name: 'Ativar a regra "Abriu o e-mail"' }));
    await waitFor(() => expect(h.ligar).toHaveBeenCalledTimes(2));
    await act(async () => falharPrimeira(new Error("Sem rede.")));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith('Não foi possível desativar a regra "Mandou mensagem". Tente de novo.'),
    );
    expect(h.toast.error).toHaveBeenCalledTimes(1);
  });

  it("o clique no interruptor não abre a janela da regra", () => {
    montar();
    fireEvent.click(screen.getByRole("switch", { name: 'Ativar a regra "Mandou mensagem"' }));
    expect(screen.queryByTestId("regra-janela")).not.toBeInTheDocument();
  });
});

describe("PontuacaoSettings: excluir", () => {
  it("pede confirmação e só então exclui, sem aviso de sucesso", async () => {
    montar();
    await escolherNoMenu("Mandou mensagem", "regra-excluir");
    const pergunta = await screen.findByTestId("regra-excluir-confirmar");
    expect(within(pergunta).getByText('Excluir a regra "Mandou mensagem"?')).toBeInTheDocument();
    expect(pergunta).toHaveTextContent(
      "Os contatos ficam com os pontos que já ganharam. A regra para de somar a partir de agora.",
    );
    expect(h.excluir).not.toHaveBeenCalled();
    fireEvent.click(within(pergunta).getByTestId("regra-excluir-confirmar-sim"));
    await waitFor(() => expect(h.excluir).toHaveBeenCalledWith("r1"));
    await waitFor(() => expect(screen.queryByTestId("regra-excluir-confirmar")).not.toBeInTheDocument());
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("Voltar não exclui", async () => {
    montar();
    await escolherNoMenu("Mandou mensagem", "regra-excluir");
    const pergunta = await screen.findByTestId("regra-excluir-confirmar");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByTestId("regra-excluir-confirmar")).not.toBeInTheDocument());
    expect(h.excluir).not.toHaveBeenCalled();
  });

  it("a falha avisa e a pergunta fica aberta", async () => {
    h.excluir.mockRejectedValue(new Error("Sem permissão."));
    montar();
    await escolherNoMenu("Mandou mensagem", "regra-excluir");
    fireEvent.click(await screen.findByTestId("regra-excluir-confirmar-sim"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Sem permissão."));
    expect(screen.getByTestId("regra-excluir-confirmar")).toBeInTheDocument();
  });

  it("depois de excluir, o foco vai para Nova regra", async () => {
    montar();
    await escolherNoMenu("Mandou mensagem", "regra-excluir");
    fireEvent.click(await screen.findByTestId("regra-excluir-confirmar-sim"));
    await waitFor(() => expect(screen.getByTestId("regra-nova")).toHaveFocus());
  });

  it("depois de excluir a última regra, o foco vai para Criar a primeira regra", async () => {
    h.regras = [MENSAGEM];
    // A lista recarregada volta vazia, como o banco depois do delete.
    h.excluir.mockImplementation(async () => {
      h.regras = [];
    });
    montar();
    await escolherNoMenu("Mandou mensagem", "regra-excluir");
    fireEvent.click(await screen.findByTestId("regra-excluir-confirmar-sim"));
    await waitFor(() => expect(screen.getByRole("heading", { level: 3, name: "Nenhuma regra ainda" })).toBeInTheDocument());
    const criar = screen.getByTestId("regra-nova");
    expect(criar).toHaveTextContent("Criar a primeira regra");
    await waitFor(() => expect(criar).toHaveFocus());
  });
});

describe("PontuacaoSettings: a janela", () => {
  it("Nova regra abre a janela vazia", async () => {
    montar();
    fireEvent.click(screen.getByTestId("regra-nova"));
    const janela = await screen.findByTestId("regra-janela");
    expect(within(janela).getByRole("heading", { name: "Nova regra" })).toBeInTheDocument();
    expect(within(janela).getByTestId("regra-nome")).toHaveValue("");
  });

  it("o clique na linha abre a regra para editar (no computador)", async () => {
    montar();
    fireEvent.click(within(linhaDe("Mandou mensagem")).getByRole("button", { name: "Mandou mensagem" }));
    const janela = await screen.findByTestId("regra-janela");
    expect(within(janela).getByRole("heading", { name: "Editar regra" })).toBeInTheDocument();
    expect(within(janela).getByTestId("regra-nome")).toHaveValue("Mandou mensagem");
  });

  it("Editar no ... abre a regra para editar", async () => {
    montar();
    await escolherNoMenu("Abriu o e-mail", "regra-editar");
    const janela = await screen.findByTestId("regra-janela");
    expect(within(janela).getByTestId("regra-nome")).toHaveValue("Abriu o e-mail");
    expect(within(janela).getByTestId("regra-evento")).toHaveValue("email_opened");
  });

  it("a janela confere a repetida com as regras da lista", async () => {
    h.regras = [MENSAGEM, regra({ id: "r9", label: "IA", event_type: "ai_qualified", channel: null })];
    montar();
    fireEvent.click(screen.getByTestId("regra-nova"));
    const janela = await screen.findByTestId("regra-janela");
    fireEvent.change(within(janela).getByTestId("regra-nome"), { target: { value: "Outra da IA" } });
    fireEvent.change(within(janela).getByTestId("regra-evento"), { target: { value: "ai_qualified" } });
    fireEvent.click(within(janela).getByTestId("regra-salvar"));
    expect(await within(janela).findByText("Já existe uma regra com esse evento.")).toBeInTheDocument();
    expect(h.salvar).not.toHaveBeenCalled();
  });

  it("salvar fecha a janela sem aviso de sucesso", async () => {
    montar();
    fireEvent.click(screen.getByTestId("regra-nova"));
    const janela = await screen.findByTestId("regra-janela");
    fireEvent.change(within(janela).getByTestId("regra-nome"), { target: { value: "Conversa" } });
    fireEvent.change(within(janela).getByTestId("regra-evento"), { target: { value: "conversation_started" } });
    fireEvent.click(within(janela).getByTestId("regra-salvar"));
    await waitFor(() => expect(screen.queryByTestId("regra-janela")).not.toBeInTheDocument());
    expect(h.salvar).toHaveBeenCalledTimes(1);
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("a regra da IA gravada com canal: editar e salvar grava sem canal", async () => {
    montar();
    await escolherNoMenu("Qualificado pela IA", "regra-editar");
    const janela = await screen.findByTestId("regra-janela");
    // A IA não tem campo Canal: o canal gravado não volta.
    expect(within(janela).queryByTestId("regra-canal")).not.toBeInTheDocument();
    fireEvent.click(within(janela).getByTestId("regra-salvar"));
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1));
    expect(h.salvar).toHaveBeenCalledWith({
      id: "r2",
      label: "Qualificado pela IA",
      event_type: "ai_qualified",
      points: 20,
      channel: null,
    });
  });

  it("a linha salva acende (editada), e o destaque apaga depois", async () => {
    montar();
    await escolherNoMenu("Mandou mensagem", "regra-editar");
    const janela = await screen.findByTestId("regra-janela");
    fireEvent.change(within(janela).getByTestId("regra-pontos"), { target: { value: "15" } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.click(within(janela).getByTestId("regra-salvar"));
      await waitFor(() => expect(linhaDe("Mandou mensagem").className).toMatch(/linhaDestaque/));
      expect(linhaDe("Abriu o e-mail").className).not.toMatch(/linhaDestaque/);
      expect(h.toast.success).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(DURACAO_DO_DESTAQUE + 10);
      });
      expect(linhaDe("Mandou mensagem").className).not.toMatch(/linhaDestaque/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a linha criada acende quando chega na lista (achada pelo evento e pelo canal)", async () => {
    const nova = regra({ id: "r7", label: "Conversa", event_type: "conversation_started", channel: null });
    // O banco grava e a lista recarrega com a regra nova.
    h.salvar.mockImplementation(async () => {
      h.regras = [MENSAGEM, IA, ANTIGA, nova];
    });
    montar();
    fireEvent.click(screen.getByTestId("regra-nova"));
    const janela = await screen.findByTestId("regra-janela");
    fireEvent.change(within(janela).getByTestId("regra-nome"), { target: { value: "Conversa" } });
    fireEvent.change(within(janela).getByTestId("regra-evento"), { target: { value: "conversation_started" } });
    fireEvent.click(within(janela).getByTestId("regra-salvar"));
    await waitFor(() => expect(linhaDe("Conversa").className).toMatch(/linhaDestaque/));
    expect(linhaDe("Mandou mensagem").className).not.toMatch(/linhaDestaque/);
  });

  it("abrir de novo depois de editar começa do zero", async () => {
    montar();
    await escolherNoMenu("Mandou mensagem", "regra-editar");
    fireEvent.click(within(await screen.findByTestId("regra-janela")).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByTestId("regra-janela")).not.toBeInTheDocument());
    fireEvent.click(screen.getByTestId("regra-nova"));
    const janela = await screen.findByTestId("regra-janela");
    expect(within(janela).getByTestId("regra-nome")).toHaveValue("");
  });
});

describe("PontuacaoSettings: vazio, carregando e erro", () => {
  it("vazio: o título, o porquê e Criar a primeira regra, sem o Nova regra no topo", () => {
    h.regras = [];
    montar();
    expect(screen.getByRole("heading", { level: 3, name: "Nenhuma regra ainda" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Crie uma regra para somar pontos quando o contato manda mensagem, começa uma conversa ou é qualificado pela IA.",
      ),
    ).toBeInTheDocument();
    const criar = screen.getByTestId("regra-nova");
    expect(criar).toHaveTextContent("Criar a primeira regra");
    expect(screen.getAllByTestId("regra-nova")).toHaveLength(1);
    fireEvent.click(criar);
    expect(screen.getByTestId("regra-janela")).toBeInTheDocument();
  });

  it("carregando: o esqueleto da Tabela, sem Nova regra", () => {
    h.regras = undefined;
    h.carregando = true;
    montar();
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByTestId("regra-nova")).not.toBeInTheDocument();
    expect(screen.queryByText("Nenhuma regra ainda")).not.toBeInTheDocument();
  });

  it("erro: o aviso com Tentar de novo, sem a lista e sem Nova regra", () => {
    h.regras = undefined;
    h.erro = new Error("Falhou a leitura.");
    montar();
    const erro = screen.getByTestId("error-state");
    expect(erro).toHaveTextContent("Não foi possível carregar as regras");
    expect(erro).toHaveTextContent("Falhou a leitura.");
    expect(screen.queryByTestId("regra-nova")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });
});

describe("PontuacaoSettings: no celular", () => {
  it("o item: o nome, o detalhe com os pontos primeiro, o interruptor ao lado; tocar não abre a janela", () => {
    const voltar = noCelular();
    try {
      montar();
      const lista = screen.getByRole("list", { name: "Regras da pontuação" });
      const item = within(lista).getAllByTestId("regra-linha").find((l) => l.textContent?.includes("Mandou mensagem"))!;
      // Os pontos vêm primeiro: as reticências cortam o fim, e o fim é o canal.
      expect(within(item).getByText("+10 pontos · Mensagem recebida · WhatsApp")).toBeInTheDocument();
      expect(within(item).queryByText("Ainda não pontua")).not.toBeInTheDocument();
      expect(within(item).getByRole("switch", { name: 'Ativar a regra "Mandou mensagem"' })).toBeInTheDocument();
      // Sem botão que abre o item: o interruptor dentro dele seria botão dentro de botão.
      expect(within(item).queryByRole("button", { name: /^Mandou mensagem/ })).not.toBeInTheDocument();
      const antiga = within(lista).getAllByTestId("regra-linha").find((l) => l.textContent?.includes("Abriu o e-mail"))!;
      // O detalhe é um elemento só (o selo não entra nele) e o selo vem depois, embaixo.
      const detalhe = within(antiga).getByText("-5 pontos · E-mail aberto · Todos os canais");
      const selo = within(antiga).getByText("Ainda não pontua");
      expect(detalhe.contains(selo)).toBe(false);
      expect(detalhe.compareDocumentPosition(selo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(detalhe.className).toMatch(/textoDoDetalhe/);
      expect(selo.closest("[class*='seloNoDetalhe']")).not.toBeNull();
      // A regra da IA presa a um canal também leva o selo, com o canal gravado.
      const ia = within(lista).getAllByTestId("regra-linha").find((l) => l.textContent?.includes("Qualificado pela IA"))!;
      expect(within(ia).getByText("+20 pontos · A IA qualificou o contato · Instagram")).toBeInTheDocument();
      expect(within(ia).getByText("Ainda não pontua")).toBeInTheDocument();
    } finally {
      voltar();
    }
  });
});
