import { joinBlocks, splitBlocks, type FaqGerada, type ObjecaoGerada } from "@/hooks/useGenerateSystemPrompt";
import { montarPromptRascunho, RASCUNHO_NOTA } from "@/lib/promptRascunho";
import type { ResultadoAcao, RoteiroDeAcao } from "../dialogo";
import { interpretarEscolha, normalizar, type Opcao } from "../interpretar";
import { comTentativas, depois, emAndamento, mensagemDe, plural, sim, tentar } from "./comum";

const IMPACTO = "Certo. A atendente fica desativada até você revisar em Configurações › IA. O resto da plataforma continua funcionando.";

/** Nome que a atendente ganha quando ninguém escolheu outro. */
export const NOME_PADRAO = "Sofia";

/**
 * "chama ela de Lia", "o nome dela é Lia", "troca o nome para Lia", "Lia em
 * vez de Sofia" → "Lia". Null quando o pedido não é sobre o nome.
 */
export function novoNomePedido(texto: string): string | null {
  const t = texto.trim();
  const padroes = [
    /(?:chama(?:r|-la|\s+ela)?(?:\s+ela)?\s+de|se\s+chamar|nome\s+(?:dela\s+)?(?:seja|é|e|vai ser|fica|para|pra|:)?|troca(?:r)?\s+o\s+nome\s+(?:dela\s+)?(?:para|pra|por)|renomeia(?:r)?\s+(?:ela\s+)?(?:para|pra))\s+["“]?([A-Za-zÀ-ÿ][\wÀ-ÿ'-]{1,30})["”]?/i,
    /^["“]?([A-Za-zÀ-ÿ][\wÀ-ÿ'-]{1,30})["”]?\s+(?:em vez de|no lugar de|ao inv[eé]s de)\b/i,
  ];
  for (const re of padroes) {
    const m = t.match(re);
    if (m) {
      const nome = m[1].trim();
      return nome.charAt(0).toUpperCase() + nome.slice(1);
    }
  }
  return null;
}

const TOM_EM_PALAVRAS: Record<string, string> = {
  profissional: "num tom profissional",
  consultivo: "num tom consultivo",
  amigavel: "num tom amigável",
  tecnico: "num tom técnico e direto",
  descontraido: "num tom descontraído",
};

/**
 * O que dizer da atendente sem mostrar o prompt: uma frase com o que ela faz
 * e com que jeito, e o que já sabe do setor. O prompt inteiro fica em
 * Configurações › IA para quem quiser ler; na conversa ele só pesava.
 */
export function descricaoDaAtendente(
  nome: string,
  org: { name?: string | null; brand_tone?: string | null } | null,
  contagem: { faqs: number; objecoes: number },
  reescrita = false,
): string {
  const empresa = (org?.name ?? "").trim() || "sua empresa";
  const tom = TOM_EM_PALAVRAS[org?.brand_tone ?? ""] ?? "no tom da sua marca";
  const base = reescrita ? `Reescrevi com o seu pedido: a ${nome} atende pela ${empresa} ${tom}` : `A ${nome} está pronta: atende pela ${empresa} ${tom}`;
  const partes: string[] = [];
  if (contagem.faqs) partes.push(`responder ${plural(contagem.faqs, "dúvida frequente", "dúvidas frequentes")}`);
  if (contagem.objecoes) partes.push(`contornar ${plural(contagem.objecoes, "objeção", "objeções")}`);
  return partes.length ? `${base}, e já chega sabendo ${partes.join(" e ")} do seu setor.` : `${base}.`;
}

const APROVAR: Opcao[] = [
  sim("Parece bom", ["parece bom", "ficou bom", "gostei", "aprovado", "mantem", "manter", "assim mesmo", "pode salvar", "salva", "salvar", "perfeita", "otima", "adorei", "boa", "ta otimo"]),
  { valor: "ajustar", rotulo: "Quero ajustar", palavras: ["ajustar", "ajusta", "mudar", "muda", "alterar", "trocar", "quero ajustar", "quero mudar", "nao gostei", "diferente", "refazer", "reescrever", "escrever de novo", "outra"] },
  depois(),
];

const RASCUNHO: Opcao = { valor: "rascunho", rotulo: "Montar um rascunho", palavras: ["rascunho", "monta", "montar", "sem ia", "sem a ia", "manual", "com o que contei", "rascunho mesmo"] };
const SEM_IA: Opcao[] = [tentar(), RASCUNHO, depois()];
/** Na revisão, quando a IA falha: tentar de novo, ou manter a atendente guardada. */
const TENTAR_OU_MANTER: Opcao[] = [
  tentar(),
  depois("Deixar como está", ["como esta", "deixa", "deixar", "manter", "mantem", "mantenha", "assim mesmo", "depois", "nao"]),
];

/** Sem a chave da empresa, a saída de pôr a chave ali mesmo, num diálogo fora dos balões. */
const CHAVE: Opcao = {
  valor: "chave",
  rotulo: "Colocar a chave agora",
  // Sem "tenho a chave" aqui: era lida também em "não tenho a chave". Quem diz que tem é lido em `escolhaSemChave`.
  palavras: ["chave", "colocar a chave", "coloca a chave", "coloco a chave", "por a chave", "poe a chave", "cadastrar a chave", "cadastra a chave", "anthropic"],
};
const SEM_IA_SEM_CHAVE: Opcao[] = [CHAVE, tentar(), RASCUNHO, depois()];

/**
 * As palavras próprias de cada saída ("não", "pode" e "ok" servem a qualquer
 * uma e ficam de fora): quando a frase traz uma delas, é essa a saída pedida,
 * mesmo com a palavra "chave" no meio ("coloco a chave depois" é depois; "monta
 * o rascunho, não tenho a chave" é rascunho).
 */
const DITAS: Record<string, string[]> = {
  tentar: ["tentar", "tenta", "tente", "novamente", "outra vez", "repetir", "repete", "mais uma vez"],
  rascunho: RASCUNHO.palavras ?? [],
  depois: ["depois", "mais tarde", "outra hora", "outro dia", "pular", "pula"],
};

const contemFrase = (texto: string, frase: string) => ` ${texto} `.includes(` ${normalizar(frase)} `);

/** Negam o que vem logo depois ("não monta", "nunca tive"). */
const NEGAM = new Set(["nao", "n", "num", "nem", "nunca", "jamais"]);
/** Palavras que podem ficar entre a negação e o que ela nega ("não QUERO O rascunho"). */
const RECHEIO = new Set(["quero", "queria", "vou", "posso", "pode", "precisa", "preciso", "e", "o", "a", "um", "uma", "de", "do", "da", "pra", "para", "que", "eu", "me"]);
/** Outros jeitos de dizer que falta alguma coisa ("chave nenhuma", "perdi a chave"). */
const FALTA = new Set(["nenhum", "nenhuma", "nada", "negativo", "perdi"]);
/** O que cabe numa recusa pura ("não", "agora não", "não, obrigado", "não quero"). */
const RECUSA = new Set(["nao", "n", "nem", "negativo", "nenhum", "nenhuma", "nada", "quero", "obrigado", "obrigada", "brigado", "brigada", "agora", "por", "enquanto", "precisa", "valeu", "melhor", "ainda", "hoje"]);
const DIZEM_NAO = new Set(["nao", "n", "nem", "negativo", "nenhum", "nenhuma", "nada"]);

/** A frase nega alguma coisa: "não", "nunca", "nenhuma", "perdi", "sem (a) chave", "tô sem". */
function temNegacao(palavras: string[]): boolean {
  return palavras.some((p, i) => {
    if (NEGAM.has(p) || FALTA.has(p)) return true;
    if (p !== "sem") return false;
    // "sem ia" é jeito de pedir o rascunho; "sem chave" e "tô sem" dizem que falta a chave.
    const seguinte = palavras.slice(i + 1).find((x) => x !== "a" && x !== "uma");
    return seguinte === undefined || seguinte === "chave";
  });
}

/** A negação cai em cima da saída: "não monta", "não quero o rascunho", "nunca tenta". */
function negaASaida(palavras: string[], frases: string[]): boolean {
  return palavras.some((p, i) => {
    if (!NEGAM.has(p)) return false;
    let j = i + 1;
    while (j < palavras.length && RECHEIO.has(palavras[j])) j++;
    const resto = palavras.slice(j).join(" ");
    return frases.map(normalizar).some((f) => resto === f || resto.startsWith(`${f} `));
  });
}

/**
 * Lê a resposta da pergunta "a IA falhou e a empresa não tem chave". Nesta
 * pergunta, errar custa caro: "depois" deixa a empresa sem atendente, e "chave"
 * abre um formulário para quem acabou de dizer que não tem a chave. Por isso a
 * leitura de sempre (`interpretarEscolha`) só vale para a frase que não nega
 * nada e não cita outra saída. No resto:
 *
 * - só a recusa ("não", "agora não", "não quero") é "depois";
 * - "não, ..." com pausa responde à pergunta, e o que vem depois diz o que fazer
 *   ("não, monta o rascunho" é rascunho);
 * - a saída dita com a palavra dela vence ("coloco a chave depois" é depois;
 *   "não tenho a chave, tenta de novo" é tentar), a não ser que a negação caia
 *   em cima dela ("não quero rascunho"): aí não se adivinha;
 * - duas saídas na mesma frase não se adivinham;
 * - qualquer outra frase que negue alguma coisa ("não tenho", "tô sem chave",
 *   "sei não", "nunca tive", "perdi a chave", "não entendi") conta um motivo e
 *   não escolhe nada.
 *
 * Não adivinhar é devolver null: a conversa pergunta de novo, com as saídas.
 */
export function escolhaSemChave(texto: string, opcoes: Opcao[]): Opcao | null {
  const saida = (valor: string) => opcoes.find((o) => o.valor === valor) ?? null;
  const inteira = normalizar(texto).split(" ").filter(Boolean);
  if (inteira.length > 0 && inteira.every((p) => RECUSA.has(p)) && inteira.some((p) => DIZEM_NAO.has(p))) return saida("depois");

  // O "não" com pausa já respondeu: lê-se o que vem depois dele.
  const semONao = texto.replace(/^\s*(n[ãa]o|n)\s*[,.;:!]+\s*/i, "");
  const frase = normalizar(semONao);
  const palavras = frase.split(" ").filter(Boolean);

  const ditas = opcoes.filter((o) => o.valor !== "chave" && (DITAS[o.valor] ?? []).some((p) => contemFrase(frase, p)));
  if (ditas.length > 1) return null;
  if (ditas.length === 1) {
    if (ditas[0].valor === "depois") return ditas[0];
    return negaASaida(palavras, DITAS[ditas[0].valor] ?? []) ? null : ditas[0];
  }

  if (temNegacao(palavras)) return null;
  // "Tenho", "já tenho a chave", "tenho sim": é quem pode colocar a chave agora.
  if (palavras.some((p) => p === "tenho" || p === "temos" || p === "possuo")) return saida("chave");
  return interpretarEscolha(semONao, opcoes);
}

const PERGUNTA_SEM_IA = "Quer que eu tente de novo, ou monto um rascunho com o que você contou, para você revisar depois?";
const PERGUNTA_SEM_CHAVE = "Quer colocar a chave da Anthropic agora, que eu tente de novo, ou monto um rascunho para você revisar depois?";

/**
 * A atendente escrita a partir do que foi contado. A pessoa lê um resumo e
 * aprova escrevendo "parece bom", ou diz o que mudar, e a atendente é
 * reescrita com o pedido. Sem IA, o rascunho continua sendo a saída do beco:
 * salva desativado, para revisar depois.
 */
export const atendente: RoteiroDeAcao = async (d) => {
  const s = d.servicos.atendente;
  // Lida na hora de usar: a parte anterior acabou de gravar o negócio.
  const org = () => d.servicos.org();
  let nome = (d.ctx.agente?.agent_name ?? "").trim() || NOME_PADRAO;

  let blocos: Record<string, string> | null = null;
  let faqs: FaqGerada[] = [];
  let objecoes: ObjecaoGerada[] = [];
  let rascunho = false;
  let ajustes: string[] = [];
  let chaveGuardadaAqui = false;
  // A revisão (o "Voltar" da barra) com a atendente já guardada; definida depois de ler a guardada.
  let revendo = false;

  const salvar = async (): Promise<ResultadoAcao> => {
    // Se o perfil gravou e só a base de conhecimento falhou, a atendente nova já vale.
    let perfilGravado = false;
    const feito = await comTentativas(d, async () => {
      // `is_active: false` explícito no rascunho: um prompt que a IA não
      // escreveu não pode começar a atender cliente sozinho.
      await s.salvar({
        agent_name: nome,
        agent_tone: (org()?.brand_tone as string | null) ?? "profissional",
        agent_objective: (org()?.main_problem_solved as string | null) ?? "",
        system_prompt: joinBlocks(blocos!),
        versionNote: rascunho ? RASCUNHO_NOTA : "Gerado no setup inicial",
        ...(rascunho ? { is_active: false } : {}),
      });
      perfilGravado = true;
      await s.importarFaqs(faqs);
      await s.importarObjecoes(objecoes);
    });
    // Na revisão, a falha não desativa a atendente nem pula a etapa.
    if (!feito.ok && revendo) {
      return perfilGravado
        ? { resumo: `A mudança na ${nome} ficou gravada. As perguntas frequentes e as objeções do seu setor não entraram na base de conhecimento.` }
        : { resumo: "Não consegui gravar a mudança agora. A atendente de antes continua valendo." };
    }
    if (!feito.ok) return { pulou: true, resumo: IMPACTO };
    const base = faqs.length || objecoes.length
      ? ` ${plural(faqs.length, "pergunta frequente", "perguntas frequentes")} e ${plural(objecoes.length, "objeção", "objeções")} do seu setor entraram na base de conhecimento.`
      : "";
    return {
      resumo: rascunho
        ? `Salvei a ${nome} como rascunho. Ela fica desativada até você revisar em Configurações › IA.`
        : `${nome} está pronta e vai atender no seu nome.${base}`,
    };
  };

  // Fonte única com Configurações › IA: prompt salvo abre em vez de gerar outro.
  const existente = await s.configExistente().catch(() => null);
  let reescrita = false;
  // Na revisão (o "Voltar" da barra) com a atendente já guardada, aprovar sem mudar e "deixar
  // para depois" mantêm a que existe: nem versão nova igual, nem a etapa vira pulada.
  revendo = !!d.ctx.revisao && !!existente?.system_prompt?.trim();
  // O nome que está guardado: é ela que continua quando a revisão não muda nada.
  const nomeGuardado = (existente?.agent_name ?? "").trim() || nome;
  const mantida = (): ResultadoAcao => ({ resumo: `A ${nomeGuardado} continua como estava.` });
  if (existente?.system_prompt?.trim()) {
    nome = (existente.agent_name ?? "").trim() || nome;
    blocos = splitBlocks(existente.system_prompt);
    await d.falar(revendo ? `Esta é a ${nome}, como está hoje.` : `A ${nome} já tinha um perfil salvo; vou seguir com ele.`);
  } else {
    await d.falar(`Agora a sua atendente. Vou chamá-la de ${nome} por enquanto. Dá para trocar o nome daqui a pouco.`);
  }

  for (;;) {
    if (d.encerrado()) return {};
    if (!blocos) {
      try {
        const r = await emAndamento(d, `Escrevendo o perfil da ${nome} e revisando com o seu setor em mente. Leva alguns segundos…`, () => s.gerar(nome, ajustes.join("\n") || undefined));
        blocos = splitBlocks(r.system_prompt);
        faqs = r.faqs;
        objecoes = r.objections;
        rascunho = false;
        reescrita = ajustes.length > 0;
      } catch (e) {
        if (d.encerrado()) return {};
        // Na revisão, a guardada continua valendo: nada de rascunho desligado no lugar dela, nem
        // "fica desativada". As saídas são tentar de novo ou deixar como está.
        if (revendo) {
          await d.falar(`Não consegui reescrever a ${nomeGuardado} agora: ${mensagemDe(e)}`);
          const r = await d.perguntar("Quer que eu tente de novo, ou deixo como está?", {
            opcoes: TENTAR_OU_MANTER,
            reformular: "Tento de novo, ou deixo como está?",
            testid: "setup-ia-sem-ia",
          });
          if (r.cancelada) return {};
          if (r.opcao === "tentar") continue;
          return mantida();
        }
        await d.falar(`Não consegui escrever a atendente agora: ${mensagemDe(e)}`);
        let escolha: string | undefined;
        for (;;) {
          // Acabou de guardar a chave aqui: a falha não é falta dela (a leitura do banco pode chegar depois).
          const semChave = !chaveGuardadaAqui && d.servicos.chave.tem() !== true;
          const r = semChave
            ? await d.perguntar(PERGUNTA_SEM_CHAVE, { opcoes: SEM_IA_SEM_CHAVE, interpretar: escolhaSemChave, reformular: "Coloco a chave, tento de novo, monto o rascunho, ou deixo para depois?", testid: "setup-ia-sem-ia" })
            : await d.perguntar(PERGUNTA_SEM_IA, { opcoes: SEM_IA, reformular: "Tento de novo, monto o rascunho, ou deixo para depois?", testid: "setup-ia-sem-ia" });
          if (r.cancelada) return {};
          if (r.opcao !== "chave") { escolha = r.opcao; break; }
          const fim = await d.servicos.chave.pedir();
          if (d.encerrado()) return {};
          if (fim === "guardada") {
            chaveGuardadaAqui = true;
            await d.falar("Chave guardada. Vou tentar de novo.");
            escolha = "tentar";
            break;
          }
          await d.falar("Sem problema.");
        }
        if (escolha === "tentar") continue;
        if (escolha === "depois") return { pulou: true, resumo: IMPACTO };
        blocos = montarPromptRascunho(org(), nome);
        faqs = [];
        objecoes = [];
        rascunho = true;
        await d.falar("Montei um rascunho a partir do que você contou, sem a IA. Os trechos marcados com [COMPLETAR] precisam do seu conhecimento do setor; por isso ela fica desativada até você revisar em Configurações › IA.");
        return salvar();
      }
    }

    // Uma frase sobre ela, nunca o prompt. Quem quiser ler o texto inteiro
    // tem Configurações › IA.
    await d.falar(descricaoDaAtendente(nome, org(), { faqs: faqs.length, objecoes: objecoes.length }, reescrita));

    // Resposta livre de propósito: "parece bom" aprova, "deixar para depois"
    // pula, e qualquer outra coisa é o pedido de ajuste em si.
    const r = await d.perguntar(
      "Ficou bom assim? Se quiser mudar algo, é só me dizer: outro nome, “mais formal”, “sem emojis”, “nunca falar de preço”…",
      { exemplo: "Ex.: parece bom · ou o que mudar", multilinha: true, max: 400, testid: "setup-ia-aprovar" },
    );
    if (r.cancelada) return {};
    // Uma frase curta é aprovação, recusa ou "quero ajustar"; uma frase longa
    // é o pedido em si ("deixa mais direta" não é "deixar para depois").
    const curta = normalizar(r.texto).split(" ").length <= 4;
    const op = curta ? interpretarEscolha(r.texto, APROVAR) : null;
    if (op?.valor === "sim") return revendo && ajustes.length === 0 ? mantida() : salvar();
    if (op?.valor === "depois") return revendo ? mantida() : { pulou: true, resumo: IMPACTO };

    let pedido = r.texto.trim();
    if (op?.valor === "ajustar") {
      const q = await d.perguntar("O que você quer mudar nela?", { exemplo: "Ex.: mais formal, sem emojis, falar menos de preço…", multilinha: true, max: 400, testid: "setup-ia-ajuste" });
      if (q.cancelada) return {};
      pedido = q.texto.trim();
    }
    if (!pedido) continue;
    const outroNome = novoNomePedido(pedido);
    if (outroNome) nome = outroNome;
    // Só o nome mudou: não precisa reescrever, basta trocar o nome no perfil.
    if (outroNome && rascunho) { blocos = montarPromptRascunho(org(), nome); continue; }
    ajustes = [...ajustes, pedido];
    blocos = null;
  }
};
