import { AREAS, caminhoInicial } from "../areas";
import { comArtigo } from "@/lib/ferramentaExterna";
import { AREA_FIXA, type MenuDoModelo } from "@/lib/modeloDoCRM";
import type { PendenciaDoCanal } from "@/lib/channelStatus";

/**
 * O WhatsApp que ainda falta conectar, no fim do tour: `pendencia` diz o que ficou no
 * meio (src/lib/channelStatus.ts); null quando nada começou.
 */
export interface CanalNoFim {
  pendencia: PendenciaDoCanal | null;
}

/**
 * As paradas do tour da plataforma (o PARADAS da referência, com as áreas do CRM).
 *
 * O guia não usa coordenadas fixas: cada parada diz o que mostrar por `alvos` (ids de
 * DOM, ou um seletor que começa com `[`), em ordem de preferência, e vale o primeiro
 * visível. Assim a mesma lista serve ao computador (o item do menu lateral) e ao
 * celular (o item do dock e, sem item, o "Mais").
 */
export interface ContextoParada {
  /** O nome da atendente de IA (`useAIConfig().data?.agent_name`), ou `null` sem nome. */
  atendente: string | null;
  /**
   * O sistema que a empresa disse usar na conversa do onboarding
   * (src/lib/ferramentaExterna.ts): `null` quando não usa; `nome` null quando
   * usa mas não disse qual.
   */
  sistema?: { nome: string | null } | null;
  /**
   * O canal que falta conectar (só admin, com o status já lido). Sem ele (conectado,
   * membro ou o status ainda chegando), o fim fala como antes.
   */
  canal?: CanalNoFim | null;
}

/**
 * O fim do tour com o WhatsApp por conectar: sem ele a atendente não recebe mensagens,
 * então o canal vem antes do convite do sistema. Com a conexão no meio, diz o que falta.
 */
export function textoDoFimComCanal(pendencia: PendenciaDoCanal | null | undefined): string {
  if (!pendencia) {
    return "Tudo pronto. Falta só conectar o WhatsApp: sem ele, a sua atendente não recebe mensagens. Eu te levo lá e te guio em cada passo.";
  }
  switch (pendencia.tipo) {
    case "webhook_meta":
      return "Tudo pronto. O WhatsApp está quase lá: falta cadastrar o webhook na Meta. Leva uns 3 minutos, e eu te guio.";
    case "qr_evolution":
    case "evolution_caiu":
      return "Tudo pronto. O número já está no servidor: falta ler o QR Code com o celular. Eu te levo lá.";
    case "zernio_login":
    case "zernio_sem_canal":
      return "Tudo pronto. A chave da Zernio já está salva: falta entrar na conta do WhatsApp. Eu te levo lá.";
  }
}

/** O botão principal do fim com o canal: conectar do zero ou terminar o que ficou no meio. */
export function acaoDoCanalNoFim(pendencia: PendenciaDoCanal | null | undefined): string {
  return pendencia ? "Terminar a conexão" : "Conectar o WhatsApp";
}

export type Papel = "admin" | "membro";

export interface Parada {
  id: string;
  rotulo: string;
  texto: (ctx: ContextoParada) => string;
  /** O que a parada mostra, em ordem de preferência; vale o primeiro visível. Vazio: o balão fica no centro. */
  alvos: readonly string[];
  /** A rota que a parada abre (sem rota, fica onde está). */
  rota?: string;
  /** Só o admin vê esta parada. */
  soAdmin?: boolean;
  /** A última parada: balão centralizado no alto, texto maior, "Começar a usar". */
  fim?: boolean;
}

function caminhoDa(areaId: string, reserva: string): string {
  return AREAS.find((a) => a.id === areaId)?.caminho ?? reserva;
}

/** Uma parada de área: o item do menu, o do dock ou o "Mais". */
function deArea(areaId: string, rotulo: string, texto: Parada["texto"], reserva: string, soAdmin?: boolean): Parada {
  return {
    id: areaId,
    rotulo,
    texto,
    alvos: [`menu-${areaId}`, `dock-${areaId}`, "dock-mais"],
    rota: caminhoDa(areaId, reserva),
    ...(soAdmin ? { soAdmin } : {}),
  };
}

export const PARADAS: readonly Parada[] = [
  {
    id: "menu",
    rotulo: "O menu",
    texto: () => "Este é o seu menu. Tudo da plataforma fica aqui. Vou te mostrar as áreas principais.",
    alvos: ["menu-lateral", '[data-testid="dock"]'],
  },
  // As áreas na ordem do menu (src/components/casca/areas.ts): o Dashboard, Negócios, Contatos...
  deArea("dashboard", "Dashboard", () => "Os números do dia num lugar só: negócios, metas e atendimento.", "/dashboard"),
  deArea(
    "negocios",
    "Negócios",
    () => "O funil de vendas. Cada negócio anda de etapa conforme a conversa avança.",
    "/deals",
  ),
  deArea(
    "contatos",
    "Contatos",
    () => "Cada pessoa que fala com a sua empresa vira um contato, com todo o histórico.",
    "/contacts",
  ),
  deArea("tarefas", "Tarefas", () => "O que precisa ser feito hoje, por você e pela equipe.", "/tasks"),
  deArea(
    "whatsapp",
    "WhatsApp",
    // Sem artigo antes do nome: ele pode ser de qualquer gênero.
    ({ atendente }) =>
      `As conversas com os clientes ficam aqui. ${atendente ?? "A IA"} responde por você, e você pode assumir qualquer conversa quando quiser.`,
    "/whatsapp",
  ),
  deArea(
    "configuracoes",
    "Configurações",
    () => "A atendente, o funil, os canais e a equipe ficam aqui.",
    "/settings",
    true,
  ),
  {
    id: "integracoes",
    rotulo: "Integrações",
    // Todo admin vê esta parada. Com um sistema a conectar, ela fala dele e promete o
    // convite do fim; sem, mostra o que se conecta ali.
    texto: ({ sistema }) => {
      if (!sistema) return "Aqui você conecta o WhatsApp, o e-mail, a agenda e os sistemas da empresa.";
      const quem = sistema.nome?.trim() ? `${comArtigo(sistema.nome)} se conecta` : "os sistemas da empresa se conectam";
      return `É aqui que ${quem} ao Flow CRM. Quando o passeio acabar, eu te mostro como.`;
    },
    alvos: ["integracoes-ferramentas", "menu-configuracoes", "dock-configuracoes", "dock-mais"],
    rota: "/settings/integrations",
    soAdmin: true,
  },
  {
    id: "conta",
    rotulo: "Sua conta",
    // No computador, a conta e o sino moram no pé do menu; no celular, no topo.
    texto: () =>
      "Aqui ficam os avisos e a sua conta. Quando o passeio acabar, é no menu da sua conta que você vê o tour de novo.",
    alvos: ["lado-conta", "topo"],
  },
  {
    id: "pronto",
    rotulo: "Pronto",
    // O WhatsApp por conectar vem primeiro (sem ele a atendente não recebe mensagens);
    // o convite do sistema espera a vez no canto.
    texto: ({ sistema, canal }) => {
      if (canal) return textoDoFimComCanal(canal.pendencia);
      return sistema
        ? `Tudo pronto. Agora vamos conectar ${comArtigo(sistema.nome)}: o convite está aqui no canto.`
        : "Tudo pronto. Se precisar de mim, estou aqui no canto, embaixo.";
    },
    alvos: [],
    rota: caminhoDa("dashboard", "/dashboard"),
    fim: true,
  },
];

/** Quantas áreas do modelo o tour mostra além do Dashboard: as primeiras, na ordem dele. */
const AREAS_NO_TOUR = 5;

/** A parada de uma área do modelo: a de sempre quando existe; senão, a descrição da área. */
function paradaDaArea(areaId: string): Parada | null {
  const daLista = PARADAS.find((p) => p.id === areaId);
  if (daLista) return daLista;
  const area = AREAS.find((a) => a.id === areaId);
  if (!area) return null;
  return deArea(area.id, area.rotulo, () => area.descricao, area.caminho, area.soAdmin);
}

/**
 * As paradas do papel: o admin vê todas (10, com Configurações e Integrações); quem é
 * da equipe não vê as do admin (8).
 *
 * Com o modelo do CRM aprovado, o tour segue o menu dele: o menu, o Dashboard (o
 * primeiro do "Seu CRM"), as 5 primeiras áreas do modelo na ordem, Configurações e
 * Integrações (só admin), a conta e o fim, que abre a tela inicial do modelo. O
 * Dashboard não ocupa vaga das áreas do modelo. Sem modelo (ou sem área que se
 * reconheça), as paradas de sempre.
 */
export function paradasDoTour(papel: Papel, modelo: MenuDoModelo | null = null): readonly Parada[] {
  const doPapel = (p: Parada) => papel === "admin" || !p.soAdmin;
  const doModelo = (modelo?.areas ?? []).map(paradaDaArea).filter((p): p is Parada => !!p);
  // Como no menu: o Dashboard que a regra põe na frente não faz um modelo sozinho.
  if (!modelo || doModelo.length === 0) return PARADAS.filter(doPapel);
  // O Dashboard vai na frente e fica fora da conta das vagas: até 6 áreas no tour.
  const areas = [paradaDaArea(AREA_FIXA)!, ...doModelo.filter((p) => p.id !== AREA_FIXA).slice(0, AREAS_NO_TOUR)];

  const parada = (id: string) => PARADAS.find((p) => p.id === id)!;
  const pronto = parada("pronto");
  return [
    parada("menu"),
    ...areas,
    parada("configuracoes"),
    parada("integracoes"),
    parada("conta"),
    { ...pronto, rota: caminhoInicial(modelo) },
  ].filter(doPapel);
}

/**
 * O texto da parada com o nome da atendente (sem nome, a parada fala da IA),
 * quando a empresa usa um sistema, com o nome dele, e, no fim, com o canal que
 * falta conectar.
 */
export function textoDaParada(
  parada: Parada,
  agentName: string | null | undefined,
  sistema: { nome: string | null } | null = null,
  canal: CanalNoFim | null = null,
): string {
  const atendente = agentName?.trim() || null;
  return parada.texto({ atendente, sistema: sistema ? { nome: sistema.nome?.trim() || null } : null, canal });
}

/** Um alvo da lista: id, ou seletor quando começa com `[`. */
export function acharAlvo(alvo: string, doc: Document = document): HTMLElement | null {
  if (alvo.startsWith("[")) return doc.querySelector<HTMLElement>(alvo);
  return doc.getElementById(alvo);
}

/** Está na tela: existe, tem tamanho e não está escondido. */
export function visivel(el: Element | null): el is HTMLElement {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const estilo = el.ownerDocument.defaultView?.getComputedStyle(el);
  return !estilo || (estilo.visibility !== "hidden" && estilo.display !== "none");
}

/** O primeiro alvo visível da parada, ou `null` (o balão fica no centro). */
export function primeiroAlvoVisivel(alvos: readonly string[], doc: Document = document): HTMLElement | null {
  for (const alvo of alvos) {
    const el = acharAlvo(alvo, doc);
    if (visivel(el)) return el;
  }
  return null;
}

/** A parada que um elemento clicado representa (item do menu ou do dock), ou -1. */
export function paradaDoElemento(el: Element | null, paradas: readonly Parada[]): number {
  let atual: Element | null = el;
  while (atual) {
    const id = atual.id;
    if (id && /^(menu|dock)-/.test(id) && id !== "menu-lateral" && id !== "dock-mais") {
      const n = paradas.findIndex((p) => p.alvos.includes(id));
      if (n >= 0) return n;
    }
    atual = atual.parentElement;
  }
  return -1;
}
