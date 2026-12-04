/**
 * O convite do primeiro dia: o balão do canto chama o administrador novo para ver o
 * assistente melhorar a IA dele, com o show do cursor. O estado fica no aparelho, sem
 * migration (docs/spec-assistente-convite.md).
 */
import { diaDeBrasilia } from "@/lib/painel";
import type { EstadoDoCanal, PendenciaDoCanal } from "@/lib/channelStatus";

/** O convite aparece no máximo duas vezes: no primeiro dia e, depois de um "Agora não", num dia seguinte. */
export const MAX_APARICOES_DO_CONVITE = 2;
export const TEXTO_DO_CONVITE = "Posso deixar sua IA de atendimento mais afiada agora. Quer ver?";
/** O pedido que leva à revisão geral, que tem o show do cursor. */
export const PEDIDO_DO_CONVITE = "Melhore o prompt do meu agente";

export interface EstadoDoConvite {
  /** Em quantos dias o convite já apareceu. */
  aparicoes: number;
  /** O dia de Brasília (AAAA-MM-DD) da última aparição. */
  ultimoDia: string | null;
  /** O dia do último "Agora não" (ou Esc): nesse dia ele não volta. */
  dispensadoEm: string | null;
  /** A pessoa tocou em "Me mostra": o convite não volta. */
  aceito: boolean;
}

export const ESTADO_VAZIO: EstadoDoConvite = Object.freeze({ aparicoes: 0, ultimoDia: null, dispensadoEm: null, aceito: false });

export interface CtxDoConvite {
  admin: boolean;
  tourVisto: boolean;
  /** A pessoa já abriu o painel alguma vez (via:canto-visto): já conhece o assistente. */
  cantoVisto: boolean;
  /** Já há conversa com o assistente no banco: vale em qualquer aparelho. */
  jaConversou: boolean;
  /** As conversas ainda não chegaram: sem saber se há conversa, o convite não decide. */
  carregando: boolean;
  /** O assistente está respondendo: o convite não interrompe. */
  enviando: boolean;
  /** A rota é das telas da plataforma (a regra do ConviteDoCanto). */
  naCasca: boolean;
  /** O dia de Brasília de agora. */
  hoje: string;
  estado: EstadoDoConvite;
}

/** O dia de Brasília do instante: o convite conta dias do calendário de quem usa, não do UTC. */
export function diaDoConvite(agora: Date): string {
  return diaDeBrasilia(agora);
}

/**
 * Todas as regras do convite: só administrador, depois do tour, sem canto visto e sem
 * conversa, fora de uma resposta, nunca depois de aceito nem no dia do "Agora não", e
 * até 2 dias (o dia já contado segue valendo até acabar).
 */
export function deveConvidar(ctx: CtxDoConvite): boolean {
  const { estado, hoje } = ctx;
  if (!ctx.admin || !ctx.tourVisto || ctx.cantoVisto || !ctx.naCasca) return false;
  if (ctx.carregando || ctx.jaConversou || ctx.enviando) return false;
  if (estado.aceito || estado.dispensadoEm === hoje) return false;
  return estado.ultimoDia === hoje || estado.aparicoes < MAX_APARICOES_DO_CONVITE;
}

/** Conta uma aparição por dia: mostrar de novo no mesmo dia não gasta outra. */
export function aoMostrar(estado: EstadoDoConvite, hoje: string): EstadoDoConvite {
  if (estado.ultimoDia === hoje) return estado;
  return { ...estado, aparicoes: estado.aparicoes + 1, ultimoDia: hoje };
}

/** "Agora não" ou Esc: some hoje e pode voltar num dia seguinte, se ainda houver aparição. */
export function aoDispensar(estado: EstadoDoConvite, hoje: string): EstadoDoConvite {
  return { ...estado, dispensadoEm: hoje };
}

/** "Me mostra": o convite não volta, mesmo se o show falhar (a resposta com o link é o plano B). */
export function aoAceitar(estado: EstadoDoConvite): EstadoDoConvite {
  return { ...estado, aceito: true };
}

/** Os outros convites do canto (ERP e continuar) esperam o dia seguinte quando o do assistente apareceu hoje. */
export function erpEspera(estado: EstadoDoConvite, hoje: string): boolean {
  return estado.ultimoDia === hoje;
}

/** A chave do estado no aparelho: a outra aba avisa por ela (o evento `storage`). */
export const chaveDoConvite = (userId: string) => `via:convite-assistente:${userId}`;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const diaOuNulo = (v: unknown): string | null => (typeof v === "string" && DIA.test(v) ? v : null);

/** O estado guardado neste aparelho (via:convite-assistente:<userId>), ou ESTADO_VAZIO se faltar ou vier estranho. */
export function lerConvite(userId: string): EstadoDoConvite {
  try {
    const bruto = window.localStorage.getItem(chaveDoConvite(userId));
    if (!bruto) return ESTADO_VAZIO;
    const v: unknown = JSON.parse(bruto);
    if (!v || typeof v !== "object" || Array.isArray(v)) return ESTADO_VAZIO;
    const o = v as Record<string, unknown>;
    const aparicoes = typeof o.aparicoes === "number" && Number.isInteger(o.aparicoes) && o.aparicoes >= 0 ? o.aparicoes : 0;
    return {
      aparicoes,
      ultimoDia: diaOuNulo(o.ultimoDia),
      dispensadoEm: diaOuNulo(o.dispensadoEm),
      aceito: o.aceito === true,
    };
  } catch {
    // Sem armazenamento ou JSON quebrado: começa do zero, e a tela guarda na memória.
    return ESTADO_VAZIO;
  }
}

export function gravarConvite(userId: string, estado: EstadoDoConvite): void {
  try {
    window.localStorage.setItem(chaveDoConvite(userId), JSON.stringify(estado));
  } catch {
    /* sem armazenamento: o estado vale na memória da tela (ConviteDoCanto) */
  }
}

/* ---------- o convite do canal: conectar o WhatsApp ---------- */

/**
 * O convite do canal chama o admin para conectar o WhatsApp (ou terminar a conexão que
 * ficou no meio). Sem o canal, a atendente não recebe mensagens: ele vem antes dos
 * outros balões do canto. "Agora não" vale 1 dia neste aparelho, como o de continuar.
 */
export const ADIAR_CANAL_MS = 24 * 60 * 60 * 1000;
/** Depois de tantos "Agora não", o convite do canal não volta (quem usa o CRM sem WhatsApp). */
export const MAX_ADIAMENTOS_DO_CANAL = 3;

export interface TextosDoConviteDoCanal {
  titulo: string;
  texto: string;
  /** O botão principal: "Conectar" sem nada começado; "Continuar" com a conexão no meio. */
  rotuloAbrir: string;
}

/** Os textos do balão do canal: sem pendência, conectar; com ela, o que falta para terminar. */
export function textosDoConviteDoCanal(pendencia: PendenciaDoCanal | null | undefined): TextosDoConviteDoCanal {
  if (!pendencia) {
    return {
      titulo: "Vamos conectar o WhatsApp?",
      texto: "Sem ele, a sua atendente não recebe mensagens. Leva poucos minutos, e eu te guio em cada passo.",
      rotuloAbrir: "Conectar",
    };
  }
  const titulo = "Vamos terminar de conectar o WhatsApp?";
  switch (pendencia.tipo) {
    case "webhook_meta":
      return { titulo, texto: "Eu guardei onde paramos. Falta só cadastrar o webhook na Meta.", rotuloAbrir: "Continuar" };
    case "qr_evolution":
    case "evolution_caiu":
      return { titulo, texto: "A instância já está no servidor. Falta só ler o QR Code com o celular.", rotuloAbrir: "Continuar" };
    case "zernio_login":
    case "zernio_sem_canal":
      return { titulo, texto: "A chave da Zernio já está salva. Falta entrar na conta do WhatsApp.", rotuloAbrir: "Continuar" };
  }
}

export interface CtxDoConviteDoCanal {
  admin: boolean;
  /** O status do canal já chegou do banco: antes disso ele diria "não conectado" sem ser. */
  pronto: boolean;
  estado: EstadoDoCanal;
  /** Até quando (ms) vale o "Agora não" deste aparelho; null sem adiamento. */
  adiadoAte: number | null;
  agora: number;
  /** A pessoa já tocou em "Conectar" (ou "Continuar") nesta carga: está conectando. */
  aberto: boolean;
  /** Quantos "Agora não" já houve neste aparelho; ausente conta como zero. */
  adiamentos?: number;
}

/**
 * As regras do convite do canal: só admin, com o status lido, nunca conectado, nem
 * depois do "Conectar" desta carga, nem no dia do "Agora não". O tour visto, o painel
 * fechado e a rota da casca entram pelo `mostrar` do ConviteDoCanto, como nos outros.
 */
export function deveConvidarCanal(ctx: CtxDoConviteDoCanal): boolean {
  if (!ctx.admin || !ctx.pronto || ctx.estado === "conectado" || ctx.aberto) return false;
  if ((ctx.adiamentos ?? 0) >= MAX_ADIAMENTOS_DO_CANAL) return false;
  return ctx.adiadoAte === null || ctx.agora >= ctx.adiadoAte;
}

/** A chave do "Agora não" do canal neste aparelho: o canal é da organização. */
export const chaveDoAdiamentoDoCanal = (orgId: string) => `via:convite-canal:${orgId}`;

/** A hora (ms) do último "Agora não" do convite do canal neste aparelho; null se não houve. */
export function lerAdiamentoDoCanal(orgId: string): number | null {
  try {
    const hora = Date.parse(window.localStorage.getItem(chaveDoAdiamentoDoCanal(orgId)) ?? "");
    return Number.isNaN(hora) ? null : hora;
  } catch {
    // Sem armazenamento: vale o que a tela guardou (ConviteDoCanto).
    return null;
  }
}

/** A chave da contagem de "Agora não" do canal neste aparelho. */
export const chaveDosAdiamentosDoCanal = (orgId: string) => `via:convite-canal-vezes:${orgId}`;

/** Quantos "Agora não" o convite do canal já levou neste aparelho. */
export function lerAdiamentosDoCanal(orgId: string): number {
  try {
    const n = Number.parseInt(window.localStorage.getItem(chaveDosAdiamentosDoCanal(orgId)) ?? "0", 10);
    return Number.isNaN(n) ? 0 : n;
  } catch {
    return 0;
  }
}

/** "Agora não" (ou Esc) no convite do canal: some por 1 dia neste aparelho, e conta uma vez. */
export function adiarConviteDoCanal(orgId: string, agora: number = Date.now()): void {
  try {
    window.localStorage.setItem(chaveDosAdiamentosDoCanal(orgId), String(lerAdiamentosDoCanal(orgId) + 1));
    window.localStorage.setItem(chaveDoAdiamentoDoCanal(orgId), new Date(agora).toISOString());
  } catch {
    /* sem armazenamento: vale a memória da tela (ConviteDoCanto) */
  }
}

/** O "Depois" do fim do tour pede o convite no canto: um "Agora não" antigo não vale mais. */
export function esquecerAdiamentoDoCanal(orgId: string): void {
  try {
    window.localStorage.removeItem(chaveDoAdiamentoDoCanal(orgId));
  } catch {
    /* sem armazenamento: nada guardado para esquecer */
  }
}
