/**
 * Quando o "Seu dia" abre sozinho (docs/spec-assistente-seu-dia.md, seção 1).
 * Regras puras, cada uma com teste. A marca fica no aparelho, por usuário
 * (localStorage), para não precisar de migration.
 */

import { CELULAR_ATE } from "@/components/assistente/posicaoDoCanto";

/**
 * Fechou sem usar estas aberturas automáticas seguidas: para de abrir sozinho e
 * fica só o número. Conta aberturas, não dias do calendário: dia sem abertura
 * automática (vazio, link direto, tour) não entra na conta.
 */
export const DIAS_SEM_USO_PARA_DESLIGAR = 3;

/**
 * Abaixo desta largura o painel do assistente vira tela cheia (o mesmo corte do
 * canto, CELULAR_ATE): ali aparece o balão no canto, no lugar do painel.
 */
export const LARGURA_MINIMA_DO_PAINEL = CELULAR_ATE + 1;

/** O que o aparelho lembra da abertura, por usuário. */
export interface MarcaDoDia {
  /** O último dia de Brasília ("AAAA-MM-DD") em que abriu sozinho. */
  ultimoDia: string | null;
  /** Aberturas automáticas seguidas fechadas sem uso. */
  diasSemUso: number;
  /** "pessoa": clicou em "Não abrir sozinho". "sem_uso": 3 aberturas automáticas seguidas fechadas sem uso. */
  desligado: null | "pessoa" | "sem_uso";
}

/** Congelada: lerMarca devolve sempre esta mesma, então quem muda, copia. */
export const MARCA_VAZIA: MarcaDoDia = Object.freeze({ ultimoDia: null, diasSemUso: 0, desligado: null });

/**
 * Tudo o que decide a abertura. decidirAbertura só roda depois que o
 * carregamento do Seu dia terminou: com os números ainda a caminho, todo dia
 * pareceria vazio.
 */
export interface CtxAbertura {
  /** O dia de Brasília de agora. */
  hoje: string;
  largura: number;
  rotaInicial: string;
  buscaInicial: string;
  /**
   * O dia de Brasília de organizations.setup_completed_at. null conta como "já
   * passou" (abre): não trava quem não tem a data.
   */
  diaDoOnboarding: string | null;
  tourAtivo: boolean;
  tourVisto: boolean;
  /**
   * Qualquer balão do canto na tela: o do primeiro dia, o do sistema da empresa ou o de
   * continuar (o ConviteDoCanto avisa pelo aoDecidir). Um balão por dia: o Seu dia espera.
   */
  conviteNaTela: boolean;
  naCasca: boolean;
  /** O número do botão (SeuDia.pendentes). */
  pendentes: number;
  /**
   * Reuniões de hoje. Dia vazio é pendentes === 0 && reunioesHoje === 0: dia só
   * com reunião abre, para oferecer o "Preparar".
   */
  reunioesHoje: number;
  marca: MarcaDoDia;
}

/** Por que abriu ou não abriu: um literal por regra, para o teste dizer qual pegou. */
export type MotivoDaAbertura =
  | "abre"
  | "ja_abriu_hoje"
  | "dia_do_onboarding"
  | "tela_estreita"
  | "dia_vazio"
  | "link_direto"
  | "tour"
  | "convite_na_tela"
  | "fora_da_casca"
  | "desligado_pela_pessoa"
  | "desligado_sem_uso";

export type Abertura = { modo: "painel" | "balao" | "nada"; motivo: MotivoDaAbertura };

const nada = (motivo: MotivoDaAbertura): Abertura => ({ modo: "nada", motivo });

/**
 * A primeira regra que bate decide, na ordem da spec (seção 1). A tela estreita
 * fica por último de propósito: o balão segue as mesmas regras do painel e só
 * toma o lugar dele quando todas as outras deixam abrir.
 */
export function decidirAbertura(ctx: CtxAbertura): Abertura {
  const { marca, hoje } = ctx;
  if (marca.desligado === "pessoa") return nada("desligado_pela_pessoa");
  if (marca.desligado === "sem_uso") return nada("desligado_sem_uso");
  if (marca.ultimoDia === hoje) return nada("ja_abriu_hoje");
  // Dias "AAAA-MM-DD" se comparam como texto. Sem a data, conta como já passou.
  if (ctx.diaDoOnboarding && hoje <= ctx.diaDoOnboarding) return nada("dia_do_onboarding");
  if (!ctx.naCasca) return nada("fora_da_casca");
  if (ctx.tourAtivo || !ctx.tourVisto) return nada("tour");
  // Um balão por dia: com um convite do canto na tela, o Seu dia fica só no número.
  if (ctx.conviteNaTela) return nada("convite_na_tela");
  // Dia só com reunião abre, para oferecer o "Preparar".
  if (ctx.pendentes === 0 && ctx.reunioesHoje === 0) return nada("dia_vazio");
  if (ehLinkDireto(ctx.rotaInicial, ctx.buscaInicial)) return nada("link_direto");
  if (ctx.largura < LARGURA_MINIMA_DO_PAINEL) return { modo: "balao", motivo: "tela_estreita" };
  return { modo: "painel", motivo: "abre" };
}

/** A marca quando o painel (ou o balão) abre sozinho: grava ultimoDia = hoje. */
export function aoAbrirSozinho(marca: MarcaDoDia, hoje: string): MarcaDoDia {
  return { ...marca, ultimoDia: hoje };
}

/**
 * Um balão do canto (convite) apareceu hoje: gasta o dia do Seu dia
 * (ultimoDia = hoje), sem mexer nos dias sem uso. Um balão por dia.
 */
export function aoConviteNoDia(marca: MarcaDoDia, hoje: string): MarcaDoDia {
  // O convite não é abertura do Seu dia: não conta como uso nem como falta de uso.
  return { ...marca, ultimoDia: hoje };
}

/**
 * A marca depois de fechar o painel. Só a abertura automática conta para os
 * dias sem uso: fechar sem usar soma um, e DIAS_SEM_USO_PARA_DESLIGAR
 * aberturas automáticas seguidas fechadas sem uso desligam ("sem_uso"). Quando
 * a pessoa abre pelo botão, a T5 chama aoFechar(..., usou = true), o que zera
 * a conta.
 *
 * Quem chama só passa usou = false depois de uma abertura automática (o painel
 * que abriu sozinho, o "Ver meu dia" do balão, ou o "Agora não" e o Esc do
 * balão): a conta é de aberturas, não de dias, e por isso o `hoje` não entra
 * nela. Fechar não grava o dia (quem gasta o dia é o aoAbrirSozinho), e usar
 * não religa: depois de "sem_uso", só o religarAbertura volta a abrir.
 */
export function aoFechar(marca: MarcaDoDia, hoje: string, usou: boolean): MarcaDoDia {
  if (usou) return { ...marca, diasSemUso: 0 };
  const diasSemUso = marca.diasSemUso + 1;
  // Quem desligou à mão continua "pessoa": a tela não diz que parou por falta de uso.
  const desligado = marca.desligado ?? (diasSemUso >= DIAS_SEM_USO_PARA_DESLIGAR ? "sem_uso" : null);
  return { ...marca, diasSemUso, desligado };
}

const chaveDaMarca = (userId: string) => `assistente:seu-dia:${userId}`;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** A marca guardada, ou MARCA_VAZIA quando falta, não abre ou tem forma estranha. */
export function lerMarca(userId: string): MarcaDoDia {
  try {
    const bruto = window.localStorage.getItem(chaveDaMarca(userId));
    if (!bruto) return MARCA_VAZIA;
    const m = JSON.parse(bruto) as unknown;
    if (!m || typeof m !== "object" || Array.isArray(m)) return MARCA_VAZIA;
    const { ultimoDia, diasSemUso, desligado } = m as Record<string, unknown>;
    const dia = typeof ultimoDia === "string" && DIA.test(ultimoDia) ? ultimoDia : null;
    if (dia === null && ultimoDia !== null) return MARCA_VAZIA;
    if (typeof diasSemUso !== "number" || !Number.isInteger(diasSemUso) || diasSemUso < 0) return MARCA_VAZIA;
    const motivo = desligado === "pessoa" || desligado === "sem_uso" ? desligado : null;
    if (motivo === null && desligado !== null) return MARCA_VAZIA;
    return { ultimoDia: dia, diasSemUso, desligado: motivo };
  } catch {
    // Sem armazenamento ou JSON quebrado: começa do zero.
    return MARCA_VAZIA;
  }
}

export function gravarMarca(userId: string, marca: MarcaDoDia): void {
  try {
    const { ultimoDia, diasSemUso, desligado } = marca;
    window.localStorage.setItem(chaveDaMarca(userId), JSON.stringify({ ultimoDia, diasSemUso, desligado }));
  } catch {
    /* navegador sem armazenamento: pode abrir de novo, e tudo bem */
  }
}

/** Um id das rotas de contato e de negócio (/contacts/:id, /deals/:id). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Os parâmetros da busca que apontam um alvo. Os filtros de Negócios (funil,
 * responsável, etapa) também trazem uuid e ficam de fora: mostram uma lista, não um alvo.
 */
const ALVOS_NA_BUSCA = ["conversa", "conversation", "mensagem", "negocio", "deal", "contato", "contact", "id"];

/**
 * "Link direto": um id na rota (uuid) ou um alvo na busca. A pessoa veio fazer algo específico.
 * `rota` é o pathname; `busca` é o search, com ou sem o "?".
 */
export function ehLinkDireto(rota: string, busca: string): boolean {
  // O uuid tem de ser um pedaço inteiro da rota: dentro de um nome maior, não é o id da tela.
  if (rota.split("/").some((pedaco) => UUID.test(pedaco))) return true;
  // Alvo vazio não abre nada (o Inbox e a janela do negócio ignoram), então não conta.
  const parametros = new URLSearchParams(busca);
  return ALVOS_NA_BUSCA.some((chave) => !!parametros.get(chave));
}

/** "Não abrir sozinho", pela própria pessoa. */
export function desligarAbertura(marca: MarcaDoDia): MarcaDoDia {
  return { ...marca, desligado: "pessoa" };
}

/** "Abrir sozinho todo dia": religa e zera os dias sem uso. */
export function religarAbertura(marca: MarcaDoDia): MarcaDoDia {
  // Sem zerar, o próximo fechar sem usar desligaria de novo na hora.
  return { ...marca, desligado: null, diasSemUso: 0 };
}
