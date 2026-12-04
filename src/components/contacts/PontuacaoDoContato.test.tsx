import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScoreHistory } from "@/hooks/useLeadScoring";
import { PontuacaoDoContato } from "./PontuacaoDoContato";

const { estado } = vi.hoisted(() => ({
  estado: {
    admin: false,
    historico: {
      data: [] as ScoreHistory[] | undefined,
      isLoading: false,
      error: null as Error | null,
      refetch: vi.fn(),
    },
    pedidos: [] as unknown[][],
  },
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: estado.admin }) }));
vi.mock("@/hooks/useLeadScoring", () => ({
  useScoreHistory: (...args: unknown[]) => {
    estado.pedidos.push(args);
    return estado.historico;
  },
}));

// 15:00 UTC de 24/11 é meio-dia em Brasília: o "hoje" da ficha é o dia 24.
const AGORA = new Date("2026-11-24T15:00:00Z");

function evento(id: string, extra: Partial<ScoreHistory> = {}): ScoreHistory {
  return {
    id, contact_id: "c1", org_id: "o1", is_demo: false, channel: null, points: 5,
    reason: `Regra ${id}`, created_at: "2026-11-24T13:00:00Z", ...extra,
  };
}

function montar(total = 82) {
  render(
    <MemoryRouter>
      <PontuacaoDoContato contatoId="c1" total={total} />
    </MemoryRouter>,
  );
  return screen.getByTestId("contact-pontuacao");
}

const itens = () => screen.queryAllByTestId("contact-pontuacao-item");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  estado.admin = false;
  estado.historico = { data: [], isLoading: false, error: null, refetch: vi.fn() };
  estado.pedidos = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe("PontuacaoDoContato: o cartão", () => {
  it("é uma seção com o título \"Pontuação\" e o total em pontos", () => {
    const cartao = montar(82);
    expect(cartao.tagName).toBe("SECTION");
    expect(screen.getByRole("region", { name: "Pontuação" })).toBe(cartao);
    expect(within(cartao).getByRole("heading", { level: 2, name: "Pontuação" })).toBeInTheDocument();
    expect(cartao).toHaveTextContent("82 pontos");
    expect(within(cartao).getByRole("heading", { level: 3, name: "De onde vieram os pontos" })).toBeInTheDocument();
  });

  it("o total no singular: \"1 ponto\"", () => {
    const cartao = montar(1);
    expect(cartao).toHaveTextContent("1 ponto");
    expect(cartao).not.toHaveTextContent("1 pontos");
  });

  it("lê os 50 eventos mais recentes do contato", () => {
    montar();
    expect(estado.pedidos[0]).toEqual(["c1", 50]);
  });

  it("quem não é administrador não vê \"Ver as regras\" (Configurações é só do administrador)", () => {
    montar();
    expect(screen.queryByRole("link", { name: "Ver as regras" })).toBeNull();
  });

  it("para o administrador, \"Ver as regras\" é um link discreto para /settings/pontuacao", () => {
    estado.admin = true;
    montar();
    const link = screen.getByRole("link", { name: "Ver as regras" });
    expect(link).toHaveAttribute("href", "/settings/pontuacao");
    expect(link).toHaveAttribute("data-variante", "discreto");
    expect(link).toHaveAttribute("data-tamanho", "compacto");
  });

  it("nenhum texto com \"Score\", \"Lead Scoring\" ou \"pts\"", () => {
    estado.historico.data = [evento("a", { reason: "IA qualificou na conversa (score 82)", points: 20 })];
    const cartao = montar();
    expect(cartao).not.toHaveTextContent(/score|lead scoring|\bpts\b/i);
  });
});

describe("PontuacaoDoContato: de onde vieram os pontos", () => {
  it("cada item tem o motivo, a data, o canal e a variação", () => {
    estado.historico.data = [
      evento("a", { reason: "IA qualificou na conversa (score 82)", points: 20, created_at: "2026-11-24T13:00:00Z" }),
      evento("b", { reason: "Mensagem no WhatsApp", points: -5, channel: "whatsapp", created_at: "2026-11-20T13:30:00Z" }),
    ];
    montar();
    const [ia, zap] = itens();
    expect(ia).toHaveTextContent("A IA qualificou o contato na conversa (82 de 100)");
    // Hoje: só a hora de Brasília.
    expect(ia).toHaveTextContent("10:00");
    expect(ia).toHaveTextContent("+20");
    expect(ia).not.toHaveTextContent("·");
    expect(zap).toHaveTextContent("Mensagem no WhatsApp");
    expect(zap).toHaveTextContent("20 de nov., 10:30 · WhatsApp");
    expect(zap).toHaveTextContent("-5");
    expect(zap.querySelector("time")).toHaveAttribute("dateTime", "2026-11-20T13:30:00Z");
  });

  it("um canal que a tela não conhece não aparece (nada de cair no WhatsApp)", () => {
    estado.historico.data = [evento("a", { channel: "canal-novo" })];
    montar();
    expect(itens()[0]).not.toHaveTextContent("WhatsApp");
    expect(itens()[0]).not.toHaveTextContent("·");
  });

  it("mostra os 10 mais recentes, e \"Ver mais\" mostra o resto do que veio", () => {
    estado.historico.data = Array.from({ length: 14 }, (_, i) => evento(`e${i}`, { reason: `Regra ${i}` }));
    montar();
    expect(itens()).toHaveLength(10);
    expect(itens()[0]).toHaveTextContent("Regra 0");
    fireEvent.click(screen.getByRole("button", { name: "Ver mais" }));
    expect(itens()).toHaveLength(14);
    expect(itens()[13]).toHaveTextContent("Regra 13");
    expect(screen.queryByRole("button", { name: "Ver mais" })).toBeNull();
  });

  it("ao abrir, o foco vai para o 11º item (o primeiro revelado), não para o body", () => {
    estado.historico.data = Array.from({ length: 14 }, (_, i) => evento(`e${i}`, { reason: `Regra ${i}` }));
    montar();
    const botao = screen.getByRole("button", { name: "Ver mais" });
    botao.focus();
    fireEvent.click(botao);
    const decimoPrimeiro = itens()[10];
    expect(decimoPrimeiro).toHaveTextContent("Regra 10");
    expect(document.activeElement).toBe(decimoPrimeiro);
    // Focável só pelo código: os outros itens não entram no Tab.
    expect(decimoPrimeiro).toHaveAttribute("tabindex", "-1");
    expect(itens()[0]).not.toHaveAttribute("tabindex");
  });

  it("\"Ver mais\" se alinha com os motivos: a margem negativa igual ao recuo do botão discreto", () => {
    estado.historico.data = Array.from({ length: 11 }, (_, i) => evento(`e${i}`));
    montar();
    const botao = screen.getByRole("button", { name: "Ver mais" });
    expect(botao).toHaveAttribute("data-variante", "discreto");
    expect(botao.className).toContain("-ml-[var(--via-esp-4)]");
  });

  it("com os 50 que a consulta lê, a lista aberta termina dizendo que são os 50 mais recentes", () => {
    estado.historico.data = Array.from({ length: 50 }, (_, i) => evento(`e${i}`));
    const cartao = montar();
    expect(cartao).not.toHaveTextContent("Mostrando os 50 mais recentes.");
    fireEvent.click(screen.getByRole("button", { name: "Ver mais" }));
    expect(itens()).toHaveLength(50);
    const fim = within(cartao).getByText("Mostrando os 50 mais recentes.");
    // Vem depois da lista, como a última linha do cartão.
    expect(screen.getByRole("list", { name: "De onde vieram os pontos" }).nextElementSibling).toBe(fim);
  });

  it("com menos de 50, a lista aberta não fala dos 50 mais recentes", () => {
    estado.historico.data = Array.from({ length: 49 }, (_, i) => evento(`e${i}`));
    const cartao = montar();
    fireEvent.click(screen.getByRole("button", { name: "Ver mais" }));
    expect(itens()).toHaveLength(49);
    expect(cartao).not.toHaveTextContent("mais recentes");
  });

  it("com 10 ou menos, não há \"Ver mais\"", () => {
    estado.historico.data = Array.from({ length: 10 }, (_, i) => evento(`e${i}`));
    montar();
    expect(itens()).toHaveLength(10);
    expect(screen.queryByRole("button", { name: "Ver mais" })).toBeNull();
  });

  it("a lista fica fora da telemetria (o motivo pode ter o nome da regra)", () => {
    estado.historico.data = [evento("a")];
    montar();
    expect(screen.getByRole("list", { name: "De onde vieram os pontos" })).toHaveAttribute("data-via-mask");
  });

  it("sem eventos: diz de onde os pontos chegam", () => {
    const cartao = montar(0);
    expect(cartao).toHaveTextContent("0 pontos");
    expect(cartao).toHaveTextContent(
      "Ainda sem pontos. Eles chegam com as mensagens, as conversas novas e a qualificação da IA.",
    );
    expect(itens()).toHaveLength(0);
  });

  it("carregando: o esqueleto, anunciado ao leitor de tela", () => {
    estado.historico = { data: undefined, isLoading: true, error: null, refetch: vi.fn() };
    const cartao = montar();
    expect(within(cartao).getByRole("status")).toHaveTextContent("Carregando a pontuação");
    expect(cartao).not.toHaveTextContent("Ainda sem pontos");
  });

  it("erro: o aviso com \"Tentar de novo\", que busca de novo", () => {
    const refetch = vi.fn();
    estado.historico = { data: undefined, isLoading: false, error: new Error("caiu"), refetch };
    const cartao = montar();
    const erro = within(cartao).getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar a pontuação.");
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(cartao).not.toHaveTextContent("Ainda sem pontos");
  });
});
