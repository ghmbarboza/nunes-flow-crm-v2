import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ImportSettings from "./ImportSettings";
import { dataCurta, quandoComHora } from "@/lib/format";
import type { EstadoDaImportacao } from "@/lib/importacaoTipos";

const { motor, demo, ordem, desfazer } = vi.hoisted(() => {
  const ordem: string[] = [];
  return {
    ordem,
    motor: {
      estado: { fase: "parada" } as EstadoDaImportacao,
      iniciar: vi.fn((): boolean => { ordem.push("iniciar"); return true; }),
      limpar: vi.fn(),
      rodandoAqui: new Set<string>() as ReadonlySet<string>,
    },
    demo: { tem: false as boolean | undefined, limpar: vi.fn(async () => { ordem.push("limpar-demo"); }), refetch: vi.fn() },
    desfazer: vi.fn(),
  };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const { downloadCsv } = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock("@/lib/csv", async (original) => ({ ...(await original<typeof import("@/lib/csv")>()), downloadCsv }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({ useImportacaoEmSegundoPlano: () => motor }));
vi.mock("@/hooks/useDemoData", () => ({
  useDemoStatus: () => ({ data: demo.tem, refetch: demo.refetch }),
  useClearDemo: () => ({ mutateAsync: demo.limpar, isPending: false }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "eu" } }) }));
// O importador de conversas tem os testes dele; aqui só importa onde ele aparece.
vi.mock("@/components/settings/ImportHistorySettings", () => ({ default: () => <div data-testid="conversas-importador" /> }));
// O importador de CRM tem os testes dele (ImportadorCrm.test.tsx); aqui só a opção que o abre.
vi.mock("@/components/settings/CrmConnectPanel", () => ({ default: () => <div data-testid="crm-painel" /> }));
const ETAPAS = { data: [] };
vi.mock("@/hooks/useDeals", () => ({ useStages: () => ETAPAS }));
vi.mock("@/lib/importacaoFunil", () => ({ funilDaPlanilha: vi.fn(), funilDoCrm: vi.fn(), MAX_ETAPAS_DO_FUNIL: 12 }));

const AGORA = new Date().toISOString();
const HA_3_HORAS = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
const linha = (id: string, status: string, created_by: string, created_at = AGORA, extra: Record<string, unknown> = {}) => ({
  id, kind: "contacts", source: "csv", file_name: `${id}.csv`, connection_id: null, status, created_at, created_by, stats: {}, error_report: null, ...extra,
});
const IMPORTS = {
  data: [
    linha("a", "completed", "eu", AGORA, { stats: { total: 2, created: 2 }, error_report: "linha;erro" }),
    linha("b", "processing", "eu"), // roda nesta aba
    linha("c", "processing", "eu"), // minha, não roda aqui: a aba que rodava fechou
    linha("f", "processing", "outro"), // de outra pessoa, recente: pode estar rodando lá
    linha("g", "pending", "outro", HA_3_HORAS), // de outra pessoa, há mais de 2 h
    linha("d", "failed", "eu", AGORA, { error_report: "x" }),
    linha("e", "undone", "eu"),
  ] as ReturnType<typeof linha>[] | undefined,
  isLoading: false,
  error: null as Error | null,
  refetch: vi.fn(),
};
vi.mock("@/hooks/useImportacao", () => ({
  useImports: () => IMPORTS,
  useUndoImport: () => ({ mutateAsync: desfazer, isPending: false }),
}));

/** O motor terminou a planilha da importação `id`. */
const concluidaCom = (id: string): EstadoDaImportacao => ({
  fase: "concluida",
  resumo: {
    origem: { tipo: "planilha", arquivo: `${id}.csv` },
    porTipo: [{ kind: "contacts", importId: id, total: 2, criados: 2, atualizados: 0, erros: 0 }],
    errosPorLinha: [],
  },
});

const CSV = ["Nome;E-mail", "Ana;ana@x.com", "Bia;bia@x.com"].join("\n");

function tela() {
  return <MemoryRouter initialEntries={["/settings/importacao"]}><ImportSettings /></MemoryRouter>;
}

function montar(url = "/settings/importacao") {
  return render(<MemoryRouter initialEntries={[url]}><ImportSettings /></MemoryRouter>);
}

async function ateImportar() {
  const f = new File([CSV], "contatos.csv", { type: "text/csv" });
  Object.defineProperty(f, "text", { value: () => Promise.resolve(CSV) });
  fireEvent.change(screen.getByTestId("import-file"), { target: { files: [f] } });
  // As colunas vêm reconhecidas e marcadas: o botão de importar já está na tela.
  await screen.findByTestId("import-run");
}

/** As opções são o Segmentado do kit: o clique escolhe. */
function irPara(rotulo: string) {
  const opcao = screen.getAllByTestId("import-section").find((t) => t.textContent === rotulo)!;
  fireEvent.click(opcao);
}

/** O "..." da linha abre o menu (o Radix abre pelo teclado no jsdom). */
function abrirMenu(id: string) {
  fireEvent.keyDown(within(screen.getByTestId(`import-${id}`)).getByTestId("import-acoes"), { key: "Enter" });
}

/** Desfazer pelo menu da linha e confirmar na pergunta. */
async function desfazerPeloMenu(id: string) {
  abrirMenu(id);
  fireEvent.click(await screen.findByTestId("import-undo"));
  fireEvent.click(await screen.findByTestId("import-desfazer-confirmar-sim"));
}

function Endereco() {
  const { search } = useLocation();
  return <p data-testid="endereco">{search}</p>;
}

beforeEach(() => {
  vi.clearAllMocks();
  ordem.length = 0;
  motor.estado = { fase: "parada" };
  motor.rodandoAqui = new Set();
  motor.iniciar.mockImplementation(() => { ordem.push("iniciar"); return true; });
  demo.tem = false;
  demo.refetch.mockImplementation(async () => ({ data: demo.tem, error: null }));
  demo.limpar.mockImplementation(async () => { ordem.push("limpar-demo"); });
});

describe("Configurações › Importação: as opções", () => {
  it("as quatro opções no seletor à vista, com os nomes novos e o testid de hoje em cada uma", () => {
    render(tela());
    expect(screen.getByRole("radiogroup", { name: "Parte da importação" })).toBeInTheDocument();
    const opcoes = screen.getAllByTestId("import-section");
    expect(opcoes.map((t) => t.textContent)).toEqual(["Planilha", "Outro CRM", "Conversas", "Histórico"]);
    expect(opcoes.map((t) => t.getAttribute("role"))).toEqual(["radio", "radio", "radio", "radio"]);
    // Sem ?secao=, a Planilha.
    expect(opcoes[0]).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it.each([
    ["arquivo", "Planilha"],
    ["crm", "Outro CRM"],
    ["conversas", "Conversas"],
    ["historico", "Histórico"],
  ])("?secao=%s abre em %s, e escolher outra opção grava o ?secao= dela", async (valor, rotulo) => {
    render(
      <MemoryRouter initialEntries={[`/settings/importacao?secao=${valor}&x=1`]}>
        <ImportSettings />
        <Endereco />
      </MemoryRouter>,
    );
    expect(screen.getAllByTestId("import-section").find((t) => t.textContent === rotulo)).toHaveAttribute("aria-checked", "true");
    const outra = valor === "historico" ? "Planilha" : "Histórico";
    irPara(outra);
    await waitFor(() => expect(screen.getByTestId("endereco")).toHaveTextContent(`secao=${outra === "Planilha" ? "arquivo" : "historico"}`));
    // O resto do endereço fica.
    expect(screen.getByTestId("endereco")).toHaveTextContent("x=1");
  });

  it("as conversas de outro atendimento ficam aqui, na opção Conversas (vieram de Integrações)", () => {
    render(tela());
    const rotulos = screen.getAllByTestId("import-section").map((t) => t.textContent);
    expect(rotulos).toContain("Conversas");
    expect(screen.queryByTestId("conversas-importador")).not.toBeInTheDocument();
    irPara("Conversas");
    expect(screen.getByTestId("conversas-importador")).toBeInTheDocument();
  });

  it("?secao=conversas abre direto nas conversas (o link antigo de Integrações chega assim)", () => {
    render(<MemoryRouter initialEntries={["/settings/importacao?secao=conversas"]}><ImportSettings /></MemoryRouter>);
    expect(screen.getByTestId("conversas-importador")).toBeInTheDocument();
  });
});

describe("Configurações › Importação pelo motor", () => {
  it("mostra o andamento no topo só enquanto o motor roda", () => {
    const { unmount } = montar();
    expect(screen.queryByTestId("import-andamento")).toBeNull();
    unmount();
    motor.estado = { fase: "rodando", origem: { tipo: "planilha", arquivo: "x.csv" }, feitas: 340, total: 1200, importIds: [] };
    montar();
    expect(screen.getByTestId("import-andamento")).toHaveTextContent("Importando 340 de 1.200");
  });

  it("Importar limpa os dados de exemplo antes e entrega o plano ao motor", async () => {
    demo.tem = true;
    montar();
    await ateImportar();
    expect(screen.getByTestId("dados-aviso-demo")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("import-run"));
    await waitFor(() => expect(motor.iniciar).toHaveBeenCalledTimes(1));
    expect(ordem).toEqual(["limpar-demo", "iniciar"]);
    expect(motor.iniciar.mock.calls[0]).toEqual([expect.objectContaining({ tipo: "planilha", kind: "contacts", fileName: "contatos.csv", funil: null })]);
  });

  it("sem dados de exemplo não limpa nada", async () => {
    montar();
    await ateImportar();
    expect(screen.queryByTestId("dados-aviso-demo")).toBeNull();
    fireEvent.click(screen.getByTestId("import-run"));
    await waitFor(() => expect(motor.iniciar).toHaveBeenCalled());
    expect(demo.limpar).not.toHaveBeenCalled();
  });

  it("falha ao limpar o exemplo não começa a importação e aparece na tela", async () => {
    demo.tem = true;
    demo.limpar.mockRejectedValue(new Error("a operação de demonstração falhou"));
    montar();
    await ateImportar();
    fireEvent.click(screen.getByTestId("import-run"));
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent("Não deu para começar a importação: a operação de demonstração falhou. Tente de novo.");
    expect(motor.iniciar).not.toHaveBeenCalled();
  });

  it("motor ocupado recusa o plano e o aviso aparece na tela", async () => {
    motor.iniciar.mockReturnValue(false);
    montar();
    await ateImportar();
    fireEvent.click(screen.getByTestId("import-run"));
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent("Já tem uma importação rodando. Espere ela terminar para começar outra.");
    expect(screen.getByTestId("import-run")).toBeEnabled();
  });

  it("trocar de sub-aba no meio não perde o resultado da planilha", async () => {
    const { rerender } = render(tela());
    await ateImportar();
    fireEvent.click(screen.getByTestId("import-run"));
    await waitFor(() => expect(motor.iniciar).toHaveBeenCalled());

    motor.estado = { fase: "rodando", origem: { tipo: "planilha", arquivo: "contatos.csv" }, feitas: 1, total: 2, importIds: ["imp-1"] };
    irPara("Histórico");
    expect(screen.getByTestId("import-history")).toBeInTheDocument();
    // A Planilha segue montada, só escondida.
    expect(screen.getByTestId("import-planilha")).not.toBeVisible();

    motor.estado = {
      fase: "concluida",
      resumo: {
        origem: { tipo: "planilha", arquivo: "contatos.csv" },
        porTipo: [{ kind: "contacts", importId: "imp-1", total: 2, criados: 2, atualizados: 0, erros: 0 }],
        errosPorLinha: [],
      },
    };
    rerender(tela());
    irPara("Planilha");
    expect(await screen.findByTestId("import-result")).toHaveTextContent("2 criados, 0 atualizados, 0 com erro.");
  });

  it("Histórico: o rótulo vem da situação de verdade (o que roda aqui, o meu que parou, o de outra pessoa), e Desfazer e Erros só na concluída", async () => {
    motor.rodandoAqui = new Set(["b"]);
    montar("/settings/importacao?secao=historico");
    const item = (id: string) => screen.getByTestId(`import-${id}`);
    expect(item("a")).toHaveTextContent("Concluída");
    expect(item("b")).toHaveTextContent("Em andamento");
    expect(item("c")).toHaveTextContent("Parou no meio");
    expect(item("f")).toHaveTextContent("Em andamento");
    expect(item("g")).toHaveTextContent("Parou no meio");
    expect(item("d")).toHaveTextContent("Falhou");
    expect(item("e")).toHaveTextContent("Desfeita");
    // O menu da linha só na concluída: as outras não têm o que baixar nem desfazer.
    expect(screen.getAllByTestId("import-acoes")).toHaveLength(1);
    expect(within(item("d")).queryByTestId("import-acoes")).toBeNull();
    abrirMenu("a");
    expect(await screen.findByTestId("import-undo")).toHaveTextContent("Desfazer");
    expect(screen.getByTestId("import-erros")).toHaveTextContent("Baixar os erros");
  });

  it("Histórico: a tabela diz o que entrou, de onde, quando e a situação", () => {
    montar("/settings/importacao?secao=historico");
    const tabela = screen.getByRole("table", { name: "Importações feitas" });
    expect(within(tabela).getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["O que entrou", "De onde", "Quando", "Situação", "Ações"]);
    const a = screen.getByTestId("import-a");
    expect(a).toHaveTextContent("Contatos");
    expect(a).toHaveTextContent("2 linhas: 2 criados, 0 atualizados, 0 erros");
    expect(a).toHaveTextContent("CSV genérico (planilha)");
    expect(a).toHaveTextContent("a.csv");
  });

  it("Histórico sem arquivo nem conexão mostra só a origem (nada de \"Sem nome\"), e o menu da linha se chama por ela", () => {
    const antes = IMPORTS.data;
    IMPORTS.data = [linha("h", "completed", "eu", AGORA, { source: "hubspot", file_name: null })];
    try {
      montar("/settings/importacao?secao=historico");
      const h = screen.getByTestId("import-h");
      expect(h).toHaveTextContent("HubSpot");
      expect(h).not.toHaveTextContent("Sem nome");
      expect(within(h).getByTestId("import-acoes")).toHaveAccessibleName("Ações da importação de contatos, HubSpot");
    } finally {
      IMPORTS.data = antes;
    }
  });

  it("Histórico: o menu da linha com arquivo se chama pelo arquivo", () => {
    montar("/settings/importacao?secao=historico");
    expect(within(screen.getByTestId("import-a")).getByTestId("import-acoes")).toHaveAccessibleName("Ações da importação de contatos, a.csv");
  });

  it("Histórico no computador: a coluna Quando tem o dia e a hora de Brasília", () => {
    const antes = IMPORTS.data;
    // 2h15 em UTC é 23h15 da véspera em Brasília.
    const QUANDO = "2026-10-31T02:15:00Z";
    IMPORTS.data = [linha("q", "completed", "eu", QUANDO)];
    try {
      montar("/settings/importacao?secao=historico");
      const celula = within(screen.getByTestId("import-q")).getAllByRole("cell")[2];
      expect(celula).toHaveTextContent(quandoComHora(QUANDO));
      expect(celula.textContent).toMatch(/^30 de out\..*, 23:15$/);
    } finally {
      IMPORTS.data = antes;
    }
  });

  it("Histórico no celular: a situação e o dia curto (de Brasília) vêm antes do arquivo, que é o que pode cortar", () => {
    const original = window.matchMedia;
    window.matchMedia = ((consulta: string) => ({
      matches: consulta === "(max-width: 899px)", media: consulta, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    const antes = IMPORTS.data;
    const QUANDO = "2026-10-31T02:15:00Z";
    IMPORTS.data = [linha("a", "completed", "eu", QUANDO)];
    try {
      montar("/settings/importacao?secao=historico");
      expect(dataCurta(QUANDO)).toMatch(/^30 de out\./);
      expect(screen.getByTestId("import-a")).toHaveTextContent(`Concluída · ${dataCurta(QUANDO)} · a.csv`);
    } finally {
      window.matchMedia = original;
      IMPORTS.data = antes;
    }
  });

  it("Histórico que não carrega: o erro com Tentar de novo, no estado de erro do kit, e não o vazio", () => {
    const antes = IMPORTS.data;
    IMPORTS.data = undefined;
    IMPORTS.error = new Error("Sem rede");
    try {
      montar("/settings/importacao?secao=historico");
      const erro = screen.getByTestId("error-state");
      expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as importações");
      expect(erro).toHaveTextContent("Sem rede");
      expect(screen.queryByText("Nenhuma importação ainda")).toBeNull();
      // O cartão antigo (via-card) saiu.
      expect(erro.querySelector(".via-card")).toBeNull();
      fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
      expect(IMPORTS.refetch).toHaveBeenCalledTimes(1);
    } finally {
      IMPORTS.data = antes;
      IMPORTS.error = null;
    }
  });

  it("Erros baixa o CSV dos erros da importação, como hoje", async () => {
    montar("/settings/importacao?secao=historico");
    abrirMenu("a");
    fireEvent.click(await screen.findByTestId("import-erros"));
    // O nome de hoje: "erros-" + o nome do arquivo + ".csv".
    expect(downloadCsv).toHaveBeenCalledWith("erros-a.csv.csv", "linha;erro");
  });

  it("Desfazer pede confirmação antes de apagar: Voltar não desfaz nada", async () => {
    desfazer.mockResolvedValue({ contacts: 2 });
    montar("/settings/importacao?secao=historico");
    abrirMenu("a");
    fireEvent.click(await screen.findByTestId("import-undo"));
    const pergunta = await screen.findByRole("alertdialog", { name: "Desfazer esta importação?" });
    expect(pergunta).toHaveTextContent("Os contatos, as empresas, os negócios e as atividades que ela trouxe saem do CRM.");
    expect(desfazer).not.toHaveBeenCalled();
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(desfazer).not.toHaveBeenCalled();

    await desfazerPeloMenu("a");
    await waitFor(() => expect(desfazer).toHaveBeenCalledWith("a"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const { toast } = await import("sonner");
    expect(toast.success).toHaveBeenCalledWith("Desfeito: 2 contatos, 0 empresas, 0 negócios, 0 atividades apagados.");
  });

  it("Desfazer que falha avisa e deixa a pergunta aberta para tentar de novo", async () => {
    desfazer.mockRejectedValue(new Error("sem rede"));
    montar("/settings/importacao?secao=historico");
    await desfazerPeloMenu("a");
    await waitFor(() => expect(desfazer).toHaveBeenCalledTimes(1));
    const { toast } = await import("sonner");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("sem rede"));
    expect(screen.getByRole("alertdialog", { name: "Desfazer esta importação?" })).toBeInTheDocument();
  });

  it("desfazer a importação que o motor desta aba guarda como resultado limpa o motor", async () => {
    desfazer.mockResolvedValue({ contacts: 2 });
    motor.estado = concluidaCom("a");
    montar("/settings/importacao?secao=historico");
    await desfazerPeloMenu("a");
    await waitFor(() => expect(desfazer).toHaveBeenCalledWith("a"));
    await waitFor(() => expect(motor.limpar).toHaveBeenCalledTimes(1));
  });

  it("desfazer outra importação (ou falhar ao desfazer) não mexe no motor", async () => {
    motor.estado = concluidaCom("z");
    desfazer.mockResolvedValue({ contacts: 2 });
    const { unmount } = montar("/settings/importacao?secao=historico");
    await desfazerPeloMenu("a");
    await waitFor(() => expect(desfazer).toHaveBeenCalledWith("a"));
    unmount();

    motor.estado = concluidaCom("a");
    desfazer.mockRejectedValue(new Error("sem rede"));
    montar("/settings/importacao?secao=historico");
    await desfazerPeloMenu("a");
    await waitFor(() => expect(desfazer).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(motor.limpar).not.toHaveBeenCalled();
  });

  it("Histórico: Desfazer desligado enquanto o motor roda", async () => {
    motor.estado = { fase: "rodando", origem: { tipo: "planilha", arquivo: "x.csv" }, feitas: 1, total: 2, importIds: ["b"] };
    motor.rodandoAqui = new Set(["b"]);
    const { unmount } = montar("/settings/importacao?secao=historico");
    abrirMenu("a");
    const desligado = await screen.findByTestId("import-undo");
    expect(desligado).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(desligado);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    unmount();
    motor.estado = { fase: "parada" };
    montar("/settings/importacao?secao=historico");
    abrirMenu("a");
    expect(await screen.findByTestId("import-undo")).not.toHaveAttribute("aria-disabled");
  });
});
