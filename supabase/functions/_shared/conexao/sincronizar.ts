// Rodada de sincronização de UMA conexão (módulo puro).
//
// Quem chama já pegou e travou a conexão pela RPC
// pegar_conexoes_para_sincronizar (sincronizando_ate = agora + 180 s e a
// cerca sincronizando_por = um id novo). Aqui:
// - áreas na ordem clientes, produtos, estoque (só as liberadas em
//   liberacoes.ver e que a receita sabe ler; "estoque" anda junto com
//   "produtos");
// - continua do cursor guardado em sync_estado;
// - até 10 páginas ou 60 s por rodada, o que vier antes (cada conexão roda
//   num pedido próprio; o limite de CPU da Edge Function é por pedido); espera
//   1000/por_segundo ms entre chamadas ao sistema;
// - depois de cada página, grava o cursor e renova a trava (agora + 180 s):
//   se a function cair, a próxima rodada continua dali;
// - toda gravação vai com a cerca (deps.gravar filtra por sincronizando_por e
//   devolve false com 0 linhas): perdeu a trava, para sem gravar mais nada;
// - no fim, SEMPRE solta a trava e a cerca (sincronizando_por = null):
//   terminou → sincronizando_ate = agora, sincronizada_em = agora,
//     sync_estado = {}, ultimo_erro = null;
//   parou no meio (páginas ou tempo) → sincronizando_ate = agora e o cursor
//     (a hora vira a "última tentativa", que a fila usa para revezar);
//   pediu_espera (429) → sincronizando_ate = agora + 10 min e o cursor (fora
//     da fila nesse tempo);
//   erro → sincronizando_ate = agora, ultimo_erro em português (até 4.000),
//     sincronizada_em = agora (tenta de novo em 55 min, do cursor).
// - E-8: a página que falha partindo de um cursor salvo conta um erro no
//   cursor (sync_estado.erros); no 2º erro seguido do mesmo cursor, a rodada
//   recomeça a área do início (o cursor pode apontar para uma página que não
//   existe mais, como no Omie). Página lida com sucesso zera a conta.
// - D-9: cada área tem um teto de 2.000 páginas, somando as rodadas
//   (sync_estado.lidas). Um sistema que nunca diz que acabou para ali: a área
//   fecha, a rodada segue para a próxima, e o fim da passada grava em
//   ultimo_erro que só uma parte veio (sync_estado.cortadas).
// - E-3: se o executor avisar que o token renovado não foi gravado no cofre
//   (aviso "renovacao_nao_gravada"), o fim da rodada grava em ultimo_erro o
//   pedido para entrar de novo.

import {
  type Contagem, type PortaContatos, type PortaProdutos,
  contagemVazia, sincronizarClientes, sincronizarEstoque, sincronizarProdutos, somar,
} from "./casar.ts";
import { mensagemDeFalhaInterna, mensagemDoMotivo } from "./mensagens.ts";
import { bytesDoJson, cortar, ehObjeto, limparControles } from "./normalizar.ts";
import {
  type AreaSync, type CamposConexao, type Conexao, type EstadoPagina, type Motivo, type ReceitaMinima, type ResultadoPagina,
  ORDEM_DAS_AREAS,
} from "./tipos.ts";

export const ORCAMENTO_MS = 60_000;
export const MAX_PAGINAS_POR_RODADA = 10;
/** A trava renovada a cada página: agora + 180 s (o mesmo da RPC). */
export const TRAVA_MS = 180_000;
/** "pediu_espera" (429): a conexão sai da fila por 10 minutos. */
export const ESPERA_429_MS = 10 * 60_000;
/** sync_estado e conferencia: 55 KB medidos com TextEncoder (o banco aceita 64 KB de jsonb::text). */
export const LIMITE_JSON_55KB = 55 * 1024;
export const LIMITE_ULTIMO_ERRO = 4000;
/** E-8: erros seguidos partindo do mesmo cursor salvo antes de recomeçar a área do início. */
export const MAX_ERROS_DO_CURSOR = 2;
/**
 * D-9: teto de páginas lidas numa área, somando as rodadas. Um sistema que
 * nunca devolve página vazia nem cursor repetido não faz a sincronização
 * rodar para sempre: a área para aqui e a rodada segue para a próxima.
 */
export const MAX_PAGINAS_POR_AREA = 2000;

export interface CursorSync {
  area: AreaSync;
  estado: EstadoPagina | null;
  /** E-8: erros seguidos lendo a partir deste cursor (só com estado; ausente = 0). */
  erros?: number;
  /** D-9: páginas já lidas nesta área desde o começo dela (só com estado; ausente = 0). */
  lidas?: number;
  /** D-9: áreas que pararam no teto nesta passada (vão para ultimo_erro quando ela termina). */
  cortadas?: AreaSync[];
}

/** ultimo_erro quando uma área parou no teto de páginas (D-9). */
export function mensagemDoCorte(areas: readonly AreaSync[], nome: string | null | undefined): string {
  const n = (nome ?? "").trim();
  const o = n ? `O ${n}` : "O seu sistema";
  const oQue = [...new Set(areas.map((a) => (a === "clientes" ? "clientes" : "produtos")))].join(" e ");
  return `${o} tem mais ${oQue} do que a sincronização consegue trazer por enquanto. Trouxemos uma parte; o resto ainda não aparece no Flow CRM.`;
}

/** Aviso do executor (E-3): o token renovado não ficou gravado no cofre. */
export const AVISO_RENOVACAO_NAO_GRAVADA = "renovacao_nao_gravada";

/** ultimo_erro quando o token renovado não ficou gravado no cofre (E-3). */
export function mensagemDaRenovacaoNaoGravada(nome: string | null | undefined): string {
  const n = (nome ?? "").trim();
  return n
    ? `Não deu para guardar a autorização nova do ${n}. Entre com o ${n} de novo em Configurações › Integrações.`
    : "Não deu para guardar a autorização nova do seu sistema. Entre com o seu sistema de novo em Configurações › Integrações.";
}

/** O resultado do executor trouxe o aviso de renovação não gravada? */
export function temAvisoDeRenovacao(r: unknown): boolean {
  return ehObjeto(r) && r.aviso === AVISO_RENOVACAO_NAO_GRAVADA;
}

export interface DepsRodada<R extends ReceitaMinima> {
  /** Receita do destino da conexão, já validada. */
  carregarReceita(): Promise<{ ok: true; receita: R } | { ok: false; erro: string }>;
  /** O executor (lerPagina da Receita v2) já ligado às dependências. */
  lerPagina(receita: R, area: AreaSync, estado: EstadoPagina | null): Promise<ResultadoPagina>;
  contatos: PortaContatos;
  produtos: PortaProdutos;
  agoraMs(): number;
  esperar(ms: number): Promise<void>;
  /**
   * Grava na linha da conexão COM a cerca (eq sincronizando_por = a trava
   * desta rodada). true: gravou; false: 0 linhas, a trava passou para outra
   * rodada. Lança em erro de banco.
   */
  gravar(campos: CamposConexao): Promise<boolean>;
  log?(mensagem: string): void;
}

export type Situacao = "terminou" | "parou" | "erro" | "perdeu_trava";

export interface ResultadoRodada {
  situacao: Situacao;
  /** Por que parou ou deu erro. */
  motivo?: Motivo | "orcamento" | "paginas" | "falha_interna";
  /** Texto gravado em ultimo_erro (só em erro). */
  erro?: string;
  /** E-3: o executor avisou que o token renovado não foi gravado (ultimo_erro leva o pedido para entrar de novo). */
  aviso?: typeof AVISO_RENOVACAO_NAO_GRAVADA;
  paginas: number;
  contagem: Partial<Record<AreaSync, Contagem>>;
  /** Campos gravados no fim (para conferência e teste). */
  gravado: CamposConexao;
}

/** Áreas que esta rodada lê, na ordem. */
export function areasDaRodada(liberacoes: unknown, receita: ReceitaMinima): AreaSync[] {
  const ver = ehObjeto(liberacoes) && Array.isArray(liberacoes.ver) ? liberacoes.ver : [];
  const leituras = ehObjeto(receita.leituras) ? receita.leituras : {};
  const quer = (a: AreaSync) => (a === "estoque" ? ver.includes("produtos") : ver.includes(a));
  return ORDEM_DAS_AREAS.filter((a) => quer(a) && ehObjeto(leituras[a]));
}

/** Cursor guardado, ou null quando não há (ou não serve mais). */
export function lerCursor(syncEstado: unknown, areas: readonly AreaSync[]): CursorSync | null {
  if (!ehObjeto(syncEstado)) return null;
  const area = syncEstado.area;
  if (typeof area !== "string" || !areas.includes(area as AreaSync)) return null;
  const estado = syncEstado.estado ?? null;
  const e = syncEstado.erros;
  const erros = estado !== null && typeof e === "number" && Number.isInteger(e) && e > 0 ? e : 0;
  const l = syncEstado.lidas;
  const lidas = estado !== null && typeof l === "number" && Number.isInteger(l) && l > 0 ? Math.min(l, MAX_PAGINAS_POR_AREA) : 0;
  const c = Array.isArray(syncEstado.cortadas) ? syncEstado.cortadas : [];
  const cortadas = [...new Set(c.filter((x): x is AreaSync => typeof x === "string" && (ORDEM_DAS_AREAS as readonly string[]).includes(x)))];
  return { area: area as AreaSync, estado, ...(erros ? { erros } : {}), ...(lidas ? { lidas } : {}), ...(cortadas.length ? { cortadas } : {}) };
}

/**
 * sync_estado a gravar: o cursor sem `\u0000` nem caracteres de controle (não
 * cabem em jsonb), ou só a área quando ele passa de 55 KB (a área recomeça).
 */
export function syncEstadoDoCursor(c: CursorSync): Record<string, unknown> {
  const temEstado = c.estado !== null && c.estado !== undefined;
  const erros = temEstado && typeof c.erros === "number" && c.erros > 0 ? { erros: c.erros } : {};
  const lidas = temEstado && typeof c.lidas === "number" && c.lidas > 0 ? { lidas: c.lidas } : {};
  const cortadas = c.cortadas?.length ? { cortadas: [...c.cortadas] } : {};
  const completo = { area: c.area, estado: limparControles(c.estado ?? null), ...erros, ...lidas, ...cortadas };
  return bytesDoJson(completo) <= LIMITE_JSON_55KB ? completo : { area: c.area, estado: null, ...cortadas };
}

/** Prefixo do id externo: a chave do catálogo ("bling") ou, fora dele, o serviço da conexão. */
export function prefixoDoSistema(c: Pick<Conexao, "id" | "sistema" | "segredo">): string {
  if (c.sistema) return c.sistema;
  if (c.segredo) return c.segredo;
  return `conexao_${c.id.replace(/-/g, "").slice(0, 8).toLowerCase()}`;
}

function esperaEntreChamadas(receita: ReceitaMinima): number {
  const ps = receita.limites?.por_segundo;
  return typeof ps === "number" && Number.isFinite(ps) && ps > 0 ? Math.ceil(1000 / ps) : 0;
}

export async function rodadaDeSincronizacao<R extends ReceitaMinima>(
  conexao: Conexao, deps: DepsRodada<R>,
): Promise<ResultadoRodada> {
  const inicio = deps.agoraMs();
  const iso = (somar = 0) => new Date(deps.agoraMs() + somar).toISOString();
  const contagem: Partial<Record<AreaSync, Contagem>> = {};
  let paginas = 0;
  let cursor: CursorSync | null = null;
  let resultado: Omit<ResultadoRodada, "gravado" | "paginas" | "contagem">;
  let gravar: CamposConexao | null = null;
  let avisoDaRodada: typeof AVISO_RENOVACAO_NAO_GRAVADA | undefined;
  const soltar = (): CamposConexao => ({ sincronizando_ate: iso(), sincronizando_por: null });

  const erroComo = (texto: string, motivo: ResultadoRodada["motivo"]) => {
    const erro = cortar(texto, LIMITE_ULTIMO_ERRO);
    resultado = { situacao: "erro", motivo, erro };
    gravar = {
      ...soltar(),
      sincronizada_em: iso(),
      ultimo_erro: erro,
      ...(cursor ? { sync_estado: syncEstadoDoCursor(cursor) } : {}),
    };
  };

  /** Exceção do executor (cofre fora, por exemplo) vira "outro", nunca "chave recusada". */
  const lerPagina = async (receita: R, area: AreaSync, estado: EstadoPagina | null): Promise<ResultadoPagina> => {
    try {
      return await deps.lerPagina(receita, area, estado);
    } catch (e) {
      deps.log?.(`[conexao] ${conexao.id}: o executor lançou ao ler ${area} (${e instanceof Error ? e.name : "erro"})`);
      return { ok: false, motivo: "outro", erro: "exceção no executor" };
    }
  };

  try {
    const carregada = await deps.carregarReceita();
    if (carregada.ok === false) {
      deps.log?.(`[conexao] ${conexao.id}: receita indisponível`);
      erroComo(mensagemDoMotivo("receita_invalida", null, conexao.nome), "receita_invalida");
    } else {
      const receita = carregada.receita;
      const areas = areasDaRodada(conexao.liberacoes, receita);
      const guardado = lerCursor(conexao.sync_estado, areas);
      let i = guardado ? areas.indexOf(guardado.area) : 0;
      let estado: EstadoPagina | null = guardado?.estado ?? null;
      let erros = guardado?.erros ?? 0;
      let lidas = guardado?.lidas ?? 0;
      const cortadas: AreaSync[] = [...(guardado?.cortadas ?? [])];
      const espera = esperaEntreChamadas(receita);
      const sistema = prefixoDoSistema(conexao);
      let parou: ResultadoRodada["motivo"] | null = null;
      let falhou: { motivo: Motivo; area: AreaSync } | null = null;
      let perdeu = false;
      let aviso = false;
      const cursorDe = (a: AreaSync, est: EstadoPagina | null): CursorSync => ({
        area: a, estado: est,
        ...(erros ? { erros } : {}),
        ...(est !== null && est !== undefined && lidas ? { lidas } : {}),
        ...(cortadas.length ? { cortadas: [...cortadas] } : {}),
      });

      while (i < areas.length) {
        const area = areas[i];
        cursor = cursorDe(area, estado);
        if (paginas >= MAX_PAGINAS_POR_RODADA) { parou = "paginas"; break; }
        if (deps.agoraMs() - inicio >= ORCAMENTO_MS) { parou = "orcamento"; break; }
        if (paginas > 0 && espera > 0) {
          await deps.esperar(espera);
          if (deps.agoraMs() - inicio >= ORCAMENTO_MS) { parou = "orcamento"; break; }
        }
        const r = await lerPagina(receita, area, estado);
        paginas++;
        if (temAvisoDeRenovacao(r)) aviso = true;
        if (r.ok === false) {
          if (r.motivo === "pediu_espera") { parou = "pediu_espera"; break; }
          // E-8: conta o erro no cursor salvo; no 2º seguido, recomeça a área.
          const doCursor = estado !== null && estado !== undefined;
          erros = doCursor ? erros + 1 : 0;
          if (doCursor && erros >= MAX_ERROS_DO_CURSOR) {
            deps.log?.(`[conexao] ${conexao.id}: ${area} falhou ${erros} vezes seguidas partindo do cursor salvo (${r.motivo}); recomeça a área do início`);
            estado = null;
            erros = 0;
            lidas = 0;
            cursor = cursorDe(area, null);
            continue;
          }
          cursor = cursorDe(area, estado);
          falhou = { motivo: r.motivo, area };
          break;
        }
        erros = 0;
        const c = area === "clientes"
          ? await sincronizarClientes(r.itens, sistema, deps.contatos)
          : area === "produtos"
            ? await sincronizarProdutos(r.itens, sistema, deps.produtos)
            : await sincronizarEstoque(r.itens, sistema, deps.produtos);
        contagem[area] = somar(contagem[area] ?? contagemVazia(), c);
        lidas++;
        if (r.proximo === null || r.proximo === undefined) { i++; estado = null; lidas = 0; }
        else if (lidas >= MAX_PAGINAS_POR_AREA) {
          // D-9: o sistema nunca disse que acabou; esta área para aqui nesta passada.
          deps.log?.(`[conexao] ${conexao.id}: ${area} chegou a ${MAX_PAGINAS_POR_AREA} páginas sem acabar; a área para aqui`);
          if (!cortadas.includes(area)) cortadas.push(area);
          i++; estado = null; lidas = 0;
        }
        else estado = r.proximo;
        cursor = i < areas.length ? cursorDe(areas[i], estado) : null;
        // O cursor desta página fica gravado (e a trava renovada) antes da próxima.
        if (cursor && !(await deps.gravar({ sync_estado: syncEstadoDoCursor(cursor), sincronizando_ate: iso(TRAVA_MS) }))) {
          perdeu = true;
          break;
        }
      }

      if (aviso) {
        // Só o código: nada do token nem do segredo.
        deps.log?.(`[conexao] ${conexao.id}: aviso ${AVISO_RENOVACAO_NAO_GRAVADA}`);
        avisoDaRodada = AVISO_RENOVACAO_NAO_GRAVADA;
      }
      if (perdeu) {
        resultado = { situacao: "perdeu_trava" };
      } else if (falhou) {
        // Só o motivo e a área: o erro técnico pode ter dado pessoal.
        deps.log?.(`[conexao] ${conexao.id}: ${falhou.area} falhou (${falhou.motivo})`);
        erroComo(mensagemDoMotivo(falhou.motivo, falhou.area, conexao.nome), falhou.motivo);
      } else if (parou && cursor) {
        resultado = { situacao: "parou", motivo: parou };
        gravar = {
          ...soltar(),
          ...(parou === "pediu_espera" ? { sincronizando_ate: iso(ESPERA_429_MS) } : {}),
          sync_estado: syncEstadoDoCursor(cursor),
        };
      } else {
        resultado = { situacao: "terminou" };
        gravar = {
          ...soltar(), sincronizada_em: iso(), sync_estado: {},
          ultimo_erro: cortadas.length ? cortar(mensagemDoCorte(cortadas, conexao.nome), LIMITE_ULTIMO_ERRO) : null,
        };
      }
    }
  } catch (e) {
    deps.log?.(`[conexao] ${conexao.id}: falha na sincronização: ${e instanceof Error ? e.message : String(e)}`);
    erroComo(mensagemDeFalhaInterna(conexao.nome), "falha_interna");
  }

  // E-3: o token renovado não ficou no cofre; a próxima renovação vai falhar.
  // O pedido para entrar de novo vale mais que o erro ou o "sem erro" da rodada.
  if (avisoDaRodada && gravar) {
    gravar = { ...(gravar as CamposConexao), ultimo_erro: cortar(mensagemDaRenovacaoNaoGravada(conexao.nome), LIMITE_ULTIMO_ERRO) };
  }

  // Solta a trava em todo caminho (menos quando outra rodada já está com ela).
  // Se a gravação completa falhar, tenta ao menos soltar a trava (sem isso ela
  // só venceria em 180 s).
  const fim = gravar as CamposConexao | null;
  if (fim) {
    try {
      if (!(await deps.gravar(fim))) deps.log?.(`[conexao] ${conexao.id}: a trava já é de outra rodada; nada gravado no fim`);
    } catch (e) {
      deps.log?.(`[conexao] ${conexao.id}: não gravou o fim da rodada: ${e instanceof Error ? e.message : String(e)}`);
      try { await deps.gravar({ sincronizando_ate: fim.sincronizando_ate, sincronizando_por: null }); }
      catch { deps.log?.(`[conexao] ${conexao.id}: não soltou a trava; ela vence sozinha`); }
    }
  } else {
    deps.log?.(`[conexao] ${conexao.id}: perdeu a trava no meio da rodada; parou sem gravar`);
  }
  return { ...resultado!, ...(avisoDaRodada ? { aviso: avisoDaRodada } : {}), paginas, contagem, gravado: fim ?? {} };
}
