import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Painel } from "@/components/setup/telas/Painel";
import type { SegredoStudio } from "@/hooks/useStudioIntegracao";
import { useSalvarSegredoReceita } from "@/hooks/useWebhooks";
import { dicaDoSegredo } from "./estado";

/** Um segredo: o nome que a receita cita, onde a pessoa pega o valor e o campo para colar. */
function CampoSegredo({ segredo, salvo, onSalvo }: { segredo: SegredoStudio; salvo: boolean; onSalvo: (servico: string) => void }) {
  const [valor, setValor] = useState("");
  const salvar = useSalvarSegredoReceita();
  const guardar = async () => {
    try {
      await salvar.mutateAsync({ servico: segredo.servico, valor });
      setValor("");
      onSalvo(segredo.servico);
      toast.success(`Segredo "${segredo.servico}" guardado no cofre.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível guardar o segredo.");
    }
  };
  return (
    <div className="space-y-2 rounded-2xl bg-[rgba(10,31,59,0.04)] p-4" data-testid={`studio-segredo-${segredo.servico}`}>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`studio-segredo-${segredo.servico}`} className="text-[15px] font-medium text-[var(--via-text-primary)]">
          {segredo.servico}
          <span className="ml-2 text-xs font-normal text-[var(--via-text-muted)]">{segredo.tipo}</span>
        </Label>
        {salvo && (
          <span className="flex items-center gap-1 text-xs text-[var(--via-success)]" data-testid={`studio-segredo-${segredo.servico}-ok`}>
            <Check className="via-check-pop h-3.5 w-3.5" strokeWidth={2.5} aria-hidden /> guardado
          </span>
        )}
      </div>
      <p className="text-sm text-[var(--via-text-body)]">{segredo.o_que_colar || dicaDoSegredo(segredo.tipo)}</p>
      <div className="flex gap-2">
        <Input
          id={`studio-segredo-${segredo.servico}`}
          type="password"
          autoComplete="off"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          placeholder={salvo ? "Guardado. Cole de novo só para trocar." : "Cole aqui"}
          data-testid={`studio-segredo-${segredo.servico}-valor`}
        />
        <Button type="button" variant={salvo ? "outline" : "default"} onClick={() => void guardar()} disabled={!valor.trim() || salvar.isPending} data-testid={`studio-segredo-${segredo.servico}-salvar`}>
          {salvar.isPending ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden /> : salvo ? "Trocar" : "Guardar"}
        </Button>
      </div>
    </div>
  );
}

/**
 * Quarta etapa: os segredos que a receita cita, guardados no cofre da
 * organização. O valor nunca entra na receita nem volta para a tela.
 */
export function EtapaSegredos({
  ferramenta, segredos, salvos, onSalvo, onVoltar, onContinuar,
}: {
  ferramenta: string;
  segredos: SegredoStudio[];
  salvos: string[];
  onSalvo: (servico: string) => void;
  onVoltar: () => void;
  onContinuar: () => void;
}) {
  const faltam = segredos.filter((s) => !salvos.includes(s.servico));
  return (
    <Painel testid="studio-segredos">
      <div className="via-painel-capa space-y-1">
        <h2 className="text-[21px] font-medium tracking-[-0.015em]">O que a {ferramenta} precisa para te reconhecer</h2>
        <p className="text-sm">A credencial fica guardada no cofre da sua empresa. A receita só cita o nome; o valor nunca aparece em tela nem em log.</p>
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        {segredos.map((s) => (
          <CampoSegredo key={s.servico} segredo={s} salvo={salvos.includes(s.servico)} onSalvo={onSalvo} />
        ))}
        <div className="flex items-center justify-between">
          <Button variant="outline" onClick={onVoltar}>Voltar</Button>
          <Button onClick={onContinuar} disabled={faltam.length > 0} data-testid="studio-continuar-segredos">
            {faltam.length > 0 ? `Falta guardar ${faltam.length === 1 ? "1 segredo" : `${faltam.length} segredos`}` : "Continuar"}
          </Button>
        </div>
      </div>
    </Painel>
  );
}
