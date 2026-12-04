import type { SetupProgress } from "@/hooks/useSetup";
import { etapaFechada, negocioComecado, negocioFechado } from "@/components/setup/conversa/roteiro";
import { modeloFechado } from "@/components/setup/dados/marcas";

/**
 * As partes do onboarding, na ordem da jornada: a assistente se apresenta
 * (despertar), conversa sobre o negócio, monta o CRM planejado com a pessoa
 * (modelo), recebe os dados, volta para escrever a atendente, liga o canal (com
 * "Fazer depois") e prepara a plataforma.
 *
 * A chave da Anthropic não é uma fase: sem ela, a IA da plataforma responde. A
 * conversa oferece a chave quando a IA da plataforma falha, e ela fica também
 * em Configurações.
 */
export type Fase = "despertar" | "conversa" | "modelo" | "dados" | "atendente" | "canal" | "preparando";

export const FASES: readonly Fase[] = ["despertar", "conversa", "modelo", "dados", "atendente", "canal", "preparando"];

/**
 * Os 7 passos da barra do onboarding, na ordem das fases, com o nome que a
 * pessoa vê. Fonte única da barra (BarraEtapas) e do aviso do Dashboard
 * (AvisoDoOnboarding). O passo "Assistente" é só a apresentação; o preparo é
 * o passo "Plataforma".
 */
export const PASSOS_DO_ONBOARDING: readonly { fase: Fase; rotulo: string }[] = [
  { fase: "despertar", rotulo: "Assistente" },
  { fase: "conversa", rotulo: "Seu negócio" },
  { fase: "modelo", rotulo: "Seu CRM" },
  { fase: "dados", rotulo: "Seus dados" },
  { fase: "atendente", rotulo: "Atendente" },
  { fase: "canal", rotulo: "Canal" },
  { fase: "preparando", rotulo: "Plataforma" },
];

/** Onde o onboarding abriria agora: a fase, o número do passo (de 1 a 7), o total e o nome. */
export interface OndeParou {
  fase: Fase;
  numero: number;
  total: number;
  rotulo: string;
}

/** Os extras que ficam para Configurações: progresso que passou por eles já passou de tudo. */
const EXTRAS = ["voz", "email", "kit"] as const;

type Progresso = Pick<SetupProgress, "completed_steps" | "current_step">;

/**
 * As fases que deixam marca em `setup_progress`, na ordem. O despertar não
 * deixa: a apresentação se repete enquanto a conversa não começou.
 */
const COM_MARCA = ["conversa", "modelo", "dados", "atendente", "canal"] as const;
type FaseComMarca = (typeof COM_MARCA)[number];

/** A fase está fechada pelo que o progresso guarda. Etapa pulada conta como fechada. */
function fechada(fase: FaseComMarca, feitos: string[]): boolean {
  switch (fase) {
    case "conversa":
      return negocioFechado(feitos);
    case "modelo":
      return modeloFechado(feitos);
    case "dados":
      return etapaFechada(feitos, "dados");
    case "atendente":
      return etapaFechada(feitos, "ia");
    case "canal":
      return etapaFechada(feitos, "canal");
  }
}

/** A primeira fase ainda aberta a partir da posição `desde`; com todas fechadas, o preparo. */
function primeiraAberta(desde: number, feitos: string[]): Fase {
  for (let i = Math.max(0, desde); i < COM_MARCA.length; i++) {
    if (!fechada(COM_MARCA[i], feitos)) return COM_MARCA[i];
  }
  return "preparando";
}

/**
 * Em que parte o onboarding abre, pelo que já está fechado em `setup_progress`.
 *
 * Vale a primeira fase aberta da ordem nova, também para a conta que começou
 * na ordem antiga (dados primeiro): ela passa uma vez pelo que ainda não fez
 * (o CRM planejado, por exemplo) e segue de onde estava.
 */
export function faseInicial(progresso: Progresso): Fase {
  const feitos = progresso.completed_steps ?? [];
  const atual = progresso.current_step;
  const canalFechado = etapaFechada(feitos, "canal");
  if (feitos.includes("concluido") || EXTRAS.some((e) => etapaFechada(feitos, e))) return "preparando";
  if (atual === "email" || atual === "kit" || atual === "concluido") return "preparando";
  // Gravar (ou pular) o canal leva o `current_step` para "voz", a próxima da
  // lista: com o canal fechado é só "acabou de passar pelo canal". Sem o canal
  // fechado, é progresso antigo parado nos extras.
  if (atual === "voz" && !canalFechado) return "preparando";
  const aberta = primeiraAberta(0, feitos);
  // Nada do negócio respondido ainda: a assistente se apresenta antes da 1ª pergunta.
  if (aberta === "conversa" && !negocioComecado(feitos)) return "despertar";
  return aberta;
}

/**
 * O passo em que a pessoa parou, pelo progresso guardado: o mesmo em que o
 * onboarding abriria agora (`faseInicial`). O aviso do Dashboard diz este passo.
 *
 * Contrato: numero = posição da fase em PASSOS_DO_ONBOARDING + 1; total = 7;
 * rotulo = o nome do passo. Nada respondido dá 1 (Assistente); tudo fechado sem
 * concluir dá 7 (Plataforma).
 */
export function ondeParou(progresso: Progresso): OndeParou {
  // A mesma regra que abre o onboarding: o aviso nunca diz um passo e abre outro.
  const fase = faseInicial(progresso);
  const indice = PASSOS_DO_ONBOARDING.findIndex((p) => p.fase === fase);
  return { fase, numero: indice + 1, total: PASSOS_DO_ONBOARDING.length, rotulo: PASSOS_DO_ONBOARDING[indice].rotulo };
}

/**
 * A fase de antes, para o "Voltar" da barra: do passo 2 (Seu negócio) ao 6 (Canal). O despertar
 * é o primeiro passo, e o preparo anda sozinho até a plataforma: nenhum dos dois tem "Voltar".
 */
export function faseAnterior(fase: Fase): Fase | null {
  if (fase === "despertar" || fase === "preparando") return null;
  return FASES[FASES.indexOf(fase) - 1] ?? null;
}

/**
 * A fase seguinte. Depois de uma fase com marca, a primeira aberta DEPOIS dela
 * (não olha a marca da própria fase, que pode não ter chegado ao cache ainda).
 * O despertar leva à primeira aberta, com ou sem a chave de IA. O preparo é a
 * última: depois dele, a plataforma.
 */
export function proximaFase(fase: Fase, feitos: string[] | null | undefined): Fase | null {
  const lista = feitos ?? [];
  if (fase === "preparando") return null;
  if (fase === "despertar") return primeiraAberta(0, lista);
  return primeiraAberta(COM_MARCA.indexOf(fase) + 1, lista);
}
