import { Clock } from "lucide-react";
import {
  Aviso, Botao, CartaoTopo, Estado, EstadoVazio, Tabela, type ColunaDaTabela, type TomEstado,
} from "@/components/via";
import { contagem, s } from "@/components/settings/automacoes/estilos";
import { nomeDaExecucao, useFollowupExecutions, type FollowupExecution } from "@/hooks/useFollowup";
import { quandoComHora } from "@/lib/format";

const STATUS_EXECUCAO: Record<string, { rotulo: string; tom: TomEstado }> = {
  pending: { rotulo: "Em andamento", tom: "andamento" },
  completed: { rotulo: "Concluída", tom: "sucesso" },
  cancelled: { rotulo: "Cancelada", tom: "neutro" },
};

const situacao = (e: FollowupExecution) => STATUS_EXECUCAO[e.status] ?? { rotulo: e.status, tom: "neutro" as const };
const SituacaoDaExecucao = ({ e }: { e: FollowupExecution }) => {
  const st = situacao(e);
  return <Estado tom={st.tom} rotulo={st.rotulo} />;
};
/** Quando sai a próxima tentativa, na data das listas (o dia de Brasília); sem ela, null. */
const quandoSaiAProxima = (e: FollowupExecution) =>
  e.status === "pending" && e.next_attempt_at ? quandoComHora(e.next_attempt_at) || null : null;
const proxima = (e: FollowupExecution) => quandoSaiAProxima(e) ?? "Nenhuma";

/**
 * O detalhe no celular. A próxima tentativa vem primeiro: no fim, era ela que o corte da
 * linha comia. Sem próxima, ela sai; a situação ao lado diz em que pé a conversa está.
 */
const detalheNoCelular = (e: FollowupExecution) => {
  const quando = quandoSaiAProxima(e);
  const resto = `${e.step_order + 1}ª etapa · ${contagem(e.attempts, "tentativa", "tentativas")}`;
  return quando ? `Próxima: ${quando} · ${resto}` : resto;
};

/**
 * As conversas no follow-up: quem está nele, em que etapa e quando sai a próxima
 * tentativa. Morava na rota /followup; a reorganização de 2026-07-31 juntou a
 * configuração e o acompanhamento em Configurações > Automações > Cadências.
 */
export function FollowupExecucoes() {
  const { data: execucoes, isLoading, error, refetch } = useFollowupExecutions();

  const colunas: ColunaDaTabela<FollowupExecution>[] = [
    { id: "contato", titulo: "Contato", celula: (e) => <span className={s.celulaTitulo}>{nomeDaExecucao(e)}</span> },
    { id: "etapa", titulo: "Etapa", celula: (e) => `${e.step_order + 1}ª` },
    { id: "tentativas", titulo: "Tentativas", numero: true, celula: (e) => e.attempts },
    { id: "proxima", titulo: "Próxima tentativa", celula: proxima },
    { id: "situacao", titulo: "Situação", celula: (e) => <SituacaoDaExecucao e={e} /> },
  ];

  return (
    <section className={s.secaoDeLista} aria-labelledby="followup-conversas-titulo">
      <CartaoTopo
        id="followup-conversas-titulo"
        titulo="Conversas no follow-up"
        apoio="Quem está recebendo as mensagens agora, em que etapa e quando sai a próxima."
      />
      {error ? (
        // O testid de erro é o que os e2e procuram para dizer que a tela quebrou.
        <div data-testid="error-state">
          <Aviso
            tom="erro"
            titulo="Não foi possível carregar as conversas"
            acao={<Botao variante="contorno" tamanho="compacto" onClick={() => refetch()}>Tentar de novo</Botao>}
          >
            {error instanceof Error && error.message ? error.message : "Tente de novo em alguns minutos."}
          </Aviso>
        </div>
      ) : (
        <Tabela<FollowupExecution>
          rotulo="Conversas no follow-up"
          linhas={execucoes ?? []}
          chave={(e) => e.id}
          colunas={colunas}
          carregando={isLoading}
          vazio={
            <EstadoVazio
              compacto
              nivelTitulo={3}
              icone={<Clock size={20} strokeWidth={1.5} />}
              oQueFalta="Nenhuma conversa no follow-up ainda"
              porQueImporta="Quando uma conversa de WhatsApp ficar sem resposta, o follow-up entra em ação e o andamento aparece aqui."
              acao={null}
            />
          }
          celular={{
            titulo: nomeDaExecucao,
            detalhe: detalheNoCelular,
            lado: (e) => <SituacaoDaExecucao e={e} />,
          }}
          // Nomes de contatos: a telemetria não lê o rótulo dos cliques aqui.
          data-via-mask
          testId="followup-execucoes"
        />
      )}
    </section>
  );
}
