// Casamento dos clientes e produtos do sistema do dono com o CRM (módulo puro).
//
// Regras (spec, decisão "Tamanhos" e "A sincronização nunca volta como cadastro"):
// - Contato: casa por custom_fields.external_id = "<sistema>:<id>", depois por
//   e-mail (minúsculas, sem pontas), depois por telefone (só dígitos, com e sem
//   55, últimos 10 ou 11). Atualiza só campo vazio do CRM: o CRM manda no que já
//   tem. Contato novo leva custom_fields.external_id, source "sincronizacao" e
//   status "customer" (cliente do sistema do dono; a receita nunca o cadastra de
//   volta lá).
// - Produto: casa por custom_fields.external_id, depois pelo nome (ilike, só com
//   produtos do CRM que ainda não têm id externo; cada um casa uma vez). Preço
//   (em centavos) e ativo vêm do sistema; estoque (inteiro, arredondado para
//   baixo) e track_stock só quando a leitura traz estoque. A área "estoque" só
//   atualiza produtos que já existem.
// - Buscas em blocos montados pelo tamanho da URL (filtros.ts), nunca uma
//   consulta por linha. Por nome, blocos de até 20 nomes e a busca pagina
//   (até 5 páginas de 1.000); o item de um bloco cortado que não achou par não
//   é criado (conta como ignorado), para não duplicar o produto do CRM. Atualização é PATCH de verdade, uma linha por vez (8
//   juntas), só com o que muda; os campos extras (custom_fields) entram
//   juntando com o que está no banco na hora da gravação. Contato e produto
//   novos vão por insert em lote (nunca upsert).
// - Erro de dado (classe 22 ou 23 do Postgres: repetido, fora da faixa, tipo
//   errado) descarta só o item e conta como falha; a página segue. Outro erro
//   (banco fora) lança, e a rodada grava o erro.

import {
  MAX_NOMES_POR_BLOCO, ORCAMENTO_DA_LISTA, blocosPorTamanho, custoEmail, custoId, custoNome, custoTelefone,
} from "./filtros.ts";
import {
  chaveDeNome, ehCelular, ehObjeto, emBlocos, finalDoTelefone, mesmoTelefone, nomeVazio,
  normalizarEmail, separarNome, telefoneNacional, telefoneParaGravar, texto,
} from "./normalizar.ts";

/** Tamanho dos lotes de inserção (o corpo vai por POST). */
export const LOTE_GRAVACAO = 500;
/** Atualizações (PATCH por linha) em paralelo. */
export const ATUALIZACOES_EM_PARALELO = 8;
/** Id externo mais longo que isso é ignorado (não cabe numa busca razoável). */
export const MAX_ID_EXTERNO = 200;

export const SOURCE_SINCRONIZACAO = "sincronizacao";
export const STATUS_DO_CONTATO_NOVO = "customer";

export interface ErroBanco { codigo?: string | null; mensagem: string }

/** Erro de dado (classe 22: tipo, faixa, tamanho; classe 23: repetido, check, not null): descarta o item. */
export function ehErroDeDado(codigo: string | null | undefined): boolean {
  return typeof codigo === "string" && /^2[23]/.test(codigo);
}

/** Erro sem dado pessoal: só o código (a mensagem do Postgres traz o valor repetido). */
function erroSemDado(oQue: string, e: ErroBanco): Error {
  return new Error(`não deu para gravar ${oQue} (código ${e.codigo ?? "sem código"})`);
}

export interface Contagem {
  lidos: number;
  criados: number;
  atualizados: number;
  iguais: number;
  ignorados: number;
  falhas: number;
}

export const contagemVazia = (): Contagem => ({ lidos: 0, criados: 0, atualizados: 0, iguais: 0, ignorados: 0, falhas: 0 });

export function somar(a: Contagem, b: Contagem): Contagem {
  return {
    lidos: a.lidos + b.lidos, criados: a.criados + b.criados, atualizados: a.atualizados + b.atualizados,
    iguais: a.iguais + b.iguais, ignorados: a.ignorados + b.ignorados, falhas: a.falhas + b.falhas,
  };
}

/** Id externo gravado no CRM: "<sistema>:<id>". */
export function idExterno(sistema: string, id: string): string {
  return `${sistema}:${id}`;
}

function idDoItem(v: unknown): string | null {
  const id = texto(v);
  return id && id.length <= MAX_ID_EXTERNO ? id : null;
}

// ---------------------------------------------------------------------------
// Atualização por linha (PATCH), comum a contatos e produtos
// ---------------------------------------------------------------------------

/**
 * Uma linha a atualizar: `campos` vão como estão; `cf` são chaves de
 * custom_fields que só entram se estiverem vazias no banco na hora.
 */
export interface Atualizacao { id: string; campos: Record<string, unknown>; cf?: Record<string, unknown> }

export interface ResultadoAtualizacao { atualizados: number; sumidos: number; iguais: number; falhas: number }

/** O que o adaptador faz numa linha (uma org; ele filtra org_id). */
export interface BancoDeLinhas {
  /** custom_fields atual da linha; `achou: false` quando ela sumiu. Lança em erro de banco. */
  lerCustomFields(id: string): Promise<{ achou: boolean; custom_fields: unknown }>;
  /** update(campos).eq(id).eq(org_id).select("id"): quantas linhas mudaram, ou o erro (sem lançar). */
  gravar(id: string, campos: Record<string, unknown>): Promise<{ linhas: number; erro: ErroBanco | null }>;
}

/** custom_fields do banco com as chaves do patch que estão vazias nele; null quando nada muda. */
export function juntarCustomFields(atual: unknown, patch: Record<string, unknown>): Record<string, unknown> | null {
  const base: Record<string, unknown> = ehObjeto(atual) ? { ...atual } : {};
  let mudou = false;
  for (const [k, v] of Object.entries(patch)) {
    if (texto(base[k]) === null && v !== undefined && v !== null) { base[k] = v; mudou = true; }
  }
  return mudou ? base : null;
}

/**
 * Grava cada linha num PATCH próprio, `paralelo` por vez. 0 linhas = a linha
 * sumiu (apagada ou fundida entre a leitura e a gravação): conta e segue, sem
 * recriar nada. Erro de dado: conta como falha. Outro erro: lança.
 */
export async function atualizarPorLinha(
  linhas: readonly Atualizacao[], banco: BancoDeLinhas, oQue: string, paralelo = ATUALIZACOES_EM_PARALELO,
): Promise<ResultadoAtualizacao> {
  const r: ResultadoAtualizacao = { atualizados: 0, sumidos: 0, iguais: 0, falhas: 0 };
  const uma = async (l: Atualizacao) => {
    const campos: Record<string, unknown> = { ...l.campos };
    delete campos.custom_fields;
    if (l.cf && Object.keys(l.cf).length) {
      const atual = await banco.lerCustomFields(l.id);
      if (!atual.achou) { r.sumidos++; return; }
      const junto = juntarCustomFields(atual.custom_fields, l.cf);
      if (junto) campos.custom_fields = junto;
    }
    if (!Object.keys(campos).length) { r.iguais++; return; }
    const g = await banco.gravar(l.id, campos);
    if (g.erro) {
      if (ehErroDeDado(g.erro.codigo)) { r.falhas++; return; }
      throw erroSemDado(oQue, g.erro);
    }
    if (g.linhas > 0) r.atualizados++;
    else r.sumidos++;
  };
  let i = 0;
  const trabalhador = async () => { while (i < linhas.length) await uma(linhas[i++]); };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(paralelo, linhas.length)) }, trabalhador));
  return r;
}

/**
 * Insere o lote. Erro de dado (repetido, fora da faixa) cai para um a um, e o
 * item que falhar de novo é descartado e contado: nunca regravado sem o
 * e-mail ou com outro valor (achado D-1). Outro erro: lança.
 */
async function inserirEmLote<T>(
  lote: T[], inserir: (linhas: T[]) => Promise<ErroBanco | null>, oQue: string,
): Promise<{ criados: number; falhas: number }> {
  const erro = await inserir(lote);
  if (!erro) return { criados: lote.length, falhas: 0 };
  if (!ehErroDeDado(erro.codigo)) throw erroSemDado(oQue, erro);
  if (lote.length === 1) return { criados: 0, falhas: 1 };
  let criados = 0;
  let falhas = 0;
  for (const linha of lote) {
    const e = await inserir([linha]);
    if (!e) { criados++; continue; }
    if (!ehErroDeDado(e.codigo)) throw erroSemDado(oQue, e);
    falhas++;
  }
  return { criados, falhas };
}

function somarAtualizacao(contagem: Contagem, r: ResultadoAtualizacao) {
  contagem.atualizados += r.atualizados;
  contagem.ignorados += r.sumidos;
  contagem.iguais += r.iguais;
  contagem.falhas += r.falhas;
}

async function buscarEmBlocos<T>(
  chaves: string[], custo: (k: string) => number, buscar: (bloco: string[]) => Promise<T[]>,
): Promise<T[]> {
  const out: T[] = [];
  for (const bloco of blocosPorTamanho(chaves, custo)) out.push(...await buscar(bloco));
  return out;
}

function externalIdDe(cf: unknown): string | null {
  return ehObjeto(cf) ? texto(cf.external_id) : null;
}

// ---------------------------------------------------------------------------
// Contatos
// ---------------------------------------------------------------------------

export interface ContatoCRM {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  whatsapp_phone: string | null;
  custom_fields: unknown;
}

export interface NovoContato {
  first_name: string;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  whatsapp_phone: string | null;
  source: typeof SOURCE_SINCRONIZACAO;
  status: typeof STATUS_DO_CONTATO_NOVO;
  custom_fields: Record<string, unknown>;
}

/**
 * Banco dos contatos de UMA org (o adaptador já filtra org_id e
 * merged_into_id nulo e devolve em ordem estável, o mais antigo primeiro).
 * Os blocos chegam já cortados pelo tamanho da URL (filtros.ts).
 */
export interface PortaContatos {
  /** custom_fields->>external_id em `ids`. */
  porExternalId(ids: string[]): Promise<ContatoCRM[]>;
  /** E-mail igual, sem diferença de maiúsculas. */
  porEmail(emails: string[]): Promise<ContatoCRM[]>;
  /** phone ou whatsapp_phone terminando em algum destes 10 dígitos. */
  porTelefone(finais: string[]): Promise<ContatoCRM[]>;
  /** Insere o lote (insert, nunca upsert); devolve o erro do banco sem lançar. */
  inserir(linhas: NovoContato[]): Promise<ErroBanco | null>;
  /** PATCH por linha (atualizarPorLinha). */
  atualizar(linhas: Atualizacao[]): Promise<ResultadoAtualizacao>;
}

interface ClienteLido {
  ext: string;
  nome: string | null;
  email: string | null;
  nacional: string | null;
  telefone: string | null;
  documento: string | null;
  cidade: string | null;
}

/** Normaliza e tira repetidos (o mesmo id externo duas vezes: vale o último). */
function lerClientes(itens: Record<string, unknown>[], sistema: string, contagem: Contagem): ClienteLido[] {
  const porExt = new Map<string, ClienteLido>();
  for (const item of itens) {
    contagem.lidos++;
    const id = idDoItem(item.external_id);
    if (!id) { contagem.ignorados++; continue; }
    const ext = idExterno(sistema, id);
    const nacional = telefoneNacional(item.telefone);
    if (porExt.has(ext)) contagem.ignorados++;
    porExt.set(ext, {
      ext,
      nome: texto(item.nome),
      email: normalizarEmail(item.email),
      nacional,
      telefone: telefoneParaGravar(item.telefone),
      documento: texto(item.documento),
      cidade: texto(item.cidade),
    });
  }
  return [...porExt.values()];
}

/** Sincroniza uma página de clientes. Devolve a contagem desta página. */
export async function sincronizarClientes(
  itens: Record<string, unknown>[], sistema: string, porta: PortaContatos,
): Promise<Contagem> {
  const contagem = contagemVazia();
  const lidos = lerClientes(itens, sistema, contagem);
  if (!lidos.length) return contagem;

  // 1) Por id externo.
  const porExt = new Map<string, ContatoCRM>();
  for (const c of await buscarEmBlocos(lidos.map((l) => l.ext), custoId, (b) => porta.porExternalId(b))) {
    const e = externalIdDe(c.custom_fields);
    if (e && !porExt.has(e)) porExt.set(e, c);
  }

  // 2) Por e-mail: busca todos os e-mails da página (também serve para saber
  //    quais já têm dono no CRM antes de preencher um e-mail vazio).
  const porEmail = new Map<string, ContatoCRM[]>();
  for (const c of await buscarEmBlocos(lidos.flatMap((l) => (l.email ? [l.email] : [])), custoEmail, (b) => porta.porEmail(b))) {
    const e = normalizarEmail(c.email);
    if (!e) continue;
    const lista = porEmail.get(e) ?? [];
    if (!lista.some((x) => x.id === c.id)) lista.push(c);
    porEmail.set(e, lista);
  }

  // 3) Por telefone, só para quem não casou antes.
  const semPar = lidos.filter((l) => !porExt.has(l.ext) && !(l.email && porEmail.get(l.email)?.length));
  const candidatosFone = await buscarEmBlocos(
    semPar.flatMap((l) => { const f = finalDoTelefone(l.nacional); return f ? [f] : []; }),
    custoTelefone, (b) => porta.porTelefone(b),
  );

  // Cópia de trabalho dos contatos que mudam (dois itens podem cair no mesmo).
  const trabalho = new Map<string, { atual: ContatoCRM; campos: Record<string, unknown>; cf: Record<string, unknown> }>();
  const emailsUsados = new Set<string>(porEmail.keys());
  const whatsUsados = new Set<string>();
  const novos: NovoContato[] = [];

  for (const l of lidos) {
    const existente = porExt.get(l.ext)
      ?? (l.email ? porEmail.get(l.email)?.[0] : undefined)
      ?? (l.nacional ? candidatosFone.find((c) => mesmoTelefone(c.phone, l.nacional) || mesmoTelefone(c.whatsapp_phone, l.nacional)) : undefined);

    if (existente) {
      const t = trabalho.get(existente.id) ?? { atual: { ...existente }, campos: {}, cf: {} };
      trabalho.set(existente.id, t);
      preencherVazios(t, l, emailsUsados);
      continue;
    }

    if (!l.nome && !l.email && !l.telefone) { contagem.ignorados++; continue; }
    const nome = l.nome ? separarNome(l.nome) : { first_name: l.email ?? l.telefone ?? "", last_name: null };
    const email = l.email && !emailsUsados.has(l.email) ? l.email : null;
    if (email) emailsUsados.add(email);
    const whats = ehCelular(l.nacional) && l.telefone && !whatsUsados.has(l.telefone) ? l.telefone : null;
    if (whats) whatsUsados.add(whats);
    const cf: Record<string, unknown> = { external_id: l.ext };
    if (l.documento) cf.documento = l.documento;
    if (l.cidade) cf.cidade = l.cidade;
    novos.push({
      first_name: nome.first_name, last_name: nome.last_name, email, phone: l.telefone, whatsapp_phone: whats,
      source: SOURCE_SINCRONIZACAO, status: STATUS_DO_CONTATO_NOVO, custom_fields: cf,
    });
  }

  // Gravação: só quem muda, uma linha por PATCH; inserções em lotes.
  const atualizacoes: Atualizacao[] = [];
  for (const [id, t] of trabalho) {
    const temCf = Object.keys(t.cf).length > 0;
    if (Object.keys(t.campos).length || temCf) atualizacoes.push({ id, campos: t.campos, ...(temCf ? { cf: t.cf } : {}) });
    else contagem.iguais++;
  }
  if (atualizacoes.length) somarAtualizacao(contagem, await porta.atualizar(atualizacoes));
  for (const lote of emBlocos(novos, LOTE_GRAVACAO)) {
    const r = await inserirEmLote(lote, (l) => porta.inserir(l), "os clientes");
    contagem.criados += r.criados;
    contagem.falhas += r.falhas;
  }
  return contagem;
}

function preencherVazios(
  t: { atual: ContatoCRM; campos: Record<string, unknown>; cf: Record<string, unknown> }, l: ClienteLido, emailsUsados: Set<string>,
) {
  const a = t.atual;
  if (l.nome && nomeVazio(a.first_name, a.last_name)) {
    const n = separarNome(l.nome);
    // Só grava quando muda: o nome que é só o telefone, igual ao do sistema, fica (achado D-4).
    if (n.first_name !== (a.first_name ?? "") || (n.last_name ?? null) !== (a.last_name ?? null)) {
      a.first_name = t.campos.first_name = n.first_name;
      a.last_name = t.campos.last_name = n.last_name;
    }
  }
  // E-mail só se ninguém mais no CRM (nem outro item desta página) já usa.
  if (l.email && !texto(a.email) && !emailsUsados.has(l.email)) {
    a.email = t.campos.email = l.email;
    emailsUsados.add(l.email);
  }
  if (l.telefone && !texto(a.phone)) a.phone = t.campos.phone = l.telefone;

  // Campos extras: só o que falta na cópia lida; a gravação junta com o banco na hora.
  const cf = ehObjeto(a.custom_fields) ? a.custom_fields : {};
  const falta = (k: string) => texto(cf[k]) === null && t.cf[k] === undefined;
  if (falta("external_id")) t.cf.external_id = l.ext;
  if (l.documento && falta("documento")) t.cf.documento = l.documento;
  if (l.cidade && falta("cidade")) t.cf.cidade = l.cidade;
}

// ---------------------------------------------------------------------------
// Produtos
// ---------------------------------------------------------------------------

export interface ProdutoCRM {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  is_active: boolean | null;
  stock_quantity: number | null;
  track_stock: boolean | null;
  custom_fields: unknown;
}

export interface NovoProduto {
  name: string;
  description: string | null;
  price?: number;
  is_active: boolean;
  stock_quantity?: number;
  track_stock?: boolean;
  custom_fields: Record<string, unknown>;
}

/** A busca por nome de um bloco: as linhas e se veio tudo (o teto de páginas não cortou). */
export interface ResultadoPorNome { linhas: ProdutoCRM[]; completo: boolean }

/** Banco dos produtos de UMA org (o adaptador filtra org_id). */
export interface PortaProdutos {
  porExternalId(ids: string[]): Promise<ProdutoCRM[]>;
  /**
   * Nome pelo padrão de `padraoDeNome` (ilike; o núcleo confere o nome exato),
   * paginado. `completo: false` quando o bloco passou do teto de páginas.
   */
  porNome(nomes: string[]): Promise<ResultadoPorNome>;
  inserir(linhas: NovoProduto[]): Promise<ErroBanco | null>;
  /** PATCH por linha, nunca com `name` (o CRM manda no nome). */
  atualizar(linhas: Atualizacao[]): Promise<ResultadoAtualizacao>;
}

function numero(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  // numeric grande pode vir como texto do PostgREST.
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** Preço em centavos (o app grava com 2 casas): 10,555 vira 10,56 e não é regravado a cada rodada. */
export function precoEmCentavos(v: unknown): number | null {
  const n = numero(v);
  return n === null ? null : Math.round(n * 100) / 100;
}

/** Estoque inteiro (o formulário do app só grava inteiro): 10,5 kg vira 10. */
export function estoqueInteiro(v: unknown): number | null {
  const n = numero(v);
  return n === null ? null : Math.floor(n + 1e-9);
}

interface ProdutoLido {
  ext: string;
  nome: string;
  descricao: string | null;
  preco: number | null;
  estoque: number | null;
  ativo: boolean | null;
}

function lerProdutos(itens: Record<string, unknown>[], sistema: string, contagem: Contagem): ProdutoLido[] {
  const porExt = new Map<string, ProdutoLido>();
  for (const item of itens) {
    contagem.lidos++;
    const id = idDoItem(item.external_id);
    const nome = texto(item.nome);
    if (!id || !nome) { contagem.ignorados++; continue; }
    const ext = idExterno(sistema, id);
    if (porExt.has(ext)) contagem.ignorados++;
    porExt.set(ext, {
      ext, nome,
      descricao: texto(item.descricao),
      preco: typeof item.preco === "number" ? precoEmCentavos(item.preco) : null,
      // Estoque só quando a leitura traz o campo com número.
      estoque: typeof item.estoque === "number" ? estoqueInteiro(item.estoque) : null,
      ativo: typeof item.ativo === "boolean" ? item.ativo : null,
    });
  }
  return [...porExt.values()];
}

/** Sincroniza uma página de produtos. */
export async function sincronizarProdutos(
  itens: Record<string, unknown>[], sistema: string, porta: PortaProdutos,
): Promise<Contagem> {
  const contagem = contagemVazia();
  const lidos = lerProdutos(itens, sistema, contagem);
  if (!lidos.length) return contagem;

  const porExt = new Map<string, ProdutoCRM>();
  for (const p of await buscarEmBlocos(lidos.map((l) => l.ext), custoId, (b) => porta.porExternalId(b))) {
    const e = externalIdDe(p.custom_fields);
    if (e && !porExt.has(e)) porExt.set(e, p);
  }

  // Pelo nome, só quem não casou pelo id; candidatos são os produtos do CRM
  // ainda sem id externo, e cada um casa com um item só (homônimos no sistema
  // do dono viram produtos diferentes).
  // Blocos de até 20 nomes: o padrão traz os nomes parecidos também. Bloco
  // incompleto (passou do teto de páginas): o item dele que não achou par não
  // é criado (o par pode estar no que ficou de fora) e conta como ignorado.
  const semPar = lidos.filter((l) => !porExt.has(l.ext));
  const porNome = new Map<string, ProdutoCRM[]>();
  const nomesIncompletos = new Set<string>();
  for (const bloco of blocosPorTamanho(semPar.map((l) => l.nome), custoNome, ORCAMENTO_DA_LISTA, MAX_NOMES_POR_BLOCO)) {
    const r = await porta.porNome(bloco);
    if (!r.completo) for (const n of bloco) nomesIncompletos.add(n);
    for (const p of r.linhas) {
      if (externalIdDe(p.custom_fields)) continue;
      const k = chaveDeNome(p.name);
      if (!k) continue;
      const lista = porNome.get(k) ?? [];
      if (!lista.some((x) => x.id === p.id)) lista.push(p);
      porNome.set(k, lista);
    }
  }
  const usados = new Set<string>();

  const atualizacoes: Atualizacao[] = [];
  const novos: NovoProduto[] = [];
  for (const l of lidos) {
    let existente = porExt.get(l.ext);
    if (!existente) {
      existente = porNome.get(chaveDeNome(l.nome) ?? "")?.find((p) => !usados.has(p.id));
      if (existente) usados.add(existente.id);
    }
    if (existente) {
      const a = mudancasDoProduto(existente, l);
      if (a) atualizacoes.push({ id: existente.id, ...a });
      else contagem.iguais++;
      continue;
    }
    if (nomesIncompletos.has(l.nome)) { contagem.ignorados++; continue; }
    const novo: NovoProduto = {
      name: l.nome, description: l.descricao, is_active: l.ativo ?? true, custom_fields: { external_id: l.ext },
    };
    if (l.preco !== null) novo.price = l.preco;
    if (l.estoque !== null) { novo.stock_quantity = l.estoque; novo.track_stock = true; }
    novos.push(novo);
  }

  if (atualizacoes.length) somarAtualizacao(contagem, await porta.atualizar(atualizacoes));
  for (const lote of emBlocos(novos, LOTE_GRAVACAO)) {
    const r = await inserirEmLote(lote, (l) => porta.inserir(l), "os produtos");
    contagem.criados += r.criados;
    contagem.falhas += r.falhas;
  }
  return contagem;
}

function mudancasDoProduto(p: ProdutoCRM, l: ProdutoLido): Omit<Atualizacao, "id"> | null {
  const campos: Record<string, unknown> = {};
  // Preço e ativo: o sistema do dono manda.
  if (l.preco !== null && precoEmCentavos(p.price) !== l.preco) campos.price = l.preco;
  if (l.ativo !== null && p.is_active !== l.ativo) campos.is_active = l.ativo;
  // Descrição: só se o CRM não tem.
  if (l.descricao && !texto(p.description)) campos.description = l.descricao;
  if (l.estoque !== null) {
    if (numero(p.stock_quantity) !== l.estoque) campos.stock_quantity = l.estoque;
    if (p.track_stock !== true) campos.track_stock = true;
  }
  const cf = externalIdDe(p.custom_fields) ? undefined : { external_id: l.ext };
  if (!Object.keys(campos).length && !cf) return null;
  return { campos, ...(cf ? { cf } : {}) };
}

/** Área "estoque": só o estoque de produtos que já existem (casados pelo id externo). */
export async function sincronizarEstoque(
  itens: Record<string, unknown>[], sistema: string, porta: PortaProdutos,
): Promise<Contagem> {
  const contagem = contagemVazia();
  const porExtLido = new Map<string, number>();
  for (const item of itens) {
    contagem.lidos++;
    const id = idDoItem(item.external_id);
    const estoque = typeof item.estoque === "number" ? estoqueInteiro(item.estoque) : null;
    if (!id || estoque === null) { contagem.ignorados++; continue; }
    porExtLido.set(idExterno(sistema, id), estoque);
  }
  if (!porExtLido.size) return contagem;

  const achados = await buscarEmBlocos([...porExtLido.keys()], custoId, (b) => porta.porExternalId(b));
  const vistos = new Set<string>();
  const atualizacoes: Atualizacao[] = [];
  for (const p of achados) {
    const e = externalIdDe(p.custom_fields);
    if (!e || vistos.has(e) || !porExtLido.has(e)) continue;
    vistos.add(e);
    const estoque = porExtLido.get(e)!;
    const campos: Record<string, unknown> = {};
    if (numero(p.stock_quantity) !== estoque) campos.stock_quantity = estoque;
    if (p.track_stock !== true) campos.track_stock = true;
    if (Object.keys(campos).length) atualizacoes.push({ id: p.id, campos });
    else contagem.iguais++;
  }
  // Produto que não existe no CRM: a área estoque não cria.
  contagem.ignorados += porExtLido.size - vistos.size;
  if (atualizacoes.length) somarAtualizacao(contagem, await porta.atualizar(atualizacoes));
  return contagem;
}
