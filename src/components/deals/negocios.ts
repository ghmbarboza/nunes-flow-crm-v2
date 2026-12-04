// Regras puras da tela de Negócios: filtros, resumo, ordem dos responsáveis e avisos.
import type { TomEstado } from "@/components/via";
import type { Deal, DealStatus } from "@/hooks/useDeals";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { formatCurrency } from "@/lib/format";

/** O que vale sem nada no endereço: o padrão não aparece na URL. */
export const PADROES_DOS_FILTROS = {
  vista: "kanban",
  responsavel: "todos",
  etapa: "todas",
  status: "todos",
} as const;

export type ChaveDoFiltro = keyof typeof PADROES_DOS_FILTROS;

/** Valores aceitos no endereço; fora deles (link velho ou digitado), vale o padrão. */
export const VALIDOS_DOS_FILTROS = {
  vista: ["kanban", "lista"],
  status: ["todos", "open", "won", "lost"],
} as const;

export type Vista = (typeof VALIDOS_DOS_FILTROS.vista)[number];

/** A cor reforça; quem informa é o texto. */
export const ESTADO_DO_NEGOCIO: Record<DealStatus, { tom: TomEstado; rotulo: string }> = {
  open: { tom: "andamento", rotulo: "Em aberto" },
  won: { tom: "sucesso", rotulo: "Ganho" },
  lost: { tom: "erro", rotulo: "Perdido" },
};

type Membro = { id: string; full_name: string };

/**
 * Os responsáveis do filtro: quem está logado logo no começo, com "(você)", e os
 * outros em ordem alfabética. Quem mais usa o filtro procura os próprios negócios.
 */
export function opcoesDeResponsavel(
  membros: readonly Membro[],
  eu: string | null | undefined,
): { id: string; rotulo: string }[] {
  const outros = membros
    .filter((m) => m.id !== eu)
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR", { sensitivity: "base" }))
    .map((m) => ({ id: m.id, rotulo: m.full_name }));
  const voce = membros.find((m) => m.id === eu);
  return voce ? [{ id: voce.id, rotulo: `${voce.full_name} (você)` }, ...outros] : outros;
}

export type FiltrosDosNegocios = { responsavel: string; etapa: string; status: string };

/**
 * O responsável vale no Kanban e na Lista; etapa e status, só na Lista. No Kanban a
 * etapa é a coluna, e só os em aberto aparecem (cada coluna lê os seus no servidor:
 * `funil/useFunil.ts`); ganho e perdido ficam na Lista.
 */
export function filtrarNegocios(deals: readonly Deal[], filtros: FiltrosDosNegocios, vista: Vista): Deal[] {
  return deals.filter((deal) => {
    if (filtros.responsavel !== PADROES_DOS_FILTROS.responsavel && deal.owner_id !== filtros.responsavel) return false;
    if (vista === "kanban") return true;
    if (filtros.etapa !== PADROES_DOS_FILTROS.etapa && deal.stage_id !== filtros.etapa) return false;
    if (filtros.status !== PADROES_DOS_FILTROS.status && deal.status !== filtros.status) return false;
    return true;
  });
}

const NOME_NO_RESUMO: Record<DealStatus, [um: string, varios: string]> = {
  open: ["em aberto", "em aberto"],
  won: ["ganho", "ganhos"],
  lost: ["perdido", "perdidos"],
};

/**
 * O resumo do cabeçalho descreve o que está na tela: "3 em aberto · R$ 12.500,00".
 * Com o status "won" ou "lost" da Lista, conta os ganhos ou os perdidos ("1 ganho ·
 * R$ 2.000,00"); com "todos" ou "open", os em aberto.
 */
export function resumoDosNegocios(deals: readonly Deal[], status: string = PADROES_DOS_FILTROS.status): string {
  const alvo: DealStatus = status === "won" || status === "lost" ? status : "open";
  const deles = deals.filter((d) => d.status === alvo);
  const total = deles.reduce((soma, d) => soma + Number(d.value ?? 0), 0);
  const [um, varios] = NOME_NO_RESUMO[alvo];
  return `${deles.length.toLocaleString("pt-BR")} ${deles.length === 1 ? um : varios} · ${formatCurrency(total)}`;
}

/** O resumo do Kanban, dos totais do funil inteiro: a mesma forma do `resumoDosNegocios` ("3 em aberto · R$ 12.500,00"). */
export function resumoDosTotais(quantos: number, total: number): string {
  const [um, varios] = NOME_NO_RESUMO.open;
  return `${quantos.toLocaleString("pt-BR")} ${quantos === 1 ? um : varios} · ${formatCurrency(total)}`;
}

/** O responsável do filtro como o quadro lê: "todos" (a equipe toda) vira null. */
export function responsavelDoFiltro(valor: string): string | null {
  return valor === PADROES_DOS_FILTROS.responsavel ? null : valor;
}

/**
 * O negócio aparece no Kanban: em aberto, numa etapa deste funil e no filtro de
 * responsável (null: a equipe toda). É o que decide, depois de salvar, entre o
 * destaque do cartão e o aviso de que ele não aparece.
 */
export function noQuadro(
  deal: Pick<Deal, "status" | "stage_id" | "owner_id">,
  { etapaIds, responsavel }: { etapaIds: readonly string[]; responsavel: string | null },
): boolean {
  return (
    deal.status === "open" &&
    !!deal.stage_id &&
    etapaIds.includes(deal.stage_id) &&
    (!responsavel || deal.owner_id === responsavel)
  );
}

type Funis = {
  /** O funil na tela. */
  funilId: string | null;
  /** O padrão: é nele que aparece o negócio sem etapa. */
  padraoId: string | null;
  funis: readonly { id: string; name: string }[];
};

/**
 * O aviso quando o negócio salvo não aparece na tela. Em outro funil, diz qual (é
 * lá que a pessoa vai procurar); escondido pelo filtro, diz que foi o filtro.
 */
export function avisoDoNegocio(registro: Deal | null, salvo: Salvo, { funilId, padraoId, funis }: Funis): string {
  const feito = salvo.criado ? "Negócio criado" : "Negócio salvo";
  if (!registro) return `${feito}.`;
  const funilDele = registro.stage ? registro.stage.pipeline_id : padraoId;
  if (funilId && funilDele && funilDele !== funilId) {
    const nome = funis.find((f) => f.id === funilDele)?.name;
    if (nome) return `${feito} no funil ${nome}.`;
  }
  return salvo.criado
    ? "Negócio criado. Ele não aparece com o filtro de agora."
    : "Negócio salvo. Ele saiu do filtro de agora.";
}
