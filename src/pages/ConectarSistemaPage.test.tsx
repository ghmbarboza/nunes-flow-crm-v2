import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ConectarSistemaPage from "./ConectarSistemaPage";
import { ID_FALSO, servicosFalsos } from "@/components/conexao/servicos.falso";
import { abrirConexaoPelosPrimeirosPassos, consumirVoltaDoSistema, conexaoVeioDosPrimeirosPassos } from "@/lib/voltaDaConexao";

const auth = vi.hoisted(() => ({ isAdmin: true }));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: auth.isAdmin, profile: { full_name: "almir souza", org_id: "org-1" } }) }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useSetup", () => ({ useOrganization: () => ({ data: { name: "Almir Materiais" } }) }));
// O banco só responde a leitura do contato do suporte (`organizations.ajuda`).
const banco = vi.hoisted(() => ({ ajuda: null as unknown, pedidos: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    banco.pedidos.push(tabela);
    const elo: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) elo[m] = () => elo;
    elo.maybeSingle = () => Promise.resolve({ data: { ajuda: banco.ajuda }, error: null });
    return elo;
  };
  return { supabase: { from } };
});
const reler = vi.hoisted(() => vi.fn(async () => {}));
// As linhas dos sistemas da empresa, como o banco disse.
const sistemas = vi.hoisted(() => ({ linhas: [] as { status: string }[] }));
vi.mock("@/lib/ferramentaExterna", async (original) => ({
  ...(await original<typeof import("@/lib/ferramentaExterna")>()),
  relerFerramentas: reler,
  useSistemasDaEmpresa: () => ({ linhas: sistemas.linhas, pronto: true, semTabela: false }),
}));

beforeEach(() => {
  window.sessionStorage.clear();
  sistemas.linhas = [];
  banco.ajuda = null;
  banco.pedidos = [];
});

afterEach(() => {
  cleanup();
  auth.isAdmin = true;
});

function Endereco() {
  const l = useLocation();
  return <p data-testid="endereco">{`${l.pathname}${l.search}`}</p>;
}

function montar(url: string, s = servicosFalsos()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/integracoes/conectar" element={<><ConectarSistemaPage servicos={s} atraso={0} /><Endereco /></>} />
        <Route path="/dashboard" element={<p data-testid="painel">painel</p>} />
        <Route path="/setup" element={<p data-testid="setup">primeiros passos</p>} />
        <Route path="/contacts" element={<p data-testid="contatos">contatos</p>} />
        <Route path="/settings/importacao" element={<><p data-testid="importacao">importação</p><Endereco /></>} />
      </Routes>
    </MemoryRouter>
    </QueryClientProvider>,
  );
  return s;
}

describe("ConectarSistemaPage", () => {
  it("quem não é admin vai para o painel", () => {
    auth.isAdmin = false;
    montar("/integracoes/conectar");
    expect(screen.getByTestId("painel")).toBeInTheDocument();
  });

  it("abre a conversa com o primeiro nome e põe o id no endereço depois do passo 1", async () => {
    const s = montar("/integracoes/conectar");
    await waitFor(() => expect(screen.getAllByTestId("conversa-fala")[0]).toHaveTextContent("Oi, Almir! Qual sistema você quer conectar?"));
    await act(async () => { fireEvent.click(await screen.findByTestId("cartao-sistema-bling")); });
    await waitFor(() => expect(screen.getByTestId("endereco")).toHaveTextContent(`ferramenta_id=${ID_FALSO}`));
    expect(s.carregar).toHaveBeenCalledWith({ orgId: "org-1", ferramentaId: null });
  });

  it("passa o contato do suporte da org para a conversa: o WhatsApp usa o número dela", async () => {
    banco.ajuda = { whatsapp: "5521988887777", horario: "de segunda a sexta, das 8h às 17h" };
    montar("/integracoes/conectar");
    await waitFor(() => expect(screen.getAllByTestId("conversa-fala")[0]).toHaveTextContent("Oi, Almir!"));
    await waitFor(() => expect(banco.pedidos).toContain("organizations"));
    await act(async () => { fireEvent.click(screen.getByTestId("conexao-ajuda")); });
    const link = await screen.findByTestId("conexao-ajuda-whatsapp");
    expect(link).toHaveTextContent("Falar com o suporte do Flow CRM");
    expect(link.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/5521988887777\?text=/);
    expect(screen.getByTestId("conexao-ajuda-menu")).toHaveTextContent("Atendimento de segunda a sexta, das 8h às 17h.");
  });

  it("sem contato na org, vale o padrão (vazio): o WhatsApp não aparece", async () => {
    montar("/integracoes/conectar");
    await waitFor(() => expect(banco.pedidos).toContain("organizations"));
    await act(async () => { fireEvent.click(await screen.findByTestId("conexao-ajuda")); });
    expect(screen.getByTestId("conexao-ajuda-menu")).toBeInTheDocument();
    expect(screen.queryByTestId("conexao-ajuda-whatsapp")).toBeNull();
  });

  const naChave = () => servicosFalsos({
    id: ID_FALSO, nome: "Bling", sistema: "bling", status: "conectando", liberacoes: {},
    jornada: { v: 1, passo: "chave", sistema: { id: "bling", nome: "Bling" }, autorizando: true, receita: {}, preparada: true },
  });

  it("OAuth: lê ferramenta_id, oauth_state e oauth_code, chama finalizar já e tira os dois do endereço", async () => {
    window.history.replaceState(null, "", `/integracoes/conectar?ferramenta_id=${ID_FALSO}&oauth_state=st-1&oauth_code=cd-1`);
    const s = naChave();
    montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}&oauth_state=st-1&oauth_code=cd-1`, s);
    expect(s.finalizarAutorizacao).toHaveBeenCalledWith({ state: "st-1", code: "cd-1" });
    // O endereço do navegador perde o state e o code na hora (history.replaceState).
    expect(window.location.search).toBe(`?ferramenta_id=${ID_FALSO}`);
    await waitFor(() => expect(s.conferir).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO }));
    expect(s.finalizarAutorizacao.mock.invocationCallOrder[0]).toBeLessThan(s.carregar.mock.invocationCallOrder[0]);
    expect(s.carregar).toHaveBeenCalledWith({ orgId: "org-1", ferramentaId: ID_FALSO });
    expect(screen.getByTestId("endereco").textContent).toBe(`/integracoes/conectar?ferramenta_id=${ID_FALSO}`);
    window.history.replaceState(null, "", "/");
  });

  it("OAuth: a volta com &erro= não chama finalizar e também sai do endereço", async () => {
    const s = naChave();
    montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}&erro=recusou`, s);
    await screen.findByText(/o “Autorizar” não foi tocado/);
    expect(s.finalizarAutorizacao).not.toHaveBeenCalled();
    expect(screen.getByTestId("endereco").textContent).toBe(`/integracoes/conectar?ferramenta_id=${ID_FALSO}`);
  });

  it("não existe mais &autorizado=1: sem oauth_state, nada é dado como autorizado", async () => {
    const s = naChave();
    montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}&autorizado=1`, s);
    await screen.findByText(/Paramos no acesso do Bling/);
    expect(s.finalizarAutorizacao).not.toHaveBeenCalled();
    expect(s.conferir).not.toHaveBeenCalled();
  });

  it("Continuar depois volta para o painel e relê as conexões (C12: Integrações e o convite se atualizam)", async () => {
    reler.mockClear();
    montar("/integracoes/conectar");
    await act(async () => { fireEvent.click(screen.getByTestId("conectar-depois")); });
    expect(screen.getByTestId("painel")).toBeInTheDocument();
    expect(reler).toHaveBeenCalledWith("org-1");
  });

  it("C12: no fim da conversa (depois de ligar), volta ao painel relendo as conexões", async () => {
    reler.mockClear();
    const s = servicosFalsos({
      id: ID_FALSO, nome: "Tiny", sistema: "tiny", status: "conectando", liberacoes: {},
      jornada: { v: 1, passo: "fim", sistema: { id: "tiny", nome: "Tiny" }, escolha: { ver: ["clientes"], fazer: [] }, chaveGuardada: true, conferencia: {} },
    });
    montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}`, s);
    await waitFor(() => expect(s.ativar).toHaveBeenCalled());
    await act(async () => { fireEvent.click(await screen.findByTestId("botoes-resposta-sair")); });
    await waitFor(() => expect(screen.getByTestId("painel")).toBeInTheDocument());
    expect(reler).toHaveBeenCalledWith("org-1");
  });

  describe("aberta pelos Primeiros passos (o cartão “Outros”)", () => {
    const sair = async () => { await act(async () => { fireEvent.click(screen.getByTestId("conectar-depois")); }); };

    it("o botão do topo continua Continuar depois e vai para /setup; sem conexão começada, a volta não fecha a etapa", async () => {
      reler.mockClear();
      abrirConexaoPelosPrimeirosPassos("org-1");
      montar("/integracoes/conectar");
      // As falas da conversa mandam tocar em "Continuar depois": o nome não muda.
      expect(screen.getByTestId("conectar-depois")).toHaveTextContent("Continuar depois");
      await sair();
      expect(screen.getByTestId("setup")).toBeInTheDocument();
      expect(reler).toHaveBeenCalledWith("org-1");
      expect(conexaoVeioDosPrimeirosPassos("org-1")).toBe(false);
      expect(consumirVoltaDoSistema("org-1")).toBe(false);
    });

    it("a marca de ida vale nas duas montagens (o login do Bling sai da página e volta)", async () => {
      abrirConexaoPelosPrimeirosPassos("org-1");
      montar("/integracoes/conectar");
      expect(screen.getByTestId("conectar-depois")).toHaveTextContent("Continuar depois");
      cleanup();
      // A segunda montagem (a volta do login) ainda sabe da ida: a saída vai para /setup.
      montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}&erro=recusou`);
      expect(screen.getByTestId("conectar-depois")).toHaveTextContent("Continuar depois");
      await sair();
      expect(screen.getByTestId("setup")).toBeInTheDocument();
      expect(consumirVoltaDoSistema("org-1")).toBe(true);
    });

    it("com ferramenta_id no endereço, a volta leva a conexão começada", async () => {
      abrirConexaoPelosPrimeirosPassos("org-1");
      montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}`);
      await sair();
      expect(screen.getByTestId("setup")).toBeInTheDocument();
      expect(consumirVoltaDoSistema("org-1")).toBe(true);
    });

    it("quando a conversa põe o id no endereço (a pessoa disse o sistema), a volta leva a conexão começada", async () => {
      abrirConexaoPelosPrimeirosPassos("org-1");
      montar("/integracoes/conectar");
      const bling = await screen.findByTestId("cartao-sistema-bling");
      await act(async () => { fireEvent.click(bling); });
      await waitFor(() => expect(screen.getByTestId("endereco")).toHaveTextContent(`ferramenta_id=${ID_FALSO}`));
      await sair();
      expect(screen.getByTestId("setup")).toBeInTheDocument();
      expect(consumirVoltaDoSistema("org-1")).toBe(true);
    });

    it("com um sistema conectando na empresa, a volta leva a conexão começada", async () => {
      sistemas.linhas = [{ status: "conectando" }];
      abrirConexaoPelosPrimeirosPassos("org-1");
      montar("/integracoes/conectar");
      await sair();
      expect(screen.getByTestId("setup")).toBeInTheDocument();
      expect(consumirVoltaDoSistema("org-1")).toBe(true);
    });

    it("com um sistema conectada na empresa e sem id no endereço, a volta NÃO leva a conexão começada (só abriu “Outros” e voltou)", async () => {
      // A conversa só mexe numa linha conectada pelo passo 1, que põe o id no
      // endereço: sem ele, é um sistema ligado antes, e a etapa fica aberta.
      sistemas.linhas = [{ status: "conectada" }];
      abrirConexaoPelosPrimeirosPassos("org-1");
      montar("/integracoes/conectar");
      await sair();
      expect(screen.getByTestId("setup")).toBeInTheDocument();
      expect(consumirVoltaDoSistema("org-1")).toBe(false);
    });

    it.each(["a_conectar", "dispensada", "desconectada"])("um sistema %s não é conexão começada", async (status) => {
      sistemas.linhas = [{ status }];
      abrirConexaoPelosPrimeirosPassos("org-1");
      montar("/integracoes/conectar");
      await sair();
      expect(screen.getByTestId("setup")).toBeInTheDocument();
      expect(consumirVoltaDoSistema("org-1")).toBe(false);
    });

    it("no fim da conversa, volta para /setup com a conexão começada", async () => {
      abrirConexaoPelosPrimeirosPassos("org-1");
      const s = servicosFalsos({
        id: ID_FALSO, nome: "Tiny", sistema: "tiny", status: "conectando", liberacoes: {},
        jornada: { v: 1, passo: "fim", sistema: { id: "tiny", nome: "Tiny" }, escolha: { ver: ["clientes"], fazer: [] }, chaveGuardada: true, conferencia: {} },
      });
      montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}`, s);
      await waitFor(() => expect(s.ativar).toHaveBeenCalled());
      await act(async () => { fireEvent.click(await screen.findByTestId("botoes-resposta-sair")); });
      await waitFor(() => expect(screen.getByTestId("setup")).toBeInTheDocument());
      expect(consumirVoltaDoSistema("org-1")).toBe(true);
    });

    it("o ramo da planilha volta para /setup sem a conexão começada", async () => {
      abrirConexaoPelosPrimeirosPassos("org-1");
      const s = servicosFalsos({ id: ID_FALSO, nome: "planilha", sistema: null, status: "a_conectar", jornada: {}, liberacoes: {} });
      montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}`, s);
      const planilha = await screen.findByTestId("botoes-resposta-planilha");
      await act(async () => { fireEvent.click(planilha); });
      await waitFor(() => expect(screen.getByTestId("setup")).toBeInTheDocument());
      expect(conexaoVeioDosPrimeirosPassos("org-1")).toBe(false);
      expect(consumirVoltaDoSistema("org-1")).toBe(false);
    });

    it("B6: \"Trazer por planilha\" do cartão de erro também volta para /setup sem a conexão começada (lá, \"Trazer meus dados\" abre já na planilha)", async () => {
      // Mesmo com a linha `conectando` na empresa: quem escolheu a planilha volta à escolha de "Seus dados".
      sistemas.linhas = [{ status: "conectando" }];
      abrirConexaoPelosPrimeirosPassos("org-1");
      const s = servicosFalsos({
        id: ID_FALSO, nome: "Omie", sistema: "omie", status: "conectando", liberacoes: {},
        jornada: { v: 1, passo: "conferir", sistema: { id: "omie", nome: "Omie" }, manual: { fonte: "catalogo", documentos: [] }, escolha: { ver: ["clientes"], fazer: [] }, chaveGuardada: true, preparada: true },
      });
      s.conferir.mockResolvedValueOnce({ ok: false, motivo: "sem_permissao", area: "clientes" });
      montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}`, s);
      const extra = await screen.findByTestId("cartao-erro-extra");
      expect(extra).toHaveTextContent("Trazer por planilha");
      await act(async () => { fireEvent.click(extra); });
      await waitFor(() => expect(screen.getByTestId("setup")).toBeInTheDocument());
      expect(conexaoVeioDosPrimeirosPassos("org-1")).toBe(false);
      expect(consumirVoltaDoSistema("org-1")).toBe(false);
    });

    it("a marca de ida de outra empresa não vale: tudo como hoje", async () => {
      abrirConexaoPelosPrimeirosPassos("org-2");
      montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}`);
      expect(screen.getByTestId("conectar-depois")).toHaveTextContent("Continuar depois");
      await sair();
      expect(screen.getByTestId("painel")).toBeInTheDocument();
      expect(consumirVoltaDoSistema("org-1")).toBe(false);
    });

    it("sem a marca de ida, o ramo da planilha vai para a importação de planilha", async () => {
      const s = servicosFalsos({ id: ID_FALSO, nome: "planilha", sistema: null, status: "a_conectar", jornada: {}, liberacoes: {} });
      montar(`/integracoes/conectar?ferramenta_id=${ID_FALSO}`, s);
      expect(screen.getByTestId("conectar-depois")).toHaveTextContent("Continuar depois");
      const planilha = await screen.findByTestId("botoes-resposta-planilha");
      await act(async () => { fireEvent.click(planilha); });
      await waitFor(() => expect(screen.getByTestId("importacao")).toBeInTheDocument());
      expect(screen.getByTestId("endereco")).toHaveTextContent("/settings/importacao?secao=arquivo");
      expect(consumirVoltaDoSistema("org-1")).toBe(false);
    });

    it("sem sessionStorage, nada quebra: a conversa sai para o painel", async () => {
      const ler = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
      const gravar = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
      try {
        montar("/integracoes/conectar");
        expect(screen.getByTestId("conectar-depois")).toHaveTextContent("Continuar depois");
        await sair();
        expect(screen.getByTestId("painel")).toBeInTheDocument();
      } finally {
        ler.mockRestore();
        gravar.mockRestore();
      }
    });
  });
});
