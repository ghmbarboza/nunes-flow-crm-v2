import { useEffect } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation } from "@/hooks/useConversations";
import { ConversaDoNegocio, type PropsConversaDoNegocio } from "./ConversaDoNegocio";

vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));

// O painel de verdade lê o banco: aqui ele só guarda as props que recebeu e conta as
// montagens (o rascunho de uma conversa não pode passar para a outra).
const painel = vi.hoisted(() => ({ props: [] as { conversation: { id: string }; provider: string }[], montagens: 0 }));
vi.mock("@/components/whatsapp/MessagePanel", () => ({
  MessagePanel: (p: { conversation: { id: string }; provider: string }) => {
    painel.props.push(p);
    useEffect(() => {
      painel.montagens += 1;
    }, []);
    return <div data-testid="painel-mock" data-conversa={p.conversation.id} data-provider={p.provider} />;
  },
}));

// O jsdom não tem scrollIntoView: cada teste vê as chamadas e em quem.
const rolar = vi.fn();
const rolarOriginal = Element.prototype.scrollIntoView;
beforeEach(() => {
  rolar.mockReset();
  Element.prototype.scrollIntoView = function (this: Element, opcoes?: boolean | ScrollIntoViewOptions) {
    rolar(this, opcoes);
  };
});
afterEach(() => {
  Element.prototype.scrollIntoView = rolarOriginal;
});

// 20/11 ao meio-dia de Brasília: a mensagem de hoje mostra só a hora, a de antes, a data.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  painel.props = [];
  painel.montagens = 0;
});

function conversa(id: string, channel: string, provider: string, last_message_at: string | null): Conversation {
  return { id, channel, provider, last_message_at } as unknown as Conversation;
}

const WHATS = conversa("conv-whats", "whatsapp", "evolution", "2026-11-20T17:32:00Z");
const INSTA = conversa("conv-insta", "instagram", "zernio", "2026-11-17T20:00:00Z");

function props(extra: Partial<PropsConversaDoNegocio> = {}): PropsConversaDoNegocio {
  return {
    contatoId: "contato-1",
    nomeDoContato: "Marina Souza",
    conversas: [],
    carregando: false,
    falhou: false,
    aoVincularContato: vi.fn(),
    ...extra,
  };
}

function montar(p: PropsConversaDoNegocio) {
  const tela = render(
    <MemoryRouter>
      <ConversaDoNegocio {...p} />
    </MemoryRouter>,
  );
  return {
    ...tela,
    remontar: (q: PropsConversaDoNegocio) =>
      tela.rerender(
        <MemoryRouter>
          <ConversaDoNegocio {...q} />
        </MemoryRouter>,
      ),
  };
}

const ultimoPainel = () => painel.props[painel.props.length - 1];

describe("ConversaDoNegocio", () => {
  it("sem contato: o vazio com Vincular contato, que chama aoVincularContato", () => {
    const aoVincularContato = vi.fn();
    montar(props({ contatoId: null, aoVincularContato, conversas: [WHATS] }));
    const aba = screen.getByTestId("negocio-conversa");
    expect(within(aba).getByRole("heading", { name: "Este negócio não tem contato" })).toBeInTheDocument();
    expect(within(aba).getByText("Vincule um contato para conversar com ele daqui.")).toBeInTheDocument();
    fireEvent.click(within(aba).getByRole("button", { name: "Vincular contato" }));
    expect(aoVincularContato).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("painel-mock")).toBeNull();
  });

  it("carregando: o esqueleto, sem painel", () => {
    montar(props({ carregando: true, conversas: [WHATS] }));
    expect(screen.getByRole("status", { name: "Carregando a conversa" })).toBeInTheDocument();
    expect(screen.queryByTestId("painel-mock")).toBeNull();
  });

  it("sem conversas: o vazio com o primeiro nome e o link para as Conversas", () => {
    montar(props());
    expect(screen.getByRole("heading", { name: "Nenhuma conversa com Marina ainda" })).toBeInTheDocument();
    expect(
      screen.getByText("Quando o contato mandar mensagem por um canal conectado, a conversa aparece aqui."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir as Conversas" })).toHaveAttribute("href", "/whatsapp");
    expect(screen.queryByTestId("painel-mock")).toBeNull();
  });

  it("sem conversas e sem nome: fala do contato", () => {
    montar(props({ nomeDoContato: null }));
    expect(screen.getByRole("heading", { name: "Nenhuma conversa com este contato ainda" })).toBeInTheDocument();
  });

  it("com 1 conversa: o canal e a última mensagem, sem seletor", () => {
    montar(props({ conversas: [WHATS] }));
    expect(screen.getByText("WhatsApp")).toBeInTheDocument();
    expect(screen.getByText("Última mensagem às 14:32")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Conversa" })).toBeNull();
    expect(screen.getByTestId("painel-mock")).toHaveAttribute("data-conversa", "conv-whats");
  });

  it("com 1 conversa de outro dia: a última mensagem com a data", () => {
    montar(props({ conversas: [INSTA] }));
    expect(screen.getByText("Última mensagem em 17 de nov.")).toBeInTheDocument();
  });

  it("23h30 de ontem em Brasília (já é hoje em UTC) não conta como hoje", () => {
    // 02:30 UTC do dia 20 é 23:30 do dia 19 em Brasília.
    montar(props({ conversas: [conversa("conv-noite", "whatsapp", "evolution", "2026-11-20T02:30:00Z")] }));
    expect(screen.getByText("Última mensagem em 19 de nov.")).toBeInTheDocument();
  });

  it("as conversas não vieram: diz que não deu, e não \"Nenhuma conversa\"", () => {
    montar(props({ falhou: true }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Não deu para carregar as conversas agora. Tente de novo em instantes.",
    );
    expect(screen.queryByText(/Nenhuma conversa/)).toBeNull();
    expect(screen.queryByTestId("painel-mock")).toBeNull();
  });

  it("ao montar a caixa, ela vem inteira para a vista, uma vez só", () => {
    const { remontar } = montar(props({ conversas: [WHATS, INSTA] }));
    const caixa = screen.getByTestId("negocio-conversa-caixa");
    expect(rolar).toHaveBeenCalledTimes(1);
    // Na caixa (e não no histórico de dentro), sem mexer se ela já está à vista.
    expect(rolar).toHaveBeenCalledWith(caixa, { block: "nearest" });

    // Mensagem nova (as conversas mudam) e troca de conversa não rolam de novo.
    remontar(props({ conversas: [{ ...WHATS, last_message_at: "2026-11-20T17:40:00Z" } as Conversation, INSTA] }));
    fireEvent.change(screen.getByRole("combobox", { name: "Conversa" }), { target: { value: "conv-insta" } });
    expect(rolar).toHaveBeenCalledTimes(1);
  });

  it("sem conversa, nada rola", () => {
    montar(props());
    expect(rolar).not.toHaveBeenCalled();
  });

  it("trocar de conversa monta o painel de novo (a key separa os rascunhos)", () => {
    montar(props({ conversas: [WHATS, INSTA] }));
    expect(painel.montagens).toBe(1);
    fireEvent.change(screen.getByRole("combobox", { name: "Conversa" }), { target: { value: "conv-insta" } });
    expect(painel.montagens).toBe(2);
  });

  it("o link leva à conversa nas Conversas", () => {
    montar(props({ conversas: [WHATS] }));
    expect(screen.getByRole("link", { name: "Abrir nas Conversas" })).toHaveAttribute(
      "href",
      "/whatsapp?conversa=conv-whats",
    );
  });

  it("o provider do painel é o da própria conversa", () => {
    montar(props({ conversas: [INSTA] }));
    expect(ultimoPainel().provider).toBe("zernio");
    expect(ultimoPainel().conversation).toBe(INSTA);
  });

  it("com 2 conversas: o seletor começa na mais recente; trocar troca o painel e o link", () => {
    montar(props({ conversas: [WHATS, INSTA] }));
    const seletor = screen.getByRole("combobox", { name: "Conversa" }) as HTMLSelectElement;
    expect(seletor.value).toBe("conv-whats");
    expect(within(seletor).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "WhatsApp · 14:32",
      "Instagram · 17 de nov.",
    ]);
    expect(screen.getByTestId("painel-mock")).toHaveAttribute("data-conversa", "conv-whats");
    expect(screen.queryByText(/Última mensagem/)).toBeNull();

    fireEvent.change(seletor, { target: { value: "conv-insta" } });

    expect(seletor.value).toBe("conv-insta");
    expect(screen.getByTestId("painel-mock")).toHaveAttribute("data-conversa", "conv-insta");
    expect(screen.getByTestId("painel-mock")).toHaveAttribute("data-provider", "zernio");
    expect(screen.getByRole("link", { name: "Abrir nas Conversas" })).toHaveAttribute(
      "href",
      "/whatsapp?conversa=conv-insta",
    );
  });

  it("a escolhida que some da lista volta para a primeira", () => {
    const { remontar } = montar(props({ conversas: [WHATS, INSTA] }));
    fireEvent.change(screen.getByRole("combobox", { name: "Conversa" }), { target: { value: "conv-insta" } });
    expect(screen.getByTestId("painel-mock")).toHaveAttribute("data-conversa", "conv-insta");

    const outra = conversa("conv-outra", "whatsapp", "evolution", "2026-11-19T12:00:00Z");
    remontar(props({ conversas: [WHATS, outra] }));

    expect(screen.getByTestId("painel-mock")).toHaveAttribute("data-conversa", "conv-whats");
    expect((screen.getByRole("combobox", { name: "Conversa" }) as HTMLSelectElement).value).toBe("conv-whats");
  });

  it("o painel e a barra não ficam dentro de um data-via-mask", () => {
    const { container } = montar(props({ conversas: [WHATS, INSTA] }));
    expect(screen.getByTestId("painel-mock").closest("[data-via-mask]")).toBeNull();
    expect(screen.getByRole("link", { name: "Abrir nas Conversas" }).closest("[data-via-mask]")).toBeNull();
    expect(container.querySelector("[data-via-mask]")).toBeNull();
  });

  it("o painel fica dentro da caixa da aba", () => {
    montar(props({ conversas: [WHATS] }));
    const caixa = screen.getByTestId("negocio-conversa-caixa");
    expect(within(caixa).getByTestId("painel-mock")).toBeInTheDocument();
    expect(screen.getByTestId("negocio-conversa")).toContainElement(caixa);
  });
});
