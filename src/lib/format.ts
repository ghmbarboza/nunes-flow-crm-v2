import { diaDeBrasilia } from "@/lib/painel";

/**
 * Formatação pt-BR compartilhada. Antes cada componente instanciava seu próprio
 * `Intl.NumberFormat`/`toLocaleDateString`; centralizar mantém moeda, data e hora
 * consistentes em todo o CRM (cards do Kanban, tabelas, drawers, timeline).
 */

export function formatCurrency(value: number | null | undefined, currency = "BRL") {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: currency || "BRL",
  }).format(Number(value ?? 0));
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Prazo é DATA, não instante — e é aí que mora um erro de um dia.
 *
 * `new Date("2026-08-18")` é lido como meia-noite UTC. No Brasil (UTC-3) isso é
 * 17/08 às 21h, então a tarefa criada para o dia 18 aparecia como 17 em toda a
 * interface. O usuário escolhia uma data e o sistema mostrava outra.
 *
 * `dataParaISO` grava ao MEIO-DIA local: longe das duas bordas do dia, o valor
 * sobrevive a qualquer fuso entre -11 e +11 sem trocar de data.
 */
export function dataParaISO(data: string): string {
  // `${data}T12:00:00` sem sufixo Z é interpretado no fuso local, que é o que
  // se quer: o dia 18 escolhido pelo usuário é o dia 18 onde ele está.
  return new Date(`${data}T12:00:00`).toISOString();
}

/**
 * Formata prazo tratando o valor como data pura.
 *
 * Lê o dia direto do ISO em vez de converter por fuso. Sem isso, os registros
 * gravados antes de `dataParaISO` (meia-noite UTC) continuariam exibindo o dia
 * anterior para sempre.
 */
export function formatDueDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : formatDate(iso);
}

// O dia já vem decidido ("AAAA-MM-DD"); o meio-dia UTC formatado em UTC escreve esse dia em qualquer fuso.
const CURTA = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", timeZone: "UTC" });
const CURTA_COM_ANO = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * A data curta das listas: "12 de nov." no ano de hoje e "15 de jan. de 2027" em outro.
 * O dia é o de Brasília. Texto só com data ("2026-11-19") é aquele dia: passar por UTC
 * o levaria para a véspera. `hoje` é o dia de Brasília (padrão: agora). Inválido: "".
 */
export function dataCurta(instante: string | Date, hoje?: string): string {
  let dia: string;
  if (typeof instante === "string" && /^\d{4}-\d{2}-\d{2}$/.test(instante)) {
    dia = instante;
  } else {
    try {
      dia = diaDeBrasilia(instante);
    } catch {
      return "";
    }
  }
  const [ano, mes, d] = dia.split("-").map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, d, 12));
  if (Number.isNaN(data.getTime())) return "";
  const anoDeHoje = (hoje ?? diaDeBrasilia(new Date())).slice(0, 4);
  return (dia.slice(0, 4) === anoDeHoje ? CURTA : CURTA_COM_ANO).format(data);
}

const HORA_DE_BRASILIA = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/**
 * A data das listas de conversa (Conversas, E-mail): hoje, a hora ("14:32"); antes, a data
 * curta ("12 de nov."). O dia é o de Brasília. Inválido: "".
 */
export function quandoNaLista(instante: string, hoje: string = diaDeBrasilia(new Date())): string {
  const data = new Date(instante);
  if (Number.isNaN(data.getTime())) return "";
  return diaDeBrasilia(data) === hoje ? HORA_DE_BRASILIA.format(data) : dataCurta(data, hoje);
}

/**
 * A hora de uma mensagem: hoje, só a hora ("14:32"); antes, o dia e a hora ("12 de nov., 14:32").
 * O dia e a hora são os de Brasília. Vazio ou inválido: "".
 */
export function quandoComHora(instante: string | null | undefined, hoje: string = diaDeBrasilia(new Date())): string {
  if (!instante) return "";
  const data = new Date(instante);
  if (Number.isNaN(data.getTime())) return "";
  const hora = HORA_DE_BRASILIA.format(data);
  return diaDeBrasilia(data) === hoje ? hora : `${dataCurta(data, hoje)}, ${hora}`;
}
