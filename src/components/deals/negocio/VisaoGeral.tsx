import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { CircleCheck, Plus } from "lucide-react";
import { ActivityFormDialog } from "@/components/activities/ActivityFormDialog";
import { ActivityTypeBadge } from "@/components/activities/ActivityTypeBadge";
import { diaDoPrazo, situacaoDoPrazo } from "@/components/activities/prazo";
import { DealPredictionCard } from "@/components/deals/DealPredictionCard";
import { DealProductsSection } from "@/components/deals/DealProductsSection";
import { DealQualification } from "@/components/deals/DealQualification";
import { Checkbox } from "@/components/ui/checkbox";
import { Aviso, Botao, Cartao, CartaoTopo, Esqueleto, Estado, type Classes } from "@/components/via";
import { useToggleActivityComplete, type Activity, type ActivityType } from "@/hooks/useActivities";
import type { Deal } from "@/hooks/useDeals";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { dataCurta } from "@/lib/format";
import type { AbaDoNegocio, AlvoDaSugestao, CampoDaEdicao, ResumoDoNegocio } from "./resumo";
import estilos from "./VisaoGeral.module.css";

const s = estilos as Classes<
  | "visao"
  | "sugestoes"
  | "sugestao"
  | "numero"
  | "corpo"
  | "textos"
  | "titulo"
  | "apoio"
  | "acao"
  | "emDia"
  | "iconeEmDia"
  | "tarefas"
  | "tarefa"
  | "marcar"
  | "tipo"
  | "nomeDaTarefa"
  | "prazo"
  | "semPrazo"
  | "vazio"
  | "verTodas"
>;

export interface PropsVisaoGeral {
  deal: Deal;
  resumo: ResumoDoNegocio;
  /** Antes das leituras chegarem, sem sugestões (nada de "Nenhum contato" falso). */
  pronto: boolean;
  /** As atividades ou as conversas não vieram: um aviso no lugar das sugestões e das tarefas. */
  falhou: boolean;
  /** As ações que levam a outra aba ("Ver tarefas", "Abrir a conversa", "Ver todas"). */
  aoIrPara: (aba: AbaDoNegocio) => void;
  /**
   * "Preencher" de campo do negócio, "Mudar a previsão" e "Vincular contato": a edição do
   * negócio, com o foco no campo que falta.
   */
  aoEditarNegocio: (campo?: CampoDaEdicao) => void;
  /** "Preencher" de campo do contato: a edição do contato. */
  aoEditarContato: () => void;
}

/** Quantas tarefas a Visão geral mostra; o resto fica no "Ver todas". */
const TAREFAS_NA_VISAO = 3;

const FRASE_DA_FALHA = "Não deu para carregar as tarefas e as conversas agora. Tente de novo em instantes.";

/** O prazo na lista curta: atrasada e hoje como estado; o resto em texto. */
function PrazoDaTarefa({ tarefa, hoje }: { tarefa: Activity; hoje: string }) {
  const situacao = situacaoDoPrazo(tarefa, hoje);
  const dia = diaDoPrazo(tarefa.due_date);
  if (situacao === "sem_prazo" || !dia) return <span className={s.semPrazo}>Sem prazo</span>;
  if (situacao === "atrasada") {
    return <Estado tom="erro" tamanho="meta" rotulo={`Atrasada desde ${dataCurta(dia, hoje)}`} />;
  }
  if (situacao === "hoje") return <Estado tom="atencao" tamanho="meta" rotulo="Hoje" />;
  return <span className={s.prazo}>{dataCurta(dia, hoje)}</span>;
}

/** A Visão geral: o que fazer no negócio agora, e depois a previsão da IA, produtos e qualificação. */
export function VisaoGeral({ deal, resumo, pronto, falhou, aoIrPara, aoEditarNegocio, aoEditarContato }: PropsVisaoGeral) {
  const idOQueFazer = useId();
  const idTarefas = useId();
  const concluir = useToggleActivityComplete();
  // A janela aberta: o tipo travado e se o salvo já sai concluído (o "Registrar ligação"
  // registra uma ligação feita). null: fechada (ela lê todos os contatos e negócios ao montar).
  const [janela, setJanela] = useState<{ tipo: ActivityType; jaFeita: boolean } | null>(null);
  // Marcada na hora do clique: a tarefa só sai da lista quando as atividades recarregam.
  const [concluindo, setConcluindo] = useState<ReadonlySet<string>>(() => new Set());

  // Objeto estável: a janela refaz o formulário sempre que os presets mudam de identidade.
  const presets = useMemo(
    () => ({ dealId: deal.id, contactId: deal.contact_id ?? undefined }),
    [deal.id, deal.contact_id],
  );

  const { pendencias, sugestoes, pendentes, aberto, hoje } = resumo;
  const visiveis = pendentes.slice(0, TAREFAS_NA_VISAO);

  const agir = (alvo: AlvoDaSugestao) => {
    if (alvo.tipo === "aba") aoIrPara(alvo.aba);
    else if (alvo.tipo === "editar_negocio") aoEditarNegocio(alvo.campo);
    // A ligação da sugestão já aconteceu; a tarefa é o próximo passo, fica pendente.
    else setJanela({ tipo: alvo.atividade, jaFeita: alvo.atividade === "call" });
  };

  // A janela grava sem `completed_at`: a ligação registrada seria uma ligação pendente, e o
  // "Sem contato há N dias" e o último contato não mudariam. Aqui ela vira concluída.
  const aoSalvarAtividade = async (salvo: Salvo) => {
    if (!janela?.jaFeita) return;
    try {
      await concluir.mutateAsync({ id: salvo.id, completed: true, deal_id: deal.id, contact_id: deal.contact_id });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível registrar a ligação como feita: ${error.message}`
          : "Não foi possível registrar a ligação como feita.",
      );
    }
  };

  const marcarFeita = async (tarefa: Activity) => {
    setConcluindo((atual) => new Set(atual).add(tarefa.id));
    try {
      // Sem aviso de sucesso: a tarefa sai da lista, e isso já diz que deu certo.
      await concluir.mutateAsync({
        id: tarefa.id,
        completed: true,
        deal_id: tarefa.deal_id,
        contact_id: tarefa.contact_id,
      });
    } catch (error) {
      setConcluindo((atual) => {
        const proximo = new Set(atual);
        proximo.delete(tarefa.id);
        return proximo;
      });
      toast.error(
        error instanceof Error ? `Não foi possível concluir: ${error.message}` : "Não foi possível concluir a tarefa.",
      );
    }
  };

  const preencherNoContato = pendencias?.faltando[0]?.onde === "contato";

  return (
    <div className={s.visao}>
      {pendencias ? (
        <div data-testid="negocio-pendencias">
          <Aviso
            tom="atencao"
            compacto
            acao={
              <Botao
                variante="contorno"
                tamanho="compacto"
                onClick={() =>
                  preencherNoContato
                    ? aoEditarContato()
                    : aoEditarNegocio(pendencias.faltando[0]?.campoDaEdicao ?? undefined)
                }
              >
                Preencher
              </Botao>
            }
          >
            {pendencias.frase}
          </Aviso>
        </div>
      ) : null}

      {aberto ? (
        <Cartao data-testid="negocio-o-que-fazer" ariaLabelledby={idOQueFazer}>
          <CartaoTopo id={idOQueFazer} titulo="O que fazer agora" />
          {falhou ? (
            <Aviso tom="erro" compacto>
              {FRASE_DA_FALHA}
            </Aviso>
          ) : !pronto ? (
            <Esqueleto linhas={3} rotulo="Carregando o que fazer agora" />
          ) : sugestoes.length === 0 ? (
            <p className={s.emDia}>
              <CircleCheck className={s.iconeEmDia} size={20} strokeWidth={1.5} aria-hidden="true" />
              Tudo em dia. Nada atrasado neste negócio.
            </p>
          ) : (
            <ol className={s.sugestoes} data-via-mask>
              {/* Os títulos das tarefas podem ter nome de gente: a telemetria não leva o rótulo. */}
              {sugestoes.map((sugestao, indice) => (
                <li key={`${sugestao.tipo}-${indice}`} className={s.sugestao}>
                  {/* A lista ordenada já diz a posição: o círculo é só visual. */}
                  <span className={s.numero} aria-hidden="true">
                    {indice + 1}
                  </span>
                  <div className={s.corpo}>
                    <div className={s.textos}>
                      <p className={s.titulo}>{sugestao.titulo}</p>
                      <p className={s.apoio}>{sugestao.apoio}</p>
                    </div>
                    <div className={s.acao}>
                      <Botao variante="contorno" tamanho="compacto" onClick={() => agir(sugestao.acao.alvo)}>
                        {sugestao.acao.rotulo}
                      </Botao>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Cartao>
      ) : null}

      <Cartao data-testid="negocio-proximas-tarefas" ariaLabelledby={idTarefas}>
        <CartaoTopo
          id={idTarefas}
          titulo="Próximas tarefas"
          acao={
            <Botao
              variante="discreto"
              tamanho="compacto"
              icone={<Plus size={18} strokeWidth={1.5} aria-hidden="true" />}
              aria-label="Nova tarefa"
              onClick={() => setJanela({ tipo: "task", jaFeita: false })}
            >
              Tarefa
            </Botao>
          }
        />
        {falhou ? (
          // No negócio aberto, o aviso do "O que fazer agora" já diz; no fechado, ele não existe.
          aberto ? null : (
            <Aviso tom="erro" compacto>
              {FRASE_DA_FALHA}
            </Aviso>
          )
        ) : !pronto ? (
          <Esqueleto linhas={3} rotulo="Carregando as tarefas" />
        ) : visiveis.length === 0 ? (
          <p className={s.vazio}>Nenhuma tarefa pendente.</p>
        ) : (
          <>
            <ul className={s.tarefas} data-via-mask>
              {visiveis.map((tarefa) => {
                const marcada = concluindo.has(tarefa.id);
                return (
                  <li key={tarefa.id} className={s.tarefa}>
                    <Checkbox
                      className={s.marcar}
                      checked={marcada}
                      disabled={marcada}
                      onCheckedChange={(valor) => {
                        if (valor === true) void marcarFeita(tarefa);
                      }}
                      aria-label="Marcar como concluída"
                    />
                    <span className={s.tipo} aria-hidden="true">
                      <ActivityTypeBadge type={tarefa.type} iconOnly />
                    </span>
                    <span className={s.nomeDaTarefa}>{tarefa.title}</span>
                    <PrazoDaTarefa tarefa={tarefa} hoje={hoje} />
                  </li>
                );
              })}
            </ul>
            {pendentes.length > TAREFAS_NA_VISAO ? (
              <div className={s.verTodas}>
                <Botao variante="discreto" tamanho="compacto" onClick={() => aoIrPara("atividades")}>
                  {`Ver todas (${pendentes.length})`}
                </Botao>
              </div>
            ) : null}
          </>
        )}
      </Cartao>

      <DealPredictionCard deal={deal} />
      <DealProductsSection dealId={deal.id} currency={deal.currency} />
      <DealQualification deal={deal} />

      {janela ? (
        <ActivityFormDialog
          open
          onOpenChange={(aberta) => {
            if (!aberta) setJanela(null);
          }}
          lockedType={janela.tipo}
          presets={presets}
          hideLinks
          // Com aoSalvar, a janela não avisa que salvou: o resultado aparece nas Próximas tarefas.
          aoSalvar={(salvo) => void aoSalvarAtividade(salvo)}
        />
      ) : null}
    </div>
  );
}
