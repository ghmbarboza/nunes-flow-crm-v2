import { toast } from "sonner";

/**
 * Copia o texto e avisa. O navegador pode negar a área de transferência (permissão,
 * página dentro de quadro): sem o catch, o clique virava erro sem aviso nenhum.
 * O aviso de copiado fica: nada na tela mostra que copiou.
 */
export async function copiarTexto(texto: string, copiado: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(copiado);
  } catch {
    toast.error("Não foi possível copiar. Selecione o texto e copie à mão.");
  }
}
