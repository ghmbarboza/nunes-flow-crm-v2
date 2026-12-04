import type { ImportRow } from "@/hooks/useImportacao";
import type { CrmProvider } from "@/hooks/useCrmConnections";
import { IMPORT_SOURCE_LABELS, type ImportKind, type ImportSource } from "@/lib/importacao";
import type {
  ContagemPorTipo,
  EstadoDaImportacao,
  OrigemDaImportacao,
  ResultadoPorTipo,
  ResumoDaImportacao,
  SituacaoDaImportacao,
} from "@/lib/importacaoTipos";

/**
 * Os textos e as contas da importação que a pessoa lê.
 */

const ONDE_VER = "Configurações › Importação › Histórico";

const CHAVE_DO_TIPO: Record<ImportKind, keyof ContagemPorTipo> = {
  contacts: "contatos",
  companies: "empresas",
  deals: "negocios",
  activities: "atividades",
};

/** Na ordem do texto: "1.180 contatos, 40 empresas e 230 negócios". */
const NOMES: [keyof ContagemPorTipo, string, string][] = [
  ["contatos", "contato", "contatos"],
  ["empresas", "empresa", "empresas"],
  ["negocios", "negócio", "negócios"],
  ["atividades", "atividade", "atividades"],
];

/** Linha presa em pending/processing de outra pessoa: pode estar rodando na aba dela. */
const PARADA_DE_OUTRA_PESSOA_MS = 2 * 60 * 60 * 1000;
/** O CRM grava uma linha por tipo; as do mesmo lote nascem a minutos uma da outra. */
const JANELA_DO_LOTE_MS = 30 * 60 * 1000;

/** O que entrou (criados + atualizados), por tipo. */
export function entraramDoResumo(r: ResumoDaImportacao): ContagemPorTipo {
  const c: ContagemPorTipo = { contatos: 0, empresas: 0, negocios: 0, atividades: 0 };
  for (const t of r.porTipo) {
    const chave = CHAVE_DO_TIPO[t.kind];
    if (chave) c[chave] += t.criados + t.atualizados;
  }
  return c;
}

/** Total de linhas ou registros com erro. */
export function errosDoResumo(r: ResumoDaImportacao): number {
  return r.porTipo.reduce((s, t) => s + t.erros, 0);
}

/** Linhas que já estavam aqui (os "skipped" da planilha). */
export function puladosDoResumo(r: ResumoDaImportacao): number {
  return r.porTipo.reduce((s, t) => s + (t.pulados ?? 0), 0);
}

/** 1180 → "1.180". */
export function numeroBr(n: number): string {
  const inteiro = Math.round(n);
  const sinal = inteiro < 0 ? "-" : "";
  return sinal + String(Math.abs(inteiro)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function plural(n: number, um: string, varios: string): string {
  return `${numeroBr(n)} ${n === 1 ? um : varios}`;
}

/** "a", "a e b", "a, b e c". */
function juntar(partes: string[]): string {
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;
}

/** "1.180 contatos, 40 empresas e 230 negócios" (só os tipos com algo; singular com 1). "" quando nada entrou. */
export function contagemEmTexto(c: ContagemPorTipo): string {
  return juntar(NOMES.filter(([k]) => c[k] > 0).map(([k, um, varios]) => plural(c[k], um, varios)));
}

/** "3 linhas" na planilha, "3 registros" no CRM. */
function errosEmTexto(r: ResumoDaImportacao, n: number): string {
  return r.origem.tipo === "crm" ? plural(n, "registro", "registros") : plural(n, "linha", "linhas");
}

/** A mensagem entra no meio da frase: sem o ponto final dela. */
function semPontoFinal(texto: string): string {
  return texto.trim().replace(/[.!?;:\s]+$/, "");
}

/** O andamento na barra do onboarding. null quando não há importação nesta aba. */
export function textoDaBarra(e: EstadoDaImportacao): string | null {
  switch (e.fase) {
    case "rodando":
      // O total do CRM é uma estimativa: se passar dele, "340 de 300" confundiria.
      if (e.total !== null && e.total > 0 && e.feitas <= e.total) return `Importando ${numeroBr(e.feitas)} de ${numeroBr(e.total)}`;
      return `Importando: ${plural(e.feitas, "registro", "registros")}`;
    case "concluida":
      return "Seus dados chegaram";
    case "falhou":
      return "A importação parou";
    default:
      return null;
  }
}

/**
 * Nada entrou. Com linhas que já estavam aqui, "Nada novo entrou" (reimportar
 * só completa o vazio); senão, com erros, o texto da spec; sem erros, a origem
 * não tinha o que trazer.
 */
function nadaEntrou(r: ResumoDaImportacao): string {
  const erros = errosDoResumo(r);
  const pulados = puladosDoResumo(r);
  if (pulados > 0) {
    if (erros > 0) {
      const ja = pulados === 1 ? "1 linha já estava aqui" : `${numeroBr(pulados)} linhas já estavam aqui`;
      return `Nada novo entrou: ${ja} e ${numeroBr(erros)} com erro. Veja o motivo em ${ONDE_VER}.`;
    }
    return pulados === 1 ? "Nada novo entrou: a linha já estava aqui." : `Nada novo entrou: as ${numeroBr(pulados)} linhas já estavam aqui.`;
  }
  if (erros > 0) return `Nada entrou: ${errosEmTexto(r, erros)} com erro. Veja o motivo em ${ONDE_VER}.`;
  return "Nada entrou: não havia registros para trazer.";
}

/** " 2 linhas já estavam aqui." depois da frase do que entrou; "" sem pulados. */
function jaEstavam(r: ResumoDaImportacao): string {
  const p = puladosDoResumo(r);
  if (p <= 0) return "";
  return p === 1 ? " 1 linha já estava aqui." : ` ${numeroBr(p)} linhas já estavam aqui.`;
}

/** O aviso (toast) quando a importação termina nesta aba. */
export function textoDoAviso(e: Extract<EstadoDaImportacao, { fase: "concluida" | "falhou" }>): string {
  if (e.fase === "falhou") {
    const msg = semPontoFinal(e.mensagem);
    return `A importação parou no meio${msg ? `: ${msg}` : ""}. Veja o que entrou em ${ONDE_VER}.`;
  }
  const contagem = contagemEmTexto(entraramDoResumo(e.resumo));
  if (!contagem) return nadaEntrou(e.resumo);
  const erros = errosDoResumo(e.resumo);
  const comErro = erros > 0 ? ` ${errosEmTexto(e.resumo, erros)} com erro: veja em ${ONDE_VER}.` : "";
  return `Seus dados terminaram de chegar: ${contagem}.${jaEstavam(e.resumo)}${comErro}`;
}

function linhaDeConcluida(r: ResumoDaImportacao): string {
  const contagem = contagemEmTexto(entraramDoResumo(r));
  if (!contagem) return nadaEntrou(r);
  const erros = errosDoResumo(r);
  const comErro = erros > 0 ? ` ${errosEmTexto(r, erros)} com erro: veja o motivo em ${ONDE_VER}.` : "";
  return `Entraram ${contagem}.${jaEstavam(r)}${comErro}`;
}

const LINHA_PAROU = `A importação parou no meio. Veja o que entrou em ${ONDE_VER}.`;

/**
 * A linha do preparo. Vale o motor desta aba; sem ele (a aba recarregou, outro
 * aparelho), o último lote lido do banco. null quando não houve importação.
 */
export function linhaDoPreparo(
  e: EstadoDaImportacao,
  doBanco: { resumo: ResumoDaImportacao; situacao: SituacaoDaImportacao } | null,
): string | null {
  if (e.fase === "rodando") return "Seus dados ainda estão chegando. Termina sozinho, e eu aviso quando acabar.";
  if (e.fase === "concluida") return linhaDeConcluida(e.resumo);
  if (e.fase === "falhou") return LINHA_PAROU;
  if (!doBanco) return null;
  switch (doBanco.situacao) {
    case "concluida":
      return linhaDeConcluida(doBanco.resumo);
    case "falhou":
    case "parou":
      return LINHA_PAROU;
    case "andamento":
      return "Seus dados ainda estão chegando. Acompanhe em Configurações › Importação.";
    default:
      return null;
  }
}

/** Como a linha de `imports` aparece no Histórico. */
export function situacaoDaImportacao(
  imp: Pick<ImportRow, "status" | "created_at" | "created_by" | "id">,
  ctx: { rodandoAqui: ReadonlySet<string>; euId: string | null; agora: number },
): SituacaoDaImportacao {
  if (imp.status === "undone") return "desfeita";
  if (imp.status === "completed") return "concluida";
  if (imp.status === "failed") return "falhou";
  // pending/processing: só a aba que roda sabe se ainda roda.
  if (ctx.rodandoAqui.has(imp.id)) return "andamento";
  // Minha e não roda aqui: a aba que rodava fechou (a importação vive no navegador).
  if (ctx.euId && imp.created_by === ctx.euId) return "parou";
  // De outra pessoa: pode estar rodando na aba dela. Só depois de 2 h é dada como parada.
  const criada = Date.parse(imp.created_at);
  if (Number.isFinite(criada) && ctx.agora - criada >= PARADA_DE_OUTRA_PESSOA_MS) return "parou";
  return "andamento";
}

function numeroDe(stats: unknown, chave: string): number {
  if (!stats || typeof stats !== "object") return 0;
  const v = Number((stats as Record<string, unknown>)[chave]);
  return Number.isFinite(v) ? v : 0;
}

/**
 * A empresa já trouxe dados: alguma importação que não foi desfeita e em que
 * algo entrou (criados + atualizados), qualquer que seja o status. Pendente ou
 * em andamento sem nada entrado não conta (uma aba que fechou antes do 1º lote
 * deixa a linha presa); quem precisa soma o motor desta aba.
 */
export function temDadosImportados(imports: Pick<ImportRow, "status" | "stats">[]): boolean {
  return imports.some((i) => i.status !== "undone" && numeroDe(i.stats, "created") + numeroDe(i.stats, "updated") > 0);
}

/** O relatório "linha;erro" que a planilha grava ao terminar (até 50, para a lista). */
function errosDoRelatorio(relatorio: string | null): { row_number: number; error: string }[] {
  if (!relatorio || !relatorio.startsWith("linha;erro")) return [];
  const erros: { row_number: number; error: string }[] = [];
  for (const linha of relatorio.split("\n").slice(1)) {
    const corte = linha.indexOf(";");
    if (corte < 0) continue;
    const n = Number(linha.slice(0, corte));
    if (!Number.isFinite(n)) continue;
    erros.push({ row_number: n, error: linha.slice(corte + 1) });
    if (erros.length >= 50) break;
  }
  return erros;
}

/** Só a sincronização do CRM grava connection_id; uma planilha exportada do Pipedrive é planilha. */
function origemDaLinha(imp: ImportRow): OrigemDaImportacao {
  if (imp.connection_id) {
    return { tipo: "crm", provedor: imp.source as CrmProvider, nome: IMPORT_SOURCE_LABELS[imp.source as ImportSource] ?? imp.source };
  }
  return { tipo: "planilha", arquivo: imp.file_name ?? "" };
}

/** A situação do lote é a pior entre as linhas, nesta ordem. */
const PRIORIDADE: SituacaoDaImportacao[] = ["andamento", "parou", "falhou", "concluida", "desfeita"];

/** O último lote do banco (o CRM grava uma linha por tipo), resumido. null sem importação válida. */
export function resumoDoUltimoLote(
  imports: ImportRow[],
  ctx: { rodandoAqui: ReadonlySet<string>; euId: string | null; agora: number },
): { resumo: ResumoDaImportacao; situacao: SituacaoDaImportacao } | null {
  const validas = imports.filter((i) => i.status !== "undone");
  if (!validas.length) return null;
  const quando = (i: ImportRow) => Date.parse(i.created_at) || 0;
  // Não confia na ordem da lista: a mais nova pela data de criação.
  const ultima = validas.reduce((a, b) => (quando(b) > quando(a) ? b : a));

  let lote = [ultima];
  if (ultima.connection_id) {
    const fim = quando(ultima);
    // Do mesmo tipo fica só a mais nova: duas sincronizações seguidas não somam.
    const maisNovaDoTipo = new Map<string, ImportRow>();
    for (const i of validas) {
      if (i.connection_id !== ultima.connection_id || quando(i) > fim || fim - quando(i) > JANELA_DO_LOTE_MS) continue;
      const atual = maisNovaDoTipo.get(i.kind);
      if (!atual || quando(i) > quando(atual)) maisNovaDoTipo.set(i.kind, i);
    }
    lote = [...maisNovaDoTipo.values()].sort((a, b) => quando(a) - quando(b));
  }

  const porTipo: ResultadoPorTipo[] = lote.map((i) => ({
    kind: i.kind as ImportKind,
    importId: i.id,
    total: numeroDe(i.stats, "total"),
    criados: numeroDe(i.stats, "created"),
    atualizados: numeroDe(i.stats, "updated"),
    erros: numeroDe(i.stats, "error"),
    pulados: numeroDe(i.stats, "skipped"),
  }));
  const situacoes = lote.map((i) => situacaoDaImportacao(i, ctx));
  const situacao = PRIORIDADE.find((s) => situacoes.includes(s)) ?? "concluida";
  const origem = origemDaLinha(ultima);
  return {
    resumo: {
      origem,
      porTipo,
      errosPorLinha: origem.tipo === "planilha" && ultima.status === "completed" ? errosDoRelatorio(ultima.error_report) : [],
    },
    situacao,
  };
}
