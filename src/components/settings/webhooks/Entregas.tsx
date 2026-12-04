import { useRef, useState } from "react";
import { toast } from "sonner";
import { Eye, RotateCw } from "lucide-react";
import { Estado, EstadoVazio, Tabela, type ColunaDaTabela, type TomEstado } from "@/components/via";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { EnvioDaEntrega, type EntregaParaVer } from "@/components/settings/EnvioDaEntrega";
import { ErroDeLeitura } from "@/components/settings/integracoes/ErroDeLeitura";
import {
  useRedeliverWebhook, useWebhookDeliveries, type TracePassoReceita, type WebhookDelivery, type WebhookFormato,
} from "@/hooks/useWebhooks";
import { quandoComHora } from "@/lib/format";
import { ICONE_MENU, contagem, s } from "./pecas";

const SITUACAO: Record<string, { rotulo: string; tom: TomEstado }> = {
  success: { rotulo: "Entregue", tom: "sucesso" },
  pending: { rotulo: "Na fila", tom: "neutro" },
  sending: { rotulo: "Enviando", tom: "andamento" },
  retrying: { rotulo: "Nova tentativa", tom: "atencao" },
  failed: { rotulo: "Falhou", tom: "erro" },
};

/** O que já saiu (com sucesso, falha ou nova tentativa) tem o que foi enviado para mostrar. */
const jaSaiu = (e: WebhookDelivery) => e.status === "success" || e.status === "failed" || e.status === "retrying";
const podeReenviar = (e: WebhookDelivery) => e.status === "failed" || e.status === "retrying";

const resposta = (e: WebhookDelivery) => e.last_error ?? (e.last_status_code ? `HTTP ${e.last_status_code}` : "");

function TraceEntrega({ trace }: { trace: TracePassoReceita[] }) {
  return (
    <details className={s.exemplo}>
      <summary>passo a passo ({trace.length})</summary>
      <ol className={s.trace}>
        {trace.map((t, i) => (
          <li key={`${t.id}-${i}`}>
            {t.id}: {t.pulado ? "pulado" : `${t.metodo} ${t.url} → ${t.status ?? "sem resposta"}${t.ms !== undefined ? ` (${t.ms} ms)` : ""}${t.tratamento ? ` · ${t.tratamento}` : ""}`}
            {t.erro && <span className={s.traceErro}> · {t.erro}</span>}
            {t.captura && Object.keys(t.captura).length > 0 && <span> · capturou {JSON.stringify(t.captura)}</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}

function SituacaoDaEntrega({ entrega }: { entrega: WebhookDelivery }) {
  const st = SITUACAO[entrega.status] ?? SITUACAO.pending;
  return (
    <span className={s.selos}>
      <Estado tom={st.tom} rotulo={st.rotulo} />
      {entrega.attempts > 1 && <span className={s.meta}>{contagem(entrega.attempts, "tentativa", "tentativas")}</span>}
    </span>
  );
}

/**
 * As últimas entregas de um destino, na Tabela. "Ver o que foi enviado" (no "..." da
 * linha) abre um diálogo só, fora das linhas: o refetch de 15 s pode mudar o status da
 * linha ou tirá-la do `limit(30)` com o diálogo aberto. Ao fechar, o foco volta ao
 * "..." da linha; se ela não tem mais o menu, vai para `voltarParaSecao`.
 */
export function Entregas({
  endpointId, formato, voltarParaSecao,
}: { endpointId: string; formato: WebhookFormato; voltarParaSecao: () => void }) {
  const { data: entregas, isLoading, isError, isFetching, refetch } = useWebhookDeliveries(endpointId);
  const reenviar = useRedeliverWebhook();
  const [aberta, setAberta] = useState<EntregaParaVer | null>(null);
  /** A entrega do último diálogo aberto (ao devolver o foco, `aberta` já é null). */
  const ultimaAberta = useRef<string | null>(null);
  const lista = useRef<HTMLDivElement>(null);

  const abrir = (e: WebhookDelivery) => {
    ultimaAberta.current = e.id;
    // A cópia da linha no clique: o diálogo não depende de ela continuar igual.
    setAberta({
      id: e.id, event: e.event, formato, last_status_code: e.last_status_code, last_error: e.last_error,
      last_response: e.last_response, updated_at: e.updated_at, attempts: e.attempts,
    });
  };
  const devolverFoco = () => {
    const linha = Array.from(lista.current?.querySelectorAll<HTMLElement>("[data-chave]") ?? [])
      .find((el) => el.getAttribute("data-chave") === ultimaAberta.current);
    const menu = linha?.querySelector<HTMLButtonElement>('[data-testid="webhook-entrega-acoes"]');
    if (menu) menu.focus();
    else voltarParaSecao();
  };

  // O reenvio muda a linha na hora (a lista é invalidada): sem aviso de sucesso.
  const reenviarEntrega = async (e: WebhookDelivery) => {
    try {
      await reenviar.mutateAsync({ id: e.id, endpoint_id: endpointId });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "O reenvio falhou.");
    }
  };

  const colunas: ColunaDaTabela<WebhookDelivery>[] = [
    { id: "evento", titulo: "Evento", celula: (e) => <code className={s.codigo}>{e.event}</code> },
    { id: "situacao", titulo: "Situação", celula: (e) => <SituacaoDaEntrega entrega={e} /> },
    {
      id: "resposta",
      titulo: "Resposta",
      celula: (e) => (
        <div className={s.pilhaJunta}>
          <span className={s.celulaErro} title={e.last_error ?? e.last_response ?? undefined}>{resposta(e)}</span>
          {Array.isArray(e.trace) && e.trace.length > 0 && <TraceEntrega trace={e.trace as unknown as TracePassoReceita[]} />}
        </div>
      ),
    },
    { id: "quando", titulo: "Quando", celula: (e) => <span className={s.meta}>{quandoComHora(e.created_at)}</span> },
  ];

  // O diálogo fica sempre no mesmo lugar da árvore: a lista mudar de forma
  // (carregando, vazia, com linhas, com erro) não o remonta nem tira o foco dele.
  return (
    <>
      <div ref={lista}>
        {/* Com erro, a lista vazia diria "nenhuma entrega ainda": o erro fica no lugar dela. */}
        {isError && entregas === undefined ? (
          <ErroDeLeitura
            titulo="Não foi possível carregar as últimas entregas"
            tentando={isFetching}
            aoTentarDeNovo={() => void refetch()}
          />
        ) : (
          <Tabela<WebhookDelivery>
            rotulo="Últimas entregas"
            linhas={entregas ?? []}
            chave={(e) => e.id}
            colunas={colunas}
            carregando={isLoading}
            vazio={
              <EstadoVazio
                compacto
                forma="tabela"
                nivelTitulo={4}
                oQueFalta="Nenhuma entrega ainda"
                porQueImporta="Cada evento enviado a este destino aparece aqui, com a resposta dele."
                acao={null}
              />
            }
            acoes={(e) =>
              jaSaiu(e) ? (
                <MenuDaLinha rotulo={`Ações da entrega ${e.event}, ${quandoComHora(e.created_at)}`} testId="webhook-entrega-acoes">
                  <DropdownMenuItem onSelect={() => abrir(e)} data-testid="webhook-ver-envio">
                    <Eye className={ICONE_MENU} strokeWidth={1.5} />
                    Ver o que foi enviado
                  </DropdownMenuItem>
                  {podeReenviar(e) ? (
                    <DropdownMenuItem
                      onSelect={() => void reenviarEntrega(e)}
                      disabled={reenviar.isPending}
                      data-testid="webhook-reenviar"
                    >
                      <RotateCw className={ICONE_MENU} strokeWidth={1.5} />
                      Reenviar
                    </DropdownMenuItem>
                  ) : null}
                </MenuDaLinha>
              ) : null
            }
            celular={{
              titulo: (e) => e.event,
              detalhe: (e) => [quandoComHora(e.created_at), resposta(e)].filter(Boolean).join(" · "),
              lado: (e) => <SituacaoDaEntrega entrega={e} />,
            }}
            atributosDaLinha={(e) => ({ "data-testid": "webhook-delivery-row", "data-status": e.status })}
            testId="webhook-entregas"
            // Mora no detalhe, que já é o bloco canvas: no celular, a lista sem a caixa branca.
            className={s.tabelaNoDetalhe}
          />
        )}
      </div>
      <EnvioDaEntrega entrega={aberta} onFechar={() => setAberta(null)} devolverFoco={devolverFoco} />
    </>
  );
}
