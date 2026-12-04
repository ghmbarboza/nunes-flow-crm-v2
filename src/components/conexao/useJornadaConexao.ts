import { useCallback, useEffect, useRef, useState } from "react";
import type { AcaoDoGuia, ConteudoConexao, EscolhaGanhos, MensagemDaConversa, OpcaoResposta, PassoDoGuia, PerguntaDoCompositor } from "@/components/conversa";
import type { EstadoSimbolo } from "@/components/via/simbolo";
import { AJUDA_VIVER_DE_IA, linkDoWhatsAppDaAjuda, type ContatoDaAjuda } from "@/lib/ajuda";
import { SISTEMAS, eventosLiberados, mensagemParaOSuporte, sistemaPorId, sistemaPorNome, type AcaoFazer } from "@/lib/sistemas";
import { interpretarFerramenta, tipoDaFerramenta } from "@/lib/ferramentaExterna";
import { linksDoManual } from "@/lib/manuaisConhecidos";
import { guiaDoSistema } from "@/lib/guias";
import { enderecoDeVolta } from "../../../supabase/functions/_shared/conexaoOauth.ts";
import { guiaDeAcesso, guiaDoManual, minutosDoSistema, type GuiaDeAcesso, type ParteDoGuia } from "./guiasDeAcesso";
import {
  coladoPerdido, detalheDoErro, ehPergunta, fraseDaConferencia, lerCampoSecreto, lerEntrada, lerJornada, mascararChaves, NOME_TEXTO_COLADO,
  novaJornada, paraGravar, pareceLink, PASSOS_VISIVEIS, passoVisivel, resumoDaConferencia, semTextoColado, servicoDoCofre,
  type ChaveDaAnalise, type DocumentoDoManual, type DominioAprovado, type EstadoJornada, type PassoVisivel,
} from "./jornada";
import { ErroDeLeitura, lerTextoDoManual, MAX_BYTES_MANUAL, TIPOS_DO_MANUAL } from "./lerArquivo";
import { DATA_OU_HORA, pareceDocumentoOuTelefone, pareceEnderecoOuEmail } from "@/lib/segredo";
import {
  ErroServico, feitaPelaConversa, type LinhaConexao, type Receita, type ResultadoAnalise, type ResultadoConferencia, type ResultadoFinalizacao,
  type ServicosConexao,
} from "./servicos";
import {
  PASSOS_DA_BARRA, TEXTOS, TEXTOS_MANUAL_ILEGIVEL, erroPorMotivo, explicarDeNovo as textoDeNovo, falaDoArquivo,
  mensagemDoAplicativoParaOSuporte, mensagemNaoDeixa, ondeParou, type ErroDaConversa, type MotivoDoErro, type OpcoesDoErro,
} from "./textos";

/**
 * A conversa de conectar o sistema da empresa, em 3 passos para quem vê (1 Seu
 * sistema, 2 Acesso, 3 Conferência) e nos passos internos de sempre no estado
 * salvo (abertura, sistema, manual, ganhos, chave, conferir, fim: quem parou no
 * meio retoma sem perder nada). Um roteiro só, escrito em ordem, que fala,
 * mostra cartões e espera o toque ou o texto da pessoa. O progresso vai para a
 * coluna `jornada` da linha (com espera de ~800 ms, abaixo de 220 KB, nunca com
 * a chave; juntado com as chaves que o servidor grava ali) e a conversa retoma
 * dele: "Bem-vindo de volta, Almir. Paramos no acesso do Omie, na parte 3 de 4."
 *
 * Um caminho só, que se adapta (doc de 15/11): o campo entende tudo a qualquer
 * hora (nome, link do manual, chave e pergunta; `lerEntrada`), a chave nunca
 * aparece em claro nem vira nome, o que já chegou não é pedido de novo, e a
 * assistente desacelera sozinha (dois erros no mesmo ponto, uma pergunta, ou
 * 4 minutos parada num cartão).
 *
 * Quem faz o quê no servidor: o passo 1 cria ou reaproveita a linha; no acesso,
 * `analisar` (catálogo direto, sem fala; outro sistema: o link colado, a lista
 * de manuais conhecidos ou `procurar_manual`; sem manual, a mensagem ao
 * suporte), `conexao preparar` (receita recusada: até 2 correções), as
 * `liberacoes` padrão (só leitura) e `store-api-key` (ou `conexao-oauth
 * iniciar`); na conferência, `conexao conferir` (até 2 correções automáticas),
 * a pergunta do que a IA faz e `conexao ativar`.
 *
 * Linha já `conectada` (achada pelo id ou no passo 1): nunca passa por
 * `preparar` sem o dono pedir. Ela oferece conferir de novo, trocar a chave,
 * mudar o que a IA faz, desconectar ou voltar (a conexão feita pelo Studio: só
 * conferir). Linha `desconectada`: "Conectar de novo". Sem a tabela no banco, a
 * conversa diz que a parte ainda está sendo preparada. Nenhuma falha prende:
 * todo erro tem "Tentar de novo" e "Pedir ajuda", e uma exceção inesperada
 * vira o cartão de erro.
 */

export interface MensagemConexao extends MensagemDaConversa {
  conteudo?: ConteudoConexao;
}

/** O que a pessoa fez: escreveu, ou tocou num cartão. */
export type Entrada =
  | { tipo: "texto"; valor: string }
  | { tipo: "sistema"; id: string }
  | { tipo: "opcao"; valor: string }
  | { tipo: "ganhos"; escolha: EscolhaGanhos }
  | { tipo: "arquivo"; arquivo: File }
  | { tipo: "acao_erro" }
  | { tipo: "guia"; acao: AcaoDoGuia };

/**
 * Respostas que não seguem o roteiro: tocar abre a ajuda ou o vídeo, e a
 * conversa continua esperando o que esperava (o lembrete de "parado", o
 * "Pedir ajuda" do "Não achei").
 */
export const PEDIR_AJUDA = "__pedir_ajuda";
export const VER_VIDEO = "__ver_video";
/** O "Trocar" do painel (e da ajuda): o sistema que veio do convite não é esse. */
export const TROCAR_SISTEMA = "__trocar";
/**
 * Os três jeitos de pedir o passo a passo por partes: "Me ajuda a encontrar"
 * (na pergunta da chave), "Me mostra como" (depois de uma pergunta, de dois
 * erros ou do lembrete) e "Me mostra passo a passo" (no menu de ajuda).
 */
const ME_AJUDA = "ajuda";
const ME_MOSTRA = "como";
const PASSO_A_PASSO = "passo_a_passo";
const GUIAR: ReadonlySet<string> = new Set([ME_AJUDA, ME_MOSTRA, PASSO_A_PASSO]);
const JA_TENHO = "ja_tenho";
const FAZER_DEPOIS = "fazer_depois";
const TENTAR_DE_NOVO = "tentar";

/**
 * A volta da tela do sistema (Bling): `?oauth_state=&oauth_code=` (deu certo
 * lá; a conversa termina com `conexao-oauth finalizar`) ou `?erro=<motivo>`.
 */
export interface RetornoDaAutorizacao {
  state: string | null;
  code: string | null;
  erro: string | null;
}

export interface OpcoesJornada {
  servicos: ServicosConexao;
  orgId: string;
  ferramentaId: string | null;
  /** Primeiro nome de quem conecta. */
  nome: string | null;
  empresa: string | null;
  /** A volta da tela do sistema (`&oauth_state=&oauth_code=` ou `&erro=<motivo>`). */
  retorno?: RetornoDaAutorizacao | null;
  /** Só começa quando o chat abriu. */
  iniciar: boolean;
  /** Pausa de "digitando" por fala (ms). 0 nos testes. */
  atraso?: number;
  /** Espera antes de gravar a jornada (ms). */
  esperaGravacao?: number;
  /** "O sistema pediu para esperarmos": quanto ela espera antes de tentar de novo (ms). */
  esperaNovaTentativa?: number;
  /** O contato da equipe: sem número, nenhuma fala promete uma pessoa. */
  contato?: ContatoDaAjuda;
  /** A linha da conexão mudou (passo 1): a página põe o id no endereço. */
  aoTrocarFerramenta?: (id: string) => void;
  /** A página tira `oauth_state`, `oauth_code` e `erro` do endereço. */
  aoLimparRetorno?: () => void;
  aoTerminar: () => void;
  /** Sair para outra tela da plataforma (a planilha vai para a importação). Sem ela, vale `aoTerminar`. */
  aoIrPara?: (rota: string) => void;
  /** "Ver em vídeo" (no passo a passo, no lembrete ou na ajuda): a tela abre o guia em vídeo do sistema. */
  aoPedirVideo?: () => void;
  /** Quanto tempo parado num cartão antes do lembrete "Está tudo certo por aí?" (ms). 0 desliga. */
  esperaParado?: number;
  /** É celular: no aplicativo do Bling, ela sugere fazer pelo computador. */
  celular?: boolean;
  agora?: () => Date;
}

export interface ItemDoPainelConexao {
  passo: PassoVisivel;
  rotulo: string;
  valor: string | null;
}

class Cancelado extends Error {}
/** Ele tocou em "Trocar": o roteiro volta ao passo 1, perguntando o sistema. */
class Troca extends Error {}

type FalhaConferencia = Extract<ResultadoConferencia, { ok: false }>;
type ModoDoManual = "nao_achei" | "retomada" | "outro_manual" | "catalogo" | "nao_deixa" | "direto";
type ManualRecebido = { fonte: "colado" | "link" | "arquivo"; documentos: DocumentoDoManual[] };
/** A leitura do manual, ou os links que ele colou no meio dela (a leitura vira a desses links). */
type Leitura = ResultadoAnalise | { ok: false; motivo: "rede" | "outro" } | { ok: false; motivo: "links"; links: string[] };
/** Um campo da chave: `nome` no cofre, `rotulo` como o sistema chama. */
type CampoDoAcesso = { nome: string; rotulo: string };

const normalizar = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const SIM = /^(sim|s|isso|e sim|e esse|esse|ok|certo|pode|claro|uhum|aham|exato|e o|e ele|vamos|bora|liberar|libera|confirmo|confirmar|pronto)\b/;
const OUTRO = /\b(nao|outro|outra)\b/;
const NAO = /^(nao|n|agora nao|depois|cancela|cancelar)\b/;
const TENTAR = /\b(tent|de novo|sim|ok|pode|vamos|colar|enviar|entrar)/;
const AJUDA = /\b(ajuda|pessoa|socorro|suporte)\b/;
const NAO_SEI = /\b(nao sei|sei la|nao lembro|nao tenho certeza)\b/;
/** Na pergunta da chave: ele quer o passo a passo (não tem, não sabe onde fica). */
const QUER_GUIA = /\b(nao (tenho|sei|achei|acho|encontrei|encontro|lembro)|onde (fica|esta|acho|encontro)|cade|me ajuda|ajuda a (encontrar|achar)|me mostra|mostra como|passo a passo|como (faco|acho|pego|crio))\b/;
/** Na pergunta da chave: ele já tem. */
const JA_TEM = /^(ja tenho|tenho|tenho sim|sim|ja|ja sei)\b/;
/** "Agora não" escrito (no custo e na pergunta do que a IA faz). */
const DEPOIS = /\b(depois|agora nao|mais tarde|outra hora|amanha)\b/;
/**
 * "Fazer depois" escrito no acesso: só o texto curto que começa assim. "depois"
 * no meio de uma frase ("a App Secret só aparece depois de tocar em exibir") não é saída.
 */
const FAZER_DEPOIS_ESCRITO = /^(fazer depois|depois|mais tarde|agora nao|outra hora)\b/;
const MAX_FAZER_DEPOIS_ESCRITO = 30;
const pedeFazerDepois = (n: string) => n.length <= MAX_FAZER_DEPOIS_ESCRITO && FAZER_DEPOIS_ESCRITO.test(n);
/** No passo a passo: "pronto" escrito numa parte sem campo. */
const PRONTO_ESCRITO = /^(pronto|ok|okay|feito|fiz|foi|ja fiz|consegui|achei|proximo|seguinte|continuar|continua|certo|beleza|blz|sim|ta)\b/;
/** No passo a passo: "não achei" escrito. */
const NAO_ACHEI = /\b(nao (achei|acho|encontrei|encontro|aparece|apareceu)|cade)\b/;
/** No botão "Entrar com o {sistema}": ele escreveu que quer colar o aplicativo (o Client ID e o Secret) de novo. */
const COLAR_DE_NOVO = /\b(colar|cola|recolar|client|secret)\b|\b(aplicativo|app) de novo\b/;
/** "planilha" escrito no cartão de erro só vale como o botão em texto curto (um manual colado pode citar planilha). */
const MAX_PEDIDO_ESCRITO = 60;
/** Texto mais curto que isto é uma mensagem dele: a chave que vier nele é a dele. Mais comprido é um manual (os exemplos não são a chave). */
const MAX_MENSAGEM = 200;
const MOTIVOS_QUE_CORRIGE: readonly MotivoDoErro[] = ["receita_invalida", "nao_encontrado", "recusou_dados"];
const MOTIVOS_DA_VOLTA: readonly MotivoDoErro[] = ["credenciais_recusadas", "sem_aplicativo", "recusou", "expirou", "outra_pessoa", "rede", "sem_permissao"];
/** Na volta, estes têm remédio próprio ("Colar de novo", "Entrar de novo"); os outros, "Tentar de novo". */
const VOLTA_COM_ACAO_PROPRIA: readonly MotivoDoErro[] = ["credenciais_recusadas", "sem_aplicativo", "expirou"];
/** A importação de planilha, já na aba do arquivo (Contatos não abre o importador sozinho). */
export const ROTA_DA_PLANILHA = "/settings/importacao?secao=arquivo";
/** Os dois campos do aplicativo próprio: o JSON do cofre que o `conexao-oauth` lê. */
const CAMPOS_DO_APLICATIVO: readonly CampoDoAcesso[] = [{ nome: "client_id", rotulo: "Client ID" }, { nome: "client_secret", rotulo: "Client Secret" }];
/** A chave de um campo só (sem `campos` no catálogo nem no manual): vai pura para o cofre. */
const CHAVE_INTEIRA: CampoDoAcesso = { nome: "_", rotulo: "chave" };
const MAX_CORRECOES = 2;
/** Quantas vezes ela espera sozinha quando o sistema pede ("pediu_espera") antes de mostrar o erro. */
const MAX_ESPERAS = 3;
const MASCARA = "••••••••";

/** A pausa de "digitando" de uma fala: mais longa para fala longa, com teto. */
const pausaDe = (texto: string, base: number) => (base <= 0 ? 0 : Math.min(base * 2.2, base * 0.6 + texto.length * 9));

const ehMotivo = (e: unknown, motivo: MotivoDoErro) => e instanceof ErroServico && e.motivo === motivo;
/** A tabela não existe no banco (a migration não chegou). */
const semTabelaNo = (e: unknown) => ehMotivo(e, "sem_tabela");
/** Só os hosts e a assinatura que existem: o pedido não leva campo vazio. */
const soODominio = (d: DominioAprovado): DominioAprovado => ({
  ...(d.hosts ? { hosts: d.hosts } : {}),
  ...(d.assinatura ? { assinatura: d.assinatura } : {}),
});

/** O `erro=` (ou o motivo do `finalizar`) da volta da tela do sistema, como motivo da conversa. */
const motivoDaVolta = (erro: string | null): MotivoDoErro =>
  MOTIVOS_DA_VOLTA.includes(erro as MotivoDoErro) ? (erro as MotivoDoErro) : "autorizacao_negada";
/** O cartão da volta que não deu certo: a fala do motivo, com "Tentar de novo" (abre a tela outra vez) ou o remédio próprio. */
const erroDaVolta = (motivo: MotivoDoErro, sistema: string): ErroDaConversa => {
  const erro = erroPorMotivo(motivo, sistema, { autorizacao: true });
  return VOLTA_COM_ACAO_PROPRIA.includes(motivo) ? erro : { ...erro, acao: TEXTOS.tentarDeNovo };
};
/** O endereço que o Bling chama na volta (a function `conexao-oauth`), ou null sem o endereço do servidor. */
const linkDeVolta = (): string | null => enderecoDeVolta(import.meta.env.VITE_SUPABASE_URL as string | undefined);
/** O cartão do link de volta do aplicativo, ou null sem o endereço do servidor. */
const cartaoDoLinkDeVolta = (): ConteudoConexao | null => {
  const link = linkDeVolta();
  return link ? { tipo: "mensagem", titulo: TEXTOS.tituloLinkDeVolta, texto: link, rotuloCopiar: TEXTOS.copiarLink, avisoCopiado: TEXTOS.linkCopiado } : null;
};
/** O host de um endereço (com a porta, se não for a padrão), ou null. */
const hostDe = (url: unknown): string | null => {
  if (typeof url !== "string") return null;
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
};

/** "Trocar" o sistema vale do passo 2 até a chave (ou o aplicativo) ir para o cofre. */
function podeTrocarNo(j: EstadoJornada): boolean {
  return (j.passo === "manual" || j.passo === "ganhos" || j.passo === "chave") && !j.chaveGuardada && !j.appGuardado && !j.autorizando;
}

/**
 * Um bloco só que pode ser a chave inteira: sem espaço, não é link nem palavra,
 * com 8 caracteres ou mais. Endereço ("erp.tiny.com.br"), e-mail, data e hora
 * nunca são a chave.
 */
function ehChaveSolta(v: string): boolean {
  const t = v.trim();
  return !!t && !/\s/.test(t) && !pareceLink(t) && !pareceEnderecoOuEmail(t) && !DATA_OU_HORA.test(t) && !/^\p{L}+$/u.test(t) && lerCampoSecreto(t) === "chave";
}

/** Um bloco só, curto demais para ser a chave inteira (ele copiou só um pedaço). */
function ehPedacoDeChave(v: string): boolean {
  const t = v.trim();
  return !!t && !/\s/.test(t) && !pareceLink(t) && !/^\p{L}+$/u.test(t) && lerCampoSecreto(t) === "curta";
}

/**
 * As chaves de uma mensagem no campo da chave: o bloco solto, ou as que vierem
 * numa frase ("App Key: …, App Secret: …"). Numa frase, também a chave curta
 * ("a nova é Zx98Yw76Vu"): o bloco que valeria sozinho e tem número. Na ordem
 * em que aparecem.
 */
function chavesDoCampo(v: string): string[] {
  const t = v.trim();
  if (ehChaveSolta(t)) return [t];
  const achadas = [...lerEntrada(t).chaves];
  for (const pedaco of t.split(/\s+/)) {
    // A pontuação da frase em volta do bloco não é da chave.
    const bloco = pedaco.replace(/^["'“‘(]+|["'”’)]+$/g, "").replace(/[.,;:!?]+$/, "");
    if (!/\d/.test(bloco) || !ehChaveSolta(bloco) || pareceDocumentoOuTelefone(bloco)) continue;
    // Numa frase, número curto sem letra ("o pedido 12345678") é pedido, CEP ou telefone: chave só número tem 10 dígitos ou mais.
    if (!/\p{L}/u.test(bloco) && (bloco.match(/\d/g)?.length ?? 0) < 10) continue;
    if (!achadas.some((c) => c.includes(bloco) || bloco.includes(c))) achadas.push(bloco);
  }
  return achadas.sort((a, b) => t.indexOf(a) - t.indexOf(b));
}

/** O fazer que a pergunta do fim vai oferecer (lançar a venda; sem ela, cadastrar o cliente), ou null quando ela não vem. */
function fazerDaPergunta(j: EstadoJornada) {
  if (j.fazerRespondido || j.escolha?.fazer?.length) return null;
  const fazer = j.analise?.ganhos?.fazer ?? [];
  const acao = fazer.find((f) => f.acao === "lancar_venda") ?? fazer.find((f) => f.acao === "cadastrar_cliente");
  return acao && TEXTOS.perguntaFazer[acao.acao] ? acao : null;
}

/** Põe as chaves nos campos que ainda não têm valor, na ordem. */
function preencher(campos: readonly CampoDoAcesso[], valores: Record<string, string>, chaves: readonly string[]): void {
  for (const c of chaves) {
    const livre = campos.find((x) => !(x.nome in valores));
    if (!livre) return;
    valores[livre.nome] = c;
  }
}

/** O que vai para o cofre: a chave pura (um campo só) ou o JSON dos campos. */
function valorDaChave(campos: readonly CampoDoAcesso[], valores: Record<string, string>): string {
  return campos.length ? JSON.stringify(Object.fromEntries(campos.map((c) => [c.nome, valores[c.nome]]))) : valores[CHAVE_INTEIRA.nome];
}

/** As `liberacoes` gravadas na linha, como escolha. */
function liberacoesDe(bruto: unknown): EscolhaGanhos {
  const l = bruto && typeof bruto === "object" && !Array.isArray(bruto) ? (bruto as { ver?: unknown; fazer?: unknown }) : {};
  const lista = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);
  return { ver: lista(l.ver), fazer: lista(l.fazer) };
}

/** O nome que a pessoa escreveu: um sistema do catálogo, outro nome, planilha, "não sei" ou nada. */
function interpretarSistema(texto: string): { tipo: "catalogo"; sistema: NonNullable<ReturnType<typeof sistemaPorNome>> } | { tipo: "outro"; nome: string } | { tipo: "planilha" } | { tipo: "nao_sei" } | null {
  const cat = sistemaPorNome(texto);
  if (cat) return { tipo: "catalogo", sistema: cat };
  const n = normalizar(texto);
  if (NAO_SEI.test(n)) return { tipo: "nao_sei" };
  const r = interpretarFerramenta(texto);
  if (r.nome) {
    const c2 = sistemaPorNome(r.nome);
    if (c2) return { tipo: "catalogo", sistema: c2 };
    if (tipoDaFerramenta(r.nome) === "planilha") return { tipo: "planilha" };
    if (r.nome.length <= 40) return { tipo: "outro", nome: r.nome };
  }
  if (r.usa === null && !r.nome) return n.split(" ").length <= 3 && /^[\p{L}\p{N} .&-]{2,40}$/u.test(texto.trim()) && !SIM.test(n) && !OUTRO.test(n) ? { tipo: "outro", nome: texto.trim() } : null;
  return null;
}

export function useJornadaConexao(op: OpcoesJornada) {
  const [carregando, setCarregando] = useState(true);
  const [mensagens, setMensagens] = useState<MensagemConexao[]>([]);
  const [pergunta, setPergunta] = useState<PerguntaDoCompositor | null>(null);
  const [digitando, setDigitando] = useState(false);
  const [simbolo, setSimbolo] = useState<EstadoSimbolo>("acordada");
  const [ativos, setAtivos] = useState<string[]>([]);
  const [escolhidos, setEscolhidos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [jornada, setJornada] = useState<EstadoJornada>(() => lerJornada(null));
  const [ultimoErro, setUltimoErro] = useState<string | null>(null);
  const [ajudaAberta, setAjudaAberta] = useState(false);
  const [terminou, setTerminou] = useState(false);
  /** O que o campo diz enquanto ela trabalha ("Lendo o manual…"). */
  const [aguardando, setAguardando] = useState<string | null>(null);
  /** A conexão já está ligada: a faixa diz "Conectado" e o painel mostra o que já existe. */
  const [jaLigada, setJaLigada] = useState(false);
  /** A linha está desligada e ele ainda não pediu "Conectar de novo": nada diz "pronto" nem "liberado". */
  const [desligada, setDesligadaNaTela] = useState(false);
  /** A conversa aceita "Me mostra passo a passo" agora (a pergunta da chave, ou os campos dela). */
  const [podePassoAPasso, setPodePassoAPasso] = useState(false);

  const opRef = useRef(op);
  opRef.current = op;
  /**
   * As chaves que ele mandou nesta visita. Só na memória: nunca vão para a
   * `jornada`, e quem recarrega cola de novo. Servem para esconder a chave em
   * tudo o que a conversa mostra (também as curtas).
   */
  const chavesNaMemoria = useRef<string[]>([]);
  const vivo = useRef(0);
  const espera = useRef<{
    aceita: Set<Entrada["tipo"]>;
    resolver: (e: Entrada) => void;
    rejeitar: (e: unknown) => void;
    remedio?: ErroDaConversa["remedio"];
    /** Tira a espera sem resolver (a busca terminou antes de ele mandar algo). */
    largar: () => void;
  } | null>(null);
  const jRef = useRef<EstadoJornada>(jornada);
  const linhaId = useRef<string | null>(null);
  /** Depois do fim (linha `conectada`), a jornada não é mais gravada: o servidor grava nela. */
  const semGravar = useRef(false);
  const desligadaRef = useRef(false);
  /** Ele tocou em "Trocar" enquanto ela trabalhava: a próxima espera volta ao passo 1. */
  const trocaPedida = useRef(false);
  /** "Me mostra passo a passo" (no menu) tocado durante uma fala: vale na próxima espera da pergunta da chave ou dos campos. */
  const passoAPassoPedido = useRef(false);
  const timerGravar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const seq = useRef(0);
  const grupo = useRef(0);

  const novoId = () => `m${++seq.current}`;
  const temPessoa = () => !!linkDoWhatsAppDaAjuda("oi", opRef.current.contato ?? AJUDA_VIVER_DE_IA);
  const setDesligada = (v: boolean) => {
    desligadaRef.current = v;
    setDesligadaNaTela(v);
  };

  /* ---------- gravar a jornada ---------- */

  const gravarJa = useCallback(async () => {
    if (timerGravar.current) {
      clearTimeout(timerGravar.current);
      timerGravar.current = null;
    }
    const id = linhaId.current;
    if (!id || semGravar.current) return;
    try {
      await opRef.current.servicos.gravarLinha(id, { jornada: paraGravar({ ...jRef.current, atualizado_em: new Date().toISOString() }) });
    } catch (e) {
      console.warn("Não deu para guardar onde a conversa parou.", e);
    }
  }, []);

  const salvar = useCallback((patch: Partial<EstadoJornada> = {}) => {
    jRef.current = { ...jRef.current, ...patch };
    setJornada(jRef.current);
    if (!linhaId.current || semGravar.current) return;
    if (timerGravar.current) clearTimeout(timerGravar.current);
    timerGravar.current = setTimeout(() => { void gravarJa(); }, opRef.current.esperaGravacao ?? 800);
  }, [gravarJa]);

  /** Muda só na tela, sem gravar (a linha já ligada). */
  const local = useCallback((patch: Partial<EstadoJornada>) => {
    jRef.current = { ...jRef.current, ...patch };
    setJornada(jRef.current);
  }, []);

  /*
   * A volta do Bling com `oauth_state`: o código vale só 30 segundos, então
   * `conexao-oauth finalizar` sai já na montagem, antes de ler a linha e sem
   * esperar o voo do símbolo nem a abertura do chat. O roteiro espera esta
   * promessa quando chega à volta. O endereço perde o `state`, o `code` e o
   * `erro` na hora (recarregar não tenta de novo um código já usado).
   */
  const finalizacao = useRef<Promise<ResultadoFinalizacao> | null>(null);
  const finalizacaoPedida = useRef(false);
  useEffect(() => {
    if (finalizacaoPedida.current) return;
    finalizacaoPedida.current = true;
    const r = opRef.current.retorno;
    if (!r) return;
    if (r.state && r.code) {
      finalizacao.current = opRef.current.servicos
        .finalizarAutorizacao({ state: r.state, code: r.code })
        .catch((): ResultadoFinalizacao => ({ ok: false, motivo: "outro" }));
    }
    opRef.current.aoLimparRetorno?.();
  }, []);

  // Saiu da tela com gravação pendente: grava já.
  useEffect(() => () => {
    vivo.current++;
    espera.current?.rejeitar(new Cancelado());
    timers.current.forEach(clearTimeout);
    if (timerGravar.current) void gravarJa();
  }, [gravarJa]);

  /* ---------- falar, mostrar, esperar ---------- */

  const adicionar = useCallback((m: Omit<MensagemConexao, "id" | "grupo">) => {
    const id = novoId();
    setMensagens((ms) => [...ms, { ...m, id, grupo: `g${grupo.current}` }]);
    return id;
  }, []);

  const atualizarConteudo = useCallback((id: string, conteudo: ConteudoConexao) => {
    setMensagens((ms) => ms.map((m) => (m.id === id ? { ...m, conteudo } : m)));
  }, []);

  const tocar = useCallback((idMensagem: string | null, entrada: Entrada) => {
    // Fora do roteiro: a ajuda e o vídeo abrem, e a conversa continua esperando o que esperava.
    if (entrada.tipo === "opcao" && entrada.valor === PEDIR_AJUDA) { setAjudaAberta(true); return; }
    if ((entrada.tipo === "opcao" && entrada.valor === VER_VIDEO) || (entrada.tipo === "guia" && entrada.acao === "video")) {
      opRef.current.aoPedirVideo?.();
      return;
    }
    if (entrada.tipo === "opcao" && entrada.valor === TROCAR_SISTEMA) {
      // Só enquanto nada foi guardado (nem a chave, nem o aplicativo): a espera de agora vira o passo 1.
      if (semGravar.current || desligadaRef.current || !linhaId.current || !podeTrocarNo(jRef.current)) return;
      setAjudaAberta(false);
      // Com uma espera, a Troca sai agora; sem ela (ela fala ou trabalha), fica pedida para o próximo ponto que confere.
      if (espera.current) {
        trocaPedida.current = false;
        espera.current.rejeitar(new Troca());
      } else {
        trocaPedida.current = true;
      }
      return;
    }
    const e = espera.current;
    if (!e || !e.aceita.has(entrada.tipo)) return;
    if (entrada.tipo === "acao_erro" && e.remedio === "falar") {
      setAjudaAberta(true);
      return;
    }
    if (idMensagem && (entrada.tipo === "sistema" || entrada.tipo === "opcao")) {
      const valor = entrada.tipo === "sistema" ? entrada.id : entrada.valor;
      setEscolhidos((x) => ({ ...x, [idMensagem]: valor }));
    }
    e.resolver(entrada);
  }, []);

  const enviarTexto = useCallback((valor: string) => tocar(null, { tipo: "texto", valor }), [tocar]);

  const mudarGanhos = useCallback((escolha: EscolhaGanhos) => salvar({ escolha }), [salvar]);

  /* ---------- ajuda (fora do roteiro) ---------- */

  const nomeDoSistema = () => jRef.current.sistema?.nome ?? null;

  const explicarDeNovo = useCallback(() => {
    const j = jRef.current;
    const cat = sistemaPorId(j.sistema?.id);
    const autorizacao = (cat?.chave.modo ?? j.analise?.chave.modo) === "autorizacao";
    adicionar({ de: "plataforma", texto: textoDeNovo(j.passo, nomeDoSistema(), autorizacao, !!j.ativada || semGravar.current, !!fazerDaPergunta(j)) });
    // No aplicativo próprio, o link de volta de novo (o Bling pede no aplicativo; a fala promete mostrar).
    if (autorizacao && j.passo === "chave") {
      const s = nomeDoSistema() ?? cat?.nome ?? "sistema";
      const link = cartaoDoLinkDeVolta();
      if (link) {
        adicionar({ de: "plataforma", texto: TEXTOS.linkDeVolta(s) });
        adicionar({ de: "plataforma", conteudo: link });
      } else {
        adicionar({ de: "plataforma", texto: TEXTOS.semLinkDeVolta });
      }
    }
    setAjudaAberta(false);
  }, [adicionar]);

  const textoDoSuporte = useCallback(() => {
    const j = jRef.current;
    const s = nomeDoSistema() ?? "sistema";
    const autorizacao = (sistemaPorId(j.sistema?.id)?.chave.modo ?? j.analise?.chave.modo) === "autorizacao";
    // No aplicativo próprio, do acesso em diante, o que falta é o aplicativo (não a chave nem o manual).
    if (autorizacao && (j.passo === "chave" || j.passo === "conferir" || j.passo === "fim")) {
      return mensagemDoAplicativoParaOSuporte({ sistema: s, empresa: opRef.current.empresa, nome: opRef.current.nome });
    }
    return mensagemParaOSuporte({ sistema: s, empresa: opRef.current.empresa, nome: opRef.current.nome });
  }, []);

  /** A mensagem pronta para o suporte do sistema, com onde mandar e o link do suporte (quando o catálogo tem). */
  const mostrarMensagemDoSuporte = useCallback((texto?: string) => {
    const s = nomeDoSistema();
    if (!s) return;
    const cat = sistemaPorId(jRef.current.sistema?.id);
    adicionar({ de: "plataforma", conteudo: { tipo: "mensagem", titulo: `Mensagem para o suporte do ${s}`, texto: texto ?? textoDoSuporte() } });
    if (cat?.suporte.como) adicionar({ de: "plataforma", texto: `Onde mandar: ${cat.suporte.como}` });
    if (cat?.suporte.link) adicionar({ de: "plataforma", conteudo: { tipo: "link", url: cat.suporte.link, rotulo: `Abrir o suporte do ${s}` } });
    setAjudaAberta(false);
  }, [adicionar, textoDoSuporte]);

  /* ---------- o roteiro ---------- */

  useEffect(() => {
    if (!op.iniciar) return;
    const rodada = ++vivo.current;
    const checar = () => { if (vivo.current !== rodada) throw new Cancelado(); };
    const o = () => opRef.current;
    const base = () => o().atraso ?? 700;
    /** A conversa retomou: o primeiro passo do manual fala da resposta do suporte. */
    let retomou = false;
    /** Bling: depois do erro, "Entrar com o Bling" abre a tela direto, sem repetir as falas. */
    let autorizarDireto = false;
    /** O que ele mandou direto no cartão de erro (texto ou arquivo), para o passo do manual. */
    let entradaDoManual: Entrada | null = null;
    /** Os links do manual que ele mandou antes da hora (no passo 1, junto do nome). */
    let linksRecebidos: string[] = [];
    /** Ele já mandou o link do manual nesta visita: a busca não pede o link de novo. */
    let manualDaPessoa = false;
    /** As chaves que ele mandou antes da hora (no passo 1, enquanto ela procurava o manual): o acesso usa sem pedir de novo. */
    let chavesRecebidas: string[] = [];
    /** "Trocar" (ou a retomada no passo 1): ela pergunta o sistema, sem usar o que veio do convite. */
    let ignorarSugestao = false;
    /** Ela já explicou o que é a chave (ele perguntou): o começo do passo a passo não repete. */
    let explicouAChave = false;
    /** Ele aceitou o custo do sistema nesta visita (o Omie cobra pela conexão). */
    let custoAceito = false;
    /** O segundo erro mandou para o passo a passo ("Me mostra como" no cartão de erro): o acesso começa nele. */
    let guiarNaChave = false;
    /** Os erros seguidos em cada ponto ("chave"): no segundo, ela desacelera. */
    const errosNoPonto: Record<string, number> = {};
    /** Os pontos em que o lembrete "Está tudo certo por aí?" já apareceu nesta visita. */
    const lembrados = new Set<string>();

    const dormir = (ms: number) => new Promise<void>((resolver) => {
      if (ms <= 0) { resolver(); return; }
      const t = setTimeout(() => { timers.current.delete(t); resolver(); }, ms);
      timers.current.add(t);
    }).then(checar);

    /**
     * Ele tocou em "Trocar" enquanto ela falava ou trabalhava: se a troca ainda
     * vale, ela sai agora (a pedida é zerada sempre que a `Troca` é lançada).
     */
    const checarTroca = () => {
      if (!trocaPedida.current) return;
      trocaPedida.current = false;
      if (podeTrocar()) throw new Troca();
    };

    const falar = async (texto: string) => {
      checar();
      checarTroca();
      const pausa = pausaDe(texto, base());
      if (pausa > 0) {
        setDigitando(true);
        await dormir(pausa);
        setDigitando(false);
      }
      checar();
      adicionar({ de: "plataforma", texto });
    };
    const mostrar = (conteudo: ConteudoConexao) => { checar(); return adicionar({ de: "plataforma", conteudo }); };
    /**
     * O que ele mandou, como a conversa mostra: toda chave vira "••••••••"
     * (também as que ela já tem na memória). `cortar`: o texto comprido (o
     * manual colado) aparece só no começo, já sem a chave.
     */
    const pessoa = (texto: string, cortar?: number) => {
      checar();
      const visto = mascararChaves(texto, chavesNaMemoria.current);
      adicionar({ de: "voce", texto: cortar && visto.length > cortar ? `${visto.slice(0, cortar)}…` : visto });
      grupo.current++;
    };
    const trabalhar = (estado: EstadoSimbolo | null) => setSimbolo(estado ?? "acordada");
    /** Guarda na memória as chaves que vieram (nunca na `jornada`): a conversa esconde todas. */
    const guardarNaMemoria = (chaves: readonly string[]) => {
      for (const c of chaves) if (!chavesNaMemoria.current.includes(c)) chavesNaMemoria.current.push(c);
    };
    /** A chave que chegou antes da hora: escondida, e guardada para o acesso. */
    const receberChaves = (chaves: readonly string[]) => {
      guardarNaMemoria(chaves);
      for (const c of chaves) if (!chavesRecebidas.includes(c)) chavesRecebidas.push(c);
    };
    const podeTrocar = () => !semGravar.current && !desligadaRef.current && !!linhaId.current && podeTrocarNo(jRef.current);

    /**
     * O lembrete de quem ficou parado num cartão (uma vez por ponto, nesta
     * visita): `ponto` diz onde, `botoes` são as saídas dali ("Me mostra como"
     * ou "Ver em vídeo", e "Pedir ajuda").
     */
    type Parado = { ponto: string; botoes: OpcaoResposta[] };

    const esperar = (
      aceita: Entrada["tipo"][],
      cartoes: (string | null)[] = [],
      perg?: Partial<PerguntaDoCompositor>,
      remedio?: ErroDaConversa["remedio"],
      parado?: Parado,
    ) => {
      checar();
      checarTroca();
      return new Promise<Entrada>((resolver, rejeitar) => {
        let relogio: ReturnType<typeof setTimeout> | null = null;
        const parar = () => {
          if (relogio) { clearTimeout(relogio); timers.current.delete(relogio); relogio = null; }
        };
        const largar = () => {
          parar();
          espera.current = null;
          setPergunta(null);
          setAtivos([]);
        };
        espera.current = {
          aceita: new Set(aceita),
          remedio,
          rejeitar: (e) => { largar(); rejeitar(e); },
          resolver: (e) => {
            largar();
            resolver(e);
          },
          largar,
        };
        setAtivos(cartoes.filter((x): x is string => !!x));
        setPergunta(aceita.includes("texto")
          ? { turnoId: `p${++seq.current}`, obrigatorio: true, max: 500, valorInicial: "", ...perg }
          : null);
        // Parado demais neste cartão: um lembrete só, com as saídas dali.
        const ms = o().esperaParado ?? 240_000;
        if (parado && ms > 0 && !lembrados.has(parado.ponto)) {
          relogio = setTimeout(() => {
            if (relogio) timers.current.delete(relogio);
            relogio = null;
            if (vivo.current !== rodada || !espera.current) return;
            lembrados.add(parado.ponto);
            adicionar({ de: "plataforma", texto: TEXTOS.parado });
            const id = adicionar({ de: "plataforma", conteudo: { tipo: "respostas", opcoes: parado.botoes } });
            setAtivos((a) => [...a, id]);
          }, ms);
          timers.current.add(relogio);
        }
      });
    };

    /**
     * Roda `promessa` e, enquanto ela não termina, o campo fica aberto (`aceita`):
     * o que chegar primeiro ganha. Ela terminou antes: a espera sai, sem resposta.
     */
    const enquanto = async <T,>(promessa: Promise<T>, aceita: Entrada["tipo"][], perg: Partial<PerguntaDoCompositor>): Promise<{ fim: T } | { entrada: Entrada }> => {
      const fim = promessa.then((v) => ({ fim: v }));
      // A resposta pode chegar depois de ele mandar algo: a falha dela não fica solta.
      fim.catch(() => {});
      const entrada = esperar(aceita, [], perg).then((e) => ({ entrada: e }));
      entrada.catch(() => {});
      try {
        const r = await Promise.race([fim, entrada]);
        checar();
        return r;
      } finally {
        espera.current?.largar();
      }
    };

    /** As saídas do lembrete de parado: "Me mostra como" (no acesso) e "Pedir ajuda". */
    const saidasDeParado = (comPassoAPasso: boolean): OpcaoResposta[] => [
      ...(comPassoAPasso ? [{ valor: ME_MOSTRA, rotulo: TEXTOS.meMostraComo }] : []),
      { valor: PEDIR_AJUDA, rotulo: TEXTOS.pedirAjuda },
    ];
    const rotuloDoGuiar = (valor: string) => (valor === ME_AJUDA ? TEXTOS.meAjudaAEncontrar : valor === ME_MOSTRA ? TEXTOS.meMostraComo : TEXTOS.meMostraPassoAPasso);

    const j = () => jRef.current;
    const sistemaNome = () => j().sistema?.nome ?? "seu sistema";
    const catalogo = () => sistemaPorId(j().sistema?.id);
    /** O manual é o do catálogo: a falha de leitura é nossa, não do dono. */
    const doCatalogo = () => !!catalogo() && j().manual?.fonte === "catalogo";
    const ehAutorizacao = () => (catalogo()?.chave.modo ?? j().analise?.chave.modo) === "autorizacao";
    const opcoesDoErro = (extra: OpcoesDoErro = {}): OpcoesDoErro => ({ temPessoa: temPessoa(), catalogo: doCatalogo(), ...extra });
    const ferramentaId = () => {
      if (!linhaId.current) throw new ErroServico("outro", "Sem linha");
      return linhaId.current;
    };
    /** Os hosts e a assinatura da receita guardada, para o `preparar` e o `corrigir`. */
    const dominioGuardado = () => soODominio(j());
    /** Receita nova: os hosts e a assinatura dela (as da anterior não valem mais). */
    const dominioNovo = (r: DominioAprovado): Pick<EstadoJornada, "hosts" | "assinatura"> => ({ hosts: r.hosts, assinatura: r.assinatura });
    /** O lado técnico de uma falha de servidor, para "Ver detalhes". */
    const detalheDe = (e: unknown): string | undefined => {
      if (!(e instanceof ErroServico)) return undefined;
      return detalheDoErro({ erro: e.erro ?? e.message, status: e.status, agora: o().agora?.(), chaves: chavesNaMemoria.current }) ?? undefined;
    };
    /**
     * Os textos do manual lido nesta visita. Depois que a análise dá certo, o
     * texto que ele colou sai da `jornada` (pode ter uma chave no meio, D-16):
     * fica só aqui, na memória, para as correções desta visita.
     */
    let documentosLidos: DocumentoDoManual[] | null = null;
    const documentosDoManual = () => (j().manual?.documentos?.length ? j().manual!.documentos : documentosLidos ?? []);
    /** A chave como o catálogo (ou o manual lido) descreve: os campos, os passos e o plano. */
    const chaveDoAcesso = (): ChaveDaAnalise => catalogo()?.chave ?? j().analise?.chave ?? { modo: "chave", nome_no_sistema: "", passos: [] };
    const camposDaChave = (chave: ChaveDaAnalise): CampoDoAcesso[] =>
      (chave.campos ?? []).filter((c) => c?.nome).map((c) => ({ nome: c.nome, rotulo: c.rotulo }));
    /** "O que é isso?" no acesso: a explicação do passo. */
    const explicacaoDoAcesso = () => textoDeNovo("chave", sistemaNome(), ehAutorizacao());

    /**
     * Como a tela do sistema voltou: null quando a autorização foi guardada
     * (`finalizar` deu certo), senão o motivo. Espera o `finalizar` que saiu na
     * montagem, com o símbolo trabalhando.
     */
    const resultadoDaVolta = async (retorno: RetornoDaAutorizacao): Promise<string | null> => {
      if (!retorno.state) return retorno.erro ?? "outro";
      if (!finalizacao.current) return "outro";
      trabalhar("carregando");
      setAguardando(TEXTOS.terminandoAutorizacao(sistemaNome()));
      try {
        const r = await finalizacao.current;
        checar();
        return r.ok ? null : (r as Extract<ResultadoFinalizacao, { ok: false }>).motivo;
      } finally {
        trabalhar(null);
        setAguardando(null);
      }
    };

    /** Responder com botões: devolve o valor tocado ou o texto escrito (uma chave colada não aparece em claro). */
    const perguntarComBotoes = async (opcoes: OpcaoResposta[]) => {
      const id = mostrar({ tipo: "respostas", opcoes, maximo: Math.max(1, opcoes.filter((x) => !x.discreto).length) });
      const e = await esperar(["opcao", "texto"], [id]);
      if (e.tipo === "opcao") {
        pessoa(opcoes.find((x) => x.valor === e.valor)?.rotulo ?? e.valor);
        return { valor: e.valor as string | null, texto: null as string | null };
      }
      const texto = e.tipo === "texto" ? e.valor : "";
      pessoa(texto);
      return { valor: null as string | null, texto };
    };

    /** Volta para a plataforma (a conversa para aqui; o que foi feito fica guardado). */
    const sair = async (): Promise<never> => {
      await gravarJa();
      setTerminou(true);
      o().aoTerminar();
      return new Promise<never>(() => {});
    };

    /** Sai para a importação de planilha (a conversa para aqui). */
    const irParaPlanilha = async (): Promise<never> => {
      await gravarJa();
      setTerminou(true);
      const ir = o().aoIrPara;
      if (ir) ir(ROTA_DA_PLANILHA);
      else o().aoTerminar();
      return new Promise<never>(() => {});
    };

    /** "Fazer depois": ela guarda onde parou, diz como voltar e leva de volta à plataforma. */
    const fazerDepois = async (): Promise<never> => {
      await gravarJa();
      await falar(TEXTOS.fazerDepoisFala);
      await perguntarComBotoes([{ valor: "sair", rotulo: TEXTOS.voltarPlataforma, principal: true }]);
      return sair();
    };

    /**
     * O cartão de erro, esperando o toque (ou o texto "tentar de novo"). Com
     * `secreto` (a chave não foi aceita), o campo esconde o que foi colado e o
     * que ele colar ali vira a chave nova (volta como texto, sem eco em claro).
     * `detalhe`: o lado técnico, recolhido em "Ver detalhes". `desacelerar`: o
     * segundo erro no mesmo ponto; ela oferece o passo a passo ("Me mostra
     * como" volta como a opção).
     */
    const mostrarErro = async (
      erro: ErroDaConversa,
      aceitaMais: Entrada["tipo"][] = [],
      extra: { secreto?: boolean; detalhe?: string; desacelerar?: boolean } = {},
    ): Promise<Entrada> => {
      trabalhar(null);
      setAguardando(null);
      const caminho = erro.planilha ? { valor: "planilha", rotulo: TEXTOS.trazerPorPlanilha } : undefined;
      const id = mostrar({
        tipo: "erro", mensagem: erro.mensagem, acao: erro.acao || undefined,
        ...(caminho ? { extra: caminho } : {}), ...(extra.detalhe ? { detalhe: extra.detalhe } : {}),
      });
      setUltimoErro(erro.mensagem);
      const cartoes = [id];
      if (extra.desacelerar) {
        await falar(TEXTOS.aindaNaoDeu);
        // O cartão de erro já tem o botão principal e "Pedir ajuda": aqui, só o passo a passo.
        cartoes.push(mostrar({ tipo: "respostas", opcoes: [{ valor: ME_MOSTRA, rotulo: TEXTOS.meMostraComo }] }));
      }
      const perg: Partial<PerguntaDoCompositor> = extra.secreto
        ? { secreto: true, exemplo: TEXTOS.exemploChaveNova, max: 4000, testid: "conexao-campo-chave" }
        : { exemplo: erro.remedio === "voltar" ? "Escreva “voltar” ou toque no botão" : "Escreva “tentar de novo” ou toque no botão" };
      const aceita: Entrada["tipo"][] = ["acao_erro", "texto", ...(caminho || extra.desacelerar ? ["opcao" as const] : []), ...aceitaMais];
      for (;;) {
        const e = await esperar(aceita, cartoes, perg, erro.remedio);
        if (e.tipo === "opcao") {
          if (caminho && e.valor === caminho.valor) {
            pessoa(caminho.rotulo);
            return irParaPlanilha();
          }
          if (extra.desacelerar && GUIAR.has(e.valor)) {
            pessoa(rotuloDoGuiar(e.valor));
            return e;
          }
          continue;
        }
        if (e.tipo !== "texto") {
          if (e.tipo === "acao_erro") pessoa(erro.acao || TEXTOS.tentarDeNovo);
          return e;
        }
        const valor = e.valor.trim();
        if (extra.secreto && valor) {
          // A chave nova: sozinha, as partes juntas ou numa frase ("a nova é …"). Todas ficam na memória (nunca em claro).
          const chaves = chavesDoCampo(valor);
          if (chaves.length) {
            guardarNaMemoria(chaves);
            pessoa(ehChaveSolta(valor) ? MASCARA : valor);
            return { tipo: "texto", valor };
          }
          // No campo secreto, palavra comum nunca vira a chave nova (N1): ela faz o que diz.
          const tipo = lerCampoSecreto(valor);
          if (tipo === "curta") {
            pessoa(MASCARA);
            await falar(TEXTOS.parteIncompleta(sistemaNome(), null));
            continue;
          }
          if (tipo === "nao" || tipo === "nao_achei") {
            pessoa(valor);
            await falar(TEXTOS.chaveDepois);
            continue;
          }
          if (tipo === "ajuda") {
            pessoa(valor);
            setAjudaAberta(true);
            continue;
          }
          if (tipo === "tentar") {
            // "tentar", "ok", "sim": o mesmo que o botão ("Colar outra chave").
            pessoa(valor);
            return { tipo: "acao_erro" };
          }
        }
        pessoa(e.valor);
        const n = normalizar(e.valor);
        if (AJUDA.test(n)) { setAjudaAberta(true); continue; }
        if (caminho && valor.length <= MAX_PEDIDO_ESCRITO && /planilha/.test(n)) return irParaPlanilha();
        if (aceitaMais.includes("texto")) return e;
        // "Voltar" não é "tentar de novo": só "voltar"/"sair" escrito vale como o botão.
        if (erro.remedio === "voltar" ? /volt|sair|plataforma/.test(n) : TENTAR.test(n) && erro.remedio !== "falar") return { tipo: "acao_erro" };
        await falar(TEXTOS.toqueNumBotao);
      }
    };

    /** Roda a chamada; erro de servidor vira o cartão por motivo, e "Tentar de novo" repete. */
    const comTentativas = async <T,>(chamada: () => Promise<T>, motivoPadrao: MotivoDoErro): Promise<T> => {
      for (;;) {
        try {
          const r = await chamada();
          checar();
          return r;
        } catch (e) {
          if (e instanceof Cancelado || semTabelaNo(e)) throw e;
          checar();
          const motivo = ehMotivo(e, "rede") ? "rede" : motivoPadrao;
          await mostrarErro(erroPorMotivo(motivo, sistemaNome(), opcoesDoErro()), [], { detalhe: detalheDe(e) });
          setUltimoErro(null);
        }
      }
    };

    /** Sem a tabela no banco (a migration não chegou): avisa e volta para a plataforma. */
    const semTabela = async () => {
      trabalhar(null);
      setCarregando(false);
      await falar(TEXTOS.semTabela);
      await perguntarComBotoes([{ valor: "sair", rotulo: TEXTOS.voltarPlataforma, principal: true }]);
      setTerminou(true);
      o().aoTerminar();
    };

    /** Planilha não é sistema para esta conversa: explica e leva à importação de planilha. Volta quando ele usa outro sistema. */
    const planilha = async (nome: string, comOi: boolean) => {
      await falar(comOi ? `${TEXTOS.oi(o().nome)} ${TEXTOS.planilha(nome)}` : TEXTOS.planilha(nome));
      for (;;) {
        const r = await perguntarComBotoes([
          { valor: "planilha", rotulo: TEXTOS.trazerPorPlanilha, principal: true },
          { valor: "outro", rotulo: TEXTOS.usoOutroSistema },
          { valor: "sair", rotulo: TEXTOS.voltarPlataforma },
        ]);
        const n = r.texto ? normalizar(r.texto) : "";
        const valor = r.valor ?? (/planilha|trazer|contat|import|abrir/.test(n) ? "planilha" : /outr|sistema/.test(n) ? "outro" : /volt|sair|depois/.test(n) ? "sair" : null);
        if (valor === "outro") return;
        if (valor === "planilha") await irParaPlanilha();
        if (valor === "sair") await sair();
        await falar(TEXTOS.toqueNumaOpcao);
      }
    };

    /* ----- passo 1: o sistema ----- */

    /**
     * O cartão dos sistemas e o campo, que entende tudo: o nome, o link do
     * manual (fica para o passo 2) e a chave (fica na memória para o acesso; o
     * nome nunca é a chave). Devolve o escolhido (do catálogo, ou o nome de outro).
     */
    const perguntarSistema = async (fala: string): Promise<{ id: string | null; nome: string }> => {
      await falar(fala);
      const cartao = mostrar({ tipo: "sistemas", sistemas: SISTEMAS.map((s) => ({ id: s.id, nome: s.nome })) });
      let outro = false;
      for (;;) {
        const e = await esperar(
          ["sistema", "texto"], [cartao], { exemplo: TEXTOS.exemploNomeDoSistema, esconderChave: true, max: 2000 }, undefined,
          { ponto: "sistema", botoes: saidasDeParado(false) },
        );
        if (e.tipo === "sistema") {
          const cat = sistemaPorId(e.id);
          if (cat) {
            pessoa(cat.nome);
            return { id: cat.id, nome: cat.nome };
          }
          pessoa(TEXTOS.outroSistema);
          outro = true;
          await falar(TEXTOS.qualNome);
          continue;
        }
        if (e.tipo !== "texto") continue;
        const lida = lerEntrada(e.valor);
        receberChaves(lida.chaves);
        for (const l of lida.links) if (!linksRecebidos.includes(l)) linksRecebidos.push(l);
        pessoa(e.valor);
        if (!lida.resto) {
          await falar(lida.chaves.length ? TEXTOS.recebiAChave : TEXTOS.qualNome);
          continue;
        }
        if (lida.pergunta) {
          await falar(textoDeNovo("sistema", null));
          continue;
        }
        const r = interpretarSistema(lida.resto);
        if (r?.tipo === "catalogo") return { id: r.sistema.id, nome: r.sistema.nome };
        if (r?.tipo === "outro") return { id: null, nome: r.nome };
        if (r?.tipo === "planilha") {
          await falar(TEXTOS.planilhaEscrita);
          continue;
        }
        const nome = lida.resto.trim();
        if (outro && !r && nome.length >= 2 && nome.length <= 40) return { id: null, nome };
        await falar(r?.tipo === "nao_sei" ? TEXTOS.naoSabe : TEXTOS.naoEntendiSistema);
      }
    };

    /**
     * O passo 1. O sistema que veio do convite (ou do onboarding) não é
     * confirmado: as boas-vindas já dizem o porquê e o tempo, e o painel mostra
     * "Trocar". Sem ele, a primeira fala é a pergunta. Devolve a linha já ligada
     * do sistema escolhido, quando houver (nada foi gravado nela).
     */
    const passoSistema = async (sugestao: LinhaConexao | null): Promise<LinhaConexao | null> => {
      let escolhido: { id: string | null; nome: string } | null = null;
      let falouAntes = retomou || ignorarSugestao;
      const lembrado = !ignorarSugestao && sugestao ? (sistemaPorId(sugestao.sistema) ?? sistemaPorNome(sugestao.nome)) : null;
      const nomeLembrado = ignorarSugestao ? null : (lembrado?.nome ?? sugestao?.nome?.trim() ?? null);
      if (nomeLembrado && !lembrado && tipoDaFerramenta(nomeLembrado) === "planilha") {
        await planilha(nomeLembrado, !falouAntes);
        falouAntes = true;
      } else if (nomeLembrado) {
        escolhido = { id: lembrado?.id ?? null, nome: nomeLembrado };
        await falar(TEXTOS.boasVindas(o().nome, nomeLembrado, minutosDoSistema(lembrado?.id)));
      }
      /** Ele escolheu agora um sistema do catálogo: "Vamos conectar o Tiny…", depois de saber que ele não está ligado. */
      let doCatalogoAgora: string | null = null;
      if (!escolhido) {
        // "Tudo bem." só logo depois do "Trocar"; na retomada (a saudação já disse onde paramos), a pergunta curta.
        const fala = ignorarSugestao && !retomou ? TEXTOS.qualSistemaDeNovo : falouAntes ? TEXTOS.qualSistemaCurto : TEXTOS.qualSistemaComOi(o().nome);
        escolhido = await perguntarSistema(fala);
        doCatalogoAgora = sistemaPorId(escolhido.id)?.id ?? null;
      }
      ignorarSugestao = false;
      const sistema = escolhido;
      const garantida = await comTentativas(
        () => o().servicos.garantirLinha({ orgId: o().orgId, atual: sugestao, sistema: sistema.id, nome: sistema.nome }),
        "nao_gravou",
      );
      linhaId.current = garantida.id;
      o().aoTrocarFerramenta?.(garantida.id);
      if (garantida.conectada) {
        // Já ligada: nada é gravado nela; a conversa pergunta o que fazer.
        semGravar.current = true;
        if (timerGravar.current) { clearTimeout(timerGravar.current); timerGravar.current = null; }
        local({ ...lerJornada(garantida.conectada.jornada), sistema });
        return garantida.conectada;
      }
      salvar({ sistema, passo: "manual" });
      await gravarJa();
      if (doCatalogoAgora) {
        await falar(TEXTOS.vamosConectar(sistema.nome, minutosDoSistema(doCatalogoAgora)));
        if (linksRecebidos.length) {
          linksRecebidos = [];
          await falar(TEXTOS.naoPrecisoDoManual(sistema.nome));
        }
      }
      return null;
    };

    /**
     * "Trocar": o que foi feito para o outro sistema sai (nada foi para o
     * cofre), a linha fica a mesma e o passo 1 pergunta de novo.
     */
    const trocarDeSistema = async () => {
      trocaPedida.current = false;
      setAjudaAberta(false);
      setAguardando(null);
      setUltimoErro(null);
      setOcupado(false);
      setDigitando(false);
      trabalhar(null);
      pessoa(TEXTOS.trocarDeSistema);
      ignorarSugestao = true;
      chavesRecebidas = [];
      linksRecebidos = [];
      manualDaPessoa = false;
      entradaDoManual = null;
      autorizarDireto = false;
      custoAceito = false;
      explicouAChave = false;
      guiarNaChave = false;
      documentosLidos = null;
      for (const k of Object.keys(errosNoPonto)) delete errosNoPonto[k];
      // O lembrete de parado vale de novo em cada ponto do outro sistema.
      lembrados.clear();
      jRef.current = { ...novaJornada(), passo: "sistema" };
      setJornada(jRef.current);
      await gravarJa();
    };

    /* ----- passo 2: o acesso (o manual, por dentro) ----- */

    /** O campo enquanto ela procura ou lê o manual: o link colado vale como manual, a chave fica para o acesso. */
    const campoDoManual = (): Partial<PerguntaDoCompositor> => ({
      exemplo: manualDaPessoa ? TEXTOS.exemploOutroLinkDoManual : TEXTOS.exemploLinkDoManual, esconderChave: true, max: 2000, testid: "conexao-campo-busca",
    });

    /**
     * Espera a chamada com o campo aberto: chave e pergunta valem na hora (a
     * chave fica para o acesso; a pergunta recebe a explicação) e um link novo
     * troca a busca (devolve os links).
     */
    const comCampoAberto = async <T,>(chamada: Promise<T>): Promise<{ fim: T } | { links: string[] }> => {
      for (;;) {
        const r = await enquanto(chamada, ["texto"], campoDoManual());
        if ("fim" in r) return r;
        if (r.entrada.tipo !== "texto") continue;
        const valor = r.entrada.valor;
        const lida = lerEntrada(valor);
        if (valor.length < MAX_MENSAGEM) receberChaves(lida.chaves);
        else guardarNaMemoria(lida.chaves);
        pessoa(valor, 280);
        if (lida.links.length) {
          manualDaPessoa = true;
          return { links: lida.links };
        }
        if (lida.pergunta) await falar(textoDeNovo("manual", sistemaNome()));
        // Algo curto que não é link, chave nem pergunta: ela diz que ainda procura, e o que serve ali (o link, só se ainda não veio).
        else if (!lida.chaves.length && valor.trim().length < MAX_MENSAGEM) await falar(manualDaPessoa ? TEXTOS.aindaLendo : TEXTOS.aindaProcurando);
      }
    };

    /** Procura o manual (num link, ou na internet) com o campo aberto. A internet caída vira o cartão de erro (nunca "não achei"). */
    const procurarComCampo = async (s: string, url: string | null): Promise<{ documentos: DocumentoDoManual[] } | { links: string[] }> => {
      for (;;) {
        trabalhar("carregando");
        try {
          const chamada = o().servicos.procurarManual(url ? { sistema_nome: s, url } : { sistema_nome: s });
          const r = await comCampoAberto(chamada);
          if ("links" in r) return r;
          return { documentos: r.fim.encontrado ? (r.fim.documentos ?? []) : [] };
        } catch (e) {
          if (e instanceof Cancelado || e instanceof Troca) throw e;
          if (!ehMotivo(e, "rede")) return { documentos: [] };
        } finally {
          trabalhar(null);
        }
        await mostrarErro(erroPorMotivo("rede", s));
        setUltimoErro(null);
      }
    };

    /**
     * O manual de um sistema fora do catálogo, nesta ordem: o link que ele
     * colou, a lista de manuais conhecidos e a busca na internet (que só existe
     * com a chave da Anthropic da empresa). Link colado no meio da busca passa
     * na frente. Null: não achou.
     */
    const acharManual = async (s: string): Promise<{ fonte: "link" | "web"; documentos: DocumentoDoManual[] } | null> => {
      /** `achados`: o que o grupo já tinha lido antes de ser interrompido por um link colado. */
      type Grupo = { fonte: "link" | "web"; urls: (string | null)[]; achados?: DocumentoDoManual[] };
      const fila: Grupo[] = ([
        { fonte: "link", urls: linksRecebidos },
        { fonte: "web", urls: linksDoManual(s) },
        { fonte: "web", urls: [null] },
      ] as Grupo[]).filter((g) => g.urls.length > 0);
      if (linksRecebidos.length) manualDaPessoa = true;
      linksRecebidos = [];
      while (fila.length) {
        const grupo = fila.shift()!;
        const documentos: DocumentoDoManual[] = [...(grupo.achados ?? [])];
        let trocou = false;
        for (let i = 0; i < grupo.urls.length; i++) {
          const r = await procurarComCampo(s, grupo.urls[i]);
          if ("links" in r) {
            // Os links colados passam na frente; o grupo interrompido volta logo depois (se os links não servirem, a busca continua).
            fila.unshift({ fonte: "link", urls: r.links }, { fonte: grupo.fonte, urls: grupo.urls.slice(i), achados: documentos });
            trocou = true;
            break;
          }
          documentos.push(...r.documentos);
        }
        if (!trocou && documentos.length) return { fonte: grupo.fonte, documentos };
      }
      return null;
    };

    /**
     * Lê o manual. Do catálogo: em silêncio (o manual é nosso). Fora dele: o
     * cartão "Lendo o manual do X. Falta menos de 1 minuto." com as etapas, e o
     * campo aberto (a chave colada fica para o acesso; link novo troca a leitura).
     */
    const lerComAndamento = async (documentos: DocumentoDoManual[] | undefined, comCatalogo: boolean): Promise<Leitura> => {
      const pedido = () => {
        // "Trocar" tocado enquanto ela trabalhava: antes de chamar o servidor.
        checarTroca();
        return o().servicos.analisar({
          sistema: comCatalogo ? (j().sistema?.id ?? null) : null,
          sistema_nome: sistemaNome(),
          ...(documentos?.length ? { documentos } : {}),
          ferramenta_id: ferramentaId(),
        });
      };
      const falha = (e: unknown): Leitura => {
        if (e instanceof ErroServico) return { ok: false, motivo: e.motivo === "rede" ? "rede" : "outro" };
        throw e;
      };
      trabalhar("carregando");
      if (comCatalogo) {
        setAguardando(TEXTOS.preparando(sistemaNome()));
        try {
          return await pedido();
        } catch (e) {
          return falha(e);
        } finally {
          trabalhar(null);
          setAguardando(null);
        }
      }
      const etapas = TEXTOS.etapasLeitura.map((texto) => ({ texto, feita: false }));
      const conteudo = (feitas: number): ConteudoConexao => ({
        tipo: "andamento", texto: TEXTOS.lendoFalta(sistemaNome()), etapas: etapas.map((e, i) => ({ ...e, feita: i < feitas })),
      });
      const id = mostrar(conteudo(0));
      const marcas = [8000, 22000].map((ms, i) => {
        const t = setTimeout(() => { timers.current.delete(t); if (vivo.current === rodada) atualizarConteudo(id, conteudo(i + 1)); }, ms);
        timers.current.add(t);
        return t;
      });
      /** A leitura terminou (não foi interrompida por um link nem caiu): só aí as 3 etapas ficam feitas. */
      let terminou = false;
      try {
        const r = await comCampoAberto(pedido());
        if ("links" in r) return { ok: false, motivo: "links", links: r.links };
        terminou = true;
        return r.fim;
      } catch (e) {
        return falha(e);
      } finally {
        marcas.forEach((t) => { clearTimeout(t); timers.current.delete(t); });
        if (terminou && vivo.current === rodada) atualizarConteudo(id, conteudo(etapas.length));
        trabalhar(null);
      }
    };

    /** Os links do manual que ele colou: lê cada um (até 3). Vazio: nenhum deu para ler. */
    const lerLinks = async (s: string, links: string[]): Promise<DocumentoDoManual[]> => {
      const documentos: DocumentoDoManual[] = [];
      trabalhar("carregando");
      setAguardando(TEXTOS.lendoManual);
      mostrar({ tipo: "andamento", texto: TEXTOS.lendoLink });
      try {
        for (let i = 0; i < links.length;) {
          try {
            const r = await o().servicos.procurarManual({ sistema_nome: s, url: links[i] });
            checar();
            if (r.encontrado) documentos.push(...(r.documentos ?? []));
            i++;
          } catch (erro) {
            if (erro instanceof Cancelado) throw erro;
            if (ehMotivo(erro, "rede")) {
              await mostrarErro(erroPorMotivo("rede", s));
              setUltimoErro(null);
              trabalhar("carregando");
              setAguardando(TEXTOS.lendoManual);
              continue;
            }
            i++;
          }
        }
      } finally {
        trabalhar(null);
        setAguardando(null);
      }
      return documentos;
    };

    /** O que ele mandou no lugar do manual: o arquivo, o texto, ou o texto com links dentro. Null: ainda não serve. */
    const lerEntradaDoManual = async (e: Entrada): Promise<ManualRecebido | null> => {
      const s = sistemaNome();
      if (e.tipo === "arquivo") {
        pessoa(`Arquivo: ${e.arquivo.name}`);
        setOcupado(true);
        try {
          trabalhar("carregando");
          const texto = await lerTextoDoManual(e.arquivo);
          checar();
          return { fonte: "arquivo", documentos: [{ nome: e.arquivo.name, texto }] };
        } catch (erro) {
          if (erro instanceof Cancelado) throw erro;
          if (!(erro instanceof ErroDeLeitura)) throw erro;
          trabalhar(null);
          await falar(falaDoArquivo(erro.message, e.arquivo.name));
          return null;
        } finally {
          setOcupado(false);
          trabalhar(null);
        }
      }
      if (e.tipo !== "texto") return null;
      const valor = e.valor.trim();
      // A chave numa mensagem curta é dele (fica para o acesso); num manual comprido é exemplo (só some da tela).
      const lida = lerEntrada(valor);
      if (valor.length < MAX_MENSAGEM) receberChaves(lida.chaves);
      else guardarNaMemoria(lida.chaves);
      pessoa(valor, 280);
      if (lida.pergunta && !lida.links.length && valor.length < MAX_MENSAGEM) {
        await falar(textoDeNovo("manual", s));
        return null;
      }
      // O link pode vir dentro de uma frase ("segue o link: https://…"): lê cada um (até 3), já sem a chave da consulta.
      const links = lida.links;
      const documentos: DocumentoDoManual[] = links.length ? await lerLinks(s, links) : [];
      // Texto comprido vai junto (o e-mail do suporte com o passo a passo); sem link, a partir de 200 caracteres.
      if (valor.length > 500 || (!links.length && valor.length >= MAX_MENSAGEM)) documentos.push({ nome: NOME_TEXTO_COLADO, texto: valor });
      if (documentos.length) return { fonte: links.length && documentos.some((d) => d.nome !== NOME_TEXTO_COLADO) ? "link" : "colado", documentos };
      await falar(links.length ? TEXTOS_MANUAL_ILEGIVEL : lida.chaves.length ? TEXTOS.recebiAChaveFaltaManual(s) : TEXTOS.combinado);
      return null;
    };

    /**
     * Espera o manual (texto, link ou arquivo), com "Fazer depois". A fala de
     * entrada depende de como chegou aqui: não achou (a mensagem para o
     * suporte), voltou depois (ele já tem a resposta), o manual não serviu, o
     * do catálogo não deu certo (a falha é nossa), o sistema não deixa (a
     * mensagem que pergunta por outro caminho) ou "direto" (ele já mandou algo
     * no cartão de erro).
     */
    const pedirManual = async (modo: ModoDoManual, primeira?: Entrada | null): Promise<ManualRecebido> => {
      const s = sistemaNome();
      const mensagem = (texto?: string) => {
        mostrarMensagemDoSuporte(texto);
        salvar({ mensagemVista: true });
      };
      if (modo === "nao_achei") {
        await falar(TEXTOS.naoAcheiNaInternet(s));
        mensagem();
        await falar(TEXTOS.quandoResponderemCole);
      } else if (modo === "retomada") {
        // A saudação já disse onde paramos ("Paramos esperando a resposta do suporte"): aqui, só o que fazer.
        await falar(j().mensagemVista ? TEXTOS.esperandoOSuporte : TEXTOS.outroJeito);
      } else if (modo === "catalogo") {
        await falar(TEXTOS.catalogoPedirManual(s));
        mensagem();
        await falar(TEXTOS.quandoResponderemCole);
      } else if (modo === "nao_deixa") {
        mensagem(mensagemNaoDeixa({ sistema: s, empresa: o().empresa, nome: o().nome }));
        await falar(TEXTOS.quandoResponderemCole);
      } else if (modo === "outro_manual") {
        if (!j().mensagemVista) {
          await falar(TEXTOS.outroJeitoComMensagem(s));
          mensagem();
          await falar(TEXTOS.quandoResponderemCole);
        } else {
          await falar(TEXTOS.outroJeito);
        }
      }
      if (primeira) {
        const r = await lerEntradaDoManual(primeira);
        if (r) return r;
      }
      const cartao = mostrar({ tipo: "arquivo", aceita: TIPOS_DO_MANUAL, descricao: TEXTOS.arquivoManual, maxBytes: MAX_BYTES_MANUAL, rotulo: TEXTOS.enviarArquivo });
      const depois = mostrar({ tipo: "respostas", opcoes: [{ valor: FAZER_DEPOIS, rotulo: TEXTOS.fazerDepois, discreto: true }] });
      for (;;) {
        // Sem o lembrete de parado: esperar a resposta do suporte demora mesmo.
        const e = await esperar(
          ["texto", "arquivo", "opcao"], [cartao, depois],
          { exemplo: TEXTOS.exemploColar, multilinha: true, max: 200_000, testid: "conexao-campo-manual" },
        );
        if (e.tipo === "opcao") {
          if (e.valor === FAZER_DEPOIS) {
            pessoa(TEXTOS.fazerDepois);
            await fazerDepois();
          }
          continue;
        }
        const r = await lerEntradaDoManual(e);
        if (r) return r;
      }
    };

    /** O manual não serviu (ou o sistema não deixa): o cartão de erro e, depois, outro manual. Null: "Tentar de novo". */
    const depoisDoErroDoManual = async (erro: ErroDaConversa, detalhe?: string): Promise<DocumentoDoManual[] | null> => {
      if (erro.remedio === "tentar") {
        await mostrarErro(erro, [], { detalhe });
        setUltimoErro(null);
        return null;
      }
      const e = await mostrarErro(erro, erro.remedio === "falar" || erro.remedio === "outro_manual" ? ["texto", "arquivo"] : [], { detalhe });
      setUltimoErro(null);
      const modo: ModoDoManual = erro.remedio === "suporte" ? "nao_deixa" : doCatalogo() ? "catalogo" : "outro_manual";
      const r = await pedirManual(e.tipo === "acao_erro" ? modo : "direto", e.tipo === "acao_erro" ? null : e);
      salvar({ manual: { fonte: r.fonte, documentos: r.documentos } });
      return r.documentos;
    };

    /**
     * `conexao preparar` com a receita da análise. Receita recusada (`receita_invalida`):
     * até 2 correções automáticas; se não der, devolve false (o caminho de outro manual).
     * O endereço da receita não é o aprovado: "dominio" (a fala própria, e outro manual).
     */
    const prepararComCorrecao = async (): Promise<true | false | "dominio"> => {
      const s = sistemaNome();
      let correcoes = 0;
      for (;;) {
        checarTroca();
        trabalhar("carregando");
        setAguardando(TEXTOS.preparando(s));
        try {
          await o().servicos.preparar({ ferramenta_id: ferramentaId(), receita: j().receita as Receita, ...dominioGuardado() });
          checar();
          trabalhar(null);
          setAguardando(null);
          return true;
        } catch (e) {
          if (e instanceof Cancelado || semTabelaNo(e)) throw e;
          checar();
          trabalhar(null);
          setAguardando(null);
          if (ehMotivo(e, "ja_conectada")) await conectadoPorOutroCaminho();
          // O endereço da receita não é o aprovado: tentar de novo não muda nada; o caminho é ler o manual outra vez.
          if (ehMotivo(e, "dominio_nao_aprovado")) return "dominio";
          if (ehMotivo(e, "receita_invalida")) {
            if (correcoes >= MAX_CORRECOES || !j().receita) return false;
            correcoes++;
            const falha = e as ErroServico;
            const c = await o().servicos.corrigir({
              ferramenta: s,
              objetivo: `Ler os clientes e os produtos do ${s} e ${(j().escolha?.fazer.length ? "fazer as ações liberadas" : "não gravar nada")}.`,
              eventos: eventosLiberados((j().escolha?.fazer ?? []) as AcaoFazer[]),
              documentos: documentosDoManual(),
              receita: j().receita as Receita,
              trace: [],
              erro: [falha.erro, ...falha.erros].filter(Boolean).join("\n") || null,
              ferramenta_id: ferramentaId(),
              ...dominioGuardado(),
            }).catch((x: unknown): { receita: null } & DominioAprovado => { if (x instanceof Cancelado) throw x; return { receita: null }; });
            checar();
            if (c.receita) { salvar({ receita: c.receita, ...dominioNovo(c) }); continue; }
            return false;
          }
          await mostrarErro(erroPorMotivo(ehMotivo(e, "rede") ? "rede" : "nao_preparou", s, opcoesDoErro()), [], { detalhe: detalheDe(e) });
          setUltimoErro(null);
        }
      }
    };

    const passoManual = async () => {
      const s = sistemaNome();
      const cat = catalogo();
      let documentos = j().manual?.documentos;
      let comCatalogo = !!cat && !j().esperandoManual && (!j().manual || j().manual?.fonte === "catalogo");

      if (j().analise && j().receita && j().preparada) {
        salvar({ passo: "ganhos" });
        return;
      }
      // Já leu e só falta preparar (parou no meio, ou o texto colado já saiu da jornada): não lê de novo.
      let jaLido = !!(j().analise && j().receita && !j().esperandoManual);
      if (jaLido) {
        // Nada a pedir nem a ler: o laço abaixo só prepara.
      } else if (j().esperandoManual) {
        const modo: ModoDoManual = entradaDoManual ? "direto" : retomou ? "retomada" : (j().motivoManual ?? "nao_achei");
        const primeira = entradaDoManual;
        entradaDoManual = null;
        const r = await pedirManual(modo, primeira);
        documentos = r.documentos;
        comCatalogo = false;
        salvar({ manual: { fonte: r.fonte, documentos }, esperandoManual: false, motivoManual: undefined });
      } else if (coladoPerdido(j())) {
        // D-16: o texto que ele colou não fica guardado (pode ter a chave no meio). Na volta, ele cola de novo.
        await falar(TEXTOS.coleDeNovo);
        const r = await pedirManual("direto");
        documentos = r.documentos;
        comCatalogo = false;
        salvar({ manual: { fonte: r.fonte, documentos } });
      } else if (comCatalogo) {
        // O manual do catálogo é nosso: nada a dizer, nada a mostrar.
        salvar({ manual: { fonte: "catalogo", documentos: [] } });
      } else if (!documentos?.length) {
        // O link que ele já mandou não é pedido de novo: ela diz que vai ler esse.
        await falar(linksRecebidos.length ? TEXTOS.vouLerOManualQueMandou(s) : TEXTOS.procurandoOManual(s));
        const achado = await acharManual(s);
        if (achado) {
          documentos = achado.documentos;
          salvar({ manual: achado });
        } else {
          salvar({ esperandoManual: true, motivoManual: "nao_achei" });
          await gravarJa();
          const r = await pedirManual("nao_achei");
          documentos = r.documentos;
          salvar({ manual: { fonte: r.fonte, documentos }, esperandoManual: false, motivoManual: undefined });
        }
      }

      for (;;) {
        if (jaLido) {
          jaLido = false;
          const preparou = await prepararComCorrecao();
          if (preparou === true) break;
          const novos = await depoisDoErroDoManual(erroPorMotivo(preparou === "dominio" ? "dominio_nao_aprovado" : "receita_invalida", s, opcoesDoErro()));
          if (novos) { documentos = novos; comCatalogo = false; }
          continue;
        }
        // Ler o manual.
        const r = await lerComAndamento(documentos, comCatalogo);
        checar();
        if ("links" in r) {
          // Ele colou o link do manual no meio da leitura: a leitura vira a desse link.
          const lidos = await lerLinks(s, r.links);
          if (lidos.length) {
            documentos = lidos;
            comCatalogo = false;
            salvar({ manual: { fonte: "link", documentos } });
          } else {
            await falar(TEXTOS_MANUAL_ILEGIVEL);
          }
          continue;
        }
        if (!(r.ok && r.receita)) {
          const mr = r.ok ? null : (r as { motivo: string }).motivo;
          const motivo: MotivoDoErro = mr === null
            ? "sistema_nao_deixa"
            : mr === "sem_manual" ? "manual_ilegivel" : mr === "nao_cabe" ? "sistema_nao_deixa" : mr === "rede" ? "rede" : "nao_leu";
          const erroDoServidor = !r.ok && "erro" in r && typeof r.erro === "string" ? r.erro : null;
          const detalhe = detalheDoErro({ erro: erroDoServidor, agora: o().agora?.(), chaves: chavesNaMemoria.current }) ?? undefined;
          const novos = await depoisDoErroDoManual(erroPorMotivo(motivo, s, opcoesDoErro({ catalogo: false })), detalhe);
          if (novos) { documentos = novos; comCatalogo = false; }
          continue;
        }
        // D-16: o texto colado não fica na jornada depois da análise (fica na memória desta visita).
        documentosLidos = documentos ?? [];
        const manual = j().manual;
        salvar({
          analise: { ganhos: r.ganhos, chave: r.chave }, receita: r.receita, ...dominioNovo(r), host: r.host ?? undefined, preparada: false,
          ...(manual ? { manual: { fonte: manual.fonte, documentos: semTextoColado(manual.documentos) } } : {}),
        });

        // Preparar o destino com a receita (desligado até o fim).
        const preparou = await prepararComCorrecao();
        if (preparou === true) break;
        const novos = await depoisDoErroDoManual(erroPorMotivo(preparou === "dominio" ? "dominio_nao_aprovado" : "receita_invalida", s, opcoesDoErro()));
        if (novos) { documentos = novos; comCatalogo = false; }
      }
      salvar({ preparada: true, passo: "ganhos" });
      await gravarJa();
    };

    /**
     * O que a IA ganha, sem cartão: ela grava a escolha padrão (ver o que vem
     * marcado; fazer, nada) e segue. A pergunta do que a IA faz vem depois da
     * conferência, antes de ligar.
     */
    const passoGanhos = async () => {
      const a = j().analise;
      if (!a) { salvar({ passo: "manual", preparada: false }); return; }
      const padrao: EscolhaGanhos = { ver: (a.ganhos?.ver ?? []).filter((v) => v.marcado).map((v) => v.area), fazer: [] };
      checarTroca();
      trabalhar("carregando");
      await comTentativas(() => o().servicos.gravarLinha(ferramentaId(), { liberacoes: { ver: padrao.ver, fazer: padrao.fazer } }), "nao_gravou_escolha");
      trabalhar(null);
      salvar({ escolha: padrao, passo: "chave" });
      await gravarJa();
    };

    /* ----- passo 2: o acesso ----- */

    /** Para onde a chave vai: o host da receita do cartão (catálogo) ou o que a análise devolveu (fora dele). */
    const hostDaChave = (): string | null => {
      const daReceita = hostDe(catalogo()?.receita?.base_url);
      if (daReceita) return daReceita;
      const host = j().host?.trim();
      if (host) return host;
      return j().hosts?.length === 1 ? j().hosts![0] : null;
    };
    /** O aviso de plano do cartão (ou da análise), quando houver. */
    const planoDaChave = (): string | null => (catalogo()?.chave.plano ?? j().analise?.chave.plano)?.trim() || null;

    /** O campo da chave: à vista para palavras, escondido para a chave; embaixo, para onde ela vai ("Ver detalhes": o endereço). */
    const campoDaChave = (s: string, exemplo: string): Partial<PerguntaDoCompositor> => {
      const host = hostDaChave();
      return {
        exemplo, esconderChave: "campo-da-chave", max: 4000, testid: "conexao-campo-chave",
        // No aplicativo próprio (Bling), o que vai no campo é o “Client ID” e o “Client Secret”, não "a chave".
        ajuda: { texto: ehAutorizacao() ? TEXTOS.ajudaDoCampoDoAplicativo(s) : TEXTOS.ajudaDoCampo(s), ...(host ? { detalhe: TEXTOS.detalheDoCampo(host) } : {}) },
      };
    };
    const exemploDoCampo = (campo: CampoDoAcesso) => (campo.nome === CHAVE_INTEIRA.nome ? TEXTOS.exemploChave : TEXTOS.exemploCampo(campo.rotulo));

    /** "Não achei" numa parte: a dica dela (ou a fala de pedir ajuda) e [Pedir ajuda] [Tentar de novo]. Devolve o cartão. */
    const naoAcheiNaParte = async (parte: ParteDoGuia | null, eco: boolean): Promise<string> => {
      if (eco) pessoa(TEXTOS.naoAcheiParte);
      await falar(parte?.seNaoAchar ?? TEXTOS.naoAcheiSemDica);
      return mostrar({ tipo: "respostas", opcoes: [{ valor: PEDIR_AJUDA, rotulo: TEXTOS.pedirAjuda, principal: true }, { valor: TENTAR_DE_NOVO, rotulo: TEXTOS.tentarDeNovo }] });
    };

    /**
     * O passo a passo por partes: o cartão com a lista inteira, só a parte de
     * agora aberta, e o campo aberto o tempo todo. "Pronto" (ou "Abrir o Omie")
     * passa para a próxima; "Não achei" dá a dica daquela parte. A parte que
     * pede o campo avança quando ele cola. Quem cola a chave antes pula o que
     * falta, e o cartão fecha sozinho. Os campos que o cartão não pede (fora do
     * catálogo, do segundo em diante) vêm depois, um por vez. Volta com todos
     * os valores em `valores`.
     */
    const guiarPorPartes = async (
      s: string,
      guia: GuiaDeAcesso,
      lista: readonly CampoDoAcesso[],
      valores: Record<string, string>,
      exemploAntes: string,
    ): Promise<void> => {
      type Vaga = { parte: number; campo: CampoDoAcesso; depois: boolean };
      const total = guia.partes.length;
      const vagas: Vaga[] = [];
      guia.partes.forEach((p, i) => {
        if (p.campo) vagas.push({ parte: i, campo: p.campo, depois: false });
        if (p.depois) vagas.push({ parte: i, campo: p.depois.campo, depois: true });
      });
      // O nome no cofre é o da lista (o guia segue a mesma ordem); o que o cartão não pede vem depois dele.
      vagas.forEach((v, i) => { if (!lista.some((c) => c.nome === v.campo.nome) && lista[i]) v.campo = { nome: lista[i].nome, rotulo: v.campo.rotulo }; });
      for (const c of lista) if (!vagas.some((v) => v.campo.nome === c.nome)) vagas.push({ parte: total, campo: c, depois: false });
      const primeiraComCampo = vagas.length ? Math.min(vagas[0].parte, total) : total;
      const video = !!guiaDoSistema(j().sistema?.id);
      const falta = () => vagas.find((v) => !(v.campo.nome in valores)) ?? null;
      const ordem = (v: Vaga) => Math.max(0, lista.findIndex((c) => c.nome === v.campo.nome));
      // O que o cartão mostra: as partes como a pessoa vê (sem a dica); no Bling, a 5ª passa a pedir o Client Secret.
      const partesVistas = (): PassoDoGuia[] => guia.partes.map((p, i) => {
        const { seNaoAchar: _dica, depois, ...vista } = p;
        void _dica;
        const v = falta();
        return depois && v && v.parte === i && v.depois ? { ...vista, texto: depois.texto, campo: depois.campo } : vista;
      });
      let parte = Math.min(Math.max(0, j().parte ?? 0), total);
      const conteudo = (): ConteudoConexao => ({ tipo: "guia", titulo: guia.titulo, passos: partesVistas(), atual: parte, video });
      const cartao = mostrar(conteudo());
      let extras: string[] = [];
      let avisado: Vaga | null = null;
      for (;;) {
        const vaga = falta();
        if (!vaga) break;
        if (parte > vaga.parte) parte = vaga.parte;
        atualizarConteudo(cartao, conteudo());
        // A parte gravada nunca passa da primeira que pede o campo: o que ele colou só vive na memória.
        salvar({ parte: Math.min(parte, primeiraComCampo) });
        const pedeCampo = parte >= vaga.parte;
        const atual = parte < total ? guia.partes[parte] : null;
        // Depois do cartão: os campos que ele não pede, um por vez.
        if (!atual && avisado !== vaga) {
          avisado = vaga;
          await falar(TEXTOS.coleAParte(vaga.campo.rotulo, ordem(vaga)));
        }
        const e = await esperar(
          ["texto", "guia", "opcao"], [cartao, ...extras], campoDaChave(s, pedeCampo ? exemploDoCampo(vaga.campo) : exemploAntes), undefined,
          { ponto: `parte-${parte}`, botoes: [...(video ? [{ valor: VER_VIDEO, rotulo: TEXTOS.verEmVideo }] : []), { valor: PEDIR_AJUDA, rotulo: TEXTOS.pedirAjuda }] },
        );
        if (e.tipo === "guia") {
          if ((e.acao === "pronto" || e.acao === "abrir") && !pedeCampo) {
            extras = [];
            parte++;
          } else if (e.acao === "nao_achei") {
            extras = [await naoAcheiNaParte(atual, true)];
          }
          continue;
        }
        if (e.tipo === "opcao") {
          if (e.valor === TENTAR_DE_NOVO) {
            pessoa(TEXTOS.tentarDeNovo);
            extras = [];
          }
          continue;
        }
        if (e.tipo !== "texto") continue;
        const v = e.valor.trim();
        if (!v) continue;
        const chaves = chavesDoCampo(v);
        if (chaves.length) {
          guardarNaMemoria(chaves);
          pessoa(v);
          preencher(vagas.map((x) => x.campo), valores, chaves);
          extras = [];
          const proxima = falta();
          if (proxima) {
            // A próxima vaga: o cartão pula até ela e uma fala curta diz o que colar.
            parte = Math.max(parte, Math.min(proxima.parte, total));
            if (proxima.parte < total) {
              const outra = guia.partes[proxima.parte];
              await falar(proxima.depois && outra.depois ? outra.depois.texto : TEXTOS.coleAParte(proxima.campo.rotulo, ordem(proxima)));
            }
          }
          continue;
        }
        if (ehPedacoDeChave(v)) {
          pessoa(MASCARA);
          await falar(TEXTOS.parteIncompleta(s, lista.length > 1 ? vaga.campo.rotulo : null));
          continue;
        }
        pessoa(v);
        const n = normalizar(v);
        if (ehPergunta(v)) {
          await explicarOAcesso(s);
          continue;
        }
        if (NAO_ACHEI.test(n)) {
          extras = [await naoAcheiNaParte(atual, false)];
          continue;
        }
        if (AJUDA.test(n)) { setAjudaAberta(true); continue; }
        if (pedeFazerDepois(n)) await fazerDepois();
        if (!pedeCampo && PRONTO_ESCRITO.test(n)) {
          extras = [];
          parte++;
          continue;
        }
        // A parte com "Abrir o {sistema}" não tem o botão "Pronto": ali, ele escreve.
        await falar(pedeCampo
          ? TEXTOS.coleQuandoTiverAParte(lista.length > 1 ? vaga.campo.rotulo : null)
          : atual?.abrir ? TEXTOS.escrevaPronto : TEXTOS.toqueEmPronto);
      }
      // Tudo colado: o cartão fecha, com todas as partes feitas.
      parte = total;
      atualizarConteudo(cartao, conteudo());
    };

    /** O custo do próprio sistema, antes de qualquer trabalho (Omie). "Agora não": planilha ou plataforma. */
    const perguntarCusto = async (texto: string) => {
      await falar(texto);
      for (;;) {
        const r = await perguntarComBotoes([
          { valor: "seguir", rotulo: TEXTOS.queroSeguir, principal: true },
          { valor: "agora_nao", rotulo: TEXTOS.agoraNao },
        ]);
        const n = normalizar(r.texto ?? "");
        const valor = r.valor ?? (/segu|quero/.test(n) || (SIM.test(n) && !NAO.test(n)) ? "seguir" : NAO.test(n) || DEPOIS.test(n) ? "agora_nao" : null);
        if (valor === "seguir") {
          custoAceito = true;
          return;
        }
        if (valor === "agora_nao") {
          await falar(TEXTOS.custoAgoraNao);
          for (;;) {
            const r2 = await perguntarComBotoes([
              { valor: "planilha", rotulo: TEXTOS.trazerPorPlanilha, principal: true },
              { valor: "sair", rotulo: TEXTOS.voltarPlataforma },
            ]);
            const n2 = normalizar(r2.texto ?? "");
            const v2 = r2.valor ?? (/planilha|trazer|import/.test(n2) ? "planilha" : /volt|sair|depois|plataforma/.test(n2) ? "sair" : null);
            if (v2 === "planilha") await irParaPlanilha();
            if (v2 === "sair") await sair();
            await falar(TEXTOS.toqueNumaOpcao);
          }
        }
        await falar(TEXTOS.toqueNumaOpcao);
      }
    };

    /**
     * "Me ajuda a encontrar": o custo (quando o sistema cobra), o plano que o
     * manual achou (fora do catálogo), a fala de começo e o passo a passo por
     * partes. Quem volta no meio (também na parte 1, já gravada) cai direto na
     * parte em que parou. `troca`: a conexão já existe (trocar a chave), e o
     * custo já foi aceito lá atrás: nada de perguntar de novo nem de oferecer a planilha.
     */
    const modoGuiado = async (s: string, lista: readonly CampoDoAcesso[], valores: Record<string, string>, troca = false) => {
      const cat = catalogo();
      const guia = guiaDeAcesso(cat?.id) ?? guiaDoManual(s, chaveDoAcesso());
      if (j().parte === undefined) {
        if (guia.custo && !custoAceito && !troca) await perguntarCusto(guia.custo);
        const plano = !cat ? planoDaChave() : null;
        if (plano) await falar(TEXTOS.planoDoManual(plano));
        await falar(TEXTOS.comecoDoGuia(s, explicouAChave));
      }
      await guiarPorPartes(s, guia, lista, valores, TEXTOS.exemploSeJaTiver);
    };

    /** "Me mostra passo a passo" tocado no menu durante uma fala: vale agora, com o eco do toque. */
    const pediuPassoAPasso = (): boolean => {
      if (!passoAPassoPedido.current) return false;
      passoAPassoPedido.current = false;
      pessoa(TEXTOS.meMostraPassoAPasso);
      return true;
    };

    /** O segundo erro no mesmo ponto: ela desacelera e oferece o passo a passo. Devolve o cartão. */
    const desacelerar = async (): Promise<string> => {
      await falar(TEXTOS.aindaNaoDeu);
      return mostrar({ tipo: "respostas", opcoes: [{ valor: ME_MOSTRA, rotulo: TEXTOS.meMostraComo, principal: true }, { valor: PEDIR_AJUDA, rotulo: TEXTOS.pedirAjuda }] });
    };
    /** Um pedaço de chave colado: "parece incompleta" e, no segundo erro do ponto, a desaceleração. Devolve o cartão dela, quando houver. */
    const pedacoDeChave = async (s: string, rotulo: string | null): Promise<string | null> => {
      pessoa(MASCARA);
      errosNoPonto.chave = (errosNoPonto.chave ?? 0) + 1;
      if (errosNoPonto.chave === 2) return desacelerar();
      await falar(TEXTOS.parteIncompleta(s, rotulo));
      return null;
    };

    /**
     * "Você já tem a chave de acesso do Omie?" [Já tenho] [Me ajuda a
     * encontrar] e, discreto, [Fazer depois], com o campo já aberto: colar ali
     * vale como "Já tenho". Uma pergunta recebe a explicação e "Me mostra como".
     */
    const perguntaDaChave = async (s: string, lista: readonly CampoDoAcesso[], valores: Record<string, string>): Promise<"direto" | "guiar"> => {
      await falar(TEXTOS.jaTemAChave(s));
      const id = mostrar({ tipo: "respostas", maximo: 2, opcoes: [
        { valor: JA_TENHO, rotulo: TEXTOS.jaTenho },
        { valor: ME_AJUDA, rotulo: TEXTOS.meAjudaAEncontrar },
        { valor: FAZER_DEPOIS, rotulo: TEXTOS.fazerDepois, discreto: true },
      ] });
      setPodePassoAPasso(true);
      try {
        let extras: string[] = [];
        for (;;) {
          if (pediuPassoAPasso()) return "guiar";
          const e = await esperar(["opcao", "texto"], [id, ...extras], campoDaChave(s, TEXTOS.exemploSeJaTiver), undefined, { ponto: "chave", botoes: saidasDeParado(true) });
          if (e.tipo === "opcao") {
            if (e.valor === JA_TENHO) { pessoa(TEXTOS.jaTenho); return "direto"; }
            if (GUIAR.has(e.valor)) { pessoa(rotuloDoGuiar(e.valor)); return "guiar"; }
            if (e.valor === FAZER_DEPOIS) { pessoa(TEXTOS.fazerDepois); await fazerDepois(); }
            continue;
          }
          if (e.tipo !== "texto") continue;
          const v = e.valor.trim();
          if (!v) continue;
          const chaves = chavesDoCampo(v);
          if (chaves.length) {
            guardarNaMemoria(chaves);
            pessoa(v);
            preencher(lista, valores, chaves);
            return "direto";
          }
          if (ehPedacoDeChave(v)) {
            const c = await pedacoDeChave(s, lista.length > 1 ? lista[0].rotulo : null);
            if (c) extras = [c];
            continue;
          }
          pessoa(v);
          const n = normalizar(v);
          if (ehPergunta(v)) {
            await explicarOAcesso(s);
            explicouAChave = true;
            // Sem [Me mostra como]: o cartão da pergunta já tem [Me ajuda a encontrar].
            continue;
          }
          if (QUER_GUIA.test(n)) return "guiar";
          if (JA_TEM.test(n)) return "direto";
          if (pedeFazerDepois(n)) await fazerDepois();
          if (AJUDA.test(n)) { setAjudaAberta(true); continue; }
          await falar(TEXTOS.coleQuandoTiverOuAjuda);
        }
      } finally {
        setPodePassoAPasso(false);
        passoAPassoPedido.current = false;
      }
    };

    /**
     * "Já tenho": pede o que falta, uma parte por vez, no campo que esconde a
     * chave ("Cole a “App Key”, a primeira parte da chave, aqui embaixo.").
     * Colou tudo: nenhuma fala. "Não achei", uma pergunta ou o segundo erro
     * levam ao passo a passo ("guiar").
     */
    const pedirValores = async (s: string, lista: readonly CampoDoAcesso[], valores: Record<string, string>): Promise<"pronto" | "guiar"> => {
      const multi = lista.length > 1;
      setPodePassoAPasso(true);
      try {
        for (;;) {
          const i = lista.findIndex((c) => !(c.nome in valores));
          if (i < 0) return "pronto";
          const campo = lista[i];
          await falar(i === 0 && !multi ? TEXTOS.coleAChaveAqui : TEXTOS.coleAParte(campo.rotulo, i));
          let extras: string[] = [];
          for (;;) {
            if (pediuPassoAPasso()) return "guiar";
            const e = await esperar(["texto", "opcao"], extras, campoDaChave(s, exemploDoCampo(campo)), undefined, { ponto: `campo-${i}`, botoes: saidasDeParado(true) });
            if (e.tipo === "opcao") {
              if (GUIAR.has(e.valor)) { pessoa(rotuloDoGuiar(e.valor)); return "guiar"; }
              continue;
            }
            if (e.tipo !== "texto") continue;
            const v = e.valor.trim();
            if (!v) continue;
            const chaves = chavesDoCampo(v);
            if (chaves.length) {
              guardarNaMemoria(chaves);
              pessoa(v);
              preencher(lista, valores, chaves);
              break;
            }
            if (ehPedacoDeChave(v)) {
              const c = await pedacoDeChave(s, multi ? campo.rotulo : null);
              if (c) extras = [c];
              continue;
            }
            pessoa(v);
            const n = normalizar(v);
            if (ehPergunta(v)) {
              await explicarOAcesso(s);
              explicouAChave = true;
              extras = [mostrar({ tipo: "respostas", opcoes: [{ valor: ME_MOSTRA, rotulo: TEXTOS.meMostraComo }] })];
              continue;
            }
            if (QUER_GUIA.test(n)) return "guiar";
            if (AJUDA.test(n)) { setAjudaAberta(true); continue; }
            if (pedeFazerDepois(n)) await fazerDepois();
            await falar(TEXTOS.coleQuandoTiverOuAjuda);
            extras = [mostrar({ tipo: "respostas", opcoes: [{ valor: ME_AJUDA, rotulo: TEXTOS.meAjudaAEncontrar }] })];
          }
        }
      } finally {
        setPodePassoAPasso(false);
        passoAPassoPedido.current = false;
      }
    };

    const guardarAChave = async (s: string, valor: string) => {
      trabalhar("carregando");
      await comTentativas(() => o().servicos.guardarChave({ servico: servicoDoCofre(ferramentaId()), valor, rotulo: `${s} (conexão)` }), "nao_guardou");
      trabalhar(null);
    };

    /**
     * O acesso com chave (Omie, Tiny e fora do catálogo). O que já chegou não é
     * pedido de novo: as chaves coladas no cartão de erro e as que vieram antes
     * da hora preenchem os campos. Sem nada, a pergunta da chave; quem voltou no
     * meio do passo a passo (ou pediu no segundo erro) cai direto nele.
     */
    const acessoComChave = async (s: string) => {
      const campos = camposDaChave(chaveDoAcesso());
      const lista = campos.length ? campos : [CHAVE_INTEIRA];
      const valores: Record<string, string> = {};
      preencher(lista, valores, chavesRecebidas);
      chavesRecebidas = [];
      let modo: "pergunta" | "direto" | "guiar" = guiarNaChave || j().parte !== undefined ? "guiar" : Object.keys(valores).length ? "direto" : "pergunta";
      guiarNaChave = false;
      if (modo === "pergunta") modo = await perguntaDaChave(s, lista, valores);
      if (modo === "direto") modo = (await pedirValores(s, lista, valores)) === "guiar" ? "guiar" : "direto";
      if (modo === "guiar") await modoGuiado(s, lista, valores);
      await guardarAChave(s, valorDaChave(campos, valores));
      salvar({ chaveGuardada: true, passo: "conferir", parte: undefined });
      await gravarJa();
    };

    /**
     * A resposta a "o que é isso?" no acesso. No aplicativo próprio, a fala
     * promete o link de volta: ele vem logo depois (ou como pedir, sem o
     * endereço), como no "Me explica de novo".
     */
    const explicarOAcesso = async (s: string) => {
      await falar(explicacaoDoAcesso());
      if (ehAutorizacao()) await mostrarLinkDeVolta(s);
    };

    /** O link de volta do aplicativo, com "Copiar link" (o endereço da function `conexao-oauth`). */
    async function mostrarLinkDeVolta(s: string) {
      const link = cartaoDoLinkDeVolta();
      if (!link) {
        await falar(TEXTOS.semLinkDeVolta);
        return;
      }
      await falar(TEXTOS.linkDeVolta(s));
      mostrar(link);
    }

    /**
     * Pede os campos no compositor que esconde o que foi colado, um por vez (o
     * aplicativo recusado ou que sumiu do cofre). Palavra comum nunca vira
     * valor (N1): "ajuda" abre a ajuda, "não achei" faz o que o botão faz,
     * curta pede o valor inteiro.
     */
    const pedirCampos = async (
      s: string,
      lista: readonly CampoDoAcesso[],
      cfg: {
        fala: (i: number, campo: CampoDoAcesso) => string;
        exemplo: (campo: CampoDoAcesso) => string;
        quandoTiver: (i: number, campo: CampoDoAcesso) => string;
        naoAchei: { rotulo: string; fazer: () => Promise<void> };
      },
    ): Promise<Record<string, string>> => {
      const valores: Record<string, string> = {};
      for (let i = 0; i < lista.length; i++) {
        const campo = lista[i];
        await falar(cfg.fala(i, campo));
        const naoAchei = i === 0 ? mostrar({ tipo: "respostas", opcoes: [{ valor: "nao_achei", rotulo: cfg.naoAchei.rotulo }] }) : null;
        for (;;) {
          const e = await esperar(["texto", "opcao"], [naoAchei], {
            secreto: true,
            exemplo: cfg.exemplo(campo),
            max: 4000,
            testid: "conexao-campo-chave",
          });
          if (e.tipo === "opcao") {
            pessoa(cfg.naoAchei.rotulo);
            await cfg.naoAchei.fazer();
            continue;
          }
          if (e.tipo !== "texto") continue;
          const v = e.valor.trim();
          if (!v) continue;
          const tipo = lerCampoSecreto(v);
          if (tipo === "curta") {
            pessoa(MASCARA);
            await falar(TEXTOS.parteIncompleta(s, campo.rotulo));
            continue;
          }
          if (tipo !== "chave") {
            pessoa(v);
            if (tipo === "ajuda") setAjudaAberta(true);
            else if (tipo === "nao_achei" && i === 0) await cfg.naoAchei.fazer();
            else await falar(cfg.quandoTiver(i, campo));
            continue;
          }
          guardarNaMemoria([v]);
          pessoa(MASCARA);
          valores[campo.nome] = v;
          break;
        }
      }
      return valores;
    };

    /** Guarda o Client ID e o Client Secret no cofre; na jornada fica só a marca `appGuardado`. */
    const guardarAplicativo = async (s: string, valores: Record<string, string>) => {
      const valor = JSON.stringify({ client_id: valores.client_id, client_secret: valores.client_secret });
      trabalhar("carregando");
      await comTentativas(() => o().servicos.guardarChave({ servico: servicoDoCofre(ferramentaId()), valor, rotulo: `${s} (aplicativo)` }), "nao_guardou");
      trabalhar(null);
      salvar({ appGuardado: true, parte: undefined });
      await gravarJa();
    };

    /**
     * O aplicativo próprio (Bling). `primeira`: a fala do aplicativo e o passo
     * a passo por partes (5), com o campo aberto desde o começo (o Client ID,
     * depois o Client Secret). `recusado` (o sistema não aceitou): o link de
     * volta e os campos; `sem_aplicativo` (o cofre não tem): só os campos.
     */
    const pedirAplicativo = async (s: string, modo: "primeira" | "recusado" | "sem_aplicativo") => {
      if (modo === "primeira") {
        const guia = guiaDeAcesso(catalogo()?.id, { linkDeVolta: linkDeVolta() });
        if (guia?.partes.some((p) => p.campo)) {
          if (j().parte === undefined) {
            await falar(TEXTOS.aplicativoDoSistema(s));
            if (o().celular) await falar(TEXTOS.aplicativoNoCelular);
          }
          // O que chegou antes da hora (no passo 1, ou na busca) já preenche o “Client ID” e o “Client Secret”.
          const valores: Record<string, string> = {};
          preencher(CAMPOS_DO_APLICATIVO, valores, chavesRecebidas);
          chavesRecebidas = [];
          await guiarPorPartes(s, guia, CAMPOS_DO_APLICATIVO, valores, TEXTOS.exemploClientId);
          await guardarAplicativo(s, valores);
          return;
        }
        // Sem o passo a passo por partes: o guia do catálogo, de uma vez.
        await falar(TEXTOS.aplicativoProprio(s));
        const passos = catalogo()?.aplicativo?.passos ?? [];
        if (passos.length) mostrar({ tipo: "guia", titulo: TEXTOS.comoCriarAplicativo(s), passos: passos.map((texto) => ({ texto })) });
      }
      if (modo !== "sem_aplicativo") await mostrarLinkDeVolta(s);
      const valores = await pedirCampos(s, CAMPOS_DO_APLICATIVO, {
        fala: (i) => (i === 0 ? TEXTOS.coleOClientId(s) : TEXTOS.coleOClientSecret),
        exemplo: (campo) => TEXTOS.exemploCampo(campo.rotulo),
        quandoTiver: (i) => (i === 0 ? TEXTOS.quandoTiverOClientId : TEXTOS.quandoTiverOClientSecret),
        naoAchei: { rotulo: TEXTOS.naoAcheiOAplicativo, fazer: () => falar(TEXTOS.ondeFicaOAplicativo(s)) },
      });
      await guardarAplicativo(s, valores);
    };

    /** Abre a tela de autorização do sistema (Bling). A falha diz o que o servidor disse, com "Tentar de novo". */
    const abrirAutorizacao = async (s: string) => {
      let url = "";
      for (;;) {
        trabalhar("carregando");
        try {
          url = (await o().servicos.iniciarAutorizacao({ ferramenta_id: ferramentaId(), app_origin: window.location.origin })).url;
          checar();
          break;
        } catch (e) {
          if (e instanceof Cancelado || semTabelaNo(e)) throw e;
          checar();
          if (ehMotivo(e, "sem_aplicativo")) {
            // O cofre não tem o aplicativo: pede os dois campos de novo e tenta outra vez.
            salvar({ appGuardado: false });
            await mostrarErro(erroPorMotivo("sem_aplicativo", s));
            setUltimoErro(null);
            await pedirAplicativo(s, "sem_aplicativo");
            continue;
          }
          const erro = ehMotivo(e, "rede")
            ? erroPorMotivo("rede", s)
            : ehMotivo(e, "sem_endereco")
              ? erroPorMotivo("sem_endereco", s)
              : erroPorMotivo("nao_abriu", s, { doServidor: e instanceof ErroServico ? e.erro : null });
          await mostrarErro(erro, [], { detalhe: detalheDe(e) });
          setUltimoErro(null);
        }
      }
      if (!semGravar.current) {
        salvar({ autorizando: true });
        await gravarJa();
      }
      await falar(TEXTOS.abrindoSistema(s));
      trabalhar("carregando");
      o().servicos.irPara(url);
      // A página vai embora; a conversa para aqui.
      await new Promise<never>(() => {});
    };

    /**
     * A volta (ou o fim) que não deu certo: o cartão do motivo e, quando o
     * aplicativo foi recusado ou sumiu do cofre, os dois campos de novo.
     * Devolve true quando ele colou de novo (o botão "Entrar" volta a aparecer).
     */
    const depoisDaVoltaRuim = async (motivo: string, s: string): Promise<boolean> => {
      const m = motivoDaVolta(motivo);
      await mostrarErro(erroDaVolta(m, s));
      setUltimoErro(null);
      if (m !== "credenciais_recusadas" && m !== "sem_aplicativo") return false;
      salvar({ appGuardado: false });
      await pedirAplicativo(s, m === "credenciais_recusadas" ? "recusado" : "sem_aplicativo");
      return true;
    };

    /**
     * "Agora é só autorizar…" e o botão "Entrar com o {sistema}". `retomada`: o
     * aplicativo já estava guardado de outra visita. Aí a conversa também
     * oferece "Colar o aplicativo de novo": se o sistema mostrou um erro na
     * tela dele (link de volta errado, Client ID e Secret trocados), ele não
     * volta para cá com o motivo, e só entrar de novo repetiria o erro sem fim
     * (A1). Escrever que quer colar de novo leva ao mesmo caminho.
     */
    const botaoEntrar = async (s: string, retomada = false) => {
      let oferecerColar = retomada;
      await falar(TEXTOS.soAutorizar(s));
      if (oferecerColar && j().autorizando) await falar(TEXTOS.seDeuErroLa(s));
      for (;;) {
        const opcoes: OpcaoResposta[] = [{ valor: "autorizar", rotulo: TEXTOS.entrarCom(s), principal: true }];
        if (oferecerColar) opcoes.push({ valor: "recolar", rotulo: TEXTOS.colarAplicativoDeNovo });
        const r = await perguntarComBotoes(opcoes);
        const n = normalizar(r.texto ?? "");
        if (r.valor === "recolar" || (!r.valor && COLAR_DE_NOVO.test(n))) {
          // O link de volta e os dois campos outra vez; o cofre só muda quando ele colar os dois.
          salvar({ appGuardado: false, autorizando: false });
          await pedirAplicativo(s, "recusado");
          oferecerColar = false;
          await falar(TEXTOS.soAutorizar(s));
          continue;
        }
        if (r.valor || !NAO.test(n)) break;
        await falar(TEXTOS.toqueEmEntrar(s));
      }
    };

    const autorizar = async (s: string, erroAntes: string | null) => {
      if (erroAntes) {
        if (await depoisDaVoltaRuim(erroAntes, s)) await botaoEntrar(s);
      } else if (autorizarDireto) {
        autorizarDireto = false;
      } else {
        // Na retomada com o aplicativo já guardado: o botão, com "Colar o aplicativo de novo" ao lado.
        const guardado = !!j().appGuardado;
        if (!guardado) await pedirAplicativo(s, "primeira");
        await botaoEntrar(s, guardado);
      }
      await abrirAutorizacao(s);
    };

    const passoChave = async (erroDaAutorizacao: string | null) => {
      const s = sistemaNome();
      if (j().chaveGuardada) { salvar({ passo: "conferir" }); return; }
      if (chaveDoAcesso().modo === "autorizacao") { await autorizar(s, erroDaAutorizacao); return; }
      await acessoComChave(s);
    };

    /* ----- passo 3: a conferência ----- */

    /** Chama `conferir`, com a linha do campo dizendo o que ela faz; a exceção vira o motivo ("rede" ou "outro"). */
    const conferirUmaVez = async (id: string, s: string): Promise<ResultadoConferencia> => {
      trabalhar("carregando");
      setAguardando(TEXTOS.conferindoSoLendo(s));
      try {
        return await o().servicos.conferir({ ferramenta_id: id });
      } catch (e) {
        if (e instanceof Cancelado || semTabelaNo(e)) throw e;
        return { ok: false, motivo: ehMotivo(e, "rede") ? "rede" : "outro", ...(e instanceof ErroServico && e.erro ? { erro: e.erro } : {}) };
      } finally {
        setAguardando(null);
      }
    };
    /** "Ver detalhes" de uma conferência que falhou: o que o sistema respondeu, o endereço e a hora (nunca a chave). */
    const detalheDaFalha = (f: FalhaConferencia) =>
      detalheDoErro({ trace: f.trace ?? null, erro: f.erro ?? null, agora: o().agora?.(), chaves: chavesNaMemoria.current }) ?? undefined;

    const passoConferir = async () => {
      const s = sistemaNome();
      const autorizacao = ehAutorizacao();
      let correcoes = 0;
      let esperas = 0;
      for (;;) {
        const r = await conferirUmaVez(ferramentaId(), s);
        checar();
        if (r.ok) {
          trabalhar("check");
          setUltimoErro(null);
          errosNoPonto.chave = 0;
          salvar({ conferencia: r.areas });
          await falar(`${TEXTOS.deuCerto(o().nome)} ${fraseDaConferencia(s, r.areas, o().agora?.())}`);
          salvar({ passo: "fim" });
          await gravarJa();
          return;
        }
        const f = r as FalhaConferencia;
        const receita = j().receita;
        if (MOTIVOS_QUE_CORRIGE.includes(f.motivo) && correcoes < MAX_CORRECOES && receita) {
          correcoes++;
          try {
            const c = await o().servicos.corrigir({
              ferramenta: s,
              objetivo: `Ler os clientes e os produtos do ${s} e ${(j().escolha?.fazer.length ? "fazer as ações liberadas" : "não gravar nada")}.`,
              eventos: eventosLiberados((j().escolha?.fazer ?? []) as AcaoFazer[]),
              documentos: documentosDoManual(),
              receita,
              trace: f.trace ?? [],
              erro: f.erro ?? null,
              ferramenta_id: ferramentaId(),
              ...dominioGuardado(),
            });
            checar();
            if (c.receita) {
              const nova = c.receita;
              await o().servicos.preparar({ ferramenta_id: ferramentaId(), receita: nova, ...soODominio(c) });
              salvar({ receita: nova, ...dominioNovo(c), preparada: true });
              continue;
            }
          } catch (e) {
            if (e instanceof Cancelado || semTabelaNo(e)) throw e;
          }
        }
        trabalhar(null);
        let erro = erroPorMotivo(f.motivo, s, opcoesDoErro({ area: f.area ?? null, autorizacao }));
        if (erro.remedio === "espera") {
          if (esperas < MAX_ESPERAS) {
            esperas++;
            setUltimoErro(erro.mensagem);
            await falar(erro.mensagem);
            setAguardando(TEXTOS.esperando(s));
            await dormir(o().esperaNovaTentativa ?? 60_000);
            setAguardando(null);
            continue;
          }
          // Pediu para esperar de novo e de novo: ela para de tentar sozinha e deixa com ele.
          erro = erroPorMotivo("demorou", s);
        }
        const secreto = erro.remedio === "outra_chave" && !autorizacao;
        // A chave recusada é o mesmo ponto do pedaço de chave: no segundo erro, ela desacelera.
        if (secreto) errosNoPonto.chave = (errosNoPonto.chave ?? 0) + 1;
        // O acesso recusado não está "liberado": a barra e o painel voltam ao passo 2 já no cartão de erro.
        if (erro.remedio === "outra_chave") salvar({ chaveGuardada: false, passo: "chave" });
        const e = await mostrarErro(erro, erro.remedio === "falar" ? ["texto", "arquivo"] : [], {
          secreto, detalhe: detalheDaFalha(f), desacelerar: secreto && (errosNoPonto.chave ?? 0) >= 2,
        });
        setUltimoErro(null);
        if (erro.remedio === "outra_chave") {
          if (e.tipo === "opcao" && GUIAR.has(e.valor)) guiarNaChave = true;
          // A chave nova colada no próprio campo (sozinha, as partes juntas ou numa frase): todas vão para o acesso.
          else if (secreto && e.tipo === "texto") receberChaves(chavesDoCampo(e.valor));
          if (autorizacao) autorizarDireto = true;
          salvar({ chaveGuardada: false, passo: "chave" });
          return;
        }
        if (erro.remedio === "outro_manual" || erro.remedio === "falar") {
          if (e.tipo === "texto" || e.tipo === "arquivo") entradaDoManual = e;
          salvar({
            passo: "manual", esperandoManual: true, motivoManual: doCatalogo() ? "catalogo" : "outro_manual",
            analise: undefined, receita: undefined, hosts: undefined, assinatura: undefined, host: undefined, preparada: false,
          });
          await gravarJa();
          return;
        }
        correcoes = 0;
        esperas = 0;
      }
    };

    /* ----- fim ----- */

    /**
     * Uma pergunta só, quando o sistema deixa a IA fazer algo nele: a ação
     * principal (lançar a venda; sem ela, cadastrar o cliente). "Sim" grava a
     * ação nas `liberacoes`; "Agora não", a IA só lê. A resposta fica guardada.
     */
    const perguntarOQueFaz = async (s: string) => {
      const acao = fazerDaPergunta(j());
      if (!acao) return;
      await falar(TEXTOS.perguntaFazer[acao.acao](s));
      for (;;) {
        const r = await perguntarComBotoes([
          { valor: "sim", rotulo: TEXTOS.simFazer[acao.acao] },
          { valor: "nao", rotulo: TEXTOS.agoraNao },
        ]);
        const n = normalizar(r.texto ?? "");
        const nao = r.valor === "nao" || (!r.valor && (NAO.test(n) || DEPOIS.test(n)));
        const sim = r.valor === "sim" || (!r.valor && !nao && SIM.test(n));
        if (sim) {
          const escolha: EscolhaGanhos = { ver: j().escolha?.ver ?? [], fazer: [acao.acao] };
          trabalhar("carregando");
          await comTentativas(() => o().servicos.gravarLinha(ferramentaId(), { liberacoes: { ver: escolha.ver, fazer: escolha.fazer } }), "nao_gravou_escolha");
          trabalhar(null);
          salvar({ escolha, fazerRespondido: true });
          await gravarJa();
          return;
        }
        if (nao) {
          salvar({ fazerRespondido: true });
          await gravarJa();
          return;
        }
        await falar(TEXTOS.toqueNumaOpcao);
      }
    };

    /**
     * Liga a conexão. O servidor só liga o que foi conferido (`falta_conferir`):
     * aí repetir o "ligar" não adianta (N6). A conversa volta a conferir ou,
     * na autorização (o aviso da renovação), a entrar de novo. False: voltou a um passo.
     */
    const ativarConferida = async (s: string): Promise<boolean> => {
      for (;;) {
        trabalhar("carregando");
        setAguardando(TEXTOS.ligando(s));
        try {
          await o().servicos.ativar({ ferramenta_id: ferramentaId() });
          checar();
          setAguardando(null);
          return true;
        } catch (e) {
          if (e instanceof Cancelado || semTabelaNo(e)) throw e;
          checar();
          setAguardando(null);
          if (ehMotivo(e, "falta_conferir")) {
            const autorizacao = ehAutorizacao();
            await mostrarErro(erroPorMotivo("falta_conferir", s, { autorizacao }));
            setUltimoErro(null);
            if (autorizacao) autorizarDireto = true;
            salvar(autorizacao ? { chaveGuardada: false, conferencia: undefined, passo: "chave" } : { conferencia: undefined, passo: "conferir" });
            await gravarJa();
            return false;
          }
          await mostrarErro(erroPorMotivo(ehMotivo(e, "rede") ? "rede" : "nao_ligou", s, opcoesDoErro()), [], { detalhe: detalheDe(e) });
          setUltimoErro(null);
        }
      }
    };

    /** O fim. False: o servidor pediu para conferir de novo (a conversa volta a um passo). */
    const passoFim = async (): Promise<boolean> => {
      const s = sistemaNome();
      if (!j().ativada) {
        await perguntarOQueFaz(s);
        if (!(await ativarConferida(s))) return false;
        // A linha agora é `conectada`: a jornada não é mais gravada (o servidor grava nela).
        if (timerGravar.current) { clearTimeout(timerGravar.current); timerGravar.current = null; }
        semGravar.current = true;
        local({ ativada: true });
      }
      trabalhar("check");
      const escolha = j().escolha ?? { ver: [], fazer: [] };
      const comEstoque = j().conferencia?.produtos?.com_estoque === true;
      const linhas = [...escolha.ver, ...escolha.fazer]
        .map((k) => TEXTOS.mudancas[k === "produtos" && !comEstoque ? "produtos_sem_estoque" : k]?.(s))
        .filter((x): x is string => !!x);
      // O que o sistema não libera (o catálogo, ou o manual lido); o estoque sai da lista quando a leitura trouxe.
      const naoDa = (j().analise?.ganhos?.nao_libera ?? [])
        .map((n) => n.titulo?.trim())
        .filter((t): t is string => !!t && !(comEstoque && /estoque/i.test(t)));
      // Sem nada que muda, só o pronto (nada de "O que muda a partir de hoje:" sem itens).
      await falar([
        linhas.length ? TEXTOS.pronto(s) : TEXTOS.prontoSemMudancas(s), ...linhas.map((l) => `• ${l}`),
        ...(naoDa.length ? [TEXTOS.aindaNaoDa, ...naoDa.map((t) => `• ${t}`)] : []),
      ].join("\n"));
      await perguntarComBotoes([{ valor: "sair", rotulo: TEXTOS.voltarPlataforma, principal: true }]);
      setTerminou(true);
      o().aoTerminar();
      return true;
    };

    /* ----- conexão já ligada ----- */

    /** Troca a chave da conexão ligada: guarda a nova e confere (Bling: entra de novo na tela dele). */
    const trocarChave = async (linha: LinhaConexao, coladas: readonly string[]): Promise<void> => {
      const s = sistemaNome();
      if (chaveDoAcesso().modo === "autorizacao") {
        await abrirAutorizacao(s);
        return;
      }
      const campos = camposDaChave(chaveDoAcesso());
      const lista = campos.length ? campos : [CHAVE_INTEIRA];
      const valores: Record<string, string> = {};
      preencher(lista, valores, coladas);
      if ((await pedirValores(s, lista, valores)) === "guiar") await modoGuiado(s, lista, valores, true);
      await guardarAChave(s, valorDaChave(campos, valores));
      local({ parte: undefined });
      await conferirLigada(linha, true, true);
    };

    /** Confere a linha ligada (só leitura; nunca `preparar`). Chave recusada na conexão desta conversa: a chave nova no mesmo campo. */
    async function conferirLigada(linha: LinhaConexao, daConversa: boolean, trocou: boolean): Promise<void> {
      const s = sistemaNome();
      const autorizacao = ehAutorizacao();
      for (;;) {
        const r = await conferirUmaVez(linha.id, s);
        checar();
        if (r.ok) {
          trabalhar("check");
          setUltimoErro(null);
          local({ conferencia: r.areas });
          await falar([TEXTOS.deuCerto(o().nome), trocou ? TEXTOS.chaveNovaFunciona : null, fraseDaConferencia(s, r.areas, o().agora?.())].filter(Boolean).join(" "));
          return;
        }
        trabalhar(null);
        const f = r as FalhaConferencia;
        const erro = erroPorMotivo(f.motivo, s, opcoesDoErro({ area: f.area ?? null, autorizacao, catalogo: false }));
        const trocar = daConversa && erro.remedio === "outra_chave";
        // Aqui a receita não muda: o remédio é trocar a chave (a conexão é desta conversa) ou tentar de novo.
        const e = await mostrarErro(
          trocar ? { ...erro, acao: autorizacao ? TEXTOS.entrarCom(s) : TEXTOS.trocarChave } : { ...erro, acao: TEXTOS.tentarDeNovo, remedio: "tentar" },
          [],
          { secreto: trocar && !autorizacao, detalhe: detalheDaFalha(f) },
        );
        setUltimoErro(null);
        if (trocar) {
          // A chave nova colada no campo do erro (sozinha, as partes juntas ou numa frase): todas valem.
          await trocarChave(linha, e.tipo === "texto" ? chavesDoCampo(e.valor) : []);
          return;
        }
      }
    }

    /**
     * "Mudar o que a IA faz": o cartão de ganhos só com as ações (nada marcado
     * vale: a IA só lê), grava as `liberacoes`, confere (só leitura) e liga de
     * novo, para o servidor ligar os eventos do que foi marcado.
     */
    const mudarOQueFaz = async (linha: LinhaConexao, atuais: EscolhaGanhos): Promise<EscolhaGanhos> => {
      const s = sistemaNome();
      const daAnalise = j().analise?.ganhos?.fazer ?? [];
      const marcadas = atuais.fazer.filter((a) => daAnalise.some((f) => f.acao === a));
      await falar(TEXTOS.marqueOQueFaz(s));
      const id = mostrar({
        tipo: "ganhos", sistema: s, ver: [],
        fazer: daAnalise.map((f) => ({ acao: f.acao, titulo: f.titulo, exemplo: f.exemplo, marcado: marcadas.includes(f.acao) })),
        naoLibera: [], escolha: { ver: [], fazer: marcadas }, rotuloConfirmar: TEXTOS.salvar, permiteNada: true,
      });
      let fazer: string[] | null = null;
      while (!fazer) {
        const e = await esperar(["ganhos", "texto"], [id], { exemplo: TEXTOS.exemploSalvar });
        if (e.tipo === "ganhos") {
          fazer = e.escolha.fazer;
          pessoa(TEXTOS.salvar);
          break;
        }
        if (e.tipo !== "texto") continue;
        pessoa(e.valor);
        await falar(TEXTOS.toqueEmSalvar);
      }
      const novas: EscolhaGanhos = { ver: atuais.ver, fazer };
      trabalhar("carregando");
      await comTentativas(() => o().servicos.gravarLinha(linha.id, { liberacoes: { ver: novas.ver, fazer: novas.fazer } }), "nao_gravou_escolha");
      // Confere (só leitura) e liga de novo: o servidor liga os eventos do que ficou marcado.
      for (;;) {
        const r = await conferirUmaVez(linha.id, s);
        checar();
        if (r.ok) break;
        trabalhar(null);
        const f = r as FalhaConferencia;
        await mostrarErro({ ...erroPorMotivo(f.motivo, s, opcoesDoErro({ area: f.area ?? null, autorizacao: ehAutorizacao(), catalogo: false })), acao: TEXTOS.tentarDeNovo, remedio: "tentar" }, [], { detalhe: detalheDaFalha(f) });
        setUltimoErro(null);
      }
      for (;;) {
        trabalhar("carregando");
        setAguardando(TEXTOS.ligando(s));
        try {
          await o().servicos.ativar({ ferramenta_id: linha.id });
          checar();
          break;
        } catch (e) {
          if (e instanceof Cancelado || semTabelaNo(e)) throw e;
          checar();
          await mostrarErro(erroPorMotivo(ehMotivo(e, "rede") ? "rede" : "nao_ligou", s, opcoesDoErro()), [], { detalhe: detalheDe(e) });
          setUltimoErro(null);
        } finally {
          setAguardando(null);
        }
      }
      trabalhar("check");
      local({ escolha: novas });
      await falar(novas.fazer.length
        ? [TEXTOS.agoraFaz, ...novas.fazer.map((a) => TEXTOS.mudancas[a]?.(s)).filter((x): x is string => !!x).map((l) => `• ${l}`)].join("\n")
        : TEXTOS.soLe(s));
      return novas;
    };

    /** "Desconectar", com a confirmação em palavras simples. Devolve true quando desligou. */
    const desconectarAqui = async (linha: LinhaConexao): Promise<boolean> => {
      const s = sistemaNome();
      await falar(TEXTOS.confirmarDesconectar(s));
      const r = await perguntarComBotoes([
        { valor: "desconectar", rotulo: TEXTOS.desconectarBotao, principal: true },
        { valor: "cancelar", rotulo: TEXTOS.cancelar },
      ]);
      const n = r.texto ? normalizar(r.texto) : "";
      const sim = r.valor === "desconectar" || (!!n && /descon|^sim|^pode|confirm/.test(n) && !/\bnao\b|cancel/.test(n));
      if (!sim) {
        await falar(TEXTOS.naoDesconectou(s));
        return false;
      }
      trabalhar("carregando");
      await comTentativas(() => o().servicos.desconectar({ ferramenta_id: linha.id }), "nao_desconectou");
      trabalhar(null);
      await falar(TEXTOS.desconectado(s));
      await perguntarComBotoes([{ valor: "sair", rotulo: TEXTOS.voltarPlataforma, principal: true }]);
      return true;
    };

    /**
     * `preparar` disse que o sistema já está ligado por outro caminho (um
     * destino que esta conversa não criou): ela não mexe nele. Oferece conferir
     * (só leitura) e voltar; não volta ao roteiro.
     */
    const conectadoPorOutroCaminho = async (): Promise<never> => {
      const s = sistemaNome();
      const id = ferramentaId();
      trabalhar(null);
      setAguardando(null);
      setUltimoErro(TEXTOS.conectadoPorOutroCaminho(s));
      await falar(TEXTOS.conectadoPorOutroCaminho(s));
      for (;;) {
        const r = await perguntarComBotoes([
          { valor: "conferir", rotulo: TEXTOS.conferirDeNovo, principal: true },
          { valor: "sair", rotulo: TEXTOS.voltarPlataforma },
        ]);
        const n = r.texto ? normalizar(r.texto) : "";
        const valor = r.valor ?? (/confer/.test(n) || SIM.test(n) ? "conferir" : /volt|sair|nao|depois|plataforma/.test(n) ? "sair" : null);
        if (valor === "sair") break;
        if (valor === "conferir") await conferirLigada({ id } as LinhaConexao, false, false);
        else await falar(TEXTOS.toqueNumaOpcao);
      }
      setTerminou(true);
      o().aoTerminar();
      return new Promise<never>(() => {});
    };

    /**
     * A conexão já está ligada (pelo Studio ou numa conversa anterior): sem
     * refazer o passo a passo e sem gravar a jornada. Feita por esta conversa:
     * conferir de novo, trocar a chave, mudar o que a IA faz (quando o sistema
     * deixa), desconectar ou voltar. Feita pela equipe técnica: só conferir
     * (quando a receita tem leituras).
     */
    const jaConectada = async (linha: LinhaConexao, retorno: RetornoDaAutorizacao | null) => {
      const s = sistemaNome();
      linhaId.current = linha.id;
      semGravar.current = true;
      setJaLigada(true);
      setCarregando(false);
      const daConversa = feitaPelaConversa(linha);
      const podeConferir = linha.temLeituras !== false;
      const autorizacao = ehAutorizacao();
      const podeMudar = daConversa && (j().analise?.ganhos?.fazer ?? []).length > 0;
      let liberacoes = liberacoesDe(linha.liberacoes);

      if (retorno && daConversa) {
        // Entrou de novo com o Bling (trocar a chave): guarda e confere; não deu, a fala do motivo e a tela outra vez.
        const motivo = await resultadoDaVolta(retorno);
        if (motivo === null) {
          await falar(TEXTOS.autorizouCurto(s));
          await conferirLigada(linha, daConversa, true);
        } else {
          await depoisDaVoltaRuim(motivo, s);
          await abrirAutorizacao(s);
        }
      }

      if (daConversa) await falar(`${TEXTOS.jaConectada(s)} ${TEXTOS.oQueFazer}`);
      else await falar([TEXTOS.jaConectada(s), TEXTOS.feitaPelaEquipe, podeConferir ? TEXTOS.querConferir : null].filter(Boolean).join(" "));

      for (;;) {
        const opcoes: OpcaoResposta[] = [];
        if (podeConferir) opcoes.push({ valor: "conferir", rotulo: TEXTOS.conferirDeNovo, principal: true });
        if (daConversa) {
          opcoes.push({ valor: "trocar", rotulo: autorizacao ? TEXTOS.entrarCom(s) : TEXTOS.trocarChave, principal: !podeConferir });
          if (podeMudar) opcoes.push({ valor: "mudar", rotulo: TEXTOS.mudarOQueFaz });
          opcoes.push({ valor: "desconectar", rotulo: TEXTOS.desconectarBotao });
        }
        opcoes.push({ valor: "sair", rotulo: TEXTOS.voltarPlataforma, principal: opcoes.length === 0 });
        const r = await perguntarComBotoes(opcoes);
        const n = r.texto ? normalizar(r.texto) : "";
        const valor = r.valor
          ?? (/descon|deslig/.test(n) && daConversa ? "desconectar"
            : /\b(mud|faz|acao|acoes)/.test(n) && podeMudar ? "mudar"
              : /(troc|chave|entrar)/.test(n) && daConversa ? "trocar"
                : (/confer/.test(n) || SIM.test(n)) && podeConferir ? "conferir"
                  : /volt|sair|nao|depois|plataforma/.test(n) ? "sair" : null);
        if (valor === "sair") break;
        if (valor === "conferir") await conferirLigada(linha, daConversa, false);
        else if (valor === "trocar") await trocarChave(linha, []);
        else if (valor === "mudar") liberacoes = await mudarOQueFaz(linha, liberacoes);
        else if (valor === "desconectar") { if (await desconectarAqui(linha)) break; }
        else await falar(TEXTOS.toqueNumaOpcao);
      }
      setTerminou(true);
      o().aoTerminar();
    };

    /**
     * A conexão está desligada (o destino foi apagado, ou ele desconectou):
     * nunca diz "está conectado". "Conectar de novo" volta ao acesso com a
     * receita que já existe (preparando o destino de novo, porque ele pediu),
     * ou ao passo do manual (ou do sistema) quando não há receita guardada.
     */
    const perguntarSeReliga = async (linha: LinhaConexao): Promise<boolean> => {
      const s = sistemaNome();
      linhaId.current = linha.id;
      // O cabeçalho, a faixa e o painel seguem a linha: nada de "conexão pronta" nem "Acesso · liberado" (C13).
      setDesligada(true);
      setCarregando(false);
      await falar(TEXTOS.desligada(s));
      for (;;) {
        const r = await perguntarComBotoes([
          { valor: "religar", rotulo: TEXTOS.conectarDeNovo, principal: true },
          { valor: "sair", rotulo: TEXTOS.voltarPlataforma },
        ]);
        const n = r.texto ? normalizar(r.texto) : "";
        const valor = r.valor ?? (SIM.test(n) || /conect|ligar/.test(n) ? "religar" : /volt|sair|nao|depois/.test(n) ? "sair" : null);
        if (valor === "sair") {
          setTerminou(true);
          o().aoTerminar();
          return false;
        }
        if (valor === "religar") return true;
        await falar(TEXTOS.toqueNumaOpcao);
      }
    };

    /** "Conectar de novo": o acesso com a receita que já existe, ou o manual (ou o sistema) quando não há receita. */
    const religar = async (linha: LinhaConexao): Promise<void> => {
      linhaId.current = linha.id;
      // Desconectar apaga o aplicativo junto com o acesso: para religar, ele cola de novo.
      const limpo: Partial<EstadoJornada> = {
        chaveGuardada: false, appGuardado: false, ativada: false, conferencia: undefined, autorizando: false, parte: undefined, fazerRespondido: undefined,
      };
      if (j().receita && j().analise) {
        salvar({ ...limpo, passo: "chave", preparada: false });
        setDesligada(false);
        if ((await prepararComCorrecao()) === true) {
          salvar({ preparada: true });
        } else {
          salvar({ passo: "manual", esperandoManual: true, motivoManual: doCatalogo() ? "catalogo" : "outro_manual", analise: undefined, receita: undefined, hosts: undefined, assinatura: undefined, host: undefined });
        }
        await gravarJa();
        return;
      }
      const cat = sistemaPorId(linha.sistema) ?? sistemaPorNome(linha.nome);
      const nome = cat?.nome ?? linha.nome?.trim() ?? null;
      if (!nome) {
        salvar({ ...limpo, passo: "sistema" });
        setDesligada(false);
        return;
      }
      const sistema = { id: cat?.id ?? null, nome };
      const garantida = await comTentativas(() => o().servicos.garantirLinha({ orgId: o().orgId, atual: linha, sistema: sistema.id, nome }), "nao_gravou");
      linhaId.current = garantida.id;
      salvar({
        ...limpo, sistema, passo: "manual", manual: undefined, analise: undefined, receita: undefined, hosts: undefined, assinatura: undefined, host: undefined,
        preparada: false, escolha: undefined,
        esperandoManual: false, motivoManual: undefined,
      });
      setDesligada(false);
      await gravarJa();
    };

    /** A linha de agora, para o passo 1 depois de "Trocar" (o `garantirLinha` reaproveita ela). */
    const linhaAtual = (): LinhaConexao | null => (linhaId.current
      ? { id: linhaId.current, nome: j().sistema?.nome ?? null, sistema: j().sistema?.id ?? null, status: "conectando", jornada: {}, liberacoes: {} } as LinhaConexao
      : null);

    /** Os passos, do que está gravado até o fim. "Trocar" volta ao passo 1 sem perder a linha. */
    const rodarPassos = async (linha: LinhaConexao | null, erroInicial: string | null) => {
      let erroDaAutorizacao = erroInicial;
      let sugestao = linha;
      for (;;) {
        checar();
        try {
          const passo = jRef.current.passo;
          if (passo === "abertura") salvar({ passo: "sistema" });
          else if (passo === "sistema") {
            const ligada = await passoSistema(sugestao);
            if (ligada) { await jaConectada(ligada, null); return; }
          } else if (passo === "manual") await passoManual();
          else if (passo === "ganhos") await passoGanhos();
          else if (passo === "chave") { const e = erroDaAutorizacao; erroDaAutorizacao = null; await passoChave(e); }
          else if (passo === "conferir") await passoConferir();
          else if (await passoFim()) return;
        } catch (e) {
          if (!(e instanceof Troca)) throw e;
          await trocarDeSistema();
          sugestao = linhaAtual();
          erroDaAutorizacao = null;
        }
        retomou = false;
      }
    };

    /** Lê a linha; a falha (internet, banco) mostra o cartão com "Tentar de novo" e nunca recomeça do zero. */
    const carregarLinha = async (): Promise<LinhaConexao | null | "sem_tabela"> => {
      for (;;) {
        try {
          const l = await o().servicos.carregar({ orgId: o().orgId, ferramentaId: o().ferramentaId });
          checar();
          return l;
        } catch (e) {
          if (e instanceof Cancelado) throw e;
          checar();
          if (semTabelaNo(e)) return "sem_tabela";
          console.warn("Não deu para ler a conexão.", e);
          setCarregando(false);
          await mostrarErro(ehMotivo(e, "rede")
            ? erroPorMotivo("rede", "seu sistema")
            : { motivo: "outro", mensagem: TEXTOS.naoAbriu, acao: TEXTOS.tentarDeNovo, remedio: "tentar" });
          setUltimoErro(null);
        }
      }
    };

    /** Quantas partes tem o passo a passo deste sistema (para "na parte 3 de 4"). */
    const totalDePartes = (): number | null => {
      const cat = catalogo();
      const guia = ehAutorizacao()
        ? guiaDeAcesso(cat?.id, { linkDeVolta: linkDeVolta() })
        : (guiaDeAcesso(cat?.id) ?? guiaDoManual(sistemaNome(), chaveDoAcesso()));
      return guia?.partes.length || null;
    };

    /** "Bem-vindo de volta…": um "Paramos" só, com o passo certo e, no passo a passo, a parte (N4). */
    const falaDaRetomada = (inicial: EstadoJornada) => {
      if (inicial.passo === "fim" && !inicial.ativada) return TEXTOS.retomadaFim(o().nome);
      if (inicial.passo === "manual" && inicial.esperandoManual) {
        return inicial.mensagemVista ? TEXTOS.retomadaSuporte(o().nome, sistemaNome()) : TEXTOS.retomadaOutroManual(o().nome, sistemaNome());
      }
      const total = inicial.passo === "chave" && inicial.parte !== undefined ? totalDePartes() : null;
      return TEXTOS.retomadaOnde(o().nome, ondeParou(inicial.passo, sistemaNome(), inicial.parte ?? null, total));
    };

    void (async () => {
      try {
        const lida = await carregarLinha();
        if (lida === "sem_tabela") { await semTabela(); return; }
        const linha = lida;
        const inicial = lerJornada(linha?.jornada);
        jRef.current = inicial;
        setJornada(inicial);
        if (linha && inicial.passo !== "abertura") linhaId.current = linha.id;

        if (linha?.status === "conectada" || linha?.status === "desconectada") {
          const cat = sistemaPorId(linha.sistema) ?? sistemaPorNome(linha.nome);
          local({ sistema: inicial.sistema ?? { id: cat?.id ?? null, nome: cat?.nome ?? linha.nome?.trim() ?? "sistema" } });
        }

        let retornoPendente = o().retorno ?? null;
        let erroDaAutorizacao: string | null = null;
        /** O começo (ligada, desligada, volta do sistema ou retomada) já passou: "Tentar de novo" retoma dos passos. */
        let comecou = false;
        /** Ele já pediu "Conectar de novo": "Tentar de novo" religa sem perguntar outra vez. */
        let pediuReligar = false;

        /** O começo da conversa. False: a conversa acabou ali (ligada, ou ele foi embora). */
        const comeco = async (): Promise<boolean> => {
          const retorno = retornoPendente;
          retornoPendente = null;
          if (linha?.status === "conectada") {
            await jaConectada(linha, retorno);
            return false;
          }
          setCarregando(false);
          if (linha?.status === "desconectada") {
            if (!pediuReligar) {
              if (!(await perguntarSeReliga(linha))) return false;
              pediuReligar = true;
            }
            await religar(linha);
          } else if (retorno && linhaId.current && inicial.passo === "chave") {
            // A volta do Bling: o `finalizar` já saiu na montagem; aqui ela só espera a resposta.
            const motivo = await resultadoDaVolta(retorno);
            if (motivo === null) {
              salvar({ autorizando: false, chaveGuardada: true, passo: "conferir" });
              await falar(TEXTOS.autorizouCurto(inicial.sistema?.nome ?? "sistema"));
            } else {
              salvar({ autorizando: false });
              erroDaAutorizacao = motivo;
            }
          } else if (inicial.passo === "abertura") {
            // Sem abertura: o passo 1 já começa com as boas-vindas (ou com a pergunta do sistema).
            salvar({ passo: "sistema" });
          } else {
            retomou = true;
            // Parou no passo 1 (depois de "Trocar"): ela pergunta o sistema de novo, sem o do convite.
            if (inicial.passo === "sistema") ignorarSugestao = true;
            await falar(falaDaRetomada(inicial));
          }
          return true;
        };

        /** A linha que os passos reaproveitam: depois de um "Trocar" no começo, a de agora. */
        let sugestao: LinhaConexao | null = linha;
        /** Ele tocou em "Trocar" fora dos passos (no cartão de erro do "Conectar de novo"): o passo 1. */
        let trocar = false;

        // Nenhuma falha prende, nem no começo (a conexão ligada ou desligada, N5): uma exceção
        // inesperada vira o cartão de erro, e "Tentar de novo" retoma de onde parou.
        for (;;) {
          try {
            if (trocar) {
              // O começo não se repete: depois da troca, a conversa segue nos passos, com a linha de agora como sugestão.
              trocar = false;
              comecou = true;
              erroDaAutorizacao = null;
              await trocarDeSistema();
              sugestao = linhaAtual();
            }
            if (!comecou) {
              const segue = await comeco();
              comecou = true;
              if (!segue) return;
            }
            await rodarPassos(sugestao, erroDaAutorizacao);
            return;
          } catch (e) {
            if (e instanceof Cancelado) throw e;
            if (e instanceof Troca) { trocar = true; continue; }
            if (semTabelaNo(e)) { await semTabela(); return; }
            console.error("A conversa de conexão parou.", e);
            erroDaAutorizacao = null;
            setOcupado(false);
            setDigitando(false);
            setCarregando(false);
            try {
              await mostrarErro(erroPorMotivo("nao_continuou", sistemaNome()));
            } catch (x) {
              // "Trocar" também vale no cartão de "Não deu para continuar".
              if (x instanceof Troca) { trocar = true; continue; }
              throw x;
            }
            setUltimoErro(null);
          }
        }
      } catch (e) {
        if (e instanceof Cancelado) return;
        console.error("A conversa de conexão parou.", e);
      }
    })();
    // Uma vez, quando o chat abre; o resto é lido pelos refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [op.iniciar]);

  /* ---------- o que a tela mostra ---------- */

  const j = jornada;
  const visivel = passoVisivel(j.passo);
  const ordem = PASSOS_VISIVEIS.indexOf(visivel);
  const painel: ItemDoPainelConexao[] = PASSOS_DA_BARRA.map(({ chave: passo, painel: rotulo }, i) => {
    let valor: string | null = null;
    if (passo === "sistema" && j.sistema && (i < ordem || jaLigada || desligada)) valor = j.sistema.nome;
    // Desligada: o acesso e a conferência de antes não valem mais (nada de "Acesso · liberado").
    if (passo === "acesso" && !desligada && (j.chaveGuardada || jaLigada)) valor = "liberado";
    if (passo === "conferencia" && j.conferencia && !desligada) valor = resumoDaConferencia(j.conferencia);
    // A conexão já ligada: o que existe está pronto (o painel não mostra "0 de 3").
    if (jaLigada && !valor && passo === "sistema") valor = "pronto";
    return { passo, rotulo, valor };
  });
  const cat = sistemaPorId(j.sistema?.id);
  /** "Trocar" no painel (e na ajuda): o sistema escolhido, e nada guardado ainda. */
  const podeTrocar = !jaLigada && !desligada && !terminou && !!j.sistema && podeTrocarNo(j);
  /** "Ver em vídeo": o sistema tem guia em vídeo, no acesso ou na conexão ligada (trocar a chave pelo passo a passo); nunca desligada. */
  const temVideo = !!guiaDoSistema(j.sistema?.id) && (visivel === "acesso" || jaLigada) && !desligada;

  return {
    carregando,
    mensagens,
    pergunta,
    digitando,
    simbolo,
    ativos,
    escolhidos,
    ocupado,
    jornada: j,
    passo: j.passo,
    passoVisivel: visivel,
    sistema: j.sistema?.nome ?? null,
    autorizacao: (cat?.chave.modo ?? j.analise?.chave.modo) === "autorizacao",
    painel,
    ultimoErro,
    ajudaAberta,
    setAjudaAberta,
    terminou,
    aguardando,
    jaLigada,
    desligada,
    podeTrocar,
    podePassoAPasso,
    temVideo,
    tocar,
    enviarTexto,
    mudarGanhos,
    explicarDeNovo,
    mostrarMensagemDoSuporte: () => mostrarMensagemDoSuporte(),
    textoDoSuporte,
    /** O "Trocar" do painel e da ajuda. */
    trocarSistema: () => tocar(null, { tipo: "opcao", valor: TROCAR_SISTEMA }),
    /** "Me mostra passo a passo" (no menu de ajuda): o mesmo que "Me ajuda a encontrar". */
    pedirPassoAPasso: () => {
      setAjudaAberta(false);
      // Durante uma fala não há espera: o pedido fica guardado e vale na próxima.
      if (espera.current?.aceita.has("opcao")) tocar(null, { tipo: "opcao", valor: PASSO_A_PASSO });
      else passoAPassoPedido.current = true;
    },
    /** "Ver em vídeo" (no menu de ajuda). */
    pedirVideo: () => {
      setAjudaAberta(false);
      opRef.current.aoPedirVideo?.();
    },
  };
}

export type JornadaConexao = ReturnType<typeof useJornadaConexao>;
