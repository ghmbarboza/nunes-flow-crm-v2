/**
 * Limites dos arquivos, iguais aos das pastas (buckets) no banco
 * (migration 20261120180000_seguranca_do_banco). A tela confere antes de
 * enviar, para a pessoa ver a frase certa em vez do erro cru do servidor.
 */

export const LIMITE_FOTO_DE_PERFIL = 5 * 1024 * 1024; // 5242880
export const TIPOS_FOTO_DE_PERFIL = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const LIMITE_ANEXO_DO_WHATSAPP = 100 * 1024 * 1024; // 104857600
export const LIMITE_GRAVACAO_DE_VOZ = 50 * 1024 * 1024; // 52428800

export const MSG_FOTO_INVALIDA = "A foto precisa ser PNG, JPG, WebP ou GIF, de até 5 MB.";
export const MSG_ANEXO_GRANDE = "O arquivo passa de 100 MB, o limite do WhatsApp.";
export const MSG_ARQUIVO_GRANDE_DEMAIS = "O arquivo é grande demais para enviar.";

type Arquivo = Pick<File, "size" | "type">;

/** Frase do erro, ou null quando a foto pode subir. */
export function conferirFotoDePerfil(file: Arquivo): string | null {
  const tipoOk = (TIPOS_FOTO_DE_PERFIL as readonly string[]).includes(file.type);
  if (!tipoOk || file.size > LIMITE_FOTO_DE_PERFIL) return MSG_FOTO_INVALIDA;
  return null;
}

/** Frase do erro, ou null quando o anexo pode subir. Qualquer tipo vale. */
export function conferirAnexoDoWhatsapp(file: Arquivo): string | null {
  return file.size > LIMITE_ANEXO_DO_WHATSAPP ? MSG_ANEXO_GRANDE : null;
}

/**
 * O Storage recusou por tamanho? O limite global do projeto pode ser menor que
 * o da pasta, e aí o arquivo passa na conferência da tela e cai no envio. O
 * Storage responde 413, ou 400 com statusCode "413", ou só a frase em inglês.
 */
export function arquivoGrandeDemais(erro: unknown): boolean {
  if (!erro || typeof erro !== "object") return false;
  const e = erro as { status?: unknown; statusCode?: unknown; message?: unknown };
  if (e.status === 413 || String(e.statusCode ?? "") === "413") return true;
  return typeof e.message === "string" && /maximum allowed size|payload too large|entity too large/i.test(e.message);
}
