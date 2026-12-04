import { StrictMode, useState, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TelaDados } from "./TelaDados";
import { GUARDA_DA_CHEGADA_MS } from "@/components/setup/chegada";
import { textoDoErroAoComecar } from "@/components/importacao/textos";
import { abrirConexaoPelosPrimeirosPassos, voltarAosPrimeirosPassos } from "@/lib/voltaDaConexao";
import type { EstadoDaImportacao, PlanoDaPlanilha, PlanoDeImportacao, PlanoDoCrm } from "@/lib/importacaoTipos";

const { ordem, banco, motor, demo, setup, imports, toast, voo, planos } = vi.hoisted(() => {
  const ordem: string[] = [];
  return {
    ordem,
    banco: { negocios: 0, reais: 0, erro: null as null | { message: string } },
    motor: {
      estado: { fase: "parada" } as EstadoDaImportacao,
      iniciar: vi.fn((): boolean => true),
    },
    demo: { data: false as boolean | undefined, limpar: vi.fn(async () => {}) },
    setup: {
      progresso: { completed_steps: [] as string[], current_step: "dados" },
      aplicar: vi.fn(async (_: unknown) => {}),
      salvar: vi.fn(async (_: unknown) => {}),
      pular: vi.fn(async (_: unknown) => {}),
    },
    imports: { data: [] as unknown[] | undefined, isLoading: false },
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    voo: { ativo: false, pousar: vi.fn(), voar: vi.fn(() => Promise.resolve()), mudarEstado: vi.fn(), legenda: vi.fn(), soltar: vi.fn() },
    /** O plano que cada importador falso entrega em "Importar e seguir". */
    planos: { planilha: null as unknown, crm: null as unknown },
  };
});

vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      let soReais = false;
      const b = {
        select: () => b,
        eq: (coluna: string) => {
          if (coluna === "is_demo") soReais = true;
          return b;
        },
        then: (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => {
          if (!soReais) ordem.push("contar-negocios");
          return Promise.resolve({ count: soReais ? banco.reais : banco.negocios, error: soReais ? null : banco.erro }).then(ok, falha);
        },
      };
      return b;
    },
  },
}));
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({
  useImportacaoEmSegundoPlano: () => ({ estado: motor.estado, iniciar: motor.iniciar, limpar: vi.fn(), rodandoAqui: new Set() }),
}));
vi.mock("@/hooks/useDemoData", () => ({
  useDemoStatus: () => ({ data: demo.data, refetch: vi.fn(async () => ({ data: demo.data, error: null })) }),
  useClearDemo: () => ({ mutateAsync: demo.limpar, isPending: false }),
}));
vi.mock("@/hooks/useImportacao", () => ({ useImports: () => imports }));
vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useSetupProgress: () => ({ data: setup.progresso, isLoading: false }),
  useOrganization: () => ({ data: { business_sector: "servicos" } }),
  useApplyPipeline: () => ({ mutateAsync: setup.aplicar, isPending: false }),
  useSaveSetupStep: () => ({ mutateAsync: setup.salvar, isPending: false }),
  useSkipSetupStep: () => ({ mutateAsync: setup.pular, isPending: false }),
}));
vi.mock("@/components/via/simbolo/VooSimbolo", async (original) => ({
  ...(await original<typeof import("@/components/via/simbolo/VooSimbolo")>()),
  useVooSimbolo: () => voo,
}));

/**
 * Os importadores de verdade têm testes próprios (F3). Aqui, um falso que
 * mostra as props, entrega o plano e mostra o erro como eles mostram.
 */
function ImportadorFalso(p: {
  tipo: "planilha" | "crm";
  modo: string;
  funilLivre?: boolean;
  avisoDemo?: boolean;
  onConfirmar: (plano: PlanoDeImportacao) => Promise<void> | void;
  onVoltar?: () => void;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const confirmar = async () => {
    setErro(null);
    try {
      await p.onConfirmar((p.tipo === "planilha" ? planos.planilha : planos.crm) as PlanoDeImportacao);
    } catch (e) {
      setErro(textoDoErroAoComecar(e));
    }
  };
  return (
    <div data-testid={`importador-${p.tipo}`} data-modo={p.modo} data-funil-livre={String(p.funilLivre)} data-aviso-demo={String(p.avisoDemo)}>
      {erro && <p data-testid="dados-erro">{erro}</p>}
      <button onClick={p.onVoltar} data-testid="dados-voltar">Voltar</button>
      <button onClick={() => void confirmar()} data-testid="importar-e-seguir">Importar e seguir</button>
    </div>
  );
}
vi.mock("@/components/importacao/ImportadorPlanilha", () => ({
  ImportadorPlanilha: (p: Parameters<typeof ImportadorFalso>[0]) => <ImportadorFalso {...p} tipo="planilha" />,
}));
vi.mock("@/components/importacao/ImportadorCrm", () => ({
  ImportadorCrm: (p: Parameters<typeof ImportadorFalso>[0]) => <ImportadorFalso {...p} tipo="crm" />,
}));

const PLANILHA_DE_NEGOCIOS: PlanoDaPlanilha = {
  tipo: "planilha", kind: "deals", source: "csv", fileName: "negocios.csv", headers: ["titulo", "etapa"], rows: [["A", "Contato"]],
  lineNumbers: [2], mapping: { 0: "title", 1: "stage" }, stages: {}, funil: ["Contato", "Proposta", "Fechamento"],
};
const CRM: PlanoDoCrm = {
  tipo: "crm", connectionId: "cx", provedor: "pipedrive", nome: "Pipedrive", kinds: ["companies", "contacts", "deals"], stageMap: {},
  funil: ["Lead", "Reunião"], totalEsperado: 300,
};

function montar(onPronto = vi.fn(), estrito = false, guardarChegada?: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const envolver = ({ children }: { children: ReactNode }) =>
    estrito ? <StrictMode><QueryClientProvider client={qc}>{children}</QueryClientProvider></StrictMode> : <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { onPronto, ...render(<TelaDados onPronto={onPronto} guardarChegada={guardarChegada} />, { wrapper: envolver }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  ordem.length = 0;
  banco.negocios = 0;
  banco.reais = 0;
  banco.erro = null;
  motor.estado = { fase: "parada" };
  motor.iniciar.mockImplementation(() => {
    ordem.push("iniciar");
    return true;
  });
  demo.data = false;
  demo.limpar.mockImplementation(async () => {
    ordem.push("limpar-demo");
  });
  setup.progresso = { completed_steps: [], current_step: "dados" };
  setup.aplicar.mockImplementation(async () => {
    ordem.push("aplicar-funil");
  });
  setup.salvar.mockImplementation(async () => {
    ordem.push("salvar-etapa");
  });
  setup.pular.mockImplementation(async () => {
    ordem.push("pular-etapa");
  });
  imports.data = [];
  imports.isLoading = false;
  voo.ativo = false;
  planos.planilha = PLANILHA_DE_NEGOCIOS;
  planos.crm = CRM;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("TelaDados, a escolha", () => {
  it("mostra o selo, a pergunta e os dois cartões com os textos da spec", () => {
    montar();
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-identidade", "via");
    expect(screen.getByText("Seus dados")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Você já tem clientes em outro lugar?");
    const trazer = screen.getByTestId("dados-trazer");
    expect(trazer).toHaveTextContent("Trazer meus dados");
    expect(trazer).toHaveTextContent("De uma planilha ou de outro CRM. Eles entram enquanto você segue.");
    const zero = screen.getByTestId("dados-zero");
    expect(zero).toHaveTextContent("Começar do zero");
    expect(zero).toHaveTextContent("Um CRM limpo, pronto para os primeiros clientes.");
    expect(screen.queryByTestId("dados-ja-importou")).not.toBeInTheDocument();
  });

  it("“Começar do zero” pula a etapa dados e segue, tirando a marca do funil de uma importação que não vale mais", async () => {
    const { onPronto } = montar();
    fireEvent.click(screen.getByTestId("dados-zero"));
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(setup.pular).toHaveBeenCalledWith({ step: "dados", limparMarcasDoFunil: true });
    expect(ordem).toEqual(["pular-etapa"]);
  });

  it("revista pelo “Voltar” com a etapa concluída: “Começar do zero” segue sem virar a etapa em pulada", async () => {
    setup.progresso = { completed_steps: ["dados"], current_step: "ia" };
    const { onPronto } = montar();
    fireEvent.click(screen.getByTestId("dados-zero"));
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(setup.pular).not.toHaveBeenCalled();
  });

  it("vinda do “Seu CRM” por um clique: no primeiro segundo, a segunda batida não cai em “Começar do zero” nem em “Trazer meus dados”", async () => {
    vi.useFakeTimers();
    try {
      const { onPronto } = montar(vi.fn(), false, true);
      act(() => {
        vi.advanceTimersByTime(GUARDA_DA_CHEGADA_MS - 1);
      });
      fireEvent.click(screen.getByTestId("dados-zero"));
      fireEvent.click(screen.getByTestId("dados-trazer"));
      expect(setup.pular).not.toHaveBeenCalled();
      expect(onPronto).not.toHaveBeenCalled();
      expect(screen.queryByTestId("dados-aba-planilha")).not.toBeInTheDocument();
      // Os cartões não mudam de cara: o leitor de tela não os diz indisponíveis.
      expect(screen.getByTestId("dados-zero")).not.toBeDisabled();

      act(() => {
        vi.advanceTimersByTime(1);
      });
      fireEvent.click(screen.getByTestId("dados-zero"));
      expect(setup.pular).toHaveBeenCalledWith({ step: "dados", limparMarcasDoFunil: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it("“Começar do zero” sem conseguir ler o histórico não mexe na marca do funil", async () => {
    imports.data = undefined;
    const { onPronto } = montar();
    fireEvent.click(screen.getByTestId("dados-zero"));
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(setup.pular).toHaveBeenCalledWith({ step: "dados", limparMarcasDoFunil: false });
  });

  it("“Trazer meus dados” não abre enquanto “Começar do zero” grava", async () => {
    let gravar!: () => void;
    setup.pular.mockImplementation(() => new Promise<void>((ok) => (gravar = ok)));
    const { onPronto } = montar();
    fireEvent.click(screen.getByTestId("dados-zero"));
    fireEvent.click(screen.getByTestId("dados-trazer"));
    expect(screen.queryByTestId("dados-aba-planilha")).not.toBeInTheDocument();
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-vista", "escolha");
    await act(async () => gravar());
    expect(onPronto).toHaveBeenCalledTimes(1);
  });

  it("“Começar do zero” que não grava avisa e fica", async () => {
    setup.pular.mockRejectedValue(new Error("sem rede"));
    const { onPronto } = montar();
    fireEvent.click(screen.getByTestId("dados-zero"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(onPronto).not.toHaveBeenCalled();
    expect(screen.getByTestId("dados-zero")).not.toHaveAttribute("aria-disabled");
  });

  it("chegando com o símbolo em voo, o cartão espera por ele; sem voo, entra direto", () => {
    voo.ativo = true;
    const { unmount } = montar();
    expect(screen.getByTestId("dados-cartao")).toHaveAttribute("data-chegada", "espera");
    unmount();
    voo.ativo = false;
    montar();
    expect(screen.getByTestId("dados-cartao")).not.toHaveAttribute("data-chegada");
  });
});

describe("TelaDados, o importador", () => {
  it("“Trazer meus dados” abre as abas Planilha e Outro CRM, em modo onboarding, com o foco no título", async () => {
    montar();
    fireEvent.click(screen.getByTestId("dados-trazer"));
    const planilha = screen.getByTestId("dados-aba-planilha");
    expect(planilha).toHaveTextContent("Planilha");
    expect(planilha).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("dados-aba-crm")).toHaveTextContent("Outro CRM");
    expect(screen.getByTestId("importador-planilha")).toHaveAttribute("data-modo", "onboarding");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));

    fireEvent.click(screen.getByTestId("dados-aba-crm"));
    expect(screen.getByTestId("dados-aba-crm")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("importador-crm")).toHaveAttribute("data-modo", "onboarding");
    expect(screen.queryByTestId("importador-planilha")).not.toBeInTheDocument();
  });

  it("as setas trocam de aba", () => {
    montar();
    fireEvent.click(screen.getByTestId("dados-trazer"));
    fireEvent.keyDown(screen.getByTestId("dados-aba-planilha"), { key: "ArrowRight" });
    expect(screen.getByTestId("dados-aba-crm")).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(screen.getByTestId("dados-aba-crm"));
  });

  it("“Voltar” volta para a escolha, com o foco no título", async () => {
    montar();
    fireEvent.click(screen.getByTestId("dados-trazer"));
    fireEvent.click(screen.getByTestId("dados-voltar"));
    expect(screen.getByTestId("dados-trazer")).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
  });

  it("funil livre sem negócios de verdade; com negócios, não; o aviso de exemplo segue o status", async () => {
    banco.reais = 0;
    demo.data = true;
    const { unmount } = montar();
    fireEvent.click(screen.getByTestId("dados-trazer"));
    await waitFor(() => expect(screen.getByTestId("importador-planilha")).toHaveAttribute("data-funil-livre", "true"));
    expect(screen.getByTestId("importador-planilha")).toHaveAttribute("data-aviso-demo", "true");
    unmount();
    banco.reais = 3;
    demo.data = false;
    montar();
    fireEvent.click(screen.getByTestId("dados-trazer"));
    await act(async () => {});
    expect(screen.getByTestId("importador-planilha")).toHaveAttribute("data-funil-livre", "false");
    expect(screen.getByTestId("importador-planilha")).toHaveAttribute("data-aviso-demo", "false");
  });
});

describe("TelaDados, “Importar e seguir”", () => {
  async function importarPela(aba: "planilha" | "crm", onPronto = vi.fn()) {
    montar(onPronto);
    fireEvent.click(screen.getByTestId("dados-trazer"));
    if (aba === "crm") fireEvent.click(screen.getByTestId("dados-aba-crm"));
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    return onPronto;
  }

  it("planilha com funil, sem negócios e com exemplo: limpa, conta, aplica, grava, inicia e segue, nessa ordem", async () => {
    demo.data = true;
    const onPronto = vi.fn(() => ordem.push("seguir"));
    await importarPela("planilha", onPronto);
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(ordem).toEqual(["limpar-demo", "contar-negocios", "aplicar-funil", "salvar-etapa", "iniciar", "seguir"]);
    expect(setup.aplicar).toHaveBeenCalledWith({
      stages: ["Contato", "Proposta", "Fechamento"],
      lossReasons: expect.any(Array),
    });
    expect(setup.salvar).toHaveBeenCalledWith({ step: "dados", marcas: ["funil:planilha"] });
    expect(motor.iniciar).toHaveBeenCalledWith(PLANILHA_DE_NEGOCIOS);
  });

  it("CRM com funil e sem negócios: a marca é a do provedor; sem exemplo, não limpa", async () => {
    const onPronto = await importarPela("crm");
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(demo.limpar).not.toHaveBeenCalled();
    expect(setup.aplicar).toHaveBeenCalledWith(expect.objectContaining({ stages: ["Lead", "Reunião"] }));
    expect(setup.salvar).toHaveBeenCalledWith({ step: "dados", marcas: ["funil:pipedrive"] });
    expect(motor.iniciar).toHaveBeenCalledWith(CRM);
  });

  it("com negócios na empresa e sem funil no plano, o funil fica: marca funil:mantido", async () => {
    banco.negocios = 4;
    planos.crm = { ...CRM, funil: null };
    const onPronto = await importarPela("crm");
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(setup.aplicar).not.toHaveBeenCalled();
    expect(setup.salvar).toHaveBeenCalledWith({ step: "dados", marcas: ["funil:mantido"] });
  });

  it("negócios sem funil, com uma origem já gravada: a origem não se perde", async () => {
    setup.progresso = { completed_steps: ["funil:planilha"], current_step: "dados" };
    planos.planilha = { ...PLANILHA_DE_NEGOCIOS, funil: null };
    const onPronto = await importarPela("planilha");
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(ordem).not.toContain("contar-negocios");
    expect(setup.salvar).toHaveBeenCalledWith({ step: "dados", marcas: [] });
  });

  it("planilha de contatos: sem funil e sem marca", async () => {
    planos.planilha = { ...PLANILHA_DE_NEGOCIOS, kind: "contacts", funil: null };
    const onPronto = await importarPela("planilha");
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(setup.aplicar).not.toHaveBeenCalled();
    expect(setup.salvar).toHaveBeenCalledWith({ step: "dados", marcas: [] });
  });

  it("o funil não aplica: erro na tela, nada grava, nada roda e não segue", async () => {
    setup.aplicar.mockRejectedValue(new Error("sem permissão."));
    const onPronto = await importarPela("planilha");
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent(
      "Não deu para começar a importação: sem permissão. Tente de novo.",
    );
    expect(setup.salvar).not.toHaveBeenCalled();
    expect(motor.iniciar).not.toHaveBeenCalled();
    expect(onPronto).not.toHaveBeenCalled();
  });

  it("não deu para contar os negócios ou limpar o exemplo: erro na tela e nada roda", async () => {
    banco.erro = { message: "sem rede" };
    const onPronto = await importarPela("planilha");
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent("Não deu para começar a importação: sem rede. Tente de novo.");
    expect(setup.aplicar).not.toHaveBeenCalled();
    expect(motor.iniciar).not.toHaveBeenCalled();
    expect(onPronto).not.toHaveBeenCalled();
  });

  it("a etapa não grava: erro na tela e o motor não começa", async () => {
    setup.salvar.mockRejectedValue(new Error("falhou"));
    const onPronto = await importarPela("crm");
    expect(await screen.findByTestId("dados-erro")).toBeInTheDocument();
    expect(motor.iniciar).not.toHaveBeenCalled();
    expect(onPronto).not.toHaveBeenCalled();
  });

  it("enquanto começa, as abas ficam desligadas: trocar de aba no meio não começa outra importação", async () => {
    let aplicar!: () => void;
    setup.aplicar.mockImplementation(
      () =>
        new Promise<void>((ok) => {
          ordem.push("aplicar-funil");
          aplicar = ok;
        }),
    );
    const onPronto = await importarPela("planilha");
    await waitFor(() => expect(setup.aplicar).toHaveBeenCalled());

    const crm = screen.getByTestId("dados-aba-crm");
    expect(crm).toBeDisabled();
    expect(screen.getByTestId("dados-aba-planilha")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(crm);
    fireEvent.keyDown(screen.getByTestId("dados-aba-planilha"), { key: "ArrowRight" });
    expect(screen.getByTestId("dados-aba-planilha")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("importador-planilha")).toBeInTheDocument();
    expect(screen.queryByTestId("importador-crm")).not.toBeInTheDocument();

    await act(async () => aplicar());
    await waitFor(() => expect(onPronto).toHaveBeenCalledTimes(1));
    expect(setup.aplicar).toHaveBeenCalledTimes(1);
    expect(motor.iniciar).toHaveBeenCalledTimes(1);
    expect(motor.iniciar).toHaveBeenCalledWith(PLANILHA_DE_NEGOCIOS);
    expect(setup.salvar).toHaveBeenCalledWith({ step: "dados", marcas: ["funil:planilha"] });
  });

  it("um erro ao começar destrava as abas", async () => {
    setup.salvar.mockRejectedValue(new Error("falhou"));
    await importarPela("planilha");
    expect(await screen.findByTestId("dados-erro")).toBeInTheDocument();
    expect(screen.getByTestId("dados-aba-crm")).not.toBeDisabled();
    expect(screen.getByTestId("dados-aba-planilha")).not.toHaveAttribute("aria-disabled");
    fireEvent.click(screen.getByTestId("dados-aba-crm"));
    expect(screen.getByTestId("importador-crm")).toBeInTheDocument();
  });

  it("o funil da prévia não cabe mais (a empresa tem negócios agora): erro claro, nada aplica nem roda, e o importador perde o funil livre", async () => {
    // A prévia contou 0 negócios de verdade; na hora, há negócios (um de exemplo que ficou, ou um que chegou).
    banco.reais = 0;
    banco.negocios = 2;
    const onPronto = await importarPela("planilha");
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent(
      /^Sua empresa já tem negócios: o funil fica como está\. Confira as etapas acima\.$/,
    );
    expect(setup.aplicar).not.toHaveBeenCalled();
    expect(setup.salvar).not.toHaveBeenCalled();
    expect(motor.iniciar).not.toHaveBeenCalled();
    expect(onPronto).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("importador-planilha")).toHaveAttribute("data-funil-livre", "false"));
  });

  it("limpar o exemplo falha: nada aplica, nada grava, nada roda", async () => {
    demo.data = true;
    demo.limpar.mockRejectedValue(new Error("não limpou"));
    const onPronto = await importarPela("planilha");
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent("não limpou");
    expect(setup.aplicar).not.toHaveBeenCalled();
    expect(setup.salvar).not.toHaveBeenCalled();
    expect(motor.iniciar).not.toHaveBeenCalled();
    expect(onPronto).not.toHaveBeenCalled();
  });
});

describe("TelaDados, já importou", () => {
  const IMPORTS = [
    { status: "completed", kind: "contacts", stats: { created: 1180, updated: 3 } },
    { status: "completed", kind: "companies", stats: { created: 40, updated: 0 } },
    { status: "undone", kind: "deals", stats: { created: 230, updated: 0 } },
  ];

  it("com importação válida: o título, o que entrou e os botões", () => {
    imports.data = IMPORTS;
    montar();
    const vista = screen.getByTestId("dados-ja-importou");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Seus dados já estão aqui");
    expect(screen.getByText("Entraram 1.180 contatos e 40 empresas.")).toBeInTheDocument();
    expect(within(vista).getByTestId("dados-seguir")).toHaveTextContent("Seguir");
    expect(within(vista).getByTestId("dados-trazer-mais")).toHaveTextContent("Trazer mais dados");
    expect(screen.queryByTestId("dados-trazer")).not.toBeInTheDocument();
  });

  it("“Seguir” grava a etapa sem importar de novo", async () => {
    imports.data = IMPORTS;
    const { onPronto } = montar();
    fireEvent.click(screen.getByTestId("dados-seguir"));
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(setup.salvar).toHaveBeenCalledWith({ step: "dados" });
    expect(motor.iniciar).not.toHaveBeenCalled();
  });

  it("“Trazer mais dados” abre o importador, sem funil livre com negócios; “Voltar” volta ao já importou", async () => {
    imports.data = IMPORTS;
    banco.reais = 230;
    montar();
    fireEvent.click(screen.getByTestId("dados-trazer-mais"));
    await act(async () => {});
    expect(screen.getByTestId("importador-planilha")).toHaveAttribute("data-funil-livre", "false");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
    fireEvent.click(screen.getByTestId("dados-voltar"));
    expect(screen.getByTestId("dados-ja-importou")).toBeInTheDocument();
  });

  it("com a importação rodando nesta aba: os dados estão chegando", () => {
    motor.estado = { fase: "rodando", origem: { tipo: "planilha", arquivo: "a.csv" }, feitas: 340, total: 1200, importIds: ["i1"] };
    montar();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Seus dados já estão aqui");
    expect(screen.getByText("Seus dados estão chegando: Importando 340 de 1.200.")).toBeInTheDocument();
  });

  it("concluída nesta aba, antes de o histórico atualizar: conta pelo motor", () => {
    motor.estado = {
      fase: "concluida",
      resumo: {
        origem: { tipo: "crm", provedor: "pipedrive", nome: "Pipedrive" },
        porTipo: [{ kind: "deals", importId: "i1", total: 1, criados: 1, atualizados: 0, erros: 0 }],
        errosPorLinha: [],
      },
    };
    montar();
    expect(screen.getByText("Entraram 1 negócio.")).toBeInTheDocument();
  });

  it("concluída nesta aba sem nada entrar não é “já estão aqui”: mostra a escolha", () => {
    motor.estado = {
      fase: "concluida",
      resumo: {
        origem: { tipo: "planilha", arquivo: "a.csv" },
        porTipo: [{ kind: "contacts", importId: "i1", total: 3, criados: 0, atualizados: 0, erros: 3 }],
        errosPorLinha: [],
      },
    };
    montar();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Você já tem clientes em outro lugar?");
    expect(screen.getByTestId("dados-zero")).toBeInTheDocument();
    expect(screen.queryByTestId("dados-ja-importou-sub")).not.toBeInTheDocument();
  });

  it("importação desfeita ou sem nada entrado não conta: mostra a escolha", () => {
    imports.data = [
      { status: "undone", kind: "deals", stats: { created: 10 } },
      { status: "processing", kind: "contacts", stats: {} },
    ];
    montar();
    expect(screen.getByTestId("dados-trazer")).toBeInTheDocument();
  });

  it("enquanto o histórico carrega, nem a escolha nem o já importou", () => {
    imports.isLoading = true;
    imports.data = undefined;
    montar();
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-vista", "carregando");
    expect(screen.queryByTestId("dados-trazer")).not.toBeInTheDocument();
  });
});

describe("TelaDados, de volta da conversa “Conectar meu sistema”", () => {
  /** A conversa aberta pelo cartão “Outros” saiu com (ou sem) uma conexão começada. */
  function voltouDaConversa(comConexao: boolean, orgId = "org-1") {
    abrirConexaoPelosPrimeirosPassos(orgId);
    voltarAosPrimeirosPassos(orgId, comConexao);
  }

  it("com a conexão começada, grava a etapa dados e segue sem clique, mostrando o carregando", async () => {
    voltouDaConversa(true);
    const { onPronto } = montar();
    // Desde a primeira pintura: a escolha não pisca antes do carregando.
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-vista", "carregando");
    expect(screen.queryByTestId("dados-trazer")).toBeNull();
    await waitFor(() => expect(onPronto).toHaveBeenCalledTimes(1));
    expect(setup.salvar).toHaveBeenCalledTimes(1);
    expect(setup.salvar).toHaveBeenCalledWith({ step: "dados" });
    expect(setup.pular).not.toHaveBeenCalled();
    expect(motor.iniciar).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-vista", "carregando"));
  });

  it("fecha a etapa uma vez só: no StrictMode e ao montar de novo", async () => {
    voltouDaConversa(true);
    const { onPronto, unmount } = montar(vi.fn(), true);
    await waitFor(() => expect(onPronto).toHaveBeenCalledTimes(1));
    expect(setup.salvar).toHaveBeenCalledTimes(1);
    unmount();
    const outra = montar();
    await act(async () => {});
    expect(outra.onPronto).not.toHaveBeenCalled();
    expect(setup.salvar).toHaveBeenCalledTimes(1);
  });

  it("se a etapa não grava, avisa e mostra a escolha", async () => {
    setup.salvar.mockRejectedValue(new Error("sem rede"));
    voltouDaConversa(true);
    const { onPronto } = montar();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não deu para registrar a etapa. Confira a sua internet e tente de novo."));
    expect(onPronto).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-vista", "escolha"));
    expect(screen.getByTestId("dados-trazer")).not.toHaveAttribute("aria-disabled");
    expect(screen.getByTestId("dados-zero")).not.toHaveAttribute("aria-disabled");
  });

  it("sem conexão começada, a etapa fica aberta: a escolha, sem gravar", async () => {
    voltouDaConversa(false);
    const { onPronto } = montar();
    await act(async () => {});
    expect(setup.salvar).not.toHaveBeenCalled();
    expect(onPronto).not.toHaveBeenCalled();
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-vista", "escolha");
  });

  it("a volta de outra empresa não vale", async () => {
    voltouDaConversa(true, "org-2");
    const { onPronto } = montar();
    await act(async () => {});
    expect(setup.salvar).not.toHaveBeenCalled();
    expect(onPronto).not.toHaveBeenCalled();
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-vista", "escolha");
  });

  it("de volta sem conexão, com o símbolo da conversa ainda em voo: a escolha aparece na hora, sem a chegada do cadastro", async () => {
    voo.ativo = true;
    voltouDaConversa(false);
    montar();
    // Primeira pintura: a escolha, sem o cartão à espera do símbolo.
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-vista", "escolha");
    expect(screen.getByTestId("dados-tela")).not.toHaveAttribute("data-chegada");
    expect(screen.getByTestId("dados-cartao")).not.toHaveAttribute("data-chegada");
    expect(screen.getByTestId("dados-trazer")).toBeInTheDocument();
    await act(async () => {});
    // O símbolo é o da conversa: sai de cena, não voa até o cartão.
    expect(voo.soltar).toHaveBeenCalledWith({ desvanecer: true });
    expect(voo.voar).not.toHaveBeenCalled();
    expect(screen.getByTestId("dados-cartao")).not.toHaveAttribute("data-chegada");
    expect(setup.salvar).not.toHaveBeenCalled();
  });

  it("de volta com conexão, com o símbolo da conversa ainda em voo: o carregando desde a primeira pintura, sem a chegada do cadastro", async () => {
    voo.ativo = true;
    voltouDaConversa(true);
    const { onPronto } = montar();
    expect(screen.getByTestId("dados-tela")).toHaveAttribute("data-vista", "carregando");
    expect(screen.getByTestId("dados-tela")).not.toHaveAttribute("data-chegada");
    expect(screen.getByTestId("dados-cartao")).not.toHaveAttribute("data-chegada");
    await waitFor(() => expect(onPronto).toHaveBeenCalledTimes(1));
    expect(setup.salvar).toHaveBeenCalledWith({ step: "dados" });
    expect(voo.voar).not.toHaveBeenCalled();
    expect(screen.getByTestId("dados-cartao")).not.toHaveAttribute("data-chegada");
  });

  it("sem a volta, nada muda (nem para quem chega com o símbolo em voo)", async () => {
    voo.ativo = true;
    const { onPronto } = montar();
    await act(async () => {});
    expect(setup.salvar).not.toHaveBeenCalled();
    expect(onPronto).not.toHaveBeenCalled();
    expect(screen.getByTestId("dados-cartao")).toHaveAttribute("data-chegada", "espera");
  });
});

describe("TelaDados.module.css", () => {
  // Lido do disco: o jsdom não aplica o CSS Module.
  const css = readFileSync(resolve(__dirname, "TelaDados.module.css"), "utf8");

  it("as regras dos campos shadcn deixam de fora os campos do kit (sem borda dupla nem gatilho em pílula)", () => {
    expect(css).toContain(":not([type='range']):not([data-caixa] *)) {");
    expect(css).toContain(".formulario :global(input:focus-visible:not([data-caixa] *)) {");
    expect(css).toContain(".formulario :global(button[class*='rounded-md']:not([data-campo] *)) {");
    expect(css).not.toMatch(/:global\(input:not\(\[type='checkbox'\]\):not\(\[type='radio'\]\):not\(\[type='file'\]\):not\(\[type='range'\]\)\)/);
  });
});
