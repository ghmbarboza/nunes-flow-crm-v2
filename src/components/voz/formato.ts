import { toast } from "sonner";
import type { TomEstado } from "@/components/via";
import { dataCurta } from "@/lib/format";
import { FUSO } from "@/lib/painel";
import { CALL_CATEGORY_LABEL, CALL_STATUS_LABEL, type Call, type PhoneNumber, type VoiceStatus } from "@/hooks/useVoz";

/* O que a tela da Voz calcula e escreve, sem React: os testes leem direto. */

export const SECOES = ["ligacoes", "numeros", "agente", "campanhas"] as const;
export type Secao = (typeof SECOES)[number];
export const SECAO_PADRAO: Secao = "ligacoes";

export const ROTULO_DA_SECAO: Record<Secao, string> = {
  ligacoes: "Ligações",
  numeros: "Números",
  agente: "Agente de voz",
  campanhas: "Campanhas",
};

/** Endereço velho ou digitado à mão cai nas ligações. */
export function secaoDoEndereco(valor: string | null): Secao {
  return (SECOES as readonly string[]).includes(valor ?? "") ? (valor as Secao) : SECAO_PADRAO;
}

/** O número como se lê: "+55 11 4002-8922", "+55 48 99999-0000". Fora do Brasil, como veio. */
export function numeroLegivel(e164: string): string {
  const m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(e164.replace(/\s/g, ""));
  return m ? `+55 ${m[1]} ${m[2]}-${m[3]}` : e164;
}

export function numeroPronto(n: PhoneNumber): boolean {
  return n.status === "active" && !!n.elevenlabs_phone_number_id;
}

/** A tela completa só aparece com credencial e pelo menos um número ligado ao agente. */
export function vozPronta(status: VoiceStatus): boolean {
  return status.credentials.ok && status.numbers.some(numeroPronto);
}

function plural(n: number, um: string, varios: string) {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;
}

/** A linha do cabeçalho: o estado da voz em poucas palavras, nunca instrução. */
export function resumoDaVoz(status: VoiceStatus): string {
  if (!status.credentials.ok) return "Faltam as credenciais";
  const prontos = status.numbers.filter(numeroPronto).length;
  if (prontos === 0) return "Falta conectar um número";
  const agente = status.agent.last_error
    ? "agente com erro"
    : status.agent.elevenlabs_agent_id
      ? "agente pronto"
      : "agente não sincronizado";
  return `${plural(prontos, "número pronto", "números prontos")} · ${agente}`;
}

/** O número pode ligar quando está no agente e com a saída ligada; o agente precisa existir. */
export function podeLigar(status: VoiceStatus): boolean {
  return status.numbers.some((n) => n.elevenlabs_phone_number_id && n.outbound_enabled) && !!status.agent.elevenlabs_agent_id;
}

export function estadoDoNumero(n: PhoneNumber): { tom: TomEstado; rotulo: string } {
  if (numeroPronto(n)) return { tom: "sucesso", rotulo: "Pronto" };
  if (!n.elevenlabs_phone_number_id) return { tom: "atencao", rotulo: "Não conectado ao agente" };
  return { tom: "andamento", rotulo: "Conectando" };
}

/** O erro que a function gravou no número, quando a conexão com o agente falhou. */
export function erroDoNumero(n: PhoneNumber): string | null {
  const meta = n.metadata as { error?: unknown } | null;
  return meta && typeof meta.error === "string" && meta.error ? meta.error : null;
}

/** "45 s", "2 min 10 s", "3 min", "1 h 5 min". Sem duração (ou zero): "". */
export function duracaoLegivel(segundos: number | null | undefined): string {
  if (!segundos || segundos < 0) return "";
  const total = Math.round(segundos);
  if (total < 60) return `${total} s`;
  const h = Math.floor(total / 3600);
  const min = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return min > 0 ? `${h} h ${min} min` : `${h} h`;
  return s > 0 ? `${min} min ${s} s` : `${min} min`;
}

const FORMATO_DA_HORA = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: FUSO });

/** "12 de nov. às 14:05", no relógio de Brasília. `hoje` só para os testes. */
export function dataEHora(iso: string, hoje?: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "";
  return `${dataCurta(iso, hoje)} às ${FORMATO_DA_HORA.format(data)}`;
}

export const LIGACAO_VIVA = ["queued", "ringing", "in_progress"];

export function ligacaoViva(c: Call): boolean {
  return LIGACAO_VIVA.includes(c.status);
}

const TOM_DA_LIGACAO: Record<string, TomEstado> = {
  queued: "andamento",
  ringing: "andamento",
  in_progress: "andamento",
  completed: "sucesso",
  busy: "atencao",
  no_answer: "atencao",
  failed: "erro",
  canceled: "neutro",
};

export function estadoDaLigacao(c: Call): { tom: TomEstado; rotulo: string } {
  return { tom: TOM_DA_LIGACAO[c.status] ?? "neutro", rotulo: CALL_STATUS_LABEL[c.status] ?? c.status };
}

/** O nome do contato; sem contato, o número do outro lado. */
export function nomeDaLigacao(c: Call): string {
  if (c.contacts) return [c.contacts.first_name, c.contacts.last_name].filter(Boolean).join(" ");
  return (c.direction === "inbound" ? c.from_number : c.to_number) ?? "Número desconhecido";
}

export function direcaoDaLigacao(c: Call): string {
  return c.direction === "inbound" ? "Recebida" : "Feita pela IA";
}

/** A classificação que a IA deu à ligação ("Reunião marcada"), ou nada. */
export function categoriaDaLigacao(c: Call): string | null {
  const categoria = (c.classification as { category?: string } | null)?.category;
  return categoria ? CALL_CATEGORY_LABEL[categoria] ?? categoria : null;
}

export type Fala = { role: string; message: string };

export function transcricaoDaLigacao(c: Call): Fala[] {
  return Array.isArray(c.transcript) ? (c.transcript as Fala[]) : [];
}

const ESTADO_DA_CAMPANHA: Record<string, { tom: TomEstado; rotulo: string }> = {
  running: { tom: "andamento", rotulo: "Em andamento" },
  paused: { tom: "atencao", rotulo: "Pausada" },
  canceled: { tom: "neutro", rotulo: "Cancelada" },
  completed: { tom: "sucesso", rotulo: "Concluída" },
};

export function estadoDaCampanha(status: string): { tom: TomEstado; rotulo: string } {
  return ESTADO_DA_CAMPANHA[status] ?? { tom: "neutro", rotulo: status };
}

/** "12 de 40 ligadas · 10 concluídas · 2 falhas". Recém-criada: quando começa. */
export function andamentoDaCampanha(c: { status: string; total: number; placed: number; completed: number; failed: number }): string {
  if (c.status === "running" && c.placed === 0) return `${plural(c.total, "contato", "contatos")} · começa em até um minuto`;
  const partes = [`${c.placed.toLocaleString("pt-BR")} de ${plural(c.total, "ligada", "ligadas")}`];
  if (c.completed > 0) partes.push(plural(c.completed, "concluída", "concluídas"));
  if (c.failed > 0) partes.push(plural(c.failed, "falha", "falhas"));
  return partes.join(" · ");
}

/**
 * Erro sempre avisa. O título diz o que falhou; o motivo (a frase que a function
 * já escreve para a tela) vai embaixo.
 */
export function avisarErro(oQueFalhou: string, e: unknown) {
  const motivo = e instanceof Error && e.message ? e.message : undefined;
  toast.error(oQueFalhou, motivo ? { description: motivo } : undefined);
}
