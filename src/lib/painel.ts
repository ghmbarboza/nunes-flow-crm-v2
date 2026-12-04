/**
 * O painel (Dashboard): as contas que transformam as linhas lidas do banco nas
 * séries no tempo, nos totais e nas listas que a tela mostra.
 *
 * Arquivo puro (sem React e sem banco). Quem lê o banco é `useReports`; quem
 * desenha é `src/components/dashboard`.
 *
 * O dia é sempre o do calendário de Brasília: um lead das 23h de ontem não cai
 * em hoje, e a virada do dia não depende do fuso de quem abre a tela.
 */

import { VIA } from "@/lib/via-colors";

export const FUSO = "America/Sao_Paulo";

/** O tamanho de cada ponto da linha. */
export type Intervalo = "dia" | "semana" | "mes";

/** As quatro métricas do gráfico grande e dos cartões do topo. */
export type MetricaId = "leads" | "negocios" | "receita" | "conversas";
export const METRICAS: readonly MetricaId[] = ["leads", "negocios", "receita", "conversas"];

/* ---------- dias ---------- */

// Um formatador só: criar um Intl.DateTimeFormat por linha pesa com milhares de linhas.
// "en-CA" escreve a data como "AAAA-MM-DD", e o Intl resolve o horário de verão antigo.
const formatadorDoDia = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** O dia ("2026-11-10") em que o instante cai em Brasília. Lança se não for uma data. */
export function diaDeBrasilia(instante: string | Date): string {
  const data = instante instanceof Date ? instante : new Date(instante);
  if (Number.isNaN(data.getTime())) throw new Error("Data inválida.");
  const partes = formatadorDoDia.formatToParts(data);
  const parte = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${parte("year")}-${parte("month")}-${parte("day")}`;
}

// Brasília está em -03:00 fixo desde 2019, e as janelas do painel são sempre recentes.
/** O instante (ISO, UTC) em que o dia de Brasília começa. */
export function inicioDoDia(dia: string): string {
  return new Date(`${dia}T00:00:00-03:00`).toISOString();
}

/** O último instante (ISO, UTC, 23:59:59.999 de Brasília) do dia. */
export function fimDoDia(dia: string): string {
  return new Date(`${dia}T23:59:59.999-03:00`).toISOString();
}

/** Ano, mês (1 a 12) e dia de um "AAAA-MM-DD". */
function partesDoDia(dia: string): { ano: number; mes: number; dia: number } {
  const [ano, mes, d] = dia.split("-").map(Number);
  return { ano, mes, dia: d };
}

function diaDeUtc(data: Date): string {
  const a = String(data.getUTCFullYear()).padStart(4, "0");
  const m = String(data.getUTCMonth() + 1).padStart(2, "0");
  const d = String(data.getUTCDate()).padStart(2, "0");
  return `${a}-${m}-${d}`;
}

/** `dia` mais `n` dias do calendário (n pode ser negativo). */
export function somarDias(dia: string, n: number): string {
  // Conta em UTC para não depender do fuso da máquina.
  const p = partesDoDia(dia);
  return diaDeUtc(new Date(Date.UTC(p.ano, p.mes - 1, p.dia + n)));
}

/** Dias entre `de` e `ate`, contando os dois. */
function diasEntre(de: string, ate: string): number {
  const a = partesDoDia(de);
  const b = partesDoDia(ate);
  return Math.round((Date.UTC(b.ano, b.mes - 1, b.dia) - Date.UTC(a.ano, a.mes - 1, a.dia)) / 86_400_000) + 1;
}

/** 0 = domingo ... 6 = sábado. */
function diaDaSemana(dia: string): number {
  const p = partesDoDia(dia);
  return new Date(Date.UTC(p.ano, p.mes - 1, p.dia)).getUTCDay();
}

/** O último dia do mês de `dia`. */
function fimDoMes(dia: string): string {
  const p = partesDoDia(dia);
  return diaDeUtc(new Date(Date.UTC(p.ano, p.mes, 0)));
}

/* ---------- a janela do período ---------- */

export interface JanelaDoPainel {
  /** Os dias do período escolhido; null = todo o período. */
  dias: number | null;
  /** O primeiro dia da janela; null em todo o período. */
  de: string | null;
  /** O último dia da janela: hoje, em Brasília. */
  ate: string;
  /** A janela anterior, com a mesma duração, colada na atual; null em todo o período. */
  anteriorDe: string | null;
  anteriorAte: string | null;
}

/**
 * "Últimos N dias" são os N dias do calendário que terminam hoje (hoje conta).
 * A janela anterior são os N dias imediatamente antes.
 */
export function janelaDoPeriodo(dias: number | null, agora: Date): JanelaDoPainel {
  const ate = diaDeBrasilia(agora);
  if (dias === null) return { dias: null, de: null, ate, anteriorDe: null, anteriorAte: null };
  const n = Number.isFinite(dias) ? Math.max(1, Math.floor(dias)) : 1;
  const de = somarDias(ate, -(n - 1));
  const anteriorAte = somarDias(de, -1);
  const anteriorDe = somarDias(anteriorAte, -(n - 1));
  return { dias: n, de, ate, anteriorDe, anteriorAte };
}

/** Até 31 dias, um ponto por dia; até 180, por semana (segunda a domingo); acima, por mês. */
export function intervaloPara(dias: number): Intervalo {
  if (dias <= 31) return "dia";
  if (dias <= 180) return "semana";
  return "mes";
}

/* ---------- as séries ---------- */

export interface Ponto {
  /** O primeiro dia do intervalo que cai dentro da janela. */
  inicio: string;
  /** O último dia do intervalo dentro da janela. */
  fim: string;
  /** O rótulo do eixo: "4 nov" (dia e semana, pelo `inicio`) ou "nov/26" (mês). */
  rotulo: string;
  /**
   * O período por extenso, para a dica e a tabela: "ter., 4 de nov." (dia),
   * "3 a 9 de nov." e "27 de out. a 2 de nov." (semana) e "novembro de 2026"
   * (mês). Intervalo cortado pela janela diz os dias que valem: "1 a 11 de nov.
   * de 2026". Dia e semana só mostram o ano quando o ponto é de um ano diferente
   * do de hoje: "seg., 29 de dez. de 2025", "29 de dez. de 2025 a 4 de jan. de 2026".
   */
  periodo: string;
  valor: number;
}

export interface SerieDoPainel {
  /** Um ponto por intervalo, do começo ao fim da janela, com zero onde não houve nada. */
  pontos: Ponto[];
  /** A soma na janela atual: é o número do cartão. */
  total: number;
  /** A mesma soma na janela anterior; null em todo o período. */
  anterior: number | null;
}

export interface Variacao {
  /** A diferença em %, sem sinal: 1 casa abaixo de 10, inteiro de 10 para cima. */
  pct: number;
  /** "igual" quando o `pct` arredondado dá 0. */
  direcao: "subiu" | "caiu" | "igual";
}

/** A variação de `atual` contra `anterior`. Sem base (anterior null ou 0), null. */
export function variacao(atual: number, anterior: number | null): Variacao | null {
  if (anterior === null || anterior === 0) return null;
  const diferenca = atual - anterior;
  const bruto = Math.abs((diferenca / anterior) * 100);
  const pct = bruto < 10 ? Math.round(bruto * 10) / 10 : Math.round(bruto);
  if (pct === 0) return { pct: 0, direcao: "igual" };
  return { pct, direcao: diferenca > 0 ? "subiu" : "caiu" };
}

/**
 * Para a linha pequena do cartão: junta pontos vizinhos até sobrarem no máximo
 * `maximo` valores. Os grupos têm o mesmo tamanho e se formam a partir do fim
 * (o que pode ficar menor é o primeiro, o mais antigo), e cada valor é a média
 * do grupo: um grupo menor não parece uma queda.
 */
export function resumir(valores: readonly number[], maximo = 12): number[] {
  const limite = Math.max(1, Math.floor(maximo));
  if (valores.length <= limite) return [...valores];
  const tamanho = Math.ceil(valores.length / limite);
  const saida: number[] = [];
  // Do fim para o começo: o ponto mais recente nunca fica num grupo pela metade.
  for (let fim = valores.length; fim > 0; fim -= tamanho) {
    const inicio = Math.max(0, fim - tamanho);
    let soma = 0;
    for (let i = inicio; i < fim; i += 1) soma += valores[i];
    saida.unshift(soma / (fim - inicio));
  }
  return saida;
}

/* ---------- os pontos e os textos deles ---------- */

// Nomes fixos: não dependem do Intl de quem roda a tela.
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_EXTENSO = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const DIAS_DA_SEMANA = ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."];

/** "4 de nov." e, se pedir, " de 2025" no fim. */
function diaEMes(dia: string, comAno: boolean): string {
  const p = partesDoDia(dia);
  return `${p.dia} de ${MESES_CURTOS[p.mes - 1]}.${comAno ? ` de ${p.ano}` : ""}`;
}

/** "3 a 9 de nov." ou "29 de set. a 5 de out.", com o ano quando pedir. */
function faixa(inicio: string, fim: string, comAno: boolean): string {
  const a = partesDoDia(inicio);
  const b = partesDoDia(fim);
  if (a.ano !== b.ano) return `${diaEMes(inicio, true)} a ${diaEMes(fim, true)}`;
  if (a.mes !== b.mes) return `${diaEMes(inicio, false)} a ${diaEMes(fim, comAno)}`;
  return `${a.dia} a ${diaEMes(fim, comAno)}`;
}

function periodoDoDia(dia: string, comAno: boolean): string {
  return `${DIAS_DA_SEMANA[diaDaSemana(dia)]}, ${diaEMes(dia, comAno)}`;
}

/** Os pontos (sem valor) de `de` a `ate`, sem buraco. `ate` é o último dia da janela. */
function montarPontos(de: string, ate: string, intervalo: Intervalo): Omit<Ponto, "valor">[] {
  const anoDeReferencia = partesDoDia(ate).ano;
  const pontos: Omit<Ponto, "valor">[] = [];
  let inicio = de;
  while (inicio <= ate) {
    let fim: string;
    if (intervalo === "dia") fim = inicio;
    else if (intervalo === "semana") fim = somarDias(inicio, (7 - diaDaSemana(inicio)) % 7); // até o domingo
    else fim = fimDoMes(inicio);
    if (fim > ate) fim = ate;

    const p = partesDoDia(inicio);
    let rotulo: string;
    let periodo: string;
    if (intervalo === "mes") {
      rotulo = `${MESES_CURTOS[p.mes - 1]}/${String(p.ano).slice(-2)}`;
      const mesInteiro = p.dia === 1 && fim === fimDoMes(inicio);
      if (mesInteiro) periodo = `${MESES_EXTENSO[p.mes - 1]} de ${p.ano}`;
      else if (inicio === fim) periodo = diaEMes(inicio, true);
      else periodo = faixa(inicio, fim, true);
    } else {
      rotulo = `${p.dia} ${MESES_CURTOS[p.mes - 1]}`;
      const comAno = p.ano !== anoDeReferencia || partesDoDia(fim).ano !== anoDeReferencia;
      periodo = inicio === fim ? periodoDoDia(inicio, comAno) : faixa(inicio, fim, comAno);
    }
    pontos.push({ inicio, fim, rotulo, periodo });
    inicio = somarDias(fim, 1);
  }
  return pontos;
}

/** Arredonda para 1 casa. */
function umaCasa(x: number): number {
  return Math.round(x * 10) / 10;
}

/* ---------- as linhas lidas do banco ---------- */

export interface LinhaNegocio {
  value: number | null;
  probability: number | null;
  status: string;
  owner_id: string | null;
  contact_id: string | null;
  created_at: string;
  closed_at: string | null;
  stage: { name?: string | null; color?: string | null; order?: number | null } | null;
}

/** Um negócio ganho, pela data em que foi ganho. Ganho sem `closed_at` não entra (como em Metas). */
export interface LinhaGanho {
  value: number | null;
  closed_at: string;
}

export interface LinhaContato {
  id: string;
  source: string | null;
  created_at: string;
}

export interface LinhaConversa {
  status: string;
  channel: string | null;
  contact_id: string | null;
  created_at: string;
}

export interface LinhasDoPainel {
  /** Negócios pela data de criação. */
  negocios: LinhaNegocio[];
  /** Negócios ganhos pela data do ganho (`closed_at`). */
  ganhos: LinhaGanho[];
  contatos: LinhaContato[];
  conversas: LinhaConversa[];
}

/* ---------- o que a tela recebe ---------- */

export interface EtapaDoPainel {
  stage: string;
  color: string;
  count: number;
  value: number;
  /** A parte desta etapa no total de negócios da janela, de 0 a 100. */
  pct: number;
}

export interface OrigemDoPainel {
  source: string;
  count: number;
  /** A parte desta origem no total de leads da janela, de 0 a 100. */
  pct: number;
}

export interface ChannelConversion {
  channel: string;
  conversations: number;
  /** Negócios da janela cujo contato conversou por este canal. */
  deals: number;
  /** deals / conversations, em porcentagem. */
  rate: number;
}

export interface ReportData {
  janela: JanelaDoPainel;
  intervalo: Intervalo;
  series: Record<MetricaId, SerieDoPainel>;
  deals: {
    /**
     * Agrupado pelo nome da etapa, na ordem do funil: o menor `stage.order` entre
     * as etapas com esse nome (há um `order` por funil); empate pelo nome; etapa
     * sem `order` no fim; "Sem etapa" por último. A cor é a da etapa que deu a ordem.
     */
    byStage: EtapaDoPainel[];
    open: number;
    /** Negócios ganhos na janela, pela data do ganho. */
    won: number;
    lost: number;
    forecast: number;
    /** Receita ganha na janela, pela data do ganho. */
    wonValue: number;
  };
  conversations: {
    total: number;
    open: number;
    closed: number;
    ai: number;
    human: number;
    /** Volume por canal, do maior para o menor. */
    byChannel: { channel: string; count: number }[];
  };
  leads: {
    total: number;
    /**
     * Do maior para o menor (empate pelo nome): as 6 maiores pelo nome e, se
     * sobrarem duas ou mais, o resto somado em "Outras origens", no fim. Origens
     * que só diferem nas maiúsculas ou nos espaços das pontas são uma só, com o
     * primeiro texto lido (sem os espaços); vazia ou nula é "Sem origem".
     */
    bySource: OrigemDoPainel[];
  };
  /** Conversão conversa → negócio por canal, e qual canal converte melhor. */
  conversion: {
    byChannel: ChannelConversion[];
    bestChannel: string | null;
  };
}

/** Quantas origens aparecem pelo nome antes de o resto virar "Outras origens". */
export const ORIGENS_NA_LISTA = 6;
export const OUTRAS_ORIGENS = "Outras origens";
export const SEM_ORIGEM = "Sem origem";
export const SEM_ETAPA = "Sem etapa";

/**
 * As linhas lidas viram o painel. `linhas` pode trazer mais do que a janela
 * atual (a leitura cobre também a janela anterior): o que está fora das duas
 * não conta. Linha com data inválida ou depois de hoje é ignorada (não derruba
 * o painel).
 *
 * - `series.leads`, `series.negocios` e `series.conversas`: quantidade pela data
 *   de criação. `series.receita`: soma de `value` de `ganhos` pela data do ganho.
 * - As quatro séries têm os mesmos pontos (mesmos `inicio`, `fim`, `rotulo` e
 *   `periodo`); só o `valor` muda.
 * - Em todo o período (`dias` null), os pontos vão do primeiro dia com dado em
 *   qualquer das quatro listas até hoje, e o intervalo é `intervaloPara` dos dias
 *   entre os dois, contando os dois. Sem dado nenhum, `pontos` é vazio nas quatro
 *   e o intervalo é "dia". `janela.de` continua null (o começo está em
 *   `pontos[0].inicio`).
 * - `deals`, `conversations`, `leads` e `conversion`: só as linhas da janela
 *   atual. As contas de `deals.open/lost/forecast`, `conversations` e
 *   `conversion` são as do hook antes desta mudança
 *   (`git show 134e654:src/hooks/useReports.ts`).
 */
export function montarPainel(linhas: LinhasDoPainel, dias: number | null, agora: Date): ReportData {
  const janela = janelaDoPeriodo(dias, agora);
  const { ate, de, anteriorDe, anteriorAte } = janela;

  // O dia de cada hora UTC, calculado uma vez: o Intl por linha pesa com dezenas de
  // milhares de linhas. Vale porque os deslocamentos de Brasília sempre foram horas inteiras.
  const diaDaHora = new Map<number, string>();
  const diaDaLinha = (instante: string | null | undefined): string | null => {
    if (!instante) return null;
    const ms = new Date(instante).getTime();
    if (Number.isNaN(ms)) return null;
    const hora = Math.floor(ms / 3_600_000);
    let dia = diaDaHora.get(hora);
    if (dia === undefined) {
      dia = diaDeBrasilia(new Date(hora * 3_600_000));
      diaDaHora.set(hora, dia);
    }
    return dia;
  };
  // O dia de cada linha, calculado uma vez. Inválida ou no futuro vira null e não conta.
  const diaValido = (instante: string | null | undefined) => {
    const dia = diaDaLinha(instante);
    return dia !== null && dia <= ate ? dia : null;
  };
  const negocios = linhas.negocios.map((linha) => ({ linha, dia: diaValido(linha.created_at) }));
  const ganhos = linhas.ganhos.map((linha) => ({ linha, dia: diaValido(linha.closed_at) }));
  const contatos = linhas.contatos.map((linha) => ({ linha, dia: diaValido(linha.created_at) }));
  const conversas = linhas.conversas.map((linha) => ({ linha, dia: diaValido(linha.created_at) }));

  const naJanela = (dia: string | null): boolean => dia !== null && (de === null || dia >= de);
  const naAnterior = (dia: string | null): boolean =>
    dia !== null && anteriorDe !== null && anteriorAte !== null && dia >= anteriorDe && dia <= anteriorAte;

  // O começo dos pontos: o da janela ou, em todo o período, o primeiro dia com dado.
  let primeiro: string | null = de;
  if (primeiro === null) {
    for (const grupo of [negocios, ganhos, contatos, conversas]) {
      for (const { dia } of grupo) if (dia !== null && (primeiro === null || dia < primeiro)) primeiro = dia;
    }
  }
  const intervalo: Intervalo =
    dias !== null ? intervaloPara(janela.dias ?? 1) : primeiro !== null ? intervaloPara(diasEntre(primeiro, ate)) : "dia";
  const base = primeiro !== null ? montarPontos(primeiro, ate, intervalo) : [];

  // Dia → índice do ponto, para cada linha cair no seu ponto sem busca.
  const indiceDoDia = new Map<string, number>();
  base.forEach((ponto, i) => {
    for (let d = ponto.inicio; d <= ponto.fim; d = somarDias(d, 1)) indiceDoDia.set(d, i);
  });

  const serie = <T>(grupo: { linha: T; dia: string | null }[], peso: (linha: T) => number): SerieDoPainel => {
    const valores = base.map(() => 0);
    let total = 0;
    let anterior = 0;
    for (const { linha, dia } of grupo) {
      if (naJanela(dia)) {
        const i = indiceDoDia.get(dia as string);
        const v = peso(linha);
        if (i !== undefined) valores[i] += v;
        total += v;
      } else if (naAnterior(dia)) {
        anterior += peso(linha);
      }
    }
    return {
      pontos: base.map((ponto, i) => ({ ...ponto, valor: valores[i] })),
      total,
      anterior: dias === null ? null : anterior,
    };
  };

  const series: Record<MetricaId, SerieDoPainel> = {
    leads: serie(contatos, () => 1),
    negocios: serie(negocios, () => 1),
    receita: serie(ganhos, (g) => Number(g.value ?? 0)),
    conversas: serie(conversas, () => 1),
  };

  const negociosDaJanela = negocios.filter((n) => naJanela(n.dia)).map((n) => n.linha);
  const ganhosDaJanela = ganhos.filter((g) => naJanela(g.dia)).map((g) => g.linha);
  const contatosDaJanela = contatos.filter((c) => naJanela(c.dia)).map((c) => c.linha);
  const conversasDaJanela = conversas.filter((c) => naJanela(c.dia)).map((c) => c.linha);

  // Negócios por etapa, agrupados pelo nome (cada funil tem a sua "Proposta").
  const etapas = new Map<string, EtapaDoPainel & { ordem: number | null }>();
  let open = 0;
  let lost = 0;
  let forecast = 0;
  for (const d of negociosDaJanela) {
    const nome = d.stage?.name ?? SEM_ETAPA;
    const ordem = typeof d.stage?.order === "number" && Number.isFinite(d.stage.order) ? d.stage.order : null;
    // Etapa sem cor (ou "Sem etapa"): o cinza da marca, como era antes.
    const cor = d.stage?.color ?? VIA.gray500;
    let entrada = etapas.get(nome);
    if (!entrada) {
      entrada = { stage: nome, color: cor, count: 0, value: 0, pct: 0, ordem };
      etapas.set(nome, entrada);
    } else if (ordem !== null && (entrada.ordem === null || ordem < entrada.ordem)) {
      // A cor segue a etapa que dá a ordem; no empate fica a primeira lida.
      entrada.ordem = ordem;
      entrada.color = cor;
    }
    entrada.count += 1;
    entrada.value += Number(d.value ?? 0);
    if (d.status === "open") {
      open += 1;
      forecast += Number(d.value ?? 0) * (Number(d.probability ?? 0) / 100);
    }
    if (d.status === "lost") lost += 1;
  }
  const totalNegocios = negociosDaJanela.length;
  const byStage: EtapaDoPainel[] = [...etapas.values()]
    .sort((a, b) => {
      if ((a.stage === SEM_ETAPA) !== (b.stage === SEM_ETAPA)) return a.stage === SEM_ETAPA ? 1 : -1;
      if ((a.ordem === null) !== (b.ordem === null)) return a.ordem === null ? 1 : -1;
      if (a.ordem !== null && b.ordem !== null && a.ordem !== b.ordem) return a.ordem - b.ordem;
      return a.stage.localeCompare(b.stage, "pt-BR");
    })
    .map(({ stage, color, count, value }) => ({
      stage,
      color,
      count,
      value,
      pct: totalNegocios > 0 ? umaCasa((count / totalNegocios) * 100) : 0,
    }));

  const won = ganhosDaJanela.length;
  const wonValue = ganhosDaJanela.reduce((soma, g) => soma + Number(g.value ?? 0), 0);

  // Conversas: totais, recorte por canal e contatos alcançados em cada canal.
  let cOpen = 0;
  let cClosed = 0;
  let ai = 0;
  let human = 0;
  const channelCount = new Map<string, number>();
  const contactsByChannel = new Map<string, Set<string>>();
  for (const c of conversasDaJanela) {
    if (c.status === "closed") cClosed += 1;
    else cOpen += 1;
    if (c.status === "ai_active") ai += 1;
    if (c.status === "human_takeover") human += 1;

    const channel = c.channel ?? "whatsapp";
    channelCount.set(channel, (channelCount.get(channel) ?? 0) + 1);
    if (c.contact_id) {
      const set = contactsByChannel.get(channel) ?? new Set<string>();
      set.add(c.contact_id);
      contactsByChannel.set(channel, set);
    }
  }

  // Conversão por canal: negócios da janela cujo contato conversou naquele canal.
  // Um contato que falou por dois canais conta nos dois: a métrica é "qual canal
  // participou de negócios", não atribuição exclusiva.
  const dealContacts = new Set(negociosDaJanela.map((d) => d.contact_id).filter(Boolean) as string[]);
  const byChannelConversion: ChannelConversion[] = [...channelCount.entries()]
    .map(([channel, count]) => {
      const reached = contactsByChannel.get(channel) ?? new Set<string>();
      let dealCount = 0;
      for (const contactId of reached) if (dealContacts.has(contactId)) dealCount += 1;
      return { channel, conversations: count, deals: dealCount, rate: count > 0 ? (dealCount / count) * 100 : 0 };
    })
    .sort((a, b) => b.rate - a.rate);

  // Só destaca "melhor canal" com volume mínimo: 1 conversa que virou negócio
  // daria 100% e enganaria a leitura.
  const best = byChannelConversion.find((c) => c.conversations >= 5 && c.deals > 0) ?? null;

  // Leads por origem: as maiores pelo nome; o resto somado só se sobrarem duas ou mais
  // (uma sozinha aparece pelo nome, "Outras origens" com uma só não diria nada).
  // A mesma origem escrita de jeitos diferentes ("whatsapp" do webhook, "WhatsApp" da
  // planilha) é uma linha só, com o primeiro texto lido.
  const origens = new Map<string, { source: string; count: number }>();
  for (const c of contatosDaJanela) {
    const texto = (c.source ?? "").trim();
    const chave = texto.toLocaleLowerCase("pt-BR");
    const entrada = origens.get(chave);
    if (entrada) entrada.count += 1;
    else origens.set(chave, { source: texto || SEM_ORIGEM, count: 1 });
  }
  const totalLeads = contatosDaJanela.length;
  const pctLeads = (count: number) => (totalLeads > 0 ? umaCasa((count / totalLeads) * 100) : 0);
  const ordenadas = [...origens.values()]
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source, "pt-BR"));
  const listadas = ordenadas.length >= ORIGENS_NA_LISTA + 2 ? ordenadas.slice(0, ORIGENS_NA_LISTA) : ordenadas;
  const bySource: OrigemDoPainel[] = listadas.map(({ source, count }) => ({ source, count, pct: pctLeads(count) }));
  if (listadas.length < ordenadas.length) {
    const resto = ordenadas.slice(ORIGENS_NA_LISTA).reduce((soma, o) => soma + o.count, 0);
    bySource.push({ source: OUTRAS_ORIGENS, count: resto, pct: pctLeads(resto) });
  }

  return {
    janela,
    intervalo,
    series,
    deals: { byStage, open, won, lost, forecast, wonValue },
    conversations: {
      total: conversasDaJanela.length,
      open: cOpen,
      closed: cClosed,
      ai,
      human,
      byChannel: [...channelCount.entries()]
        .map(([channel, count]) => ({ channel, count }))
        .sort((a, b) => b.count - a.count),
    },
    leads: { total: totalLeads, bySource },
    conversion: { byChannel: byChannelConversion, bestChannel: best?.channel ?? null },
  };
}
