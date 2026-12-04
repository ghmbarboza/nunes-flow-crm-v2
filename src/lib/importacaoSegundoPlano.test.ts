import { describe, expect, it, vi } from "vitest";
import {
  FalhaNoMeio,
  criarMotorDeImportacao,
  rodarPlanilha,
  sincronizarCrm,
  type PortasDaImportacao,
  type RespostaDaSincronizacao,
  type RespostaDoLote,
} from "./importacaoSegundoPlano";
import type { EstadoDaImportacao, PlanoDaPlanilha, PlanoDoCrm } from "./importacaoTipos";

function planilha(linhas: number, extra: Partial<PlanoDaPlanilha> = {}): PlanoDaPlanilha {
  return {
    tipo: "planilha",
    kind: "contacts",
    source: "csv",
    fileName: "clientes.csv",
    headers: ["Nome", "Email"],
    rows: Array.from({ length: linhas }, (_, i) => [`Pessoa ${i + 1}`, `p${i + 1}@x.com`]),
    lineNumbers: Array.from({ length: linhas }, (_, i) => i + 2),
    mapping: { 0: "name", 1: "email" },
    stages: {},
    funil: null,
    ...extra,
  };
}

function crm(extra: Partial<PlanoDoCrm> = {}): PlanoDoCrm {
  return {
    tipo: "crm",
    connectionId: "cx1",
    provedor: "pipedrive",
    nome: "Pipedrive",
    kinds: ["companies", "contacts", "deals"],
    stageMap: { Proposta: "s2" },
    funil: null,
    totalEsperado: 7,
    ...extra,
  };
}

/** Uma import-run de mentira: cada linha entra, salvo as da lista de erro. */
function portasDaPlanilha(opcoes: { errosNasLinhas?: number[]; quebraNoLote?: number } = {}) {
  let lote = 0;
  const portas: PortasDaImportacao = {
    criarImportacao: vi.fn(async () => "imp1"),
    enviarLote: vi.fn(async (_id: string, linhas: { row_number: number; data: Record<string, string> }[]): Promise<RespostaDoLote> => {
      lote += 1;
      if (opcoes.quebraNoLote === lote) throw new Error("Falha ao importar.");
      const results = linhas.map((l) =>
        opcoes.errosNasLinhas?.includes(l.row_number)
          ? { row_number: l.row_number, status: "error", error: "e-mail inválido; confira" }
          : { row_number: l.row_number, status: "created" },
      );
      const error = results.filter((r) => r.status === "error").length;
      return { created: linhas.length - error, updated: 0, skipped: 0, error, results };
    }),
    atualizarContas: vi.fn(async () => {}),
    fecharImportacao: vi.fn(async () => {}),
    sincronizar: vi.fn(async () => {
      throw new Error("não usa");
    }),
  };
  return portas;
}

/** Um crm-connect de mentira: páginas por tipo, com o total acumulado do tipo, como a function devolve. */
function portasDoCrm(paginas: Record<string, number[]>, quebra?: { kind: string; pagina: number }) {
  const chamadas: Record<string, unknown>[] = [];
  const pagina: Record<string, number> = {};
  const acumulado: Record<string, number> = {};
  const portas: PortasDaImportacao = {
    criarImportacao: vi.fn(),
    enviarLote: vi.fn(),
    atualizarContas: vi.fn(),
    fecharImportacao: vi.fn(),
    sincronizar: vi.fn(async (body: Record<string, unknown>): Promise<RespostaDaSincronizacao> => {
      chamadas.push(body);
      const kind = String(body.kind);
      const n = (pagina[kind] = (pagina[kind] ?? 0) + 1);
      if (quebra && quebra.kind === kind && quebra.pagina === n) throw new Error("O CRM não respondeu.");
      const tamanho = paginas[kind][n - 1];
      acumulado[kind] = (acumulado[kind] ?? 0) + tamanho;
      const done = n === paginas[kind].length;
      return {
        import_id: `imp-${kind}`, next_cursor: done ? null : `c${n}`, row_offset: acumulado[kind], done,
        total: acumulado[kind], created: acumulado[kind], updated: 0, error: 0,
      };
    }),
  };
  return { portas, chamadas };
}

/** Espera o motor sair de "rodando". */
async function fim(motor: ReturnType<typeof criarMotorDeImportacao>): Promise<EstadoDaImportacao> {
  for (let i = 0; i < 100 && motor.estado().fase === "rodando"; i++) await new Promise((r) => setTimeout(r, 0));
  return motor.estado();
}

describe("rodarPlanilha", () => {
  it("manda lotes de 50, avisa o progresso a cada lote e fecha com as contas", async () => {
    const portas = portasDaPlanilha();
    const progresso: [number, number, string][] = [];
    const r = await rodarPlanilha(portas, planilha(120), (f, t, id) => progresso.push([f, t, id]));

    expect(portas.criarImportacao).toHaveBeenCalledWith({
      kind: "contacts", source: "csv", fileName: "clientes.csv",
      mapping: { columns: { 0: "name", 1: "email" }, stages: {}, headers: ["Nome", "Email"] },
    });
    const lotes = vi.mocked(portas.enviarLote).mock.calls;
    expect(lotes.map(([, l]) => l.length)).toEqual([50, 50, 20]);
    expect(lotes[0][1][0]).toEqual({ row_number: 2, data: { name: "Pessoa 1", email: "p1@x.com" } });
    expect(lotes[2][1][19].row_number).toBe(121);
    expect(progresso).toEqual([[0, 120, "imp1"], [50, 120, "imp1"], [100, 120, "imp1"], [120, 120, "imp1"]]);
    expect(r).toEqual({ importId: "imp1", created: 120, updated: 0, skipped: 0, error: 0, erros: [] });
    expect(portas.fecharImportacao).toHaveBeenCalledWith("imp1", expect.objectContaining({
      status: "completed", stats: { total: 120, created: 120, updated: 0, skipped: 0, error: 0 }, error_report: null,
    }));
  });

  it("depois de cada lote grava as contas até ali, sem mudar o status (o último fica com o fechamento)", async () => {
    const portas = portasDaPlanilha({ errosNasLinhas: [3] });
    await rodarPlanilha(portas, planilha(120), () => {});
    expect(vi.mocked(portas.atualizarContas).mock.calls).toEqual([
      ["imp1", { total: 120, created: 49, updated: 0, skipped: 0, error: 1 }],
      ["imp1", { total: 120, created: 99, updated: 0, skipped: 0, error: 1 }],
    ]);
    // A gravação das contas vem antes do lote seguinte.
    const ordem = (fn: unknown) => vi.mocked(fn as (...a: unknown[]) => unknown).mock.invocationCallOrder;
    expect(ordem(portas.atualizarContas)[0]).toBeLessThan(ordem(portas.enviarLote)[1]);
  });

  it("se gravar as contas falhar, a importação segue", async () => {
    const portas = portasDaPlanilha();
    portas.atualizarContas = vi.fn(async () => {
      throw new Error("sem rede");
    });
    const r = await rodarPlanilha(portas, planilha(120), () => {});
    expect(r.created).toBe(120);
    expect(vi.mocked(portas.fecharImportacao).mock.calls[0][1].status).toBe("completed");
  });

  it("falha no meio: as contas do lote que passou já estão no banco", async () => {
    const portas = portasDaPlanilha({ quebraNoLote: 2 });
    await rodarPlanilha(portas, planilha(120), () => {}).catch(() => {});
    expect(portas.atualizarContas).toHaveBeenCalledWith("imp1", { total: 120, created: 50, updated: 0, skipped: 0, error: 0 });
  });

  it("grava o relatório linha;erro sem o ponto e vírgula do motivo", async () => {
    const portas = portasDaPlanilha({ errosNasLinhas: [3, 60] });
    const r = await rodarPlanilha(portas, planilha(70), () => {});
    expect(r.erros).toEqual([{ row_number: 3, error: "e-mail inválido; confira" }, { row_number: 60, error: "e-mail inválido; confira" }]);
    const patch = vi.mocked(portas.fecharImportacao).mock.calls[0][1];
    expect(patch.error_report).toBe("linha;erro\n3;e-mail inválido, confira\n60;e-mail inválido, confira");
    expect(patch.stats).toEqual({ total: 70, created: 68, updated: 0, skipped: 0, error: 2 });
  });

  it("falha no meio: fecha como failed com as contas até ali e guarda o que entrou", async () => {
    const portas = portasDaPlanilha({ quebraNoLote: 2 });
    const erro = await rodarPlanilha(portas, planilha(120), () => {}).catch((e) => e);
    expect(erro).toBeInstanceOf(FalhaNoMeio);
    expect(erro.message).toBe("Falha ao importar.");
    expect(erro.causa).toBeInstanceOf(Error);
    expect(erro.parcial).toMatchObject({ importId: "imp1", created: 50, feitas: 50 });
    // Sem regravar as contas: o atualizarContas do lote que passou e o servidor já gravaram.
    expect(portas.fecharImportacao).toHaveBeenCalledWith("imp1", { status: "failed", error_report: "Falha ao importar." });
    expect(vi.mocked(portas.fecharImportacao).mock.calls[0][1]).not.toHaveProperty("stats");
  });
});

describe("sincronizarCrm", () => {
  it("roda os tipos na ordem do plano, página a página até done, somando os registros", async () => {
    const { portas, chamadas } = portasDoCrm({ companies: [2], contacts: [2, 1], deals: [2] });
    const progresso: [number, string[]][] = [];
    const r = await sincronizarCrm(portas, crm(), (n, ids) => progresso.push([n, ids]));

    expect(chamadas.map((c) => c.kind)).toEqual(["companies", "contacts", "contacts", "deals"]);
    expect(chamadas[0]).toEqual({ action: "sync", connection_id: "cx1", kind: "companies", stage_map: { Proposta: "s2" } });
    // A segunda página do tipo continua de onde a primeira parou.
    expect(chamadas[2]).toMatchObject({ import_id: "imp-contacts", cursor: "c1", row_offset: 2 });
    expect(progresso).toEqual([
      [2, ["imp-companies"]],
      [4, ["imp-companies", "imp-contacts"]],
      [5, ["imp-companies", "imp-contacts"]],
      [7, ["imp-companies", "imp-contacts", "imp-deals"]],
    ]);
    expect(r.map((t) => [t.kind, t.importId, t.total, t.created])).toEqual([
      ["companies", "imp-companies", 2, 2],
      ["contacts", "imp-contacts", 3, 3],
      ["deals", "imp-deals", 2, 2],
    ]);
  });

  it("falha no meio guarda os tipos que terminaram e o que entrou do tipo atual", async () => {
    const { portas } = portasDoCrm({ companies: [2], contacts: [2, 1], deals: [2] }, { kind: "contacts", pagina: 2 });
    const erro = await sincronizarCrm(portas, crm(), () => {}).catch((e) => e);
    expect(erro).toBeInstanceOf(FalhaNoMeio);
    expect(erro.message).toBe("O CRM não respondeu.");
    expect(erro.parcial.map((t: { kind: string; created: number }) => [t.kind, t.created])).toEqual([["companies", 2], ["contacts", 2]]);
    // Só o tipo em curso vai marcado como parado.
    expect(erro.parcial.map((t: { parou?: boolean }) => !!t.parou)).toEqual([false, true]);
  });
});

describe("motor da importação", () => {
  it("planilha: rodando com o andamento e depois concluída com o resumo", async () => {
    const motor = criarMotorDeImportacao(portasDaPlanilha({ errosNasLinhas: [5] }));
    const vistos: EstadoDaImportacao[] = [];
    motor.assinar((e) => vistos.push(e));

    expect(motor.iniciar(planilha(60))).toBe(true);
    expect(motor.estado()).toEqual({ fase: "rodando", origem: { tipo: "planilha", arquivo: "clientes.csv" }, feitas: 0, total: 60, importIds: [] });
    const e = await fim(motor);

    const andamento = vistos.filter((v) => v.fase === "rodando").map((v) => v.fase === "rodando" && [v.feitas, v.importIds]);
    expect(andamento).toEqual([[0, []], [0, ["imp1"]], [50, ["imp1"]], [60, ["imp1"]]]);
    expect(e).toEqual({
      fase: "concluida",
      resumo: {
        origem: { tipo: "planilha", arquivo: "clientes.csv" },
        porTipo: [{ kind: "contacts", importId: "imp1", total: 60, criados: 59, atualizados: 0, erros: 1, pulados: 0 }],
        errosPorLinha: [{ row_number: 5, error: "e-mail inválido; confira" }],
      },
    });
  });

  it("recusa um segundo iniciar enquanto roda, e nada muda", async () => {
    const motor = criarMotorDeImportacao(portasDaPlanilha());
    expect(motor.iniciar(planilha(10))).toBe(true);
    const antes = motor.estado();
    expect(motor.iniciar(crm())).toBe(false);
    expect(motor.estado()).toBe(antes);
    await fim(motor);
    // Terminou: pode começar outra.
    expect(motor.iniciar(planilha(3))).toBe(true);
    await fim(motor);
  });

  it("planilha que falha no meio: falhou com o que entrou e a mensagem", async () => {
    const motor = criarMotorDeImportacao(portasDaPlanilha({ quebraNoLote: 3 }));
    motor.iniciar(planilha(130));
    const e = await fim(motor);
    expect(e.fase).toBe("falhou");
    if (e.fase !== "falhou") return;
    expect(e.mensagem).toBe("Falha ao importar.");
    expect(e.resumo.porTipo).toEqual([{ kind: "contacts", importId: "imp1", total: 100, criados: 100, atualizados: 0, erros: 0, pulados: 0 }]);
  });

  it("planilha que nem cria a importação: falhou sem nada no resumo", async () => {
    const portas = portasDaPlanilha();
    portas.criarImportacao = vi.fn(async () => {
      throw { message: "permission denied for table imports" };
    });
    const motor = criarMotorDeImportacao(portas);
    motor.iniciar(planilha(10));
    const e = await fim(motor);
    expect(e).toEqual({ fase: "falhou", resumo: { origem: { tipo: "planilha", arquivo: "clientes.csv" }, porTipo: [], errosPorLinha: [] }, mensagem: "permission denied for table imports" });
  });

  it("CRM: feitas soma os tipos, total é o esperado, e o resumo tem um resultado por tipo", async () => {
    const { portas } = portasDoCrm({ companies: [2], contacts: [2, 1], deals: [2] });
    const motor = criarMotorDeImportacao(portas);
    const vistos: EstadoDaImportacao[] = [];
    motor.assinar((e) => vistos.push(e));
    motor.iniciar(crm());
    const e = await fim(motor);
    const andamento = vistos.flatMap((v) => (v.fase === "rodando" ? [[v.feitas, v.total]] : []));
    expect(andamento).toEqual([[0, 7], [2, 7], [4, 7], [5, 7], [7, 7]]);
    expect(e.fase).toBe("concluida");
    if (e.fase !== "concluida") return;
    expect(e.resumo.origem).toEqual({ tipo: "crm", provedor: "pipedrive", nome: "Pipedrive" });
    expect(e.resumo.porTipo.map((t) => [t.kind, t.criados])).toEqual([["companies", 2], ["contacts", 3], ["deals", 2]]);
    expect(e.resumo.errosPorLinha).toEqual([]);
  });

  it("CRM que falha no meio: falhou com os tipos que entraram", async () => {
    const { portas } = portasDoCrm({ companies: [2], contacts: [2], deals: [2] }, { kind: "deals", pagina: 1 });
    const motor = criarMotorDeImportacao(portas);
    motor.iniciar(crm());
    const e = await fim(motor);
    expect(e.fase).toBe("falhou");
    if (e.fase !== "falhou") return;
    expect(e.mensagem).toBe("O CRM não respondeu.");
    expect(e.resumo.porTipo.map((t) => [t.kind, t.criados])).toEqual([["companies", 2], ["contacts", 2]]);
    // Caiu na 1ª página dos negócios: nenhum tipo do resumo parou no meio.
    expect(e.resumo.porTipo.some((t) => t.parou)).toBe(false);
  });

  it("CRM que falha no meio de um tipo: o resumo marca esse tipo como parado", async () => {
    const { portas } = portasDoCrm({ companies: [2], contacts: [2, 1], deals: [2] }, { kind: "contacts", pagina: 2 });
    const motor = criarMotorDeImportacao(portas);
    motor.iniciar(crm());
    const e = await fim(motor);
    if (e.fase !== "falhou") throw new Error("devia falhar");
    expect(e.resumo.porTipo).toEqual([
      { kind: "companies", importId: "imp-companies", total: 2, criados: 2, atualizados: 0, erros: 0, pulados: 0 },
      { kind: "contacts", importId: "imp-contacts", total: 2, criados: 2, atualizados: 0, erros: 0, pulados: 0, parou: true },
    ]);
  });

  it("limpar volta a parada só depois de terminar; assinar devolve o cancelamento", async () => {
    const motor = criarMotorDeImportacao(portasDaPlanilha());
    const ouvinte = vi.fn();
    const cancelar = motor.assinar(ouvinte);
    motor.iniciar(planilha(5));
    motor.limpar();
    expect(motor.estado().fase).toBe("rodando");
    await fim(motor);
    expect(motor.estado().fase).toBe("concluida");
    cancelar();
    const chamadas = ouvinte.mock.calls.length;
    motor.limpar();
    expect(motor.estado()).toEqual({ fase: "parada" });
    expect(ouvinte).toHaveBeenCalledTimes(chamadas);
  });

  it("um ouvinte que quebra não derruba a importação", async () => {
    const erroNoConsole = vi.spyOn(console, "error").mockImplementation(() => {});
    const motor = criarMotorDeImportacao(portasDaPlanilha());
    motor.assinar(() => {
      throw new Error("tela quebrou");
    });
    motor.iniciar(planilha(5));
    expect((await fim(motor)).fase).toBe("concluida");
    erroNoConsole.mockRestore();
  });
});
