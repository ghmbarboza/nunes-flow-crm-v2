import type { EventoDeErroDoDitado, EventoDeResultadoDoDitado, Reconhecedor, TrechoDoDitado } from "@/lib/ditado";

/**
 * Um `SpeechRecognition` de mentira para os testes: guarda cada instância e deixa o
 * teste mandar os parciais, o erro e o fim. Como no navegador, `abort()` dispara
 * "aborted" e o fim na hora; `stop()` só pede (o teste chama `terminar()`).
 */
export class ReconhecedorFalso implements Reconhecedor {
  static instancias: ReconhecedorFalso[] = [];

  lang = "";
  continuous = true;
  interimResults = false;
  onresult: ((e: EventoDeResultadoDoDitado) => void) | null = null;
  onerror: ((e: EventoDeErroDoDitado) => void) | null = null;
  onend: (() => void) | null = null;

  iniciado = 0;
  parado = 0;
  abortado = 0;
  terminado = false;

  constructor() {
    ReconhecedorFalso.instancias.push(this);
  }

  start() {
    // O navegador recusa o segundo start na mesma instância.
    if (this.iniciado > 0) throw new Error("InvalidStateError");
    this.iniciado++;
  }

  stop() {
    this.parado++;
  }

  abort() {
    this.abortado++;
    if (this.terminado) return;
    this.onerror?.({ error: "aborted" });
    this.terminar();
  }

  /** Os trechos ouvidos até aqui (cada um com a melhor alternativa na posição 0). */
  falar(...trechos: string[]) {
    const results: TrechoDoDitado[] = trechos.map((t) => ({ length: 1, 0: { transcript: t } }));
    this.onresult?.({ results });
  }

  errar(codigo: string) {
    this.onerror?.({ error: codigo });
  }

  terminar() {
    if (this.terminado) return;
    this.terminado = true;
    this.onend?.();
  }

  static get ultima(): ReconhecedorFalso {
    const r = ReconhecedorFalso.instancias[ReconhecedorFalso.instancias.length - 1];
    if (!r) throw new Error("nenhum reconhecedor criado");
    return r;
  }
}

/**
 * Põe o reconhecedor falso na janela (e o contexto seguro, que o jsdom não traz).
 * Devolve a função que tira tudo.
 */
export function instalarReconhecedorFalso(opcoes: { webkit?: boolean; seguro?: boolean } = {}): () => void {
  ReconhecedorFalso.instancias = [];
  const w = window as unknown as Record<string, unknown>;
  const chave = opcoes.webkit ? "webkitSpeechRecognition" : "SpeechRecognition";
  const seguroAntes = Object.getOwnPropertyDescriptor(window, "isSecureContext");
  w[chave] = ReconhecedorFalso;
  Object.defineProperty(window, "isSecureContext", { value: opcoes.seguro ?? true, configurable: true });
  return () => {
    delete w[chave];
    if (seguroAntes) Object.defineProperty(window, "isSecureContext", seguroAntes);
    else delete w.isSecureContext;
    ReconhecedorFalso.instancias = [];
  };
}
