import { StrictMode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  MemoryRouter, useLocation, useNavigate, useNavigationType, type Location, type NavigateFunction,
} from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import { alvoDaConversa, alvoDaMensagem } from "@/lib/assistente/roteiro";
import { TEXTO_CAMPO_COM_TEXTO, TEXTO_RASCUNHO_DESCARTADO, type EstadoDoRascunho } from "@/lib/assistente/rascunho";
import { rotaDaConversa } from "@/lib/assistente/seuDia";

/**
 * A caixa de entrada com o link do cursor da assistente
 * (`/whatsapp?conversa=&mensagem=`): abre a conversa, deixa a mensagem à
 * vista e não rola para o fim. E o rascunho do Seu dia, que chega pelo state
 * da navegação e vai para o campo. Os hooks do banco e os diálogos são falsos.
 */
const CONVERSA = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d";
const OUTRA = "3d4e5f60-7182-4c9d-8e0f-2a3b4c5d6e7f";
const ERRADA = "2c3d4e5f-6071-4b8c-9d0e-1f2a3b4c5d6e";
const FONE = "5511999990000";
const FONE_DA_OUTRA = "5511888880000";
const mut = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };

const conversa = {
  id: CONVERSA, channel: "whatsapp", status: "ai_active", provider: "evolution", unread_count: 0,
  last_message_at: "2026-11-19T10:00:00Z", last_message_preview: "Oi", contact: { id: "ct1", first_name: "Ana", last_name: null, avatar_url: null },
  phone: "5511999990000", phone_number: FONE, assigned_to: null, tags: [],
};
const outra = {
  ...conversa, id: OUTRA, phone_number: FONE_DA_OUTRA,
  contact: { id: "ct2", first_name: "Bruno", last_name: null, avatar_url: null },
};
const mensagem = (id: string, extra: Record<string, unknown> = {}) => ({
  id, conversation_id: CONVERSA, direction: "inbound", type: "text", content: `mensagem ${id}`, is_from_ai: false,
  is_internal_note: false, scheduled_message_id: null, sent_at: "2026-11-19T10:00:00Z", created_at: "2026-11-19T10:00:00Z", ...extra,
});
const INICIAIS = [
  mensagem("m1"),
  mensagem(ERRADA, { direction: "outbound", is_from_ai: true, content: "O frete é grátis." }),
  mensagem("m3"),
];
// O que o banco devolve agora (o teste troca para simular uma mensagem nova,
// a lista ainda vindo, uma releitura em curso ou a lista com erro).
const fio = vi.hoisted(() => ({
  mensagens: [] as unknown[] | undefined,
  buscandoMensagens: false,
  conversas: [] as unknown[] | undefined,
  buscandoConversas: false,
  // A consulta parada (enabled: false, sem a empresa ainda): sem dado, sem erro e sem buscar.
  listaParada: false,
  erroDaLista: null as Error | null,
}));
// O envio tem espião próprio: o rascunho nunca envia sozinho.
const enviar = vi.hoisted(() => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }));
const avisos = vi.hoisted(() => Object.assign(vi.fn(), { warning: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isAdmin: true, profile: { crm_role: null } }) }));
vi.mock("@/hooks/useConversations", async (original) => ({
  ...(await original<typeof import("@/hooks/useConversations")>()),
  // Como o React Query: depois do erro, a leitura parou (sem dado, não está mais carregando).
  useConversations: () => ({
    data: fio.conversas,
    isLoading: !fio.listaParada && !fio.conversas && !fio.erroDaLista,
    isFetching: !fio.listaParada && (fio.buscandoConversas || (!fio.conversas && !fio.erroDaLista)),
    error: fio.erroDaLista,
  }),
  useMessages: () => ({
    data: fio.mensagens, isLoading: !fio.mensagens && fio.buscandoMensagens, isFetching: fio.buscandoMensagens,
  }),
  useSendMessage: () => enviar,
  useUpdateConversation: () => mut,
  useMarkRead: () => mut,
}));
vi.mock("@/hooks/useScheduledMessages", () => ({
  useScheduledMessages: () => ({ data: [] }),
  useCancelScheduledMessage: () => mut,
}));
vi.mock("@/hooks/useSla", () => ({ useSlaConfig: () => ({ data: null }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/whatsapp/LinkContactDialog", () => ({ LinkContactDialog: () => null }));
vi.mock("@/components/whatsapp/ReportAIResponseDialog", () => ({ ReportAIResponseDialog: () => null }));
vi.mock("@/components/whatsapp/TransferDialog", () => ({ TransferDialog: () => null }));
vi.mock("@/components/whatsapp/SendTemplateDialog", () => ({ SendTemplateDialog: () => null }));
// Uma marca no lugar da lista de respostas rápidas: o teste vê quando ela abre.
vi.mock("@/components/whatsapp/QuickReplyPicker", () => ({ QuickReplyPicker: () => <div data-testid="respostas-rapidas" /> }));
vi.mock("@/components/contacts/ScheduleMessageDialog", () => ({ ScheduleMessageDialog: () => null }));

import { Inbox } from "./Inbox";

// O jsdom não rola: o scrollIntoView (a bolha do link) e o scrollTo (o fim do histórico)
// são falsos, e guardam em quem foram chamados.
const rolar = vi.fn();
const rolarAte = vi.fn();
beforeEach(() => {
  fio.mensagens = INICIAIS;
  fio.buscandoMensagens = false;
  fio.conversas = [conversa];
  fio.buscandoConversas = false;
  fio.listaParada = false;
  fio.erroDaLista = null;
  rolar.mockReset();
  rolarAte.mockReset();
  Element.prototype.scrollIntoView = rolar;
  Element.prototype.scrollTo = rolarAte as unknown as typeof Element.prototype.scrollTo;
  for (const espiao of [enviar.mutate, enviar.mutateAsync, avisos, avisos.warning, avisos.success, avisos.error, avisos.info]) espiao.mockReset();
});

/** Onde o roteador está, como chegou ali e um jeito de navegar de fora (como o Seu dia faz). */
const rota = { local: null as Location | null, tipo: "", navegar: null as NavigateFunction | null };
function Espiao() {
  rota.local = useLocation();
  rota.tipo = useNavigationType();
  rota.navegar = useNavigate();
  return null;
}

/** Uma entrada do histórico: o caminho, ou o caminho com o state. */
type Entrada = string | { pathname: string; search?: string; state?: unknown };

const montar = (entrada: Entrada, { estrito = false } = {}) => {
  // Uma árvore nova a cada desenho: com o mesmo elemento, o React não redesenha.
  const arvore = () => {
    const app = <MemoryRouter initialEntries={[entrada]}><Inbox /><Espiao /></MemoryRouter>;
    return estrito ? <StrictMode>{app}</StrictMode> : app;
  };
  const r = render(arvore());
  return { ...r, redesenhar: () => r.rerender(arvore()) };
};
const rolouParaOFim = () => rolarAte.mock.contexts.some((el) => areas().includes(el as Element));
const bolhas = (id: string) => Array.from(document.querySelectorAll(`[data-assistente-alvo="${alvoDaMensagem(id)}"]`));
/** A área do histórico, a que rola: o fim é rolar ela, e só ela. */
const areas = () => Array.from(document.querySelectorAll(".via-scroll"));

describe("Inbox com o link do cursor da assistente", () => {
  it("a conversa da lista e a bolha de cada mensagem são alvos do cursor", () => {
    montar(`/whatsapp?conversa=${CONVERSA}`);
    expect(document.querySelector(`[data-assistente-alvo="${alvoDaConversa(CONVERSA)}"]`)?.tagName).toBe("BUTTON");
    expect(bolhas(ERRADA).length).toBeGreaterThan(0);
    expect(bolhas(ERRADA)[0]).toHaveTextContent("O frete é grátis.");
  });

  it("sem mensagem=, rola para o fim, como sempre, sem rolar quem está em volta", () => {
    montar(`/whatsapp?conversa=${CONVERSA}`);
    expect(rolouParaOFim()).toBe(true);
    // O scrollIntoView rolaria também a página (ou a janela do negócio) em volta.
    expect(rolar).not.toHaveBeenCalled();
    expect(rolarAte).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
  });

  it("com mensagem=, deixa a mensagem à vista e não rola para o fim", () => {
    montar(`/whatsapp?conversa=${CONVERSA}&mensagem=${ERRADA}`);
    expect(screen.getAllByText("O frete é grátis.").length).toBeGreaterThan(0);
    expect(rolouParaOFim()).toBe(false);
    expect(rolar.mock.contexts.some((el) => bolhas(ERRADA).includes(el as Element))).toBe(true);
    expect(rolar).toHaveBeenCalledWith({ behavior: "auto", block: "center" });
  });

  it("com mensagem=, uma releitura sem mensagem nova não tira a mensagem da vista", () => {
    const r = montar(`/whatsapp?conversa=${CONVERSA}&mensagem=${ERRADA}`);
    rolar.mockClear();
    rolarAte.mockClear();
    // A mesma lista, num objeto novo (o realtime relê).
    fio.mensagens = [...INICIAIS];
    r.redesenhar();
    expect(rolouParaOFim()).toBe(false);
  });

  it("com mensagem=, a primeira mensagem nova solta o fim: a conversa volta a acompanhar quem escreve", () => {
    const r = montar(`/whatsapp?conversa=${CONVERSA}&mensagem=${ERRADA}`);
    expect(rolouParaOFim()).toBe(false);
    fio.mensagens = [...INICIAIS, mensagem("m4", { content: "Oi, ainda está aí?" })];
    r.redesenhar();
    expect(rolouParaOFim()).toBe(true);
    // E segue acompanhando depois, mesmo com o mensagem= ainda na URL.
    rolarAte.mockClear();
    fio.mensagens = [...(fio.mensagens as unknown[]), mensagem("m5")];
    r.redesenhar();
    expect(rolouParaOFim()).toBe(true);
  });

  it("um id torto no link não quebra a tela", () => {
    montar(`/whatsapp?conversa=${CONVERSA}&mensagem=${encodeURIComponent('x"]')}`);
    expect(screen.getAllByText("O frete é grátis.").length).toBeGreaterThan(0);
  });
});

describe("Inbox com o rascunho do Seu dia", () => {
  const TEXTO = "Oi, Ana! Posso te mandar a proposta hoje?";
  const estado = (texto: string, conversaId = CONVERSA): EstadoDoRascunho => ({ rascunho: { conversaId, texto } });
  /** /whatsapp com o state do rascunho, como o Seu dia navega (rotaDaConversa + state). */
  const comRascunho = (texto = TEXTO, conversaId = CONVERSA, search = `?conversa=${CONVERSA}`) =>
    ({ pathname: "/whatsapp", search, state: estado(texto, conversaId) });
  /** A conversa aberta: um painel só, no computador e no celular. Some com a lista com erro. */
  const aberta = () => screen.queryByRole("region", { name: "Conversa aberta" });
  /** O campo de escrever da conversa aberta, ou null sem campo (encerrada ou janela de 24 h fechada). */
  const campo = () => {
    const painel = aberta();
    return painel ? within(painel).queryByRole<HTMLTextAreaElement>("textbox") : null;
  };
  /** O que está no campo (undefined sem campo). */
  const noCampo = () => campo()?.value;
  /** A conversa na tela: o telefone no topo da conversa aberta. */
  const naTela = (fone: string) => expect(within(aberta()!).getByText(fone)).toBeInTheDocument();
  const conversaNoEndereco = () => new URLSearchParams(rota.local?.search).get("conversa");
  /** Tocar no item da lista: a conversa abre, e o id vai para o endereço. */
  const abrir = (id: string) => fireEvent.click(document.querySelector(`[data-assistente-alvo="${alvoDaConversa(id)}"]`)!);
  /** O Seu dia navega de fora: a rota da conversa, com o rascunho no state. */
  const navegar = (escrito: string, conversaId = CONVERSA, destino = CONVERSA) =>
    act(() => { rota.navegar!(rotaDaConversa(destino), { state: estado(escrito, conversaId) }); });
  const umAviso = (aviso = TEXTO_RASCUNHO_DESCARTADO) => {
    expect(avisos.warning).toHaveBeenCalledTimes(1);
    expect(avisos.warning).toHaveBeenCalledWith(aviso);
  };
  const minutosAtras = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const oficial = { ...conversa, provider: "meta_official" };

  // O celular só nos testes que pedem: a lista ou a conversa, uma de cada vez.
  const telaDoComputador = window.matchMedia;
  afterEach(() => {
    window.matchMedia = telaDoComputador;
  });
  const noCelular = () => {
    window.matchMedia = ((consulta: string) => ({
      matches: consulta === CONSULTA_DO_CELULAR,
      media: consulta,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  };

  it("o texto chega ao campo da conversa do link, num painel só, com o foco no campo", () => {
    montar(comRascunho());
    naTela(FONE);
    expect(screen.getAllByRole("textbox", { name: "Mensagem" })).toHaveLength(1);
    expect(noCampo()).toBe(TEXTO);
    expect(document.activeElement).toBe(campo());
    expect(avisos.warning).not.toHaveBeenCalled();
  });

  it("nada é enviado: o rascunho só preenche, e quem envia é a pessoa", async () => {
    montar(comRascunho());
    expect(noCampo()).toBe(TEXTO);
    expect(enviar.mutateAsync).not.toHaveBeenCalled();
    expect(enviar.mutate).not.toHaveBeenCalled();
    // A pessoa aperta Enviar: sai o texto do rascunho, como mensagem ao cliente.
    await act(async () => { fireEvent.click(within(aberta()!).getByRole("button", { name: "Enviar" })); });
    expect(enviar.mutateAsync).toHaveBeenCalledTimes(1);
    expect(enviar.mutateAsync).toHaveBeenCalledWith({ conversationId: CONVERSA, content: TEXTO, provider: "evolution", internalNote: false });
  });

  it("o state é limpo com replace, e a URL fica com ?conversa= e &mensagem=", () => {
    montar({ pathname: "/whatsapp", search: `?conversa=${CONVERSA}&mensagem=${ERRADA}`, state: estado(TEXTO) });
    expect(noCampo()).toBe(TEXTO);
    expect(rota.local?.state).toBeNull();
    expect(rota.local?.pathname).toBe("/whatsapp");
    expect(rota.local?.search).toBe(`?conversa=${CONVERSA}&mensagem=${ERRADA}`);
    // Replace, e não push: voltar não acha o state.
    expect(rota.tipo).toBe("REPLACE");
  });

  it("com a pessoa já na conversa, um state novo ainda chega, e cada navegação traz o seu", () => {
    montar(`/whatsapp?conversa=${CONVERSA}`);
    expect(noCampo()).toBe("");
    navegar("Primeiro rascunho.");
    expect(noCampo()).toBe("Primeiro rascunho.");
    expect(rota.local?.state).toBeNull();
    navegar("Segundo rascunho.");
    expect(noCampo()).toBe("Segundo rascunho.");
  });

  it("com a pessoa em outra conversa, o rascunho abre a conversa dele, com o texto no campo", () => {
    fio.conversas = [conversa, outra];
    montar(`/whatsapp?conversa=${CONVERSA}`);
    abrir(OUTRA);
    expect(conversaNoEndereco()).toBe(OUTRA);
    naTela(FONE_DA_OUTRA);
    navegar(TEXTO);
    expect(conversaNoEndereco()).toBe(CONVERSA);
    naTela(FONE);
    expect(noCampo()).toBe(TEXTO);
  });

  it("não chega em outra conversa: o state de outra conversa sai, com um aviso", () => {
    fio.conversas = [conversa, outra];
    montar(comRascunho(TEXTO, OUTRA));
    naTela(FONE);
    expect(noCampo()).toBe("");
    umAviso();
    expect(rota.local?.state).toBeNull();
    // Nem fica guardado para a outra conversa.
    abrir(OUTRA);
    naTela(FONE_DA_OUTRA);
    expect(noCampo()).toBe("");
  });

  it("trocar de conversa não leva o texto do campo junto (a key)", () => {
    fio.conversas = [conversa, outra];
    montar(comRascunho());
    expect(noCampo()).toBe(TEXTO);
    abrir(OUTRA);
    naTela(FONE_DA_OUTRA);
    expect(noCampo()).toBe("");
    // Vale também para o que a pessoa digitou.
    fireEvent.change(campo()!, { target: { value: "Digitado na conversa do Bruno" } });
    abrir(CONVERSA);
    naTela(FONE);
    expect(noCampo()).toBe("");
  });

  it("o rascunho entra uma vez: voltar à conversa não o põe de novo", () => {
    fio.conversas = [conversa, outra];
    montar(comRascunho());
    expect(noCampo()).toBe(TEXTO);
    abrir(OUTRA);
    abrir(CONVERSA);
    naTela(FONE);
    expect(noCampo()).toBe("");
  });

  it("uma releitura das mensagens não põe o rascunho de novo sobre o que a pessoa mexeu", () => {
    const r = montar(comRascunho());
    fireEvent.change(campo()!, { target: { value: "Mexido à mão" } });
    fio.mensagens = [...INICIAIS, mensagem("m4")];
    r.redesenhar();
    expect(noCampo()).toBe("Mexido à mão");
  });

  it('texto com "/" no começo não abre as respostas rápidas', () => {
    montar(comRascunho("/cupom vale até sexta"));
    expect(noCampo()).toBe("/cupom vale até sexta");
    expect(screen.queryByTestId("respostas-rapidas")).toBeNull();
    // A lista ainda abre quando a pessoa digita "/" de novo.
    fireEvent.change(campo()!, { target: { value: "" } });
    fireEvent.change(campo()!, { target: { value: "/" } });
    expect(screen.getByTestId("respostas-rapidas")).toBeInTheDocument();
  });

  it("com a nota interna ligada, o rascunho volta o campo para mensagem ao cliente", async () => {
    montar(`/whatsapp?conversa=${CONVERSA}`);
    const nota = () => within(aberta()!).getByRole("button", { name: "Nota interna" });
    fireEvent.click(nota());
    expect(nota()).toHaveAttribute("aria-pressed", "true");
    expect(campo()).toHaveAccessibleName("Nota interna");
    expect(campo()).toHaveAttribute("placeholder", "Escreva uma nota interna");
    navegar(TEXTO);
    expect(noCampo()).toBe(TEXTO);
    expect(nota()).toHaveAttribute("aria-pressed", "false");
    expect(campo()).toHaveAccessibleName("Mensagem");
    expect(campo()).toHaveAttribute("placeholder", "Escreva uma mensagem");
    expect(within(aberta()!).queryByRole("button", { name: "Anotar" })).toBeNull();
    // Enviar manda ao cliente, e não como nota.
    await act(async () => { fireEvent.click(within(aberta()!).getByRole("button", { name: "Enviar" })); });
    expect(enviar.mutateAsync).toHaveBeenCalledWith({ conversationId: CONVERSA, content: TEXTO, provider: "evolution", internalNote: false });
  });

  it("sem campo, conversa encerrada: um aviso, nada no campo, e reabrir não traz o rascunho", () => {
    fio.conversas = [{ ...conversa, status: "closed" }];
    const r = montar(comRascunho());
    naTela(FONE);
    expect(campo()).toBeNull();
    umAviso();
    fio.conversas = [{ ...conversa, status: "human_takeover" }];
    r.redesenhar();
    expect(noCampo()).toBe("");
    expect(enviar.mutateAsync).not.toHaveBeenCalled();
  });

  it("sem campo, janela de 24 h fechada: um aviso, e a nota interna não recebe o rascunho", () => {
    fio.conversas = [oficial];
    fio.mensagens = [mensagem("m1", { sent_at: minutosAtras(2 * 24 * 60) })];
    montar(comRascunho());
    expect(within(aberta()!).getByTestId("inbox-janela-fechada")).toBeInTheDocument();
    expect(campo()).toBeNull();
    umAviso();
    fireEvent.click(within(aberta()!).getByRole("button", { name: "Nota interna" }));
    expect(noCampo()).toBe("");
  });

  it("janela de 24 h: com as mensagens ainda chegando, o rascunho espera para saber se há campo", () => {
    fio.conversas = [oficial];
    fio.mensagens = undefined;
    fio.buscandoMensagens = true;
    const r = montar(comRascunho());
    // Sem as mensagens, o campo aparece, mas o rascunho ainda não entra nele.
    expect(noCampo()).toBe("");
    expect(avisos.warning).not.toHaveBeenCalled();
    fio.mensagens = [mensagem("m1", { sent_at: minutosAtras(3 * 24 * 60) })];
    fio.buscandoMensagens = false;
    r.redesenhar();
    expect(campo()).toBeNull();
    umAviso();
    fireEvent.click(within(aberta()!).getByRole("button", { name: "Nota interna" }));
    expect(noCampo()).toBe("");
  });

  it("janela de 24 h: numa releitura das mensagens, decide pela leitura nova", () => {
    fio.conversas = [oficial];
    // O que estava guardado diz janela fechada; a releitura traz o cliente escrevendo agora.
    fio.mensagens = [mensagem("m1", { sent_at: minutosAtras(2 * 24 * 60) })];
    fio.buscandoMensagens = true;
    const r = montar(comRascunho());
    expect(avisos.warning).not.toHaveBeenCalled();
    fio.mensagens = [...(fio.mensagens as unknown[]), mensagem("m2", { sent_at: minutosAtras(5) })];
    fio.buscandoMensagens = false;
    r.redesenhar();
    expect(noCampo()).toBe(TEXTO);
    expect(avisos.warning).not.toHaveBeenCalled();
  });

  it("com o rascunho esperando, abrir outra conversa não o leva para lá; ele espera a conversa dele", () => {
    // A conversa do rascunho é da API oficial, com as mensagens chegando; a outra é da Evolution.
    fio.conversas = [oficial, outra];
    fio.mensagens = undefined;
    fio.buscandoMensagens = true;
    const r = montar(comRascunho());
    abrir(OUTRA);
    naTela(FONE_DA_OUTRA);
    expect(noCampo()).toBe("");
    abrir(CONVERSA);
    fio.mensagens = [mensagem("m1", { sent_at: minutosAtras(5) })];
    fio.buscandoMensagens = false;
    r.redesenhar();
    naTela(FONE);
    expect(noCampo()).toBe(TEXTO);
  });

  it("uma navegação nova com um rascunho que não vale tira o que esperava", () => {
    fio.conversas = [oficial];
    fio.mensagens = undefined;
    fio.buscandoMensagens = true;
    const r = montar(comRascunho());
    navegar("Para outra conversa.", OUTRA);
    umAviso();
    fio.mensagens = [mensagem("m1", { sent_at: minutosAtras(5) })];
    fio.buscandoMensagens = false;
    r.redesenhar();
    expect(noCampo()).toBe("");
  });

  it("fora da lista: a conversa não abre, e o rascunho sai com um aviso", () => {
    montar(comRascunho(TEXTO, OUTRA, `?conversa=${OUTRA}`));
    expect(screen.getByTestId("inbox-empty")).toBeInTheDocument();
    expect(campo()).toBeNull();
    umAviso();
    expect(rota.local?.state).toBeNull();
    expect(rota.local?.search).toBe(`?conversa=${OUTRA}`);
  });

  it("com a lista ainda vindo, o rascunho espera por ela", () => {
    fio.conversas = undefined;
    const r = montar(comRascunho());
    expect(avisos.warning).not.toHaveBeenCalled();
    fio.conversas = [conversa];
    r.redesenhar();
    expect(noCampo()).toBe(TEXTO);
    expect(avisos.warning).not.toHaveBeenCalled();
  });

  it("com a consulta da lista parada (sem a empresa ainda), o rascunho espera por ela", () => {
    fio.conversas = undefined;
    fio.listaParada = true;
    const r = montar(comRascunho());
    expect(avisos.warning).not.toHaveBeenCalled();
    fio.listaParada = false;
    fio.conversas = [conversa];
    r.redesenhar();
    expect(noCampo()).toBe(TEXTO);
    expect(avisos.warning).not.toHaveBeenCalled();
  });

  it("com a lista relendo sem a conversa, o rascunho espera a releitura", () => {
    fio.conversas = [outra];
    fio.buscandoConversas = true;
    const r = montar(comRascunho());
    expect(avisos.warning).not.toHaveBeenCalled();
    fio.conversas = [conversa, outra];
    fio.buscandoConversas = false;
    r.redesenhar();
    expect(noCampo()).toBe(TEXTO);
    expect(avisos.warning).not.toHaveBeenCalled();
  });

  it("a lista de conversas com erro: o rascunho sai com um aviso, e a lista que volta não o traz", () => {
    fio.conversas = undefined;
    fio.erroDaLista = new Error("Falha de rede.");
    const r = montar(comRascunho());
    expect(screen.getByText("Não foi possível carregar as conversas")).toBeInTheDocument();
    expect(campo()).toBeNull();
    umAviso();
    expect(rota.local?.state).toBeNull();
    // A lista volta: a conversa abre com o campo vazio, e nenhum aviso a mais.
    fio.conversas = [conversa];
    fio.erroDaLista = null;
    r.redesenhar();
    expect(noCampo()).toBe("");
    umAviso();
  });

  it("a lista com erro numa releitura (a conversa ainda na leitura antiga): também não há campo, e o rascunho sai com um aviso", () => {
    fio.erroDaLista = new Error("Falha de rede.");
    montar(comRascunho());
    expect(screen.getByText("Não foi possível carregar as conversas")).toBeInTheDocument();
    expect(campo()).toBeNull();
    umAviso();
  });

  it("com a lista relendo depois de um erro, o rascunho espera a releitura", () => {
    fio.erroDaLista = new Error("Falha de rede.");
    fio.buscandoConversas = true;
    const r = montar(comRascunho());
    expect(avisos.warning).not.toHaveBeenCalled();
    fio.erroDaLista = null;
    fio.buscandoConversas = false;
    r.redesenhar();
    expect(noCampo()).toBe(TEXTO);
    expect(avisos.warning).not.toHaveBeenCalled();
  });

  it("com texto da pessoa no campo, o rascunho não troca o que ela escreveu: fica o texto e um aviso", async () => {
    montar(`/whatsapp?conversa=${CONVERSA}`);
    fireEvent.change(campo()!, { target: { value: "Oi Ana, já te respondo" } });
    navegar(TEXTO);
    expect(noCampo()).toBe("Oi Ana, já te respondo");
    umAviso(TEXTO_CAMPO_COM_TEXTO);
    expect(TEXTO_CAMPO_COM_TEXTO).toBe("O campo já tinha texto. O rascunho não entrou.");
    expect(enviar.mutateAsync).not.toHaveBeenCalled();
    // Enviar manda o texto da pessoa, não o rascunho.
    await act(async () => { fireEvent.click(within(aberta()!).getByRole("button", { name: "Enviar" })); });
    expect(enviar.mutateAsync).toHaveBeenCalledWith({ conversationId: CONVERSA, content: "Oi Ana, já te respondo", provider: "evolution", internalNote: false });
  });

  it("no celular, a conversa abre na tela inteira, com o texto no campo e o foco nele", () => {
    noCelular();
    montar("/whatsapp");
    navegar(TEXTO);
    // A lista sai da frente: fica só a conversa, com o campo dela.
    expect(screen.queryByRole("region", { name: "Conversas" })).toBeNull();
    naTela(FONE);
    expect(noCampo()).toBe(TEXTO);
    expect(document.activeElement).toBe(campo());
    expect(avisos.warning).not.toHaveBeenCalled();
  });

  it("no celular, com texto da pessoa no campo, o texto fica e o aviso aparece", () => {
    noCelular();
    montar(`/whatsapp?conversa=${CONVERSA}`);
    fireEvent.change(campo()!, { target: { value: "Já te respondo, Ana" } });
    navegar(TEXTO);
    expect(noCampo()).toBe("Já te respondo, Ana");
    umAviso(TEXTO_CAMPO_COM_TEXTO);
  });

  it("state sem rascunho é de outra tela: fica como está, sem aviso", () => {
    montar({ pathname: "/whatsapp", search: `?conversa=${CONVERSA}`, state: { outra: 1 } });
    expect(noCampo()).toBe("");
    expect(avisos.warning).not.toHaveBeenCalled();
    expect(rota.local?.state).toEqual({ outra: 1 });
  });

  it("o texto na URL não preenche nada: só o state do próprio app", () => {
    montar(`/whatsapp?conversa=${CONVERSA}&rascunho=${encodeURIComponent(TEXTO)}&texto=${encodeURIComponent(TEXTO)}`);
    naTela(FONE);
    expect(noCampo()).toBe("");
  });

  it("no StrictMode (efeitos em dobro), o state é lido uma vez: um aviso só", () => {
    montar(comRascunho(TEXTO, OUTRA), { estrito: true });
    umAviso();
  });
});
