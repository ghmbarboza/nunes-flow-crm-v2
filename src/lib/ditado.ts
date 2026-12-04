/**
 * Responder falando: o ditado do próprio navegador (Web Speech API), em pt-BR. Não passa
 * pelo nosso servidor nem precisa de chave (docs/spec-ditado-por-voz.md). O Chrome manda
 * o áudio ao Google e o Safari à Apple: é o serviço de ditado do navegador.
 */
export const TEXTOS_DO_DITADO = Object.freeze({
  ditar: "Ditar",
  semPermissao: "Permita o microfone no navegador para ditar.",
  erro: "Não consegui ouvir. Tente de novo.",
  limite: "O texto chegou ao limite.",
});

export const IDIOMA_DO_DITADO = "pt-BR";

/** Uma alternativa de um trecho reconhecido (o navegador manda a melhor na posição 0). */
export interface AlternativaDoDitado {
  readonly transcript: string;
}

/** Um trecho reconhecido; `isFinal` existe, mas o hook não depende dele. */
export interface TrechoDoDitado {
  readonly length: number;
  readonly isFinal?: boolean;
  readonly [i: number]: AlternativaDoDitado;
}

export interface EventoDeResultadoDoDitado {
  readonly results: ArrayLike<TrechoDoDitado>;
}

export interface EventoDeErroDoDitado {
  readonly error: string;
}

/**
 * O que o hook usa do `SpeechRecognition`. O TypeScript do projeto não traz os tipos
 * da Web Speech API: a forma fica escrita aqui (e o reconhecedor falso dos testes segue ela).
 */
export interface Reconhecedor {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: EventoDeResultadoDoDitado) => void) | null;
  onerror: ((e: EventoDeErroDoDitado) => void) | null;
  onend: (() => void) | null;
}

export type ClasseDoReconhecedor = new () => Reconhecedor;

type JanelaComDitado = Window & {
  SpeechRecognition?: ClasseDoReconhecedor;
  webkitSpeechRecognition?: ClasseDoReconhecedor;
};

interface PoliticaDePermissoes {
  allowsFeature(recurso: string): boolean;
}

/**
 * A página pode usar o microfone? Num iframe sem `allow="microphone"` (a prévia do
 * Lovable), não. Quando o navegador não informa, vale o sim: o pedido de permissão decide.
 */
function microfoneLiberadoNaPagina(d: Document | undefined): boolean {
  if (!d) return true;
  const comPolitica = d as Document & { permissionsPolicy?: PoliticaDePermissoes; featurePolicy?: PoliticaDePermissoes };
  const politica = comPolitica.permissionsPolicy ?? comPolitica.featurePolicy;
  if (!politica || typeof politica.allowsFeature !== "function") return true;
  try {
    return politica.allowsFeature("microphone");
  } catch {
    return true;
  }
}

/**
 * A classe do reconhecedor do navegador, ou null quando o ditado não funcionaria ali:
 * sem a API (Firefox), fora de contexto seguro (http) ou com o microfone bloqueado na página.
 */
export function reconhecedorDoNavegador(
  w: Window | undefined = typeof window === "undefined" ? undefined : window,
): ClasseDoReconhecedor | null {
  if (!w) return null;
  const j = w as JanelaComDitado;
  const Classe = j.SpeechRecognition ?? j.webkitSpeechRecognition;
  if (typeof Classe !== "function") return null;
  if (!w.isSecureContext) return null;
  if (!microfoneLiberadoNaPagina(w.document)) return null;
  return Classe;
}

/**
 * O texto do campo com o que foi falado depois. Um espaço entre os dois, nunca
 * espaço duplo; depois de uma quebra de linha, sem espaço; base vazia devolve só o falado.
 * Falado que começa com pontuação ("," ou "?") cola na base, sem espaço.
 */
export function juntarTexto(base: string, falado: string): string {
  // O falado não traz quebra de linha que valha: espaços em excesso viram um só.
  const f = falado.replace(/\s+/g, " ").trim();
  if (!f) return base;
  const b = base.replace(/[ \t]+$/, "");
  if (!b) return f;
  if (b.endsWith("\n") || /^[,.;:!?]/.test(f)) return b + f;
  return `${b} ${f}`;
}

/** Para comparar trechos: sem diferença de maiúscula nem de espaço. */
function normalizado(t: string): string {
  return t.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Tudo o que foi falado até aqui: a melhor alternativa de cada trecho, emendadas.
 * O Chrome no Android e o Safari repetem o já dito no trecho seguinte ("bom", "bom dia"):
 * o trecho que começa com o somado o substitui, e o que o somado já traz no fim é pulado.
 * A comparação é por palavra inteira ("bom" não casa com "bomba").
 */
export function textoDosResultados(results: ArrayLike<TrechoDoDitado>): string {
  let texto = "";
  for (let i = 0; i < results.length; i++) {
    const trecho = results[i];
    const alternativa = trecho && trecho.length > 0 ? trecho[0] : undefined;
    const t = alternativa?.transcript ?? "";
    const nt = normalizado(t);
    if (!nt) continue;
    const ns = normalizado(texto);
    if (ns && (nt === ns || nt.startsWith(`${ns} `))) texto = juntarTexto("", t);
    else if (ns && ns.endsWith(` ${nt}`)) continue;
    else texto = juntarTexto(texto, t);
  }
  return texto;
}

/**
 * O texto cortado em `max` caracteres sem partir palavra: no último espaço antes do
 * limite, ou no limite quando não há espaço. O corte nunca entra em `minimo` (a base
 * que já estava no campo).
 */
export function cortarNoLimite(texto: string, max: number, minimo = 0): string {
  if (texto.length <= max) return texto;
  const espaco = texto.lastIndexOf(" ", max);
  const fim = espaco > 0 && espaco >= minimo ? espaco : max;
  return texto.slice(0, fim).replace(/[ \t]+$/, "");
}

/** O aviso para o erro do reconhecedor; silêncio ("no-speech") e parada ("aborted") não avisam. */
export function avisoDoErro(codigo: string): string | null {
  switch (codigo) {
    case "not-allowed":
      return TEXTOS_DO_DITADO.semPermissao;
    case "service-not-allowed":
    case "audio-capture":
    case "network":
    case "language-not-supported":
      return TEXTOS_DO_DITADO.erro;
    default:
      // "no-speech", "aborted" e o que vier de novo: só para, sem aviso.
      return null;
  }
}
