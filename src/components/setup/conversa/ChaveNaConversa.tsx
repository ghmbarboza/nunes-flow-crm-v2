import { useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Dialog, DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { Botao } from "@/components/via";
import { ChaveDaIA, type EstadoDaChave } from "@/components/setup/telas/ChaveDaIA";
import type { FimDoPedidoDeChave } from "./servicos";

export interface PropsChaveNaConversa {
  aberta: boolean;
  /** "guardada": a chave ficou guardada · "depois": saiu sem guardar. */
  onFechar: (r: FimDoPedidoDeChave) => void;
}

/**
 * A chave da Anthropic no meio da conversa, quando a IA falha ao escrever a
 * atendente e a empresa não tem a chave. A conversa é texto puro (nada
 * clicável nos balões); a chave é a exceção combinada, e por isso vem num
 * diálogo com formulário, fora deles: o cartão `ChaveDaIA`.
 *
 * Enquanto a chave é conferida, nada fecha o diálogo (sair levaria o pedido
 * embora sem resultado). Com o resultado na tela, sair por Esc ou por fora vale
 * como guardada; sem ele, como "depois".
 *
 * Sem o X do `DialogContent`: as saídas são o "Fazer depois" e o "Continuar"
 * do cartão, com nome em português.
 */
export function ChaveNaConversa({ aberta, onFechar }: PropsChaveNaConversa) {
  const [estado, setEstado] = useState<EstadoDaChave>("pedindo");

  // Cada pedido começa do campo vazio (o cartão remonta quando o diálogo abre).
  useEffect(() => {
    if (aberta) setEstado("pedindo");
  }, [aberta]);

  const conferindo = estado === "conferindo";
  const segurar = (e: Event) => {
    if (conferindo) e.preventDefault();
  };

  return (
    <Dialog
      open={aberta}
      onOpenChange={(abrir) => {
        if (abrir || conferindo) return;
        onFechar(estado === "resultado" ? "guardada" : "depois");
      }}
    >
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          data-identidade="via"
          data-testid="conversa-chave"
          data-estado={estado}
          onEscapeKeyDown={segurar}
          onInteractOutside={segurar}
          className="fixed left-1/2 top-1/2 z-50 grid max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[760px] -translate-x-1/2 -translate-y-1/2 gap-[var(--via-esp-5)] overflow-y-auto rounded-[var(--via-r-painel)] bg-[var(--via-branco)] p-[var(--via-esp-6)] text-[var(--via-tinta)] shadow-[var(--via-sombra-card)] focus:outline-none"
        >
          <div className="grid gap-[var(--via-esp-2)]">
            <DialogTitle className="text-[length:var(--via-fs-h3)] font-semibold">Ligue a IA da sua atendente</DialogTitle>
            <DialogDescription className="text-[length:var(--via-fs-corpo)] text-[var(--via-tinta-2)]">
              Com a sua chave da Anthropic, eu entendo melhor o seu negócio e a atendente responde com o Claude. Você paga só o que usar, direto à Anthropic.
            </DialogDescription>
          </div>

          <ChaveDaIA onContinuar={() => onFechar("guardada")} onEstado={setEstado} />

          {/* No resultado, o "Continuar" do cartão é a saída; em "Trocar a chave", este volta. */}
          {estado !== "resultado" && (
            <div>
              <Botao variante="discreto" disabled={conferindo} onClick={() => onFechar("depois")} data-testid="conversa-chave-depois">
                Fazer depois
              </Botao>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
