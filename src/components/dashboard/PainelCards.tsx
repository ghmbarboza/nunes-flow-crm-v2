import type { ReactNode } from "react";
import { Info, type LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import estilos from "./Painel.module.css";

/**
 * Um número com rótulo (KPI), sem caixa própria: dentro de um cartão, caixa
 * dentro de caixa vira o "quadrado chapado". Opcionalmente, ícone e detalhe.
 */
export function KPI({
  label, value, icon: Icon, accent, detalhe,
}: {
  label: string;
  value: string;
  icon?: LucideIcon;
  accent?: string;
  /** Linha pequena abaixo do valor (ex.: "3 negócios ganhos"). */
  detalhe?: string;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs" style={{ color: "var(--via-text-muted)" }}>{label}</p>
        <p className="truncate text-[22px] font-semibold leading-7 tracking-tight" style={{ color: "var(--via-text-primary)" }}>
          {value}
        </p>
        {detalhe && <p className="text-xs" style={{ color: "var(--via-text-muted)" }}>{detalhe}</p>}
      </div>
      {Icon && (
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
          style={{ background: "var(--via-surface)", color: accent ?? "var(--via-text-muted)" }}
        >
          <Icon className="h-5 w-5" strokeWidth={1.5} />
        </span>
      )}
    </div>
  );
}

/**
 * Card com título. h-full + flex-col: numa linha do grid, os cards ficam com a
 * mesma altura e o conteúdo ocupa o espaço, em vez de cada um parar onde acaba.
 */
export function ChartCard({
  title, info, acao, children,
}: {
  title: string;
  /** Como o número é contado: fica na dica do (i), não num parágrafo dentro do cartão. */
  info?: string;
  /** Um link curto à direita do título (ex.: "Abrir conversas"). */
  acao?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={estilos.cartao}>
      <div className={estilos.cartaoTopo}>
        {/* O (i) fica fora do h2: o nome do título continua sendo só o título. */}
        <div className={estilos.cartaoTitulos}>
          <h2 className={estilos.cartaoTitulo}>{title}</h2>
          {info ? <InfoDica texto={info} sobre={title} /> : null}
        </div>
        {acao}
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
    </section>
  );
}

/**
 * O (i) com a explicação de como o número é contado. Abre no clique e no toque (no
 * celular não há hover), fecha no Esc e no clique fora. `sobre` diz de qual número é,
 * para o leitor de tela distinguir um (i) do outro.
 */
export function InfoDica({ texto, sobre }: { texto: string; sobre: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={estilos.info} aria-label={`Como é contado: ${sobre}`}>
          <Info size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 rounded-xl border-[color:var(--via-linha)] p-3 text-[13px] leading-5 text-[color:var(--via-tinta-2)] shadow-[var(--via-sombra-flutuante)]"
      >
        {texto}
      </PopoverContent>
    </Popover>
  );
}

/** Linha de estatística simples (rótulo à esquerda, número à direita). */
export function StatRow({ label, value, icon: Icon }: { label: string; value: number; icon?: LucideIcon }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <span className="flex items-center gap-2 text-sm" style={{ color: "var(--via-tinta-2)" }}>
        {Icon ? <Icon className="h-4 w-4" strokeWidth={1.5} style={{ color: "var(--via-tinta-3)" }} /> : null}
        {label}
      </span>
      <span className="text-sm font-semibold tabular-nums" style={{ color: "var(--via-text-primary)" }}>
        {value.toLocaleString("pt-BR")}
      </span>
    </div>
  );
}

/** Texto de "sem dados" dentro de um card. */
export function SemDados({ children }: { children: ReactNode }) {
  return (
    <p className="py-8 text-center text-sm" style={{ color: "var(--via-text-muted)" }}>{children}</p>
  );
}
