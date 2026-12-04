import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Painel } from "@/components/setup/telas/Painel";
import { EVENTOS_STUDIO } from "@/hooks/useStudioIntegracao";

const MAX_OBJETIVO = 1500;

/**
 * Primeira etapa: qual ferramenta, o que deve acontecer nela e quando.
 * Linguagem de cliente — "negócio ganho", não "deal.won"; o nome técnico do
 * evento vai só na receita.
 */
export function EtapaFerramenta({
  ferramenta, objetivo, eventos, onMudar, onContinuar,
}: {
  ferramenta: string;
  objetivo: string;
  eventos: string[];
  onMudar: (campos: { ferramenta?: string; objetivo?: string; eventos?: string[] }) => void;
  onContinuar: () => void;
}) {
  const alternarEvento = (id: string) => {
    onMudar({ eventos: eventos.includes(id) ? eventos.filter((e) => e !== id) : [...eventos, id] });
  };
  const pronto = ferramenta.trim().length > 0 && objetivo.trim().length >= 10 && eventos.length > 0;

  return (
    <Painel testid="studio-ferramenta">
      <div className="via-painel-capa space-y-1">
        <h2 className="text-[21px] font-medium tracking-[-0.015em]">Qual ferramenta vamos conectar?</h2>
        <p className="text-sm">O agente lê a documentação da API dela e escreve a integração. Você só confere, cola a chave e testa.</p>
      </div>
      <div className="space-y-5 p-5 sm:p-6">
        <div className="space-y-1.5">
          <Label htmlFor="studio-ferramenta-nome">Ferramenta</Label>
          <Input
            id="studio-ferramenta-nome"
            value={ferramenta}
            maxLength={80}
            placeholder="Tiny ERP, Bling, Omie, o sistema da sua empresa…"
            onChange={(e) => onMudar({ ferramenta: e.target.value })}
            data-testid="studio-ferramenta-nome"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="studio-objetivo">O que deve acontecer nela</Label>
          <Textarea
            id="studio-objetivo"
            rows={3}
            value={objetivo}
            maxLength={MAX_OBJETIVO}
            placeholder="Quando um negócio for ganho, cadastrar o cliente (se ainda não existir) e emitir o pedido com o valor do negócio."
            onChange={(e) => onMudar({ objetivo: e.target.value })}
            data-testid="studio-objetivo"
          />
          <p className="text-xs text-[var(--via-text-muted)]">
            Diga em palavras suas. Regras de negócio que a documentação não decide — lista de preço, o que vai em observações — entram aqui.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label>Quando</Label>
          <div role="group" aria-label="Eventos do CRM que disparam" className="space-y-0.5">
            {EVENTOS_STUDIO.map((ev) => {
              const marcado = eventos.includes(ev.id);
              return (
                <button
                  key={ev.id}
                  type="button"
                  role="checkbox"
                  aria-checked={marcado}
                  onClick={() => alternarEvento(ev.id)}
                  className="via-opcao"
                  data-testid={`studio-evento-${ev.id}`}
                >
                  <span className="via-opcao-marca via-opcao-caixa flex items-center justify-center" data-marcada={marcado ? "true" : "false"} aria-hidden>
                    {marcado && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-[var(--via-text-primary)]">{ev.titulo}</span>
                    <span className="block text-sm text-[var(--via-text-muted)]">{ev.descricao}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex justify-end">
          <Button onClick={onContinuar} disabled={!pronto} data-testid="studio-continuar-ferramenta">Continuar</Button>
        </div>
      </div>
    </Painel>
  );
}
