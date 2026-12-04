import { toast } from "sonner";

/**
 * Copia para a área de transferência e avisa. O aviso de sucesso fica: nada na tela mostra
 * que copiou. Quando o navegador nega (sem permissão, página fora de https), o erro diz
 * o que fazer, e a pessoa ainda tem o texto na tela para copiar à mão.
 */
export async function copiarTexto(texto: string, aviso: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("sem área de transferência");
    await navigator.clipboard.writeText(texto);
    toast.success(aviso);
    return true;
  } catch {
    toast.error("O navegador não deixou copiar. Selecione o texto e copie à mão.");
    return false;
  }
}
