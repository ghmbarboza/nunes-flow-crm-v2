/**
 * As regras do quadro do funil sem tela: as páginas de cada coluna, o cartão
 * arrastado que fica no topo ("fixado"), as colunas que uma mudança ao vivo
 * toca e os números do topo de cada coluna. Spec: docs/spec-funil-colunas.md.
 */
import type { Deal } from "@/hooks/useDeals";

/** Quantos negócios cada coluna busca por vez. */
export const POR_PAGINA = 20;

/**
 * Onde a próxima página começa: depois do último negócio da anterior, na ordem do
 * quadro (o mais novo em cima, e o id no empate). Pelo cursor, e não pela posição,
 * a página seguinte não repete nem pula quando entra ou sai um negócio.
 */
export type Cursor = { criadoEm: string; id: string } | null;

/** O cursor da página seguinte; `undefined` quando a coluna acabou (a página veio incompleta). */
export function cursorDepois(pagina: readonly Deal[]): Cursor | undefined {
  if (pagina.length < POR_PAGINA) return undefined;
  const ultimo = pagina[pagina.length - 1];
  return { criadoEm: ultimo.created_at, id: ultimo.id };
}

/** O filtro do PostgREST para "depois do cursor", na ordem `created_at` desc, `id` desc. */
export function filtroDepoisDe(cursor: NonNullable<Cursor>): string {
  // Entre aspas: a data tem ":" e ".", que o PostgREST lê como separador.
  const quando = `"${cursor.criadoEm}"`;
  return `created_at.lt.${quando},and(created_at.eq.${quando},id.lt.${cursor.id})`;
}

/** A etapa como o negócio a guarda embutida (`deal.stage`). */
export type EtapaDoCartao = { id: string; name: string; color: string; order: number; pipeline_id: string };

/** O cartão arrastado nesta tela: fica no topo da coluna de destino até a tela ser aberta de novo. */
export type Fixado = { deal: Deal; etapaId: string };

/** Fixa o negócio no topo da etapa (o mais recente primeiro). Arrastar de novo só muda de coluna. */
export function fixar(fixados: readonly Fixado[], deal: Deal, etapa: EtapaDoCartao): Fixado[] {
  const movido: Deal = {
    ...deal,
    stage_id: etapa.id,
    stage: { id: etapa.id, name: etapa.name, color: etapa.color, order: etapa.order, pipeline_id: etapa.pipeline_id },
  };
  return [{ deal: movido, etapaId: etapa.id }, ...fixados.filter((f) => f.deal.id !== deal.id)];
}

/** Solta o fixado (o servidor recusou a mudança). */
export function soltar(fixados: readonly Fixado[], id: string): Fixado[] {
  return fixados.filter((f) => f.deal.id !== id);
}

/**
 * Os cartões de uma coluna: os fixados nela em cima; depois as páginas do servidor,
 * sem repetir negócio e sem nenhum fixado (de qualquer coluna: o arrastado ainda
 * pode vir na página da coluna de onde saiu, até ela ser lida de novo).
 */
export function cartoesDaColuna(
  etapaId: string,
  paginas: readonly (readonly Deal[])[] | undefined,
  fixados: readonly Fixado[],
): Deal[] {
  const idsFixados = new Set(fixados.map((f) => f.deal.id));
  const vistos = new Set<string>();
  const cartoes: Deal[] = [];
  for (const f of fixados) {
    if (f.etapaId !== etapaId || vistos.has(f.deal.id)) continue;
    vistos.add(f.deal.id);
    cartoes.push(f.deal);
  }
  for (const pagina of paginas ?? []) {
    for (const deal of pagina) {
      if (idsFixados.has(deal.id) || vistos.has(deal.id)) continue;
      vistos.add(deal.id);
      cartoes.push(deal);
    }
  }
  return cartoes;
}

/** Uma mudança ao vivo em `deals` (as linhas cruas, sem a etapa, o contato e a empresa embutidos). */
export type MudancaAoVivo = {
  tipo: "INSERT" | "UPDATE" | "DELETE";
  /** A linha antes; vazia no INSERT. */
  antes: Partial<Deal>;
  /** A linha depois; vazia no DELETE. */
  depois: Partial<Deal>;
};

/**
 * As colunas deste funil que a mudança toca: a etapa de depois, a de antes e as etapas
 * onde o quadro já tem o negócio (`ondeEsta`). Com RLS, a linha de antes chega só com
 * o id, mesmo com REPLICA IDENTITY FULL: a etapa de antes sai do que a tela já leu.
 */
export function etapasAfetadas(
  mudanca: MudancaAoVivo,
  etapaIds: readonly string[],
  ondeEsta: Iterable<string> = [],
): string[] {
  const afetadas: string[] = [];
  for (const id of [mudanca.antes.stage_id, mudanca.depois.stage_id, ...ondeEsta]) {
    if (id && etapaIds.includes(id) && !afetadas.includes(id)) afetadas.push(id);
  }
  return afetadas;
}

/** As páginas de uma coluna em cache, com a etapa dela. */
export type ColunaEmCache = readonly [etapaId: string, paginas: readonly (readonly Deal[])[] | undefined];

/**
 * Onde o quadro tem o negócio agora: a etapa dele nos totais (o funil todo, mesmo o que
 * a coluna ainda não leu) e as colunas que mostram o cartão (o cache pode estar uma
 * mudança atrás). É a "etapa de antes" que a linha crua não traz.
 */
export function etapasOndeEsta(
  id: string,
  totais: TotaisDoFunil | undefined,
  colunas: Iterable<ColunaEmCache>,
): string[] {
  const etapas = new Set<string>();
  const nosTotais = totais?.porId.get(id);
  if (nosTotais) etapas.add(nosTotais.etapaId);
  for (const [etapaId, paginas] of colunas) {
    if (paginas?.some((pagina) => pagina.some((deal) => deal.id === id))) etapas.add(etapaId);
  }
  return [...etapas];
}

/** O que o quadro sabe na hora de aplicar uma mudança ao vivo nos fixados. */
export type ContextoAoVivo = {
  /** O filtro de responsável (null: a equipe toda). */
  responsavel: string | null;
  /** Os negócios que esta tela está movendo agora (o servidor ainda não respondeu). */
  pendentes: ReadonlySet<string>;
};

/**
 * Os fixados depois de uma mudança ao vivo. Solta o negócio apagado, o que deixou
 * de estar em aberto (ganho, perdido), o que saiu do filtro de responsável e o que
 * foi para outra etapa. Enquanto esta tela move o negócio, a etapa que chega ao vivo
 * pode ser a de um passo anterior (arrastou duas vezes seguidas): aí vale a do
 * fixado. O que continua ganha os campos novos (título, valor), sem perder a etapa
 * do fixado nem o contato e a empresa embutidos. Sem fixado tocado, devolve a mesma lista.
 */
export function mudancaAoVivo(
  fixados: readonly Fixado[],
  mudanca: MudancaAoVivo,
  { responsavel, pendentes }: ContextoAoVivo,
): readonly Fixado[] {
  const id = mudanca.depois.id ?? mudanca.antes.id;
  if (!id || !fixados.some((f) => f.deal.id === id)) return fixados;
  if (mudanca.tipo === "DELETE") return soltar(fixados, id);
  const depois = mudanca.depois;
  return fixados.flatMap((f) => {
    if (f.deal.id !== id) return [f];
    const saiuDoAberto = depois.status !== undefined && depois.status !== "open";
    const saiuDoResponsavel = !!responsavel && depois.owner_id !== undefined && depois.owner_id !== responsavel;
    const saiuDaEtapa = !pendentes.has(id) && depois.stage_id !== undefined && depois.stage_id !== f.etapaId;
    if (saiuDoAberto || saiuDoResponsavel || saiuDaEtapa) return [];
    // A linha crua não traz o embutido; se trouxesse, o do cartão vale (a etapa é a do fixado).
    const campos: Partial<Deal> = { ...depois };
    delete campos.stage;
    delete campos.contact;
    delete campos.company;
    return [{ ...f, deal: { ...f.deal, ...campos, stage_id: f.etapaId } }];
  });
}

/**
 * Os fixados conferidos com os totais lidos de novo. Solta o que não está mais no quadro
 * (o DELETE de outra pessoa não chega ao vivo) e o que está em outra etapa (um movimento
 * de outra pessoa enquanto a conexão caiu). O pendente fica: esta tela ainda o move, e
 * a leitura pode ser de antes. Sem nada a soltar, devolve a mesma lista.
 */
export function conferirFixados(
  fixados: readonly Fixado[],
  totais: TotaisDoFunil | undefined,
  pendentes: ReadonlySet<string>,
): readonly Fixado[] {
  if (!totais || fixados.length === 0) return fixados;
  const ficam = fixados.filter((f) => {
    if (pendentes.has(f.deal.id)) return true;
    return totais.porId.get(f.deal.id)?.etapaId === f.etapaId;
  });
  return ficam.length === fixados.length ? fixados : ficam;
}

/** O quadro de agora, para saber se uma mudança mexe nos números do topo. */
export type QuadroDosTotais = {
  totais: TotaisDoFunil | undefined;
  etapaIds: readonly string[];
  /** O filtro de responsável (null: a equipe toda). */
  responsavel: string | null;
};

/**
 * A mudança mexe nos números do topo? Compara a linha nova com o que os totais já
 * têm (a linha de antes chega só com o id): entrou no quadro, saiu dele, ou trocou de
 * etapa ou de valor. Título, previsão e o resto não mexem. Sem os totais lidos, conta
 * como mudou.
 */
export function mudouOsTotais(mudanca: MudancaAoVivo, { totais, etapaIds, responsavel }: QuadroDosTotais): boolean {
  if (!totais) return true;
  const id = mudanca.depois.id ?? mudanca.antes.id;
  if (!id) return true;
  const antes = totais.porId.get(id);
  const depois = mudanca.depois;
  const noQuadroAgora =
    mudanca.tipo !== "DELETE" &&
    depois.status === "open" &&
    !!depois.stage_id &&
    etapaIds.includes(depois.stage_id) &&
    (!responsavel || depois.owner_id === responsavel);
  if (!antes) return noQuadroAgora;
  if (!noQuadroAgora) return true;
  return antes.etapaId !== depois.stage_id || antes.valor !== valorDaLinha(depois.value);
}

export type TotaisDaEtapa = { quantos: number; total: number };

/** Os números do topo das colunas e do resumo da tela, do funil inteiro (não só do que já foi lido). */
export type TotaisDoFunil = {
  porEtapa: Map<string, TotaisDaEtapa>;
  quantos: number;
  total: number;
  /** Os negócios no quadro (em aberto, nas etapas do funil, no filtro de responsável). */
  ids: Set<string>;
  /** A etapa e o valor de cada negócio do quadro: o tempo real compara com isto. */
  porId: Map<string, { etapaId: string; valor: number }>;
};

export type LinhaDosTotais = { id: string; stage_id: string | null; value: number | string | null };

/** Em centavos: somar e tirar reais com casas decimais deixa resto ("-R$ 0,00"). O `+ 0` tira o -0. */
const emCentavos = (valor: number) => Math.round(valor * 100) / 100 + 0;

/** O valor da linha como número (vazio ou texto que não é número vale 0). */
const valorDaLinha = (valor: unknown) => Number(valor ?? 0) || 0;

export function somarTotais(linhas: readonly LinhaDosTotais[]): TotaisDoFunil {
  const porEtapa = new Map<string, TotaisDaEtapa>();
  const ids = new Set<string>();
  const porId = new Map<string, { etapaId: string; valor: number }>();
  let quantos = 0;
  let total = 0;
  for (const linha of linhas) {
    if (!linha.stage_id || ids.has(linha.id)) continue;
    const valor = valorDaLinha(linha.value);
    const daEtapa = porEtapa.get(linha.stage_id) ?? { quantos: 0, total: 0 };
    porEtapa.set(linha.stage_id, { quantos: daEtapa.quantos + 1, total: emCentavos(daEtapa.total + valor) });
    ids.add(linha.id);
    porId.set(linha.id, { etapaId: linha.stage_id, valor });
    quantos += 1;
    total = emCentavos(total + valor);
  }
  return { porEtapa, quantos, total, ids, porId };
}

/**
 * Os totais na hora em que o cartão muda de coluna, antes de o servidor responder.
 * O funil todo não muda (o negócio só trocou de etapa); a coluna que fica vazia fica com 0.
 * Com o `id`, o negócio muda de etapa também em `porId`: o aviso ao vivo do próprio
 * movimento chega igual ao que os totais já têm e não os lê de novo.
 */
export function moverNosTotais(
  totais: TotaisDoFunil,
  de: string,
  para: string,
  valor: number,
  id?: string,
): TotaisDoFunil {
  if (de === para) return totais;
  const porEtapa = new Map(totais.porEtapa);
  const origem = porEtapa.get(de) ?? { quantos: 0, total: 0 };
  const destino = porEtapa.get(para) ?? { quantos: 0, total: 0 };
  const restam = Math.max(0, origem.quantos - 1);
  porEtapa.set(de, { quantos: restam, total: restam === 0 ? 0 : emCentavos(origem.total - valor) });
  porEtapa.set(para, { quantos: destino.quantos + 1, total: emCentavos(destino.total + valor) });
  const noQuadro = id ? totais.porId.get(id) : undefined;
  if (!id || !noQuadro) return { ...totais, porEtapa };
  const porId = new Map(totais.porId);
  porId.set(id, { ...noQuadro, etapaId: para });
  return { ...totais, porEtapa, porId };
}
