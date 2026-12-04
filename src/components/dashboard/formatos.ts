import { CHANNEL_META } from "@/components/whatsapp/ChannelBadge";
import { OUTRAS_ORIGENS, SEM_ETAPA, SEM_ORIGEM, type MetricaId, type ReportData } from "@/lib/painel";

/**
 * Os textos e os números do painel (Dashboard): como cada métrica se chama e
 * como cada valor aparece no cartão, no eixo, na dica e na tabela.
 */

interface ComoMostrar {
  /** O nome no cartão do topo. */
  rotulo: string;
  /** O título do gráfico quando a métrica está escolhida. */
  titulo: string;
  /** O texto do gráfico quando não houve nada no período. */
  vazio: string;
  /** Singular e plural para a dica ("1 lead", "12 leads"); sem eles, o valor é moeda. */
  unidade: [string, string] | null;
}

export const METRICA: Record<MetricaId, ComoMostrar> = {
  leads: {
    rotulo: "Leads novos",
    titulo: "Evolução dos leads novos",
    vazio: "Sem leads novos no período.",
    unidade: ["lead", "leads"],
  },
  negocios: {
    rotulo: "Negócios criados",
    titulo: "Evolução dos negócios criados",
    vazio: "Sem negócios criados no período.",
    unidade: ["negócio", "negócios"],
  },
  receita: {
    rotulo: "Receita ganha",
    titulo: "Evolução da receita ganha",
    vazio: "Sem receita ganha no período.",
    unidade: null,
  },
  conversas: {
    rotulo: "Conversas",
    titulo: "Evolução das conversas",
    vazio: "Sem conversas no período.",
    unidade: ["conversa", "conversas"],
  },
};

const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const compacto = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
// Moeda sem centavos: no cartão e na lista, os centavos só fazem ruído.
const moedaInteira = new Intl.NumberFormat("pt-BR", {
  style: "currency", currency: "BRL", minimumFractionDigits: 0, maximumFractionDigits: 0,
});
const moedaCompacta = new Intl.NumberFormat("pt-BR", {
  style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1,
});
const moedaComCentavos = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const umaCasa = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

/** Quantidade: inteira abaixo de 10 mil ("1.284"), curta acima ("12,9 mil"). */
export function numeroCurto(n: number): string {
  return Math.abs(n) < 10_000 ? inteiro.format(n) : compacto.format(n);
}

/** Moeda sem centavos ("R$ 48.200"); de 1 milhão para cima, curta ("R$ 1,2 mi"). */
export function moedaCurta(n: number): string {
  return Math.abs(n) < 1_000_000 ? moedaInteira.format(n) : moedaCompacta.format(n);
}

/** O valor no cartão e na dica. */
export function valorCurto(metrica: MetricaId, n: number): string {
  return METRICA[metrica].unidade ? numeroCurto(n) : moedaCurta(n);
}

/** O valor exato, para a tabela escondida e para o `title` do número curto. */
export function valorCompleto(metrica: MetricaId, n: number): string {
  return METRICA[metrica].unidade ? inteiro.format(n) : moedaComCentavos.format(n);
}

/** O número do eixo do gráfico: sempre curto ("R$ 1,5 mil", "12 mil"). */
export function valorDoEixo(metrica: MetricaId, n: number): string {
  if (METRICA[metrica].unidade) return numeroCurto(n);
  return Math.abs(n) < 1_000 ? moedaInteira.format(n) : moedaCompacta.format(n);
}

/** A palavra que vai depois do número na dica ("leads"); moeda não tem. */
export function unidadeDe(metrica: MetricaId, n: number): string {
  const unidade = METRICA[metrica].unidade;
  if (!unidade) return "";
  return n === 1 ? unidade[0] : unidade[1];
}

/** "32%", "4,5%". */
export function textoDoPct(pct: number): string {
  return `${umaCasa.format(pct)}%`;
}

/** Contra o que a variação compara: "vs. 30 dias anteriores", "vs. ano anterior". */
export function textoContra(dias: number): string {
  return dias === 365 ? "vs. ano anterior" : `vs. ${dias} dias anteriores`;
}

/** Quando o período anterior não tem nada, não há variação: diz isso. */
export function textoSemBase(dias: number): string {
  return dias === 365 ? "Nada no ano anterior" : `Nada nos ${dias} dias anteriores`;
}

const POR: Record<ReportData["intervalo"], string> = { dia: "Por dia", semana: "Por semana", mes: "Por mês" };
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "Por dia, nos últimos 30 dias"; em todo o período, "Por mês, desde mar. de 2025". */
export function subtituloDoGrafico(data: ReportData): string {
  const por = POR[data.intervalo];
  const dias = data.janela.dias;
  if (dias === 365) return `${por}, no último ano`;
  if (dias !== null) return `${por}, nos últimos ${dias} dias`;
  const primeiro = data.series.leads.pontos[0]?.inicio;
  if (!primeiro) return por;
  const [ano, mes, dia] = primeiro.split("-").map(Number);
  const anoDeHoje = Number(data.janela.ate.slice(0, 4));
  if (data.intervalo === "mes") return `${por}, desde ${MESES[mes - 1]}. de ${ano}`;
  return `${por}, desde ${dia} de ${MESES[mes - 1]}.${ano !== anoDeHoje ? ` de ${ano}` : ""}`;
}

/** O nome da origem na lista: canal conhecido com o nome certo ("WhatsApp"), o resto com a primeira maiúscula. */
export function rotuloDaOrigem(origem: string): string {
  if (origem === SEM_ORIGEM || origem === OUTRAS_ORIGENS) return origem;
  const canal = CHANNEL_META[origem.trim().toLowerCase()];
  if (canal) return canal.label;
  return origem.charAt(0).toLocaleUpperCase("pt-BR") + origem.slice(1);
}

/** As linhas que não são uma categoria de verdade ficam em cinza na lista. */
export function ehResto(nome: string): boolean {
  return nome === SEM_ORIGEM || nome === OUTRAS_ORIGENS || nome === SEM_ETAPA;
}

/** Como a previsão da IA é contada, com a concordância certa para um negócio só. */
export function textoDaPrevisaoDaIA(comPrevisao: number, abertos: number): string {
  const deQuantos = `${comPrevisao} de ${abertos} ${abertos === 1 ? "negócio aberto" : "negócios abertos"}`;
  const quantos = `${deQuantos} ${comPrevisao === 1 ? "já tem" : "já têm"}`;
  return `Valor vezes a chance de fechamento que a IA calculou. ${quantos} previsão. A previsão nasce quando o negócio é aberto na tela.`;
}
