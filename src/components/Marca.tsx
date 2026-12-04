import { useState } from "react";
import { ViaDoKit } from "@/components/via/simbolo";

/**
 * A assinatura oficial da Viver de IA (ícone + VIVER DE IA), em public/brand/logo.svg, o
 * arquivo do kit de marca do marketing. Se o arquivo não carregar, fica o VIA do kit
 * (desenhado no código, branco no quadrado navy) com o nome.
 * Usada nas páginas de tela cheia: onboarding, Studio, volta do Zernio.
 */
export function Marca({ className = "h-7 w-auto sm:h-8", testId = "marca" }: { className?: string; testId?: string }) {
  const [semArquivo, setSemArquivo] = useState(false);
  if (!semArquivo) {
    return (
      <img
        src="/brand/logo.svg"
        alt="Viver de IA"
        width={494}
        height={58}
        className={className}
        onError={() => setSemArquivo(true)}
        data-testid={testId}
      />
    );
  }
  return (
    <div className="flex items-center gap-3" data-testid={testId}>
      {/* rounded-xl é 30% dos 40 px: o mesmo quadrado do símbolo. */}
      <span className="flex h-10 w-10 shrink-0 rounded-xl bg-via-navy text-white" aria-hidden>
        <svg viewBox="0 0 100 100" className="h-full w-full" fill="currentColor" focusable="false" data-testid={`${testId}-via`}>
          <ViaDoKit />
        </svg>
      </span>
      <span className="via-wordmark text-[15px] text-[var(--via-text-primary)]">Viver de IA</span>
    </div>
  );
}
