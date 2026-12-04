import { useCallback, useMemo, useRef, useState } from "react";
import { documentoDoEmail } from "@/lib/emailHtml";
import { cn } from "@/lib/utils";

/**
 * Sem allow-scripts: nada do e-mail roda. allow-same-origin só serve para a
 * tela medir a altura do conteúdo; sem script dentro, não dá acesso ao app.
 * allow-popups deixa os links abrirem em outra aba, fora do isolamento.
 */
export const SANDBOX_DO_EMAIL = "allow-same-origin allow-popups allow-popups-to-escape-sandbox";

export const ALTURA_MINIMA = 80;
export const ALTURA_MAXIMA = 2000;

interface Props {
  html: string;
  titulo?: string;
  className?: string;
}

const limitar = (px: number) => Math.min(ALTURA_MAXIMA, Math.max(ALTURA_MINIMA, Math.ceil(px || 0)));

/** Lê pelo getter do protótipo: o conteúdo do e-mail não consegue trocar o que é lido (DOM clobbering). */
function getter<T>(proto: object, nome: string, alvo: unknown): T | undefined {
  return Object.getOwnPropertyDescriptor(proto, nome)?.get?.call(alvo) as T | undefined;
}

function alturaDoDocumento(doc: Document): number {
  const raiz =
    getter<Element | null>(Document.prototype, "scrollingElement", doc) ??
    getter<Element | null>(Document.prototype, "documentElement", doc);
  if (!raiz) return 0;
  return getter<number>(Element.prototype, "scrollHeight", raiz) ?? 0;
}

/** Mostra o HTML de um e-mail num quadro isolado, com fundo branco (o e-mail traz as cores dele). */
export function EmailHtmlFrame({ html, titulo = "Conteúdo do e-mail", className }: Props) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const [altura, setAltura] = useState(ALTURA_MINIMA);
  const documento = useMemo(() => documentoDoEmail(html), [html]);

  const medir = useCallback(() => {
    const doc = quadro.current?.contentDocument;
    if (!doc) return;
    try {
      setAltura(limitar(alturaDoDocumento(doc)));
    } catch {
      setAltura(ALTURA_MINIMA);
    }
  }, []);

  // A imagem que chega depois muda a altura; mede de novo quando cada uma termina.
  const aoCarregar = useCallback(() => {
    medir();
    const doc = quadro.current?.contentDocument;
    if (!doc) return;
    try {
      const imagens = Document.prototype.querySelectorAll.call(doc, "img") as NodeListOf<HTMLImageElement>;
      Array.prototype.forEach.call(imagens, (img: HTMLImageElement) => {
        if (img.complete) return;
        img.addEventListener("load", medir, { once: true });
        img.addEventListener("error", medir, { once: true });
      });
    } catch {
      // Sem como achar as imagens, fica a altura medida agora.
    }
  }, [medir]);

  return (
    <iframe
      ref={quadro}
      title={titulo}
      sandbox={SANDBOX_DO_EMAIL}
      srcDoc={documento}
      referrerPolicy="no-referrer"
      onLoad={aoCarregar}
      className={cn("block w-full rounded-md border-0 bg-white", className)}
      style={{ height: altura }}
    />
  );
}
