import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EtapaPreparando } from "./EtapaPreparando";
import { FALA_FINAL, PREPARO, textoDeApoio } from "./passos";
import type { EstadoDaImportacao, OrigemDaImportacao } from "@/lib/importacaoTipos";

const { m } = vi.hoisted(() => ({
  m: {
    ordem: [] as string[],
    falharConclusao: 0,
    /** Segura a gravação da conclusão até `liberar()`. */
    segurar: false,
    liberar: null as null | (() => void),
    navigate: vi.fn(),
    voo: {
      ativo: false,
      pousar: vi.fn(),
      voar: vi.fn(() => Promise.resolve()),
      mudarEstado: vi.fn(),
      legenda: vi.fn(),
      soltar: vi.fn(),
    },
    completed: [] as string[],
    canalOk: true,
    /** O motor desta aba e as linhas de `imports` do banco. */
    motor: { fase: "parada" } as EstadoDaImportacao,
    imports: [] as Record<string, unknown>[],
    /** O modelo do CRM aprovado (organizations.crm_model), ou null. */
    modelo: null as { areas: string[]; abre_em: string } | null,
  },
}));

// A ferramenta da empresa (src/lib/ferramentaExterna.ts) sem a tabela no banco: vale o localStorage, sem rede.
vi.mock("@/integrations/supabase/client", async (original) => {
  const { comBancoFalso } = await import("@/lib/ferramentaExterna.falso");
  const real = await original<typeof import("@/integrations/supabase/client")>();
  return { ...real, supabase: comBancoFalso(real.supabase) };
});
vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()),
  useNavigate: () => m.navigate,
}));
// O jsdom não mede: o símbolo do palco fica no meio da tela, os nós do fio embaixo.
vi.mock("@/components/via/simbolo", async (original) => ({
  ...(await original<typeof import("@/components/via/simbolo")>()),
  useVooSimbolo: () => m.voo,
  esperarElemento: async (id: string) => document.getElementById(id),
  rolarAteEMedir: async () => ({ x: 720, y: 300, tamanho: 112 }),
  medirSimbolo: () => ({ x: 720, y: 640, tamanho: 12 }),
}));
vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => ({ data: { id: "org-1", name: "Clínica Sol", business_sector: "saude" } }),
  useSetupProgress: () => ({ data: { completed_steps: m.completed, current_step: "canal" } }),
  useSkipSetupStep: () => ({
    mutateAsync: async ({ step }: { step: string }) => {
      m.ordem.push(`pular:${step}`);
    },
  }),
  useSaveSetupStep: () => ({
    mutateAsync: async ({ step }: { step: string }) => {
      m.ordem.push(`salvar:${step}`);
    },
  }),
  useCompleteSetup: () => ({
    mutateAsync: async () => {
      if (m.segurar) {
        await new Promise<void>((resolver) => {
          m.liberar = resolver;
        });
      }
      if (m.falharConclusao > 0) {
        m.falharConclusao -= 1;
        m.ordem.push("concluir:falhou");
        throw new Error("rede");
      }
      m.ordem.push("concluir");
    },
  }),
}));
vi.mock("@/hooks/useModeloDoCRM", () => ({ useModeloDoCRM: () => ({ modelo: m.modelo, carregando: false }) }));
vi.mock("@/hooks/useAIConfig", () => ({ useAIConfig: () => ({ data: { agent_name: "Lia" } }) }));
vi.mock("@/hooks/useChannelAccounts", () => ({
  useChannelAccounts: () => ({ data: [{ is_active: true, estado: "conectada", provider: "meta_official" }] }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useImportacao", () => ({ useImports: () => ({ data: m.imports }) }));
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({
  useImportacaoEmSegundoPlano: () => ({
    estado: m.motor,
    iniciar: () => false,
    limpar: () => {},
    rodandoAqui: new Set(m.motor.fase === "rodando" ? m.motor.importIds : []),
  }),
}));
vi.mock("@/hooks/useSetupChecklist", () => ({ useSetupChecklist: () => ({ canal: { ok: m.canalOk } }) }));

function reduzirMovimento(sim: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: sim && query.includes("reduce"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  reduzirMovimento(true);
  m.ordem = [];
  m.falharConclusao = 0;
  m.segurar = false;
  m.liberar = null;
  m.voo.ativo = false;
  m.navigate.mockReset();
  m.voo.pousar.mockReset();
  m.voo.voar.mockClear();
  m.voo.soltar.mockReset();
  m.voo.legenda.mockReset();
  m.completed = ["canal", "voce", "empresa", "publico", "ia", "pipeline", "pulado:voz"];
  m.canalOk = true;
  m.motor = { fase: "parada" };
  m.imports = [];
  m.modelo = null;
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  reduzirMovimento(false);
});

describe("EtapaPreparando", () => {
  it("com movimento reduzido: grava na ordem, diz a frase final e abre a plataforma com a chegada", async () => {
    const onConcluido = vi.fn();
    const onRecolherBarra = vi.fn();
    render(<EtapaPreparando onConcluido={onConcluido} onRecolherBarra={onRecolherBarra} />);

    expect(screen.getByTestId("preparando")).toBeInTheDocument();
    expect(screen.getByText(textoDeApoio("Clínica Sol"))).toBeInTheDocument();
    expect(screen.getByText("Setor: Saúde")).toBeInTheDocument();
    expect(screen.getByText("Lia, com o jeito da sua marca")).toBeInTheDocument();
    expect(screen.getByText("WhatsApp oficial conectado")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    // voz já estava pulada: só e-mail e kit ficam para depois; depois o concluído e o setup fechado.
    expect(m.ordem).toEqual(["pular:email", "pular:kit", "salvar:concluido", "concluir"]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Sua plataforma está pronta");
    expect(screen.getByTestId("preparando-frase")).toHaveTextContent(FALA_FINAL);
    expect(onRecolherBarra).toHaveBeenCalledWith(true);
    expect(m.navigate).toHaveBeenCalledWith("/dashboard", { replace: true, state: { chegada: true } });
    expect(onConcluido).toHaveBeenCalledTimes(1);
    // Sem voo com movimento reduzido: a plataforma aparece aberta.
    expect(m.voo.pousar).not.toHaveBeenCalled();
  });

  it("com modelo aprovado, abre direto a tela inicial do modelo, com a chegada", async () => {
    m.modelo = { areas: ["negocios", "contatos", "whatsapp"], abre_em: "negocios" };
    const onConcluido = vi.fn();
    render(<EtapaPreparando onConcluido={onConcluido} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(m.navigate).toHaveBeenCalledTimes(1);
    expect(m.navigate).toHaveBeenCalledWith("/deals", { replace: true, state: { chegada: true } });
    expect(onConcluido).toHaveBeenCalledTimes(1);
  });

  it("o modelo lido depois de o preparo começar é o que vale na ida", async () => {
    const r = render(<EtapaPreparando onConcluido={() => {}} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    m.modelo = { areas: ["produtos", "contatos"], abre_em: "produtos" };
    r.rerender(<EtapaPreparando onConcluido={() => {}} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(m.navigate).toHaveBeenCalledWith("/products", { replace: true, state: { chegada: true } });
  });

  it("o fio anda um passo por vez", async () => {
    render(<EtapaPreparando onConcluido={() => {}} provedor="zernio" />);
    expect(screen.getByText("Zernio conectado")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByText(`Passo 1 de ${PREPARO.length}`)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.round(1250 * 0.35) + 5);
    });
    expect(screen.getByText(`Passo 2 de ${PREPARO.length}`)).toBeInTheDocument();
  });

  it("o fim espera a conclusão: com a gravação pendente, não diz que está pronta nem navega", async () => {
    m.segurar = true;
    const onConcluido = vi.fn();
    render(<EtapaPreparando onConcluido={onConcluido} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    // Os cinco passos já passaram, mas ela segue no último, esperando.
    expect(screen.getByText(`Passo ${PREPARO.length} de ${PREPARO.length}`)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Preparando a sua plataforma");
    expect(screen.queryByTestId("preparando-frase")).not.toBeInTheDocument();
    expect(m.navigate).not.toHaveBeenCalled();
    expect(onConcluido).not.toHaveBeenCalled();

    await act(async () => {
      m.liberar?.();
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(m.ordem.at(-1)).toBe("concluir");
    expect(m.navigate).toHaveBeenCalledTimes(1);
    expect(onConcluido).toHaveBeenCalledTimes(1);
  });

  it("com movimento: o símbolo em voo pousa no palco e é solto; no fim pousa de novo antes de navegar", async () => {
    reduzirMovimento(false);
    m.voo.ativo = true;
    const onRecolherBarra = vi.fn();
    render(<EtapaPreparando onConcluido={() => {}} onRecolherBarra={onRecolherBarra} />);
    // Chegando: o título fica escondido até o símbolo pousar.
    expect(screen.getByTestId("preparando")).toHaveAttribute("data-fase", "chega");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(m.voo.voar).toHaveBeenCalledWith({ x: 720, y: 300, tamanho: 112 }, { duracaoMs: 950, estado: "carregando" });
    expect(m.voo.soltar).toHaveBeenCalled();
    expect(screen.getByTestId("preparando")).not.toHaveAttribute("data-fase", "chega");
    // O foco não fica no body: vai ao título assim que ele aparece.
    expect(document.activeElement).toBe(document.getElementById("p-titulo"));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(onRecolherBarra).toHaveBeenCalledWith(true);
    expect(m.voo.pousar).toHaveBeenCalledWith({ x: 720, y: 300, tamanho: 112 }, "acordada");
    expect(m.navigate).toHaveBeenCalledWith("/dashboard", { replace: true, state: { chegada: true } });
    expect(m.voo.pousar.mock.invocationCallOrder.at(-1)!).toBeLessThan(m.navigate.mock.invocationCallOrder[0]);
  });

  it("sem canal conectado, o passo do canal diz onde conectar", () => {
    m.canalOk = false;
    render(<EtapaPreparando onConcluido={() => {}} />);
    expect(screen.getByText("Assim que você conectar, em Configurações")).toBeInTheDocument();
  });

  it("o 5º passo: quem usa um sistema lê o que vem depois do tour; quem não usa, “Quase lá”", () => {
    const { unmount } = render(<EtapaPreparando onConcluido={() => {}} />);
    expect(screen.getByText("Quase lá")).toBeInTheDocument();
    unmount();

    window.localStorage.setItem("via:ferramenta:org-1", JSON.stringify({ usa: true, nome: "Bling", convite: "pendente", em: "" }));
    const segundo = render(<EtapaPreparando onConcluido={() => {}} />);
    expect(screen.getByText("Depois do tour: conectar o Bling")).toBeInTheDocument();
    expect(screen.queryByText("Quase lá")).not.toBeInTheDocument();
    segundo.unmount();

    window.localStorage.setItem("via:ferramenta:org-1", JSON.stringify({ usa: true, nome: null, convite: "pendente", em: "" }));
    render(<EtapaPreparando onConcluido={() => {}} />);
    expect(screen.getByText("Depois do tour: conectar o sistema da empresa")).toBeInTheDocument();
  });

  it("os detalhes do 5º passo, direto em passos.ts", () => {
    const base = { canalConectado: true };
    expect(PREPARO[4].detalhe(base)).toBe("Quase lá");
    expect(PREPARO[4].detalhe({ ...base, sistema: { usa: false, nome: null } })).toBe("Quase lá");
    expect(PREPARO[4].detalhe({ ...base, sistema: { usa: true, nome: "Omie" } })).toBe("Depois do tour: conectar o Omie");
    expect(PREPARO[4].detalhe({ ...base, sistema: { usa: true, nome: null } })).toBe("Depois do tour: conectar o sistema da empresa");
  });

  it("quando a conclusão falha: aviso fixo, nada de navegar, e “Tentar de novo” conclui", async () => {
    m.falharConclusao = 1;
    const onConcluido = vi.fn();
    render(<EtapaPreparando onConcluido={onConcluido} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Não deu para concluir");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Não consegui concluir agora. Confira a sua internet e tente de novo.",
    );
    expect(m.navigate).not.toHaveBeenCalled();
    // Ela não diz que está pronta sem gravar.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Preparando a sua plataforma");

    // Dois cliques seguidos gravam uma vez só.
    const tentar = screen.getByRole("button", { name: "Tentar de novo" });
    fireEvent.click(tentar);
    fireEvent.click(tentar);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(m.ordem.filter((o) => o.startsWith("concluir"))).toEqual(["concluir:falhou", "concluir"]);
    expect(m.navigate).toHaveBeenCalledWith("/dashboard", { replace: true, state: { chegada: true } });
    expect(onConcluido).toHaveBeenCalledTimes(1);
  });
  describe("os dados que a pessoa trouxe", () => {
    const TROUXE = ["dados", "canal", "voce", "empresa", "publico", "ia", "pipeline", "pulado:voz"];
    const planilha = { tipo: "planilha" as const, arquivo: "clientes.csv" };
    const concluida = (porTipo: { kind: "contacts" | "companies" | "deals"; criados: number; atualizados?: number; erros?: number }[], origem: OrigemDaImportacao = planilha): EstadoDaImportacao => ({
      fase: "concluida",
      resumo: {
        origem,
        porTipo: porTipo.map((t, i) => ({ kind: t.kind, importId: `i${i}`, total: t.criados + (t.erros ?? 0), criados: t.criados, atualizados: t.atualizados ?? 0, erros: t.erros ?? 0 })),
        errosPorLinha: [],
      },
    });
    /** Do começo até o fim do preparo (movimento reduzido), sem chegar à saída. */
    const ateOFim = async () => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
    };
    const linha = () => screen.queryByTestId("preparando-dados");

    it("concluída: a linha só aparece no fim, fica na despedida e é anunciada", async () => {
      m.completed = TROUXE;
      m.motor = concluida([{ kind: "contacts", criados: 1100, atualizados: 80 }, { kind: "companies", criados: 40 }]);
      render(<EtapaPreparando onConcluido={() => {}} />);
      // Durante o preparo, nada sobre os dados.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(linha()).not.toBeInTheDocument();
      await ateOFim();
      expect(screen.getByTestId("preparando")).toHaveAttribute("data-fase", "despede");
      expect(linha()).toHaveTextContent("Entraram 1.180 contatos e 40 empresas.");
      // Na despedida o resto some (data-some); a linha, não.
      expect(linha()).not.toHaveAttribute("data-some");
      expect(screen.getByTestId("preparando-frase")).toHaveTextContent(FALA_FINAL);
    });

    it("a região viva diz a linha junto com o pronto", async () => {
      m.completed = TROUXE;
      m.motor = concluida([{ kind: "deals", criados: 1 }]);
      m.segurar = true;
      render(<EtapaPreparando onConcluido={() => {}} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      await act(async () => {
        m.liberar?.();
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(screen.getByRole("status")).toHaveTextContent("Sua plataforma está pronta. Entraram 1 negócio.");
    });

    it("a saída espera o tempo de ler a linha", async () => {
      // Sem linha: a plataforma abre antes de 3,6 s.
      m.completed = ["pulado:dados", "canal", "voce", "empresa", "publico", "ia", "pipeline", "pulado:voz"];
      const semLinha = render(<EtapaPreparando onConcluido={() => {}} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3600);
      });
      expect(m.navigate).toHaveBeenCalledTimes(1);
      semLinha.unmount();
      m.navigate.mockReset();

      // Com linha: no mesmo tempo ela ainda está na tela; depois da leitura, a plataforma.
      m.completed = TROUXE;
      m.motor = concluida([{ kind: "contacts", criados: 1180 }, { kind: "companies", criados: 40 }, { kind: "deals", criados: 230 }]);
      render(<EtapaPreparando onConcluido={() => {}} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3600);
      });
      expect(linha()).toHaveTextContent("Entraram 1.180 contatos, 40 empresas e 230 negócios.");
      expect(m.navigate).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(m.navigate).toHaveBeenCalledTimes(1);
    });

    it("começou do zero: nenhuma linha, mesmo com importação no banco ou no motor", async () => {
      m.completed = ["pulado:dados", "canal", "voce", "empresa", "publico", "ia", "pipeline"];
      m.motor = concluida([{ kind: "contacts", criados: 3 }]);
      render(<EtapaPreparando onConcluido={() => {}} />);
      await ateOFim();
      expect(linha()).not.toBeInTheDocument();
    });

    it("cada linha, pelo motor desta aba", async () => {
      const casos: [EstadoDaImportacao, string][] = [
        [concluida([{ kind: "contacts", criados: 10, erros: 3 }]), "Entraram 10 contatos. 3 linhas com erro: veja o motivo em Configurações › Importação › Histórico."],
        [concluida([{ kind: "contacts", criados: 10, erros: 1 }], { tipo: "crm", provedor: "hubspot", nome: "HubSpot" }), "Entraram 10 contatos. 1 registro com erro: veja o motivo em Configurações › Importação › Histórico."],
        [concluida([{ kind: "contacts", criados: 0, erros: 4 }]), "Nada entrou: 4 linhas com erro. Veja o motivo em Configurações › Importação › Histórico."],
        [concluida([{ kind: "contacts", criados: 0 }]), "Nada entrou: não havia registros para trazer."],
        [{ fase: "rodando", origem: planilha, feitas: 50, total: 200, importIds: ["i1"] }, "Seus dados ainda estão chegando. Termina sozinho, e eu aviso quando acabar."],
        [{ ...(concluida([{ kind: "contacts", criados: 5 }]) as Extract<EstadoDaImportacao, { fase: "concluida" }>), fase: "falhou", mensagem: "rede" }, "A importação parou no meio. Veja o que entrou em Configurações › Importação › Histórico."],
      ];
      for (const [motor, texto] of casos) {
        m.completed = TROUXE;
        m.motor = motor;
        const r = render(<EtapaPreparando onConcluido={() => {}} />);
        await ateOFim();
        expect(linha()).toHaveTextContent(texto);
        r.unmount();
      }
    });

    it("sem o motor (a aba recarregou): o último lote do banco", async () => {
      const agora = new Date().toISOString();
      const linhaDoBanco = (extra: Record<string, unknown>) => ({
        id: "imp-1", org_id: "org-1", kind: "contacts", source: "csv", file_name: "clientes.csv", connection_id: null,
        created_at: agora, created_by: "u1", error_report: null, status: "completed",
        stats: { total: 12, created: 12, updated: 0, error: 0 }, ...extra,
      });
      const casos: [Record<string, unknown>, string][] = [
        [linhaDoBanco({}), "Entraram 12 contatos."],
        // Minha, presa em processing e sem rodar aqui: parou.
        [linhaDoBanco({ status: "processing" }), "A importação parou no meio. Veja o que entrou em Configurações › Importação › Histórico."],
        // De outra pessoa, recente: pode estar rodando na aba dela.
        [linhaDoBanco({ status: "processing", created_by: "u2" }), "Seus dados ainda estão chegando. Acompanhe em Configurações › Importação."],
      ];
      for (const [imp, texto] of casos) {
        m.completed = TROUXE;
        m.imports = [imp];
        const r = render(<EtapaPreparando onConcluido={() => {}} />);
        await ateOFim();
        expect(linha()).toHaveTextContent(texto);
        r.unmount();
      }
      // Nada no banco nem no motor: sem linha, e a saída no tempo de sempre.
      m.imports = [];
      render(<EtapaPreparando onConcluido={() => {}} />);
      await ateOFim();
      expect(linha()).not.toBeInTheDocument();
    });

    it("o detalhe do funil conforme a marca", () => {
      const base = { canalConectado: true };
      expect(PREPARO[2].titulo).toBe("Montando o funil de vendas");
      expect(PREPARO[2].detalhe(base)).toBe("As etapas do seu setor");
      expect(PREPARO[2].detalhe({ ...base, funil: "planilha" })).toBe("As etapas que vieram da sua planilha");
      expect(PREPARO[2].detalhe({ ...base, funil: "hubspot" })).toBe("As etapas que vieram do HubSpot");
      expect(PREPARO[2].detalhe({ ...base, funil: "mantido" })).toBe("O funil que você já tinha");
      // Com o modelo aprovado e sem marca `funil:`, o funil é o da prévia; a marca ainda vence.
      expect(PREPARO[2].detalhe({ ...base, modeloAprovado: true })).toBe("As etapas que você aprovou");
      expect(PREPARO[2].detalhe({ ...base, modeloAprovado: false })).toBe("As etapas do seu setor");
      expect(PREPARO[2].detalhe({ ...base, modeloAprovado: true, funil: "planilha" })).toBe("As etapas que vieram da sua planilha");
      expect(PREPARO[2].detalhe({ ...base, modeloAprovado: true, funil: "mantido" })).toBe("O funil que você já tinha");
    });

    it("com a marca do modelo no progresso, o funil é o que a pessoa aprovou", () => {
      m.completed = [...m.completed, "modelo"];
      render(<EtapaPreparando onConcluido={() => {}} />);
      expect(screen.getByText("As etapas que você aprovou")).toBeInTheDocument();
    });

    it("sem a marca, mas com o modelo guardado e o funil fechado (o último passo da aprovação falhou): também é o que a pessoa aprovou", () => {
      // O padrão do arquivo já tem `pipeline` fechada e não tem a marca `modelo`.
      expect(m.completed).toContain("pipeline");
      expect(m.completed).not.toContain("modelo");
      m.modelo = { areas: ["negocios", "contatos"], abre_em: "negocios" };
      render(<EtapaPreparando onConcluido={() => {}} />);
      expect(screen.getByText("As etapas que você aprovou")).toBeInTheDocument();
    });

    it("sem a marca e sem modelo guardado, o funil é o do setor", () => {
      render(<EtapaPreparando onConcluido={() => {}} />);
      expect(screen.getByText("As etapas do seu setor")).toBeInTheDocument();
    });

    it("o detalhe do funil vem das marcas do progresso", () => {
      m.completed = [...TROUXE, "funil:pipedrive"];
      render(<EtapaPreparando onConcluido={() => {}} />);
      expect(screen.getByText("As etapas que vieram do Pipedrive")).toBeInTheDocument();
    });
  });
});
