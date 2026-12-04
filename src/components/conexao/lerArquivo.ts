/**
 * O texto do manual que o dono enviou (o PDF ou o arquivo de texto que o
 * suporte do sistema mandou), lido no navegador: nada sobe além do texto.
 * PDF pelo `pdfjs-dist`, com o worker do próprio pacote (servido pelo app,
 * sem CDN).
 */

export const MAX_BYTES_MANUAL = 2 * 1024 * 1024;
/** O texto que segue para a análise: o mesmo teto do arquivo. */
export const MAX_CARACTERES_MANUAL = 2 * 1024 * 1024;
export const TIPOS_DO_MANUAL = [".pdf", "application/pdf", ".txt", ".md", ".json", ".html", ".htm", ".csv", "text/*"];

export class ErroDeLeitura extends Error {}

/** Os bytes ou o texto do arquivo (com FileReader onde o Blob não tem os métodos novos). */
function ler(arquivo: File, como: "texto" | "bytes"): Promise<string | ArrayBuffer> {
  const blob = arquivo as File & { text?: () => Promise<string>; arrayBuffer?: () => Promise<ArrayBuffer> };
  if (como === "texto" && typeof blob.text === "function") return blob.text();
  if (como === "bytes" && typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolver, rejeitar) => {
    const leitor = new FileReader();
    leitor.onload = () => resolver(leitor.result as string | ArrayBuffer);
    leitor.onerror = () => rejeitar(leitor.error);
    if (como === "texto") leitor.readAsText(arquivo);
    else leitor.readAsArrayBuffer(arquivo);
  });
}

const ehPdf = (arquivo: File) => arquivo.type === "application/pdf" || /\.pdf$/i.test(arquivo.name);

async function lerPdf(arquivo: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array((await ler(arquivo, "bytes")) as ArrayBuffer) }).promise;
  const paginas: string[] = [];
  let total = 0;
  for (let n = 1; n <= doc.numPages && total < MAX_CARACTERES_MANUAL; n++) {
    const pagina = await doc.getPage(n);
    const conteudo = await pagina.getTextContent();
    const texto = conteudo.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " ").trim();
    if (texto) {
      paginas.push(texto);
      total += texto.length;
    }
  }
  return paginas.join("\n\n");
}

/** Lê o arquivo. Grande demais, de outro tipo ou sem texto: `ErroDeLeitura`. */
export async function lerTextoDoManual(arquivo: File, lerPdfDe: (f: File) => Promise<string> = lerPdf): Promise<string> {
  if (arquivo.size > MAX_BYTES_MANUAL) throw new ErroDeLeitura("grande");
  let texto: string;
  try {
    texto = ehPdf(arquivo) ? await lerPdfDe(arquivo) : ((await ler(arquivo, "texto")) as string);
  } catch {
    throw new ErroDeLeitura("ilegivel");
  }
  const limpo = texto.split(String.fromCharCode(0)).join("").trim();
  if (limpo.length < 40) throw new ErroDeLeitura("vazio");
  return limpo.slice(0, MAX_CARACTERES_MANUAL);
}
