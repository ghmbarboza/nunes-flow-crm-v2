import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CheckCircle2, Pencil, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Botao, type Classes } from "@/components/via";
import { MaisAcoes } from "@/components/listas/MaisAcoes";
import { ContactFormDialog } from "@/components/contacts/ContactFormDialog";
import { DealFormDialog } from "@/components/deals/DealFormDialog";
import { DealActivitiesSection } from "@/components/deals/DealActivitiesSection";
import { DealTimeline } from "@/components/deals/DealTimeline";
import { RequiredFieldsDialog } from "@/components/deals/RequiredFieldsDialog";
import { AbasDoNegocio } from "@/components/deals/negocio/AbasDoNegocio";
import { ConversaDoNegocio } from "@/components/deals/negocio/ConversaDoNegocio";
import { DadosDoNegocio } from "@/components/deals/negocio/DadosDoNegocio";
import { NumerosDoNegocio } from "@/components/deals/negocio/NumerosDoNegocio";
import { ReguaDeEtapas } from "@/components/deals/negocio/ReguaDeEtapas";
import { TopoDoNegocio } from "@/components/deals/negocio/TopoDoNegocio";
import { VisaoGeral } from "@/components/deals/negocio/VisaoGeral";
import type { AbaDoNegocio, CampoDaEdicao } from "@/components/deals/negocio/resumo";
import { useResumoDoNegocio } from "@/components/deals/negocio/useResumoDoNegocio";
import {
  contactName, useDeal, useLossReasons, useMoveDealStage, useUpdateDeal, type Deal,
} from "@/hooks/useDeals";
import { usePipelines } from "@/hooks/usePipelines";
import { useOrgMemberNames } from "@/hooks/useOrgMembers";
import { missingRequiredFields, parseRequiredFields } from "@/lib/required-fields";
import estilos from "./NegocioCompleto.module.css";

const s = estilos as Classes<"negocio" | "colunas" | "estado">;

const NO_REASON = "__none__";

/** O resultado da edição já está na tela: nada a avisar. */
const semAviso = () => {};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Link cortado ou mexido: o id não é um uuid, ou o Postgres recusou o id (22P02).
 * Para quem abriu, é o mesmo que o negócio não existir mais.
 */
function linkDeNegocioInvalido(id: string, error: unknown): boolean {
  if (!UUID.test(id)) return true;
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "22P02";
}

/**
 * O negócio completo: na janela grande de Negócios (`naJanela`) e na página /deals/:id.
 * Topo com o contato e os alertas, a régua das etapas, a faixa de números e, em duas
 * colunas, os dados à esquerda e as abas de trabalho à direita (uma coluna quando o
 * próprio negócio é estreito: a janela pequena e o celular).
 */
export function NegocioCompleto({ id, naJanela = false }: {
  id: string;
  /** Só dentro de um Dialog do Radix (a JanelaDoNegocio): usa o título e o fechar dele. */
  naJanela?: boolean;
}) {
  const navigate = useNavigate();
  // Na janela, link com id que não é uuid nem vai ao banco: já é "não existe mais".
  const { data: deal, isLoading, error } = useDeal(naJanela && !UUID.test(id) ? null : id);
  const linkInvalido = linkDeNegocioInvalido(id, error);

  if (deal && !isLoading && !error) return <NegocioAberto deal={deal} naJanela={naJanela} />;

  return (
    <div className={s.estado} data-identidade="via">
      {isLoading ? (
        <div className="space-y-4">
          {/* A janela precisa de nome desde o primeiro quadro, antes do negócio chegar. */}
          {naJanela && (
            <DialogPrimitive.Title className="sr-only">Carregando negócio</DialogPrimitive.Title>
          )}
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : naJanela ? (
        // Erro de consulta não é o mesmo que negócio apagado: dizer "não existe" numa
        // falha de rede faria a pessoa achar que perdeu o negócio.
        <div className="via-card p-10 text-center">
          <DialogPrimitive.Title asChild>
            <p
              className={error && !linkInvalido ? "text-sm font-medium" : "mb-4 text-sm font-medium"}
              style={{ color: "var(--via-text-primary)" }}
            >
              {error && !linkInvalido ? "Não foi possível abrir o negócio." : "Este negócio não existe mais."}
            </p>
          </DialogPrimitive.Title>
          {/* A mensagem crua do banco não ajuda quem está vendendo. */}
          {error && !linkInvalido ? (
            <p className="mb-4 text-sm" style={{ color: "var(--via-text-muted)" }}>
              Tente de novo em instantes.
            </p>
          ) : null}
          <DialogPrimitive.Close asChild>
            <Button>Fechar</Button>
          </DialogPrimitive.Close>
        </div>
      ) : (
        <div className="via-card p-10 text-center">
          <p className="text-sm font-medium" style={{ color: "var(--via-text-primary)" }}>
            Negócio não encontrado
          </p>
          <p className="mb-4 text-sm" style={{ color: "var(--via-text-muted)" }}>
            {error instanceof Error ? error.message : "Ele pode ter sido excluído ou você não tem acesso."}
          </p>
          <Button onClick={() => navigate("/deals")}>Voltar para negócios</Button>
        </div>
      )}
    </div>
  );
}

function NegocioAberto({ deal, naJanela }: { deal: Deal; naJanela: boolean }) {
  const queryClient = useQueryClient();
  const { resumo, contato, etapas, estadoDasEtapas, pronto, falhou, carregandoConversas, erroDasConversas } =
    useResumoDoNegocio(deal);
  const { data: funis } = usePipelines();
  // O nome do funil só ajuda quando há mais de um.
  const funilDoNegocio = funis && funis.length > 1 ? funis.find((f) => f.id === deal.stage?.pipeline_id) : undefined;
  const { data: lossReasons } = useLossReasons();
  const ownerNames = useOrgMemberNames();
  const moveStage = useMoveDealStage();
  const updateDeal = useUpdateDeal();

  const [aba, setAba] = useState<AbaDoNegocio>("visao");
  const [editOpen, setEditOpen] = useState(false);
  // O campo que a edição foca ao abrir: o que falta, quando ela vem de um "Preencher".
  const [focoDaEdicao, setFocoDaEdicao] = useState<CampoDaEdicao | undefined>(undefined);
  const [contatoOpen, setContatoOpen] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [lossReasonId, setLossReasonId] = useState<string>(NO_REASON);
  const [blocked, setBlocked] = useState<{ stageName: string; missing: string[] } | null>(null);

  const handleStageChange = async (stageId: string) => {
    // A régua já trava no negócio fechado; aqui é a segunda trava.
    if (deal.status !== "open" || stageId === deal.stage_id) return;
    const stage = etapas.find((e) => e.id === stageId);

    // Mesma regra do Kanban: a etapa de destino pode exigir campos preenchidos. O contato
    // é o mais novo, o mesmo que o aviso da Visão geral confere.
    if (stage) {
      const missing = missingRequiredFields(parseRequiredFields(stage.required_fields), { ...deal, contact: contato ?? deal.contact });
      if (missing.length > 0) {
        setBlocked({ stageName: stage.name, missing });
        return;
      }
    }

    try {
      // Com a etapa de onde sai, o quadro por baixo da janela lê só as duas colunas, e não todas.
      await moveStage.mutateAsync({ id: deal.id, stageId, probability: stage?.win_probability, deEtapa: deal.stage_id });
    } catch (err) {
      toast.error(
        err instanceof Error ? `Não foi possível mover: ${err.message}` : "Não foi possível mover o negócio.",
      );
    }
  };

  const markWon = async () => {
    try {
      // Sem aviso de sucesso: o selo vira "Ganho" e o "Reabrir" aparece aqui mesmo.
      await updateDeal.mutateAsync({ id: deal.id, status: "won", probability: 100 });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível atualizar o negócio.");
    }
  };

  const markLost = async () => {
    try {
      await updateDeal.mutateAsync({
        id: deal.id,
        status: "lost",
        probability: 0,
        loss_reason_id: lossReasonId === NO_REASON ? null : lossReasonId,
      });
      setLostOpen(false);
      setLossReasonId(NO_REASON);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível atualizar o negócio.");
    }
  };

  const reopen = async () => {
    try {
      await updateDeal.mutateAsync({ id: deal.id, status: "open", loss_reason_id: null });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível reabrir o negócio.");
    }
  };

  const editarNegocio = (campo?: CampoDaEdicao) => {
    setFocoDaEdicao(campo);
    setEditOpen(true);
  };

  // O "Preencher" de um campo do contato abre o contato; sem ele carregado, a edição do negócio.
  const editarContato = () => (contato ? setContatoOpen(true) : editarNegocio());

  // As ações ficam aqui (e não no topo) porque a telemetria conta os nomes neste arquivo.
  const acoes = (
    <>
      {deal.status === "open" ? (
        <>
          <Botao
            variante="contorno"
            tamanho="compacto"
            icone={<CheckCircle2 size={16} strokeWidth={1.5} />}
            onClick={markWon}
            disabled={updateDeal.isPending}
            data-testid="deal-mark-won"
            data-via-event="marcar_ganho"
          >
            Ganho
          </Botao>
          <Botao
            variante="contorno"
            tamanho="compacto"
            icone={<XCircle size={16} strokeWidth={1.5} />}
            onClick={() => setLostOpen(true)}
            data-testid="deal-mark-lost"
          >
            Perdido
          </Botao>
        </>
      ) : (
        <Botao variante="contorno" tamanho="compacto" onClick={reopen} disabled={updateDeal.isPending}>
          Reabrir
        </Botao>
      )}
      <MaisAcoes rotulo="Mais ações do negócio" testId="deal-mais-acoes" tamanho="compacto">
        <DropdownMenuItem onSelect={() => editarNegocio()} data-testid="deal-editar">
          <Pencil className="mr-2 h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          Editar negócio
        </DropdownMenuItem>
      </MaisAcoes>
    </>
  );

  return (
    <div className={s.negocio} data-identidade="via" data-testid="negocio-completo">
      <TopoDoNegocio
        deal={deal}
        contato={contato}
        atrasadas={resumo.atrasadas.length}
        naJanela={naJanela}
        acoes={acoes}
      />
      {/* Fechado: a régua é só leitura. A trava é só a mudança em andamento (o duplo
          clique não move duas vezes). */}
      <ReguaDeEtapas
        etapas={etapas}
        etapaAtualId={deal.stage_id}
        etapaAtualNome={deal.stage?.name ?? null}
        estadoDasEtapas={estadoDasEtapas}
        funilNome={funilDoNegocio?.name ?? null}
        diasNaEtapa={resumo.diasNaEtapa}
        somenteLeitura={deal.status !== "open"}
        travada={moveStage.isPending}
        aoEscolher={handleStageChange}
      />
      <NumerosDoNegocio numeros={resumo.numeros} pronto={pronto} falhou={falhou} />

      <div className={s.colunas}>
        <DadosDoNegocio
          deal={deal}
          contato={contato}
          responsavel={deal.owner_id ? ownerNames.get(deal.owner_id) ?? null : null}
          hoje={resumo.hoje}
          aoEditar={editarNegocio}
        />
        <AbasDoNegocio
          aba={aba}
          aoMudar={setAba}
          pendentes={resumo.pendentes.length}
          visao={
            <VisaoGeral
              deal={deal}
              resumo={resumo}
              pronto={pronto}
              falhou={falhou}
              aoIrPara={setAba}
              aoEditarNegocio={editarNegocio}
              aoEditarContato={editarContato}
            />
          }
          conversa={
            <ConversaDoNegocio
              contatoId={deal.contact_id}
              // O contato mais novo, o mesmo do topo; o recorte do negócio enquanto ele não chega.
              nomeDoContato={contactName(contato ?? deal.contact)}
              conversas={resumo.conversas}
              carregando={carregandoConversas}
              falhou={erroDasConversas}
              aoVincularContato={() => editarNegocio("contact")}
            />
          }
          atividades={<DealActivitiesSection dealId={deal.id} contactId={deal.contact_id} />}
          historico={<DealTimeline dealId={deal.id} contactId={deal.contact_id} />}
        />
      </div>

      {/* Com aoSalvar, a janela de edição não avisa: o que mudou aparece na hora aqui. */}
      <DealFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        deal={deal}
        aoSalvar={semAviso}
        focoInicial={focoDaEdicao}
      />

      {/* Só monta aberta: a janela do contato lê todas as empresas. Salvar relê o negócio,
          que guarda o e-mail e os telefones que a regra da etapa confere. */}
      {contato && contatoOpen ? (
        <ContactFormDialog
          open
          onOpenChange={setContatoOpen}
          contact={contato}
          aoSalvar={() => queryClient.invalidateQueries({ queryKey: ["deal", deal.id] })}
        />
      ) : null}

      <RequiredFieldsDialog
        open={!!blocked}
        onOpenChange={(open) => !open && setBlocked(null)}
        stageName={blocked?.stageName ?? ""}
        missing={blocked?.missing ?? []}
      />

      <Dialog open={lostOpen} onOpenChange={setLostOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Marcar como perdido</DialogTitle>
            <DialogDescription>
              Escolha o motivo da perda. Ele alimenta os relatórios de motivos de perda.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Select value={lossReasonId} onValueChange={setLossReasonId}>
              <SelectTrigger data-testid="deal-loss-reason">
                <SelectValue placeholder="Motivo da perda" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_REASON}>Sem motivo específico</SelectItem>
                {(lossReasons ?? []).map((reason) => (
                  <SelectItem key={reason.id} value={reason.id}>{reason.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLostOpen(false)}>Cancelar</Button>
            <Button onClick={markLost} disabled={updateDeal.isPending} data-testid="deal-confirm-lost" data-via-event="marcar_perdido">
              Confirmar perda
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
