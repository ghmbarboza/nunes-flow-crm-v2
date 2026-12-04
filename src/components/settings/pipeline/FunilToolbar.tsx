import { useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Star, Trash2 } from "lucide-react";
import { Botao, Campo, CampoDeEscolha, Selo } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { MaisAcoes } from "@/components/listas/MaisAcoes";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Confirmar } from "@/components/settings/Confirmar";
import {
  useCreatePipeline, useDeletePipeline, useRenamePipeline, useSetDefaultPipeline, type Pipeline,
} from "@/hooks/usePipelines";
import type { PipelineStage } from "@/hooks/useDeals";
import { MAX_NOME_FUNIL, validarNomeFunil } from "@/lib/funis";
import { VIA_STAGE_COLORS } from "@/lib/via-colors";
import { ICONE_MENU, s } from "../funil/estilos";

// Funil criado do zero nasce com uma etapa, para a tela de Negócios ter coluna.
const ETAPA_INICIAL = { name: "Primeira etapa", color: VIA_STAGE_COLORS[0].value, win_probability: 10 };

interface Props {
  funis: Pipeline[];
  funil: Pipeline | null;
  /** Etapas do funil aberto: servem de modelo para um funil novo. */
  etapas: PipelineStage[];
  onEscolher: (id: string) => void;
}

/**
 * Barra dos funis em Configurações > Funil: escolher o funil que está sendo editado e
 * criar um novo; no "Mais ações", tornar padrão, renomear e excluir.
 *
 * Sem aviso de sucesso: o resultado aparece na barra (o funil novo já escolhido, o
 * nome novo, o selo "Padrão", o funil excluído fora da lista). Erro avisa.
 */
export function FunilToolbar({ funis, funil, etapas, onEscolher }: Props) {
  const tornarPadrao = useSetDefaultPipeline();
  const [dialogo, setDialogo] = useState<"novo" | "renomear" | "excluir" | null>(null);

  const handleTornarPadrao = async () => {
    if (!funil) return;
    try {
      await tornarPadrao.mutateAsync(funil.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível trocar o funil padrão.");
    }
  };

  return (
    <>
      <div className={s.barra} data-testid="funil-toolbar">
        <div className={s.barraEscolha}>
          {/* A largura fixa vem da barra (Funil.module.css): o selo e as ações ficam na linha do gatilho. */}
          <CampoDeEscolha id="funil-select" rotulo="Funil em edição" largura="media">
            <Select value={funil?.id ?? ""} onValueChange={onEscolher}>
              <SelectTrigger id="funil-select" className={classesCampo.gatilho} data-testid="funil-select">
                <SelectValue placeholder="Escolha um funil" />
              </SelectTrigger>
              <SelectContent>
                {funis.map((f) => (
                  <SelectItem key={f.id} value={f.id}>{f.name}{f.is_default ? " (padrão)" : ""}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
          {funil?.is_default && (
            <span className={s.seloPadrao}>
              <Selo variante="fato" compacto>Padrão</Selo>
            </span>
          )}
        </div>

        <div className={s.barraAcoes}>
          {funil && (
            <MaisAcoes rotulo={`Mais ações do funil ${funil.name}`} tamanho="compacto" testId="funil-mais-acoes">
              {!funil.is_default && (
                <DropdownMenuItem
                  onSelect={() => void handleTornarPadrao()}
                  disabled={tornarPadrao.isPending}
                  data-testid="funil-tornar-padrao"
                >
                  <Star className={ICONE_MENU} strokeWidth={1.5} />
                  Tornar padrão
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setDialogo("renomear")} data-testid="funil-renomear">
                <Pencil className={ICONE_MENU} strokeWidth={1.5} />
                Renomear
              </DropdownMenuItem>
              {!funil.is_default && (
                <DropdownMenuItem onSelect={() => setDialogo("excluir")} data-testid="funil-excluir">
                  <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
                  Excluir funil
                </DropdownMenuItem>
              )}
            </MaisAcoes>
          )}
          <Botao
            variante="contorno"
            tamanho="compacto"
            icone={<Plus size={18} strokeWidth={1.5} />}
            onClick={() => setDialogo("novo")}
            data-testid="funil-novo"
          >
            Novo funil
          </Botao>
        </div>
      </div>

      <p className={s.nota}>
        Negócios criados sozinhos (conversa nova, IA, formulário sem destino, integrações) entram no funil padrão.
        A IA e as automações movem cada negócio só dentro do funil em que ele está.
      </p>

      {dialogo === "novo" && (
        <FunilNomeDialog
          titulo="Novo funil"
          descricao="Cada funil tem as próprias etapas e as próprias colunas em Negócios."
          funis={funis}
          modelo={funil && etapas.length > 0 ? { nome: funil.name, etapas } : null}
          onClose={() => setDialogo(null)}
          onCriado={onEscolher}
        />
      )}
      {dialogo === "renomear" && funil && (
        <FunilNomeDialog
          titulo="Renomear funil"
          descricao="O novo nome aparece em Negócios, nos formulários e nas configurações."
          funis={funis}
          emEdicao={funil}
          modelo={null}
          onClose={() => setDialogo(null)}
        />
      )}
      {dialogo === "excluir" && funil && (
        <FunilExcluirDialog funil={funil} onClose={() => setDialogo(null)} />
      )}
    </>
  );
}

interface NomeProps {
  titulo: string;
  descricao: string;
  funis: Pipeline[];
  /** Funil sendo renomeado; ausente quando é criação. */
  emEdicao?: Pipeline;
  /** Funil cujas etapas podem ser copiadas para o novo. */
  modelo: { nome: string; etapas: PipelineStage[] } | null;
  onClose: () => void;
  onCriado?: (id: string) => void;
}

function FunilNomeDialog({ titulo, descricao, funis, emEdicao, modelo, onClose, onCriado }: NomeProps) {
  const criar = useCreatePipeline();
  const renomear = useRenamePipeline();
  const [nome, setNome] = useState(emEdicao?.name ?? "");
  const [copiar, setCopiar] = useState(true);

  const erro = validarNomeFunil(nome, funis.filter((f) => f.id !== emEdicao?.id).map((f) => f.name));
  const salvando = criar.isPending || renomear.isPending;

  const handleSalvar = async () => {
    if (erro) return;
    try {
      if (emEdicao) {
        await renomear.mutateAsync({ id: emEdicao.id, name: nome.trim() });
      } else {
        const etapas = copiar && modelo
          ? modelo.etapas.map((e) => ({ name: e.name, color: e.color, win_probability: e.win_probability }))
          : [ETAPA_INICIAL];
        const id = await criar.mutateAsync({ name: nome.trim(), etapas });
        onCriado?.(id);
      }
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o funil.");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" data-testid="funil-form-dialog">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descricao}</DialogDescription>
        </DialogHeader>
        <div className={s.janela}>
          <Campo
            id="funil-nome"
            rotulo="Nome"
            data-testid="funil-nome"
            value={nome}
            maxLength={MAX_NOME_FUNIL}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Pós-venda"
            autoComplete="off"
            autoFocus
            // Vazio não mostra erro: o Salvar travado já diz que falta o nome.
            erro={nome && erro ? erro : undefined}
          />
          {!emEdicao && modelo && (
            <label className={s.marcar} data-alto="">
              <Checkbox
                checked={copiar}
                onCheckedChange={(v) => setCopiar(v === true)}
                aria-describedby="funil-copiar-etapas-dica"
                data-testid="funil-copiar-etapas"
              />
              <span className="grid gap-0.5">
                <span>Começar com as mesmas etapas de "{modelo.nome}"</span>
                <span id="funil-copiar-etapas-dica" className={s.dica}>
                  Copia nome, cor e chance de ganho. Mensagens automáticas e campos obrigatórios não são copiados.
                </span>
              </span>
            </label>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={onClose}>Cancelar</Botao>
          <Botao onClick={handleSalvar} disabled={!!erro} carregando={salvando} data-testid="funil-form-salvar">
            Salvar
          </Botao>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FunilExcluirDialog({ funil, onClose }: { funil: Pipeline; onClose: () => void }) {
  const excluir = useDeletePipeline();

  // Avisa e relança: funil com negócio é recusado, e a pergunta fica aberta com o motivo.
  const handleExcluir = async () => {
    try {
      await excluir.mutateAsync(funil.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir o funil.");
      throw e;
    }
  };

  return (
    <Confirmar
      aberto
      titulo={`Excluir o funil "${funil.name}"?`}
      descricao="O funil sai com as etapas e as configurações delas, e os formulários que entregavam nele passam a usar o funil padrão. Se alguma etapa ainda tiver negócio, nada muda."
      acao="Excluir funil"
      aoConfirmar={handleExcluir}
      aoFechar={onClose}
      testId="funil-delete-dialog"
    />
  );
}
