/**
 * O progresso da conversa de conectar o sistema, como fica gravado na coluna
 * `jornada` da linha de `ferramentas_da_empresa`. Só o que serve para retomar:
 * nunca a chave (ela vai direto para o cofre) nem a conversa inteira.
 *
 * O banco aceita até 256 KB (medido em `jsonb::text`, uns 9% maior que o JSON
 * daqui); o front fica abaixo de 220 KB medindo com `TextEncoder`. Os textos do
 * manual são o que mais pesa: quando passa, eles são cortados.
 */
import type { EscolhaGanhos } from "@/components/conversa";
import { cortarLink, mascararSegredos, pareceDocumentoOuTelefone, pareceSegredo, segredosDoTexto, segredosNoCaminho, segredosNoLink } from "@/lib/segredo";

export type PassoDaJornada = "abertura" | "sistema" | "manual" | "ganhos" | "chave" | "conferir" | "fim";

export const ORDEM_DOS_PASSOS: readonly PassoDaJornada[] = ["abertura", "sistema", "manual", "ganhos", "chave", "conferir", "fim"];

/**
 * Os 3 passos que a pessoa vê (a barra, o painel e "Passo 2 de 3"). Os passos
 * de `PassoDaJornada` continuam no estado salvo, para quem parou no meio
 * retomar sem perder nada: o manual e a escolha do que a IA ganha viraram
 * trabalho da assistente, dentro do acesso.
 */
export type PassoVisivel = "sistema" | "acesso" | "conferencia";

export const PASSOS_VISIVEIS: readonly PassoVisivel[] = ["sistema", "acesso", "conferencia"];

/** O passo que a pessoa vê: sistema e abertura → sistema; manual, ganhos e chave → acesso; conferir e fim → conferência. */
export function passoVisivel(passo: PassoDaJornada): PassoVisivel {
  if (passo === "abertura" || passo === "sistema") return "sistema";
  if (passo === "manual" || passo === "ganhos" || passo === "chave") return "acesso";
  return "conferencia";
}

/** O número do passo na barra: 1, 2 ou 3. */
export function numeroVisivel(passo: PassoDaJornada): 1 | 2 | 3 {
  return (PASSOS_VISIVEIS.indexOf(passoVisivel(passo)) + 1) as 1 | 2 | 3;
}

export interface DocumentoDoManual {
  nome: string;
  texto: string;
  url?: string;
}

export interface GanhoVerDaAnalise {
  area: string;
  /** Como o dono lê a área ("Produtos e estoque" só quando a leitura traz estoque). Vem do servidor. */
  titulo?: string;
  dados: string;
  exemplo?: string;
  marcado: boolean;
}

export interface GanhoFazerDaAnalise {
  acao: string;
  titulo: string;
  exemplo?: string;
  marcado: boolean;
}

export interface NaoLiberaDaAnalise {
  titulo: string;
  motivo: string;
  o_que_fazer?: string;
}

export interface ChaveDaAnalise {
  modo: "chave" | "autorizacao";
  nome_no_sistema: string;
  passos: string[];
  campos?: { nome: string; rotulo: string; onde_achar?: string }[];
  /** Aviso de plano que o servidor tirou do manual (vai para a tela antes de pedir a chave). */
  plano?: string;
}

/**
 * O que o servidor aprovou para a receita (guarda do domínio): os hosts dela
 * e, fora do catálogo, a assinatura que a `conexao preparar` exige. Não é
 * segredo: sem a chave do servidor, ninguém faz outra.
 */
export interface DominioAprovado {
  hosts?: string[];
  assinatura?: string;
}

/** O que `integration-studio analisar` devolveu (sem a receita, que fica à parte). */
export interface AnaliseGuardada {
  ganhos: { ver: GanhoVerDaAnalise[]; fazer: GanhoFazerDaAnalise[]; nao_libera: NaoLiberaDaAnalise[] };
  chave: ChaveDaAnalise;
}

export interface AreaConferida {
  total: number | null;
  pelo_menos?: number;
  /** `mais_recente`: só true quando a leitura viu tudo e escolheu o maior `criado_em`. */
  amostra: { nome: string; criado_em: string | null; mais_recente?: boolean } | null;
  /** Só na área `produtos`: a leitura trouxe o estoque. */
  com_estoque?: boolean;
}

export interface EstadoJornada {
  v: 1;
  passo: PassoDaJornada;
  /** O sistema: `id` do catálogo, ou null para outro sistema. */
  sistema?: { id: string | null; nome: string };
  /**
   * Como o manual chegou. O texto que ele colou nunca vai para o banco (pode ter
   * a chave no meio, D-16): fica só `colado`, que diz que ele colou e o tamanho.
   */
  manual?: { fonte: "catalogo" | "web" | "colado" | "link" | "arquivo"; documentos: DocumentoDoManual[]; colado?: { tamanho: number } };
  /** Esperando a resposta do suporte (não achei o manual). */
  esperandoManual?: boolean;
  /** Por que ela espera outro manual: não achou, o manual não serviu, ou o do catálogo não deu certo. */
  motivoManual?: "nao_achei" | "outro_manual" | "catalogo";
  /** Ele já viu a mensagem pronta para o suporte. */
  mensagemVista?: boolean;
  analise?: AnaliseGuardada;
  /** A receita que `analisar` (ou `corrigir`) devolveu; sem segredo (só o nome do serviço do cofre). */
  receita?: Record<string, unknown> | null;
  /** Os hosts da receita e a assinatura que vieram com ela; vão de volta ao `preparar` e ao `corrigir`. */
  hosts?: string[];
  assinatura?: string;
  /** O endereço da receita que a análise devolveu (fora do catálogo): "A chave vai só para {host}". */
  host?: string;
  /** O destino já foi preparado com a receita atual. */
  preparada?: boolean;
  escolha?: EscolhaGanhos;
  /** A chave foi guardada no cofre (ou o sistema autorizou). Nunca a chave. */
  chaveGuardada?: boolean;
  /** O Client ID e o Client Secret do aplicativo próprio foram guardados no cofre. Nunca os valores. */
  appGuardado?: boolean;
  /** Saiu para a tela do sistema (Bling) e ainda não voltou. */
  autorizando?: boolean;
  conferencia?: Partial<Record<string, AreaConferida>>;
  ativada?: boolean;
  /**
   * No passo a passo por partes, a parte em que ele está (0 é a primeira). Some
   * quando o acesso fica guardado. Nunca passa da primeira parte que pede o
   * campo enquanto a chave não estiver no cofre: o que ele colou só vive na
   * memória, e quem volta cola de novo.
   */
  parte?: number;
  /** Ele já respondeu a pergunta do que a IA faz no sistema (depois da conferência, antes de ligar). */
  fazerRespondido?: boolean;
  atualizado_em?: string;
}

export const LIMITE_JORNADA_BYTES = 220 * 1024;

/** O nome do documento que é o texto que ele colou (o e-mail do suporte, o manual copiado). */
export const NOME_TEXTO_COLADO = "Texto colado";

/**
 * Os documentos do manual sem o texto colado: depois que a análise dá certo, o
 * que ele colou não fica na `jornada` (pode ter uma chave no meio). Ficam os
 * textos lidos dos links e do arquivo.
 */
export function semTextoColado(documentos: DocumentoDoManual[]): DocumentoDoManual[] {
  return documentos.filter((d) => d.nome !== NOME_TEXTO_COLADO);
}

/**
 * A jornada sem o texto colado, para gravar: no lugar dele, só `colado` com o
 * tamanho. Na memória da visita o texto continua (a leitura e as correções o usam).
 */
export function semTextoColadoNaJornada(jornada: EstadoJornada): EstadoJornada {
  const m = jornada.manual;
  if (!m) return jornada;
  const colados = m.documentos.filter((d) => d.nome === NOME_TEXTO_COLADO);
  if (!colados.length) return jornada;
  return {
    ...jornada,
    manual: { ...m, documentos: semTextoColado(m.documentos), colado: { tamanho: colados.reduce((n, d) => n + d.texto.length, 0) } },
  };
}

/** Ele colou um texto que não está mais aqui (a jornada veio do banco): é preciso colar de novo. */
export function coladoPerdido(jornada: EstadoJornada): boolean {
  const m = jornada.manual;
  return !!m?.colado && !m.documentos.some((d) => d.nome === NOME_TEXTO_COLADO);
}

export function novaJornada(): EstadoJornada {
  return { v: 1, passo: "abertura" };
}

/**
 * As chaves que a conversa escreve na `jornada`. As outras são de quem mais
 * grava na coluna (o `webhook-dispatcher` grava `primeira_venda_avisada_em`):
 * a conversa nunca as apaga.
 */
export const CHAVES_DA_CONVERSA: readonly string[] = [
  "v", "passo", "sistema", "manual", "esperandoManual", "motivoManual", "mensagemVista", "analise", "receita", "hosts", "assinatura", "host", "preparada",
  "escolha", "chaveGuardada", "appGuardado", "autorizando", "conferencia", "ativada", "parte", "fazerRespondido", "atualizado_em",
];

/** O que não é da conversa (as chaves do servidor), de um valor qualquer da coluna. */
export function chavesDeFora(bruto: unknown): Record<string, unknown> {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return {};
  return Object.fromEntries(Object.entries(bruto as Record<string, unknown>).filter(([k]) => !CHAVES_DA_CONVERSA.includes(k)));
}

/**
 * O que vai para a coluna: as chaves da conversa vêm de `nova`; as de fora vêm
 * do banco, relido na hora (o servidor pode ter gravado depois de a página abrir).
 */
export function juntarJornada(nova: unknown, doBanco: unknown): Record<string, unknown> {
  const daConversa = nova && typeof nova === "object"
    ? Object.fromEntries(Object.entries(nova as Record<string, unknown>).filter(([k]) => CHAVES_DA_CONVERSA.includes(k)))
    : {};
  return { ...chavesDeFora(doBanco), ...daConversa };
}

/** A jornada lida do banco, ou uma nova se ela não tiver a forma esperada (guardando as chaves de fora). */
export function lerJornada(bruto: unknown): EstadoJornada {
  if (!bruto || typeof bruto !== "object") return novaJornada();
  const j = bruto as Partial<EstadoJornada>;
  if (j.v !== 1 || !ORDEM_DOS_PASSOS.includes(j.passo as PassoDaJornada)) return { ...chavesDeFora(bruto), ...novaJornada() };
  const lida = { ...(j as EstadoJornada) };
  // A parte do passo a passo só vale como inteiro de 0 em diante (o resto some: começa da primeira).
  if (lida.parte !== undefined && !(Number.isInteger(lida.parte) && lida.parte >= 0)) delete lida.parte;
  return lida;
}

export const bytesDe = (valor: unknown): number => new TextEncoder().encode(JSON.stringify(valor)).length;

/**
 * Tira o texto colado (fica só o tamanho). Cabe no limite? Se não, corta os textos do manual (o mais longo primeiro,
 * pela metade) até caber; no limite, tira os documentos. Nunca mexe no resto.
 */
export function paraGravar(jornada: EstadoJornada, limite = LIMITE_JORNADA_BYTES): EstadoJornada {
  // O texto colado nunca vai para o banco, nem durante a leitura nem depois de uma falha (D-16).
  let j: EstadoJornada = { ...semTextoColadoNaJornada(jornada) };
  // Nunca grava nada que pareça a chave: a jornada não tem campo para ela, e qualquer extra some.
  delete (j as unknown as Record<string, unknown>).chave;
  if (bytesDe(j) <= limite) return j;
  if (j.manual) {
    const docs = j.manual.documentos.map((d) => ({ ...d }));
    for (let volta = 0; volta < 40 && bytesDe({ ...j, manual: { ...j.manual, documentos: docs } }) > limite; volta++) {
      const maior = docs.reduce((a, d, i) => (d.texto.length > docs[a].texto.length ? i : a), 0);
      if (!docs[maior] || docs[maior].texto.length < 200) break;
      docs[maior].texto = docs[maior].texto.slice(0, Math.floor(docs[maior].texto.length / 2));
    }
    j = { ...j, manual: { ...j.manual, documentos: docs } };
    if (bytesDe(j) > limite) j = { ...j, manual: { ...j.manual, documentos: [] } };
  }
  // Sem a receita, a assinatura dela não serve para nada.
  if (bytesDe(j) > limite) j = { ...j, receita: null, hosts: undefined, assinatura: undefined, host: undefined, preparada: j.preparada };
  return j;
}

const numero = (n: number) => n.toLocaleString("pt-BR");

/** "hoje", "ontem" ou "em 12/10/2026", pelo dia de São Paulo. */
export function quando(iso: string, agora: Date = new Date()): string | null {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return null;
  const dia = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const hoje = dia(agora);
  const ontem = dia(new Date(agora.getTime() - 24 * 60 * 60 * 1000));
  const d = dia(data);
  if (d === hoje) return "hoje";
  if (d === ontem) return "ontem";
  return `em ${data.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`;
}

const NOMES_DA_AREA: Record<string, { um: string; varios: string }> = {
  clientes: { um: "cliente", varios: "clientes" },
  produtos: { um: "produto", varios: "produtos" },
  pedidos: { um: "pedido", varios: "pedidos" },
};

/**
 * Quantos achou, em palavras: "1.240 clientes", "mais de 1.000 clientes".
 * "com estoque" só quando o servidor disse que a leitura trouxe o estoque.
 */
function quantos(area: string, c: AreaConferida): string | null {
  const nomes = NOMES_DA_AREA[area] ?? { um: area, varios: area };
  const extra = area === "produtos" && c.com_estoque === true ? " com estoque" : "";
  if (c.total != null) return `${numero(c.total)} ${c.total === 1 ? nomes.um : nomes.varios}${extra}`;
  if (c.pelo_menos != null) return `mais de ${numero(c.pelo_menos)} ${nomes.varios}${extra}`;
  return null;
}

/**
 * A fala da conferência: "Encontrei 1.240 clientes no seu Bling. O cadastro
 * mais recente é de Maria Souza, feito ontem. Também encontrei 312 produtos."
 * "O cadastro mais recente" só quando o servidor garante (`mais_recente`);
 * senão, "Um deles é Maria Souza." "com estoque" só com `com_estoque`.
 */
export function fraseDaConferencia(sistema: string, areas: Partial<Record<string, AreaConferida>>, agora?: Date): string {
  const partes: string[] = [];
  let primeira = true;
  for (const area of ["clientes", "produtos", "pedidos"]) {
    const c = areas[area];
    if (!c) continue;
    const q = quantos(area, c);
    const nomes = NOMES_DA_AREA[area];
    if (c.total === 0) {
      partes.push(`${primeira ? "" : "E "}ainda não há ${nomes.varios} cadastrados no seu ${sistema}.`.replace(/^a/, "A"));
    } else if (q) {
      partes.push(primeira ? `Encontrei ${q} no seu ${sistema}.` : `Também encontrei ${q}.`);
    } else {
      partes.push(primeira ? `Encontrei os seus ${nomes.varios} no seu ${sistema}.` : `Também encontrei os seus ${nomes.varios}.`);
    }
    if (c.amostra?.nome && area === "clientes") {
      if (c.amostra.mais_recente === true) {
        const q2 = c.amostra.criado_em ? quando(c.amostra.criado_em, agora) : null;
        partes.push(q2 ? `O cadastro mais recente é de ${c.amostra.nome}, feito ${q2}.` : `O cadastro mais recente é de ${c.amostra.nome}.`);
      } else {
        partes.push(`Um deles é ${c.amostra.nome}.`);
      }
    }
    primeira = false;
  }
  if (!partes.length) return `O ${sistema} respondeu, e a chave está funcionando.`;
  return partes.join(" ");
}

/** O painel depois da conferência: "1.240 clientes" (a primeira área achada). */
export function resumoDaConferencia(areas: Partial<Record<string, AreaConferida>>): string {
  for (const area of ["clientes", "produtos", "pedidos"]) {
    const c = areas[area];
    if (!c) continue;
    const q = quantos(area, c);
    if (q) return q.replace(" com estoque", "");
  }
  return "tudo certo";
}

/** "2 áreas e 1 ação", "1 área", "1 ação". */
export function resumoDaEscolha(escolha: EscolhaGanhos): string {
  const p = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
  const partes = [
    escolha.ver.length ? p(escolha.ver.length, "área", "áreas") : null,
    escolha.fazer.length ? p(escolha.fazer.length, "ação", "ações") : null,
  ].filter(Boolean);
  return partes.join(" e ") || "nada marcado";
}

/** O serviço do cofre da conexão: `conexao_` + os 8 primeiros dígitos do id. */
export function servicoDoCofre(ferramentaId: string): string {
  return `conexao_${ferramentaId.replace(/-/g, "").slice(0, 8).toLowerCase()}`;
}

/** O fim de um link colado numa frase: pontuação que não faz parte dele. */
const FIM_DO_LINK = /[.,;:!?)\]}>"'”’»]+$/;

/**
 * Os links de um texto colado ("segue o link: https://…"), na ordem, sem
 * repetir, até `max`. `http://` vira `https://`; `www.` ganha o `https://`.
 */
export function extrairLinks(texto: string, max = 3): string[] {
  const achados: string[] = [];
  for (const m of texto.matchAll(/(?:https?:\/\/|www\.)[^\s<>"]+/gi)) {
    const cru = m[0].replace(FIM_DO_LINK, "");
    const link = pareceLink(cru);
    if (link && !achados.includes(link)) achados.push(link);
    if (achados.length >= max) break;
  }
  return achados;
}

/** Menos que isto não é uma chave de acesso: ele copiou só um pedaço, ou escreveu uma palavra. */
export const TAMANHO_MINIMO_DA_CHAVE = 8;

/**
 * O que ele escreveu no campo que esconde a chave. Palavra comum nunca vira
 * chave: "ajuda" abre a ajuda, "tentar", "ok" e "sim" fazem o que o botão faz,
 * "não" e "voltar" são "agora não", uma frase só de palavras é conversa. O que
 * sobra e tem menos de 8 caracteres é curto demais para ser a chave inteira.
 */
export type NoCampoSecreto = "chave" | "curta" | "ajuda" | "tentar" | "nao" | "nao_achei" | "frase";

export function lerCampoSecreto(texto: string): NoCampoSecreto {
  const t = texto.trim();
  const n = t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const palavras = n ? n.split(" ") : [];
  // Só palavras de letras, separadas por espaço ("tentar de novo"), ou uma palavra só ("ok!"). "abc-def" junto não é frase.
  const soPalavras = palavras.length > 0 && palavras.every((p) => /^[a-z]+$/.test(p)) && (palavras.length === 1 || /\s/.test(t));
  if (soPalavras) {
    if (/\b(ajuda|ajude|ajudar|socorro|suporte|pessoa|help|explica|duvida)\b/.test(n)) return "ajuda";
    if (/^nao (sei|achei|acho|encontrei|tenho)\b|\bnao (sei|achei|encontrei) (a )?chave\b|^onde (fica|esta|acho)\b/.test(n)) return "nao_achei";
    if (/^(nao|n|voltar|volta|volto|sair|cancelar|cancela|depois|parar|desisto|agora nao|mais tarde)\b/.test(n)) return "nao";
    if (/\b(tent\w*|de novo|denovo|ok|okay|sim|s|pode|colar|cola|colei|vamos|bora|pronto|certo|beleza|blz|entendi|obrigad[oa]|valeu|ta|ta bom)\b/.test(n)) return "tentar";
    if (palavras.length > 1) return "frase";
  }
  return t.length < TAMANHO_MINIMO_DA_CHAVE ? "curta" : "chave";
}

/** O texto parece um link (https://…, www.…)? */
export function pareceLink(texto: string): string | null {
  const t = texto.trim();
  if (/\s/.test(t)) return null;
  if (/^https?:\/\/[^\s]+\.[^\s]+/i.test(t)) return t.replace(/^http:\/\//i, "https://");
  if (/^www\.[^\s]+\.[^\s]+/i.test(t)) return `https://${t}`;
  return null;
}

/* ---------- o campo entende tudo (15/11) ---------- */

export { pareceSegredo };

/**
 * O que a conversa mostra do que ele mandou: cada chave vira "••••••••".
 * `chaves`: as que ela já guardou na memória (mascaradas mesmo curtas).
 */
export const mascararChaves = mascararSegredos;

/** O que veio numa mensagem só: o nome (ou a frase), os links do manual, as chaves e se é uma pergunta. */
export interface EntradaLida {
  /** O texto sem os links, sem as chaves e sem as palavras que só apresentavam os dois ("o manual é", "chave:"). */
  resto: string;
  /** Os links do manual, sem a chave que viesse na consulta (`?token=…`): é o que pode ir para a `jornada`. */
  links: string[];
  chaves: string[];
  /** Uma pergunta sobre o passo ("o que é isso?", "não entendi", "como assim?"). */
  pergunta: boolean;
}

const sem = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Onde estava um link ou uma chave, no meio da frase (some no fim). */
const MARCA = "\u0001";

/**
 * Palavras que só apresentam o link ou a chave, coladas antes dele ("o manual
 * é ⟨link⟩", "e a chave é ⟨chave⟩", "token: ⟨chave⟩"). Só saem quando vêm
 * logo antes do que apresentam: "Doc Manager, o manual é https://…" fica "Doc Manager".
 */
const APRESENTA = new RegExp(
  `(?:^|[\\s,;])(?:e\\s+)?(?:(?:o|a|os|as|meu|minha|segue|aqui|eis)\\s+){0,2}`
    + `(?:link|links|manual|manuais|chave|chaves|token|tokens|api|documentacao|doc|docs|senha|key|secret|endereco)`
    + `(?:\\s+(?:de\\s+acesso|da\\s+api|de\\s+conexao|do\\s+sistema|dele|dela|deles))?`
    + `(?:\\s*(?:e|eh|:|=|-))?\\s*(?=${MARCA})`,
  "g",
);

/** "o manual do Nuvem Gestão é ⟨link⟩": o começo que só apresenta sai, e fica o nome. */
const COMECO_QUE_APRESENTA = /^(?:(?:o|a|os|as|meu|minha|segue|aqui|eis)\s+){0,2}(?:link|links|manual|manuais|chave|chaves|token|tokens|api|documentacao|docs)\s+(?:do|da|de|dos|das)\s+/g;

/** Uma pergunta sobre o que ela disse: termina em "?" ou usa um jeito comum de não ter entendido. */
export function ehPergunta(texto: string): boolean {
  const t = texto.trim();
  if (!t) return false;
  if (t.endsWith("?")) return true;
  return /\b(o que (e|eh|significa|seria|quer dizer)|oq e|oque e|nao entendi|nao entendo|como assim|como faco|onde fica|cade|pra que serve|para que serve|que isso|nao sei o que)\b/.test(sem(t));
}

/**
 * Tira de `texto` os trechos que casam com `padrao` numa cópia sem acento e em
 * minúsculas, letra a letra (os índices valem no original).
 */
function tirarSemAcento(texto: string, padrao: RegExp): string {
  const letras = Array.from(texto);
  const copia = letras.map((c) => {
    const s = sem(c);
    return s.length === 1 ? s : "?";
  }).join("");
  let saida = letras;
  for (const m of [...copia.matchAll(padrao)].reverse()) {
    const ini = m.index ?? 0;
    saida = [...saida.slice(0, ini), " ", ...saida.slice(ini + Array.from(m[0]).length)];
  }
  return saida.join("");
}

/**
 * O link sem os valores da consulta que parecem segredo (`?token=…` sai;
 * `?secao=clientes` fica). Com a chave no caminho ("/v1/<chave>/clientes"),
 * null: o endereço não serve de manual e não vai para lugar nenhum.
 */
function linkSemSegredo(link: string): string | null {
  if (segredosNoCaminho(link).length) return null;
  try {
    const u = new URL(link);
    // O fragmento (#…) não serve para ler o manual e pode trazer a chave; o usuário e a senha do link, também.
    u.hash = "";
    u.username = "";
    u.password = "";
    for (const [k, v] of [...u.searchParams.entries()]) if (pareceSegredo(v) || pareceSegredo(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return segredosNoLink(link).length ? link.split(/[?#]/)[0] : link;
  }
}

/**
 * Lê uma mensagem inteira: os links (o manual), as chaves (escondidas na
 * conversa e nunca nome de sistema) e o resto. Quem já sabe pode mandar tudo
 * de uma vez ("Nuvem Gestão, o manual é https://… e a chave é …"); a
 * assistente pula o que já recebeu. A chave que vier na consulta de um link
 * vira chave, e o link fica sem ela.
 */
export function lerEntrada(texto: string): EntradaLida {
  const original = texto.normalize("NFC");
  // Telefone, CPF e CNPJ ficam escondidos na conversa, mas nunca viram a chave sozinhos.
  const chaves = segredosDoTexto(original).filter((c) => !pareceDocumentoOuTelefone(c));
  const links: string[] = [];
  let resto = original;
  for (const m of original.matchAll(/(?:https?:\/\/|www\.)[^\s<>"']+/gi)) {
    const { link, resto: grudado } = cortarLink(m[0]);
    for (const l of extrairLinks(link)) {
      const limpo = linkSemSegredo(l);
      if (limpo && !links.includes(limpo)) links.push(limpo);
    }
    resto = resto.split(m[0]).join(` ${MARCA} ${grudado} `);
  }
  // As mais compridas primeiro: uma chave nunca deixa pedaço de outra no nome.
  for (const c of [...chaves].sort((a, b) => b.length - a.length)) resto = resto.split(c).join(` ${MARCA} `);
  if (links.length || chaves.length) {
    // "token=⟨chave⟩", "OMIE_APP_KEY=⟨chave⟩": o nome da variável também só apresentava a chave.
    resto = resto.replace(new RegExp(`[A-Za-z_][\\w-]*=\\s*(?=\\s*${MARCA})`, "g"), " ");
    resto = tirarSemAcento(resto, APRESENTA);
    resto = resto.split(MARCA).join(" ").replace(/\s+/g, " ").trim();
    resto = tirarSemAcento(resto, COMECO_QUE_APRESENTA);
  }
  resto = resto.split(MARCA).join(" ").replace(/\s+/g, " ").replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, "").trim();
  // Sobrou um conectivo nas pontas ("Nuvem Gestão e", "Nuvem Gestão é"): sai.
  resto = resto.replace(/(?:\s+(?:e|é|eh|do|da|de))+$/i, "").replace(/^(?:(?:e|é|do|da|de)\s+)+/i, "").replace(/[\s,;:-]+$/, "").trim();
  return { resto, links, chaves, pergunta: ehPergunta(resto) };
}

/* ---------- "Ver detalhes" do cartão de erro ---------- */

/** Um passo do registro do executor (`TracePasso` em supabase/functions/_shared/receita.ts), só o que o detalhe usa. */
interface PassoDoRegistro {
  metodo?: string;
  url?: string;
  status?: number | null;
  resposta?: string | null;
  erro?: string | null;
}

const cortar = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

/** O endereço sem a consulta (`?…`): o host e o caminho. */
function semConsulta(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return url.split("?")[0];
  }
}

/** "10:42", na hora de Brasília. */
function hora(d: Date): string {
  return d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
}

/**
 * O lado técnico de uma falha, para "Ver detalhes": o último passo do registro
 * que falhou ("O sistema respondeu 500 em app.omie.com.br/…" e o começo da
 * resposta) ou, sem registro, o que o servidor disse; e a hora. Toda chave que
 * aparecer vira a máscara, também no endereço; `chaves`: as que a conversa tem
 * na memória, mascaradas primeiro (mesmo curtas). Null quando não há nada técnico.
 */
export function detalheDoErro(p: { trace?: unknown[] | null; erro?: string | null; status?: number | null; agora?: Date; chaves?: readonly string[] }): string | null {
  const chaves = p.chaves ?? [];
  const partes: string[] = [];
  const passos = (Array.isArray(p.trace) ? p.trace : []).filter((t): t is PassoDoRegistro => !!t && typeof t === "object");
  const falhou = [...passos].reverse().find((t) => (typeof t.status === "number" && t.status >= 400) || !!t.erro);
  if (falhou) {
    const onde = falhou.url ? mascararSegredos(semConsulta(falhou.url), chaves) : null;
    const status = typeof falhou.status === "number" ? ` respondeu ${falhou.status}` : " respondeu";
    if (onde || typeof falhou.status === "number") partes.push(`O sistema${status}${onde ? ` em ${onde}` : ""}`);
    const corpo = String(falhou.resposta ?? falhou.erro ?? "").replace(/\s+/g, " ").trim();
    if (corpo) partes.push(cortar(mascararSegredos(corpo, chaves), 200));
  } else {
    if (typeof p.status === "number") partes.push(`O servidor respondeu ${p.status}`);
    const erro = p.erro?.replace(/\s+/g, " ").trim();
    if (erro) partes.push(cortar(mascararSegredos(erro, chaves), 200));
  }
  if (!partes.length) return null;
  partes.push(`Hora: ${hora(p.agora ?? new Date())}`);
  return partes.join(" · ");
}
