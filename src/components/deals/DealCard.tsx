import { useId } from "react";
import { Building2, GripVertical, Target, User } from "lucide-react";
import { CLASSE_DE_DESTAQUE } from "@/components/via";
import { contactName, type Deal } from "@/hooks/useDeals";
import { formatCurrency } from "@/lib/format";
import s from "./DealCard.module.css";

interface Props {
  deal: Deal;
  /** Abre o negócio completo na janela grande. */
  onClick: (deal: Deal) => void;
  onDragStart: (deal: Deal) => void;
  onDragEnd: () => void;
  isDragging: boolean;
  /** Salvo agora há pouco: o contorno ciano acende e apaga, para a pessoa ver onde ele ficou. */
  destacado?: boolean;
}

/** Card de deal no Kanban. Arrastável (HTML5 DnD nativo, sem dependência extra). */
export function DealCard({ deal, onClick, onDragStart, onDragEnd, isDragging, destacado = false }: Props) {
  const name = contactName(deal.contact);
  // Num role="button" o leitor de tela lê só o nome (o título); o resto do cartão vira a descrição.
  const idDetalhes = useId();

  return (
    <div
      draggable
      data-testid="deal-card"
      data-deal-id={deal.id}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        // Alguns navegadores só iniciam o drag se houver payload.
        e.dataTransfer.setData("text/plain", deal.id);
        onDragStart(deal);
      }}
      onDragEnd={onDragEnd}
      onClick={() => onClick(deal)}
      // Focável: o foco volta para o cartão quando a janela do negócio fecha.
      tabIndex={0}
      role="button"
      aria-label={deal.title}
      aria-describedby={idDetalhes}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick(deal);
        }
      }}
      // O cartão não tem animação própria: o brilho do kit vai nele sem trocar nada.
      className={`via-card group cursor-pointer space-y-2 p-3 ${s.cartao}${destacado ? ` ${CLASSE_DE_DESTAQUE}` : ""}`}
      style={{ opacity: isDragging ? 0.4 : 1 }}
    >
      {/* O ícone de arrastar fica no fim da linha: no começo, empurrava o título para
          longe do valor. Só aparece onde há mouse (no celular não se arrasta). */}
      <div className="flex items-start gap-1.5">
        <p className="min-w-0 flex-1 text-sm font-medium" style={{ color: "var(--via-text-primary)" }}>
          {deal.title}
        </p>
        <GripVertical
          className="mt-0.5 h-4 w-4 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:hidden"
          strokeWidth={1.5}
          style={{ color: "var(--via-text-muted)" }}
          aria-hidden
          data-testid="deal-card-arrastar"
        />
      </div>

      <div id={idDetalhes} className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold tabular-nums" style={{ color: "var(--via-text-primary)" }}>
            {formatCurrency(deal.value, deal.currency)}
          </p>
          {/* Previsão de fechamento por IA (Parte 3 do Sprint 10B), quando já calculada. */}
          {deal.ai_close_probability !== null && (
            <span
              className="inline-flex items-center gap-1 text-xs font-medium tabular-nums"
              style={{ color: "var(--via-text-muted)" }}
              aria-label={`Probabilidade de fechamento por IA: ${Math.round(Number(deal.ai_close_probability))}%`}
              data-testid="deal-ai-probability"
            >
              <Target className="h-3 w-3" strokeWidth={1.5} aria-hidden />
              {Math.round(Number(deal.ai_close_probability))}%
            </span>
          )}
        </div>

        <div className="space-y-1">
          {name && (
            <p className="flex items-center gap-1.5 text-xs" style={{ color: "var(--via-text-muted)" }}>
              <User className="h-3 w-3" strokeWidth={1.5} />
              <span className="truncate">{name}</span>
            </p>
          )}
          {deal.company?.name && (
            <p className="flex items-center gap-1.5 text-xs" style={{ color: "var(--via-text-muted)" }}>
              <Building2 className="h-3 w-3" strokeWidth={1.5} />
              <span className="truncate">{deal.company.name}</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
