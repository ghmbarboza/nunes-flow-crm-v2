import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImportadorCrm, type PropsImportadorCrm } from "./ImportadorCrm";
import { TEXTO_OUTROS, TITULO_OUTROS, textoDoDeParaDoCrm } from "./textos";
import { classesCampo } from "@/components/via/Campo";
import type { CrmConnection, CrmStructure } from "@/hooks/useCrmConnections";
import type { EstadoDaImportacao } from "@/lib/importacaoTipos";
import { abrirConexaoPelosPrimeirosPassos, conexaoVeioDosPrimeirosPassos } from "@/lib/voltaDaConexao";

const { funilDoCrm, conectar, desconectar, toast, estado, sistemas } = vi.hoisted(() => ({
  funilDoCrm: vi.fn(),
  conectar: vi.fn(),
  desconectar: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  estado: { conexoes: [] as unknown[], erro: null as Error | null, recarregar: vi.fn() },
  sistemas: { semTabela: false },
}));

vi.mock("sonner", () => ({ toast }));
// O select nativo falso. O gatilho de verdade leva o aria-describedby da dica; aqui ele passa
// para o <select>, para o teste ouvir a descrição como o leitor de tela.
vi.mock("@/components/ui/select", async () => {
  const falso = await import("@/test/selectDeTeste");
  const { Children, createElement, isValidElement } = await import("react");
  type Props = { value?: string; onValueChange?: (v: string) => void; children?: ReactNode };
  function Select(props: Props) {
    let descricao: string | undefined;
    Children.forEach(props.children, (c) => {
      if (isValidElement<{ "aria-describedby"?: string }>(c) && c.type === falso.SelectTrigger) descricao = c.props["aria-describedby"];
    });
    const repassar = (el: HTMLSpanElement | null) => {
      const select = el?.querySelector("select");
      if (!select) return;
      if (descricao) select.setAttribute("aria-describedby", descricao);
      else select.removeAttribute("aria-describedby");
    };
    return createElement("span", { ref: repassar }, createElement(falso.Select, props));
  }
  return { ...falso, Select };
});
// Referência estável, como a do React Query.
const ETAPAS = { data: [{ id: "s1", name: "Prospecção" }, { id: "s2", name: "Proposta" }] };
vi.mock("@/hooks/useDeals", () => ({ useStages: () => ETAPAS }));
vi.mock("@/hooks/useOrgApiKey", () => ({ useOrgApiKey: () => ({ data: false }) }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/lib/ferramentaExterna", async (original) => ({
  ...(await original<typeof import("@/lib/ferramentaExterna")>()),
  useSistemasDaEmpresa: () => ({ linhas: [], pronto: !sistemas.semTabela, semTabela: sistemas.semTabela }),
}));
vi.mock("@/lib/importacaoFunil", () => ({ funilDoCrm, MAX_ETAPAS_DO_FUNIL: 12 }));
vi.mock("@/hooks/useCrmConnections", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useCrmConnections")>();
  const mut = (fn: (...a: unknown[]) => unknown) => ({ mutateAsync: fn, isPending: false });
  return {
    ...real,
    useCrmConnections: () => ({
      data: estado.erro ? undefined : estado.conexoes, isLoading: false, error: estado.erro, refetch: estado.recarregar,
    }),
    useConnectCrm: () => mut(conectar),
    useDisconnectCrm: () => mut(desconectar),
    useRefreshCrmStructure: () => mut(vi.fn()),
    useStartCrmOAuth: () => mut(vi.fn()),
  };
});

const ESTRUTURA: CrmStructure = {
  pipelines: [
    { id: "p1", name: "Vendas", stages: [{ id: "a", name: "Lead", pipeline: "p1", order: 1 }, { id: "b", name: "Proposta", pipeline: "p1", order: 2 }] },
    { id: "p2", name: "Parcerias", stages: [{ id: "c", name: "Contato", pipeline: "p2", order: 1 }] },
  ],
  fields: {},
  counts: { companies: 2, contacts: 3, deals: 4 },
  users: [],
};

function conexao(provider: string, estrutura: CrmStructure = ESTRUTURA): CrmConnection {
  return {
    id: `cx-${provider}`, provider, structure: estrutura as never, stage_map: {}, status: "connected", account_domain: null,
    last_sync_at: null, last_error: null, created_at: "2026-11-01T00:00:00Z",
  } as unknown as CrmConnection;
}

function montar(props: Partial<PropsImportadorCrm> & Pick<PropsImportadorCrm, "modo">) {
  const completo: PropsImportadorCrm = { onConfirmar: vi.fn(), ...props };
  const r = render(<MemoryRouter><ImportadorCrm {...completo} /></MemoryRouter>);
  return { ...r, refazer: (mais: Partial<PropsImportadorCrm>) => r.rerender(<MemoryRouter><ImportadorCrm {...completo} {...mais} /></MemoryRouter>) };
}

const PARADA: EstadoDaImportacao = { fase: "parada" };

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  sistemas.semTabela = false;
  estado.conexoes = [];
  estado.erro = null;
  funilDoCrm.mockReturnValue(null);
});

describe("ImportadorCrm nas Configurações", () => {
  it("o Conectar abre o guia em vídeo das Configurações; Cancelar tira o guia; o Salesforce não tem", () => {
    montar({ modo: "configuracoes", estado: PARADA });
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    fireEvent.click(screen.getByTestId("crm-open-pipedrive"));
    expect(screen.getByTestId("guia-video").getAttribute("src")).toMatch(/guia-pipedrive-configuracoes\.mp4$/);
    fireEvent.click(screen.getByTestId("guia-fechar"));
    expect(screen.getByTestId("guia-reabrir")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("guia-reabrir")).toBeNull();
    // Um cartão aberto por vez: abrir outro troca o guia, e fica um botão do canto só.
    fireEvent.click(screen.getByTestId("crm-open-pipedrive"));
    fireEvent.click(screen.getByTestId("guia-fechar"));
    fireEvent.click(screen.getByTestId("crm-open-agendor"));
    expect(screen.getByTestId("guia-video").getAttribute("src")).toMatch(/guia-agendor-configuracoes\.mp4$/);
    expect(screen.queryByTestId("crm-token-pipedrive")).toBeNull();
    fireEvent.click(screen.getByTestId("guia-fechar"));
    expect(screen.getAllByTestId("guia-reabrir")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("crm-open-salesforce"));
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    expect(screen.queryByTestId("guia-reabrir")).toBeNull();
  });

  it("nos Primeiros passos, o guia é a versão dos Primeiros passos", () => {
    montar({ modo: "onboarding", estado: PARADA });
    fireEvent.click(screen.getByTestId("crm-open-kommo"));
    expect(screen.getByTestId("guia-video").getAttribute("src")).toMatch(/guia-kommo-primeiros-passos\.mp4$/);
  });

  describe("o link para pegar a chave", () => {
    const link = (id: string) => screen.getByTestId(`crm-chave-${id}`);

    it.each(["configuracoes", "onboarding"] as const)("%s: cada CRM de chave mostra o link, em outra aba e sem levar a página de volta", (modo) => {
      montar({ modo, estado: PARADA });
      for (const id of ["hubspot", "pipedrive", "rdstation", "agendor", "kommo"]) {
        expect(link(id)).toHaveAttribute("target", "_blank");
        expect(link(id)).toHaveAttribute("rel", "noopener noreferrer");
        expect(link(id).getAttribute("href")).toMatch(/^https:\/\//);
      }
      // O Salesforce fica sem link: o app conectado do texto dele não se cria mais.
      expect(screen.queryByTestId("crm-chave-salesforce")).toBeNull();
    });

    it("direto na tela da chave (Pipedrive e Agendor) ou na ajuda oficial, avisando quando é em inglês", () => {
      montar({ modo: "configuracoes", estado: PARADA });
      expect(link("pipedrive")).toHaveAttribute("href", "https://app.pipedrive.com/settings/api");
      expect(link("pipedrive")).toHaveTextContent(/^Abrir a página da chave$/);
      expect(link("agendor")).toHaveAttribute("href", "https://web.agendor.com.br/sistema/integracoes/");
      expect(link("agendor")).toHaveTextContent(/^Abrir a página da chave$/);
      expect(link("rdstation")).toHaveTextContent(/^Abrir a ajuda oficial$/);
      expect(link("hubspot")).toHaveTextContent(/^Abrir a ajuda oficial \(em inglês\)$/);
      expect(link("hubspot")).toHaveAttribute("hreflang", "en");
      expect(link("kommo")).toHaveTextContent(/^Abrir a ajuda oficial \(em inglês\)$/);
      expect(link("kommo")).toHaveAttribute("hreflang", "en");
      expect(link("rdstation")).not.toHaveAttribute("hreflang");
    });

    it("o leitor de tela ouve o texto do link primeiro, depois o sistema e a aba nova", () => {
      montar({ modo: "configuracoes", estado: PARADA });
      expect(link("pipedrive")).toHaveAccessibleName("Abrir a página da chave, Pipedrive, em outra aba");
      expect(link("kommo")).toHaveAccessibleName("Abrir a ajuda oficial (em inglês), Kommo, em outra aba");
    });

    it("continua na tela com o cartão aberto, junto do campo da chave", () => {
      montar({ modo: "configuracoes", estado: PARADA });
      fireEvent.click(screen.getByTestId("crm-open-pipedrive"));
      fireEvent.click(screen.getByTestId("guia-fechar"));
      expect(screen.getByTestId("crm-token-pipedrive")).toBeInTheDocument();
      expect(link("pipedrive")).toBeInTheDocument();
    });

    it.each(["configuracoes", "onboarding"] as const)("%s: o link fica no texto de apoio do topo, antes do Conectar (no celular a ação desce)", (modo) => {
      montar({ modo, estado: PARADA });
      const cartao = screen.getByTestId("crm-provider-pipedrive");
      const apoio = within(cartao).getByText(/Pipedrive > Configurações pessoais/);
      expect(apoio.tagName).toBe("P");
      expect(apoio).toContainElement(link("pipedrive"));
      const conectar = within(cartao).getByTestId("crm-open-pipedrive");
      expect(link("pipedrive").compareDocumentPosition(conectar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it("lista os seis provedores, pede token e mostra o OAuth do Salesforce como hoje", () => {
    montar({ modo: "configuracoes", estado: PARADA });
    expect(screen.getByTestId("crm-connect")).toBeInTheDocument();
    for (const p of ["hubspot", "pipedrive", "rdstation", "agendor", "kommo", "salesforce"]) expect(screen.getByTestId(`crm-provider-${p}`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("crm-open-pipedrive"));
    expect(screen.getByTestId("crm-domain-pipedrive")).toBeInTheDocument();
    expect(screen.getByTestId("crm-connect-pipedrive")).toBeDisabled();
    fireEvent.change(screen.getByTestId("crm-token-pipedrive"), { target: { value: "abc" } });
    expect(screen.getByTestId("crm-connect-pipedrive")).toBeEnabled();
    fireEvent.click(screen.getByTestId("crm-open-salesforce"));
    expect(screen.getByTestId("crm-sf-integracoes")).toBeInTheDocument();
    expect(screen.getByTestId("crm-sf-authorize")).toBeDisabled();
    // Os nomes que a pessoa acha na tela do Salesforce.
    expect(screen.getByTestId("crm-provider-salesforce")).toHaveTextContent(
      "Cadastre o Consumer Key e o Consumer Secret do aplicativo do Salesforce em Configurações › Integrações.",
    );
  });

  it.each(["configuracoes", "onboarding"] as const)("%s: as conexões que não carregam mostram o erro com Tentar de novo", (modo) => {
    estado.erro = new Error("Sem rede");
    montar({ modo, estado: PARADA });
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as conexões");
    expect(erro).toHaveTextContent("Sem rede");
    // O cartão antigo (via-card) saiu: é o Aviso do kit.
    expect(erro.querySelector(".via-card")).toBeNull();
    expect(screen.queryByTestId("crm-connect")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(estado.recarregar).toHaveBeenCalledTimes(1);
  });

  it("Sincronizar tudo entrega o plano ao motor, mostra o andamento e o resultado deste plano", async () => {
    estado.conexoes = [conexao("hubspot")];
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    const { refazer } = montar({ modo: "configuracoes", estado: PARADA, onConfirmar });
    // De/para sugerido de hoje: Proposta → s2; Lead → Prospecção (s1).
    expect((screen.getByTestId("crm-stage-b") as HTMLSelectElement).value).toBe("s2");
    fireEvent.click(screen.getByTestId("crm-sync-all-hubspot"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(onConfirmar.mock.calls[0][0]).toEqual({
      tipo: "crm", connectionId: "cx-hubspot", provedor: "hubspot", nome: "HubSpot", kinds: ["companies", "contacts", "deals"],
      stageMap: { Lead: "s1", Proposta: "s2" }, funil: null, totalEsperado: 9,
    });
    expect(funilDoCrm).not.toHaveBeenCalled();

    refazer({ estado: { fase: "rodando", origem: { tipo: "crm", provedor: "hubspot", nome: "HubSpot" }, feitas: 4, total: 9, importIds: ["i1"] } });
    expect(screen.getByTestId("crm-sync-progress")).toHaveTextContent("Importando 4 de 9");
    expect(screen.getByTestId("crm-sync-all-hubspot")).toBeDisabled();
    expect(screen.getByTestId("crm-sync-deals-hubspot")).toBeDisabled();

    refazer({
      estado: {
        fase: "concluida",
        resumo: {
          origem: { tipo: "crm", provedor: "hubspot", nome: "HubSpot" },
          porTipo: [
            { kind: "companies", importId: "i1", total: 2, criados: 2, atualizados: 0, erros: 0 },
            { kind: "contacts", importId: "i2", total: 3, criados: 1, atualizados: 1, erros: 1 },
          ],
          errosPorLinha: [],
        },
      },
    });
    const res = screen.getByTestId("crm-sync-result");
    expect(res).toHaveTextContent("Empresas: 2 criados, 0 atualizados, 0 com erro.");
    expect(res).toHaveTextContent("Contatos: 1 criado, 1 atualizado, 1 com erro.");
    expect(res).toHaveTextContent("O detalhe e o desfazer ficam em Histórico.");
    expect(screen.getByTestId("crm-sync-all-hubspot")).toBeEnabled();
  });

  it("falha no meio: o tipo que parou aparece como parou no meio, sem a frase do desfazer", async () => {
    estado.conexoes = [conexao("hubspot")];
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    const { refazer } = montar({ modo: "configuracoes", estado: PARADA, onConfirmar });
    fireEvent.click(screen.getByTestId("crm-sync-all-hubspot"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    refazer({ estado: { fase: "rodando", origem: { tipo: "crm", provedor: "hubspot", nome: "HubSpot" }, feitas: 4, total: 9, importIds: ["i1"] } });
    refazer({
      estado: {
        fase: "falhou",
        mensagem: "token expirado",
        resumo: {
          origem: { tipo: "crm", provedor: "hubspot", nome: "HubSpot" },
          porTipo: [
            { kind: "companies", importId: "i1", total: 2, criados: 2, atualizados: 0, erros: 0 },
            { kind: "contacts", importId: "i2", total: 200, criados: 200, atualizados: 0, erros: 0, parou: true },
          ],
          errosPorLinha: [],
        },
      },
    });
    const res = screen.getByTestId("crm-sync-result");
    expect(res).toHaveTextContent("Empresas: 2 criados, 0 atualizados, 0 com erro.");
    expect(res).toHaveTextContent("Contatos: parou no meio. 200 criados, 0 atualizados, 0 com erro.");
    expect(res).not.toHaveTextContent("Empresas: parou no meio");
    expect(res).not.toHaveTextContent("desfazer");
  });

  it("Só um tipo leva só esse tipo e a contagem dele", async () => {
    estado.conexoes = [conexao("pipedrive", { ...ESTRUTURA, counts: { companies: 2, contacts: 3, deals: null } })];
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    montar({ modo: "configuracoes", estado: PARADA, onConfirmar });
    fireEvent.click(screen.getByTestId("crm-sync-contacts-pipedrive"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(onConfirmar.mock.calls[0][0]).toMatchObject({ kinds: ["contacts"], totalEsperado: 3 });
  });

  it("sem a contagem de um tipo pedido, totalEsperado é null", async () => {
    estado.conexoes = [conexao("pipedrive", { ...ESTRUTURA, counts: { companies: 2, contacts: 3, deals: null } })];
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    montar({ modo: "configuracoes", estado: PARADA, onConfirmar });
    fireEvent.click(screen.getByTestId("crm-sync-all-pipedrive"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(onConfirmar.mock.calls[0][0]).toMatchObject({ kinds: ["companies", "contacts", "deals"], totalEsperado: null });
  });

  it("com exemplo avisa; erro ao começar aparece na tela e os botões voltam; outro rodando desliga", async () => {
    estado.conexoes = [conexao("hubspot")];
    const onConfirmar = vi.fn().mockRejectedValue(new Error("já tem uma importação rodando nesta aba"));
    const { refazer } = montar({ modo: "configuracoes", estado: PARADA, avisoDemo: true, onConfirmar });
    expect(screen.getByTestId("dados-aviso-demo")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("crm-sync-all-hubspot"));
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent("Não deu para começar a importação: já tem uma importação rodando nesta aba. Tente de novo.");
    expect(screen.getByTestId("crm-sync-all-hubspot")).toBeEnabled();

    refazer({ estado: { fase: "rodando", origem: { tipo: "planilha", arquivo: "x.csv" }, feitas: 1, total: 10, importIds: [] } });
    expect(screen.getByTestId("crm-sync-all-hubspot")).toBeDisabled();
    expect(screen.queryByTestId("crm-sync-progress")).toBeNull();
  });
});

describe("ImportadorCrm nas Configurações com dois CRMs", () => {
  const rodando = (provedor: "hubspot" | "pipedrive", feitas: number): EstadoDaImportacao => ({
    fase: "rodando", origem: { tipo: "crm", provedor, nome: provedor }, feitas, total: 9, importIds: [],
  });
  const concluida = (provedor: "hubspot" | "pipedrive", criados: number): EstadoDaImportacao => ({
    fase: "concluida",
    resumo: { origem: { tipo: "crm", provedor, nome: provedor }, porTipo: [{ kind: "companies", importId: `i-${provedor}`, total: criados, criados, atualizados: 0, erros: 0 }], errosPorLinha: [] },
  });

  it("um cartão não mostra o andamento nem fica travado pelo outro; o resultado de cada um fica", async () => {
    estado.conexoes = [conexao("hubspot"), conexao("pipedrive")];
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    const { refazer } = montar({ modo: "configuracoes", estado: PARADA, onConfirmar });

    fireEvent.click(screen.getByTestId("crm-sync-all-hubspot"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    refazer({ estado: rodando("hubspot", 4) });
    expect(screen.getAllByTestId("crm-sync-progress")).toHaveLength(1);
    expect(within(screen.getByTestId("crm-connection-hubspot")).getByTestId("crm-sync-progress")).toHaveTextContent("Importando 4 de 9");
    const pipedrive = () => screen.getByTestId("crm-connection-pipedrive");
    expect(within(pipedrive()).getByTestId("crm-sync-all-pipedrive")).toBeDisabled();
    expect(pipedrive()).toHaveTextContent("Importando 4 de 9. Espere terminar para começar outra.");

    refazer({ estado: concluida("hubspot", 2) });
    expect(within(screen.getByTestId("crm-connection-hubspot")).getByTestId("crm-sync-result")).toHaveTextContent("Empresas: 2 criados");
    expect(screen.getByTestId("crm-sync-all-pipedrive")).toBeEnabled();
    expect(screen.getByTestId("crm-sync-all-hubspot")).toBeEnabled();

    fireEvent.click(screen.getByTestId("crm-sync-all-pipedrive"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(2));
    refazer({ estado: rodando("pipedrive", 3) });
    const hubspot = () => screen.getByTestId("crm-connection-hubspot");
    expect(screen.getAllByTestId("crm-sync-progress")).toHaveLength(1);
    expect(within(hubspot()).queryByTestId("crm-sync-progress")).toBeNull();
    expect(within(hubspot()).getByTestId("crm-sync-result")).toHaveTextContent("Empresas: 2 criados");
    expect(screen.getByTestId("crm-sync-all-hubspot")).toBeDisabled();
    expect(hubspot()).toHaveTextContent("Importando 3 de 9. Espere terminar para começar outra.");

    refazer({ estado: concluida("pipedrive", 5) });
    expect(screen.getByTestId("crm-sync-all-hubspot")).toBeEnabled();
    expect(screen.getByTestId("crm-sync-all-pipedrive")).toBeEnabled();
    expect(within(hubspot()).getByTestId("crm-sync-result")).toHaveTextContent("Empresas: 2 criados");
    expect(within(pipedrive()).getByTestId("crm-sync-result")).toHaveTextContent("Empresas: 5 criados");
    expect(screen.queryByText(/Espere terminar/)).toBeNull();
  });

  it("voltando à sub-aba com o motor rodando um CRM, o cartão dele retoma o andamento e o resultado", () => {
    estado.conexoes = [conexao("hubspot"), conexao("pipedrive")];
    const { refazer } = montar({ modo: "configuracoes", estado: rodando("hubspot", 6) });
    expect(within(screen.getByTestId("crm-connection-hubspot")).getByTestId("crm-sync-progress")).toHaveTextContent("Importando 6 de 9");
    expect(screen.getAllByTestId("crm-sync-progress")).toHaveLength(1);
    refazer({ estado: concluida("hubspot", 7) });
    expect(within(screen.getByTestId("crm-connection-hubspot")).getByTestId("crm-sync-result")).toHaveTextContent("Empresas: 7 criados");
  });
});

describe("ImportadorCrm no onboarding", () => {
  it("sem conexão: conecta por token, o Salesforce fica para Configurações, e Voltar volta", () => {
    const onVoltar = vi.fn();
    montar({ modo: "onboarding", onVoltar });
    expect(screen.getByTestId("crm-provider-hubspot")).toBeInTheDocument();
    expect(screen.getByTestId("crm-open-pipedrive")).toBeInTheDocument();
    expect(screen.getByTestId("crm-provider-salesforce")).toHaveTextContent(
      "O Salesforce se conecta em Configurações › Importação, depois dos primeiros passos.",
    );
    expect(screen.queryByTestId("crm-open-salesforce")).toBeNull();
    expect(screen.queryByTestId("importar-e-seguir")).toBeNull();
    fireEvent.click(screen.getByTestId("dados-voltar"));
    expect(onVoltar).toHaveBeenCalled();
  });

  it("conexão nova com funil livre: mostra o que vem, a prévia do funil e entrega os três tipos sem de/para", async () => {
    funilDoCrm.mockReturnValue(["Lead", "Proposta"]);
    conectar.mockResolvedValue({ connection: conexao("pipedrive") });
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    montar({ modo: "onboarding", funilLivre: true, avisoDemo: true, onConfirmar, onVoltar: vi.fn() });

    fireEvent.click(screen.getByTestId("crm-open-pipedrive"));
    fireEvent.change(screen.getByTestId("crm-domain-pipedrive"), { target: { value: "minha" } });
    fireEvent.change(screen.getByTestId("crm-token-pipedrive"), { target: { value: "tok" } });
    fireEvent.click(screen.getByTestId("crm-connect-pipedrive"));
    await screen.findByTestId("crm-connection-pipedrive");
    expect(conectar).toHaveBeenCalledWith({ provider: "pipedrive", token: "tok", domain: "minha" });
    expect(toast.success).not.toHaveBeenCalled();

    expect(screen.getByText("Vamos trazer 3 contatos, 2 empresas e 4 negócios.")).toBeInTheDocument();
    expect(screen.getByTestId("dados-funil-previa")).toHaveTextContent("Seu funil vai ficar assim: Lead → Proposta");
    expect(screen.getByTestId("dados-funil-previa")).toHaveTextContent("Negócios de outros funis entram na etapa de mesmo nome, ou na primeira.");
    expect(screen.getByTestId("dados-aviso-demo")).toBeInTheDocument();
    expect(screen.queryByTestId("crm-sync-all-pipedrive")).toBeNull();

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(onConfirmar.mock.calls[0][0]).toEqual({
      tipo: "crm", connectionId: "cx-pipedrive", provedor: "pipedrive", nome: "Pipedrive", kinds: ["companies", "contacts", "deals"],
      stageMap: {}, funil: ["Lead", "Proposta"], totalEsperado: 9,
    });
    await waitFor(() => expect(screen.getByTestId("importar-e-seguir")).toBeDisabled());
  });

  it("conexão que já existia, sem funil livre: sem prévia e com o de/para sugerido", async () => {
    estado.conexoes = [conexao("hubspot", { ...ESTRUTURA, pipelines: [ESTRUTURA.pipelines[0]] })];
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    montar({ modo: "onboarding", onConfirmar });
    expect(screen.getByTestId("crm-connection-hubspot")).toHaveTextContent("HubSpot conectado");
    expect(screen.queryByTestId("dados-funil-previa")).toBeNull();
    expect(screen.queryByTestId("dados-aviso-demo")).toBeNull();
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    expect(onConfirmar.mock.calls[0][0]).toMatchObject({ stageMap: { Lead: "s1", Proposta: "s2" }, funil: null, totalEsperado: 9 });
    expect(funilDoCrm).not.toHaveBeenCalled();
  });

  it("funil livre com um funil só: prévia sem a frase dos outros funis", () => {
    funilDoCrm.mockReturnValue(["Lead", "Proposta"]);
    estado.conexoes = [conexao("hubspot", { ...ESTRUTURA, pipelines: [ESTRUTURA.pipelines[0]] })];
    montar({ modo: "onboarding", funilLivre: true });
    expect(screen.getByTestId("dados-funil-previa")).toHaveTextContent("Seu funil vai ficar assim: Lead → Proposta");
    expect(screen.getByTestId("dados-funil-previa")).not.toHaveTextContent("outros funis");
  });

  it("faltando a contagem de algum tipo, a frase geral; com tudo zero, a conta vazia", () => {
    estado.conexoes = [conexao("hubspot", { ...ESTRUTURA, counts: { companies: 40, contacts: 1180, deals: null } })];
    const { unmount } = montar({ modo: "onboarding" });
    expect(screen.getByText("Vamos trazer as empresas, os contatos e os negócios.")).toBeInTheDocument();
    unmount();
    estado.conexoes = [conexao("hubspot", { ...ESTRUTURA, counts: { companies: 0, contacts: 0, deals: 0 } })];
    montar({ modo: "onboarding" });
    expect(screen.getByText("Não encontrei empresas, contatos nem negócios nessa conta.")).toBeInTheDocument();
  });

  it("com o motor rodando outra importação, Importar e seguir fica desligado com a explicação", () => {
    estado.conexoes = [conexao("hubspot")];
    montar({ modo: "onboarding", estado: { fase: "rodando", origem: { tipo: "planilha", arquivo: "a.csv" }, feitas: 2, total: 10, importIds: [] } });
    expect(screen.getByTestId("importar-e-seguir")).toBeDisabled();
    expect(screen.getByText("Importando 2 de 10. Espere terminar para começar outra.")).toBeInTheDocument();
  });

  it("erro do supabase (objeto simples) aparece com a mensagem dele", async () => {
    estado.conexoes = [conexao("hubspot")];
    montar({ modo: "onboarding", onConfirmar: vi.fn().mockRejectedValue({ message: "new row violates row-level security policy" }) });
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent(
      "Não deu para começar a importação: new row violates row-level security policy. Tente de novo.",
    );
  });

  it("erro lançado ao confirmar aparece na tela e o botão volta", async () => {
    estado.conexoes = [conexao("hubspot")];
    const onConfirmar = vi.fn().mockRejectedValue(new Error("sem permissão"));
    montar({ modo: "onboarding", onConfirmar });
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent("Não deu para começar a importação: sem permissão. Tente de novo.");
    expect(screen.getByTestId("importar-e-seguir")).toBeEnabled();
  });

  it("enquanto começa, o botão diz Começando… e fica desligado; com erro, volta", async () => {
    estado.conexoes = [conexao("hubspot")];
    let falhar: (e: unknown) => void = () => {};
    const onConfirmar = vi.fn(() => new Promise<void>((_, rej) => (falhar = rej)));
    montar({ modo: "onboarding", onConfirmar });
    expect(screen.getByTestId("importar-e-seguir")).toHaveTextContent("Importar e seguir");
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(screen.getByTestId("importar-e-seguir")).toHaveTextContent("Começando…"));
    expect(screen.getByTestId("importar-e-seguir")).toBeDisabled();
    falhar(new Error("sem permissão"));
    expect(await screen.findByTestId("dados-erro")).toBeInTheDocument();
    expect(screen.getByTestId("importar-e-seguir")).toHaveTextContent("Importar e seguir");
    expect(screen.getByTestId("importar-e-seguir")).toBeEnabled();
  });

  it("Desconectar volta para a lista de provedores", async () => {
    estado.conexoes = [conexao("hubspot")];
    desconectar.mockImplementation(async () => { estado.conexoes = []; });
    const { refazer } = montar({ modo: "onboarding" });
    fireEvent.click(screen.getByTestId("crm-disconnect-hubspot"));
    await waitFor(() => expect(desconectar).toHaveBeenCalledWith("cx-hubspot"));
    refazer({});
    expect(screen.getByTestId("crm-provider-hubspot")).toBeInTheDocument();
  });
});

describe("ImportadorCrm com as peças do kit", () => {
  it("o formulário de conectar usa os campos do kit: a chave com Mostrar e o subdomínio com o rótulo", () => {
    montar({ modo: "configuracoes", estado: PARADA });
    fireEvent.click(screen.getByTestId("crm-open-pipedrive"));
    const token = screen.getByTestId("crm-token-pipedrive");
    expect(token).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar chave" }));
    expect(token).toHaveAttribute("type", "text");
    expect(screen.getByTestId("crm-domain-pipedrive")).toHaveAccessibleName();
    expect(screen.getByTestId("crm-domain-pipedrive").id).toBe("crm-domain-pipedrive");
  });

  it("cada CRM é um cartão com o título da seção nas Configurações e um bloco canvas no onboarding", () => {
    const { unmount } = montar({ modo: "configuracoes", estado: PARADA });
    const hubspot = screen.getByTestId("crm-provider-hubspot");
    expect(hubspot).toHaveAttribute("data-tom", "branco");
    expect(within(hubspot).getByRole("heading", { level: 2, name: "HubSpot" })).toBeInTheDocument();
    unmount();
    montar({ modo: "onboarding" });
    const noOnboarding = screen.getByTestId("crm-provider-hubspot");
    expect(noOnboarding).toHaveAttribute("data-tom", "canvas");
    expect(within(noOnboarding).getByRole("heading", { level: 3, name: "HubSpot" })).toBeInTheDocument();
  });

  it("o de/para das etapas: cada escolha leva no rótulo a etapa de lá e, com mais de um funil, o funil embaixo", () => {
    estado.conexoes = [conexao("hubspot")];
    montar({ modo: "configuracoes", estado: PARADA });
    const grupo = screen.getByRole("group", { name: textoDoDeParaDoCrm(2) });
    const proposta = within(grupo).getByLabelText("Proposta");
    expect(proposta).toBe(screen.getByTestId("crm-stage-b"));
    expect(proposta).not.toHaveAttribute("aria-label");
    expect(proposta).toHaveClass(classesCampo.gatilho);
    expect(grupo).toHaveTextContent("Funil Parcerias");
  });

  it("o funil embaixo da etapa descreve a escolha: o gatilho aponta a dica (aria-describedby)", () => {
    estado.conexoes = [conexao("hubspot")];
    montar({ modo: "configuracoes", estado: PARADA });
    const contato = screen.getByTestId("crm-stage-c");
    expect(contato).toHaveAttribute("aria-describedby", "crm-etapa-hubspot-p2-c-dica");
    expect(contato).toHaveAccessibleDescription("Funil Parcerias");
    expect(screen.getByTestId("crm-stage-a")).toHaveAccessibleDescription("Funil Vendas");
  });

  it("com um funil só lá, a etapa não tem dica nem descrição", () => {
    estado.conexoes = [conexao("hubspot", { ...ESTRUTURA, pipelines: [ESTRUTURA.pipelines[0]] })];
    montar({ modo: "configuracoes", estado: PARADA });
    expect(screen.getByTestId("crm-stage-a")).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByText("Funil Vendas")).toBeNull();
  });

  it("Desconectar nas Configurações pede confirmação: Voltar não desconecta; confirmar desconecta", async () => {
    estado.conexoes = [conexao("hubspot")];
    desconectar.mockResolvedValue(undefined);
    montar({ modo: "configuracoes", estado: PARADA });
    fireEvent.click(screen.getByTestId("crm-disconnect-hubspot"));
    const pergunta = await screen.findByRole("alertdialog", { name: "Desconectar o HubSpot?" });
    expect(pergunta).toHaveTextContent("A chave de acesso sai daqui e a sincronização para.");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(desconectar).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("crm-disconnect-hubspot"));
    fireEvent.click(await screen.findByTestId("crm-disconnect-hubspot-confirmar-sim"));
    await waitFor(() => expect(desconectar).toHaveBeenCalledWith("cx-hubspot"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("conectar nas Configurações não solta aviso de sucesso: o cartão vira o da conexão; o erro avisa", async () => {
    conectar.mockResolvedValue({ connection: conexao("pipedrive") });
    montar({ modo: "configuracoes", estado: PARADA });
    fireEvent.click(screen.getByTestId("crm-open-pipedrive"));
    fireEvent.change(screen.getByTestId("crm-token-pipedrive"), { target: { value: "tok" } });
    fireEvent.click(screen.getByTestId("crm-connect-pipedrive"));
    await waitFor(() => expect(conectar).toHaveBeenCalledWith({ provider: "pipedrive", token: "tok", domain: undefined }));
    await waitFor(() => expect(screen.queryByTestId("crm-token-pipedrive")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();

    conectar.mockRejectedValue(new Error("token inválido"));
    fireEvent.click(screen.getByTestId("crm-open-pipedrive"));
    fireEvent.change(screen.getByTestId("crm-token-pipedrive"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("crm-connect-pipedrive"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("token inválido"));
  });

  it("Desconectar que falha avisa e deixa a pergunta aberta", async () => {
    estado.conexoes = [conexao("hubspot")];
    desconectar.mockRejectedValue(new Error("sem rede"));
    montar({ modo: "configuracoes", estado: PARADA });
    fireEvent.click(screen.getByTestId("crm-disconnect-hubspot"));
    fireEvent.click(await screen.findByTestId("crm-disconnect-hubspot-confirmar-sim"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("sem rede"));
    expect(screen.getByRole("alertdialog", { name: "Desconectar o HubSpot?" })).toBeInTheDocument();
  });
});

describe("ImportadorCrm, o cartão “Outros”", () => {
  function Endereco() {
    return <p data-testid="endereco">{useLocation().pathname}</p>;
  }
  function montarComRotas(modo: PropsImportadorCrm["modo"]) {
    render(
      <MemoryRouter initialEntries={["/aqui"]}>
        <Routes>
          <Route path="/aqui" element={<ImportadorCrm modo={modo} onConfirmar={vi.fn()} estado={PARADA} onVoltar={vi.fn()} />} />
          <Route path="/integracoes/conectar" element={<Endereco />} />
        </Routes>
      </MemoryRouter>,
    );
  }
  const cartoes = () => within(screen.getByTestId("crm-connect")).getAllByTestId(/^crm-provider-/).map((el) => el.dataset.testid);

  it.each(["onboarding", "configuracoes"] as const)("é o primeiro cartão, antes do HubSpot (%s)", (modo) => {
    montar({ modo, estado: PARADA });
    expect(cartoes()[0]).toBe("crm-provider-outros");
    expect(cartoes()[1]).toBe("crm-provider-hubspot");
    const outros = screen.getByTestId("crm-provider-outros");
    expect(outros).toHaveTextContent(TITULO_OUTROS);
    expect(outros).toHaveTextContent(TEXTO_OUTROS);
    expect(within(outros).getByTestId("crm-open-outros")).toHaveTextContent("Conectar");
  });

  it("no onboarding, marca a ida e abre a conversa", () => {
    montarComRotas("onboarding");
    fireEvent.click(screen.getByTestId("crm-open-outros"));
    expect(screen.getByTestId("endereco")).toHaveTextContent("/integracoes/conectar");
    expect(conexaoVeioDosPrimeirosPassos("org-1")).toBe(true);
  });

  it("em Configurações, abre a conversa sem marcar e apaga uma ida antiga", () => {
    abrirConexaoPelosPrimeirosPassos("org-1");
    montarComRotas("configuracoes");
    fireEvent.click(screen.getByTestId("crm-open-outros"));
    expect(screen.getByTestId("endereco")).toHaveTextContent("/integracoes/conectar");
    expect(conexaoVeioDosPrimeirosPassos("org-1")).toBe(false);
  });

  it.each(["onboarding", "configuracoes"] as const)("sem a tabela dos sistemas, o cartão não aparece (%s)", (modo) => {
    sistemas.semTabela = true;
    montar({ modo, estado: PARADA });
    expect(screen.queryByTestId("crm-provider-outros")).not.toBeInTheDocument();
    expect(screen.getByTestId("crm-provider-hubspot")).toBeInTheDocument();
  });

  it("no onboarding com uma conexão ativa, nem a lista nem o cartão aparecem", () => {
    estado.conexoes = [conexao("hubspot")];
    montar({ modo: "onboarding", estado: PARADA });
    expect(screen.getByTestId("crm-connection-hubspot")).toBeInTheDocument();
    expect(screen.queryByTestId("crm-provider-outros")).not.toBeInTheDocument();
  });
});
