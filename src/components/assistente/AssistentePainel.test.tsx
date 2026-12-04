import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { FatoSugerido } from "@/lib/assistente/propostas";
import type { ShowEmCurso } from "@/lib/assistente/show";
import type { Roteiro } from "@/lib/assistente/roteiro";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reiniciarFerramentasDoBanco } from "@/lib/ferramentaExterna";
import type { BancoFalso } from "@/lib/ferramentaExterna.falso";
import { PEDIDO_DO_CONVITE, TEXTO_DO_CONVITE } from "@/lib/assistente/convite";
import { RODAPE_DESLIGAR, RODAPE_RELIGAR, rotaDaConversa, type LinhaDoDia, type SeuDia } from "@/lib/assistente/seuDia";
import { pedirRascunho } from "@/lib/assistente/rascunho";
import { TEXTOS_DO_DITADO } from "@/lib/ditado";
import { ReconhecedorFalso, instalarReconhecedorFalso } from "@/test/reconhecedorFalso";
import { TETO_DA_DECISAO_MS } from "./ConviteDoCanto";
import estilos from "./Assistente.module.css";

const tour = { ativo: false, visto: true, iniciar: vi.fn(), encerrar: vi.fn(), origem: null };
vi.mock("@/components/casca/tour/TourProvider", () => ({ useTour: () => tour }));

const auth = { isApproved: true, isAdmin: true, user: { id: "u1" }, profile: { full_name: "Ana Souza", org_id: "org-1" } };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));

// O canal de atendimento (o convite do canal no canto): conectado e lido, sem rede. Os
// casos do convite do canal estão em ConviteDoCanto.test.tsx.
vi.mock("@/hooks/useChannelStatus", () => ({ useChannelStatus: () => ({ estado: "conectado", label: "Conectado" }) }));
vi.mock("@/hooks/useChannelAccounts", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useChannelAccounts")>()),
  useChannelAccounts: () => ({ data: [] }),
}));
vi.mock("@/hooks/useZernioConfig", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useZernioConfig")>()),
  useZernioConfig: () => ({ data: null }),
}));

// O Seu dia: o hook é de outro construtor; aqui, o que ele devolve e com que pedido.
type RetornoDoSeuDia = { seuDia: SeuDia | null; carregando: boolean; erro: Error | null };
const seuDiaFalso = vi.hoisted(() => ({
  atual: { seuDia: null, carregando: false, erro: null } as { seuDia: unknown; carregando: boolean; erro: Error | null },
  pedidos: [] as { painelAberto: boolean }[],
}));
vi.mock("@/hooks/useSeuDia", () => ({
  chaveDoSeuDia: (userId: string) => ["seu-dia", userId] as const,
  useSeuDia: (opcoes: { painelAberto: boolean }) => {
    seuDiaFalso.pedidos.push(opcoes);
    return seuDiaFalso.atual;
  },
}));
// A organização (o setup_completed e a data dele): sem rede.
const organizacao = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => ({ data: organizacao.data }),
}));
// O rascunho é da T6: aqui, só a resposta simulada.
vi.mock("@/lib/assistente/rascunho", () => ({ pedirRascunho: vi.fn() }));
// O cartão "Criar tarefa" (de verdade, sob demanda) grava pelo hook da tela: aqui, sem rede.
vi.mock("@/hooks/useActivities", () => ({ useCreateActivity: () => ({ mutateAsync: vi.fn(), isPending: false }) }));

// A ferramenta da empresa (src/lib/ferramentaExterna.ts) num banco falso com a tabela, sem rede: a resposta
// deste aparelho (localStorage) é regravada nele. Sem a tabela, o convite não aparece (a conversa não abriria).
const ferramentas = vi.hoisted(() => ({ banco: null as null | BancoFalso }));
vi.mock("@/integrations/supabase/client", async (original) => {
  const { criarBancoFalso } = await import("@/lib/ferramentaExterna.falso");
  const real = await original<typeof import("@/integrations/supabase/client")>();
  ferramentas.banco = criarBancoFalso();
  const supabase = new Proxy(real.supabase, {
    get(alvo, chave, receptor) {
      if (chave === "from") {
        return (t: string) => (t === "ferramentas_da_empresa" ? ferramentas.banco!.from(t) : (alvo as unknown as { from: (x: string) => unknown }).from(t));
      }
      return Reflect.get(alvo, chave, receptor);
    },
  });
  return { ...real, supabase };
});

// O símbolo em voo (a chegada do onboarding): com ele na tela, o canto espera.
const voo = vi.hoisted(() => ({ ativo: false }));
vi.mock("@/components/via/simbolo", async (original) => {
  const real = await original<typeof import("@/components/via/simbolo")>();
  return { ...real, useVooSimbolo: () => ({ ...real.useVooSimbolo(), ativo: voo.ativo }) };
});

// O card da proposta fala com o banco: aqui só a marca de onde ele aparece.
vi.mock("@/components/assistente/PropostaCard", () => ({
  PropostaCard: ({ id, vistaEm }: { id: string; vistaEm?: number }) => <div data-testid="proposta-card-falso" data-vista-em={vistaEm}>{id}</div>,
}));

// A conversa aberta (null = boas-vindas); o teste do link põe uma resposta com link.
let conversaFalsa: {
  id: string; titulo: string; atualizada: number;
  mensagens: { papel: "usuario" | "assistente"; texto: string; proposta?: { id: string }; fato?: FatoSugerido }[];
} | null = null;

// As conversas do banco (vazia = quem nunca conversou: boas-vindas e convite do assistente).
type ConversaFalsa = NonNullable<typeof conversaFalsa>;
let conversasFalsas: ConversaFalsa[] = [];
let carregandoFalso = false;
/** A leitura das conversas no banco falhou: não se sabe se a pessoa já conversou. */
let falharamFalso = false;
/** Quem já conversou: o painel vazio mostra as sugestões e o convite do assistente não vem. */
const umaConversaAntiga = (): ConversaFalsa[] => [{ id: "c-antiga", titulo: "Funil", atualizada: 1, mensagens: [{ papel: "usuario", texto: "Como está meu funil?" }] }];
const abrirFalso = vi.fn();
const novaConversaFalsa = vi.fn();
const tentarDeNovoFalso = vi.fn();

// O show do cursor (null = nenhum) e o controle dele.
let showFalso: ShowEmCurso | null = null;
let avisoDoShowFalso: string | null = null;
let enviandoFalso = false;
const enviarFalso = vi.fn();
const controleFalso = {
  iniciar: vi.fn(), pausar: vi.fn(), continuar: vi.fn(), parar: vi.fn(), clicarNoAplicar: vi.fn(() => false), registrarDecisao: vi.fn(),
};

// O contexto de verdade fala com o banco: aqui só o `aberto` e as funções.
const Falso = createContext<Record<string, unknown>>({});
/** Muda o `aberto` por fora, como o contexto faz no fim do irParaTela no celular. */
let mudarAbertoDeFora: (aberto: boolean) => void = () => {};
function ContextoFalso({ children }: { children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  mudarAbertoDeFora = setAberto;
  const valor = {
    aberto,
    abrir: (pergunta?: string) => { abrirFalso(pergunta); setAberto(true); },
    fechar: () => setAberto(false),
    conversa: conversaFalsa,
    conversas: conversasFalsas,
    carregando: carregandoFalso,
    conversasFalharam: falharamFalso,
    enviando: enviandoFalso,
    enviar: enviarFalso,
    tentarDeNovo: tentarDeNovoFalso,
    novaConversa: novaConversaFalsa,
    selecionar: vi.fn(),
    apagar: vi.fn(),
    vistaDaProposta: (id: string) => (id === "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b" ? 1234 : undefined),
    show: showFalso,
    controleDoShow: controleFalso,
    avisoDoShow: avisoDoShowFalso,
  };
  return <Falso.Provider value={valor}>{children}</Falso.Provider>;
}
vi.mock("@/components/assistente/AssistenteContext", () => ({ useAssistente: () => useContext(Falso) }));

import { AssistentePainel } from "./AssistentePainel";

function Onde() {
  const { pathname } = useLocation();
  return <span data-testid="onde">{pathname}</span>;
}

/* ---------- o Seu dia simulado ---------- */

const PERGUNTA_DA_REUNIAO = "Me ajuda a preparar a reunião Demo Acme de hoje?";
const ESPERANDO: LinhaDoDia = {
  tipo: "esperando",
  titulo: "Esperando você",
  itens: [{
    id: "c1",
    titulo: "Bruno Lima",
    detalhe: "Esperando há 2 h",
    acoes: [
      { tipo: "rascunho", rotulo: "Sugerir resposta", conversaId: "c1" },
      { tipo: "navegar", rotulo: "Responder", rota: rotaDaConversa("c1") },
    ],
  }],
  acoes: [{ tipo: "navegar", rotulo: "Ver conversas", rota: "/whatsapp" }],
};
const REUNIOES: LinhaDoDia = {
  tipo: "reunioes",
  titulo: "Reuniões de hoje",
  itens: [{ id: "r1", titulo: "Demo Acme", detalhe: "10:00 às 11:00", acoes: [{ tipo: "perguntar", rotulo: "Preparar", pergunta: PERGUNTA_DA_REUNIAO }] }],
  acoes: [],
};
const TAREFAS: LinhaDoDia = {
  tipo: "tarefas",
  titulo: "Tarefas",
  itens: [{ id: "t1", titulo: "Enviar proposta", detalhe: "Para hoje", acoes: [] }],
  acoes: [{ tipo: "navegar", rotulo: "Ver tarefas", rota: "/tasks" }],
};
const PARADOS: LinhaDoDia = {
  tipo: "parados",
  titulo: "Negócios parados",
  itens: [{
    id: "d1",
    titulo: "Contrato Acme",
    detalhe: "R$ 12.500,00 · 9 dias sem movimento",
    acoes: [{
      tipo: "criar_tarefa",
      rotulo: "Criar tarefa",
      sugestao: {
        titulo: "Falar com Carla", quando: "2026-11-20", negocioId: "d1", contatoId: "p1",
        negocioNome: "Contrato Acme", contatoNome: "Carla Dias",
      },
    }],
  }],
  acoes: [],
};
/** O dia com 2 coisas a fazer (o número) e uma reunião. */
const DIA_CHEIO: SeuDia = { dia: "2026-11-20", saudacao: "Bom dia, Ana. Hoje:", linhas: [ESPERANDO, REUNIOES, TAREFAS], pendentes: 2 };
/** O dia sem nada: não abre sozinho e não tem número. */
const DIA_VAZIO: SeuDia = { dia: "2026-11-20", saudacao: "Bom dia, Ana. Hoje:", linhas: [], pendentes: 0 };

function comODia(dia: Partial<RetornoDoSeuDia>) {
  seuDiaFalso.atual = { seuDia: DIA_CHEIO, carregando: false, erro: null, ...dia };
}

/** A organização com o onboarding concluído há dias: não segura a abertura. */
const ORG_PRONTA = { id: "org-1", setup_completed: true, setup_completed_at: "2026-11-01T15:00:00.000Z" };

const CHAVE_DA_MARCA = "assistente:seu-dia:u1";
const marcaGuardada = () => JSON.parse(window.localStorage.getItem(CHAVE_DA_MARCA) ?? "null") as Record<string, unknown> | null;
const guardarMarca = (marca: { ultimoDia: string | null; diasSemUso: number; desligado: null | "pessoa" | "sem_uso" }) =>
  window.localStorage.setItem(CHAVE_DA_MARCA, JSON.stringify(marca));

function arvore() {
  return (
    <ContextoFalso>
      <AssistentePainel />
      <Onde />
    </ContextoFalso>
  );
}

function montar(caminho: string | { pathname: string; state: unknown } = "/dashboard") {
  return render(<MemoryRouter initialEntries={[caminho]}>{arvore()}</MemoryRouter>);
}

/** Monta com algo a mais na tela; `redesenhar` faz os hooks simulados lerem o valor novo. */
function montarCom(caminho: string, extra: ReactNode) {
  const ui = () => (
    <MemoryRouter initialEntries={[caminho]}>
      {extra}
      {arvore()}
    </MemoryRouter>
  );
  const r = render(ui());
  return { ...r, redesenhar: () => r.rerender(ui()) };
}

/** Navega pelo app, sem recarregar: a primeira tela da carga continua a de antes. */
function Ir({ para }: { para: string }) {
  const ir = useNavigate();
  return <button type="button" data-testid="ir" onClick={() => ir(para)}>ir</button>;
}

/** O campo da conversa (o Inbox da T6): recebe o rascunho do state e pega o foco, como o MessagePanel. */
function CampoDaConversa() {
  const { state, search } = useLocation();
  const campo = useRef<HTMLTextAreaElement>(null);
  const texto = (state as { rascunho?: { texto?: string } } | null)?.rascunho?.texto ?? "";
  useEffect(() => {
    if (texto) campo.current?.focus();
  }, [texto]);
  return <textarea ref={campo} data-testid="campo-da-conversa" data-busca={search} value={texto} readOnly />;
}

const matchMediaOriginal = window.matchMedia;
const rectsOriginal = HTMLElement.prototype.getClientRects;

/** Celular (< 900 px): o painel abre em tela cheia, como diálogo modal. */
function celular() {
  window.matchMedia = ((q: string) => ({
    matches: q.includes("max-width: 899px"),
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  // o jsdom não faz layout: todo elemento conta como visível para a armadilha do Tab
  HTMLElement.prototype.getClientRects = function () {
    return [{}] as unknown as DOMRectList;
  };
}

beforeEach(() => {
  tour.ativo = false;
  tour.visto = true;
  auth.isApproved = true;
  auth.isAdmin = true;
  auth.user = { id: "u1" };
  voo.ativo = false;
  conversaFalsa = null;
  conversasFalsas = [];
  carregandoFalso = false;
  falharamFalso = false;
  abrirFalso.mockClear();
  novaConversaFalsa.mockClear();
  tentarDeNovoFalso.mockClear();
  showFalso = null;
  avisoDoShowFalso = null;
  enviandoFalso = false;
  enviarFalso.mockClear();
  Object.values(controleFalso).forEach((f) => f.mockClear());
  window.localStorage.clear();
  ferramentas.banco?.limpar();
  reiniciarFerramentasDoBanco();
  // O dia vazio por padrão: sem número e sem abrir sozinho, os testes de antes seguem iguais.
  comODia({ seuDia: DIA_VAZIO });
  seuDiaFalso.pedidos = [];
  organizacao.data = ORG_PRONTA;
  vi.mocked(pedirRascunho).mockReset();
});

afterEach(() => {
  window.matchMedia = matchMediaOriginal;
  HTMLElement.prototype.getClientRects = rectsOriginal;
});

describe("botão do canto", () => {
  it("existe com o test id do e2e, o id do tour e o nome", () => {
    montar();
    const botao = screen.getByTestId("assistente-abrir");
    expect(botao).toHaveAttribute("id", "canto-assistente");
    expect(botao).toHaveAttribute("data-canto");
    // O gatilho era só do hover do símbolo: com o rosto, ele saiu.
    expect(botao).not.toHaveAttribute("data-simbolo-gatilho");
    expect(botao).toHaveAccessibleName("Fale com a assistente");
  });

  it("mostra o rosto da assistente (o do onboarding), sem o símbolo; sem a foto, o rosto desenhado", () => {
    montar();
    const botao = screen.getByTestId("assistente-abrir");
    const rosto = within(botao).getByTestId("canto-rosto");
    expect(rosto).toHaveStyle({ width: "52px", height: "52px" });
    // O rosto é decoração: o nome do botão continua o de sempre.
    expect(rosto).toHaveAttribute("aria-hidden");
    expect(botao.querySelector("[data-desenho]")).toBeNull();
    fireEvent.error(rosto.querySelector("img")!);
    expect(within(botao).getByTestId("canto-rosto-reserva")).toBeInTheDocument();
    expect(botao).toHaveAccessibleName("Fale com a assistente");
  });

  it.each(["/auth", "/auth/reset-password", "/f/abc", "/pending-approval", "/setup", "/conexao/zernio", "/integracoes/conectar"])("some em %s", (rota) => {
    montar(rota);
    expect(screen.queryByTestId("assistente-abrir")).toBeNull();
  });

  it("some com o tour ativo", () => {
    tour.ativo = true;
    montar();
    expect(screen.queryByTestId("assistente-abrir")).toBeNull();
  });

  it("some sem aprovação", () => {
    auth.isApproved = false;
    montar();
    expect(screen.queryByTestId("assistente-abrir")).toBeNull();
  });

  it("espera enquanto o símbolo voa e enquanto a chegada não começou: uma assistente só na tela", () => {
    voo.ativo = true;
    const { unmount } = montar();
    expect(screen.queryByTestId("assistente-abrir")).toBeNull();
    unmount();
    voo.ativo = false;
    montar({ pathname: "/dashboard", state: { chegada: true } });
    expect(screen.queryByTestId("assistente-abrir")).toBeNull();
  });
});

describe("painel", () => {
  it("abre do canto, foca o campo e esconde o botão", async () => {
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    const painel = screen.getByTestId("assistente-painel");
    expect(painel).toHaveAttribute("role", "dialog");
    expect(painel).toHaveAccessibleName("Sua assistente");
    expect(screen.getByTestId("assistente-input")).toHaveFocus();
    expect(screen.queryByTestId("assistente-abrir")).toBeNull();
    // Sem conversa nenhuma: as boas-vindas, no lugar da saudação e das sugestões.
    expect(screen.getByTestId("assistente-boas-vindas")).toBeInTheDocument();
    expect(screen.queryByTestId("assistente-sugestoes")).toBeNull();
    await waitFor(() => expect(painel).toHaveAttribute("data-fase", "aberto"));
  });

  it("quem já conversou vê o Seu dia no lugar da saudação e as sugestões logo abaixo, no painel vazio", () => {
    conversasFalsas = umaConversaAntiga();
    comODia({ seuDia: DIA_CHEIO });
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    const inicio = screen.getByTestId("assistente-inicio");
    const seuDia = within(inicio).getByTestId("seu-dia");
    expect(within(seuDia).getByRole("heading", { level: 3 })).toHaveTextContent("Bom dia, Ana. Hoje:");
    // A saudação de antes saiu: o Seu dia já cumprimenta.
    expect(screen.queryByText("Oi, Ana. Em que posso te ajudar?")).toBeNull();
    const sugestoes = within(inicio).getByTestId("assistente-sugestoes");
    expect(seuDia.compareDocumentPosition(sugestoes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // O parágrafo de ajuda continua, com as sugestões.
    expect(sugestoes).toHaveTextContent("Pergunte sobre contatos, negócios, funis, metas");
    expect(within(sugestoes).getByRole("group", { name: "Sugestões" })).toBeInTheDocument();
    expect(screen.queryByTestId("assistente-boas-vindas")).toBeNull();
  });

  it("fechar devolve o foco ao botão do canto", async () => {
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    fireEvent.click(screen.getByRole("button", { name: "Fechar a assistente" }));
    expect(screen.getByTestId("assistente-painel")).toHaveAttribute("data-fase", "fechando");
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
    expect(screen.getByTestId("assistente-abrir")).toHaveFocus();
  });

  it("Esc fecha", async () => {
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    fireEvent.keyDown(screen.getByTestId("assistente-input"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
    expect(screen.getByTestId("assistente-abrir")).toHaveFocus();
  });

  it("o tour começando com o painel aberto fecha o painel", async () => {
    const { rerender } = montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    tour.ativo = true;
    rerender(<MemoryRouter initialEntries={["/dashboard"]}>{arvore()}</MemoryRouter>);
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
    // o guia ocupa o canto: o botão só volta quando o tour acabar
    expect(screen.queryByTestId("assistente-abrir")).toBeNull();
  });

  it("no celular, o Tab fica preso no painel (os dois sentidos)", () => {
    celular();
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    const painel = screen.getByTestId("assistente-painel");
    expect(painel).toHaveAttribute("aria-modal", "true");
    const primeiro = screen.getByTestId("assistente-nova");
    // "Enviar" fica desativado com o campo vazio: o último focável é o campo
    const campo = screen.getByTestId("assistente-input");
    campo.focus();
    fireEvent.keyDown(campo, { key: "Tab" });
    expect(primeiro).toHaveFocus();
    fireEvent.keyDown(primeiro, { key: "Tab", shiftKey: true });
    expect(campo).toHaveFocus();
  });

  it("no computador, o Tab sai do painel (ele não é modal)", () => {
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.getByTestId("assistente-painel")).not.toHaveAttribute("aria-modal");
    const campo = screen.getByTestId("assistente-input");
    campo.focus();
    const ev = fireEvent.keyDown(campo, { key: "Tab" });
    expect(ev).toBe(true); // não foi impedido
  });

  it("no celular, abrir um link da resposta fecha o painel (a tela abre por trás dele)", async () => {
    celular();
    conversaFalsa = {
      id: "c1",
      titulo: "Negócios parados",
      atualizada: Date.now(),
      mensagens: [
        { papel: "usuario", texto: "Onde vejo os negócios?" },
        { papel: "assistente", texto: "Veja em [Negócios](/deals)." },
      ],
    };
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    fireEvent.click(screen.getByTestId("assistente-link"));
    expect(screen.getByTestId("onde")).toHaveTextContent("/deals");
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
  });

  it("no computador, o link da resposta abre a tela e o painel continua", () => {
    conversaFalsa = {
      id: "c1",
      titulo: "Negócios parados",
      atualizada: Date.now(),
      mensagens: [{ papel: "assistente", texto: "Veja em [Negócios](/deals)." }],
    };
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    fireEvent.click(screen.getByTestId("assistente-link"));
    expect(screen.getByTestId("onde")).toHaveTextContent("/deals");
    expect(screen.getByTestId("assistente-painel")).not.toHaveAttribute("data-fase", "fechando");
  });

  it("o título cabe numa linha: Sua assistente", () => {
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.getByRole("heading", { level: 2, name: "Sua assistente" })).toBeInTheDocument();
  });

  it("o cabeçalho mostra o rosto (40), com o anel só enquanto ela responde; sem a foto, o rosto desenhado", () => {
    enviandoFalso = true;
    const { unmount } = montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    const cabecalho = screen.getByRole("heading", { level: 2, name: "Sua assistente" }).closest("header")!;
    const rosto = within(cabecalho).getByTestId("assistente-rosto");
    expect(rosto).toHaveStyle({ width: "40px", height: "40px" });
    expect(rosto).toHaveClass("via-conversa-avatar-pulso");
    expect(cabecalho.querySelector("[data-desenho]")).toBeNull();
    unmount();
    enviandoFalso = false;
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.getByTestId("assistente-rosto")).not.toHaveClass("via-conversa-avatar-pulso");
    fireEvent.error(screen.getByTestId("assistente-rosto").querySelector("img")!);
    expect(screen.getByTestId("assistente-rosto-reserva")).toBeInTheDocument();
  });

  it("cada turno dela e o digitando começam com o rosto (20), com o anel fino para o fundo branco; nenhum símbolo no painel", () => {
    conversaFalsa = {
      id: "c1", titulo: "Funil", atualizada: Date.now(),
      mensagens: [
        { papel: "assistente", texto: "Oi! Em que posso ajudar?" },
        { papel: "assistente", texto: "Pergunte o que quiser." },
        { papel: "usuario", texto: "Como está meu funil?" },
        { papel: "assistente", texto: "Está bom." },
        { papel: "usuario", texto: "E as metas?" },
      ],
    };
    enviandoFalso = true;
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    // Dois turnos dela (o primeiro com duas falas) e o digitando depois da última pergunta.
    const rostos = screen.getAllByTestId("assistente-autor-rosto");
    expect(rostos).toHaveLength(3);
    for (const r of rostos) {
      expect(r).toHaveStyle({ width: "20px", height: "20px" });
      expect(r).toHaveClass(estilos.rostoNoBranco);
    }
    expect(screen.getByTestId("assistente-painel").querySelector("[data-desenho]")).toBeNull();
    fireEvent.error(rostos[0].querySelector("img")!);
    expect(screen.getByTestId("assistente-autor-rosto-reserva")).toBeInTheDocument();
  });

  it("expande e diminui", () => {
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    fireEvent.click(screen.getByRole("button", { name: "Expandir" }));
    expect(screen.getByRole("button", { name: "Diminuir" })).toBeInTheDocument();
  });
});

describe("ponto de novidade", () => {
  it("aparece depois do tour e some depois de abrir o painel", async () => {
    // Quem já conversou (em outro aparelho): só o anúncio do canto, sem o convite do assistente.
    conversasFalsas = umaConversaAntiga();
    vi.useFakeTimers();
    try {
      montar();
      expect(screen.getByTestId("canto-novidade")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(700);
      });
      // O canto é o rosto dela: o anúncio diz "nela", não mais "no símbolo".
      expect(screen.getByRole("status")).toHaveTextContent("A assistente está no canto inferior direito. Clique nela para conversar.");
      // O ponto de novidade fica junto do rosto, dentro do botão.
      expect(within(screen.getByTestId("assistente-abrir")).getByTestId("canto-novidade")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("assistente-abrir"));
      expect(window.localStorage.getItem("via:canto-visto:u1")).toBe("1");
      fireEvent.click(screen.getByRole("button", { name: "Fechar a assistente" }));
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(screen.getByTestId("assistente-abrir")).toBeInTheDocument();
      expect(screen.queryByTestId("canto-novidade")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("não aparece antes do tour nem para quem já abriu", () => {
    tour.visto = false;
    const { unmount } = montar();
    expect(screen.queryByTestId("canto-novidade")).toBeNull();
    unmount();
    tour.visto = true;
    window.localStorage.setItem("via:canto-visto:u1", "1");
    montar();
    expect(screen.queryByTestId("canto-novidade")).toBeNull();
  });
});

describe("convite do sistema da empresa no canto", () => {
  const comConvite = () =>
    window.localStorage.setItem("via:ferramenta:org-1", JSON.stringify({ usa: true, nome: "Bling", convite: "pendente", em: "" }));
  const esperarEntrada = async () => { await new Promise((r) => setTimeout(r, 700)); };

  it("aparece junto do canto depois do tour, e some com o tour ativo, com o painel aberto e fora da casca", async () => {
    // Quem já conversou com o assistente: o convite dele não vem, o do sistema sim.
    conversasFalsas = umaConversaAntiga();
    comConvite();
    const { rerender, unmount } = montar();
    expect(screen.queryByTestId("canto-convite")).toBeNull(); // a entrada espera 600 ms
    await waitFor(() => expect(screen.getByTestId("canto-convite")).toHaveTextContent("Vamos conectar o Bling?"));
    expect(screen.getByTestId("assistente-abrir")).toBeInTheDocument();
    // A marca que o CSS do canto lê: com o convite na tela, o guia em vídeo espera.
    expect(screen.getByTestId("canto-convite")).toHaveAttribute("data-convite-do-canto");

    tour.ativo = true;
    rerender(<MemoryRouter initialEntries={["/dashboard"]}>{arvore()}</MemoryRouter>);
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    unmount();

    tour.ativo = false;
    montar();
    await waitFor(() => expect(screen.getByTestId("canto-convite")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    await waitFor(() => expect(screen.queryByTestId("canto-convite")).toBeNull());
  });

  it("com a leitura das conversas falhando, o do sistema segue normal", async () => {
    falharamFalso = true;
    comConvite();
    montar();
    await waitFor(() => expect(screen.getByTestId("canto-convite")).toHaveTextContent("Vamos conectar o Bling?"));
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
  });

  it("não aparece antes do tour, na chegada, para quem não é admin, nem sem resposta de sistema", async () => {
    tour.visto = false;
    comConvite();
    let r = montar();
    await esperarEntrada();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    r.unmount();

    tour.visto = true;
    r = montar({ pathname: "/dashboard", state: { chegada: true } });
    await esperarEntrada();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    r.unmount();

    auth.isAdmin = false;
    r = montar();
    await esperarEntrada();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    r.unmount();

    auth.isAdmin = true;
    // Sem resposta de sistema: nem neste aparelho, nem no banco.
    ferramentas.banco?.limpar();
    reiniciarFerramentasDoBanco();
    window.localStorage.setItem("via:ferramenta:org-1", JSON.stringify({ usa: false, nome: null, convite: "dispensado", em: "" }));
    montar();
    await esperarEntrada();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
  });
});

describe("convite do assistente no canto", () => {
  const entrar = () => act(() => { vi.advanceTimersByTime(750); });
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("admin novo, depois do tour: o balão do assistente, com Me mostra e Agora não", () => {
    montar();
    entrar();
    const convite = screen.getByTestId("canto-assistente");
    expect(convite).toHaveAccessibleName(TEXTO_DO_CONVITE);
    expect(screen.getByTestId("canto-assistente-abrir")).toHaveTextContent("Me mostra");
    expect(screen.getByTestId("canto-assistente-agora-nao")).toHaveTextContent("Agora não");
  });

  it("Me mostra abre o painel com o pedido do convite, marca o canto visto e o convite não volta", () => {
    montar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-assistente-abrir"));
    // Uma vez só: o abrir com a pergunta já manda (nova conversa); o painel não manda de novo.
    expect(abrirFalso).toHaveBeenCalledTimes(1);
    expect(abrirFalso).toHaveBeenCalledWith(PEDIDO_DO_CONVITE);
    expect(enviarFalso).not.toHaveBeenCalled();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    expect(window.localStorage.getItem("via:canto-visto:u1")).toBe("1");
    expect(JSON.parse(window.localStorage.getItem("via:convite-assistente:u1")!).aceito).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Fechar a assistente" }));
    act(() => { vi.advanceTimersByTime(400); });
    entrar();
    expect(screen.getByTestId("assistente-abrir")).toBeInTheDocument();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
  });

  it.each<[string, () => void]>([
    ["para membro", () => { auth.isAdmin = false; }],
    ["antes do tour", () => { tour.visto = false; }],
    ["com o canto visto", () => { window.localStorage.setItem("via:canto-visto:u1", "1"); }],
    ["para quem já conversou (em qualquer aparelho)", () => { conversasFalsas = umaConversaAntiga(); }],
    ["com as conversas carregando", () => { carregandoFalso = true; }],
    ["com a assistente respondendo", () => { enviandoFalso = true; }],
    ["com a leitura das conversas falhando (não se sabe se já conversou)", () => { falharamFalso = true; }],
  ])("não aparece %s", (_nome, preparar) => {
    preparar();
    montar();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
  });
});

describe("boas-vindas do painel sem conversa", () => {
  const abrirPainel = (caminho = "/dashboard") => {
    montar(caminho);
    fireEvent.click(screen.getByTestId("assistente-abrir"));
  };
  const rotulos = () => screen.getAllByTestId("assistente-boas-vindas-acao").map((b) => b.textContent);

  it("admin: o título e as ações da IA de atendimento", () => {
    abrirPainel();
    expect(screen.getByTestId("assistente-boas-vindas")).toHaveTextContent("Oi, eu sou sua assistente. Posso fazer isto por você:");
    expect(rotulos()).toEqual(["Melhorar minha IA", "Uma resposta da IA saiu errada"]);
  });

  it("membro: as ações do dia a dia", () => {
    auth.isAdmin = false;
    abrirPainel();
    expect(rotulos()).toEqual(["Quem está esperando resposta?", "Minhas tarefas de hoje", "Negócios parados há mais de 7 dias"]);
  });

  it("o clique manda a pergunta da ação", () => {
    abrirPainel();
    fireEvent.click(screen.getByRole("button", { name: "Melhorar minha IA" }));
    expect(enviarFalso).toHaveBeenCalledTimes(1);
    expect(enviarFalso).toHaveBeenCalledWith(PEDIDO_DO_CONVITE);
  });

  it("no computador, depois da ação o foco volta ao campo da pergunta", () => {
    abrirPainel();
    const acao = screen.getByRole("button", { name: "Melhorar minha IA" });
    acao.focus();
    fireEvent.click(acao);
    expect(screen.getByTestId("assistente-input")).toHaveFocus();
  });

  it("no celular, depois da ação o foco vai para a área da conversa (o teclado não abre por cima)", () => {
    celular();
    abrirPainel();
    const acao = screen.getByRole("button", { name: "Melhorar minha IA" });
    acao.focus();
    fireEvent.click(acao);
    const area = screen.getByTestId("assistente-rolo");
    expect(area).toHaveFocus();
    expect(area).toHaveAttribute("tabindex", "-1");
  });

  it("as sugestões de hoje também: o foco vai ao campo no computador e à conversa no celular", () => {
    conversasFalsas = umaConversaAntiga();
    const r = montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    let sugestao = screen.getByRole("button", { name: "Resuma os números dos últimos 30 dias" });
    sugestao.focus();
    fireEvent.click(sugestao);
    expect(enviarFalso).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("assistente-input")).toHaveFocus();
    r.unmount();

    celular();
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    sugestao = screen.getByRole("button", { name: "Resuma os números dos últimos 30 dias" });
    sugestao.focus();
    fireEvent.click(sugestao);
    expect(screen.getByTestId("assistente-rolo")).toHaveFocus();
  });

  it("desligadas enquanto a assistente responde", () => {
    enviandoFalso = true;
    abrirPainel();
    for (const b of screen.getAllByTestId("assistente-boas-vindas-acao")) expect(b).toBeDisabled();
  });

  it("com alguma conversa, ou enquanto as conversas carregam, não aparecem", () => {
    conversasFalsas = umaConversaAntiga();
    const r = montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.queryByTestId("assistente-boas-vindas")).toBeNull();
    expect(screen.getByTestId("assistente-sugestoes")).toBeInTheDocument();
    r.unmount();

    conversasFalsas = [];
    carregandoFalso = true;
    abrirPainel();
    expect(screen.queryByTestId("assistente-boas-vindas")).toBeNull();
  });

  it("enquanto as conversas carregam, o Seu dia já aparece e só a parte de baixo espera, sem botões; depois, as boas-vindas", () => {
    carregandoFalso = true;
    comODia({ seuDia: DIA_CHEIO });
    const r = montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    const seuDia = screen.getByTestId("seu-dia");
    expect(within(seuDia).getByRole("button", { name: "Responder" })).toBeInTheDocument();
    const neutro = screen.getByTestId("assistente-carregando");
    expect(seuDia.compareDocumentPosition(neutro) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(neutro).toHaveAttribute("aria-busy", "true");
    expect(neutro.querySelector("button")).toBeNull();
    // Nem a saudação com as sugestões: a troca não muda o botão debaixo do dedo.
    expect(screen.queryByTestId("assistente-sugestoes")).toBeNull();
    expect(screen.queryByRole("group", { name: "Sugestões" })).toBeNull();
    carregandoFalso = false;
    r.rerender(<MemoryRouter initialEntries={["/dashboard"]}>{arvore()}</MemoryRouter>);
    expect(screen.queryByTestId("assistente-carregando")).toBeNull();
    expect(screen.getByTestId("assistente-boas-vindas")).toBeInTheDocument();
  });

  it("a leitura das conversas falhou: o Seu dia e as sugestões de hoje, sem as boas-vindas", () => {
    falharamFalso = true;
    abrirPainel();
    expect(screen.queryByTestId("assistente-boas-vindas")).toBeNull();
    expect(screen.getByTestId("assistente-sugestoes")).toBeInTheDocument();
    expect(within(screen.getByTestId("seu-dia")).getByRole("heading", { level: 3 })).toHaveTextContent("Bom dia, Ana. Hoje:");
    expect(screen.queryByText("Oi, Ana. Em que posso te ajudar?")).toBeNull();
  });
});

describe("sugestões e proposta", () => {
  it("em /settings, as 2 sugestões da IA de atendimento entram junto das 3 de antes", () => {
    conversasFalsas = umaConversaAntiga();
    montar("/settings/ia");
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    const grupo = screen.getByRole("group", { name: "Sugestões" });
    const textos = Array.from(grupo.querySelectorAll("button")).map((b) => b.textContent);
    expect(textos).toEqual([
      "O que ainda falta configurar?", "Quais automações estão ligadas?", "Como uso minha própria chave de IA?",
      "Otimize a IA para o meu negócio", "O que a IA não está sabendo responder?",
    ]);
  });

  it("membro em /settings vê só as 3 de antes: a tela de IA e a proposta são de administrador", () => {
    conversasFalsas = umaConversaAntiga();
    auth.isAdmin = false;
    montar("/settings/ia");
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    const grupo = screen.getByRole("group", { name: "Sugestões" });
    expect(Array.from(grupo.querySelectorAll("button")).map((b) => b.textContent)).toEqual([
      "O que ainda falta configurar?", "Quais automações estão ligadas?", "Como uso minha própria chave de IA?",
    ]);
  });

  it("fora de /settings, as sugestões novas não aparecem", () => {
    montar("/dashboard");
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.queryByText("Otimize a IA para o meu negócio")).toBeNull();
  });

  it("a resposta com proposta mostra o card logo abaixo do texto", () => {
    const id = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
    conversaFalsa = {
      id: "c1", titulo: "IA", atualizada: Date.now(),
      mensagens: [
        { papel: "usuario", texto: "Otimize a IA para o meu negócio" },
        { papel: "assistente", texto: "Preparei uma proposta.", proposta: { id } },
        { papel: "assistente", texto: "Mais alguma coisa?" },
      ],
    };
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    const cards = screen.getAllByTestId("proposta-card-falso");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toHaveTextContent(id);
    // O card recebe de quando o navegador viu a proposta (a idade conta daí).
    expect(cards[0]).toHaveAttribute("data-vista-em", "1234");
    const [resposta] = screen.getAllByTestId("assistente-resposta");
    expect(resposta).toContainElement(cards[0]);
    expect(resposta).toHaveTextContent("Preparei uma proposta.");
  });

  it("no computador, Abrir em Fatos fecha o painel e sai do modo grande; o link da resposta continua sem fechar", async () => {
    const fato: FatoSugerido = { titulo: "Desconto à vista", texto: "Pix tem 5% de desconto.", pergunta: null, aviso: null };
    conversaFalsa = {
      id: "c1", titulo: "IA", atualizada: Date.now(),
      mensagens: [{ papel: "assistente", texto: "Veja em [Negócios](/deals). Preparei o fato.", fato }],
    };
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    fireEvent.click(screen.getByRole("button", { name: "Expandir" }));
    // O link da resposta, no computador, não fecha (como antes).
    fireEvent.click(screen.getByTestId("assistente-link"));
    expect(screen.getByTestId("assistente-painel")).not.toHaveAttribute("data-fase", "fechando");
    fireEvent.click(screen.getByRole("button", { name: "Expandir" }));
    fireEvent.click(screen.getByTestId("fato-abrir"));
    expect(screen.getByTestId("onde")).toHaveTextContent("/settings/ia");
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
    // Reaberto, o painel volta no tamanho normal.
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.getByRole("button", { name: "Expandir" })).toBeInTheDocument();
  });

  it("a resposta com fato mostra o card do fato depois do da proposta, e Abrir em Fatos leva a Conhecimento", () => {
    const id = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
    const fato: FatoSugerido = { titulo: "Desconto à vista", texto: "Pix tem 5% de desconto.", pergunta: null, aviso: null };
    conversaFalsa = {
      id: "c1", titulo: "IA", atualizada: Date.now(),
      mensagens: [
        { papel: "usuario", texto: "O certo é 5% no Pix" },
        { papel: "assistente", texto: "Preparei o fato.", proposta: { id }, fato },
        { papel: "assistente", texto: "Mais alguma coisa?" },
      ],
    };
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    const cards = screen.getAllByTestId("fato-sugerido");
    expect(cards).toHaveLength(1);
    const [resposta] = screen.getAllByTestId("assistente-resposta");
    expect(resposta).toContainElement(cards[0]);
    expect(cards[0]).toHaveTextContent("Desconto à vista");
    const posicao = screen.getByTestId("proposta-card-falso").compareDocumentPosition(cards[0]);
    expect(posicao & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByTestId("fato-abrir"));
    expect(screen.getByTestId("onde")).toHaveTextContent("/settings/ia");
  });
});

describe("o show do cursor", () => {
  const REVISAO: Roteiro = {
    caminho: "revisao", propostaId: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b", antes: "a", depois: "b",
    primeiroPassoNoCampo: 3, digitados: 1, deUmaVez: 0, passos: [],
  };
  const comShow = (fase: ShowEmCurso["fase"], extra: Partial<ShowEmCurso> = {}): ShowEmCurso => ({
    id: "show-1", roteiro: REVISAO, passo: 4, legenda: "Trocando o trecho 1", fase, aviso: null, ...extra,
  });
  /** Monta com o painel aberto e devolve como redesenhar com outro show. */
  function abertoComShow() {
    const r = montar("/settings/ia");
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    return (show: ShowEmCurso | null) => {
      showFalso = show;
      r.rerender(<MemoryRouter initialEntries={["/settings/ia"]}>{arvore()}</MemoryRouter>);
    };
  }

  /** Monta com o painel fechado e devolve como redesenhar com outro show. */
  function fechadoComShow(caminho = "/whatsapp") {
    const r = montar(caminho);
    return (show: ShowEmCurso | null) => {
      showFalso = show;
      r.rerender(<MemoryRouter initialEntries={[caminho]}>{arvore()}</MemoryRouter>);
    };
  }
  const falado = () => screen.getByTestId("assistente-show-falado");

  it("durante o show o painel vira a barra, com a legenda à vista, e volta no fim", () => {
    const trocar = abertoComShow();
    expect(screen.getByTestId("assistente-painel")).toHaveAttribute("data-assistente-camada");
    trocar(comShow("andando"));
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    // O botão do canto também espera: a assistente é o cursor agora.
    expect(screen.queryByTestId("assistente-abrir")).toBeNull();
    const barra = screen.getByTestId("assistente-barra");
    expect(barra).toHaveAttribute("data-assistente-camada");
    const texto = screen.getByTestId("assistente-barra-texto");
    expect(texto).toHaveTextContent("A assistente está mexendo na tela");
    expect(screen.getByTestId("assistente-barra-legenda")).toHaveTextContent("Trocando o trecho 1");
    trocar(null);
    expect(screen.queryByTestId("assistente-barra")).toBeNull();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
  });

  it("a barra mostra o rosto (28), com o anel fino para o fundo branco e sem o símbolo; sem a foto, o rosto desenhado", () => {
    const trocar = fechadoComShow();
    trocar(comShow("andando"));
    const barra = screen.getByTestId("assistente-barra");
    const rosto = within(barra).getByTestId("assistente-barra-rosto");
    expect(rosto).toHaveStyle({ width: "28px", height: "28px" });
    expect(rosto).toHaveClass(estilos.rostoNoBranco);
    // Na barra ela não está escrevendo: o anel que pulsa fica apagado.
    expect(rosto).not.toHaveClass("via-conversa-avatar-pulso");
    expect(barra.querySelector("[data-desenho]")).toBeNull();
    fireEvent.error(rosto.querySelector("img")!);
    expect(within(barra).getByTestId("assistente-barra-rosto-reserva")).toBeInTheDocument();
  });

  it("a barra mostra a legenda da espera e o aviso da recusa", () => {
    const trocar = fechadoComShow("/settings/ia");
    trocar(comShow("esperando", { legenda: "Preparando a melhora. Leva cerca de 1 minuto." }));
    expect(screen.getByTestId("assistente-barra-legenda")).toHaveTextContent("Preparando a melhora. Leva cerca de 1 minuto.");
    trocar(comShow("noAplicar", { legenda: "É só clicar para aplicar", aviso: "O prompt da IA mudou." }));
    expect(screen.getByTestId("assistente-barra-aviso")).toHaveTextContent("O prompt da IA mudou.");
  });

  it("a região falada fica sempre montada, e o primeiro texto do show chega nela", () => {
    const trocar = fechadoComShow("/settings/ia");
    // Antes do show ela já existe (vazia): o leitor de tela só lê o que muda numa região que já existia.
    const regiao = falado();
    expect(regiao).toHaveAttribute("aria-live", "polite");
    expect(regiao).toHaveTextContent("");
    trocar(comShow("esperando", { legenda: "Preparando a melhora. Leva cerca de 1 minuto." }));
    expect(falado()).toBe(regiao);
    expect(regiao).toHaveTextContent("A assistente está mexendo na tela. Preparando a melhora. Leva cerca de 1 minuto.");
    trocar(comShow("noAplicar", { legenda: "É só clicar para aplicar", aviso: "O prompt da IA mudou." }));
    expect(regiao).toHaveTextContent("É só clicar para aplicar. O prompt da IA mudou.");
    trocar(null);
    expect(regiao).toHaveTextContent("");
  });

  it("Parar na barra encerra o show", () => {
    const trocar = abertoComShow();
    trocar(comShow("esperando"));
    fireEvent.click(screen.getByTestId("assistente-barra-parar"));
    expect(controleFalso.parar).toHaveBeenCalledWith("pessoa");
  });

  it("Esc na barra encerra o show", () => {
    const trocar = abertoComShow();
    trocar(comShow("andando"));
    fireEvent.keyDown(screen.getByTestId("assistente-barra-parar"), { key: "Escape" });
    expect(controleFalso.parar).toHaveBeenCalledWith("esc");
  });

  it("pausado: a barra pergunta Continuo? e Continuar segue", () => {
    const trocar = abertoComShow();
    trocar(comShow("pausado"));
    expect(screen.getByTestId("assistente-barra-texto")).toHaveTextContent("Continuo?");
    fireEvent.click(screen.getByTestId("assistente-barra-continuar"));
    expect(controleFalso.continuar).toHaveBeenCalledTimes(1);
  });

  describe("o Foi isto? fica na barra (o painel esconderia a bolha marcada)", () => {
    for (const onde of ["computador", "celular"] as const) {
      it(`no ${onde}: a barra, não o painel, com Sim, Não e Parar; o painel não abre sozinho`, () => {
        if (onde === "celular") celular();
        const trocar = abertoComShow();
        trocar(comShow("naMensagem", { legenda: "Foi isto?" }));
        expect(screen.queryByTestId("assistente-painel")).toBeNull();
        expect(screen.getByTestId("assistente-barra-texto")).toHaveTextContent("Foi isto?");
        for (const id of ["sim", "nao", "parar"]) expect(screen.getByTestId(`assistente-barra-${id}`)).toBeInTheDocument();
      });
    }

    it("com o painel fechado, ele não abre sozinho", () => {
      const trocar = fechadoComShow();
      trocar(comShow("naMensagem", { legenda: "Foi isto?" }));
      expect(screen.queryByTestId("assistente-painel")).toBeNull();
      expect(screen.getByTestId("assistente-barra")).toBeInTheDocument();
    });

    it("Sim abre o painel e responde sim na conversa de agora (sem nova)", () => {
      const trocar = fechadoComShow();
      trocar(comShow("naMensagem", { legenda: "Foi isto?" }));
      fireEvent.click(screen.getByTestId("assistente-barra-sim"));
      expect(enviarFalso).toHaveBeenCalledTimes(1);
      expect(enviarFalso).toHaveBeenCalledWith("sim");
      // O show sai (o contexto para com "respondeu" no enviar): o painel aparece aberto.
      trocar(null);
      expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    });

    it("Sim fica desligado enquanto a assistente responde", () => {
      enviandoFalso = true;
      const trocar = fechadoComShow();
      trocar(comShow("naMensagem", { legenda: "Foi isto?" }));
      expect(screen.getByTestId("assistente-barra-sim")).toBeDisabled();
    });

    it("Não abre o painel sem parar o show, com o foco no compositor", () => {
      const trocar = fechadoComShow();
      trocar(comShow("naMensagem", { legenda: "Foi isto?" }));
      fireEvent.click(screen.getByTestId("assistente-barra-nao"));
      expect(controleFalso.parar).not.toHaveBeenCalled();
      expect(screen.queryByTestId("assistente-barra")).toBeNull();
      expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
      expect(screen.getByTestId("assistente-faixa-show")).toHaveTextContent("Foi isto?");
      expect(document.activeElement).toBe(screen.getByTestId("assistente-input"));
      expect(enviarFalso).not.toHaveBeenCalled();
    });
  });

  it("no computador, parado no Aplicar, o painel fica (o pode vale por ele), com o aviso da recusa", () => {
    const trocar = abertoComShow();
    trocar(comShow("noAplicar", { legenda: "É só clicar para aplicar", aviso: "O prompt da IA mudou." }));
    expect(screen.queryByTestId("assistente-barra")).toBeNull();
    expect(screen.getByTestId("assistente-faixa-show")).toHaveTextContent("É só clicar para aplicar");
    expect(screen.getByTestId("assistente-faixa-show")).toHaveTextContent("O prompt da IA mudou.");
    expect(screen.getByTestId("assistente-input")).toBeInTheDocument();
  });

  it("no celular, parado no Aplicar, a barra fica e diz É só tocar em Aplicar", () => {
    celular();
    const trocar = abertoComShow();
    trocar(comShow("noAplicar", { legenda: "É só clicar para aplicar" }));
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(screen.getByTestId("assistente-barra-texto")).toHaveTextContent("É só tocar em Aplicar");
  });

  it("no computador, depois de aplicada, o painel não volta a virar barra (o clique em Versões)", () => {
    const COM_APLICAR: Roteiro = {
      ...REVISAO,
      passos: [
        { tipo: "pararNoAplicar", alvos: ["[data-assistente-alvo='aplicar-no-campo']"], propostaId: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b", legenda: "É só clicar para aplicar" },
        { tipo: "clicar", alvos: ["[data-assistente-alvo='ia-aba-versoes']"], legenda: "Pronto. A versão nova está aqui." },
      ],
    } as Roteiro;
    const trocar = abertoComShow();
    trocar(comShow("noAplicar", { roteiro: COM_APLICAR, passo: 0 }));
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    trocar(comShow("andando", { roteiro: COM_APLICAR, passo: 1, legenda: "Pronto. A versão nova está aqui." }));
    expect(screen.queryByTestId("assistente-barra")).toBeNull();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    // Antes do Aplicar, andando, é barra.
    trocar(comShow("andando", { roteiro: COM_APLICAR, passo: 0 }));
    expect(screen.getByTestId("assistente-barra")).toBeInTheDocument();
  });

  it("fechar o painel no meio do show mostra a barra: a pessoa nunca fica sem o Parar", () => {
    const trocar = abertoComShow();
    trocar(comShow("noAplicar", { legenda: "É só clicar para aplicar" }));
    expect(screen.queryByTestId("assistente-barra")).toBeNull();
    fireEvent.click(screen.getByTestId("assistente-fechar"));
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(screen.getByTestId("assistente-barra-parar")).toBeInTheDocument();
    expect(screen.getByTestId("assistente-barra-texto")).toHaveTextContent("É só clicar para aplicar");
  });

  it("o painel sai para a barra com o foco no Parar, e volta com o foco no compositor", () => {
    const trocar = abertoComShow();
    trocar(comShow("noAplicar", { legenda: "É só clicar para aplicar" }));
    screen.getByTestId("assistente-input").focus();
    trocar(comShow("andando"));
    expect(document.activeElement).toBe(screen.getByTestId("assistente-barra-parar"));
    trocar(null);
    expect(document.activeElement).toBe(screen.getByTestId("assistente-input"));
  });

  it("Esc no painel durante o show encerra o show e não fecha o painel", () => {
    const trocar = abertoComShow();
    trocar(comShow("noAplicar", { legenda: "É só clicar para aplicar" }));
    fireEvent.keyDown(screen.getByTestId("assistente-painel"), { key: "Escape" });
    expect(controleFalso.parar).toHaveBeenCalledWith("esc");
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
  });

  it("o painel virar a barra do show para o ditado", () => {
    const tirar = instalarReconhecedorFalso();
    try {
      const trocar = abertoComShow();
      fireEvent.click(screen.getByTestId("ditado-botao"));
      const r = ReconhecedorFalso.ultima;
      trocar(comShow("andando"));
      expect(screen.getByTestId("assistente-barra")).toBeInTheDocument();
      expect(r.abortado).toBe(1);
    } finally {
      tirar();
    }
  });

  describe("o fim do irParaTela (abrir a tela pedida)", () => {
    const IR: Roteiro = {
      caminho: "irParaTela", tela: "contatos",
      passos: [{ tipo: "ir", rota: "/contacts", alvos: ["[data-assistente-alvo='menu-contatos']"], legenda: "Abrindo Contatos", exato: true }],
    };
    const indo = () => comShow("andando", { roteiro: IR, passo: 0, legenda: "Abrindo Contatos" });

    /** Tudo o que montou e tudo o que ganhou foco a partir de agora, mesmo que só por um instante. */
    function vigiar() {
      const montados: string[] = [];
      const anotar = (registros: MutationRecord[]) => {
        for (const r of registros) {
          for (const n of Array.from(r.addedNodes)) {
            if (!(n instanceof HTMLElement)) continue;
            for (const el of [n, ...Array.from(n.querySelectorAll("[data-testid]"))]) {
              const id = el.getAttribute("data-testid");
              if (id) montados.push(id);
            }
          }
        }
      };
      const observador = new MutationObserver(anotar);
      observador.observe(document.body, { childList: true, subtree: true });
      const focados: string[] = [];
      const aoFocar = (e: FocusEvent) => focados.push((e.target as HTMLElement).getAttribute?.("data-testid") ?? "");
      document.addEventListener("focusin", aoFocar);
      return () => {
        // O que ainda não chegou ao observador também conta.
        anotar(observador.takeRecords());
        observador.disconnect();
        document.removeEventListener("focusin", aoFocar);
        return { montados, focados };
      };
    }

    it("no celular, o painel vai da barra direto a fechado: não monta de novo e o foco fica no botão do canto", () => {
      celular();
      const trocar = abertoComShow();
      trocar(indo());
      expect(screen.queryByTestId("assistente-painel")).toBeNull();
      const parar = vigiar();
      // O contexto termina o show e fecha o painel no mesmo instante.
      act(() => {
        showFalso = null;
        mudarAbertoDeFora(false);
      });
      const { montados, focados } = parar();
      expect(montados).not.toContain("assistente-painel");
      expect(focados).not.toContain("assistente-input");
      // Já fechado, sem esperar a animação de fechar.
      expect(screen.queryByTestId("assistente-painel")).toBeNull();
      expect(document.activeElement).toBe(screen.getByTestId("assistente-abrir"));
    });

    it("no computador, nada muda: o painel volta com o foco no compositor", () => {
      const trocar = abertoComShow();
      trocar(indo());
      expect(screen.queryByTestId("assistente-painel")).toBeNull();
      trocar(null);
      expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
      expect(screen.getByTestId("assistente-painel")).not.toHaveAttribute("data-fase", "fechando");
      expect(document.activeElement).toBe(screen.getByTestId("assistente-input"));
    });
  });

  it("o motivo da última parada aparece no painel", () => {
    avisoDoShowFalso = "O prompt na tela mudou. Parei para não apagar o que você escreveu.";
    abertoComShow();
    expect(screen.getByTestId("assistente-aviso-show")).toHaveTextContent("Parei para não apagar");
  });
});

describe("responder falando", () => {
  let tirar: (() => void) | null = null;
  beforeEach(() => {
    tirar = instalarReconhecedorFalso();
  });
  afterEach(() => {
    tirar?.();
    tirar = null;
  });

  function abrir() {
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
  }

  it("some sem a API do navegador", () => {
    tirar?.();
    tirar = null;
    abrir();
    expect(screen.queryByTestId("ditado-botao")).toBeNull();
    expect(screen.getByTestId("assistente-enviar")).toBeInTheDocument();
  });

  it("o microfone fica antes do enviar e tocar nele não envia o formulário", () => {
    abrir();
    const ditar = screen.getByRole("button", { name: "Ditar" });
    expect(ditar.compareDocumentPosition(screen.getByTestId("assistente-enviar")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(screen.getByTestId("assistente-input"), { target: { value: "Como está o funil?" } });
    fireEvent.click(ditar);
    expect(enviarFalso).not.toHaveBeenCalled();
    expect(screen.getByTestId("assistente-input")).toHaveValue("Como está o funil?");
  });

  it("o texto ditado vai para o campo, depois do que já estava escrito", () => {
    abrir();
    fireEvent.change(screen.getByTestId("assistente-input"), { target: { value: "Quais" } });
    fireEvent.click(screen.getByTestId("ditado-botao"));
    act(() => ReconhecedorFalso.ultima.falar("tarefas estão atrasadas"));
    act(() => ReconhecedorFalso.ultima.terminar());
    expect(screen.getByTestId("assistente-input")).toHaveValue("Quais tarefas estão atrasadas");
    expect(enviarFalso).not.toHaveBeenCalled();
  });

  it("no limite do campo, o ditado corta sem partir palavra, para e avisa", () => {
    abrir();
    const base = "a".repeat(1990);
    fireEvent.change(screen.getByTestId("assistente-input"), { target: { value: base } });
    fireEvent.click(screen.getByTestId("ditado-botao"));
    const r = ReconhecedorFalso.ultima;
    act(() => r.falar("palavra comprida demais"));
    // 1990 + " palavra" = 1998; "comprida" passaria de 2000 e não entra pela metade.
    expect(screen.getByTestId("assistente-input")).toHaveValue(`${base} palavra`);
    expect(r.abortado).toBe(1);
    expect(screen.getByTestId("ditado-botao")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("assistente-aviso-ditado")).toHaveTextContent(TEXTOS_DO_DITADO.limite);
  });

  it("com o campo cheio, tocar em Ditar não começa e avisa", () => {
    abrir();
    fireEvent.change(screen.getByTestId("assistente-input"), { target: { value: "a".repeat(2000) } });
    fireEvent.click(screen.getByTestId("ditado-botao"));
    expect(ReconhecedorFalso.instancias).toHaveLength(0);
    expect(screen.getByTestId("assistente-aviso-ditado")).toHaveTextContent(TEXTOS_DO_DITADO.limite);
  });

  it("enviar durante o ditado não devolve o texto ao campo", () => {
    abrir();
    fireEvent.click(screen.getByTestId("ditado-botao"));
    const r = ReconhecedorFalso.ultima;
    act(() => r.falar("Como está"));
    fireEvent.click(screen.getByTestId("assistente-enviar"));
    expect(enviarFalso).toHaveBeenCalledWith("Como está");
    expect(r.abortado).toBe(1);
    act(() => r.falar("Como está meu funil"));
    expect(screen.getByTestId("assistente-input")).toHaveValue("");
  });

  it("o aviso aparece, descreve o campo e o leitor de tela o ouve numa região já montada", () => {
    abrir();
    const anuncio = screen.getByTestId("assistente-ditado-anuncio");
    expect(anuncio).toHaveAttribute("role", "status");
    expect(anuncio).toHaveTextContent("");
    expect(screen.getByTestId("assistente-input")).not.toHaveAttribute("aria-describedby");
    fireEvent.click(screen.getByTestId("ditado-botao"));
    act(() => ReconhecedorFalso.ultima.errar("not-allowed"));
    const aviso = screen.getByTestId("assistente-aviso-ditado");
    expect(aviso).not.toHaveAttribute("role");
    expect(aviso).toHaveTextContent(TEXTOS_DO_DITADO.semPermissao);
    expect(screen.getByTestId("assistente-ditado-anuncio")).toBe(anuncio);
    expect(anuncio).toHaveTextContent(TEXTOS_DO_DITADO.semPermissao);
    expect(screen.getByTestId("assistente-input")).toHaveAttribute("aria-describedby", aviso.id);
  });

  it("o aviso não volta ao reabrir o painel", async () => {
    abrir();
    fireEvent.click(screen.getByTestId("ditado-botao"));
    act(() => ReconhecedorFalso.ultima.errar("not-allowed"));
    expect(screen.getByTestId("assistente-aviso-ditado")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("assistente-fechar"));
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    expect(screen.queryByTestId("assistente-aviso-ditado")).toBeNull();
    expect(screen.getByTestId("assistente-ditado-anuncio")).toHaveTextContent("");
  });

  it("fechar o painel para o ditado", () => {
    abrir();
    fireEvent.click(screen.getByTestId("ditado-botao"));
    const r = ReconhecedorFalso.ultima;
    fireEvent.click(screen.getByTestId("assistente-fechar"));
    expect(r.abortado).toBe(1);
  });
});

describe("o Seu dia na tela inicial", () => {
  const abrirPainel = () => fireEvent.click(screen.getByTestId("assistente-abrir"));

  it("quem nunca conversou: o Seu dia no topo e, logo abaixo, as boas-vindas com o título delas", () => {
    comODia({ seuDia: DIA_CHEIO });
    montar();
    abrirPainel();
    const seuDia = screen.getByTestId("seu-dia");
    const boasVindas = screen.getByTestId("assistente-boas-vindas");
    expect(seuDia.compareDocumentPosition(boasVindas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(boasVindas).toHaveTextContent("Oi, eu sou sua assistente. Posso fazer isto por você:");
    expect(screen.queryByTestId("assistente-sugestoes")).toBeNull();
  });

  it("com o Seu dia carregando, o esqueleto da seção; as sugestões embaixo não esperam por ele", () => {
    conversasFalsas = umaConversaAntiga();
    comODia({ seuDia: null, carregando: true });
    montar();
    abrirPainel();
    expect(screen.getByTestId("seu-dia-esqueleto")).toBeInTheDocument();
    expect(screen.getByTestId("assistente-sugestoes")).toBeInTheDocument();
  });

  it("com erro, a saudação de hoje no lugar do Seu dia, as sugestões embaixo e nenhum número no botão", () => {
    conversasFalsas = umaConversaAntiga();
    comODia({ seuDia: DIA_CHEIO, erro: new Error("falhou") });
    montar();
    expect(screen.queryByTestId("canto-numero")).toBeNull();
    expect(screen.getByTestId("assistente-abrir")).toHaveAccessibleName("Fale com a assistente");
    abrirPainel();
    expect(screen.getByTestId("seu-dia-saudacao-de-hoje")).toHaveTextContent("Oi, Ana. Em que posso te ajudar?");
    expect(screen.queryByTestId("seu-dia")).toBeNull();
    expect(screen.getByTestId("assistente-sugestoes")).toBeInTheDocument();
  });

  it("os nomes de clientes do Seu dia ficam sob a máscara da telemetria; as sugestões, não", () => {
    conversasFalsas = umaConversaAntiga();
    comODia({ seuDia: DIA_CHEIO });
    montar();
    abrirPainel();
    expect(screen.getByText("Bruno Lima").closest("[data-via-mask]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Responder" }).closest("[data-via-mask]")).not.toBeNull();
    expect(screen.getByRole("group", { name: "Sugestões" }).closest("[data-via-mask]")).toBeNull();
  });

  it("com uma conversa aberta, o painel mostra a conversa, sem o Seu dia", () => {
    comODia({ seuDia: DIA_CHEIO });
    conversaFalsa = { id: "c1", titulo: "Funil", atualizada: Date.now(), mensagens: [{ papel: "usuario", texto: "Como está meu funil?" }] };
    montar();
    abrirPainel();
    expect(screen.queryByTestId("assistente-inicio")).toBeNull();
    expect(screen.queryByTestId("seu-dia")).toBeNull();
    expect(screen.getByText("Como está meu funil?")).toBeInTheDocument();
  });

  it("pede o resumo com o painel fechado e, com ele aberto, também a meta e a equipe", () => {
    montar();
    expect(seuDiaFalso.pedidos.at(-1)).toEqual({ painelAberto: false });
    abrirPainel();
    expect(seuDiaFalso.pedidos.at(-1)).toEqual({ painelAberto: true });
  });

  it("Preparar manda a pergunta pronta como uma sugestão, e o foco volta ao campo", () => {
    comODia({ seuDia: DIA_CHEIO });
    montar();
    abrirPainel();
    fireEvent.click(screen.getByRole("button", { name: "Preparar" }));
    expect(enviarFalso).toHaveBeenCalledTimes(1);
    expect(enviarFalso).toHaveBeenCalledWith(PERGUNTA_DA_REUNIAO);
    expect(screen.getByTestId("assistente-input")).toHaveFocus();
  });

  it("no computador, Ver tarefas abre a tela com o painel aberto; Responder abre a conversa e fecha o painel", async () => {
    comODia({ seuDia: DIA_CHEIO });
    montar();
    abrirPainel();
    fireEvent.click(screen.getByRole("button", { name: "Ver tarefas" }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/tasks");
    expect(screen.getByTestId("assistente-painel")).not.toHaveAttribute("data-fase", "fechando");
    fireEvent.click(screen.getByRole("button", { name: "Responder" }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/whatsapp");
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
  });

  it("no celular, até o Ver tarefas fecha o painel (ele cobre a tela)", async () => {
    celular();
    comODia({ seuDia: DIA_CHEIO });
    montar();
    abrirPainel();
    fireEvent.click(screen.getByRole("button", { name: "Ver tarefas" }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/tasks");
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
  });

  it("navegar pelo Seu dia tira o painel do modo grande: a tela pedida aparece ao lado", () => {
    comODia({ seuDia: DIA_CHEIO });
    montar();
    abrirPainel();
    fireEvent.click(screen.getByRole("button", { name: "Expandir" }));
    expect(screen.getByTestId("assistente-painel")).toHaveClass(estilos.grande);
    fireEvent.click(screen.getByRole("button", { name: "Ver tarefas" }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/tasks");
    // No computador o painel fica, no tamanho de antes.
    expect(screen.getByTestId("assistente-painel")).not.toHaveClass(estilos.grande);
    expect(screen.getByRole("button", { name: "Expandir" })).toBeInTheDocument();
  });

  it("o cartão vem sob demanda, com o foco no título; Esc dentro dele fecha só o cartão: o painel fica e o foco volta ao botão", async () => {
    comODia({ seuDia: { ...DIA_CHEIO, linhas: [PARADOS], pendentes: 1 } });
    // O cartão grava pelos hooks da tela, que pedem o cliente das consultas.
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/dashboard"]}>{arvore()}</MemoryRouter>
      </QueryClientProvider>,
    );
    abrirPainel();
    const criar = screen.getByRole("button", { name: "Criar tarefa" });
    fireEvent.click(criar);
    const titulo = await screen.findByRole("heading", { name: "Criar tarefa" });
    await waitFor(() => expect(titulo).toHaveFocus());
    expect(screen.getByRole("checkbox", { name: "Negócio: Contrato Acme" })).toBeChecked();
    const campo = screen.getByLabelText("Título");
    campo.focus();
    fireEvent.keyDown(campo, { key: "Escape" });
    expect(screen.queryByTestId("seu-dia-cartao-tarefa")).toBeNull();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    expect(screen.getByTestId("assistente-painel")).not.toHaveAttribute("data-fase", "fechando");
    expect(criar).toHaveFocus();
    // O Esc seguinte, fora do cartão, fecha o painel, como sempre.
    fireEvent.keyDown(criar, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
  });

  it("o rascunho vai no state para a conversa, o painel fecha e o foco que já está no campo da conversa fica lá", async () => {
    vi.mocked(pedirRascunho).mockResolvedValue({ rascunho: "Oi, Bruno! Consegue falar hoje?" });
    comODia({ seuDia: DIA_CHEIO });
    montarCom("/dashboard", <CampoDaConversa />);
    abrirPainel();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sugerir resposta" }));
    });
    const campo = screen.getByTestId("campo-da-conversa");
    expect(campo).toHaveValue("Oi, Bruno! Consegue falar hoje?");
    expect(campo).toHaveAttribute("data-busca", "?conversa=c1");
    expect(screen.getByTestId("onde")).toHaveTextContent("/whatsapp");
    expect(campo).toHaveFocus();
    await waitFor(() => expect(screen.queryByTestId("assistente-painel")).toBeNull());
    // Fechado o painel, o foco continua no campo da conversa: não volta ao botão do canto.
    expect(campo).toHaveFocus();
    expect(screen.getByTestId("assistente-abrir")).not.toHaveFocus();
  });
});

describe("o número do Seu dia no botão do canto", () => {
  it("mostra o número de coisas a fazer no lugar do ponto de novidade, e ele entra no nome do botão", () => {
    comODia({ seuDia: DIA_CHEIO });
    montar();
    const botao = screen.getByTestId("assistente-abrir");
    expect(within(botao).getByTestId("canto-numero")).toHaveTextContent("2");
    expect(within(botao).queryByTestId("canto-novidade")).toBeNull();
    expect(botao).toHaveAccessibleName("Fale com a assistente. 2 coisas esperando você.");
  });

  it("acima de 9, 9+; zerou, some e o ponto de novidade volta", () => {
    comODia({ seuDia: { ...DIA_CHEIO, pendentes: 12 } });
    const { unmount } = montar();
    expect(screen.getByTestId("canto-numero")).toHaveTextContent("9+");
    expect(screen.getByTestId("assistente-abrir")).toHaveAccessibleName("Fale com a assistente. Mais de 9 coisas esperando você.");
    unmount();
    comODia({ seuDia: DIA_VAZIO });
    montar();
    expect(screen.queryByTestId("canto-numero")).toBeNull();
    expect(screen.getByTestId("canto-novidade")).toBeInTheDocument();
  });

  it("enquanto o resumo não chegou, nenhum número", () => {
    comODia({ seuDia: null, carregando: true });
    montar();
    expect(screen.queryByTestId("canto-numero")).toBeNull();
  });

  it("o número não depende do carregando: com o resumo na mão, ele aparece mesmo com uma leitura a caminho", () => {
    comODia({ seuDia: DIA_CHEIO, carregando: true });
    montar();
    expect(screen.getByTestId("canto-numero")).toHaveTextContent("2");
    expect(screen.getByTestId("assistente-abrir")).toHaveAccessibleName("Fale com a assistente. 2 coisas esperando você.");
  });

  it("enquanto o Seu dia carrega, nem o ponto de novidade (ele entraria e logo daria lugar ao número); depois, o número ou o ponto", () => {
    comODia({ seuDia: null, carregando: true });
    const r = montarCom("/dashboard", null);
    expect(screen.getByTestId("assistente-abrir")).toBeInTheDocument();
    expect(screen.queryByTestId("canto-novidade")).toBeNull();
    expect(screen.queryByTestId("canto-numero")).toBeNull();
    comODia({ seuDia: DIA_CHEIO });
    r.redesenhar();
    expect(screen.getByTestId("canto-numero")).toHaveTextContent("2");
    expect(screen.queryByTestId("canto-novidade")).toBeNull();
    comODia({ seuDia: DIA_VAZIO });
    r.redesenhar();
    expect(screen.getByTestId("canto-novidade")).toBeInTheDocument();
  });
});

describe("a abertura automática do Seu dia", () => {
  const HOJE = "2026-11-20";
  const UUID = "/contacts/0b6f1c2a-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
  const larguraOriginal = window.innerWidth;
  const larguraDaJanela = (largura: number) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: largura });
  };
  /** Deixa o banco falso (os sistemas da empresa) responder: o convite decide, e o Seu dia logo depois. */
  const assentar = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
  /** A espera do balão do canto (600 ms). */
  const entrar = () => act(() => { vi.advanceTimersByTime(750); });
  const fecharPainel = () => {
    fireEvent.click(screen.getByTestId("assistente-fechar"));
    act(() => { vi.advanceTimersByTime(400); });
  };
  /** O clique da pessoa: o toque (pointerdown) e o click. O fireEvent.click sozinho é o de um código. */
  const clicar = (alvo: HTMLElement) => {
    fireEvent.pointerDown(alvo);
    fireEvent.click(alvo);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    // 10h em Brasília.
    vi.setSystemTime(new Date("2026-11-20T13:00:00.000Z"));
    // Quem já conversou com a assistente: o convite do primeiro dia não vem, e a fila fica livre.
    conversasFalsas = umaConversaAntiga();
    comODia({ seuDia: DIA_CHEIO });
    larguraDaJanela(1280);
  });
  afterEach(() => {
    vi.useRealTimers();
    larguraDaJanela(larguraOriginal);
  });

  it("no computador, abre sozinho na tela inicial (como o Nova conversa), com o foco solto no campo, e grava o dia", async () => {
    montar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    await assentar();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    expect(novaConversaFalsa).toHaveBeenCalledTimes(1);
    expect(abrirFalso).toHaveBeenCalledTimes(1);
    expect(abrirFalso).toHaveBeenCalledWith(undefined);
    expect(novaConversaFalsa.mock.invocationCallOrder[0]).toBeLessThan(abrirFalso.mock.invocationCallOrder[0]);
    expect(screen.getByTestId("seu-dia")).toBeInTheDocument();
    expect(screen.getByTestId("assistente-input")).toHaveFocus();
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 0, desligado: null });
  });

  it("com o foco num campo da tela, a pessoa já está mexendo: no computador também vem o balão, e o foco fica no campo", async () => {
    montarCom("/dashboard", <input data-testid="campo-da-tela" aria-label="Buscar" />);
    const campo = screen.getByTestId("campo-da-tela");
    campo.focus();
    await assentar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    // O dia conta quando o balão entra na tela, não antes.
    expect(marcaGuardada()).toBeNull();
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toHaveAccessibleName("1 cliente esperando você.");
    expect(campo).toHaveFocus();
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 0, desligado: null });
    // "Ver meu dia" abre o painel no Seu dia, como abertura automática.
    fireEvent.click(screen.getByTestId("canto-seu-dia-abrir"));
    expect(novaConversaFalsa).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("seu-dia")).toBeInTheDocument();
  });

  it("com o foco num link do menu (a pessoa anda pelo teclado), também vem o balão, e o foco fica no link", async () => {
    montarCom("/dashboard", <nav aria-label="Menu"><a href="/contacts" data-testid="link-do-menu">Contatos</a></nav>);
    const link = screen.getByTestId("link-do-menu");
    link.focus();
    await assentar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toBeInTheDocument();
    expect(link).toHaveFocus();
  });

  it.each<[string, (alvo: HTMLElement) => void]>([
    ["um clique (ou toque)", (alvo) => fireEvent.pointerDown(alvo)],
    ["uma tecla", (alvo) => fireEvent.keyDown(alvo, { key: "ArrowDown" })],
  ])("%s na tela antes da decisão, mesmo com o foco solto: vem o balão no lugar do painel", async (_nome, mexer) => {
    comODia({ seuDia: null, carregando: true });
    const r = montarCom("/dashboard", <ul><li data-testid="item-da-lista">Bruno Lima</li></ul>);
    await assentar();
    mexer(screen.getByTestId("item-da-lista"));
    // O foco continua solto: quem conta é o gesto.
    expect(document.activeElement).toBe(document.body);
    comODia({ seuDia: DIA_CHEIO });
    r.redesenhar();
    await assentar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toBeInTheDocument();
  });

  it.each<[string, (alvo: HTMLElement) => void]>([
    ["o toque", (alvo) => fireEvent.pointerDown(alvo)],
    ["a tecla", (alvo) => fireEvent.keyDown(alvo, { key: "ArrowDown" })],
  ])("%s conta mesmo quando o alvo segura o evento (como um menu do Radix): o ouvinte é de captura", async (_nome, mexer) => {
    comODia({ seuDia: null, carregando: true });
    const segura = (ev: { stopPropagation: () => void }) => ev.stopPropagation();
    const r = montarCom(
      "/dashboard",
      <ul><li data-testid="item-que-segura" onPointerDown={segura} onKeyDown={segura}>Bruno Lima</li></ul>,
    );
    await assentar();
    mexer(screen.getByTestId("item-que-segura"));
    comODia({ seuDia: DIA_CHEIO });
    r.redesenhar();
    await assentar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toBeInTheDocument();
  });

  it.each<[string, () => () => void]>([
    ["sem aprovação", () => { auth.isApproved = false; return () => { auth.isApproved = true; }; }],
    ["sem a pessoa ainda (a tela de entrar)", () => {
      const comPessoa = auth.user;
      (auth as { user: { id: string } | null }).user = null;
      return () => { auth.user = comPessoa; };
    }],
  ])("o que a pessoa fez antes de entrar (%s) não conta: depois, sem gesto, o painel abre", async (_nome, sair) => {
    const voltar = sair();
    const r = montarCom("/dashboard", <ul><li data-testid="item-da-lista">Bruno Lima</li></ul>);
    await assentar();
    fireEvent.pointerDown(screen.getByTestId("item-da-lista"));
    fireEvent.keyDown(screen.getByTestId("item-da-lista"), { key: "Enter" });
    voltar();
    r.redesenhar();
    await assentar();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
  });

  it("o foco que chega num campo entre a decisão e a abertura fica lá: o painel aberto sozinho não o tira", async () => {
    montarCom("/dashboard", <input data-testid="campo-da-tela" aria-label="Buscar" />);
    // A pessoa entra no campo no instante em que o painel começa a abrir (a decisão já viu o foco solto).
    novaConversaFalsa.mockImplementationOnce(() => screen.getByTestId("campo-da-tela").focus());
    try {
      await assentar();
      expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
      expect(screen.getByTestId("campo-da-tela")).toHaveFocus();
    } finally {
      novaConversaFalsa.mockReset();
    }
  });

  it("dia só com reunião abre, para oferecer o Preparar", async () => {
    comODia({ seuDia: { ...DIA_CHEIO, linhas: [REUNIOES], pendentes: 0 } });
    montar();
    await assentar();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preparar" })).toBeInTheDocument();
  });

  it("na tela estreita, o balão do Seu dia no lugar do painel; o dia conta quando ele entra na tela", async () => {
    larguraDaJanela(390);
    celular();
    montar();
    await assentar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    expect(marcaGuardada()).toBeNull();
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toHaveAccessibleName("1 cliente esperando você.");
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 0, desligado: null });
  });

  it("Ver meu dia abre o painel na tela inicial, como abertura automática: fechar sem usar soma um dia sem uso", async () => {
    larguraDaJanela(390);
    celular();
    montar();
    await assentar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-seu-dia-abrir"));
    expect(novaConversaFalsa).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    expect(screen.getByTestId("seu-dia")).toBeInTheDocument();
    fecharPainel();
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 1, desligado: null });
    // O balão não volta nesta carga.
    entrar();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
  });

  it.each<[string, (balao: HTMLElement) => void]>([
    ["Agora não", (balao) => fireEvent.click(within(balao).getByTestId("canto-seu-dia-agora-nao"))],
    ["Esc", (balao) => fireEvent.keyDown(within(balao).getByTestId("canto-seu-dia-abrir"), { key: "Escape" })],
  ])("%s no balão conta como fechar sem usar, e o balão não volta", async (_nome, dispensar) => {
    guardarMarca({ ultimoDia: "2026-11-19", diasSemUso: 1, desligado: null });
    larguraDaJanela(390);
    celular();
    montar();
    await assentar();
    entrar();
    dispensar(screen.getByTestId("canto-seu-dia"));
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 2, desligado: null });
    entrar();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
  });

  it.each<[string, () => void, string]>([
    ["o do primeiro dia (assistente)", () => { conversasFalsas = []; }, "canto-assistente"],
    ["o do sistema da empresa", () => {
      window.localStorage.setItem("via:ferramenta:org-1", JSON.stringify({ usa: true, nome: "Bling", convite: "pendente", em: "" }));
    }, "canto-convite"],
  ])("um convite na tela gasta o dia (%s): nem painel nem balão, e os dias sem uso ficam como estavam", async (_nome, preparar, testid) => {
    guardarMarca({ ultimoDia: "2026-11-18", diasSemUso: 2, desligado: null });
    preparar();
    montar();
    await assentar();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 2, desligado: null });
    entrar();
    expect(screen.getByTestId(testid)).toBeInTheDocument();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
  });

  it.each<[string, object]>([
    ["dispensado hoje", { aparicoes: 1, ultimoDia: HOJE, dispensadoEm: HOJE, aceito: false }],
    ["aceito hoje", { aparicoes: 1, ultimoDia: HOJE, dispensadoEm: null, aceito: true }],
  ])("o convite do assistente que apareceu hoje e saiu da fila (%s) ainda gasta o dia: nem painel nem balão", async (_nome, convite) => {
    for (const largura of [1280, 390]) {
      window.localStorage.setItem("via:convite-assistente:u1", JSON.stringify(convite));
      larguraDaJanela(largura);
      const { unmount } = montar();
      await assentar();
      entrar();
      expect(novaConversaFalsa).not.toHaveBeenCalled();
      expect(screen.queryByTestId("assistente-painel")).toBeNull();
      expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
      expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 0, desligado: null });
      unmount();
      window.localStorage.clear();
      reiniciarFerramentasDoBanco();
    }
  });

  it("com erro no resumo e o convite do sistema na tela, o convite gasta o dia do mesmo jeito", async () => {
    comODia({ seuDia: null, erro: new Error("falhou") });
    window.localStorage.setItem("via:ferramenta:org-1", JSON.stringify({ usa: true, nome: "Bling", convite: "pendente", em: "" }));
    guardarMarca({ ultimoDia: "2026-11-18", diasSemUso: 2, desligado: null });
    montar();
    await assentar();
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 2, desligado: null });
    entrar();
    expect(screen.getByTestId("canto-convite")).toBeInTheDocument();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
  });

  it("com erro no resumo antes de o convite decidir, a leitura que volta logo depois também não abre", async () => {
    // O banco do convite não responde: a fila só decide no teto de 3 s.
    ferramentas.banco!.segurarProximaLeitura = new Promise(() => {});
    comODia({ seuDia: null, erro: new Error("falhou") });
    const r = montarCom("/dashboard", null);
    await assentar();
    comODia({ seuDia: DIA_CHEIO });
    r.redesenhar();
    await assentar();
    act(() => { vi.advanceTimersByTime(TETO_DA_DECISAO_MS); });
    entrar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
  });

  it.each<[string, () => void, string?]>([
    ["com o onboarding pela metade (setup_completed falso)", () => { organizacao.data = { ...ORG_PRONTA, setup_completed: false }; }],
    ["sem a organização no banco", () => { organizacao.data = null; }],
    ["no dia do onboarding", () => { organizacao.data = { ...ORG_PRONTA, setup_completed_at: "2026-11-20T11:00:00.000Z" }; }],
    ["com o tour não visto", () => { tour.visto = false; }],
    ["com o tour na tela", () => { tour.ativo = true; }],
    ["com um id na rota da primeira tela (link direto)", () => {}, UUID],
    ["com a conversa na busca da primeira tela (link direto)", () => {}, "/whatsapp?conversa=c1"],
    ["fora da casca", () => {}, "/integracoes/implementacao"],
    ["desligado pela pessoa", () => guardarMarca({ ultimoDia: null, diasSemUso: 0, desligado: "pessoa" })],
    ["desligado por falta de uso", () => guardarMarca({ ultimoDia: "2026-11-19", diasSemUso: 3, desligado: "sem_uso" })],
    ["se já abriu hoje", () => guardarMarca({ ultimoDia: HOJE, diasSemUso: 0, desligado: null })],
    ["com o dia vazio", () => comODia({ seuDia: DIA_VAZIO })],
  ])("não abre %s, nem o balão", async (_nome, preparar, caminho = "/dashboard") => {
    preparar();
    for (const largura of [1280, 390]) {
      larguraDaJanela(largura);
      const { unmount } = montar(caminho);
      await assentar();
      entrar();
      expect(novaConversaFalsa).not.toHaveBeenCalled();
      expect(screen.queryByTestId("assistente-painel")).toBeNull();
      expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
      unmount();
      reiniciarFerramentasDoBanco();
    }
  });

  it("o link direto é o da primeira tela, guardada no primeiro desenho, não o da tela de agora", async () => {
    // Entrou pelo painel e, com um clique, foi a um contato antes de o resumo chegar: o Seu dia
    // vem (a primeira tela não era link direto), mas no balão: o painel não cobre o contato aberto.
    comODia({ seuDia: null, carregando: true });
    const r = montarCom("/dashboard", <Ir para={UUID} />);
    await assentar();
    clicar(screen.getByTestId("ir"));
    expect(screen.getByTestId("onde")).toHaveTextContent(UUID);
    comODia({ seuDia: DIA_CHEIO });
    r.redesenhar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toBeInTheDocument();
    r.unmount();

    // Chegou pelo link de um contato e foi ao painel antes de o resumo chegar: não abre.
    novaConversaFalsa.mockClear();
    window.localStorage.clear();
    reiniciarFerramentasDoBanco();
    comODia({ seuDia: null, carregando: true });
    const r2 = montarCom(UUID, <Ir para="/dashboard" />);
    await assentar();
    clicar(screen.getByTestId("ir"));
    expect(screen.getByTestId("onde")).toHaveTextContent("/dashboard");
    comODia({ seuDia: DIA_CHEIO });
    r2.redesenhar();
    await assentar();
    entrar();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
  });

  it("espera o resumo do dia: carregando, não decide; quando chega, abre", async () => {
    comODia({ seuDia: null, carregando: true });
    const r = montarCom("/dashboard", null);
    await assentar();
    entrar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    comODia({ seuDia: DIA_CHEIO });
    r.redesenhar();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
  });

  it("espera a organização: sem ela, não decide; quando chega, abre", async () => {
    organizacao.data = undefined;
    const r = montarCom("/dashboard", null);
    await assentar();
    entrar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    organizacao.data = ORG_PRONTA;
    r.redesenhar();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
  });

  it("espera o convite decidir: sem resposta do banco, decide no teto de 3 s", async () => {
    ferramentas.banco!.segurarProximaLeitura = new Promise(() => {});
    montar();
    await assentar();
    act(() => { vi.advanceTimersByTime(TETO_DA_DECISAO_MS - 100); });
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    act(() => { vi.advanceTimersByTime(100); });
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
  });

  it("numa rota sem a assistente (o onboarding), não abre: o painel nem existe ali", async () => {
    comODia({ seuDia: null, carregando: true });
    const r = montarCom("/dashboard", <Ir para="/setup" />);
    await assentar();
    fireEvent.click(screen.getByTestId("ir"));
    comODia({ seuDia: DIA_CHEIO });
    r.redesenhar();
    await assentar();
    expect(abrirFalso).not.toHaveBeenCalled();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
  });

  it("na raiz (que só leva à tela inicial da empresa), espera a tela de verdade", async () => {
    montarCom("/", <Ir para="/dashboard" />);
    await assentar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    fireEvent.click(screen.getByTestId("ir"));
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
  });

  it("uma decisão por carga: fechado, não abre de novo, nem com um resumo novo", async () => {
    const r = montarCom("/dashboard", null);
    await assentar();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
    fecharPainel();
    comODia({ seuDia: { ...DIA_CHEIO, pendentes: 3 } });
    r.redesenhar();
    await assentar();
    entrar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(novaConversaFalsa).toHaveBeenCalledTimes(1);
  });

  it("com erro no resumo, não abre nesta carga, nem quando a leitura volta", async () => {
    comODia({ seuDia: null, erro: new Error("falhou") });
    const r = montarCom("/dashboard", null);
    await assentar();
    comODia({ seuDia: DIA_CHEIO });
    r.redesenhar();
    await assentar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    // Sem convite na tela, o dia não foi gasto.
    expect(marcaGuardada()).toBeNull();
  });

  it("com o painel que a pessoa abriu na tela, a decisão não troca a conversa dela nem abre por cima", async () => {
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    await assentar();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    expect(abrirFalso).toHaveBeenCalledTimes(1);
    fecharPainel();
    await assentar();
    entrar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    // Não abriu sozinho: o dia não foi gasto, e fechar o que a pessoa abriu conta como usado.
    expect(marcaGuardada()).toEqual({ ultimoDia: null, diasSemUso: 0, desligado: null });
  });

  it("a pessoa abriu e fechou o painel antes da decisão: ele não abre sozinho depois", async () => {
    montar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    fecharPainel();
    await assentar();
    entrar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    expect(abrirFalso).toHaveBeenCalledTimes(1);
  });

  it("o balão do Seu dia vale também para quem não é admin", async () => {
    auth.isAdmin = false;
    larguraDaJanela(390);
    celular();
    montar();
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toHaveAccessibleName("1 cliente esperando você.");
  });

  it("e o painel também abre sozinho para quem não é admin", async () => {
    auth.isAdmin = false;
    montar();
    await assentar();
    expect(screen.getByTestId("assistente-painel")).toBeInTheDocument();
  });

  it("com o símbolo em voo (a volta da conexão), não abre por cima", async () => {
    voo.ativo = true;
    montar();
    await assentar();
    expect(novaConversaFalsa).not.toHaveBeenCalled();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
  });

  it("aberto sozinho e fechado sem usar: soma um dia sem uso; o terceiro seguido desliga por falta de uso", async () => {
    guardarMarca({ ultimoDia: "2026-11-19", diasSemUso: 2, desligado: null });
    montar();
    await assentar();
    fecharPainel();
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 3, desligado: "sem_uso" });
  });

  it.each<[string, () => void]>([
    ["uma ação do Seu dia que pergunta (Preparar)", () => fireEvent.click(screen.getByRole("button", { name: "Preparar" }))],
    ["uma ação do Seu dia que navega (Ver tarefas)", () => fireEvent.click(screen.getByRole("button", { name: "Ver tarefas" }))],
    ["uma mensagem escrita no painel", () => {
      fireEvent.change(screen.getByTestId("assistente-input"), { target: { value: "Como está meu funil?" } });
      fireEvent.click(screen.getByTestId("assistente-enviar"));
    }],
    ["uma sugestão", () => fireEvent.click(screen.getByRole("button", { name: "Resuma os números dos últimos 30 dias" }))],
  ])("aberto sozinho e usado (%s): fechar zera os dias sem uso", async (_nome, usar) => {
    guardarMarca({ ultimoDia: "2026-11-19", diasSemUso: 2, desligado: null });
    montar();
    await assentar();
    usar();
    fecharPainel();
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 0, desligado: null });
  });

  it("aberto pelo botão: fechar conta como usado e zera os dias sem uso, sem gastar o dia", async () => {
    guardarMarca({ ultimoDia: "2026-11-19", diasSemUso: 2, desligado: null });
    // O dia vazio não abre sozinho: quem abre é a pessoa.
    comODia({ seuDia: DIA_VAZIO });
    montar();
    await assentar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    fecharPainel();
    expect(marcaGuardada()).toEqual({ ultimoDia: "2026-11-19", diasSemUso: 0, desligado: null });
  });

  it("Não abrir sozinho desliga pela pessoa, sem contar como uso", async () => {
    guardarMarca({ ultimoDia: "2026-11-19", diasSemUso: 1, desligado: null });
    montar();
    await assentar();
    fireEvent.click(screen.getByRole("button", { name: RODAPE_DESLIGAR }));
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 1, desligado: "pessoa" });
    expect(screen.getByRole("button", { name: RODAPE_RELIGAR })).toBeInTheDocument();
    fecharPainel();
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 2, desligado: "pessoa" });
  });

  it("Abrir sozinho todo dia religa, zera os dias sem uso e grava o dia: não abre de novo hoje", async () => {
    guardarMarca({ ultimoDia: "2026-11-15", diasSemUso: 3, desligado: "sem_uso" });
    montar();
    await assentar();
    expect(screen.queryByTestId("assistente-painel")).toBeNull();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.getByTestId("seu-dia-desligado-sem-uso")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: RODAPE_RELIGAR }));
    expect(marcaGuardada()).toEqual({ ultimoDia: HOJE, diasSemUso: 0, desligado: null });
    expect(screen.getByRole("button", { name: RODAPE_DESLIGAR })).toBeInTheDocument();
  });

  it("a marca mudada em outra aba vale aqui: o rodapé muda e fechar não grava por cima", async () => {
    comODia({ seuDia: DIA_VAZIO });
    montar();
    await assentar();
    fireEvent.click(screen.getByTestId("assistente-abrir"));
    expect(screen.getByRole("button", { name: RODAPE_DESLIGAR })).toBeInTheDocument();
    const daOutraAba = JSON.stringify({ ultimoDia: "2026-11-19", diasSemUso: 0, desligado: "pessoa" });
    window.localStorage.setItem(CHAVE_DA_MARCA, daOutraAba);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: CHAVE_DA_MARCA, newValue: daOutraAba })); });
    expect(screen.getByRole("button", { name: RODAPE_RELIGAR })).toBeInTheDocument();
    fecharPainel();
    expect(marcaGuardada()).toEqual({ ultimoDia: "2026-11-19", diasSemUso: 0, desligado: "pessoa" });
  });
});
