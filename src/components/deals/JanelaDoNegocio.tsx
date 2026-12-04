import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import { NegocioCompleto } from "@/components/deals/NegocioCompleto";

/**
 * Logo depois de abrir, o clique fora não fecha: no clique duplo do cartão, o segundo
 * clique cai no fundo escurecido e fecharia a janela que o primeiro acabou de abrir.
 */
export const ESPERA_DO_CLIQUE_FORA_MS = 500;

/** O negócio completo numa janela grande, presa à direita da tela de Negócios. */
export function JanelaDoNegocio({ id, aoFechar }: { id: string | null; aoFechar: () => void }) {
  const abertaEm = useRef(0);
  useEffect(() => {
    if (id) abertaEm.current = Date.now();
  }, [id]);

  // Quem tinha o foco antes de abrir (o cartão ou a linha). Sem DialogTrigger, o Radix
  // não sabe para onde devolver o foco; o layout effect roda antes de ele mover o foco.
  const aberta = id !== null;
  const origem = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (aberta) origem.current = document.activeElement as HTMLElement | null;
  }, [aberta]);

  if (!id) return null;

  return (
    <DialogPrimitive.Root open onOpenChange={(aberta) => !aberta && aoFechar()}>
      <DialogPortal>
        <DialogOverlay data-testid="janela-negocio-fundo" />
        <DialogPrimitive.Content
          // O nome vem do título do negócio (NegocioCompleto); não há descrição.
          aria-describedby={undefined}
          data-testid="janela-negocio"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const alvo = origem.current;
            origem.current = null;
            if (alvo?.isConnected) alvo.focus();
          }}
          onPointerDownOutside={(e) => {
            if (Date.now() - abertaEm.current < ESPERA_DO_CLIQUE_FORA_MS) {
              e.preventDefault();
              return;
            }
            // Clicar num aviso (toast) não é sair do negócio.
            const alvo = e.target as Element | null;
            if (alvo?.closest?.("[data-sonner-toaster]")) e.preventDefault();
          }}
          className={[
            // Abaixo de 768 px, tela cheia, sem margem e sem canto.
            "fixed inset-0 z-50 flex flex-col shadow-lg focus:outline-none",
            // A partir de 768 px, presa à direita com 16 px de margem e o raio dos cartões.
            "md:inset-y-4 md:left-auto md:right-4 md:w-[min(70vw,1400px)] md:min-w-[720px] md:rounded-[var(--via-radius-lg)]",
            "data-[state=open]:animate-in data-[state=open]:fade-in-0 md:data-[state=open]:slide-in-from-right-8",
          ].join(" ")}
          style={{ background: "var(--via-bg)" }}
        >
          {/* 8 px abaixo do X: sem o respiro, ele encosta no "···" do topo do negócio. */}
          <div className="flex shrink-0 justify-end px-3 pb-2 pt-3" data-testid="janela-negocio-fechar">
            <DialogPrimitive.Close
              aria-label="Fechar"
              className="rounded-md p-2 opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-5 w-5" strokeWidth={1.5} style={{ color: "var(--via-text-primary)" }} />
            </DialogPrimitive.Close>
          </div>
          {/* A janela rola por dentro; a página de trás fica parada. Acima da área que rola
              ficam a margem da janela (16 em cima e 16 embaixo) e a fila do X (56): a
              coluna de dados presa no alto cabe no que sobra. */}
          <div
            className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 md:px-8 md:pb-8"
            style={{ "--negocio-topo": "88px" } as CSSProperties}
            data-testid="janela-negocio-rolagem"
          >
            <NegocioCompleto id={id} naJanela />
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </DialogPrimitive.Root>
  );
}
