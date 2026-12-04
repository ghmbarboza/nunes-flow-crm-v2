import { linhaParaRegistro, type ImportKind, type ImportSource } from "@/lib/importacao";
import type {
  EstadoDaImportacao,
  OrigemDaImportacao,
  PlanoDaPlanilha,
  PlanoDeImportacao,
  PlanoDoCrm,
  ResultadoPorTipo,
  ResumoDaImportacao,
} from "@/lib/importacaoTipos";

/**
 * O motor da importação em segundo plano: um por aba, independente de tela.
 * O laço é o de hoje (lotes de 50 linhas para a import-run; páginas do
 * crm-connect até `done`), só que fora dos componentes: a pessoa segue no
 * onboarding ou na plataforma e a importação continua enquanto a aba estiver
 * aberta.
 */

export interface RespostaDoLote {
  created: number;
  updated: number;
  skipped: number;
  error: number;
  results: { row_number: number; status: string; error?: string }[];
}

export interface RespostaDaSincronizacao {
  import_id: string;
  next_cursor: string | null;
  row_offset: number;
  done: boolean;
  total: number;
  created: number;
  updated: number;
  error: number;
}

/** O mundo de fora, injetado: os testes passam um objeto de mentira. */
export interface PortasDaImportacao {
  /** Cria a linha de `imports` da planilha e devolve o id. */
  criarImportacao(p: { kind: ImportKind; source: ImportSource; fileName: string; mapping: unknown }): Promise<string>;
  /** Um lote para a function import-run. */
  enviarLote(importId: string, linhas: { row_number: number; data: Record<string, string> }[]): Promise<RespostaDoLote>;
  /** Grava as contas até aqui na linha de `imports`, sem mudar o status: se a aba fechar no meio, o banco diz o que entrou. */
  atualizarContas(importId: string, stats: Record<string, number>): Promise<void>;
  /** Fecha a linha de `imports` da planilha com as contas e o relatório de erros. */
  fecharImportacao(
    importId: string,
    // Sem `stats` na falha: as contas já foram gravadas lote a lote (e pelo servidor); regravar podia diminuí-las.
    patch: { status: "completed" | "failed"; stats?: Record<string, number>; error_report: string | null; completed_at?: string },
  ): Promise<void>;
  /** Uma página do crm-connect (action "sync"). */
  sincronizar(body: Record<string, unknown>): Promise<RespostaDaSincronizacao>;
}

export interface MotorDeImportacao {
  estado(): EstadoDaImportacao;
  /** Avisa a cada mudança de estado. Devolve o cancelamento. */
  assinar(fn: (e: EstadoDaImportacao) => void): () => void;
  /** Começa a rodar o plano. false (e nada muda) se já houver uma rodando. */
  iniciar(plano: PlanoDeImportacao): boolean;
  /** Volta a "parada" quando não está rodando (concluída ou falha já lidas). */
  limpar(): void;
}

// 50 linhas por chamada: cabe folgado no limite de 150 s da function mesmo com
// negócios e atividades, que são processados em série.
const LOTE = 50;

type ResultadoDaPlanilha = Awaited<ReturnType<typeof rodarPlanilha>>;
type ResultadoDoCrm = Awaited<ReturnType<typeof sincronizarCrm>>;

/**
 * A falha no meio de um laço. A mensagem é a do erro original (quem chama hoje
 * mostra `e.message`); `parcial` guarda o que entrou até ali, para o resumo.
 */
export class FalhaNoMeio<T> extends Error {
  constructor(
    readonly causa: unknown,
    readonly parcial: T,
  ) {
    super(mensagemDoErro(causa));
    this.name = "FalhaNoMeio";
  }
}

/** O erro do Postgrest não é um Error, mas tem `message`. */
export function mensagemDoErro(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") return (e as { message: string }).message;
  return String(e);
}

/** O laço da planilha (o mesmo do useRunImport de hoje). */
export async function rodarPlanilha(
  portas: PortasDaImportacao,
  plano: PlanoDaPlanilha,
  aoProgresso: (feitas: number, total: number, importId: string) => void,
): Promise<{ importId: string; created: number; updated: number; skipped: number; error: number; erros: { row_number: number; error: string }[] }> {
  const importId = await portas.criarImportacao({
    kind: plano.kind,
    source: plano.source,
    fileName: plano.fileName,
    mapping: { columns: plano.mapping, stages: plano.stages, headers: plano.headers },
  });
  const linhas = plano.rows.length;
  // Avisa já com 0: o id entra em "rodando aqui" antes do primeiro lote, e o Histórico não a dá como parada.
  aoProgresso(0, linhas, importId);

  const total = { created: 0, updated: 0, skipped: 0, error: 0 };
  const erros: { row_number: number; error: string }[] = [];
  let feitas = 0;
  try {
    for (let i = 0; i < linhas; i += LOTE) {
      const fatia = plano.rows.slice(i, i + LOTE).map((row, j) => ({
        row_number: plano.lineNumbers[i + j] ?? i + j + 2,
        data: linhaParaRegistro(plano.headers, plano.mapping, row),
      }));
      const r = await portas.enviarLote(importId, fatia);
      total.created += r.created ?? 0;
      total.updated += r.updated ?? 0;
      total.skipped += r.skipped ?? 0;
      total.error += r.error ?? 0;
      for (const x of r.results ?? []) {
        if (x.status === "error") erros.push({ row_number: x.row_number, error: x.error ?? "erro" });
      }
      feitas = Math.min(linhas, i + LOTE);
      // O último lote não precisa: o fechamento grava as mesmas contas. Se a
      // gravação falhar, a importação segue (as contas são só um registro).
      if (feitas < linhas) await portas.atualizarContas(importId, { total: linhas, ...total }).catch(() => {});
      aoProgresso(feitas, linhas, importId);
    }
    const relatorio = erros.length ? ["linha;erro", ...erros.map((e) => `${e.row_number};${e.error.replace(/;/g, ",")}`)].join("\n") : null;
    await portas.fecharImportacao(importId, {
      status: "completed", stats: { total: linhas, ...total }, error_report: relatorio, completed_at: new Date().toISOString(),
    });
  } catch (e) {
    // Fecha como falha só com o status e o motivo: as contas já estão no banco
    // (o atualizarContas de cada lote e o servidor). Se nem isso der, vale o erro original.
    await portas.fecharImportacao(importId, { status: "failed", error_report: mensagemDoErro(e) }).catch(() => {});
    const parcial: ResultadoDaPlanilha & { feitas: number } = { importId, ...total, erros, feitas };
    throw new FalhaNoMeio(e, parcial);
  }
  return { importId, ...total, erros };
}

/** O laço do CRM (o mesmo do useSyncCrm de hoje), um tipo depois do outro. */
export async function sincronizarCrm(
  portas: PortasDaImportacao,
  plano: PlanoDoCrm,
  aoProgresso: (registros: number, importIds: string[]) => void,
): Promise<{ kind: PlanoDoCrm["kinds"][number]; importId: string; total: number; created: number; updated: number; error: number; parou?: true }[]> {
  const feitos: ResultadoDoCrm = [];
  const importIds: string[] = [];
  // O total de cada resposta é o acumulado do tipo; os tipos anteriores somam por fora.
  let anteriores = 0;
  for (const kind of plano.kinds) {
    let cursor: string | null = null;
    let importId = "";
    let offset = 0;
    let ultima: RespostaDaSincronizacao | null = null;
    try {
      do {
        ultima = await portas.sincronizar({
          action: "sync", connection_id: plano.connectionId, kind, stage_map: plano.stageMap,
          ...(importId ? { import_id: importId, cursor, row_offset: offset } : {}),
        });
        if (!importId) importIds.push(ultima.import_id);
        importId = ultima.import_id;
        cursor = ultima.next_cursor;
        offset = ultima.row_offset;
        aoProgresso(anteriores + (ultima.total ?? 0), [...importIds]);
      } while (!ultima.done);
    } catch (e) {
      const parcial = [...feitos];
      // O tipo em curso vai marcado: as contas são da última página boa, e a linha não tem desfazer.
      if (ultima) parcial.push({ kind, importId, total: ultima.total, created: ultima.created, updated: ultima.updated, error: ultima.error, parou: true });
      throw new FalhaNoMeio(e, parcial);
    }
    feitos.push({ kind, importId, total: ultima.total, created: ultima.created, updated: ultima.updated, error: ultima.error });
    anteriores += ultima.total ?? 0;
  }
  return feitos;
}

function origemDoPlano(plano: PlanoDeImportacao): OrigemDaImportacao {
  return plano.tipo === "planilha"
    ? { tipo: "planilha", arquivo: plano.fileName }
    : { tipo: "crm", provedor: plano.provedor, nome: plano.nome };
}

function resumoDaPlanilha(origem: OrigemDaImportacao, plano: PlanoDaPlanilha, r: ResultadoDaPlanilha, processadas: number): ResumoDaImportacao {
  return {
    origem,
    porTipo: [{ kind: plano.kind, importId: r.importId, total: processadas, criados: r.created, atualizados: r.updated, erros: r.error, pulados: r.skipped }],
    errosPorLinha: r.erros.slice(0, 50),
  };
}

function resumoDoCrm(origem: OrigemDaImportacao, r: ResultadoDoCrm): ResumoDaImportacao {
  const porTipo: ResultadoPorTipo[] = r.map((t) => ({
    kind: t.kind, importId: t.importId, total: t.total, criados: t.created, atualizados: t.updated, erros: t.error, pulados: 0,
    ...(t.parou ? { parou: true } : {}),
  }));
  return { origem, porTipo, errosPorLinha: [] };
}

export function criarMotorDeImportacao(portas: PortasDaImportacao): MotorDeImportacao {
  let atual: EstadoDaImportacao = { fase: "parada" };
  const ouvintes = new Set<(e: EstadoDaImportacao) => void>();

  const mudar = (e: EstadoDaImportacao) => {
    atual = e;
    // Cópia: um ouvinte pode se cancelar enquanto é avisado. Um ouvinte que
    // quebra não pode virar falha da importação nem calar os outros.
    for (const fn of [...ouvintes]) {
      try {
        fn(e);
      } catch (erro) {
        console.error("Importação: um ouvinte do motor falhou.", erro);
      }
    }
  };

  const andamento = (origem: OrigemDaImportacao, feitas: number, total: number | null, importIds: string[]) =>
    mudar({ fase: "rodando", origem, feitas, total, importIds });

  async function rodar(plano: PlanoDeImportacao, origem: OrigemDaImportacao) {
    if (plano.tipo === "planilha") {
      try {
        const r = await rodarPlanilha(portas, plano, (feitas, total, importId) => andamento(origem, feitas, total, [importId]));
        mudar({ fase: "concluida", resumo: resumoDaPlanilha(origem, plano, r, plano.rows.length) });
      } catch (e) {
        const parcial = e instanceof FalhaNoMeio ? (e.parcial as ResultadoDaPlanilha & { feitas: number }) : null;
        const resumo: ResumoDaImportacao = parcial
          ? resumoDaPlanilha(origem, plano, parcial, parcial.feitas)
          : { origem, porTipo: [], errosPorLinha: [] };
        mudar({ fase: "falhou", resumo, mensagem: mensagemDoErro(e) });
      }
      return;
    }
    try {
      const r = await sincronizarCrm(portas, plano, (registros, importIds) => andamento(origem, registros, plano.totalEsperado, importIds));
      mudar({ fase: "concluida", resumo: resumoDoCrm(origem, r) });
    } catch (e) {
      const parcial = e instanceof FalhaNoMeio ? (e.parcial as ResultadoDoCrm) : [];
      mudar({ fase: "falhou", resumo: resumoDoCrm(origem, parcial), mensagem: mensagemDoErro(e) });
    }
  }

  return {
    estado: () => atual,
    assinar(fn) {
      ouvintes.add(fn);
      return () => {
        ouvintes.delete(fn);
      };
    },
    iniciar(plano) {
      if (atual.fase === "rodando") return false;
      const origem = origemDoPlano(plano);
      andamento(origem, 0, plano.tipo === "planilha" ? plano.rows.length : plano.totalEsperado, []);
      void rodar(plano, origem);
      return true;
    },
    limpar() {
      if (atual.fase === "rodando" || atual.fase === "parada") return;
      mudar({ fase: "parada" });
    },
  };
}
