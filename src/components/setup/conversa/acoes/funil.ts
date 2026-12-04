import { lossReasonsForSector, pipelineForSector } from "@/hooks/useSetup";
import { lerModelo } from "@/lib/modeloDoCRM";
import { deOndeVeio, funilDasMarcas } from "@/components/setup/dados/marcas";
import type { RoteiroDeAcao } from "../dialogo";
import { rotuloDoSetor, setorDe } from "../roteiro";
import { comTentativas } from "./comum";

const IMPACTO_SEM_APLICAR = "O funil ficou como estava. Ajuste as etapas em Configurações › Funil quando quiser.";
const FUNIL_MANTIDO = "Mantive o funil como está, para não mexer nos negócios que vieram com os seus dados.";
const ONDE_AJUSTAR = "Se quiser outras etapas, é em Configurações › Funil.";

/** Até 6 etapas, todas; mais que isso, as 5 primeiras e "e mais N". */
const MAX_ETAPAS_NA_FRASE = 6;

/** "Prospecção, Proposta e Fechamento"; com muitas, "A, B, C, D, E e mais 3". */
export function etapasEmTexto(etapas: string[]): string {
  if (etapas.length > MAX_ETAPAS_NA_FRASE) {
    return `${etapas.slice(0, 5).join(", ")} e mais ${etapas.length - 5}`;
  }
  if (etapas.length <= 1) return etapas.join("");
  return `${etapas.slice(0, -1).join(", ")} e ${etapas[etapas.length - 1]}`;
}

/**
 * O funil do setor, aplicado sem perguntar: a plataforma conta o que deixou e
 * onde ajustar. A regra de segurança continua em useApplyPipeline: com
 * negócios no funil, nada é apagado: as etapas são renomeadas.
 *
 * Quem trouxe os dados já tem o funil decidido (marca `funil:` no progresso):
 * o do setor não entra por cima, e a plataforma só conta o que manteve.
 *
 * Quem já tem o CRM guardado (`crm_model`) também: a tela "Seu CRM" grava o
 * modelo só depois de tratar o funil, então o funil de agora é o aprovado. Só
 * o funil vazio (sem etapa nenhuma) recebe o do setor.
 */
export const funil: RoteiroDeAcao = async (d) => {
  const s = d.servicos.funil;
  const origem = funilDasMarcas(d.ctx.concluidas);
  if (origem === "mantido") return { resumo: FUNIL_MANTIDO };
  const setor = setorDe(d.ctx) || (d.servicos.org()?.business_sector as string | undefined);
  // `org()` lê a organização de agora (o cache, não a de quando a conversa montou).
  if (!origem && lerModelo(d.servicos.org()?.crm_model) !== null) {
    // Sem conseguir ler, conta como "tem etapas": na dúvida, não troca nada.
    const lidas = await s.etapasAtuais().then(
      (e) => e.map((x) => x.trim()).filter(Boolean),
      () => null,
    );
    if (lidas === null || lidas.length > 0) {
      await s.acrescentarMotivos(lossReasonsForSector(setor)).catch(() => 0);
      const lista = lidas?.length ? `: ${etapasEmTexto(lidas)}` : "";
      return { resumo: `Mantive o funil do seu CRM${lista}. ${ONDE_AJUSTAR}` };
    }
  }
  if (origem) {
    // Os dados chegam antes da conversa, sem o setor: o funil importado levou
    // os motivos genéricos. Agora, com o setor, entram os dele que faltam; as
    // etapas ficam. Falhar aqui não muda o funil, então não para a conversa.
    await s.acrescentarMotivos(lossReasonsForSector(setor)).catch(() => 0);
    // Ler as etapas é só para contar: se falhar, a frase sai sem a lista.
    const etapas = (await s.etapasAtuais().catch(() => [] as string[])).map((e) => e.trim()).filter(Boolean);
    const lista = etapas.length ? `: ${etapasEmTexto(etapas)}` : "";
    return { resumo: `Mantive o funil que veio ${deOndeVeio(origem)}${lista}.` };
  }

  const etapas = pipelineForSector(setor);
  const motivos = lossReasonsForSector(setor);
  const negocios = await s.contarNegocios().catch(() => 0);

  const feito = await comTentativas(d, () => s.aplicar({ stages: etapas, lossReasons: motivos }));
  if (!feito.ok) return { pulou: true, resumo: IMPACTO_SEM_APLICAR };
  const lista = etapas.join(" → ");
  return {
    resumo: feito.valor.substituiu
      ? `Deixei também um funil de vendas para ${rotuloDoSetor(d.ctx)}: ${lista}. Se quiser outras etapas, é em Configurações › Funil.`
      : `Renomeei as etapas do seu funil para as de ${rotuloDoSetor(d.ctx)} (${lista}); ${negocios === 1 ? "seu 1 negócio ficou" : `seus ${negocios} negócios ficaram`} onde estavam. Ajuste em Configurações › Funil quando quiser.`,
  };
};
