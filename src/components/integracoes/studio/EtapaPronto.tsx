import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Painel } from "@/components/setup/telas/Painel";
import { tituloDoEvento } from "@/hooks/useStudioIntegracao";

const frase = (lista: string[]) => (lista.length <= 1 ? lista[0] ?? "" : `${lista.slice(0, -1).join(", ")} e ${lista[lista.length - 1]}`);

/**
 * Última etapa: ligar. Antes, a integração existe mas está desligada (o teste
 * precisava dela gravada); ativar é o que faz o próximo evento real sair.
 */
export function EtapaPronto({
  ferramenta, eventos, ativa, ativando, onAtivar, onVerEntregas, onOutra,
}: {
  ferramenta: string;
  eventos: string[];
  ativa: boolean;
  ativando: boolean;
  onAtivar: () => void;
  onVerEntregas: () => void;
  onOutra: () => void;
}) {
  const quando = frase(eventos.map((e) => tituloDoEvento(e).toLowerCase()));
  return (
    <Painel testid="studio-pronto">
      <div className="via-painel-capa space-y-1">
        <h2 className="text-[21px] font-medium tracking-[-0.015em]">{ativa ? `Integração com a ${ferramenta} ativa` : "Pronto para ligar"}</h2>
        <p className="text-sm">A partir de agora, cada {quando} vai para a {ferramenta} — com nova tentativa se ela estiver fora do ar, e log de cada entrega.</p>
      </div>
      <div className="space-y-5 p-5 sm:p-6">
        {ativa ? (
          <div className="flex items-start gap-3" data-testid="studio-ativa">
            <span className="via-check-pop flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-via-navy text-white" aria-hidden>
              <CheckCircle2 className="h-5 w-5" strokeWidth={1.5} />
            </span>
            <div className="space-y-1 text-sm text-[var(--via-text-body)]">
              <p>O próximo evento real já sai. Cada entrega aparece em Configurações › Integrações › Webhooks, com o passo a passo; de lá também dá para reenviar, desligar ou editar a receita.</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-[var(--via-text-body)]">O teste passou. Ativar liga a integração para os eventos reais — dá para desligar a qualquer momento em Webhooks.</p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {ativa ? (
            <>
              <Button variant="outline" onClick={onOutra} data-testid="studio-outra">Conectar outra ferramenta</Button>
              <Button onClick={onVerEntregas} data-testid="studio-ver-entregas">Ver em Webhooks</Button>
            </>
          ) : (
            <>
              <span />
              <Button onClick={onAtivar} disabled={ativando} data-testid="studio-ativar">
                {ativando ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden /> : "Ativar integração"}
              </Button>
            </>
          )}
        </div>
      </div>
    </Painel>
  );
}
