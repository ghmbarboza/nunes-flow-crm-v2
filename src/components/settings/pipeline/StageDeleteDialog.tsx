import { toast } from "sonner";
import { Confirmar } from "@/components/settings/Confirmar";
import { useDeleteStage, useStageUsage } from "@/hooks/usePipelineStages";
import type { PipelineStage } from "@/hooks/useDeals";
import { efeitosDaExclusao, motivoDoBloqueio } from "@/lib/etapasFunil";

interface Props {
  etapa: PipelineStage;
  /** Última etapa do funil não pode sair: a tela de Negócios ficaria sem coluna. */
  unica: boolean;
  onClose: () => void;
}

/**
 * Confirma a exclusão de uma etapa, numa janela só que muda o texto e a ação. Enquanto
 * confere o que depende dela, o "Excluir etapa" espera (o "Voltar" já fecha); quando ela
 * não pode sair, explica por quê e só deixa voltar; quando pode, diz o que deixa de
 * apontar para ela. Sem aviso de sucesso: a linha sai da lista.
 */
export function StageDeleteDialog({ etapa, unica, onClose }: Props) {
  const excluir = useDeleteStage();
  const { data: uso, isLoading, error } = useStageUsage(etapa.id);

  const bloqueio = isLoading ? null : motivoDoBloqueio({ unica, uso, falhouConferir: !!error });
  const efeitos = uso ? efeitosDaExclusao(uso) : [];

  // Avisa e relança: na falha, a pergunta fica aberta.
  const handleExcluir = async () => {
    try {
      await excluir.mutateAsync(etapa.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir a etapa.");
      throw e;
    }
  };

  const descricao = isLoading ? (
    "Conferindo o que depende desta etapa…"
  ) : bloqueio ? (
    <span data-testid="stage-delete-bloqueio">{bloqueio}</span>
  ) : (
    <>
      A etapa sai de Negócios junto com a mensagem automática e os campos obrigatórios dela.
      {efeitos.map((efeito) => (
        // Cada efeito numa linha: dentro da descrição (um <p>), só <span>.
        <span key={efeito} className="mt-1 block" data-testid="stage-delete-efeito">
          {efeito}
        </span>
      ))}
    </>
  );

  return (
    <Confirmar
      aberto
      titulo={`Excluir a etapa "${etapa.name}"?`}
      descricao={descricao}
      // Sem como excluir, não há o que confirmar: só a explicação e o "Voltar".
      acao={bloqueio ? null : "Excluir etapa"}
      carregando={isLoading}
      aoConfirmar={handleExcluir}
      aoFechar={onClose}
      testId="stage-delete-dialog"
    />
  );
}
