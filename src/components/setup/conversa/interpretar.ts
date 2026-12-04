/**
 * Entende o que a pessoa DIGITOU como uma das opções da pergunta.
 *
 * Na conversa ninguém clica em opção: a plataforma pergunta ("vocês vendem para
 * empresas ou para pessoas?"), a pessoa responde do jeito dela ("pessoas",
 * "pra pessoa física", "os dois", "2") e aqui a resposta vira o valor que o
 * banco conhece ("b2c"). Sem IA: é só português, sinônimos e um pouco de
 * tolerância: rápido, previsível e testável.
 *
 * Quando nada bate (ou duas opções batem igual), devolve null e a conversa
 * pergunta de novo listando as opções. Nunca escolhe por conta própria.
 */

export interface Opcao {
  valor: string;
  rotulo: string;
  /** Nome curto da opção quando o rótulo é uma frase de exemplo (o tom). */
  descricao?: string;
  /** Jeitos de dizer esta opção, além do rótulo: sinônimos, gírias, siglas. */
  palavras?: string[];
}

/** Minúsculas, sem acento, sem pontuação, espaços únicos. */
export function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s/+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const contemFrase = (texto: string, frase: string) => frase.length > 0 && ` ${texto} `.includes(` ${frase} `);

/** Jeitos de dizer "sim" / "não" / "depois" que valem em qualquer pergunta. */
export const SIM = [
  "sim", "s", "isso", "pode", "pode ser", "pode sim", "ok", "okay", "claro", "bora", "vamos", "vamo", "quero", "manda", "pode mandar",
  "perfeito", "beleza", "show", "top", "positivo", "confirmo", "confirmado", "yes", "y", "dale", "fechado", "vai", "segue", "ta bom", "tudo bem",
  "com certeza", "certo", "exato", "e isso", "ta", "aham", "uhum", "sim por favor", "por favor", "gostei", "otimo", "boa", "parece bom", "ficou bom",
  "mantem", "mantem assim", "assim mesmo", "deixa assim", "esta bom", "ta otimo", "legal", "demais", "curti", "aprovado", "pode seguir", "seguir",
  "continuar", "proximo", "avancar", "feito", "pronto",
];
export const NAO = [
  "nao", "n", "nem", "negativo", "no", "nope", "nao quero", "nao precisa", "nao preciso", "agora nao", "ainda nao", "nao agora", "passo",
  "deixa pra la", "nao obrigado", "nao obrigada", "dispenso",
];
export const DEPOIS = [
  "depois", "mais tarde", "pular", "pula", "deixa", "deixar para depois", "deixar pra depois", "outra hora", "nao agora", "ainda nao", "skip",
  "deixa para depois", "deixa pra depois", "fica para depois", "fica pra depois", "agora nao", "nao", "n", "outro dia", "depois eu vejo",
  "deixa quieto", "por enquanto nao", "proxima", "proximo",
];

/** Vocabulário padrão por valor de opção, para as perguntas sim/não/depois não repetirem a lista. */
const PADRAO: Record<string, string[]> = { sim: SIM, nao: NAO, depois: DEPOIS };

const ORDINAIS: Record<string, number> = {
  primeira: 1, primeiro: 1, segunda: 2, segundo: 2, terceira: 3, terceiro: 3, quarta: 4, quarto: 4, quinta: 5, quinto: 5,
  sexta: 6, sexto: 6, setima: 7, setimo: 7, oitava: 8, oitavo: 8, nona: 9, nono: 9, decima: 10, decimo: 10,
};

/** "2", "opção 2", "a 2", "a segunda", "última" → índice (1-based) ou null. */
export function numeroDaOpcao(texto: string, total: number): number | null {
  const t = normalizar(texto);
  const m = t.match(/^(?:(?:a|o|e|opcao|op|numero|num|n|item)\s+)?(\d{1,2})(?:\s*[-).:])?$/);
  if (m) {
    const n = Number(m[1]);
    return n >= 1 && n <= total ? n : null;
  }
  const palavras = t.replace(/^(a|o|e)\s+/, "").replace(/\s+(opcao|op)$/, "");
  if (palavras === "ultima" || palavras === "ultimo") return total;
  const ordinal = ORDINAIS[palavras];
  return ordinal && ordinal <= total ? ordinal : null;
}

const STOP = new Set(["a", "o", "as", "os", "e", "de", "da", "do", "das", "dos", "para", "pra", "com", "em", "um", "uma", "que", "ou", "no", "na", "por", "ao", "mais", "sem", "sao", "ser", "eu", "me", "nos"]);

/**
 * A opção que melhor corresponde ao texto, ou null.
 *
 * Pontua cada opção: número/ordinal e igualdade exata valem mais; depois
 * sinônimos (frases mais longas valem mais que curtas, para "empresas e
 * pessoas" ganhar de "empresas"); por fim palavras soltas do rótulo. Empate no
 * topo é ambiguidade: null, e a conversa pergunta de novo.
 */
export function interpretarEscolha(texto: string, opcoes: Opcao[]): Opcao | null {
  const t = normalizar(texto);
  if (!t || opcoes.length === 0) return null;

  const n = numeroDaOpcao(t, opcoes.length);
  if (n) return opcoes[n - 1];

  // "não …" é não, mesmo que o resto da frase tenha palavra de sim ("não quero").
  const negativa = /^(nao|n|nem|negativo)( |$)/.test(t);

  const pontos = opcoes.map((o) => {
    const valor = normalizar(o.valor);
    const rotulo = normalizar(o.rotulo);
    const descricao = normalizar(o.descricao ?? "");
    const sinonimos = [...(o.palavras ?? []), ...(PADRAO[o.valor] ?? []), ...(descricao ? [descricao] : [])].map(normalizar).filter(Boolean);
    let melhor = 0;
    const marcar = (p: number) => { if (p > melhor) melhor = p; };

    if (t === valor || t === rotulo) marcar(1000);
    const tokens = t.split(" ");
    for (const s of sinonimos) {
      if (t === s) marcar(900 + s.length);
      else if (contemFrase(t, s)) marcar(500 + s.length);
      // Um pedaço do começo ("consult" para "consultivo").
      else if (t.length >= 4 && s.startsWith(t)) marcar(200 + t.length);
      // Flexão da palavra ("brincamos" para "brinca", "informais" para "informa").
      else if (s.length >= 5 && !s.includes(" ") && tokens.some((tk) => tk.length > s.length && tk.startsWith(s))) marcar(150 + s.length);
    }
    if (rotulo && contemFrase(t, rotulo)) marcar(400 + rotulo.length);
    // A pessoa digitou um pedaço do rótulo.
    if (t.length >= 4 && rotulo.includes(t)) marcar(300 + t.length);
    const tokensRotulo = rotulo.split(" ").filter((x) => x.length >= 4 && !STOP.has(x));
    for (const tk of t.split(" ")) {
      if (tk.length >= 4 && tokensRotulo.some((r) => r === tk || (tk.length >= 5 && r.startsWith(tk)))) marcar(100 + tk.length);
    }
    if (negativa && (o.valor === "nao" || o.valor === "depois")) marcar(950);
    return melhor;
  });

  const maximo = Math.max(...pontos);
  if (maximo < 100) return null;
  const vencedores = pontos.filter((p) => p === maximo).length;
  if (vencedores > 1) return null;
  return opcoes[pontos.indexOf(maximo)];
}

/**
 * Lista escrita pela pessoa → itens. Aceita vírgula, ponto e vírgula, quebra
 * de linha, " > ", " → ", " - " e " e " entre os dois últimos.
 */
export function separarLista(texto: string): string[] {
  const partes = texto
    .replace(/\s*(?:→|->|>|›|»)\s*/g, ",")
    .replace(/\s+-\s+/g, ",")
    .split(/[,;\n]+/)
    .map((p) => p.replace(/^\s*\d+\s*[-.)]\s*/, "").trim())
    .filter(Boolean);
  // "…, Proposta e Fechamento": o "e" entre os dois últimos também separa.
  const ultima = partes[partes.length - 1];
  const m = ultima?.match(/^(.*\S)\s+e\s+(\S.*)$/i);
  if (m && !/\s(e|ou)\s/i.test(m[1])) partes.splice(partes.length - 1, 1, m[1].trim(), m[2].trim());
  return partes;
}

/**
 * As alternativas dentro de uma frase, para perguntar de novo sem virar
 * menu: "empresas, pessoas ou os dois?". Usa a descrição curta quando o
 * rótulo é uma frase de exemplo.
 */
export function reformulacaoDasOpcoes(opcoes: Opcao[]): string {
  const nomes = opcoes.map((o) => {
    const nome = o.rotulo.startsWith("“") && o.descricao ? o.descricao : o.rotulo;
    return nome.charAt(0).toLowerCase() + nome.slice(1);
  });
  if (nomes.length <= 1) return nomes[0] ?? "";
  return `${nomes.slice(0, -1).join(", ")} ou ${nomes[nomes.length - 1]}`;
}
