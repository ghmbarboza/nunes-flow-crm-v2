import { useState } from "react";
import { ChevronDown, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Painel } from "@/components/setup/telas/Painel";
import type { AnaliseStudio } from "@/hooks/useStudioIntegracao";
import { tituloDoEvento } from "@/hooks/useStudioIntegracao";
import { descreverAutenticacao } from "./estado";

/** Lista discreta de itens curtos (suposições, perguntas, revisão). */
function Lista({ titulo, itens, testId }: { titulo: string; itens: string[]; testId: string }) {
  if (itens.length === 0) return null;
  return (
    <div className="space-y-1.5" data-testid={testId}>
      <p className="text-sm font-medium text-[var(--via-text-primary)]">{titulo}</p>
      <ul className="space-y-1 text-sm text-[var(--via-text-body)]">
        {itens.map((i, n) => (
          <li key={n} className="flex gap-2"><span aria-hidden className="text-[var(--via-text-muted)]">—</span><span>{i}</span></li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Terceira etapa: a receita em português. Os passos de cada evento como uma
 * lista numerada, a autenticação em uma frase, o que o teste vai criar, as
 * suposições que só o teste confirma e o que o agente não conseguiu decidir.
 * O JSON fica atrás de um "ver" — é para quem quer conferir, não o caminho.
 */
export function EtapaReceita({
  ferramenta, cabe, motivo, receita, analise, revisao, onVoltar, onContinuar, onAbrirWebhooks,
}: {
  ferramenta: string;
  cabe: boolean;
  motivo: string | null;
  receita: Record<string, unknown> | null;
  analise: AnaliseStudio;
  revisao: { problemas: string[]; aplicada: boolean } | null;
  onVoltar: () => void;
  onContinuar: () => void;
  onAbrirWebhooks: () => void;
}) {
  const [verJson, setVerJson] = useState(false);

  if (!cabe || !receita) {
    return (
      <Painel testid="studio-receita-nao-cabe">
        <div className="via-painel-capa space-y-1">
          <h2 className="text-[21px] font-medium tracking-[-0.015em]">Essa integração precisa de outro caminho</h2>
          <p className="text-sm">O agente leu a documentação e não conseguiu fechar uma receita.</p>
        </div>
        <div className="space-y-4 p-5 sm:p-6">
          <p className="text-sm text-[var(--via-text-body)]" data-testid="studio-motivo">{motivo ?? "A ferramenta exige algo que as receitas ainda não fazem."}</p>
          <p className="text-sm text-[var(--via-text-muted)]">
            O caminho nesses casos é o webhook genérico: o FlowCRM manda o evento para um fluxo seu (n8n, Make, Zapier), que fala com a ferramenta. Ou tente de novo com uma documentação mais completa.
          </p>
          <div className="flex items-center justify-between">
            <Button variant="outline" onClick={onVoltar}>Voltar e ajustar</Button>
            <Button onClick={onAbrirWebhooks} data-testid="studio-abrir-webhooks">Abrir Webhooks</Button>
          </div>
        </div>
      </Painel>
    );
  }

  const eventos = Object.keys(analise.resumo);
  const json = JSON.stringify(receita, null, 2);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(json); toast.success("Receita copiada."); } catch { toast.error("Não foi possível copiar."); }
  };

  return (
    <Painel testid="studio-receita">
      <div className="via-painel-capa space-y-1">
        <h2 className="text-[21px] font-medium tracking-[-0.015em]">O que a integração vai fazer</h2>
        <p className="text-sm">{ferramenta} · {descreverAutenticacao(receita)}</p>
      </div>
      <div className="space-y-6 p-5 sm:p-6">
        {eventos.map((evento) => (
          <div key={evento} className="space-y-2" data-testid={`studio-resumo-${evento}`}>
            <h3 className="text-[15px] font-medium text-[var(--via-text-primary)]">Quando: {tituloDoEvento(evento)}</h3>
            <ol className="space-y-1.5">
              {analise.resumo[evento].map((p, i) => (
                <li key={p.id || i} className="flex gap-3 rounded-2xl bg-[rgba(10,31,59,0.04)] px-3.5 py-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-via-navy text-xs font-medium text-white" aria-hidden>{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-[var(--via-text-primary)]">{p.titulo}</span>
                    {p.faz && <span className="block text-xs text-[var(--via-text-muted)]">{p.faz}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ))}

        {analise.teste_cria && (
          <p className="text-sm text-[var(--via-text-body)]" data-testid="studio-teste-cria">
            <span className="font-medium text-[var(--via-text-primary)]">O teste vai criar: </span>{analise.teste_cria}
          </p>
        )}

        <Lista titulo="Confirme antes de ativar" itens={analise.perguntas} testId="studio-perguntas" />
        <Lista titulo="O que só o teste confirma" itens={analise.suposicoes} testId="studio-suposicoes" />
        {revisao && revisao.problemas.length > 0 && (
          <Lista titulo={revisao.aplicada ? "O revisor corrigiu" : "O revisor apontou"} itens={revisao.problemas} testId="studio-revisao" />
        )}

        <div>
          <button type="button" onClick={() => setVerJson((v) => !v)} className="flex items-center gap-1.5 text-sm text-[var(--via-text-muted)] underline-offset-4 hover:underline" aria-expanded={verJson} data-testid="studio-ver-json">
            <ChevronDown className={`h-4 w-4 transition-transform ${verJson ? "rotate-180" : ""}`} strokeWidth={1.5} aria-hidden />
            Ver a receita (JSON)
          </button>
          <div className="via-desdobrar" data-aberto={verJson ? "true" : "false"}>
            <div>
              <div className="mt-3 space-y-2">
                <pre className="max-h-80 overflow-auto rounded-2xl bg-[rgba(10,31,59,0.04)] p-4 text-xs leading-relaxed text-[var(--via-text-body)]" data-testid="studio-json">{json}</pre>
                <div className="flex items-center justify-between">
                  <p className="text-xs text-[var(--via-text-muted)]">Para editar à mão, depois de ativar: Configurações › Integrações › Webhooks.</p>
                  <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => void copiar()}>
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden /> Copiar
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <Button variant="outline" onClick={onVoltar}>Voltar</Button>
          <Button onClick={onContinuar} data-testid="studio-continuar-receita">Continuar</Button>
        </div>
      </div>
    </Painel>
  );
}
