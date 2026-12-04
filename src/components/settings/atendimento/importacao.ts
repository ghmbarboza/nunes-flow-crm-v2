// As frases da importação das respostas rápidas por planilha. Ficam fora do componente
// para o teste conferir o texto sem montar a tela.

/** A frase de quantas respostas a planilha trouxe (e quantas linhas ficaram de fora). */
export function fraseDaImportacao(importadas: number, ignoradas: number): string {
  const trazidas = importadas === 1 ? "1 resposta importada." : `${importadas} respostas importadas.`;
  if (!ignoradas) return trazidas;
  const fora = ignoradas === 1 ? "1 linha incompleta ficou de fora." : `${ignoradas} linhas incompletas ficaram de fora.`;
  return `${trazidas} ${fora}`;
}

/** As colunas da planilha são as de sempre (o formato não muda); a frase diz o que cada uma é. */
export const FRASE_DAS_COLUNAS =
  'A planilha precisa das colunas "shortcut" (atalho), "title" (título) e "message" (mensagem). A coluna "category" (categoria) é opcional.';
