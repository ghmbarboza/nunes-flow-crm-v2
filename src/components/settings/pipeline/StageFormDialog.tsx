import { useState } from "react";
import { toast } from "sonner";
import { Botao, Campo } from "@/components/via";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ColorPicker } from "@/components/contacts/TagsPanel";
import { useCreateStage, useUpdateStage } from "@/hooks/usePipelineStages";
import type { PipelineStage } from "@/hooks/useDeals";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { MAX_NOME_ETAPA, PROBABILIDADE_MAXIMA, lerProbabilidade, validarNomeEtapa } from "@/lib/etapasFunil";
import { VIA_STAGE_COLORS } from "@/lib/via-colors";
import { s } from "../funil/estilos";

interface Props {
  /** Etapa em edição; null cria uma etapa nova no fim do funil. */
  etapa: PipelineStage | null;
  etapas: PipelineStage[];
  pipelineId: string;
  onClose: () => void;
  /** Depois de gravar: a lista destaca a linha (o `id` é o nome da etapa, único no funil). */
  aoSalvar?: (salvo: Salvo) => void;
}

/**
 * Cria ou edita uma etapa: nome, cor e chance de ganho. Montado só
 * enquanto aberto, então cada abertura parte dos dados da etapa. Sem aviso de
 * sucesso: a linha nova (ou a mudada) aparece na lista e brilha.
 */
export function StageFormDialog({ etapa, etapas, pipelineId, onClose, aoSalvar }: Props) {
  const criar = useCreateStage();
  const atualizar = useUpdateStage();
  const [nome, setNome] = useState(etapa?.name ?? "");
  const [cor, setCor] = useState<string>(etapa?.color ?? VIA_STAGE_COLORS[0].value);
  // Etapa nova começa sem número: quem cria escolhe, não herda 100% por ser a última.
  const [probabilidade, setProbabilidade] = useState(etapa ? String(etapa.win_probability) : "");

  const outrosNomes = etapas.filter((e) => e.id !== etapa?.id).map((e) => e.name);
  const erroNome = validarNomeEtapa(nome, outrosNomes);
  const probabilidadeLida = lerProbabilidade(probabilidade);
  const salvando = criar.isPending || atualizar.isPending;

  const handleSalvar = async () => {
    if (erroNome || probabilidadeLida === null) return;
    const dados = { name: nome.trim(), color: cor, win_probability: probabilidadeLida };
    const desde = Date.now();
    try {
      if (etapa) await atualizar.mutateAsync({ id: etapa.id, ...dados });
      // Depois da maior posição existente: excluir etapa deixa buraco na numeração.
      else await criar.mutateAsync({ ...dados, pipelineId, order: Math.max(-1, ...etapas.map((e) => e.order)) + 1 });
      onClose();
      aoSalvar?.({ id: dados.name, criado: !etapa, desde });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar a etapa.");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" data-testid="stage-form-dialog">
        <DialogHeader>
          <DialogTitle>{etapa ? "Editar etapa" : "Nova etapa"}</DialogTitle>
          <DialogDescription>
            {etapa
              ? "O novo nome e a nova cor aparecem em Negócios e em todos os negócios desta etapa."
              : "A etapa entra no fim do funil. Depois é só subir para a posição certa."}
          </DialogDescription>
        </DialogHeader>
        <div className={s.janela}>
          <Campo
            id="stage-name"
            rotulo="Nome"
            data-testid="stage-name"
            value={nome}
            maxLength={MAX_NOME_ETAPA}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Proposta enviada"
            autoComplete="off"
            autoFocus
            // Vazio não mostra erro: o Salvar travado já diz que falta o nome.
            erro={nome && erroNome ? erroNome : undefined}
          />
          <fieldset className={s.grupo}>
            <legend className={s.legenda}>Cor</legend>
            <ColorPicker value={cor} onChange={setCor} />
          </fieldset>
          {/* O mesmo nome da coluna da lista: "Chance de ganho". */}
          <Campo
            id="stage-probability"
            rotulo="Chance de ganho (%)"
            data-testid="stage-probability"
            type="number"
            inputMode="numeric"
            min="0"
            max={PROBABILIDADE_MAXIMA}
            largura="curta"
            value={probabilidade}
            onChange={(e) => setProbabilidade(e.target.value)}
            placeholder="0 a 100"
            dica="O negócio assume essa chance ao entrar na etapa, e a previsão de receita usa esse número."
          />
        </div>
        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={onClose}>Cancelar</Botao>
          <Botao
            onClick={handleSalvar}
            disabled={!!erroNome || probabilidadeLida === null}
            carregando={salvando}
            data-testid="stage-form-salvar"
          >
            Salvar
          </Botao>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
