import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import { idSistemaPorNome } from "@/lib/sistemas";

/**
 * A ferramenta da empresa que a conversa do onboarding perguntou ("você usa
 * algum sistema para cadastrar clientes, produtos ou pedidos?").
 *
 * A fonte é a tabela `public.ferramentas_da_empresa` (uma linha por sistema da
 * org): o convite do canto aparece em qualquer aparelho, o "Agora não" fica
 * registrado e o Studio liga a ferramenta ao destino quando a integração é
 * ativada. A resposta também fica no `localStorage` deste navegador, que vale
 * enquanto a tabela não existe no banco (a migration chega depois do front),
 * enquanto a 1ª leitura não volta e enquanto a resposta está sendo gravada.
 * Erro de leitura (rede, permissão) conta como "sem ferramenta": nada quebra.
 * A leitura se repete ao voltar à aba e ao voltar a rede (no máximo 1 vez a
 * cada 30 s por org) e, depois de um erro, 1 vez em 30 s. Se a resposta deste
 * aparelho não chegou ao banco (rede, ou respondida antes da migration), ela é
 * gravada de novo 1 vez por sessão.
 *
 * A ferramenta "da vez" é a linha `a_conectar` mais recente. "Começar agora"
 * só marca neste aparelho que o convite foi aberto e leva à conversa "Conectar
 * meu sistema" (`linkDaConexao`); o status no banco muda na conversa
 * (`conectando`, `conectada`, `desconectada`), ao ativar a integração pelo
 * Studio (`ligarFerramentaAoDestino`) ou no "Agora não" (`dispensada`).
 *
 * Cada linha pode ter `sistema`, o id do catálogo (src/lib/sistemas.ts): a
 * resposta do onboarding grava `bling`, `omie` ou `tiny` quando reconhece o
 * nome. O banco aceita no máximo uma linha por sistema em cada org.
 *
 * Responder de novo "uso o X" reabre o convite do X, e só dele:
 * - se o X já tem uma linha que não é a do onboarding (a conversa, o Studio), a
 *   resposta vale para ela: `dispensada` volta para `a_conectar`, `a_conectar`
 *   fica; a linha do onboarding não muda (senão o convite voltaria para um
 *   sistema de que a pessoa nem falou);
 * - senão, a linha do onboarding `dispensada` volta para `a_conectar` (com o
 *   nome novo, se veio); se ela já é da conversa de conexão, o X ganha uma linha
 *   `a_conectar` de origem `conversa`, para o convite prometido aparecer.
 * Quando uma linha fica `a_conectar` pela resposta, a marca "aberta" deste
 * aparelho sai e o convite volta a "pendente". "Não usamos" dispensa a linha do
 * onboarding que ainda estava `a_conectar`. As linhas que a conversa de conexão
 * cuida (`conectando`, `conectada`, `desconectada`) nunca mudam pela resposta.
 * Cada UPDATE da resposta exige o status lido: se a linha mudou no meio (outra
 * aba), a resposta não grava nada. Um 23505 também é corrida, e vale a regra da
 * outra linha. `situacaoDoSistema` diz à conversa do onboarding em que pé está a
 * conexão de um sistema, pelo que já foi lido.
 */

export interface RespostaFerramenta {
  /** true usa, false não usa, null não sabe (ou não deu para entender). */
  usa: boolean | null;
  /** O nome do sistema, quando a resposta trouxe um. */
  nome: string | null;
}

export type SituacaoConvite = "pendente" | "aberto" | "dispensado";

export interface RegistroFerramenta extends RespostaFerramenta {
  convite: SituacaoConvite;
  /** Quando foi respondido (ISO). */
  em: string;
  /** O id da linha em `ferramentas_da_empresa`, quando a ferramenta vem do banco. */
  id?: string | null;
}

export type TipoFerramenta = "erp" | "crm" | "financeiro" | "planilha" | "outro";
/**
 * a_conectar (convite pendente) · conectando (a conversa começou) · conectada
 * (tem destino) · dispensada ("Agora não") · desconectada (o dono desligou, ou
 * o destino foi apagado: o gatilho do banco troca `conectada` sem destino por
 * `desconectada`).
 */
export type StatusFerramenta = "a_conectar" | "conectando" | "conectada" | "dispensada" | "desconectada";
/** onboarding · conversa ("Conectar meu sistema") · studio · manual. O banco exige sempre. */
export type OrigemFerramenta = "onboarding" | "conversa" | "studio" | "manual";

/** Uma linha de `public.ferramentas_da_empresa` (contrato local; ver `tabela()`). */
export interface LinhaFerramenta {
  id: string;
  org_id: string;
  nome: string | null;
  tipo: TipoFerramenta;
  /** Id do sistema no catálogo (`bling`, `omie`, `tiny`); nulo fora do catálogo. */
  sistema: string | null;
  origem: OrigemFerramenta;
  status: StatusFerramenta;
  webhook_endpoint_id: string | null;
  /** O serviço do cofre da conexão feita pela conversa (`conexao_<8 hex>`); nulo no Studio. */
  segredo?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * O nome como o banco guarda em `nome_normalizado`: minúsculas, cada sequência
 * de espaços (tab e quebra de linha também) vira um espaço só, sem espaços nas
 * pontas. Acento fica. Nulo quando não há nome (ou só espaços).
 */
export function nomeNormalizado(nome: string | null | undefined): string | null {
  if (nome == null) return null;
  const n = nome.replace(/\s+/g, " ").trim().toLowerCase();
  return n || null;
}

/** Os dois nomes falam do mesmo sistema: o mesmo do catálogo ("bling erp" e "Bling") ou o mesmo nome normalizado. */
export function mesmoSistema(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = nomeNormalizado(a);
  const nb = nomeNormalizado(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const sistema = idSistemaPorNome(a);
  return !!sistema && sistema === idSistemaPorNome(b);
}

/** A conversa "Conectar meu sistema"; com o id, a conexão dessa linha. */
export function linkDaConexao(id?: string | null): string {
  return id ? `/integracoes/conectar?ferramenta_id=${encodeURIComponent(id)}` : "/integracoes/conectar";
}

/* ---------- entender a resposta ---------- */

const normalizar = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Nomes conhecidos: o jeito de escrever → o nome como aparece na tela, e o tipo. */
const CONHECIDOS: { padrao: RegExp; nome: string; tipo: TipoFerramenta; fraco?: boolean }[] = [
  { padrao: /\bbling\b/, nome: "Bling", tipo: "erp" },
  { padrao: /\bomie\b/, nome: "Omie", tipo: "erp" },
  { padrao: /\btiny\b/, nome: "Tiny", tipo: "erp" },
  { padrao: /\bconta ?azul\b/, nome: "Conta Azul", tipo: "financeiro" },
  { padrao: /\brd ?station\b|\brdstation\b/, nome: "RD Station", tipo: "crm" },
  { padrao: /\bpipedrive\b/, nome: "Pipedrive", tipo: "crm" },
  { padrao: /\bhub ?spot\b/, nome: "HubSpot", tipo: "crm" },
  { padrao: /\btotvs\b|\bprotheus\b/, nome: "Totvs", tipo: "erp" },
  { padrao: /\bsap\b/, nome: "SAP", tipo: "erp" },
  { padrao: /\bsankhya\b/, nome: "Sankhya", tipo: "erp" },
  { padrao: /\bsalesforce\b/, nome: "Salesforce", tipo: "crm" },
  { padrao: /\bzoho\b/, nome: "Zoho", tipo: "crm" },
  { padrao: /\bagendor\b/, nome: "Agendor", tipo: "crm" },
  { padrao: /\bploomes\b/, nome: "Ploomes", tipo: "crm" },
  { padrao: /\bbitrix ?24\b|\bbitrix\b/, nome: "Bitrix24", tipo: "crm" },
  { padrao: /\bolist\b/, nome: "Olist", tipo: "erp" },
  { padrao: /\bnibo\b/, nome: "Nibo", tipo: "financeiro" },
  { padrao: /\bgranatum\b/, nome: "Granatum", tipo: "financeiro" },
  { padrao: /\bgestao ?click\b/, nome: "Gestão Click", tipo: "erp" },
  // Planilha conta como sistema, mas perde para qualquer outro nome na mesma frase.
  { padrao: /\bexcel\b/, nome: "Excel", tipo: "planilha", fraco: true },
  { padrao: /\bgoogle sheets\b|\bplanilhas? (do|no) google\b/, nome: "Google Planilhas", tipo: "planilha", fraco: true },
  { padrao: /\bplanilhas?\b/, nome: "planilha", tipo: "planilha", fraco: true },
];

const INCERTO = /^(nao sei|sei la|talvez|nao tenho certeza|nao lembro|depende|acho que nao sei|ainda nao sei|ainda nao decidi|quem sabe|hmm+)\b|^\?+$/;
const INCERTO_NO_MEIO = /\b(nao sei|talvez|nao tenho certeza)\b/;
const NAO = /^(nao|n|nada|nenhum|nenhuma|nope|negativo|ainda nao|por enquanto nao|so (o|a|uma|um)? ?(caderno|papel|whatsapp))\b|\b(nao usamos|nao uso|nao usa|nao temos|nao tem|nao tenho|nenhum sistema|nenhum|a gente nao)\b/;
/** Palavras de "sim" e de enchimento que vêm antes do nome. */
const ENCHIMENTO = new Set([
  "sim", "s", "uhum", "aham", "claro", "isso", "com", "certeza", "usamos", "uso", "usa", "utilizamos", "utilizo", "temos", "tenho", "tem",
  "a", "o", "os", "as", "um", "uma", "gente", "nos", "eu", "e", "eh", "é", "sistema", "chamado", "chamada", "se", "chama", "de", "do", "da",
  "nome", "hoje", "atualmente", "aqui", "la", "erp", "crm",
]);
/** Onde o nome termina. */
const CORTE = new Set(["e", "mas", "para", "pra", "que", "com", "porque", "pois", "no", "na", "onde", "so", "também", "tambem"]);
/** Palavras genéricas: "sim, um ERP" é "usa", mas sem nome. */
const GENERICO = new Set(["erp", "crm", "sistema", "sistemas", "programa", "software", "outro", "outra", "um", "uma", "sim", "isso", "proprio", "propria", "interno", "interna", "nosso", "nossa"]);
const SIM_NO_COMECO = /^(sim|s|uhum|aham|claro|com certeza|isso|usamos|uso|utilizamos|utilizo|temos|tenho|a gente usa|a gente tem|nos usamos|eu uso)\b/;

const LIMITE_NOME = 40;

/** Pontuação em volta de uma palavra. */
const limparPalavra = (p: string) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/**
 * O que a pessoa respondeu à pergunta do sistema: usa (e qual), não usa, ou
 * não sabe. Uma resposta só com um nome conta como "usa".
 */
export function interpretarFerramenta(texto: string): RespostaFerramenta {
  const n = normalizar(texto).replace(/[.!…]+$/g, "").trim();
  if (!n) return { usa: null, nome: null };
  if (INCERTO.test(n)) return { usa: null, nome: null };
  if (NAO.test(n)) return { usa: false, nome: null };

  // Nome conhecido: vale o primeiro da frase; planilha só se não houver outro.
  const escolhido = conhecidoNaFrase(n);
  if (escolhido) return { usa: true, nome: escolhido.nome };
  if (INCERTO_NO_MEIO.test(n)) return { usa: null, nome: null };

  // Sem nome conhecido: o que sobra depois do "sim, usamos o…", até o primeiro "e", "para"…
  const comecaComSim = SIM_NO_COMECO.test(n);
  const palavras = texto.trim().split(/\s+/).map(limparPalavra).filter(Boolean);
  let i = 0;
  while (i < palavras.length && ENCHIMENTO.has(normalizar(palavras[i]))) i++;
  const nome: string[] = [];
  for (; i < palavras.length; i++) {
    if (nome.length && CORTE.has(normalizar(palavras[i]))) break;
    nome.push(palavras[i]);
  }
  const candidato = nome.join(" ").slice(0, LIMITE_NOME).trim();
  const util = candidato && !nome.every((p) => GENERICO.has(normalizar(p))) ? candidato : null;

  if (comecaComSim) return { usa: true, nome: util };
  // Só um nome curto, sem "sim": conta como "usa".
  if (util && palavras.length <= 4) return { usa: true, nome: util };
  return { usa: null, nome: null };
}

/** O primeiro nome conhecido de uma frase já normalizada; planilha só se não houver outro. */
function conhecidoNaFrase(n: string): { nome: string; tipo: TipoFerramenta } | null {
  const achados = CONHECIDOS.map((c) => {
    const m = c.padrao.exec(n);
    return m ? { nome: c.nome, tipo: c.tipo, pos: m.index, fraco: !!c.fraco } : null;
  }).filter((x): x is { nome: string; tipo: TipoFerramenta; pos: number; fraco: boolean } => !!x);
  const fortes = achados.filter((a) => !a.fraco);
  return (fortes.length ? fortes : achados).sort((a, b) => a.pos - b.pos)[0] ?? null;
}

/** O tipo do sistema pelo nome: ERP, CRM, financeiro, planilha ou outro. */
export function tipoDaFerramenta(nome: string | null | undefined): TipoFerramenta {
  const n = nome ? normalizar(nome) : "";
  return (n && conhecidoNaFrase(n)?.tipo) || "outro";
}

/** "o Bling", "a planilha": o artigo certo antes do nome; sem nome, "o sistema da empresa". */
export function comArtigo(nome: string | null | undefined): string {
  const limpo = nome?.trim();
  if (!limpo) return "o sistema da empresa";
  if (/^planilhas\b/i.test(limpo)) return `as ${limpo}`;
  if (/^planilha/i.test(limpo)) return `a ${limpo}`;
  return `o ${limpo}`;
}

/** O objetivo que o Studio já recebe preenchido. */
export function objetivoPara(nome: string | null | undefined): string {
  return `Quando um negócio for ganho, cadastrar o cliente e mandar o pedido para ${comArtigo(nome)}.`;
}

/**
 * O endereço do Studio (na tela, "Implementação") com a ferramenta, o objetivo
 * e, quando vem do banco, o id da linha.
 */
export function linkDoStudio(nome: string | null | undefined, id?: string | null): string {
  const busca = new URLSearchParams();
  if (nome?.trim()) busca.set("ferramenta", nome.trim());
  busca.set("objetivo", objetivoPara(nome));
  if (id) busca.set("ferramenta_id", id);
  return `/integracoes/implementacao?${busca.toString()}`;
}

/* ---------- o banco ---------- */

/**
 * O acesso à tabela, sem os tipos do banco, num lugar só. `ferramentas_da_empresa`
 * já está em src/integrations/supabase/types.ts, mas o acesso segue sem tipo: o
 * contrato é o local (`LinhaFerramenta`), conferido ao ler, e o select com `->>`
 * (`lerPassosCrus`) estoura o tsc no cliente tipado. DIVIDA_TECNICA.md, item 10.
 */
const tabela = () => (supabase as unknown as SupabaseClient).from("ferramentas_da_empresa");

const COLUNAS = "id, org_id, nome, tipo, sistema, origem, status, webhook_endpoint_id, segredo, created_at, updated_at";

/**
 * Só o passo e a versão da `jornada` das conexões que faltam terminar
 * (`status = conectando`) da org, ainda sem conferir: o resto da jornada pesa até
 * 220 KB por linha. Quem confere o passo e a versão é o cartão
 * (`lerPassosDasConexoes`), para este arquivo não depender da conversa. Erro do
 * banco: lança.
 */
export async function lerPassosCrus(orgId: string): Promise<{ id: string; passo: unknown; v: unknown }[]> {
  const { data, error } = await tabela()
    .select("id, passo:jornada->>passo, v:jornada->>v")
    .eq("org_id", orgId)
    .eq("status", "conectando");
  if (error) throw error;
  return (data ?? []) as unknown as { id: string; passo: unknown; v: unknown }[];
}

interface ErroBanco { code?: string; message?: string }

/**
 * A migration ainda não chegou ao banco: a tabela não existe. Só a tabela:
 * coluna (42703) ou função (42883) inexistente é erro comum, não desliga o banco.
 */
export function semTabela(erro: unknown): boolean {
  const e = (erro ?? {}) as ErroBanco;
  if (e.code === "PGRST205" || e.code === "42P01") return true;
  // Qualquer outro código (42703 coluna, 42883 função…) é erro comum, mesmo quando
  // a mensagem cita a tabela ("column "x" of relation "…" does not exist").
  if (e.code) return false;
  return /could not find the table|^relation .* does not exist/i.test(e.message ?? "");
}

const duplicado = (erro: unknown) => (erro as ErroBanco | null)?.code === "23505";

type EstadoBanco =
  | { fase: "carregando" }
  | { fase: "pronto"; linhas: LinhaFerramenta[] }
  | { fase: "sem_tabela" }
  | { fase: "erro" };

/** O que o banco disse, por org. */
const banco = new Map<string, EstadoBanco>();
/** A fila de escritas de cada org: uma de cada vez, na ordem em que vieram. */
const filas = new Map<string, Promise<unknown>>();
/** Respostas do onboarding ainda sendo gravadas: enquanto isso, vale o `localStorage`. */
const gravando = new Map<string, number>();
/** Convites abertos nesta sessão, para quando o `localStorage` não grava. */
const abertasNaSessao = new Set<string>();
/** Orgs cuja resposta deste aparelho já foi regravada nesta sessão (1 vez só). */
const recuperadas = new Set<string>();
/** Quantos componentes acompanham cada org; sem nenhum, nada de ouvinte nem relógio. */
const assinantes = new Map<string, number>();
/** Quando a última leitura de cada org começou (ms). */
const ultimaLeitura = new Map<string, number>();
/** A nova tentativa marcada depois de um erro de leitura. */
const novasTentativas = new Map<string, ReturnType<typeof setTimeout>>();
/** Orgs que já gastaram a nova tentativa do erro atual. */
const retentadas = new Set<string>();
/**
 * A vez de cada org: sobe a cada leitura e a cada escrita posta na fila. Uma
 * leitura que volta depois de outra leitura ou escrita começar é velha e não
 * vale (senão um "Agora não" recém-gravado voltaria a mostrar o convite).
 */
const vez = new Map<string, number>();
const proximaVez = (orgId: string) => {
  const n = (vez.get(orgId) ?? 0) + 1;
  vez.set(orgId, n);
  return n;
};

/** Intervalo mínimo entre releituras, e a espera da nova tentativa depois de um erro. */
const INTERVALO_RELEITURA = 30_000;

/** Só para os testes: esquece o que o banco disse, as filas e os relógios. */
export function reiniciarFerramentasDoBanco(): void {
  banco.clear();
  filas.clear();
  gravando.clear();
  abertasNaSessao.clear();
  recuperadas.clear();
  ultimaLeitura.clear();
  novasTentativas.forEach((t) => clearTimeout(t));
  novasTentativas.clear();
  retentadas.clear();
  vez.clear();
}

async function buscar(orgId: string): Promise<void> {
  ultimaLeitura.set(orgId, Date.now());
  const minha = proximaVez(orgId);
  try {
    const { data, error } = await tabela().select(COLUNAS).eq("org_id", orgId).order("created_at", { ascending: false });
    // Outra leitura ou uma escrita começou depois desta: a resposta é velha, a mais nova decide.
    if (vez.get(orgId) !== minha) return;
    if (error) {
      if (semTabela(error)) banco.set(orgId, { fase: "sem_tabela" });
      else {
        console.warn("Não deu para ler as ferramentas da empresa.", error);
        banco.set(orgId, { fase: "erro" });
        agendarNovaTentativa(orgId);
      }
    } else {
      const linhas = (data ?? []) as LinhaFerramenta[];
      banco.set(orgId, { fase: "pronto", linhas });
      retentadas.delete(orgId);
      recuperarSeFaltar(orgId, linhas);
    }
  } catch (e) {
    if (vez.get(orgId) !== minha) return;
    console.warn("Não deu para ler as ferramentas da empresa.", e);
    banco.set(orgId, { fase: "erro" });
    agendarNovaTentativa(orgId);
  }
  avisar();
}

/** Depois de um erro de leitura: 1 nova tentativa em 30 s, só enquanto alguém acompanha a org. */
function agendarNovaTentativa(orgId: string): void {
  if (retentadas.has(orgId) || novasTentativas.has(orgId) || !assinantes.has(orgId)) return;
  retentadas.add(orgId);
  novasTentativas.set(orgId, setTimeout(() => {
    novasTentativas.delete(orgId);
    if (assinantes.has(orgId)) void buscar(orgId);
  }, INTERVALO_RELEITURA));
}

/**
 * Relê a org agora (depois de conectar ou desconectar, a lista de Integrações e
 * o convite mudam). Sem esperar os 30 s entre leituras.
 */
export function relerFerramentas(orgId: string | null | undefined): Promise<void> {
  if (!orgId) return Promise.resolve();
  return buscar(orgId);
}

/** Relê uma org se a última leitura tem 30 s ou mais e nada está sendo gravado. */
function relerSePreciso(orgId: string): void {
  const fase = banco.get(orgId)?.fase;
  if (!fase || fase === "carregando" || gravando.has(orgId)) return;
  if (Date.now() - (ultimaLeitura.get(orgId) ?? 0) < INTERVALO_RELEITURA) return;
  void buscar(orgId);
}

/** Voltou à aba ou a rede voltou: relê as orgs que estão na tela. */
function aoVoltar(): void {
  if (document.visibilityState === "hidden") return;
  assinantes.forEach((_, orgId) => relerSePreciso(orgId));
}

/** Um componente passa a acompanhar a org: lê (se preciso) e liga os ouvintes. Devolve o desligar. */
function acompanhar(orgId: string): () => void {
  if (assinantes.size === 0) {
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("online", aoVoltar);
  }
  assinantes.set(orgId, (assinantes.get(orgId) ?? 0) + 1);
  garantirBusca(orgId);
  return () => {
    const n = (assinantes.get(orgId) ?? 1) - 1;
    if (n > 0) {
      assinantes.set(orgId, n);
      return;
    }
    assinantes.delete(orgId);
    const t = novasTentativas.get(orgId);
    if (t) clearTimeout(t);
    novasTentativas.delete(orgId);
    if (assinantes.size === 0) {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("online", aoVoltar);
    }
  };
}

/**
 * A resposta deste aparelho ("usamos um sistema") não está no banco: a gravação
 * falhou (rede) ou foi feita antes da migration. Grava o registro do onboarding
 * de novo, 1 vez por sessão, levando o estado do convite deste aparelho.
 */
function recuperarSeFaltar(orgId: string, linhas: LinhaFerramenta[]): void {
  if (recuperadas.has(orgId) || linhas.some((l) => l.origem === "onboarding")) return;
  const local = lerFerramenta(orgId);
  if (local?.usa !== true) return;
  recuperadas.add(orgId);
  void enfileirar(orgId, () => recuperarOnboarding(orgId, local), true);
}

/** A 1ª leitura de uma org (ou de novo, se a anterior falhou). */
function garantirBusca(orgId: string): void {
  const atual = banco.get(orgId);
  if (atual && atual.fase !== "erro") return;
  banco.set(orgId, { fase: "carregando" });
  void buscar(orgId);
}

/** Põe uma escrita na fila da org; depois dela, relê a tabela. Erro vira aviso no console, nunca exceção. */
function enfileirar(orgId: string, tarefa: () => Promise<void>, resposta = false): Promise<void> {
  if (resposta) gravando.set(orgId, (gravando.get(orgId) ?? 0) + 1);
  // Uma leitura já a caminho fotografou o banco antes desta escrita: não vale mais.
  proximaVez(orgId);
  const anterior = filas.get(orgId) ?? Promise.resolve();
  const atual = anterior
    .then(async () => {
      if (banco.get(orgId)?.fase === "sem_tabela") return;
      await tarefa();
    })
    .catch((e) => { console.warn("Não deu para gravar a ferramenta da empresa. Ela fica guardada neste aparelho.", e); })
    .then(async () => { if (banco.get(orgId)?.fase !== "sem_tabela") await buscar(orgId); })
    .finally(() => {
      if (resposta) {
        const n = (gravando.get(orgId) ?? 1) - 1;
        if (n > 0) gravando.set(orgId, n);
        else gravando.delete(orgId);
      }
      avisar();
    });
  filas.set(orgId, atual);
  return atual;
}

/** Erro do banco: sem tabela vira "sem_tabela" (e a escrita para); o resto sobe. */
function conferir(orgId: string, error: unknown): boolean {
  if (!error) return true;
  if (semTabela(error)) {
    banco.set(orgId, { fase: "sem_tabela" });
    return false;
  }
  throw error;
}

/** UPDATE sob RLS que não atinge nenhuma linha é falha. */
function exigirLinha(data: unknown): void {
  if (!Array.isArray(data) || data.length === 0) throw new Error("Nenhuma linha atualizada (sem permissão ou linha apagada).");
}

/** Status em que a conversa de conexão já cuida da linha: a resposta do onboarding não mexe. */
const DA_CONVERSA: readonly StatusFerramenta[] = ["conectando", "conectada", "desconectada"];

/** O que a resposta grava: o nome, o tipo e o sistema do catálogo, quando reconhecido. */
const camposDoNome = (nome: string | null) => ({ nome, tipo: tipoDaFerramenta(nome), sistema: idSistemaPorNome(nome) });

/** A linha de origem `onboarding` da org, se houver. `undefined`: a tabela não existe. */
async function lerOnboarding(orgId: string): Promise<Pick<LinhaFerramenta, "id" | "nome" | "status" | "segredo"> | null | undefined> {
  const lida = await tabela().select("id, nome, status, segredo").eq("org_id", orgId).eq("origem", "onboarding").maybeSingle();
  if (!conferir(orgId, lida.error)) return undefined;
  return (lida.data as Pick<LinhaFerramenta, "id" | "nome" | "status" | "segredo"> | null) ?? null;
}

/** Regrava o registro do onboarding que só ficou neste aparelho (ver `recuperarSeFaltar`). */
async function recuperarOnboarding(orgId: string, local: RegistroFerramenta): Promise<void> {
  const existente = await lerOnboarding(orgId);
  if (existente !== null) return;
  const { data, error } = await tabela()
    .insert({
      org_id: orgId, ...camposDoNome(local.nome), origem: "onboarding",
      status: local.convite === "dispensado" ? "dispensada" : "a_conectar",
    })
    .select("id");
  // 23505: o mesmo nome ou sistema já está cadastrado por outro caminho; a ferramenta já existe.
  if (duplicado(error) || !conferir(orgId, error)) return;
  const id = (data as { id: string }[] | null)?.[0]?.id;
  if (id && local.convite === "aberto") marcarAberta(id);
}

type LinhaLida = Pick<LinhaFerramenta, "id" | "status">;

/**
 * A linha que o sistema da resposta já tem na org: pelo sistema do catálogo e,
 * sem ela, pelo nome normalizado (os dois são únicos por org). `undefined`: a
 * tabela não existe.
 */
async function linhaDoSistema(orgId: string, nome: string): Promise<LinhaLida | null | undefined> {
  const sistema = idSistemaPorNome(nome);
  if (sistema) {
    const porSistema = await tabela().select("id, status").eq("org_id", orgId).eq("sistema", sistema).maybeSingle();
    if (!conferir(orgId, porSistema.error)) return undefined;
    if (porSistema.data) return porSistema.data as LinhaLida;
  }
  const porNome = await tabela().select("id, status").eq("org_id", orgId).eq("nome_normalizado", nomeNormalizado(nome)).maybeSingle();
  if (!conferir(orgId, porNome.error)) return undefined;
  return (porNome.data as LinhaLida | null) ?? null;
}

/**
 * UPDATE de uma resposta, só se a linha ainda está no status lido. Zero linhas
 * quer dizer que ela mudou no meio (outra aba, a conversa de conexão): a
 * resposta não grava nada e não é erro. O 23505 volta para quem chamou.
 */
async function atualizarSeIgual(orgId: string, linha: LinhaLida, campos: Record<string, unknown>): Promise<"gravou" | "mudou" | "duplicado" | "parou"> {
  const { data, error } = await tabela().update(campos).eq("id", linha.id).eq("status", linha.status).select("id");
  if (duplicado(error)) return "duplicado";
  if (!conferir(orgId, error)) return "parou";
  return Array.isArray(data) && data.length > 0 ? "gravou" : "mudou";
}

/**
 * A resposta vale para a linha que o sistema já tem: `dispensada` volta para
 * `a_conectar`, `a_conectar` fica; nas duas, o convite dela volta a "pendente"
 * neste aparelho. As linhas da conversa de conexão não mudam.
 */
async function responderNaLinha(orgId: string, linha: LinhaLida): Promise<void> {
  if (linha.status === "dispensada") {
    if ((await atualizarSeIgual(orgId, linha, { status: "a_conectar" })) !== "gravou") return;
  } else if (linha.status !== "a_conectar") {
    return;
  }
  desmarcarAberta(linha.id);
}

/** 23505 numa escrita da resposta: outra aba gravou o mesmo sistema no meio. Vale a regra da outra linha. */
async function depoisDaCorrida(orgId: string, nome: string | null, exceto?: string): Promise<void> {
  if (!nome) return;
  const outra = await linhaDoSistema(orgId, nome);
  if (outra && outra.id !== exceto) await responderNaLinha(orgId, outra);
}

/** Uma linha nova `a_conectar` para a resposta. */
async function inserirResposta(orgId: string, nome: string | null, origem: OrigemFerramenta): Promise<void> {
  const { error } = await tabela().insert({ org_id: orgId, ...camposDoNome(nome), origem, status: "a_conectar" });
  if (duplicado(error)) {
    await depoisDaCorrida(orgId, nome);
    return;
  }
  conferir(orgId, error);
}

/**
 * Grava a resposta "usa": nunca cria uma segunda linha de origem `onboarding`.
 * Se o sistema respondido já tem outra linha, a resposta vale para ela e a do
 * onboarding fica como está. Senão, a do onboarding é atualizada (a dispensada
 * reabre) ou inserida; se ela já é da conversa de conexão, o sistema novo ganha
 * uma linha de origem `conversa`, para o convite prometido aparecer.
 */
async function registrarOnboarding(orgId: string, nome: string | null): Promise<void> {
  const lida = await tabela().select("id, nome, status").eq("org_id", orgId).eq("origem", "onboarding").maybeSingle();
  if (!conferir(orgId, lida.error)) return;
  const existente = lida.data as Pick<LinhaFerramenta, "id" | "nome" | "status"> | null;
  let doSistema: LinhaLida | null = null;
  if (nome) {
    const achada = await linhaDoSistema(orgId, nome);
    if (achada === undefined) return;
    doSistema = achada;
    if (doSistema && doSistema.id !== existente?.id) {
      await responderNaLinha(orgId, doSistema);
      return;
    }
  }
  if (!existente) {
    await inserirResposta(orgId, nome, "onboarding");
    return;
  }
  if (DA_CONVERSA.includes(existente.status)) {
    // Outro sistema, ainda sem linha, ganha a dele. Sem nome, ou o mesmo sistema desta linha: nada a gravar.
    if (nome && !doSistema) await inserirResposta(orgId, nome, "conversa");
    return;
  }
  const reabrir = existente.status === "dispensada";
  const trocarNome = !!nome && nome !== existente.nome;
  if (reabrir || trocarNome) {
    const campos = { ...(trocarNome ? camposDoNome(nome) : {}), ...(reabrir ? { status: "a_conectar" } : {}) };
    const r = await atualizarSeIgual(orgId, existente, campos);
    if (r === "duplicado") {
      await depoisDaCorrida(orgId, nome, existente.id);
      return;
    }
    if (r !== "gravou") return;
  }
  // A linha fica a_conectar por uma resposta nova: o convite volta a "pendente" neste aparelho.
  desmarcarAberta(existente.id);
}

/** "Não usamos": a linha do onboarding que ainda esperava a conexão é dispensada. As outras ficam. */
async function dispensarOnboarding(orgId: string): Promise<void> {
  const linha = await lerOnboarding(orgId);
  if (!linha || linha.status !== "a_conectar") return;
  await atualizarSeIgual(orgId, linha, { status: "dispensada" });
}

async function dispensarNoBanco(orgId: string, id: string): Promise<void> {
  const { data, error } = await tabela().update({ status: "dispensada" }).eq("id", id).select("id");
  if (!conferir(orgId, error)) return;
  exigirLinha(data);
}

/**
 * O convite foi marcado enquanto a resposta ainda gravava (sem id à mão): na
 * mesma fila, depois da gravação, acha a linha do onboarding e aplica nela.
 */
async function marcarOnboardingNaFila(orgId: string, convite: "aberto" | "dispensado"): Promise<void> {
  const linha = await lerOnboarding(orgId);
  if (!linha || linha.status !== "a_conectar") return;
  if (convite === "aberto") marcarAberta(linha.id);
  else await dispensarNoBanco(orgId, linha.id);
}

/** Liga uma linha; se o nome (ou o sistema) novo bater em outra linha (23505), liga sem o nome. */
async function ligarLinha(orgId: string, id: string, ligar: Record<string, unknown>, nome: string | null): Promise<void> {
  const comNome = nome ? { ...ligar, ...camposDoNome(nome) } : ligar;
  let { data, error } = await tabela().update(comNome).eq("id", id).select("id");
  if (nome && duplicado(error)) ({ data, error } = await tabela().update(ligar).eq("id", id).select("id"));
  if (!conferir(orgId, error)) return;
  exigirLinha(data);
}

/** A linha é de conexão (tem `segredo`): o Studio não a liga; só avisa no console. */
function ehDeConexao(linha: Pick<LinhaFerramenta, "id" | "segredo">): boolean {
  if (!linha.segredo) return false;
  console.warn("O Studio não ligou o destino a esta ferramenta: ela é de uma conexão feita pela conversa \"Conectar meu sistema\".", linha.id);
  return true;
}

export interface LigarFerramenta {
  /** A linha que veio no link do Studio (`?ferramenta_id=`). */
  id?: string | null;
  nome: string;
  endpointId: string;
}

/**
 * A integração foi ativada no Studio: a ferramenta fica `conectada` e ligada ao
 * destino. Com `id`, atualiza essa linha (e põe o nome, se ela não tinha e
 * nenhuma outra o tem); sem `id`, acha pelo sistema do catálogo ou pelo nome
 * normalizado; senão, a linha do onboarding ainda sem nome e `a_conectar` é a
 * que conecta (ganha o nome); senão, cria uma de origem `studio`. Nunca
 * bloqueia o Studio: erro vira aviso no console, e sem a tabela nada acontece.
 * Linha de conexão ("Conectar meu sistema", com `segredo`) nunca é ligada ao
 * destino do Studio: a sincronização e o `desconectar` dependem do destino
 * dela. Ela fica como está (aviso no console) e o Studio segue sem ligar linha.
 */
export function ligarFerramentaAoDestino(orgId: string | null | undefined, { id, nome, endpointId }: LigarFerramenta): Promise<void> {
  if (!orgId || !endpointId) return Promise.resolve();
  const limpo = nome.trim().slice(0, 80).trim();
  return enfileirar(orgId, async () => {
    const ligar = { status: "conectada", webhook_endpoint_id: endpointId };
    if (id) {
      const lida = await tabela().select("id, nome, segredo").eq("id", id).eq("org_id", orgId).maybeSingle();
      if (!conferir(orgId, lida.error)) return;
      const linha = lida.data as Pick<LinhaFerramenta, "id" | "nome" | "segredo"> | null;
      if (linha) {
        if (ehDeConexao(linha)) return;
        await ligarLinha(orgId, linha.id, ligar, !linha.nome && limpo ? limpo : null);
        return;
      }
    }
    if (!limpo) return;
    const sistema = idSistemaPorNome(limpo);
    let existente: Pick<LinhaFerramenta, "id" | "segredo"> | null = null;
    if (sistema) {
      const porSistema = await tabela().select("id, segredo").eq("org_id", orgId).eq("sistema", sistema).maybeSingle();
      if (!conferir(orgId, porSistema.error)) return;
      existente = porSistema.data as Pick<LinhaFerramenta, "id" | "segredo"> | null;
    }
    if (!existente) {
      const porNome = await tabela().select("id, segredo").eq("org_id", orgId).eq("nome_normalizado", nomeNormalizado(limpo)).maybeSingle();
      if (!conferir(orgId, porNome.error)) return;
      existente = porNome.data as Pick<LinhaFerramenta, "id" | "segredo"> | null;
    }
    if (existente) {
      if (ehDeConexao(existente)) return;
      await ligarLinha(orgId, existente.id, ligar, null);
      return;
    }
    const onboarding = await lerOnboarding(orgId);
    if (onboarding === undefined) return;
    if (onboarding && !onboarding.nome?.trim() && onboarding.status === "a_conectar") {
      if (ehDeConexao(onboarding)) return;
      await ligarLinha(orgId, onboarding.id, ligar, limpo);
      return;
    }
    const { error } = await tabela().insert({ org_id: orgId, ...camposDoNome(limpo), origem: "studio", ...ligar });
    conferir(orgId, error);
  });
}

/* ---------- guardar por organização (localStorage) ---------- */

export const chaveFerramenta = (orgId: string) => `via:ferramenta:${orgId}`;
/** "Abrir o Studio" de uma ferramenta do banco, neste aparelho. */
const chaveAberta = (id: string) => `via:ferramenta:aberta:${id}`;

const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

function lerBruto(orgId: string | null | undefined): string | null {
  if (!orgId) return null;
  try {
    return window.localStorage.getItem(chaveFerramenta(orgId));
  } catch {
    return null;
  }
}

function interpretarRegistro(bruto: string | null): RegistroFerramenta | null {
  if (!bruto) return null;
  try {
    const r = JSON.parse(bruto) as Partial<RegistroFerramenta>;
    if (!r || typeof r !== "object") return null;
    const convite: SituacaoConvite = r.convite === "aberto" || r.convite === "dispensado" ? r.convite : "pendente";
    return {
      usa: r.usa === true ? true : r.usa === false ? false : null,
      nome: typeof r.nome === "string" && r.nome.trim() ? r.nome.trim() : null,
      convite,
      em: typeof r.em === "string" ? r.em : "",
    };
  } catch {
    return null;
  }
}

function escrever(orgId: string, registro: RegistroFerramenta): boolean {
  try {
    window.localStorage.setItem(chaveFerramenta(orgId), JSON.stringify(registro));
  } catch {
    return false;
  }
  avisar();
  return true;
}

function aberta(id: string): boolean {
  if (abertasNaSessao.has(id)) return true;
  try {
    return window.localStorage.getItem(chaveAberta(id)) === "1";
  } catch {
    return false;
  }
}

function marcarAberta(id: string): void {
  abertasNaSessao.add(id);
  try { window.localStorage.setItem(chaveAberta(id), "1"); } catch { /* fica só nesta sessão */ }
  avisar();
}

/** O convite da linha voltou a "pendente" neste aparelho (a resposta nova o reabriu). */
function desmarcarAberta(id: string): void {
  abertasNaSessao.delete(id);
  try { window.localStorage.removeItem(chaveAberta(id)); } catch { /* sem localStorage, só a sessão */ }
  avisar();
}

/** A linha `a_conectar` mais recente. */
function linhaDaVez(linhas: LinhaFerramenta[]): LinhaFerramenta | null {
  return linhas
    .filter((l) => l.status === "a_conectar")
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))[0] ?? null;
}

/** O registro que vale agora: o do banco quando ele respondeu; senão, o deste aparelho. */
function registroAtual(orgId: string | null | undefined): RegistroFerramenta | null {
  if (!orgId) return null;
  const estado = banco.get(orgId);
  if (!estado || estado.fase === "carregando" || estado.fase === "sem_tabela" || gravando.has(orgId)) {
    return interpretarRegistro(lerBruto(orgId));
  }
  if (estado.fase === "erro") return null;
  const linha = linhaDaVez(estado.linhas);
  if (!linha) return null;
  return { usa: true, nome: linha.nome?.trim() || null, convite: aberta(linha.id) ? "aberto" : "pendente", em: linha.created_at, id: linha.id };
}

/**
 * Em que pé está a conexão de um sistema da org, pelo que já foi lido (síncrono,
 * sem rede). Com nome: a linha do mesmo sistema do catálogo ("bling erp" acha o
 * Bling) ou do mesmo nome normalizado; sem nome: a linha do onboarding. Null
 * sem leitura pronta (carregando, erro, sem tabela) ou sem linha.
 */
export function situacaoDoSistema(orgId: string | null | undefined, nome: string | null | undefined): StatusFerramenta | null {
  if (!orgId) return null;
  const estado = banco.get(orgId);
  if (estado?.fase !== "pronto") return null;
  const limpo = nome?.trim();
  if (!limpo) return estado.linhas.find((l) => l.origem === "onboarding")?.status ?? null;
  const sistema = idSistemaPorNome(limpo);
  const normal = nomeNormalizado(limpo);
  const linha =
    (sistema ? estado.linhas.find((l) => l.sistema === sistema) : undefined) ??
    estado.linhas.find((l) => nomeNormalizado(l.nome) === normal);
  return linha?.status ?? null;
}

/** O registro deste aparelho (o `localStorage`), como antes da tabela. */
export function lerFerramenta(orgId: string | null | undefined): RegistroFerramenta | null {
  return interpretarRegistro(lerBruto(orgId));
}

/**
 * Guarda a resposta da conversa (síncrono). Quem usa fica com o convite
 * "pendente"; os outros, sem convite. Quando usa, grava também no banco, sem
 * esperar: uma linha só de origem `onboarding` por org, mesmo que a conversa
 * chame duas vezes seguidas ("sim" e depois o nome). Quando não usa, dispensa
 * no banco o convite do onboarding que ainda estava pendente.
 */
export function guardarFerramenta(orgId: string | null | undefined, resposta: RespostaFerramenta): RegistroFerramenta | null {
  if (!orgId) return null;
  const registro: RegistroFerramenta = {
    usa: resposta.usa,
    nome: resposta.nome?.trim().slice(0, 80).trim() || null,
    convite: resposta.usa ? "pendente" : "dispensado",
    em: new Date().toISOString(),
  };
  if (resposta.usa === true) void enfileirar(orgId, () => registrarOnboarding(orgId, registro.nome), true);
  else if (resposta.usa === false) void enfileirar(orgId, () => dispensarOnboarding(orgId), true);
  return escrever(orgId, registro) ? registro : null;
}

/**
 * Marca o convite. Neste aparelho, sempre (como antes da tabela). Com a
 * ferramenta vinda do banco: "dispensado" grava `dispensada` na linha; "aberto"
 * só fica neste aparelho. Sem o id (a resposta ainda gravando), o mesmo vale
 * para a linha do onboarding, na fila da org.
 */
export function marcarConvite(orgId: string | null | undefined, convite: SituacaoConvite): RegistroFerramenta | null {
  if (!orgId) return null;
  const doBanco = registroAtual(orgId);
  if (doBanco?.id) {
    const id = doBanco.id;
    if (convite === "aberto") marcarAberta(id);
    if (convite === "dispensado") {
      // Some na hora; a fila grava e relê.
      const estado = banco.get(orgId);
      if (estado?.fase === "pronto") {
        banco.set(orgId, { fase: "pronto", linhas: estado.linhas.map((l) => (l.id === id ? { ...l, status: "dispensada" as const } : l)) });
      }
      void enfileirar(orgId, () => dispensarNoBanco(orgId, id));
      avisar();
    }
  } else if (convite !== "pendente" && lerFerramenta(orgId)?.usa === true && banco.get(orgId)?.fase !== "sem_tabela") {
    // A resposta ainda está gravando (ou a leitura não voltou): vai na mesma fila, depois dela.
    void enfileirar(orgId, () => marcarOnboardingNaFila(orgId, convite), true);
  }
  const atual = lerFerramenta(orgId);
  if (!atual) return null;
  const registro = { ...atual, convite };
  return escrever(orgId, registro) ? registro : null;
}

function assinar(aviso: () => void): () => void {
  ouvintes.add(aviso);
  const aoGuardarEmOutraAba = (ev: StorageEvent) => {
    if (ev.key === null || ev.key.startsWith("via:ferramenta:")) aviso();
  };
  window.addEventListener("storage", aoGuardarEmOutraAba);
  return () => {
    ouvintes.delete(aviso);
    window.removeEventListener("storage", aoGuardarEmOutraAba);
  };
}

export interface FerramentaDaOrg {
  orgId: string | null;
  registro: RegistroFerramenta | null;
  /** A empresa disse que usa um sistema (e ele ainda não foi conectado nem dispensado). */
  usa: boolean;
  nome: string | null;
  /** O id da linha no banco, quando a ferramenta vem de lá. */
  id: string | null;
  /** A tabela ainda não existe no banco (a migration não chegou): nada leva à conversa de conexão. */
  semTabela: boolean;
  marcarConvite: (convite: SituacaoConvite) => void;
}

/** A ferramenta de uma organização dada (quem já tem o id à mão). */
export function useFerramentaDaOrg(orgId: string | null | undefined): FerramentaDaOrg {
  const id = orgId ?? null;
  // A foto é texto: igual enquanto nada mudou, sem cache de objeto.
  const foto = useSyncExternalStore(
    assinar,
    () => JSON.stringify(registroAtual(id)),
    () => "null",
  );
  const semTabelaAgora = useSyncExternalStore(
    assinar,
    () => (id ? banco.get(id)?.fase === "sem_tabela" : false),
    () => false,
  );
  useEffect(() => (id ? acompanhar(id) : undefined), [id]);
  const registro = useMemo(() => JSON.parse(foto) as RegistroFerramenta | null, [foto]);
  const marcar = useCallback((convite: SituacaoConvite) => { marcarConvite(id, convite); }, [id]);
  const usa = registro?.usa === true;
  return { orgId: id, registro, usa, nome: usa ? registro?.nome ?? null : null, id: registro?.id ?? null, semTabela: semTabelaAgora, marcarConvite: marcar };
}

export interface SistemasDaOrg {
  /** As linhas da org, da mais recente para a mais antiga; vazio enquanto carrega, sem tabela ou com erro. */
  linhas: LinhaFerramenta[];
  /** O banco respondeu com a tabela. */
  pronto: boolean;
  /** O banco respondeu que a tabela não existe (a migration não chegou). */
  semTabela: boolean;
}

/** Todas as ferramentas (sistemas) de uma organização, como o banco disse. */
export function useSistemasDaOrg(orgId: string | null | undefined): SistemasDaOrg {
  const id = orgId ?? null;
  const foto = useSyncExternalStore(
    assinar,
    () => {
      const estado = id ? banco.get(id) : undefined;
      return estado?.fase === "pronto" ? JSON.stringify(estado.linhas) : estado?.fase === "sem_tabela" ? "\"sem_tabela\"" : "null";
    },
    () => "null",
  );
  useEffect(() => {
    if (id) garantirBusca(id);
  }, [id]);
  return useMemo(() => {
    const lido = JSON.parse(foto) as LinhaFerramenta[] | "sem_tabela" | null;
    const linhas = Array.isArray(lido) ? lido : null;
    return { linhas: linhas ?? [], pronto: linhas !== null, semTabela: lido === "sem_tabela" };
  }, [foto]);
}

/** As ferramentas da organização de quem está logado. */
export function useSistemasDaEmpresa(): SistemasDaOrg {
  return useSistemasDaOrg(useOrgId());
}

/** A ferramenta da organização de quem está logado. */
export function useFerramentaExterna(): FerramentaDaOrg {
  return useFerramentaDaOrg(useOrgId());
}
