import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TelaModelo } from "./TelaModelo";
import type { PropsPlanejadorDoCRM, ResultadoDoPlanejador } from "@/components/modelo/PlanejadorDoCRM";
import { MOTIVO_FUNIL_COM_NEGOCIOS, type ModeloDoCRM, type RascunhoDoModelo } from "@/lib/modeloDoCRM";
import { lossReasonsForSector, pipelineForSector } from "@/hooks/useSetup";
import { MSG_MODELO_NAO_GUARDOU, MSG_MODELO_SEM_INTERNET, MSG_MODELO_SEM_ORGANIZACAO, MSG_MODELO_SO_ADMIN } from "@/hooks/useModeloDoCRM";

const { estado, chamadas, voo, planejador } = vi.hoisted(() => ({
  estado: {
    org: { data: { business_sector: "servicos", name: "Oficina Azul" } as Record<string, unknown> | undefined, isLoading: false },
    progresso: { data: { completed_steps: [] as string[] } as { completed_steps: string[] } | undefined, isLoading: false },
    modelo: { modelo: null as unknown, carregando: false },
    funil: { etapas: [] as string[], negocios: 0, carregando: false, erro: false },
    orgId: "org-1" as string | null,
  },
  chamadas: {
    ordem: [] as string[],
    guardar: vi.fn(),
    aplicar: vi.fn(),
    motivos: vi.fn(),
    salvar: vi.fn(),
    reler: vi.fn(),
  },
  voo: { ativo: false, soltar: vi.fn() },
  planejador: { props: null as PropsPlanejadorDoCRM | null, montagens: 0 },
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "user-1" } }) }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => estado.orgId }));
vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => estado.org,
  useSetupProgress: () => estado.progresso,
  useApplyPipeline: () => ({ mutateAsync: chamadas.aplicar }),
  useSaveSetupStep: () => ({ mutateAsync: chamadas.salvar }),
  acrescentarMotivosDePerda: (...a: unknown[]) => chamadas.motivos(...a),
}));
vi.mock("@/hooks/useModeloDoCRM", async (original) => ({
  // O texto do erro é o de verdade (`textoDoErroAoGuardarModelo`); as leituras e a gravação são falsas.
  ...(await original<typeof import("@/hooks/useModeloDoCRM")>()),
  useModeloDoCRM: () => estado.modelo,
  useGuardarModeloDoCRM: () => ({ mutateAsync: chamadas.guardar }),
  useFunilAtual: () => ({ ...estado.funil, reler: chamadas.reler }),
}));
vi.mock("@/components/via/simbolo/VooSimbolo", async (original) => ({
  ...(await original<typeof import("@/components/via/simbolo/VooSimbolo")>()),
  useVooSimbolo: () => voo,
}));
// O planejador é de outro agente: aqui, um marcador que guarda as props.
vi.mock("@/components/modelo/PlanejadorDoCRM", async () => {
  const { useEffect } = await import("react");
  return {
    PlanejadorDoCRM: (p: PropsPlanejadorDoCRM) => {
      planejador.props = p;
      useEffect(() => {
        planejador.montagens += 1;
      }, []);
      return (
        <div data-testid="planejador-do-crm">
          <h1 tabIndex={-1}>Para que você vai usar o CRM?</h1>
          {p.erro ? <p data-testid="modelo-erro">{p.erro}</p> : null}
          {p.saidaDoErro ? (
            <button data-testid="modelo-seguir-sem-guardar" onClick={p.saidaDoErro.onClick}>
              {p.saidaDoErro.rotulo}
            </button>
          ) : null}
        </div>
      );
    },
  };
});

const RASCUNHO: RascunhoDoModelo = {
  objetivos: ["vender"],
  principal: "vender",
  texto_livre: "",
  // O Dashboard em primeiro, como o planejador sempre entrega.
  areas: ["dashboard", "negocios", "contatos"],
  abre_em: "negocios",
};

const GUARDADO: ModeloDoCRM = { ...RASCUNHO, versao: 1, aprovado_em: "2026-11-01T12:00:00.000Z", aprovado_por: "user-1" };

const ERRO_CONCLUIR = "O seu CRM foi guardado, mas não consegui concluir este passo. Tente de novo.";
const ERRO_ABRIR = "Não consegui abrir o seu CRM agora. Confira a sua internet e tente de novo.";

function aprovar(r: ResultadoDoPlanejador) {
  act(() => planejador.props!.onAprovar(r));
}

beforeEach(() => {
  estado.org = { data: { business_sector: "servicos", name: "Oficina Azul" }, isLoading: false };
  estado.progresso = { data: { completed_steps: [] }, isLoading: false };
  estado.modelo = { modelo: null, carregando: false };
  estado.funil = { etapas: [], negocios: 0, carregando: false, erro: false };
  estado.orgId = "org-1";
  chamadas.ordem = [];
  chamadas.guardar.mockReset().mockImplementation(async () => void chamadas.ordem.push("guardar"));
  chamadas.aplicar.mockReset().mockImplementation(async () => void chamadas.ordem.push("aplicar"));
  chamadas.motivos.mockReset().mockImplementation(async () => {
    chamadas.ordem.push("motivos");
    return 0;
  });
  chamadas.salvar.mockReset().mockImplementation(async () => void chamadas.ordem.push("salvar"));
  chamadas.reler.mockReset();
  voo.ativo = false;
  voo.soltar.mockReset();
  planejador.props = null;
  planejador.montagens = 0;
});

describe("TelaModelo: a espera e o erro de leitura", () => {
  it.each([
    ["a organização", () => (estado.org = { data: undefined, isLoading: true })],
    ["o progresso", () => (estado.progresso = { data: undefined, isLoading: true })],
    ["o modelo", () => (estado.modelo = { modelo: null, carregando: true })],
    ["o funil", () => (estado.funil = { ...estado.funil, carregando: true })],
  ])("enquanto %s carrega, o esqueleto no lugar do planejador", (_nome, preparar) => {
    preparar();
    render(<TelaModelo onPronto={vi.fn()} />);
    expect(screen.getByTestId("tela-modelo")).toHaveAttribute("data-identidade", "via");
    expect(screen.getByTestId("modelo-carregando")).toBeInTheDocument();
    expect(screen.queryByTestId("planejador-do-crm")).not.toBeInTheDocument();
    expect(planejador.montagens).toBe(0);
  });

  it("com tudo lido, o planejador abre e fica aberto mesmo se uma releitura começar", () => {
    const { rerender } = render(<TelaModelo onPronto={vi.fn()} />);
    expect(screen.getByTestId("planejador-do-crm")).toBeInTheDocument();
    estado.funil = { ...estado.funil, carregando: true };
    rerender(<TelaModelo onPronto={vi.fn()} />);
    expect(screen.getByTestId("planejador-do-crm")).toBeInTheDocument();
    expect(planejador.montagens).toBe(1);
  });

  it("erro ao ler o funil: o aviso, Tentar de novo relê e Seguir chama onPronto sem gravar", () => {
    estado.funil = { ...estado.funil, erro: true };
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    expect(screen.queryByTestId("planejador-do-crm")).not.toBeInTheDocument();
    expect(screen.getByText(ERRO_ABRIR)).toBeInTheDocument();
    expect(screen.getByText(ERRO_ABRIR).closest("[aria-live]")).toHaveAttribute("aria-live", "assertive");

    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(chamadas.reler).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("modelo-seguir-sem-guardar"));
    fireEvent.click(screen.getByTestId("modelo-seguir-sem-guardar"));
    expect(onPronto).toHaveBeenCalledTimes(1);
    expect(chamadas.guardar).not.toHaveBeenCalled();
    expect(chamadas.salvar).not.toHaveBeenCalled();
  });

  it("a releitura dá certo: o aviso sai e o planejador abre", () => {
    estado.funil = { ...estado.funil, erro: true };
    const { rerender } = render(<TelaModelo onPronto={vi.fn()} />);
    estado.funil = { ...estado.funil, erro: false };
    rerender(<TelaModelo onPronto={vi.fn()} />);
    expect(screen.queryByText(ERRO_ABRIR)).not.toBeInTheDocument();
    expect(screen.getByTestId("planejador-do-crm")).toBeInTheDocument();
  });
});

describe("TelaModelo: as props do planejador", () => {
  it("setor, empresa, lugar e sem modelo guardado", () => {
    render(<TelaModelo onPronto={vi.fn()} />);
    const p = planejador.props!;
    expect(p.setor).toBe("servicos");
    expect(p.empresa).toBe("Oficina Azul");
    expect(p.lugar).toBe("onboarding");
    expect(p.inicial).toBeNull();
    expect(p.guardando).toBe(false);
    expect(p.erro).toBeNull();
    expect(p.saidaDoErro).toBeUndefined();
  });

  it("com modelo guardado, ele é o inicial", () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    render(<TelaModelo onPronto={vi.fn()} />);
    expect(planejador.props!.inicial).toEqual(GUARDADO);
  });

  it("com negócios: o funil atual, sem edição", () => {
    estado.funil = { ...estado.funil, etapas: ["Novo", "Ganho"], negocios: 3 };
    render(<TelaModelo onPronto={vi.fn()} />);
    expect(planejador.props!.funil).toEqual({ etapas: ["Novo", "Ganho"], editavel: false, motivo: MOTIVO_FUNIL_COM_NEGOCIOS });
  });

  it("sem negócios na primeira vez: o funil do setor, editável", () => {
    estado.funil = { ...estado.funil, etapas: ["Antiga A", "Antiga B"], negocios: 0 };
    render(<TelaModelo onPronto={vi.fn()} />);
    expect(planejador.props!.funil).toEqual({ etapas: pipelineForSector("servicos"), editavel: true });
  });

  it("setor \"outro:<descrição>\": o funil do setor outro", () => {
    estado.org = { data: { business_sector: "outro:padaria", name: "X" }, isLoading: false };
    render(<TelaModelo onPronto={vi.fn()} />);
    expect(planejador.props!.setor).toBe("outro:padaria");
    expect(planejador.props!.funil.etapas).toEqual(pipelineForSector("outro"));
  });

  it.each([
    ["modelo guardado", () => (estado.modelo = { modelo: GUARDADO, carregando: false })],
    ["etapa pipeline feita", () => (estado.progresso = { data: { completed_steps: ["pipeline"] }, isLoading: false })],
    ["etapa pipeline pulada", () => (estado.progresso = { data: { completed_steps: ["pulado:pipeline"] }, isLoading: false })],
    ["marca funil:", () => (estado.progresso = { data: { completed_steps: ["funil:planilha"] }, isLoading: false })],
  ])("sem negócios e funil já tratado (%s): parte do funil atual", (_nome, preparar) => {
    preparar();
    estado.funil = { ...estado.funil, etapas: ["Antiga A", "Antiga B"], negocios: 0 };
    render(<TelaModelo onPronto={vi.fn()} />);
    expect(planejador.props!.funil).toEqual({ etapas: ["Antiga A", "Antiga B"], editavel: true });
  });
});

describe("TelaModelo: aprovar", () => {
  it("aplica o funil diferente, guarda o modelo, grava a etapa e só então segue", async () => {
    estado.funil = { ...estado.funil, etapas: ["Antiga A", "Antiga B"] };
    const onPronto = vi.fn(() => chamadas.ordem.push("pronto"));
    render(<TelaModelo onPronto={onPronto} />);
    aprovar({ rascunho: RASCUNHO, etapas: ["Nova A", "Nova B"] });
    expect(planejador.props!.guardando).toBe(true);

    await waitFor(() => expect(onPronto).toHaveBeenCalledTimes(1));
    expect(chamadas.ordem).toEqual(["aplicar", "guardar", "salvar", "pronto"]);
    const modelo = chamadas.guardar.mock.calls[0][0] as ModeloDoCRM;
    expect(modelo).toMatchObject({ ...RASCUNHO, versao: 1, aprovado_por: "user-1" });
    expect(chamadas.aplicar).toHaveBeenCalledWith({ stages: ["Nova A", "Nova B"], lossReasons: lossReasonsForSector("servicos") });
    expect(chamadas.salvar).toHaveBeenCalledWith({ step: "pipeline", marcas: ["modelo"] });
    expect(chamadas.motivos).not.toHaveBeenCalled();
  });

  it("sem etapa no banco: aplica o funil (mesmo sem a pessoa mexer)", async () => {
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    aprovar({ rascunho: RASCUNHO, etapas: pipelineForSector("servicos") });
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(chamadas.aplicar).toHaveBeenCalledTimes(1);
  });

  it("funil igual ao do banco: não reaplica, só acrescenta os motivos de perda", async () => {
    estado.funil = { ...estado.funil, etapas: ["Novo", "Proposta"] };
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    aprovar({ rascunho: RASCUNHO, etapas: [" Novo ", "Proposta"] });
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(chamadas.aplicar).not.toHaveBeenCalled();
    expect(chamadas.motivos).toHaveBeenCalledWith("org-1", lossReasonsForSector("servicos"));
    expect(chamadas.ordem).toEqual(["motivos", "guardar", "salvar"]);
  });

  it("funil não editável (etapas null): não reaplica, só os motivos", async () => {
    estado.funil = { ...estado.funil, etapas: ["Novo", "Ganho"], negocios: 5 };
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    aprovar({ rascunho: RASCUNHO, etapas: null });
    await waitFor(() => expect(onPronto).toHaveBeenCalled());
    expect(chamadas.aplicar).not.toHaveBeenCalled();
    expect(chamadas.motivos).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["aplicar o funil", "aplicar", ["Nova A", "Nova B"], ["aplicar"], MSG_MODELO_NAO_GUARDOU],
    ["acrescentar os motivos", "motivos", null, ["motivos"], MSG_MODELO_NAO_GUARDOU],
    ["guardar o modelo", "guardar", ["Nova A", "Nova B"], ["aplicar", "guardar"], MSG_MODELO_NAO_GUARDOU],
    ["gravar a etapa", "salvar", ["Nova A", "Nova B"], ["aplicar", "guardar", "salvar"], ERRO_CONCLUIR],
  ] as const)("falha ao %s: para ali, o texto certo e a saída ao lado", async (_nome, qual, etapas, ordem, texto) => {
    chamadas[qual].mockImplementation(async () => {
      chamadas.ordem.push(qual);
      throw new Error("erro do banco");
    });
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    aprovar({ rascunho: RASCUNHO, etapas: etapas === null ? null : [...etapas] });
    await waitFor(() => expect(planejador.props!.erro).toBe(texto));
    expect(chamadas.ordem).toEqual(ordem);
    expect(screen.getByTestId("modelo-erro")).toHaveTextContent(texto);
    expect(screen.getByTestId("modelo-seguir-sem-guardar")).toHaveTextContent("Seguir e ajustar depois");
    expect(planejador.props!.guardando).toBe(false);
    expect(onPronto).not.toHaveBeenCalled();
  });

  it.each([
    ["sem rede", new TypeError("Failed to fetch"), MSG_MODELO_SEM_INTERNET],
    ["recusa do banco", new Error("new row violates row-level security policy"), MSG_MODELO_NAO_GUARDOU],
    ["0 linhas (só admin)", new Error(MSG_MODELO_SO_ADMIN), MSG_MODELO_SO_ADMIN],
  ])("o texto do erro segue o tipo da falha (%s), no funil e no modelo", async (_nome, falha, texto) => {
    for (const qual of ["aplicar", "guardar"] as const) {
      chamadas[qual].mockRejectedValueOnce(falha);
      const { unmount } = render(<TelaModelo onPronto={vi.fn()} />);
      aprovar({ rascunho: RASCUNHO, etapas: ["Nova A", "Nova B"] });
      await waitFor(() => expect(planejador.props!.erro).toBe(texto));
      expect(chamadas.salvar).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("rascunho inválido: falha antes de qualquer gravação", async () => {
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    aprovar({ rascunho: { ...RASCUNHO, objetivos: [], areas: [] }, etapas: ["Nova A", "Nova B"] });
    await waitFor(() => expect(planejador.props!.erro).toBe(MSG_MODELO_NAO_GUARDOU));
    expect(chamadas.ordem).toEqual([]);
    expect(onPronto).not.toHaveBeenCalled();
  });

  it("sem a organização carregada (só os motivos a gravar): diz para recarregar, e nada é gravado", async () => {
    estado.orgId = null;
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    aprovar({ rascunho: RASCUNHO, etapas: null });
    await waitFor(() => expect(planejador.props!.erro).toBe(MSG_MODELO_SEM_ORGANIZACAO));
    expect(chamadas.ordem).toEqual([]);
    expect(onPronto).not.toHaveBeenCalled();
  });

  it("tentar de novo depois do erro refaz desde o primeiro passo", async () => {
    chamadas.salvar.mockRejectedValueOnce(new Error("rede"));
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    aprovar({ rascunho: RASCUNHO, etapas: ["Nova A", "Nova B"] });
    await waitFor(() => expect(planejador.props!.erro).toBe(ERRO_CONCLUIR));
    aprovar({ rascunho: RASCUNHO, etapas: ["Nova A", "Nova B"] });
    await waitFor(() => expect(onPronto).toHaveBeenCalledTimes(1));
    expect(chamadas.guardar).toHaveBeenCalledTimes(2);
    expect(chamadas.ordem).toEqual(["aplicar", "guardar", "aplicar", "guardar", "salvar"]);
    expect(planejador.props!.erro).toBeNull();
  });

  it("\"Seguir e ajustar depois\" no erro chama onPronto sem gravar mais nada", async () => {
    chamadas.aplicar.mockRejectedValue(new Error("rede"));
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    aprovar({ rascunho: RASCUNHO, etapas: ["Nova A", "Nova B"] });
    await waitFor(() => expect(planejador.props!.saidaDoErro?.rotulo).toBe("Seguir e ajustar depois"));
    fireEvent.click(screen.getByTestId("modelo-seguir-sem-guardar"));
    expect(onPronto).toHaveBeenCalledTimes(1);
    expect(chamadas.aplicar).toHaveBeenCalledTimes(1);
    expect(chamadas.guardar).not.toHaveBeenCalled();
    expect(chamadas.salvar).not.toHaveBeenCalled();
  });

  it("avisa o fluxo do começo e do fim da gravação (aoGravar)", async () => {
    const aoGravar = vi.fn((g: boolean) => chamadas.ordem.push(g ? "gravando" : "gravou"));
    const onPronto = vi.fn(() => chamadas.ordem.push("pronto"));
    render(<TelaModelo onPronto={onPronto} aoGravar={aoGravar} />);
    aprovar({ rascunho: RASCUNHO, etapas: ["Nova A", "Nova B"] });
    expect(aoGravar).toHaveBeenCalledWith(true);
    await waitFor(() => expect(aoGravar).toHaveBeenLastCalledWith(false));
    expect(chamadas.ordem).toEqual(["gravando", "aplicar", "guardar", "salvar", "pronto", "gravou"]);
  });

  it("no erro, também avisa o fim da gravação", async () => {
    chamadas.guardar.mockRejectedValue(new Error("rede"));
    const aoGravar = vi.fn();
    render(<TelaModelo onPronto={vi.fn()} aoGravar={aoGravar} />);
    aprovar({ rascunho: RASCUNHO, etapas: ["Nova A", "Nova B"] });
    await waitFor(() => expect(planejador.props!.erro).toBe(MSG_MODELO_NAO_GUARDOU));
    expect(aoGravar.mock.calls).toEqual([[true], [false]]);
  });

  it("duplo Aprovar não grava duas vezes", async () => {
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    act(() => {
      planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: ["Nova A", "Nova B"] });
      planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: ["Nova A", "Nova B"] });
    });
    await waitFor(() => expect(onPronto).toHaveBeenCalledTimes(1));
    expect(chamadas.guardar).toHaveBeenCalledTimes(1);
    expect(chamadas.salvar).toHaveBeenCalledTimes(1);
  });
});

describe("TelaModelo: chegada", () => {
  it("símbolo em voo é solto ao montar, desvanecendo", () => {
    voo.ativo = true;
    render(<TelaModelo onPronto={vi.fn()} />);
    expect(voo.soltar).toHaveBeenCalledWith({ desvanecer: true });
  });

  it("com movimento reduzido, solto de uma vez", () => {
    voo.ativo = true;
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("reduce"), media: q })) as unknown as typeof window.matchMedia;
    try {
      render(<TelaModelo onPronto={vi.fn()} />);
      expect(voo.soltar).toHaveBeenCalledWith();
    } finally {
      window.matchMedia = original;
    }
  });

  it("sem símbolo em voo, nada a soltar", () => {
    render(<TelaModelo onPronto={vi.fn()} />);
    expect(voo.soltar).not.toHaveBeenCalled();
  });

  it("um controle focado durante a espera (\"Continuar depois\" da barra) fica com o foco quando o planejador abre", () => {
    vi.useFakeTimers();
    try {
      estado.funil = { ...estado.funil, carregando: true };
      // Um elemento novo a cada render: o mesmo objeto faria o React pular o rerender.
      const tela = () => (
        <>
          <button type="button">Continuar depois</button>
          <TelaModelo onPronto={vi.fn()} />
        </>
      );
      const { rerender } = render(tela());
      const botao = screen.getByRole("button", { name: "Continuar depois" });
      botao.focus();
      estado.funil = { ...estado.funil, carregando: false };
      rerender(tela());
      expect(screen.getByTestId("planejador-do-crm")).toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(500));
      expect(document.activeElement).toBe(botao);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a leitura do funil falha: o foco vai ao \"Tentar de novo\"", () => {
    vi.useFakeTimers();
    try {
      estado.funil = { ...estado.funil, erro: true };
      render(<TelaModelo onPronto={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(120));
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tentar de novo" }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("depois da espera, o foco vai ao título do planejador", async () => {
    estado.funil = { ...estado.funil, carregando: true };
    const { rerender } = render(<TelaModelo onPronto={vi.fn()} />);
    estado.funil = { ...estado.funil, carregando: false };
    rerender(<TelaModelo onPronto={vi.fn()} />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
  });
});
