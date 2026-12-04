import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADIAR_CONTINUAR_MS, ConviteDoCanto, ESPERA_CONVITE_MS, ROTULO_VER_MEU_DIA, TETO_DA_DECISAO_MS, TEXTO_CONTINUAR, rotaDaCasca,
  type AssistenteDoConvite, type SeuDiaDoCanto, type TipoDoBalao,
} from "./ConviteDoCanto";
import { ADIAR_CANAL_MS, TEXTO_DO_CONVITE, chaveDoConvite, lerConvite } from "@/lib/assistente/convite";
import { lerFerramenta, reiniciarFerramentasDoBanco } from "@/lib/ferramentaExterna";
import { criarBancoFalso } from "@/lib/ferramentaExterna.falso";
import { abrirConexaoPelosPrimeirosPassos, conexaoVeioDosPrimeirosPassos, voltarAosPrimeirosPassos, voltouDaConversa } from "@/lib/voltaDaConexao";
import type { PendenciaDoCanal, StatusDoCanal } from "@/lib/channelStatus";

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
// O canal de atendimento: por padrão conectado e lido (os balões de antes seguem iguais).
// `pronto` diz se as leituras do status (as contas e a Zernio) já chegaram.
const canal = vi.hoisted(() => ({ status: { estado: "conectado", label: "Conectado" } as StatusDoCanal, pronto: true }));
vi.mock("@/hooks/useChannelStatus", () => ({ useChannelStatus: () => canal.status }));
vi.mock("@/hooks/useChannelAccounts", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useChannelAccounts")>()),
  useChannelAccounts: () => ({ data: canal.pronto ? [] : undefined }),
}));
vi.mock("@/hooks/useZernioConfig", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useZernioConfig")>()),
  useZernioConfig: () => ({ data: canal.pronto ? null : undefined }),
}));
// A rolagem do celular esconde o balão: aqui o teste diz quando.
const rolagem = vi.hoisted(() => ({ escondido: false }));
vi.mock("./useEscondidoAoRolar", () => ({ useEscondidoAoRolar: () => rolagem.escondido }));
const { falso } = vi.hoisted(() => ({ falso: { atual: null as ReturnType<typeof criarBancoFalso> | null } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => falso.atual!.from(t) } }));
falso.atual = criarBancoFalso();
const banco = falso.atual;
/** Deixa as consultas ao banco falso (microtarefas) terminarem. */
const assentar = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });

function Onde() {
  const { pathname, search } = useLocation();
  return <span data-testid="onde">{pathname + search}</span>;
}

function montar(mostrar = true, caminho = "/dashboard") {
  const ui = (m: boolean) => (
    <MemoryRouter initialEntries={[caminho]}>
      <button id="canto-assistente" type="button">canto</button>
      <ConviteDoCanto mostrar={m} admin />
      <Onde />
    </MemoryRouter>
  );
  const r = render(ui(mostrar));
  return { ...r, trocar: (m: boolean) => r.rerender(ui(m)) };
}

const guardar = (registro: object) => window.localStorage.setItem("via:ferramenta:org-1", JSON.stringify(registro));
const entrar = () => act(() => { vi.advanceTimersByTime(ESPERA_CONVITE_MS + 150); });

beforeEach(() => {
  vi.useFakeTimers();
  rolagem.escondido = false;
  canal.status = { estado: "conectado", label: "Conectado" };
  canal.pronto = true;
  window.localStorage.clear();
  window.sessionStorage.clear();
  banco.limpar();
  reiniciarFerramentasDoBanco();
  guardar({ usa: true, nome: "Bling", convite: "pendente", em: "" });
});
afterEach(() => vi.useRealTimers());

// Antes de o banco responder, o convite segue o que este aparelho guardou.
describe("ConviteDoCanto (sem a tabela no banco)", () => {
  beforeEach(() => { banco.semTabela = true; });

  it("C11: quando o banco diz que a tabela não existe, o convite não aparece (a conversa ainda não abriria)", async () => {
    montar();
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
  });

  it("entra 600 ms depois, com título, texto, os dois botões e o anúncio", () => {
    montar();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    entrar();
    const convite = screen.getByTestId("canto-convite");
    expect(convite).toHaveAccessibleName("Vamos conectar o Bling?");
    // O Bling pede o aplicativo: 15 minutos.
    expect(convite).toHaveTextContent("Em cerca de 15 minutos, a IA passa a trabalhar com os dados da sua empresa. Eu te guio em cada passo.");
    expect(screen.getByTestId("canto-convite-abrir")).toHaveTextContent("Começar agora");
    expect(screen.getByTestId("canto-convite-agora-nao")).toHaveTextContent("Agora não");
    expect(screen.getByRole("status")).toHaveTextContent("Vamos conectar o Bling?");
    expect(convite.textContent).not.toMatch(/—|Studio/);
  });

  it("sem nome, fala do seu sistema", () => {
    guardar({ usa: true, nome: null, convite: "pendente", em: "" });
    montar();
    entrar();
    expect(screen.getByTestId("canto-convite")).toHaveAccessibleName("Vamos conectar o seu sistema?");
  });

  it.each([
    ["Omie", 5],
    ["Tiny", 5],
    ["Bling", 15],
    ["Conta Azul", 10],
    [null, 10],
  ])("o tempo do convite segue o sistema (%s: %i minutos)", (nome, minutos) => {
    guardar({ usa: true, nome, convite: "pendente", em: "" });
    montar();
    entrar();
    expect(screen.getByTestId("canto-convite")).toHaveTextContent(`Em cerca de ${minutos} minutos, a IA passa a trabalhar`);
    expect(screen.getByRole("status")).toHaveTextContent(`Em cerca de ${minutos} minutos`);
  });

  it("some quando o canto não é dele (tour ativo, painel aberto) e fora da casca", () => {
    const { trocar, unmount } = montar();
    entrar();
    expect(screen.getByTestId("canto-convite")).toBeInTheDocument();
    trocar(false);
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    trocar(true);
    entrar();
    expect(screen.getByTestId("canto-convite")).toBeInTheDocument();
    unmount();
    montar(true, "/integracoes/conectar");
    entrar();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
  });

  it("“Começar agora” marca aberto e leva à conversa de conexão (sem id: a ferramenta só existe neste aparelho)", () => {
    montar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-convite-abrir"));
    expect(lerFerramenta("org-1")?.convite).toBe("aberto");
    expect(screen.getByTestId("onde")).toHaveTextContent(/^\/integracoes\/conectar$/);
  });

  it("“Começar agora” esquece uma ida antiga dos Primeiros passos (a conversa sai para o painel)", () => {
    abrirConexaoPelosPrimeirosPassos("org-1");
    montar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-convite-abrir"));
    expect(conexaoVeioDosPrimeirosPassos("org-1")).toBe(false);
  });

  it("“Começar agora” esquece uma volta antiga (um Refazer não fecha “Seus dados” sozinho)", () => {
    voltarAosPrimeirosPassos("org-1", true);
    montar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-convite-abrir"));
    expect(voltouDaConversa("org-1")).toBe(false);
  });

  it("“Agora não” dispensa e devolve o foco ao canto", () => {
    montar();
    entrar();
    const botao = screen.getByTestId("canto-convite-agora-nao");
    botao.focus();
    fireEvent.click(botao);
    expect(lerFerramenta("org-1")?.convite).toBe("dispensado");
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("canto-assistente"));
  });

  it("Esc com o foco nele dispensa", () => {
    montar();
    entrar();
    const abrir = screen.getByTestId("canto-convite-abrir");
    abrir.focus();
    fireEvent.keyDown(abrir, { key: "Escape" });
    expect(lerFerramenta("org-1")?.convite).toBe("dispensado");
    expect(screen.queryByTestId("canto-convite")).toBeNull();
  });

  it("convite já aberto ou dispensado não volta", () => {
    guardar({ usa: true, nome: "Bling", convite: "aberto", em: "" });
    montar();
    entrar();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
  });
});

describe("ConviteDoCanto (ferramenta no banco)", () => {
  const ID = "00000000-0000-4000-8000-0000000000a1";
  beforeEach(() => {
    // Este aparelho não respondeu nada: o convite vem do banco (outro aparelho, mesmo org).
    window.localStorage.clear();
    banco.linhas.push({
      id: ID, org_id: "org-1", nome: "Omie", tipo: "erp", sistema: "omie", origem: "onboarding", status: "a_conectar",
      webhook_endpoint_id: null, created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z",
    });
  });

  it("aparece pela linha a_conectar e “Agora não” grava dispensada", async () => {
    montar();
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-convite")).toHaveAccessibleName("Vamos conectar o Omie?");
    fireEvent.click(screen.getByTestId("canto-convite-agora-nao"));
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    await assentar();
    expect(banco.linhas[0].status).toBe("dispensada");
  });

  it("“Começar agora” leva à conversa com o id da ferramenta e não reaparece neste aparelho, sem mudar o banco", async () => {
    const { unmount } = montar();
    await assentar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-convite-abrir"));
    const onde = new URL(screen.getByTestId("onde").textContent!, "https://x.test");
    expect(onde.pathname).toBe("/integracoes/conectar");
    expect(onde.searchParams.get("ferramenta_id")).toBe(ID);
    await assentar();
    expect(banco.linhas[0].status).toBe("a_conectar");
    unmount();

    // Voltou para a casca neste aparelho (mesmo depois de recarregar): o convite não volta.
    reiniciarFerramentasDoBanco();
    montar();
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
  });
});

describe("ConviteDoCanto (continuar a conexão que ficou no meio)", () => {
  const ID = "00000000-0000-4000-8000-0000000000c1";
  const OUTRA = "00000000-0000-4000-8000-0000000000c2";
  const chave = (id = ID) => `via:continuar-conexao:${id}`;
  const linha = (campos: Record<string, unknown>) => ({
    id: ID, org_id: "org-1", nome: "Omie", tipo: "erp", sistema: "omie", origem: "conversa", status: "conectando",
    webhook_endpoint_id: null, created_at: "2026-11-10T10:00:00.000Z", updated_at: "2026-11-10T10:00:00.000Z",
    ...campos,
  });
  /** Monta, deixa o banco responder e espera a entrada. */
  const abrirNaCasca = async (mostrar = true, caminho = "/dashboard") => {
    const r = montar(mostrar, caminho);
    await assentar();
    entrar();
    return r;
  };

  beforeEach(() => {
    // Nada pendente neste aparelho: quem decide é o banco.
    window.localStorage.clear();
    banco.linhas.push(linha({}));
  });

  it("aparece com a linha conectando: título, texto, os dois botões e o anúncio, depois da mesma espera", async () => {
    montar();
    await assentar();
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    entrar();
    const convite = screen.getByTestId("canto-continuar");
    expect(convite).toHaveAccessibleName("Vamos terminar de conectar o Omie?");
    expect(convite).toHaveTextContent(TEXTO_CONTINUAR);
    expect(convite).toHaveTextContent("Eu guardei onde paramos. Falta pouco.");
    expect(convite).toHaveAttribute("data-convite-do-canto");
    expect(screen.getByTestId("canto-continuar-abrir")).toHaveTextContent("Continuar");
    expect(screen.getByTestId("canto-continuar-agora-nao")).toHaveTextContent("Agora não");
    expect(screen.getByRole("status")).toHaveTextContent("Vamos terminar de conectar o Omie? Eu guardei onde paramos. Falta pouco.");
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    expect(convite.textContent).not.toMatch(/—/);
  });

  it("sem nome, usa o do catálogo; sem os dois, fala do seu sistema", async () => {
    banco.linhas[0] = linha({ nome: null, sistema: "tiny" });
    const { unmount } = await abrirNaCasca();
    expect(screen.getByTestId("canto-continuar")).toHaveAccessibleName("Vamos terminar de conectar o Tiny?");
    unmount();

    banco.limpar();
    reiniciarFerramentasDoBanco();
    banco.linhas.push(linha({ nome: null, sistema: null }));
    await abrirNaCasca();
    expect(screen.getByTestId("canto-continuar")).toHaveAccessibleName("Vamos terminar de conectar o seu sistema?");
  });

  it("“Continuar” leva à conversa da linha mais recente e esquece uma ida antiga dos Primeiros passos", async () => {
    banco.linhas.push(linha({ id: OUTRA, nome: "Bling", sistema: "bling", updated_at: "2026-11-12T10:00:00.000Z" }));
    abrirConexaoPelosPrimeirosPassos("org-1");
    await abrirNaCasca();
    expect(screen.getByTestId("canto-continuar")).toHaveAccessibleName("Vamos terminar de conectar o Bling?");
    fireEvent.click(screen.getByTestId("canto-continuar-abrir"));
    const onde = new URL(screen.getByTestId("onde").textContent!, "https://x.test");
    expect(onde.pathname).toBe("/integracoes/conectar");
    expect(onde.searchParams.get("ferramenta_id")).toBe(OUTRA);
    expect(conexaoVeioDosPrimeirosPassos("org-1")).toBe(false);
    // Continuar não muda o banco: a conversa é que cuida da linha.
    await assentar();
    expect(banco.linhas.map((l) => l.status)).toEqual(["conectando", "conectando"]);
  });

  it("não aparece sem linha conectando", async () => {
    banco.linhas[0] = linha({ status: "conectada" });
    banco.linhas.push(linha({ id: OUTRA, nome: "Bling", sistema: "bling", status: "desconectada" }));
    await abrirNaCasca();
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
  });

  it("nunca junto do convite pendente: o pendente ganha", async () => {
    banco.linhas.push(linha({ id: OUTRA, nome: "Bling", sistema: "bling", origem: "onboarding", status: "a_conectar" }));
    await abrirNaCasca();
    expect(screen.getByTestId("canto-convite")).toHaveAccessibleName("Vamos conectar o Bling?");
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(1);
  });

  it("depois de “Agora não” no pendente, o de continuar espera a próxima rota (nada de dois convites seguidos)", async () => {
    banco.linhas.push(linha({ id: OUTRA, nome: "Bling", sistema: "bling", origem: "onboarding", status: "a_conectar" }));
    function Ir() {
      const ir = useNavigate();
      return <button type="button" data-testid="ir" onClick={() => ir("/contatos")}>ir</button>;
    }
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <button id="canto-assistente" type="button">canto</button>
        <ConviteDoCanto mostrar admin />
        <Ir />
      </MemoryRouter>,
    );
    await assentar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-convite-agora-nao"));
    await assentar();
    expect(banco.linhas[1].status).toBe("dispensada");
    entrar();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    // Outra rota: agora ele pode lembrar da conversa no meio.
    fireEvent.click(screen.getByTestId("ir"));
    entrar();
    expect(screen.getByTestId("canto-continuar")).toHaveAccessibleName("Vamos terminar de conectar o Omie?");
  });

  it("não aparece sem mostrar nem fora da casca", async () => {
    const { trocar, unmount } = await abrirNaCasca(false);
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    trocar(true);
    entrar();
    expect(screen.getByTestId("canto-continuar")).toBeInTheDocument();
    unmount();

    for (const caminho of ["/integracoes/conectar", "/"]) {
      const r = await abrirNaCasca(true, caminho);
      expect(screen.queryByTestId("canto-continuar")).toBeNull();
      r.unmount();
    }
  });

  it("sem a tabela no banco, nada", async () => {
    banco.semTabela = true;
    await abrirNaCasca();
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("“Agora não” esconde, grava a hora neste aparelho e devolve o foco ao canto, sem mudar o banco", async () => {
    const { unmount } = await abrirNaCasca();
    const botao = screen.getByTestId("canto-continuar-agora-nao");
    botao.focus();
    fireEvent.click(botao);
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("canto-assistente"));
    expect(Date.parse(window.localStorage.getItem(chave())!)).toBe(Date.now());
    await assentar();
    expect(banco.linhas[0].status).toBe("conectando");
    unmount();

    // Recarregou no mesmo dia: segue escondido.
    reiniciarFerramentasDoBanco();
    await abrirNaCasca();
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
  });

  it("Esc com o foco nele também esconde por 1 dia", async () => {
    await abrirNaCasca();
    const abrir = screen.getByTestId("canto-continuar-abrir");
    abrir.focus();
    fireEvent.keyDown(abrir, { key: "Escape" });
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    expect(window.localStorage.getItem(chave())).not.toBeNull();
  });

  it("volta depois de 1 dia, com a tela aberta", async () => {
    await abrirNaCasca();
    fireEvent.click(screen.getByTestId("canto-continuar-agora-nao"));
    act(() => { vi.advanceTimersByTime(ADIAR_CONTINUAR_MS - 1000); });
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    act(() => { vi.advanceTimersByTime(1000); });
    entrar();
    expect(screen.getByTestId("canto-continuar")).toBeInTheDocument();
  });

  it("volta depois de 1 dia, ao abrir de novo", async () => {
    window.localStorage.setItem(chave(), new Date(Date.now() - ADIAR_CONTINUAR_MS + 60_000).toISOString());
    const { unmount } = await abrirNaCasca();
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
    unmount();

    window.localStorage.setItem(chave(), new Date(Date.now() - ADIAR_CONTINUAR_MS - 60_000).toISOString());
    reiniciarFerramentasDoBanco();
    await abrirNaCasca();
    expect(screen.getByTestId("canto-continuar")).toBeInTheDocument();
  });

  it("o “Agora não” vale só para a linha dispensada: outra conversa no meio aparece", async () => {
    window.localStorage.setItem(chave(OUTRA), new Date().toISOString());
    await abrirNaCasca();
    expect(screen.getByTestId("canto-continuar")).toHaveAccessibleName("Vamos terminar de conectar o Omie?");
  });

  it("sem localStorage, aparece e o “Agora não” esconde nesta tela", async () => {
    const ler = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    const gravar = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
    try {
      await abrirNaCasca();
      expect(screen.getByTestId("canto-continuar")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("canto-continuar-agora-nao"));
      expect(screen.queryByTestId("canto-continuar")).toBeNull();
      entrar();
      expect(screen.queryByTestId("canto-continuar")).toBeNull();
    } finally {
      ler.mockRestore();
      gravar.mockRestore();
    }
  });
});

describe("ConviteDoCanto (o convite do assistente)", () => {
  const ID = "00000000-0000-4000-8000-0000000000d1";
  // 12h de Brasília; o dia seguinte começa às 3h UTC.
  const HOJE = new Date("2026-11-19T15:00:00.000Z");
  const AMANHA = new Date("2026-11-20T15:00:00.000Z");
  const aceitar = vi.fn();
  const doAssistente = (campos: Partial<AssistenteDoConvite> = {}): AssistenteDoConvite => ({
    userId: "u1", cantoVisto: false, jaConversou: false, carregando: false, enviando: false, aceitar, ...campos,
  });
  function montarCom(assistente: AssistenteDoConvite | undefined, caminho = "/dashboard") {
    const ui = (a: AssistenteDoConvite | undefined) => (
      <MemoryRouter initialEntries={[caminho]}>
        <button id="canto-assistente" type="button">canto</button>
        <ConviteDoCanto mostrar admin assistente={a} />
      </MemoryRouter>
    );
    const r = render(ui(assistente));
    return { ...r, trocar: (a: AssistenteDoConvite | undefined) => r.rerender(ui(a)) };
  }
  const conectando = () => banco.linhas.push({
    id: ID, org_id: "org-1", nome: "Omie", tipo: "erp", sistema: "omie", origem: "conversa", status: "conectando",
    webhook_endpoint_id: null, created_at: "2026-11-10T10:00:00.000Z", updated_at: "2026-11-10T10:00:00.000Z",
  });

  beforeEach(() => {
    vi.setSystemTime(HOJE);
    aceitar.mockClear();
  });

  it("aparece com o título, Me mostra (um botão) e Agora não, sem texto nem link", async () => {
    window.localStorage.clear();
    montarCom(doAssistente());
    await assentar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    entrar();
    const convite = screen.getByTestId("canto-assistente");
    expect(convite).toHaveAccessibleName(TEXTO_DO_CONVITE);
    expect(convite.querySelector("p")).toBeNull();
    expect(convite.querySelector("a")).toBeNull();
    const abrir = screen.getByTestId("canto-assistente-abrir");
    expect(abrir.tagName).toBe("BUTTON");
    expect(abrir).toHaveTextContent("Me mostra");
    expect(screen.getByTestId("canto-assistente-agora-nao")).toHaveTextContent("Agora não");
    expect(screen.getByRole("status")).toHaveTextContent(TEXTO_DO_CONVITE);
    expect(convite.textContent).not.toMatch(/—/);
  });

  it("ganha do convite do sistema (pendente): um balão só", async () => {
    montarCom(doAssistente());
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(1);
  });

  it("controle: sem o do assistente (canto visto), o de continuar aparece na mesma montagem", async () => {
    window.localStorage.clear();
    conectando();
    montarCom(doAssistente({ cantoVisto: true }));
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-continuar")).toBeInTheDocument();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
  });

  it("ganha do de continuar", async () => {
    window.localStorage.clear();
    conectando();
    montarCom(doAssistente());
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
  });

  it("a aparição conta quando o balão fica na tela, não antes", async () => {
    montarCom(doAssistente());
    await assentar();
    expect(lerConvite("u1").aparicoes).toBe(0);
    entrar();
    expect(lerConvite("u1")).toMatchObject({ aparicoes: 1, ultimoDia: "2026-11-19" });
  });

  it("depois do Agora não, o do sistema espera o dia seguinte, mesmo recarregando no mesmo dia", async () => {
    const { unmount } = montarCom(doAssistente());
    await assentar();
    entrar();
    const botao = screen.getByTestId("canto-assistente-agora-nao");
    botao.focus();
    fireEvent.click(botao);
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("canto-assistente"));
    expect(lerConvite("u1")).toMatchObject({ aparicoes: 1, dispensadoEm: "2026-11-19" });
    entrar();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    unmount();

    // Recarregou no mesmo dia: nenhum dos dois.
    reiniciarFerramentasDoBanco();
    montarCom(doAssistente());
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
  });

  it("no dia em que apareceu, o de continuar também espera", async () => {
    window.localStorage.clear();
    conectando();
    montarCom(doAssistente());
    await assentar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-assistente-agora-nao"));
    entrar();
    expect(screen.queryByTestId("canto-continuar")).toBeNull();
  });

  it("no dia seguinte ao Agora não, o do assistente volta e ainda ganha; aceito, o do sistema vem", async () => {
    const r1 = montarCom(doAssistente());
    await assentar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-assistente-agora-nao"));
    r1.unmount();

    vi.setSystemTime(AMANHA);
    reiniciarFerramentasDoBanco();
    const r2 = montarCom(doAssistente());
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    expect(lerConvite("u1").aparicoes).toBe(2);
    fireEvent.click(screen.getByTestId("canto-assistente-abrir"));
    expect(aceitar).toHaveBeenCalledTimes(1);
    r2.unmount();

    // No dia seguinte ao aceite (o painel marcou o canto visto), o do sistema volta a poder aparecer.
    vi.setSystemTime(new Date("2026-11-21T15:00:00.000Z"));
    reiniciarFerramentasDoBanco();
    montarCom(doAssistente({ cantoVisto: true }));
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(screen.getByTestId("canto-convite")).toBeInTheDocument();
  });

  it("Me mostra chama aceitar e guarda o aceite: o convite não volta, mesmo sem o canto visto", async () => {
    // O aceite grava antes de abrir: se o show falhar no meio, o convite já não volta.
    let aceitoAoAbrir: boolean | null = null;
    aceitar.mockImplementationOnce(() => { aceitoAoAbrir = lerConvite("u1").aceito; });
    const { unmount } = montarCom(doAssistente());
    await assentar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-assistente-abrir"));
    expect(aceitar).toHaveBeenCalledTimes(1);
    expect(aceitoAoAbrir).toBe(true);
    expect(lerConvite("u1").aceito).toBe(true);
    unmount();

    vi.setSystemTime(AMANHA);
    reiniciarFerramentasDoBanco();
    window.localStorage.removeItem("via:ferramenta:org-1");
    montarCom(doAssistente());
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
  });

  it("Esc com o foco nele guarda o dia, como o Agora não", async () => {
    montarCom(doAssistente());
    await assentar();
    entrar();
    const abrir = screen.getByTestId("canto-assistente-abrir");
    abrir.focus();
    fireEvent.keyDown(abrir, { key: "Escape" });
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(lerConvite("u1").dispensadoEm).toBe("2026-11-19");
    expect(aceitar).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<AssistenteDoConvite>]>([
    ["com o canto visto", { cantoVisto: true }],
    ["com conversa no assistente", { jaConversou: true }],
    ["com a assistente respondendo", { enviando: true }],
  ])("não aparece %s, e o do sistema vem no lugar", async (_nome, campos) => {
    montarCom(doAssistente(campos));
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(screen.getByTestId("canto-convite")).toBeInTheDocument();
  });

  it("carregando as conversas, nenhum balão; quando chegam (sem conversa), o do assistente", async () => {
    const { trocar } = montarCom(doAssistente({ carregando: true }));
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    trocar(doAssistente());
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
  });

  it("as conversas voltam a carregar antes dos 600 ms: sem balão e sem aparição", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    const { trocar } = montarCom(doAssistente());
    await assentar();
    act(() => { vi.advanceTimersByTime(ESPERA_CONVITE_MS - 200); });
    trocar(doAssistente({ carregando: true }));
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(lerConvite("u1").aparicoes).toBe(0);
  });

  it("escondido pela rolagem, o balão não conta a aparição; volta à tela e conta", async () => {
    rolagem.escondido = true;
    const { trocar } = montarCom(doAssistente());
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(lerConvite("u1").aparicoes).toBe(0);
    rolagem.escondido = false;
    trocar(doAssistente());
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    expect(lerConvite("u1")).toMatchObject({ aparicoes: 1, ultimoDia: "2026-11-19" });
  });

  it("a virada do dia com o balão aberto não conta outra aparição", async () => {
    const { trocar } = montarCom(doAssistente());
    await assentar();
    entrar();
    expect(lerConvite("u1").aparicoes).toBe(1);
    vi.setSystemTime(AMANHA);
    trocar(doAssistente());
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    expect(lerConvite("u1")).toMatchObject({ aparicoes: 1, ultimoDia: "2026-11-19" });
  });

  it("outra conta na mesma tela: a espera de 600 ms recomeça", async () => {
    const { trocar } = montarCom(doAssistente());
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    trocar(doAssistente({ userId: "u2" }));
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    act(() => { vi.advanceTimersByTime(ESPERA_CONVITE_MS - 100); });
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    expect(lerConvite("u2").aparicoes).toBe(1);
  });

  it("a troca de conta usa a memória de cada pessoa", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    window.localStorage.setItem(chaveDoConvite("u2"), JSON.stringify({ aparicoes: 0, ultimoDia: null, dispensadoEm: null, aceito: true }));
    const { trocar } = montarCom(doAssistente());
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    // A u2 já aceitou: nada para ela, e a memória da u1 não passa para ela.
    trocar(doAssistente({ userId: "u2" }));
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(lerConvite("u2")).toEqual({ aparicoes: 0, ultimoDia: null, dispensadoEm: null, aceito: true });
    expect(lerConvite("u1")).toMatchObject({ aparicoes: 1, aceito: false });
    // De volta à u1: o balão dela volta, sem gastar outra aparição no mesmo dia.
    trocar(doAssistente());
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    expect(lerConvite("u1").aparicoes).toBe(1);
  });

  it.each<[string, object]>([
    ["o Agora não", { aparicoes: 1, ultimoDia: "2026-11-19", dispensadoEm: "2026-11-19", aceito: false }],
    ["o aceite", { aparicoes: 1, ultimoDia: "2026-11-19", dispensadoEm: null, aceito: true }],
  ])("%s dado em outra aba: esta relê, o balão sai e nada grava por cima", async (_nome, daOutraAba) => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    montarCom(doAssistente());
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
    const valor = JSON.stringify(daOutraAba);
    window.localStorage.setItem(chaveDoConvite("u1"), valor);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: chaveDoConvite("u1"), newValue: valor })); });
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(lerConvite("u1")).toEqual(daOutraAba);
  });

  it("não aparece fora da casca", async () => {
    montarCom(doAssistente(), "/integracoes/conectar");
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
  });

  it("sem a prop, vale o comportamento de antes", async () => {
    montarCom(undefined);
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(screen.getByTestId("canto-convite")).toBeInTheDocument();
  });

  it("sem gravar no navegador, o Agora não vale na memória da tela", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    const gravar = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
    try {
      montarCom(doAssistente());
      await assentar();
      entrar();
      expect(screen.getByTestId("canto-assistente")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("canto-assistente-agora-nao"));
      expect(screen.queryByTestId("canto-assistente")).toBeNull();
      entrar();
      expect(screen.queryByTestId("canto-assistente")).toBeNull();
    } finally {
      gravar.mockRestore();
    }
  });
});

/** As props novas (Seu dia): o resto como nos testes acima. */
interface PropsDeTeste {
  mostrar?: boolean;
  admin?: boolean;
  assistente?: AssistenteDoConvite;
  seuDia?: SeuDiaDoCanto | null;
  aoDecidir?: (tipo: TipoDoBalao | null) => void;
}

function montarCom(p: PropsDeTeste, caminho = "/dashboard") {
  const ui = (q: PropsDeTeste) => (
    <MemoryRouter initialEntries={[caminho]}>
      <button id="canto-assistente" type="button">canto</button>
      <ConviteDoCanto mostrar={q.mostrar ?? true} admin={q.admin ?? true} assistente={q.assistente} seuDia={q.seuDia} aoDecidir={q.aoDecidir} />
    </MemoryRouter>
  );
  const r = render(ui(p));
  return { ...r, trocar: (q: PropsDeTeste) => r.rerender(ui(q)) };
}

const ID_CONECTANDO = "00000000-0000-4000-8000-0000000000e1";
const conectando = () => banco.linhas.push({
  id: ID_CONECTANDO, org_id: "org-1", nome: "Omie", tipo: "erp", sistema: "omie", origem: "conversa", status: "conectando",
  webhook_endpoint_id: null, created_at: "2026-11-10T10:00:00.000Z", updated_at: "2026-11-10T10:00:00.000Z",
});
const assistenteNovo = (campos: Partial<AssistenteDoConvite> = {}): AssistenteDoConvite => ({
  userId: "u1", cantoVisto: false, jaConversou: false, carregando: false, enviando: false, aceitar: vi.fn(), ...campos,
});

describe("ConviteDoCanto (os 3 convites são só de admin)", () => {
  it.each<[string, () => AssistenteDoConvite | undefined, string]>([
    ["o do sistema da empresa", () => undefined, "canto-convite"],
    ["o de continuar", () => { window.localStorage.removeItem("via:ferramenta:org-1"); conectando(); return undefined; }, "canto-continuar"],
    ["o do assistente", () => { window.localStorage.removeItem("via:ferramenta:org-1"); return assistenteNovo(); }, "canto-assistente"],
  ])("%s aparece para admin e não para quem não é", async (_nome, preparar, testid) => {
    const assistente = preparar();
    const { unmount } = montarCom({ admin: true, assistente });
    await assentar();
    entrar();
    expect(screen.getByTestId(testid)).toBeInTheDocument();
    unmount();

    reiniciarFerramentasDoBanco();
    montarCom({ admin: false, assistente });
    await assentar();
    entrar();
    expect(screen.queryByTestId(testid)).toBeNull();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("ConviteDoCanto (o balão do Seu dia, o último da fila)", () => {
  const TEXTO = "2 clientes esperando você.";
  let seuDia: SeuDiaDoCanto & { aoAbrir: ReturnType<typeof vi.fn>; aoDispensar: ReturnType<typeof vi.fn>; aoMostrar: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    vi.setSystemTime(new Date("2026-11-20T13:00:00.000Z"));
    // Sem o convite pendente deste aparelho: cada teste põe na frente o convite que quiser.
    window.localStorage.removeItem("via:ferramenta:org-1");
    seuDia = { texto: TEXTO, aoAbrir: vi.fn(), aoDispensar: vi.fn(), aoMostrar: vi.fn() };
  });

  it("aparece depois da mesma espera, com a linha do dia, Ver meu dia (um botão) e Agora não, também para quem não é admin", async () => {
    montarCom({ admin: false, assistente: assistenteNovo(), seuDia });
    await assentar();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    entrar();
    const balao = screen.getByTestId("canto-seu-dia");
    expect(balao).toHaveAccessibleName(TEXTO);
    expect(balao).toHaveAttribute("data-convite-do-canto");
    expect(balao.querySelector("p")).toBeNull();
    expect(balao.querySelector("a")).toBeNull();
    const abrir = screen.getByTestId("canto-seu-dia-abrir");
    expect(abrir.tagName).toBe("BUTTON");
    expect(abrir).toHaveTextContent(ROTULO_VER_MEU_DIA);
    expect(abrir).toHaveTextContent("Ver meu dia");
    expect(screen.getByTestId("canto-seu-dia-agora-nao")).toHaveTextContent("Agora não");
    expect(screen.getByRole("status")).toHaveTextContent(TEXTO);
    expect(balao.textContent).not.toMatch(/—/);
  });

  it("Ver meu dia chama o aoAbrir; Agora não chama o aoDispensar e devolve o foco ao canto", async () => {
    montarCom({ seuDia });
    await assentar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-seu-dia-abrir"));
    expect(seuDia.aoAbrir).toHaveBeenCalledTimes(1);
    expect(seuDia.aoDispensar).not.toHaveBeenCalled();
    const agoraNao = screen.getByTestId("canto-seu-dia-agora-nao");
    agoraNao.focus();
    fireEvent.click(agoraNao);
    expect(seuDia.aoDispensar).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.getElementById("canto-assistente"));
  });

  it("Esc com o foco nele dispensa, como o Agora não", async () => {
    montarCom({ seuDia });
    await assentar();
    entrar();
    const abrir = screen.getByTestId("canto-seu-dia-abrir");
    abrir.focus();
    fireEvent.keyDown(abrir, { key: "Escape" });
    expect(seuDia.aoDispensar).toHaveBeenCalledTimes(1);
    expect(seuDia.aoAbrir).not.toHaveBeenCalled();
  });

  it("o dia conta quando o balão entra na tela: não antes da espera, nem escondido pela rolagem", async () => {
    rolagem.escondido = true;
    const { trocar } = montarCom({ seuDia });
    await assentar();
    act(() => { vi.advanceTimersByTime(ESPERA_CONVITE_MS - 100); });
    expect(seuDia.aoMostrar).not.toHaveBeenCalled();
    entrar();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    expect(seuDia.aoMostrar).not.toHaveBeenCalled();
    rolagem.escondido = false;
    trocar({ seuDia });
    expect(screen.getByTestId("canto-seu-dia")).toBeInTheDocument();
    expect(seuDia.aoMostrar).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => AssistenteDoConvite | undefined, string]>([
    ["o do sistema da empresa", () => { guardar({ usa: true, nome: "Bling", convite: "pendente", em: "" }); return undefined; }, "canto-convite"],
    ["o de continuar", () => { conectando(); return undefined; }, "canto-continuar"],
    ["o do assistente", () => assistenteNovo(), "canto-assistente"],
  ])("%s ganha do Seu dia: um balão só", async (_nome, preparar, testid) => {
    montarCom({ assistente: preparar(), seuDia });
    await assentar();
    entrar();
    expect(screen.getByTestId(testid)).toBeInTheDocument();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(1);
    expect(seuDia.aoMostrar).not.toHaveBeenCalled();
  });

  it("controle: sem convite na vez, o Seu dia aparece na mesma montagem", async () => {
    montarCom({ assistente: assistenteNovo({ jaConversou: true }), seuDia });
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toBeInTheDocument();
  });

  it("no dia em que o convite do assistente apareceu, o Seu dia também espera (um balão por dia)", async () => {
    window.localStorage.setItem(chaveDoConvite("u1"), JSON.stringify({ aparicoes: 1, ultimoDia: "2026-11-20", dispensadoEm: "2026-11-20", aceito: false }));
    montarCom({ assistente: assistenteNovo(), seuDia });
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
  });

  it("com as conversas do assistente carregando, espera; quando chegam, aparece", async () => {
    const { trocar } = montarCom({ assistente: assistenteNovo({ carregando: true }), seuDia });
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    trocar({ assistente: assistenteNovo({ jaConversou: true }), seuDia });
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toBeInTheDocument();
  });

  it("não aparece sem mostrar, sem o pedido do painel nem fora da casca", async () => {
    const { trocar, unmount } = montarCom({ mostrar: false, seuDia });
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    trocar({ seuDia: null });
    entrar();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    unmount();

    montarCom({ seuDia }, "/integracoes/conectar");
    await assentar();
    entrar();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
  });
});

describe("ConviteDoCanto (aoDecidir: o que a fila decidiu, uma vez por carga)", () => {
  const aoDecidir = vi.fn<(tipo: TipoDoBalao | null) => void>();
  beforeEach(() => {
    aoDecidir.mockClear();
  });

  it("avisa uma vez, com o convite da fila, quando o banco responde; depois, nada muda o aviso", async () => {
    const { trocar } = montarCom({ aoDecidir });
    // O banco ainda não respondeu: sem saber do sistema da empresa, a fila não decide.
    expect(aoDecidir).not.toHaveBeenCalled();
    await assentar();
    expect(aoDecidir).toHaveBeenCalledTimes(1);
    expect(aoDecidir).toHaveBeenCalledWith("convite");
    entrar();
    fireEvent.click(screen.getByTestId("canto-convite-agora-nao"));
    await assentar();
    act(() => { vi.advanceTimersByTime(TETO_DA_DECISAO_MS); });
    trocar({ aoDecidir, mostrar: false });
    expect(aoDecidir).toHaveBeenCalledTimes(1);
  });

  it("decide pelas regras, não pelo mostrar: com o canto fora da tela (painel aberto, voo), avisa o mesmo convite", async () => {
    montarCom({ mostrar: false, aoDecidir });
    await assentar();
    expect(aoDecidir).toHaveBeenCalledWith("convite");
    entrar();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
  });

  it("o do assistente também: nem o mostrar nem a rota de passagem (a raiz) mudam a decisão", async () => {
    const { unmount } = montarCom({ mostrar: false, assistente: assistenteNovo(), aoDecidir });
    await assentar();
    expect(aoDecidir).toHaveBeenLastCalledWith("assistente");
    unmount();

    reiniciarFerramentasDoBanco();
    window.localStorage.removeItem(chaveDoConvite("u1"));
    montarCom({ assistente: assistenteNovo(), aoDecidir }, "/");
    await assentar();
    expect(aoDecidir).toHaveBeenCalledTimes(2);
    expect(aoDecidir).toHaveBeenLastCalledWith("assistente");
    // Na raiz, o balão não vai à tela: quem diz é a rota, não a fila.
    entrar();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
  });

  it("decide pela fila: o do assistente ganha do sistema", async () => {
    montarCom({ assistente: assistenteNovo(), aoDecidir });
    await assentar();
    expect(aoDecidir).toHaveBeenCalledTimes(1);
    expect(aoDecidir).toHaveBeenCalledWith("assistente");
  });

  it("de continuar, quando é a vez dele", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    conectando();
    montarCom({ aoDecidir });
    await assentar();
    expect(aoDecidir).toHaveBeenCalledWith("continuar");
  });

  it("espera as conversas do assistente: carregando, nada; quando chegam, avisa", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    const { trocar } = montarCom({ assistente: assistenteNovo({ carregando: true }), aoDecidir });
    await assentar();
    expect(aoDecidir).not.toHaveBeenCalled();
    trocar({ assistente: assistenteNovo(), aoDecidir });
    expect(aoDecidir).toHaveBeenCalledTimes(1);
    expect(aoDecidir).toHaveBeenCalledWith("assistente");
  });

  it("quem não é admin não tem convite: avisa null na hora, sem esperar o banco", () => {
    banco.segurarProximaLeitura = new Promise(() => {});
    montarCom({ admin: false, assistente: assistenteNovo({ carregando: true }), aoDecidir });
    expect(aoDecidir).toHaveBeenCalledTimes(1);
    expect(aoDecidir).toHaveBeenCalledWith(null);
  });

  it("teto de 3 s: sem resposta do banco, avisa o que a fila sabe (aqui, nenhum) aos 3 s, nunca antes", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    banco.segurarProximaLeitura = new Promise(() => {});
    montarCom({ aoDecidir });
    await assentar();
    act(() => { vi.advanceTimersByTime(TETO_DA_DECISAO_MS - 1); });
    expect(aoDecidir).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(aoDecidir).toHaveBeenCalledTimes(1);
    expect(aoDecidir).toHaveBeenCalledWith(null);
  });

  it("erro na leitura conta como nenhum convite, aos 3 s (mesmo com o pendente neste aparelho)", async () => {
    banco.erroNaLeitura = { message: "rede caiu" };
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      montarCom({ aoDecidir });
      await assentar();
      expect(aoDecidir).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(TETO_DA_DECISAO_MS); });
      expect(aoDecidir).toHaveBeenCalledTimes(1);
      expect(aoDecidir).toHaveBeenCalledWith(null);
    } finally {
      aviso.mockRestore();
    }
  });

  it("sem a tabela no banco: decide na hora, sem convite", async () => {
    banco.semTabela = true;
    montarCom({ aoDecidir });
    await assentar();
    expect(aoDecidir).toHaveBeenCalledTimes(1);
    expect(aoDecidir).toHaveBeenCalledWith(null);
  });

  it("o balão do Seu dia nunca é avisado: sem convite, null, com o balão na tela", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    const seuDia: SeuDiaDoCanto = { texto: "1 tarefa para fazer.", aoAbrir: vi.fn(), aoDispensar: vi.fn() };
    montarCom({ seuDia, aoDecidir });
    await assentar();
    entrar();
    expect(screen.getByTestId("canto-seu-dia")).toBeInTheDocument();
    expect(aoDecidir).toHaveBeenCalledTimes(1);
    expect(aoDecidir).toHaveBeenCalledWith(null);
    expect(aoDecidir).not.toHaveBeenCalledWith("seu_dia");
  });

  describe("o do assistente que já apareceu hoje continua sendo o balão do dia", () => {
    const HOJE = "2026-11-20";
    beforeEach(() => {
      vi.setSystemTime(new Date("2026-11-20T13:00:00.000Z"));
      window.localStorage.removeItem("via:ferramenta:org-1");
    });

    it.each<[string, object]>([
      ["dispensado hoje", { aparicoes: 1, ultimoDia: HOJE, dispensadoEm: HOJE, aceito: false }],
      ["aceito hoje", { aparicoes: 1, ultimoDia: HOJE, dispensadoEm: null, aceito: true }],
    ])("%s: fora da fila e sem balão, mas avisa assistente (o Seu dia não abre no mesmo dia)", async (_nome, estado) => {
      window.localStorage.setItem(chaveDoConvite("u1"), JSON.stringify(estado));
      montarCom({ assistente: assistenteNovo(), aoDecidir });
      await assentar();
      expect(aoDecidir).toHaveBeenCalledTimes(1);
      expect(aoDecidir).toHaveBeenCalledWith("assistente");
      entrar();
      expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
    });

    it("vale também no teto de 3 s, com as conversas ainda chegando: o dia já está no aparelho", async () => {
      window.localStorage.setItem(chaveDoConvite("u1"), JSON.stringify({ aparicoes: 1, ultimoDia: HOJE, dispensadoEm: HOJE, aceito: false }));
      montarCom({ assistente: assistenteNovo({ carregando: true }), aoDecidir });
      await assentar();
      expect(aoDecidir).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(TETO_DA_DECISAO_MS); });
      expect(aoDecidir).toHaveBeenCalledTimes(1);
      expect(aoDecidir).toHaveBeenCalledWith("assistente");
    });

    it("controle: o que apareceu ontem não segura o dia de hoje (sem convite na vez, null)", async () => {
      window.localStorage.setItem(chaveDoConvite("u1"), JSON.stringify({ aparicoes: 1, ultimoDia: "2026-11-19", dispensadoEm: "2026-11-19", aceito: false }));
      // Já conversou: o do assistente não volta hoje.
      montarCom({ assistente: assistenteNovo({ jaConversou: true }), aoDecidir });
      await assentar();
      expect(aoDecidir).toHaveBeenCalledTimes(1);
      expect(aoDecidir).toHaveBeenCalledWith(null);
    });
  });
});

describe("rotaDaCasca (exportada para a abertura do Seu dia)", () => {
  it("a raiz e as integrações ficam fora; as telas da plataforma, dentro", () => {
    expect(rotaDaCasca("/")).toBe(false);
    expect(rotaDaCasca("/integracoes/conectar")).toBe(false);
    expect(rotaDaCasca("/integracoes/implementacao")).toBe(false);
    for (const rota of ["/dashboard", "/whatsapp", "/contacts/abc", "/settings/ia"]) expect(rotaDaCasca(rota)).toBe(true);
  });
});

describe("ConviteDoCanto (o convite do canal: conectar o WhatsApp)", () => {
  const CHAVE_CANAL = "via:convite-canal:org-1";
  const NAO_CONECTADO: StatusDoCanal = { estado: "nao_conectado", label: "Não conectado" };
  const faltando = (pendencia: PendenciaDoCanal): StatusDoCanal => ({ estado: "aguardando_pareamento", label: "Falta 1 passo", pendencia });

  interface PropsDoCanal {
    mostrar?: boolean;
    admin?: boolean;
    assistente?: AssistenteDoConvite;
    seuDia?: SeuDiaDoCanto | null;
    aoDecidir?: (tipo: TipoDoBalao | null) => void;
  }
  /** Monta com o endereço na tela e um botão que troca de rota. */
  function montarCanal(p: PropsDoCanal = {}, caminho = "/dashboard") {
    function Ir() {
      const ir = useNavigate();
      return <button type="button" data-testid="ir" onClick={() => ir("/contacts")}>ir</button>;
    }
    const ui = (q: PropsDoCanal) => (
      <MemoryRouter initialEntries={[caminho]}>
        <button id="canto-assistente" type="button">canto</button>
        <ConviteDoCanto mostrar={q.mostrar ?? true} admin={q.admin ?? true} assistente={q.assistente} seuDia={q.seuDia} aoDecidir={q.aoDecidir} />
        <Onde />
        <Ir />
      </MemoryRouter>
    );
    const r = render(ui(p));
    return { ...r, trocar: (q: PropsDoCanal) => r.rerender(ui(q)) };
  }
  const abrir = async (p: PropsDoCanal = {}, caminho = "/dashboard") => {
    const r = montarCanal(p, caminho);
    await assentar();
    entrar();
    return r;
  };
  const balaoDoCanal = () => screen.getByTestId("canto-convite-canal");
  const novoAssistente = (campos: Partial<AssistenteDoConvite> = {}): AssistenteDoConvite => ({
    userId: "u1", cantoVisto: false, jaConversou: false, carregando: false, enviando: false, aceitar: vi.fn(), ...campos,
  });

  beforeEach(() => {
    canal.status = NAO_CONECTADO;
  });

  it("sem nada começado: chama para conectar, com Conectar (link para a escolha do jeito) e Agora não, depois da mesma espera", async () => {
    montarCanal();
    await assentar();
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    entrar();
    const balao = balaoDoCanal();
    expect(balao).toHaveAccessibleName("Vamos conectar o WhatsApp?");
    expect(balao).toHaveTextContent("Sem ele, a sua atendente não recebe mensagens. Leva poucos minutos, e eu te guio em cada passo.");
    expect(balao).toHaveAttribute("data-convite-do-canto");
    const conectar = screen.getByTestId("canto-convite-canal-abrir");
    expect(conectar).toHaveTextContent("Conectar");
    expect(conectar).toHaveAttribute("href", "/settings/canais?guia=escolher");
    expect(screen.getByTestId("canto-convite-canal-agora-nao")).toHaveTextContent("Agora não");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Vamos conectar o WhatsApp? Sem ele, a sua atendente não recebe mensagens.",
    );
    expect(balao.textContent).not.toMatch(/—/);
  });

  it.each<[string, PendenciaDoCanal, string, string]>([
    ["o webhook na Meta", { tipo: "webhook_meta", contaId: "c1" }, "Eu guardei onde paramos. Falta só cadastrar o webhook na Meta.", "/settings/canais?guia=meta_official"],
    ["o QR Code da Evolution", { tipo: "qr_evolution", contaId: "c1", configId: "cfg-1" }, "A instância já está no servidor. Falta só ler o QR Code com o celular.", "/settings/canais?guia=evolution&instancia=cfg-1"],
    ["o celular que desconectou", { tipo: "evolution_caiu", contaId: "c1", configId: null }, "A instância já está no servidor. Falta só ler o QR Code com o celular.", "/settings/canais?guia=evolution"],
    ["o login da Zernio", { tipo: "zernio_login", contaId: "c1", plataforma: "whatsapp" }, "A chave da Zernio já está salva. Falta entrar na conta do WhatsApp.", "/settings/canais?guia=zernio"],
    ["o canal da Zernio", { tipo: "zernio_sem_canal" }, "A chave da Zernio já está salva. Falta entrar na conta do WhatsApp.", "/settings/canais?guia=zernio"],
  ])("com a conexão no meio (%s): diz o que falta e Continuar leva ao guia certo", async (_nome, pendencia, texto, destino) => {
    canal.status = faltando(pendencia);
    await abrir();
    const balao = balaoDoCanal();
    expect(balao).toHaveAccessibleName("Vamos terminar de conectar o WhatsApp?");
    expect(balao).toHaveTextContent(texto);
    expect(balao.textContent).not.toMatch(/—/);
    const continuar = screen.getByTestId("canto-convite-canal-abrir");
    expect(continuar).toHaveTextContent("Continuar");
    fireEvent.click(continuar);
    expect(screen.getByTestId("onde")).toHaveTextContent(destino);
    // Em Canais a pessoa já está conectando: o balão fecha e nenhum outro vem por cima.
    entrar();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
  });

  it("“Conectar” fecha o balão nesta carga: fora de Canais, ele não volta (sem gravar adiamento)", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    function Voltar() {
      const ir = useNavigate();
      return <button type="button" data-testid="voltar" onClick={() => ir("/dashboard")}>voltar</button>;
    }
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <button id="canto-assistente" type="button">canto</button>
        <ConviteDoCanto mostrar admin />
        <Onde />
        <Voltar />
      </MemoryRouter>,
    );
    await assentar();
    entrar();
    fireEvent.click(screen.getByTestId("canto-convite-canal-abrir"));
    expect(screen.getByTestId("onde")).toHaveTextContent("/settings/canais?guia=escolher");
    fireEvent.click(screen.getByTestId("voltar"));
    entrar();
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    expect(window.localStorage.getItem(CHAVE_CANAL)).toBeNull();
  });

  it("“Agora não” esconde, guarda a hora neste aparelho e devolve o foco ao canto; recarregando no mesmo dia, segue escondido", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    const { unmount } = await abrir();
    const botao = screen.getByTestId("canto-convite-canal-agora-nao");
    botao.focus();
    fireEvent.click(botao);
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("canto-assistente"));
    expect(Date.parse(window.localStorage.getItem(CHAVE_CANAL)!)).toBe(Date.now());
    unmount();

    reiniciarFerramentasDoBanco();
    await abrir();
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
  });

  it("Esc com o foco nele também adia por 1 dia", async () => {
    await abrir();
    const conectar = screen.getByTestId("canto-convite-canal-abrir");
    conectar.focus();
    fireEvent.keyDown(conectar, { key: "Escape" });
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    expect(window.localStorage.getItem(CHAVE_CANAL)).not.toBeNull();
  });

  it("volta depois de 1 dia, com a tela aberta", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    await abrir();
    fireEvent.click(screen.getByTestId("canto-convite-canal-agora-nao"));
    act(() => { vi.advanceTimersByTime(ADIAR_CANAL_MS - 1000); });
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    act(() => { vi.advanceTimersByTime(1000); });
    entrar();
    expect(balaoDoCanal()).toBeInTheDocument();
  });

  it("volta depois de 1 dia, ao abrir de novo", async () => {
    window.localStorage.removeItem("via:ferramenta:org-1");
    window.localStorage.setItem(CHAVE_CANAL, new Date(Date.now() - ADIAR_CANAL_MS + 60_000).toISOString());
    const { unmount } = await abrir();
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    unmount();

    window.localStorage.setItem(CHAVE_CANAL, new Date(Date.now() - ADIAR_CANAL_MS - 60_000).toISOString());
    reiniciarFerramentasDoBanco();
    await abrir();
    expect(balaoDoCanal()).toBeInTheDocument();
  });

  it("sem armazenamento, aparece e o “Agora não” esconde nesta tela", async () => {
    const ler = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    const gravar = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
    try {
      await abrir();
      fireEvent.click(screen.getByTestId("canto-convite-canal-agora-nao"));
      expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
      entrar();
      expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    } finally {
      ler.mockRestore();
      gravar.mockRestore();
    }
  });

  it("vem antes do convite do sistema: um balão só; depois do “Agora não”, o do sistema espera a próxima rota", async () => {
    await abrir();
    expect(balaoDoCanal()).toBeInTheDocument();
    expect(screen.queryByTestId("canto-convite")).toBeNull();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("canto-convite-canal-agora-nao"));
    entrar();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
    // Outra rota: agora o do sistema pode aparecer (ele não se perde).
    fireEvent.click(screen.getByTestId("ir"));
    entrar();
    expect(screen.getByTestId("canto-convite")).toHaveAccessibleName("Vamos conectar o Bling?");
  });

  it("vem antes do convite do assistente e do Seu dia: um balão só", async () => {
    const seuDia: SeuDiaDoCanto = { texto: "2 clientes esperando você.", aoAbrir: vi.fn(), aoDispensar: vi.fn() };
    await abrir({ assistente: novoAssistente(), seuDia });
    expect(balaoDoCanal()).toBeInTheDocument();
    expect(screen.queryByTestId("canto-assistente")).toBeNull();
    expect(screen.queryByTestId("canto-seu-dia")).toBeNull();
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(1);
  });

  it.each<[string, () => void, PropsDoCanal, string]>([
    ["com o canal conectado", () => { canal.status = { estado: "conectado", label: "Conectado" }; }, {}, "/dashboard"],
    ["para quem não é admin", () => {}, { admin: false }, "/dashboard"],
    ["sem o canto na tela (tour ativo, painel aberto)", () => {}, { mostrar: false }, "/dashboard"],
    ["fora da casca", () => {}, {}, "/integracoes/conectar"],
    ["em Configurações › Canais (lá a pessoa já está conectando)", () => {}, {}, "/settings/canais"],
    ["nas Conversas sem canal (lá o assistente de conexão está aberto)", () => {}, {}, "/whatsapp"],
  ])("não aparece %s", async (_nome, preparar, props, caminho) => {
    preparar();
    await abrir(props, caminho);
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
  });

  it("em Canais, com o canal por conectar, nenhum outro balão aparece no lugar", async () => {
    await abrir({}, "/settings/canais");
    expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
  });

  it("o tour acaba (o canto volta): o convite do canal entra", async () => {
    const { trocar } = await abrir({ mostrar: false });
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    trocar({ mostrar: true });
    entrar();
    expect(balaoDoCanal()).toBeInTheDocument();
  });

  describe("enquanto o status do canal chega", () => {
    beforeEach(() => {
      canal.pronto = false;
    });

    it("nenhum balão (nem o do sistema, que seria trocado logo depois); chegou não conectado, o do canal", async () => {
      const { trocar } = await abrir();
      expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
      canal.pronto = true;
      trocar({});
      entrar();
      expect(balaoDoCanal()).toBeInTheDocument();
      expect(screen.queryByTestId("canto-convite")).toBeNull();
    });

    it("chegou conectado: o do sistema segue normal", async () => {
      canal.status = { estado: "conectado", label: "Conectado" };
      const { trocar } = await abrir();
      expect(document.querySelectorAll("[data-convite-do-canto]")).toHaveLength(0);
      canal.pronto = true;
      trocar({});
      entrar();
      expect(screen.getByTestId("canto-convite")).toBeInTheDocument();
    });

    it("não chegou até o teto: a fila segue sem o canal", async () => {
      await abrir();
      act(() => { vi.advanceTimersByTime(TETO_DA_DECISAO_MS); });
      entrar();
      expect(screen.getByTestId("canto-convite")).toBeInTheDocument();
      expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    });

    it("a decisão (aoDecidir) espera o canal: chegou não conectado, avisa canal", async () => {
      const aoDecidir = vi.fn<(tipo: TipoDoBalao | null) => void>();
      const { trocar } = montarCanal({ aoDecidir });
      await assentar();
      expect(aoDecidir).not.toHaveBeenCalled();
      canal.pronto = true;
      trocar({ aoDecidir });
      expect(aoDecidir).toHaveBeenCalledTimes(1);
      expect(aoDecidir).toHaveBeenCalledWith("canal");
    });
  });
});
