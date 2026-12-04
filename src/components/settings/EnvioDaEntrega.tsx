import { useEffect, useRef, useState } from "react";
import { Botao, Estado, type TomEstado } from "@/components/via";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  useReconstruirEntrega, type PassoEnviado, type TracePassoReceita, type WebhookDelivery, type WebhookFormato,
} from "@/hooks/useWebhooks";
import {
  AVISO_RECEITA_ANTIGA, ERRO_ENVIO, MONTANDO, ROTULO_CORPO_DA_FALHA, descricaoDoEnvio, envioMontado, formatarCorpo,
} from "./EnvioDaEntrega.textos";

/** O que o diálogo precisa da linha do log, copiado no clique: a linha pode mudar ou sair da lista com o diálogo aberto. */
export type EntregaParaVer = Pick<
  WebhookDelivery, "id" | "event" | "last_status_code" | "last_error" | "last_response" | "updated_at" | "attempts"
> & { formato: WebhookFormato };

/** A situação do passo é estado (texto e ícone), não categoria. */
const SITUACAO: Record<PassoEnviado["situacao"], { rotulo: string; tom: TomEstado }> = {
  enviado: { rotulo: "Enviado", tom: "sucesso" },
  pulado: { rotulo: "Pulado (não precisava)", tom: "neutro" },
  nao_enviado: { rotulo: "Não enviado", tom: "atencao" },
};

/** O último item do trace com o id do passo (uma nova tentativa sobrescreve a anterior). */
function doTrace(trace: TracePassoReceita[], id: string): TracePassoReceita | undefined {
  for (let i = trace.length - 1; i >= 0; i--) if (trace[i]?.id === id) return trace[i];
  return undefined;
}

/** Caixa de código que rola (corpo, resposta): tem foco de teclado e rótulo. */
const caixa = "max-h-64 max-w-full overflow-auto rounded p-2 font-mono text-xs leading-relaxed";
/** Caixa curta (headers): quebra as linhas, sem rolagem. */
const caixaQuebrada = "max-w-full whitespace-pre-wrap break-all rounded p-2 font-mono text-xs leading-relaxed";
// Texto em navy (o ciano nunca é texto); o apoio no tom 2 da tinta.
const estiloCaixa = { background: "var(--via-canvas)", color: "var(--via-tinta)" } as const;
const mudo = { color: "var(--via-tinta-2)" } as const;
const perigo = { color: "var(--via-erro)" } as const;
const rotulo = { color: "var(--via-tinta)" } as const;
const corpoDoTexto = { color: "var(--via-tinta)" } as const;
const borda = { borderColor: "var(--via-linha)" } as const;

function Passo({ passo, trace, ordem }: { passo: PassoEnviado; trace: TracePassoReceita | undefined; ordem: number }) {
  const st = SITUACAO[passo.situacao] ?? SITUACAO.nao_enviado;
  const headers = Object.entries(passo.headers ?? {});
  const tituloId = `envio-passo-${ordem}`;
  // No passo que nem montou, a observação é o próprio erro do trace: mostra uma vez só.
  const observacao = passo.observacao && passo.observacao !== trace?.erro ? passo.observacao : null;
  return (
    <section
      className="min-w-0 space-y-2 rounded-lg border p-3"
      style={borda}
      aria-labelledby={tituloId}
      data-testid={`envio-passo-${passo.id}`}
      data-situacao={passo.situacao}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={tituloId} className="font-mono text-sm font-medium" style={rotulo}>
          {ordem}. {passo.id}
        </h3>
        <Estado tom={st.tom} rotulo={st.rotulo} tamanho="meta" />
      </div>

      {passo.situacao !== "pulado" && passo.url && (
        <p className="break-all font-mono text-xs" style={corpoDoTexto}>
          <span className="font-semibold">{passo.metodo}</span> {passo.url}
        </p>
      )}
      {passo.quando && <p className="text-xs" style={mudo}>Só quando: <code className="break-all">{passo.quando}</code></p>}
      {observacao && <p className="text-xs" style={mudo}>{observacao}</p>}

      {trace && !trace.pulado && (trace.status !== undefined || trace.ms !== undefined) && (
        <p className="text-xs" style={corpoDoTexto} data-testid={`envio-passo-${passo.id}-resultado`}>
          Resposta: {trace.status ? `HTTP ${trace.status}` : "sem resposta"}
          {trace.ms !== undefined && ` em ${trace.ms} ms`}
          {trace.tratamento && ` · ${trace.tratamento}`}
        </p>
      )}
      {trace?.erro && (
        <p className="break-words text-xs" style={perigo} data-testid={`envio-passo-${passo.id}-erro`}>{trace.erro}</p>
      )}

      {headers.length > 0 && (
        <div className="min-w-0">
          <p className="text-xs font-medium" style={rotulo}>Cabeçalhos</p>
          <pre className={caixaQuebrada} style={estiloCaixa} data-testid={`envio-passo-${passo.id}-headers`}>
            {headers.map(([k, v]) => `${k}: ${v}`).join("\n")}
          </pre>
        </div>
      )}
      {passo.corpo && (
        <div className="min-w-0">
          <p className="text-xs font-medium" style={rotulo}>Corpo</p>
          <pre className={caixa} style={estiloCaixa} tabIndex={0} aria-label={`Corpo do passo ${passo.id}`} data-testid={`envio-passo-${passo.id}-corpo`}>
            {formatarCorpo(passo.corpo)}
          </pre>
        </div>
      )}
      {trace?.corpo && (
        <div className="min-w-0">
          <p className="text-xs font-medium" style={rotulo}>{ROTULO_CORPO_DA_FALHA}</p>
          <pre className={caixa} style={estiloCaixa} tabIndex={0} aria-label={`Corpo guardado na falha do passo ${passo.id}`} data-testid={`envio-passo-${passo.id}-corpo-falha`}>
            {formatarCorpo(trace.corpo)}
          </pre>
        </div>
      )}
      {trace?.resposta && (
        <div className="min-w-0">
          <p className="text-xs font-medium" style={rotulo}>Trecho da resposta</p>
          <pre className={caixa} style={estiloCaixa} tabIndex={0} aria-label={`Resposta do passo ${passo.id}`} data-testid={`envio-passo-${passo.id}-resposta`}>
            {formatarCorpo(trace.resposta)}
          </pre>
        </div>
      )}
    </section>
  );
}

/** Sem trace (flowcrm, painel preditivo): o que a própria entrega guardou da última resposta. */
function UltimaResposta({ entrega }: { entrega: EntregaParaVer }) {
  const { last_status_code: status, last_error: erro, last_response: resposta } = entrega;
  if (!status && !erro && !resposta) return null;
  return (
    <section className="min-w-0 space-y-2 rounded-lg border p-3" style={borda} aria-labelledby="envio-ultima-titulo" data-testid="envio-ultima-resposta">
      <h3 id="envio-ultima-titulo" className="text-sm font-medium" style={rotulo}>O que o destino respondeu</h3>
      <p className="text-xs" style={corpoDoTexto}>Resposta: {status ? `HTTP ${status}` : "sem resposta"}</p>
      {erro && <p className="break-words text-xs" style={perigo}>{erro}</p>}
      {resposta && (
        <div className="min-w-0">
          <p className="text-xs font-medium" style={rotulo}>Trecho da resposta</p>
          <pre className={caixa} style={estiloCaixa} tabIndex={0} aria-label="Trecho da resposta da entrega">{formatarCorpo(resposta)}</pre>
        </div>
      )}
    </section>
  );
}

/** Texto de uma região viva que já existe vazia: o anúncio entra depois de montada, para o leitor de tela ouvir. */
function useAnuncio(texto: string): string {
  const [dito, setDito] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setDito(texto), 100);
    return () => window.clearTimeout(t);
  }, [texto]);
  return dito;
}

function Conteudo({ entrega }: { entrega: EntregaParaVer }) {
  const envio = useReconstruirEntrega(entrega.id, `${entrega.updated_at}|${entrega.attempts}`);
  const r = envio.data;
  const anuncio = useAnuncio(envio.isPending ? MONTANDO : r?.ok ? envioMontado(r.passos.length) : "");

  let corpo: JSX.Element;
  if (envio.isPending) {
    corpo = <p className="text-sm" style={mudo} aria-hidden="true">{MONTANDO}</p>;
  } else if (envio.isError || !r) {
    // Rede ou servidor: tentar de novo pode resolver.
    corpo = (
      <div className="space-y-2" role="alert" data-testid="envio-erro">
        <p className="text-sm" style={corpoDoTexto}>{ERRO_ENVIO}</p>
        <Botao variante="contorno" tamanho="compacto" onClick={() => void envio.refetch()} carregando={envio.isFetching}>
          Tentar de novo
        </Botao>
      </div>
    );
  } else if (r.ok === false) {
    // O dispatcher recusou (permissão, entrega que não existe, receita inválida): a mensagem dele, sem nova tentativa.
    corpo = (
      <div className="space-y-1" role="alert" data-testid="envio-erro">
        <p className="text-sm" style={corpoDoTexto}>{r.erro || ERRO_ENVIO}</p>
      </div>
    );
  } else {
    const trace = Array.isArray(r.trace) ? r.trace : [];
    corpo = (
      <div className="min-w-0 space-y-3" data-testid="envio-reconstruido">
        {!r.exato && (
          <p className="rounded-lg border p-2 text-xs" style={{ ...borda, ...corpoDoTexto }} data-testid="envio-receita-antiga">
            {AVISO_RECEITA_ANTIGA}
          </p>
        )}
        <p className="text-xs" style={mudo} data-testid="envio-autenticacao">
          A autenticação não aparece aqui: {r.autenticacao}.
        </p>
        {r.passos.length === 0 && <p className="text-sm" style={mudo}>Nenhum passo para mostrar.</p>}
        {r.passos.map((p, i) => <Passo key={`${p.id}-${i}`} passo={p} trace={doTrace(trace, p.id)} ordem={i + 1} />)}
        {trace.length === 0 && <UltimaResposta entrega={entrega} />}
      </div>
    );
  }
  return (
    <>
      <p className="sr-only" role="status" aria-live="polite">{anuncio}</p>
      {corpo}
    </>
  );
}

/**
 * "Ver o que foi enviado": o diálogo que remonta as requisições de uma entrega
 * pelo dispatcher (action "reconstruir"), sem enviar nada. Controlado por quem
 * lista as entregas (um diálogo só, fora das linhas): `entrega` é a cópia da
 * linha feita no clique, e o diálogo não fecha se a linha mudar ou sair da lista.
 * Esc e Fechar fecham; `devolverFoco` leva o foco de volta (ao botão da linha,
 * ou a um lugar estável se ela sumiu).
 */
export function EnvioDaEntrega({
  entrega, onFechar, devolverFoco,
}: { entrega: EntregaParaVer | null; onFechar: () => void; devolverFoco?: () => void }) {
  // Durante a animação de saída `entrega` já é null: mostra a última.
  const ultima = useRef<EntregaParaVer | null>(entrega);
  if (entrega) ultima.current = entrega;
  const mostrada = entrega ?? ultima.current;
  return (
    <Dialog open={!!entrega} onOpenChange={(aberto) => { if (!aberto) onFechar(); }}>
      <DialogContent
        className="flex max-h-[90dvh] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-3 overflow-hidden p-4 sm:p-6"
        data-testid="envio-dialogo"
        onCloseAutoFocus={(ev) => {
          if (!devolverFoco) return;
          ev.preventDefault();
          devolverFoco();
        }}
      >
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>O que foi enviado</DialogTitle>
          <DialogDescription>
            Evento <code>{mostrada?.event}</code>. {descricaoDoEnvio(mostrada?.formato)}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
          {entrega && <Conteudo entrega={entrega} />}
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Botao variante="contorno" tamanho="compacto">Fechar</Botao>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
