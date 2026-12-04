import { Check, Loader2, Minus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Painel } from "@/components/setup/telas/Painel";
import type { AnaliseStudio, ResultadoCorrecao, ResultadoTesteStudio } from "@/hooks/useStudioIntegracao";
import type { TracePassoReceita } from "@/hooks/useWebhooks";

export const MAX_CORRECOES = 3;

/** O título de um passo, pelo resumo do agente; sem ele, o id legível. */
function tituloDoPasso(id: string, analise: AnaliseStudio): string {
  for (const passos of Object.values(analise.resumo)) {
    const p = passos.find((x) => x.id === id);
    if (p) return p.titulo;
  }
  return id.replace(/_/g, " ");
}

/** O trace do executor como uma lista que qualquer pessoa lê: passo, resultado, o que guardou. */
function Trace({ trace, analise }: { trace: TracePassoReceita[]; analise: AnaliseStudio }) {
  return (
    <ol className="space-y-1.5" data-testid="studio-trace">
      {trace.map((t, i) => {
        const falhou = !!t.erro || (typeof t.status === "number" && t.status >= 400 && t.tratamento !== "sucesso" && t.tratamento !== "continuar");
        const Icone = t.pulado ? Minus : falhou ? X : Check;
        const cor = t.pulado ? "bg-[rgba(10,31,59,0.12)] text-[var(--via-text-muted)]" : falhou ? "bg-[var(--via-danger,#dc2626)] text-white" : "bg-via-navy text-white";
        const capturas = t.captura ? Object.entries(t.captura).filter(([, v]) => v !== null && v !== undefined && v !== "") : [];
        return (
          <li key={`${t.id}-${i}`} className="flex gap-3 rounded-2xl bg-[rgba(10,31,59,0.04)] px-3.5 py-2.5" data-testid={`studio-trace-${t.id}`} data-falhou={falhou ? "true" : "false"}>
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${cor}`} aria-hidden>
              <Icone className="h-3.5 w-3.5" strokeWidth={2.5} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-[var(--via-text-primary)]">
                {tituloDoPasso(t.id, analise)}
                {t.pulado && <span className="ml-2 text-xs font-normal text-[var(--via-text-muted)]">pulado (não precisava)</span>}
              </span>
              {!t.pulado && (
                <span className="block text-xs text-[var(--via-text-muted)]">
                  {t.metodo} {t.url}{typeof t.status === "number" ? ` · ${t.status}` : ""}{typeof t.ms === "number" ? ` · ${t.ms} ms` : ""}
                </span>
              )}
              {capturas.length > 0 && (
                <span className="mt-1 flex flex-wrap gap-1.5">
                  {capturas.map(([k, v]) => (
                    <span key={k} className="rounded-full bg-white/80 px-2 py-0.5 text-xs text-[var(--via-text-body)]">{k}: {String(v).slice(0, 40)}</span>
                  ))}
                </span>
              )}
              {t.erro && <span className="mt-1 block text-xs text-[var(--via-danger,#dc2626)]">{t.erro}</span>}
              {falhou && t.resposta && (
                <span className="mt-0.5 block break-all text-xs text-[var(--via-text-muted)]" data-testid={`studio-trace-${t.id}-resposta`}>{t.resposta.slice(0, 300)}</span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Quinta etapa: o Testar de verdade. A receita roda contra a ferramenta com o
 * evento de exemplo (cria registro de teste lá — dito antes de apertar). Se
 * falha, o trace mostra onde, e o agente pode corrigir a receita com o trace
 * na mão; a pessoa testa de novo. Até três correções; depois, o editor.
 */
export function EtapaTeste({
  ferramenta, analise, teste, correcao, correcoes, testando, corrigindo, salvando,
  onTestar, onCorrigir, onVoltarSegredos, onAbrirWebhooks, onContinuar,
}: {
  ferramenta: string;
  analise: AnaliseStudio;
  teste: ResultadoTesteStudio | null;
  correcao: ResultadoCorrecao | null;
  correcoes: number;
  testando: boolean;
  corrigindo: boolean;
  salvando: boolean;
  onTestar: () => void;
  onCorrigir: () => void;
  onVoltarSegredos: () => void;
  onAbrirWebhooks: () => void;
  onContinuar: () => void;
}) {
  const ocupado = testando || corrigindo || salvando;
  const passou = teste?.ok === true;
  const falhou = teste !== null && !teste.ok;
  const podeCorrigir = falhou && correcoes < MAX_CORRECOES;

  return (
    <Painel testid="studio-teste">
      <div className="via-painel-capa space-y-1">
        <h2 className="text-[21px] font-medium tracking-[-0.015em]">{passou ? "Funcionou" : "Vamos testar de verdade"}</h2>
        <p className="text-sm">
          {passou
            ? `A ${ferramenta} aceitou cada passo. O que o teste criou lá pode ser apagado quando quiser.`
            : `A receita roda agora contra a ${ferramenta}, com um evento de exemplo.`}
        </p>
      </div>
      <div className="space-y-5 p-5 sm:p-6">
        {!teste && (
          <>
            {analise.teste_cria && (
              <p className="text-sm text-[var(--via-text-body)]">
                <span className="font-medium text-[var(--via-text-primary)]">O teste vai criar: </span>{analise.teste_cria}
              </p>
            )}
            <p className="text-sm text-[var(--via-text-muted)]">É um registro de teste, reconhecível pelo nome. Nenhum negócio real sai daqui.</p>
          </>
        )}

        {teste && <Trace trace={teste.trace} analise={analise} />}

        {falhou && (
          <div className="space-y-2" data-testid="studio-teste-falhou">
            <p className="text-sm text-[var(--via-text-body)]">{teste?.erro}</p>
            {correcao && (
              <div className="space-y-1.5 rounded-2xl bg-[rgba(10,31,59,0.04)] p-4" data-testid="studio-correcao">
                <p className="text-sm font-medium text-[var(--via-text-primary)]">{correcao.diagnostico}</p>
                {correcao.mudancas.length > 0 && (
                  <ul className="space-y-1 text-sm text-[var(--via-text-body)]">
                    {correcao.mudancas.map((m, i) => <li key={i} className="flex gap-2"><span aria-hidden className="text-[var(--via-text-muted)]">—</span><span>{m}</span></li>)}
                  </ul>
                )}
                {!correcao.receita && (
                  <p className="text-xs text-[var(--via-text-muted)]">A causa não está na receita: confira o segredo ou a conta na ferramenta e teste de novo.</p>
                )}
              </div>
            )}
          </div>
        )}

        {ocupado && (
          <p className="flex items-center gap-2 text-sm text-[var(--via-text-body)]" role="status" data-testid="studio-teste-progresso">
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden />
            {salvando ? "Guardando o destino…" : testando ? `Chamando a ${ferramenta}…` : "O agente está lendo o trace e corrigindo a receita…"}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {!passou && <Button variant="outline" onClick={onVoltarSegredos} disabled={ocupado}>Voltar</Button>}
            {falhou && correcoes >= MAX_CORRECOES && (
              <Button variant="outline" onClick={onAbrirWebhooks} disabled={ocupado} data-testid="studio-editar-webhooks">Editar a receita em Webhooks</Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {podeCorrigir && (!correcao || correcao.receita === null) && (
              <Button variant="outline" onClick={onCorrigir} disabled={ocupado} data-testid="studio-corrigir">
                Pedir ao agente para corrigir
              </Button>
            )}
            {!passou && (
              <Button onClick={onTestar} disabled={ocupado} data-testid="studio-testar">
                {teste ? "Testar de novo" : "Testar agora"}
              </Button>
            )}
            {passou && <Button onClick={onContinuar} data-testid="studio-continuar-teste">Continuar</Button>}
          </div>
        </div>
      </div>
    </Painel>
  );
}
