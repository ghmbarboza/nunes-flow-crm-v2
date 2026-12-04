import { toast } from "sonner";
import type { CaptureFieldType } from "@/hooks/useCaptureForms";

/** Os tipos de campo que pedem a lista de opções. */
export const COM_OPCOES: CaptureFieldType[] = ["select", "radio"];

/** "Plano mensal, Plano anual" vira ["Plano mensal", "Plano anual"] (o que é gravado). */
export function separarOpcoes(texto: string): string[] {
  return texto.split(",").map((o) => o.trim()).filter(Boolean);
}

/** Endereço público de um formulário. */
export function enderecoPublico(slug: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/f/${slug}`;
}

/** Os códigos para o site do cliente: o script (ajusta a altura e repassa as UTMs) e o iframe simples. */
export function codigosParaOSite(slug: string): { script: string; iframe: string } {
  const functions = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`;
  return {
    script: `<script src="${functions}/capture-form-embed?form=${slug}" async></script>`,
    iframe: `<iframe src="${enderecoPublico(slug)}?embed=1" style="width:100%;min-height:520px;border:0" title="Formulário" loading="lazy"></iframe>`,
  };
}

/** Copia o texto e avisa: nada na tela mostra que copiou. */
export async function copiar(texto: string, aviso: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(aviso);
  } catch {
    toast.error("Não foi possível copiar. Selecione o texto e copie à mão.");
  }
}
