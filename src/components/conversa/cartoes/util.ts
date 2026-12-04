/** Funções puras dos cartões (fora dos componentes, para o fast refresh). */

/** A inicial do nome no lugar do logo (logo de marca só com o arquivo oficial). */
export function inicialDe(nome: string): string {
  const letra = nome.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? "?";
  return letra.toLocaleUpperCase("pt-BR");
}

/** "340 KB", "1,8 MB". */
export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

/** O arquivo é de um dos tipos aceitos? Aceita extensão (".pdf") e tipo ("application/pdf", "text/*"). */
export function tipoAceito(arquivo: File, aceita: string[]): boolean {
  if (!aceita.length) return true;
  const nome = arquivo.name.toLowerCase();
  const tipo = (arquivo.type || "").toLowerCase();
  return aceita.some((a) => {
    const x = a.trim().toLowerCase();
    if (x.startsWith(".")) return nome.endsWith(x);
    if (x.endsWith("/*")) return tipo.startsWith(x.slice(0, -1));
    return tipo === x;
  });
}

/** A frase fixa do fim do cartão: nada é gravado no sistema dele sem a marca dele. */
export const fraseDeGarantia = (sistema: string) => `Nada muda no seu ${sistema} sem você marcar aqui. Dá para mudar isso depois.`;

/** Embaixo do botão do cartão de ganhos, quando nada está marcado (o botão fica desligado). */
export const FRASE_NADA_MARCADO = "Marque pelo menos uma área ou ação.";

/** A linha da conferência sem número: "Encontrei os seus clientes." (sem inventar quantos). */
export function fraseSemNumero(rotulo: string): string {
  const coisa = rotulo.trim().toLocaleLowerCase("pt-BR").replace(/^(os |as )?(seus|suas) /, "");
  return `Encontrei os seus ${coisa}.`;
}

/** O arquivo não serve (tipo ou tamanho): o remédio é sempre o mesmo. */
export function fraseDeArquivoRecusado(maxBytes?: number, tamanho?: number): string {
  const porque = tamanho !== undefined ? `, porque ele tem ${tamanhoLegivel(tamanho)}` : "";
  const limite = maxBytes ? ` de até ${tamanhoLegivel(maxBytes)}` : "";
  return `Não deu para usar esse arquivo${porque}. Envie um PDF ou um arquivo de texto${limite}.`;
}

/** Quanto tempo o botão fica em "Copiada" antes de voltar. */
export const TEMPO_COPIADA_MS = 2500;

/** Os rótulos do passo a passo por partes (as peças da conversa não importam textos de `conexao/`). */
export const ROTULOS_DO_GUIA = {
  pronto: "Pronto",
  naoAchei: "Não achei",
  video: "Ver em vídeo",
  copiar: "Copiar",
  copiado: "Copiado.",
  tudoPronto: "Tudo pronto",
  parte: (n: number, total: number) => `Parte ${n} de ${total}`,
} as const;

/** O botão que abre o lado técnico recolhido (cartão de erro, linha de ajuda do campo). */
export const ROTULO_VER_DETALHES = "Ver detalhes";
