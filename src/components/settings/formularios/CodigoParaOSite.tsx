import { Copy } from "lucide-react";
import { Botao } from "@/components/via";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import type { CaptureForm } from "@/hooks/useCaptureForms";
import { s } from "../funil/estilos";
import { codigosParaOSite, copiar, enderecoPublico } from "./textos";

/**
 * O código para colar no site (era o "embed"): o script recomendado e o iframe simples,
 * cada um com o seu "Copiar", e o endereço da página.
 */
export function CodigoParaOSite({ form, onClose }: { form: CaptureForm | null; onClose: () => void }) {
  const codigos = form ? codigosParaOSite(form.slug) : null;
  return (
    <Dialog open={!!form} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto" data-testid="form-codigo-dialog">
        <DialogHeader>
          <DialogTitle>Código para o site</DialogTitle>
          <DialogDescription>
            Cole um dos códigos na página do seu site. O primeiro ajusta a altura sozinho e leva a origem da campanha
            (as UTMs da página) para o contato.
          </DialogDescription>
        </DialogHeader>
        {form && codigos && (
          <div className={s.janela}>
            <div className={s.bloco}>
              <div className={s.codigoTopo}>
                <p className={s.legenda} id="codigo-script-titulo">Código com ajuste de altura (recomendado)</p>
                <Botao
                  variante="discreto"
                  tamanho="compacto"
                  icone={<Copy size={18} strokeWidth={1.5} />}
                  onClick={() => copiar(codigos.script, "Código copiado.")}
                  aria-describedby="codigo-script-titulo"
                  data-testid="embed-copy-script"
                >
                  Copiar
                </Botao>
              </div>
              <pre className={s.codigo} data-testid="embed-script">{codigos.script}</pre>
            </div>
            <div className={s.bloco}>
              <div className={s.codigoTopo}>
                <p className={s.legenda} id="codigo-iframe-titulo">Código simples (iframe)</p>
                <Botao
                  variante="discreto"
                  tamanho="compacto"
                  icone={<Copy size={18} strokeWidth={1.5} />}
                  onClick={() => copiar(codigos.iframe, "Código copiado.")}
                  aria-describedby="codigo-iframe-titulo"
                  data-testid="embed-copy-iframe"
                >
                  Copiar
                </Botao>
              </div>
              <pre className={s.codigo} data-testid="embed-iframe">{codigos.iframe}</pre>
            </div>
            <p className={s.dica}>
              Endereço da página: <span className={s.mono}>{enderecoPublico(form.slug)}</span>. Com utm_source,
              utm_medium, utm_campaign, gclid ou fbclid no endereço, eles viram a origem e os campos do contato.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
