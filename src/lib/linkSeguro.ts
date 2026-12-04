/**
 * Link vindo do banco ou de fora (redirecionamento do formulário, link da
 * reunião) só vira navegação se for http(s) absoluto. Fecha javascript:,
 * data:, endereço relativo e o truque "https://banco.com@golpe.com".
 */
export function linkHttp(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const texto = url.trim();
  if (!/^https?:\/\//i.test(texto)) return null;
  let endereco: URL;
  try {
    endereco = new URL(texto);
  } catch {
    return null;
  }
  if (endereco.protocol !== "http:" && endereco.protocol !== "https:") return null;
  if (endereco.username || endereco.password || !endereco.hostname) return null;
  return endereco.href;
}
