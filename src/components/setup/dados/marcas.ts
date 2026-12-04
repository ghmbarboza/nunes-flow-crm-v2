import { CRM_PROVIDERS, type CrmProvider } from "@/hooks/useCrmConnections";

/**
 * As marcas dos Primeiros passos em `setup_progress.completed_steps`, ao lado
 * das etapas e das marcas `pulado:`.
 *
 * - `dados`: a pessoa trouxe os dados; `pulado:dados`: começou do zero.
 * - `funil:<origem>`: o funil veio com os dados ("planilha" ou o CRM) ou foi
 *   mantido para não mexer nos negócios importados ("mantido"). A conversa não
 *   aplica o funil do setor por cima, e o Refazer guarda esta marca.
 * - `modelo`: a pessoa aprovou o CRM planejado (a tela "O seu CRM vai ficar
 *   assim"). O modelo em si mora na organização (`crm_model`); a marca só diz
 *   que o passo foi feito nesta rodada do onboarding. O Refazer a apaga, e a
 *   tela reabre com as escolhas que ficaram guardadas.
 */

export const PREFIXO_FUNIL = "funil:";

export const MARCA_DO_MODELO = "modelo";

/** O passo "Seu CRM" já foi feito: a pessoa aprovou o modelo. */
export function modeloFechado(feitos: readonly string[] | null | undefined): boolean {
  return (feitos ?? []).includes(MARCA_DO_MODELO);
}

/**
 * O CRM planejado conta como aprovado no que a pessoa lê (o painel da conversa
 * e o preparo): tem a marca, ou o modelo está guardado na empresa e a etapa do
 * funil já fechou. É o caso de quem aprovou e viu só o último passo falhar: o
 * funil e o modelo entraram, a marca não. As fases do onboarding continuam
 * seguindo só a marca (`modeloFechado`): sem ela, reabrir volta ao "Seu CRM".
 */
export function crmAprovado(feitos: readonly string[] | null | undefined, temModelo: boolean): boolean {
  if (modeloFechado(feitos)) return true;
  const lista = feitos ?? [];
  return temModelo && (lista.includes("pipeline") || lista.includes("pulado:pipeline"));
}

export type OrigemDoFunil = "planilha" | CrmProvider | "mantido";

export function marcaDoFunil(origem: OrigemDoFunil): string {
  return `${PREFIXO_FUNIL}${origem}`;
}

function origemConhecida(valor: string): valor is OrigemDoFunil {
  return valor === "planilha" || valor === "mantido" || CRM_PROVIDERS.some((p) => p.id === valor);
}

/** A origem do funil gravada nas marcas; null sem marca (ou marca desconhecida). */
export function funilDasMarcas(feitos: readonly string[] | null | undefined): OrigemDoFunil | null {
  const lista = feitos ?? [];
  // De trás para frente: se sobrou mais de uma, vale a mais recente.
  for (let i = lista.length - 1; i >= 0; i--) {
    const marca = lista[i];
    if (!marca.startsWith(PREFIXO_FUNIL)) continue;
    const origem = marca.slice(PREFIXO_FUNIL.length);
    if (origemConhecida(origem)) return origem;
  }
  return null;
}

/** "trazer" com `dados`, "zero" com `pulado:dados`, null antes da escolha. */
export function escolhaDosDados(feitos: readonly string[] | null | undefined): "trazer" | "zero" | null {
  const lista = feitos ?? [];
  // Trazer vence: quem tem `dados` trouxe dados, mesmo com um "zero" antigo esquecido.
  if (lista.includes("dados")) return "trazer";
  if (lista.includes("pulado:dados")) return "zero";
  return null;
}

/** "do Pipedrive", "do RD Station CRM", "da sua planilha". */
export function deOndeVeio(origem: Exclude<OrigemDoFunil, "mantido">): string {
  if (origem === "planilha") return "da sua planilha";
  const rotulo = CRM_PROVIDERS.find((p) => p.id === origem)?.label ?? origem;
  return `do ${rotulo}`;
}

/**
 * Junta marcas novas às que já existem. Uma marca `funil:` nova tira a
 * anterior: o funil tem uma origem só, e a última escolha é a que vale.
 */
export function juntarMarcas(feitos: readonly string[], novas: readonly string[]): string[] {
  const trocaFunil = novas.some((m) => m.startsWith(PREFIXO_FUNIL));
  const base = trocaFunil ? feitos.filter((m) => !m.startsWith(PREFIXO_FUNIL)) : feitos;
  return [...new Set([...base, ...novas])];
}

/**
 * O que o Refazer guarda: só as marcas `funil:`. O funil que veio com os dados
 * continua no banco, e a conversa refeita não pode aplicar o do setor por cima.
 */
export function marcasDoRefazer(feitos: readonly string[] | null | undefined): string[] {
  return (feitos ?? []).filter((m) => m.startsWith(PREFIXO_FUNIL));
}
