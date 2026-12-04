import { describe, it, expect } from "vitest";
import {
  type Atualizacao, type BancoDeLinhas, type ContatoCRM, type ErroBanco, type NovoContato, type NovoProduto,
  type PortaContatos, type PortaProdutos, type ProdutoCRM,
  atualizarPorLinha, sincronizarClientes, sincronizarEstoque, sincronizarProdutos,
} from "../../supabase/functions/_shared/conexao/casar";
import {
  MAX_NOMES_POR_BLOCO, MAX_POR_BLOCO, ORCAMENTO_DA_LISTA, custoEmail, custoId, custoNome, custoTelefone,
} from "../../supabase/functions/_shared/conexao/filtros";
import {
  chaveDeNome, escaparIlike, mesmoTelefone, normalizarEmail, padraoDeNome, telefoneNacional, telefoneParaGravar, texto,
} from "../../supabase/functions/_shared/conexao/normalizar";
import {
  ESPERA_429_MS, LIMITE_JSON_55KB, MAX_ERROS_DO_CURSOR, MAX_PAGINAS_POR_AREA, MAX_PAGINAS_POR_RODADA, ORCAMENTO_MS, TRAVA_MS, areasDaRodada, lerCursor,
  mensagemDaRenovacaoNaoGravada, mensagemDoCorte, rodadaDeSincronizacao, syncEstadoDoCursor, type DepsRodada,
} from "../../supabase/functions/_shared/conexao/sincronizar";
import type { CamposConexao, Conexao, ResultadoPagina } from "../../supabase/functions/_shared/conexao/tipos";

// ---------------------------------------------------------------------------
// Banco falso (uma org), com o mesmo comportamento das buscas do adaptador.
// ---------------------------------------------------------------------------

type Contato = ContatoCRM & { source?: string | null; criado?: boolean };

function bancoDeContatos(iniciais: Partial<Contato>[] = [], opcoes: { unicos?: boolean } = {}) {
  let seq = 0;
  const linhas: Contato[] = iniciais.map((c) => ({
    id: c.id ?? `c${++seq}`, first_name: null, last_name: null, email: null, phone: null, whatsapp_phone: null,
    custom_fields: {}, ...c,
  }));
  const chamadas = { porExternalId: 0, porEmail: 0, porTelefone: 0, inserir: 0, atualizar: 0, patches: 0, maiorBloco: 0, maiorCusto: 0 };
  const bloco = (chaves: string[], custo: (k: string) => number) => {
    chamadas.maiorBloco = Math.max(chamadas.maiorBloco, chaves.length);
    chamadas.maiorCusto = Math.max(chamadas.maiorCusto, chaves.reduce((s, k) => s + custo(k), 0));
  };
  const ext = (c: Contato) => (c.custom_fields as Record<string, unknown> | null)?.external_id;
  const porta: PortaContatos = {
    async porExternalId(ids) { chamadas.porExternalId++; bloco(ids, custoId); return linhas.filter((c) => ids.includes(String(ext(c)))); },
    async porEmail(emails) {
      chamadas.porEmail++; bloco(emails, custoEmail);
      return linhas.filter((c) => c.email && emails.includes(c.email.toLowerCase()));
    },
    async porTelefone(finais) {
      chamadas.porTelefone++; bloco(finais, custoTelefone);
      const d = (v: string | null) => (v ?? "").replace(/\D/g, "");
      return linhas.filter((c) => finais.some((f) => d(c.phone).endsWith(f) || d(c.whatsapp_phone).endsWith(f)));
    },
    async inserir(novas: NovoContato[]): Promise<ErroBanco | null> {
      chamadas.inserir++;
      if (opcoes.unicos) {
        const repetido = novas.some((n) =>
          (n.email && linhas.some((c) => c.email?.toLowerCase() === n.email)) ||
          (n.whatsapp_phone && linhas.some((c) => c.whatsapp_phone === n.whatsapp_phone)));
        if (repetido) return { codigo: "23505", mensagem: "duplicate key" };
      }
      for (const n of novas) linhas.push({ id: `c${++seq}`, ...n, criado: true });
      return null;
    },
    async atualizar(lista) {
      chamadas.atualizar++;
      return atualizarPorLinha(lista, linhasEmMemoria(linhas, () => { chamadas.patches++; }), "os clientes");
    },
  };
  return { linhas, porta, chamadas };
}

/** O PATCH por linha sobre a lista em memória (custom_fields juntado na hora, como no adaptador). */
function linhasEmMemoria(linhas: { id: string; custom_fields: unknown }[], aoGravar: (id: string, campos: Record<string, unknown>) => void = () => {}): BancoDeLinhas {
  return {
    async lerCustomFields(id) {
      const l = linhas.find((x) => x.id === id);
      return l ? { achou: true, custom_fields: l.custom_fields } : { achou: false, custom_fields: null };
    },
    async gravar(id, campos) {
      const l = linhas.find((x) => x.id === id);
      if (!l) return { linhas: 0, erro: null };
      aoGravar(id, campos);
      Object.assign(l, campos);
      return { linhas: 1, erro: null };
    },
  };
}

function bancoDeProdutos(iniciais: Partial<ProdutoCRM>[] = []) {
  let seq = 0;
  const linhas: ProdutoCRM[] = iniciais.map((p) => ({
    id: p.id ?? `p${++seq}`, name: "", description: null, price: 0, is_active: true, stock_quantity: null,
    track_stock: false, custom_fields: {}, ...p,
  }));
  const chamadas = { porExternalId: 0, porNome: 0, inserir: 0, atualizar: 0, nomesPedidos: [] as string[], patches: [] as Record<string, unknown>[] };
  const ext = (p: ProdutoCRM) => (p.custom_fields as Record<string, unknown> | null)?.external_id;
  const porta: PortaProdutos = {
    async porExternalId(ids) { chamadas.porExternalId++; return linhas.filter((p) => ids.includes(String(ext(p)))); },
    async porNome(nomes) {
      chamadas.porNome++; chamadas.nomesPedidos.push(...nomes);
      // Igual ao ilike exato: só ignora maiúsculas/minúsculas.
      return { linhas: linhas.filter((p) => nomes.some((n) => n.toLocaleLowerCase("pt-BR") === p.name.toLocaleLowerCase("pt-BR"))), completo: true };
    },
    async inserir(novos: NovoProduto[]) {
      chamadas.inserir++;
      for (const n of novos) linhas.push({ id: `p${++seq}`, price: 0, stock_quantity: null, track_stock: false, ...n, description: n.description });
      return null;
    },
    async atualizar(lista: Atualizacao[]) {
      chamadas.atualizar++;
      return atualizarPorLinha(lista, linhasEmMemoria(linhas, (_id, campos) => {
        // O CRM manda no nome: o PATCH de produto nunca leva name.
        expect(campos).not.toHaveProperty("name");
        chamadas.patches.push(campos);
      }), "os produtos");
    },
  };
  return { linhas, porta, chamadas };
}

// ---------------------------------------------------------------------------
// Normalização
// ---------------------------------------------------------------------------

describe("normalização", () => {
  it("e-mail em minúsculas e sem pontas", () => {
    expect(normalizarEmail("  Maria.Souza@Exemplo.COM ")).toBe("maria.souza@exemplo.com");
    expect(normalizarEmail("sem-arroba")).toBeNull();
  });
  it("telefone com e sem 55, com e sem formatação", () => {
    expect(telefoneNacional("+55 (11) 99999-8888")).toBe("11999998888");
    expect(telefoneNacional("11999998888")).toBe("11999998888");
    expect(telefoneNacional("5511999998888")).toBe("11999998888");
    expect(telefoneNacional("(11) 3333-4444")).toBe("1133334444");
    expect(telefoneNacional("551133334444")).toBe("1133334444");
    expect(telefoneNacional("99998888")).toBeNull();
    expect(telefoneParaGravar("(11) 99999-8888")).toBe("5511999998888");
    expect(mesmoTelefone("5511999998888", "(11) 99999-8888")).toBe(true);
    expect(mesmoTelefone("1133334444", "+55 11 3333-4444")).toBe(true);
    expect(mesmoTelefone("11999998888", "21999998888")).toBe(false);
  });
  it("nome comparado como ilike: acento conta, maiúscula não", () => {
    expect(chaveDeNome("  Pão de  AÇÚCAR ")).toBe(chaveDeNome("pão de açúcar"));
    expect(chaveDeNome("Pao de Acucar")).not.toBe(chaveDeNome("Pão de Açúcar"));
  });
  it("escapa % e _ do ilike", () => {
    expect(escaparIlike("50%_off\\x")).toBe("50\\%\\_off\\\\x");
  });
});

// ---------------------------------------------------------------------------
// Contatos
// ---------------------------------------------------------------------------

describe("casar contato", () => {
  it("casa por external_id e não sobrescreve campo que o CRM já tem", async () => {
    const db = bancoDeContatos([{ id: "a", first_name: "Maria", last_name: "S.", email: "maria@crm.com", phone: null, custom_fields: { external_id: "bling:10", nota: "vip" } }]);
    const c = await sincronizarClientes([{ external_id: "10", nome: "Maria Souza", email: "outra@bling.com", telefone: "(11) 99999-8888", cidade: "Campinas" }], "bling", db.porta);
    const a = db.linhas.find((x) => x.id === "a")!;
    expect(a.first_name).toBe("Maria");
    expect(a.last_name).toBe("S.");
    expect(a.email).toBe("maria@crm.com");
    expect(a.phone).toBe("5511999998888"); // estava vazio
    expect(a.custom_fields).toEqual({ external_id: "bling:10", nota: "vip", cidade: "Campinas" });
    expect(c).toMatchObject({ lidos: 1, criados: 0, atualizados: 1 });
  });

  it("casa por e-mail com maiúscula e grava o external_id", async () => {
    const db = bancoDeContatos([{ id: "b", first_name: "João", email: "Joao@Loja.com.br", custom_fields: null }]);
    await sincronizarClientes([{ external_id: 7, nome: "João da Silva", email: "  JOAO@loja.com.br " }], "tiny", db.porta);
    expect(db.linhas).toHaveLength(1);
    expect(db.linhas[0].custom_fields).toEqual({ external_id: "tiny:7" });
    expect(db.linhas[0].first_name).toBe("João");
  });

  it("casa por telefone com e sem 55", async () => {
    const db = bancoDeContatos([
      { id: "w", first_name: "5511988887777", whatsapp_phone: "5511988887777" },
      { id: "f", first_name: "Ana", phone: "(21) 3333-4444" },
    ]);
    await sincronizarClientes([
      { external_id: "1", nome: "Carla Dias", telefone: "11 98888-7777" },
      { external_id: "2", nome: "Ana Lima", telefone: "+55 21 3333-4444" },
    ], "omie", db.porta);
    expect(db.linhas).toHaveLength(2);
    const w = db.linhas.find((x) => x.id === "w")!;
    // O nome que era só o telefone do WhatsApp conta como vazio.
    expect([w.first_name, w.last_name]).toEqual(["Carla", "Dias"]);
    expect(db.linhas.find((x) => x.id === "f")!.first_name).toBe("Ana");
    expect(db.linhas.find((x) => x.id === "f")!.last_name).toBeNull();
  });

  it("homônimos com acento viram contatos diferentes (contato nunca casa pelo nome)", async () => {
    const db = bancoDeContatos([{ id: "x", first_name: "José", last_name: "Conceição", email: "jose1@a.com" }]);
    await sincronizarClientes([
      { external_id: "1", nome: "José Conceição", email: "jose2@a.com" },
      { external_id: "2", nome: "José Conceição", email: "jose3@a.com" },
    ], "bling", db.porta);
    expect(db.linhas).toHaveLength(3);
    const novos = db.linhas.filter((c) => c.criado);
    expect(novos.map((c) => [c.first_name, c.last_name])).toEqual([["José", "Conceição"], ["José", "Conceição"]]);
  });

  it("contato novo leva external_id e source sincronizacao (nunca volta como cadastro)", async () => {
    const db = bancoDeContatos();
    await sincronizarClientes([{ external_id: "55", nome: "Maria Souza", email: "m@x.com", telefone: "11999998888", documento: "12345678901" }], "bling", db.porta);
    const n = db.linhas[0];
    expect(n.source).toBe("sincronizacao");
    expect(n.custom_fields).toEqual({ external_id: "bling:55", documento: "12345678901" });
    expect(n.whatsapp_phone).toBe("5511999998888");
    // A condição que toda receita do catálogo põe no 1º passo de contact.created:
    // = $not($exists(evento.data.contact.custom_fields.external_id))
    const evento = { data: { contact: n as { custom_fields: { external_id?: string } } } };
    expect(evento.data.contact.custom_fields.external_id).toBeTruthy();
  });

  it("fixo não vai para o whatsapp_phone; item sem nome, e-mail e telefone é ignorado", async () => {
    const db = bancoDeContatos();
    const c = await sincronizarClientes([
      { external_id: "1", nome: "Loja", telefone: "1133334444" },
      { external_id: "2", cidade: "Recife" },
      { nome: "Sem id" },
    ], "bling", db.porta);
    expect(db.linhas).toHaveLength(1);
    expect(db.linhas[0].whatsapp_phone).toBeNull();
    expect(db.linhas[0].phone).toBe("551133334444");
    expect(c).toMatchObject({ lidos: 3, criados: 1, ignorados: 2 });
  });

  it("e-mail que já é de outro contato não é copiado; repetido na página entra uma vez", async () => {
    const db = bancoDeContatos([
      { id: "a", first_name: "A", email: null, custom_fields: { external_id: "bling:1" } },
      { id: "b", first_name: "B", email: "dono@x.com" },
    ]);
    await sincronizarClientes([
      { external_id: "1", nome: "A", email: "dono@x.com" },
      { external_id: "2", nome: "C", email: "novo@x.com", telefone: "11977776666" },
      { external_id: "3", nome: "D", email: "novo@x.com", telefone: "11977776666" },
    ], "bling", db.porta);
    expect(db.linhas.find((c) => c.id === "a")!.email).toBeNull();
    const novos = db.linhas.filter((c) => c.criado);
    expect(novos.map((c) => c.email)).toEqual(["novo@x.com", null]);
    expect(novos.map((c) => c.whatsapp_phone)).toEqual(["5511977776666", null]);
  });

  it("D-1: repetição no banco (23505) cai para um a um e descarta o que repetiu (nunca cria a pessoa sem e-mail)", async () => {
    const db = bancoDeContatos([], { unicos: true });
    // Entrou no CRM entre a busca e a gravação:
    const portaComCorrida: PortaContatos = {
      ...db.porta,
      async porEmail() { return []; },
      async porTelefone() { return []; },
    };
    db.linhas.push({ id: "z", first_name: "Z", last_name: null, email: "z@x.com", phone: null, whatsapp_phone: null, custom_fields: {} });
    const c = await sincronizarClientes([
      { external_id: "1", nome: "Z de novo", email: "z@x.com" },
      { external_id: "2", nome: "Outro", email: "o@x.com" },
    ], "bling", portaComCorrida);
    expect(c).toMatchObject({ criados: 1, falhas: 1 });
    // Antes: "Z de novo" era gravado de novo sem e-mail (a mesma pessoa duas vezes).
    expect(db.linhas.filter((x) => x.criado).map((x) => x.email)).toEqual(["o@x.com"]);
    expect(db.linhas.some((x) => x.criado && x.email === null)).toBe(false);
  });

  it("D-1: erro que não é de dado (banco fora) lança, com o código e sem dado pessoal", async () => {
    const db = bancoDeContatos();
    const porta: PortaContatos = { ...db.porta, async inserir() { return { codigo: "57014", mensagem: "Key (email)=(maria@x.com)" }; } };
    await expect(sincronizarClientes([{ external_id: "1", nome: "Maria", email: "maria@x.com" }], "bling", porta))
      .rejects.toThrow(/código 57014/);
    await expect(sincronizarClientes([{ external_id: "1", nome: "Maria", email: "maria@x.com" }], "bling", porta))
      .rejects.not.toThrow(/maria@x\.com/);
  });

  it("mais de 1.000 linhas: buscas em blocos e gravação em lotes", async () => {
    const existentes = Array.from({ length: 300 }, (_, i) => ({
      id: `e${i}`, first_name: `Cliente ${i}`, email: `cliente${i}@x.com`, custom_fields: {},
    }));
    const db = bancoDeContatos(existentes);
    const itens = Array.from({ length: 1200 }, (_, i) => ({
      external_id: String(i), nome: `Cliente ${i}`, email: `cliente${i}@x.com`, telefone: `1191${String(i).padStart(7, "0")}`,
    }));
    const c = await sincronizarClientes(itens, "bling", db.porta);
    expect(c).toMatchObject({ lidos: 1200, criados: 900, atualizados: 300, falhas: 0 });
    expect(db.linhas).toHaveLength(1200);
    // C-5: blocos pelo tamanho na URL, com teto de itens.
    expect(db.chamadas.maiorBloco).toBeLessThanOrEqual(MAX_POR_BLOCO);
    expect(db.chamadas.maiorCusto).toBeLessThanOrEqual(ORCAMENTO_DA_LISTA);
    expect(db.chamadas.porExternalId).toBe(6);
    expect(db.chamadas.porEmail).toBeLessThanOrEqual(15);
    expect(db.chamadas.porTelefone).toBeLessThanOrEqual(20);
    expect(db.chamadas.inserir).toBe(2);
    // C-1: uma chamada da porta, um PATCH por contato que muda.
    expect(db.chamadas.atualizar).toBe(1);
    expect(db.chamadas.patches).toBe(300);
    // Segunda passada: tudo casa pelo id externo, nada muda.
    const c2 = await sincronizarClientes(itens, "bling", db.porta);
    expect(c2).toMatchObject({ criados: 0, atualizados: 0, iguais: 1200 });
  });
});

// ---------------------------------------------------------------------------
// Produtos
// ---------------------------------------------------------------------------

describe("casar produto", () => {
  it("casa pelo nome com acento e maiúscula; preço e ativo vêm do sistema", async () => {
    const db = bancoDeProdutos([{ id: "p", name: "Pão de Açúcar 1kg", price: 10, description: "do CRM", track_stock: false }]);
    await sincronizarProdutos([{ external_id: "9", nome: "PÃO DE AÇÚCAR 1KG", preco: 12.5, ativo: false, descricao: "do sistema" }], "bling", db.porta);
    const p = db.linhas[0];
    expect(db.linhas).toHaveLength(1);
    expect(p).toMatchObject({ price: 12.5, is_active: false, description: "do CRM", track_stock: false, stock_quantity: null });
    expect(p.custom_fields).toEqual({ external_id: "bling:9" });
  });

  it("sem acento não casa com acento (como o ilike)", async () => {
    const db = bancoDeProdutos([{ id: "p", name: "Café" }]);
    await sincronizarProdutos([{ external_id: "1", nome: "Cafe" }], "bling", db.porta);
    expect(db.linhas).toHaveLength(2);
  });

  it("estoque e track_stock só quando a leitura traz estoque", async () => {
    const db = bancoDeProdutos([{ id: "a", name: "A", custom_fields: { external_id: "tiny:1" } }, { id: "b", name: "B", custom_fields: { external_id: "tiny:2" } }]);
    await sincronizarProdutos([{ external_id: "1", nome: "A", preco: 5 }, { external_id: "2", nome: "B", estoque: 7 }, { external_id: "3", nome: "C", estoque: 0 }], "tiny", db.porta);
    expect(db.linhas.find((p) => p.id === "a")).toMatchObject({ price: 5, track_stock: false, stock_quantity: null });
    expect(db.linhas.find((p) => p.id === "b")).toMatchObject({ track_stock: true, stock_quantity: 7 });
    expect(db.linhas.find((p) => p.name === "C")).toMatchObject({ track_stock: true, stock_quantity: 0, is_active: true });
  });

  it("homônimos: cada produto do CRM casa uma vez; já com id externo não casa pelo nome", async () => {
    const db = bancoDeProdutos([
      { id: "x", name: "Camiseta", custom_fields: {} },
      { id: "y", name: "Bermuda", custom_fields: { external_id: "omie:500" } },
    ]);
    await sincronizarProdutos([
      { external_id: "1", nome: "Camiseta", preco: 30 },
      { external_id: "2", nome: "Camiseta", preco: 40 },
      { external_id: "3", nome: "Bermuda", preco: 50 },
    ], "omie", db.porta);
    expect(db.linhas.find((p) => p.id === "x")).toMatchObject({ price: 30, custom_fields: { external_id: "omie:1" } });
    expect(db.linhas.filter((p) => p.name === "Camiseta")).toHaveLength(2);
    expect(db.linhas.find((p) => p.id === "y")!.price).toBe(0);
    expect(db.linhas.filter((p) => p.name === "Bermuda")).toHaveLength(2);
  });

  it("nome com % e _ vai para a busca como texto (o adaptador escapa)", async () => {
    const db = bancoDeProdutos([{ id: "z", name: "Kit 50%_off" }]);
    await sincronizarProdutos([{ external_id: "1", nome: "kit 50%_off" }], "bling", db.porta);
    expect(db.chamadas.nomesPedidos).toEqual(["kit 50%_off"]);
    expect(db.linhas).toHaveLength(1);
  });

  it("área estoque só atualiza produtos que já existem", async () => {
    const db = bancoDeProdutos([{ id: "a", name: "A", custom_fields: { external_id: "bling:1" }, stock_quantity: 3, track_stock: false }]);
    const c = await sincronizarEstoque([{ external_id: "1", estoque: 9 }, { external_id: "2", estoque: 4 }, { external_id: "3" }], "bling", db.porta);
    expect(db.linhas).toHaveLength(1);
    expect(db.linhas[0]).toMatchObject({ stock_quantity: 9, track_stock: true });
    expect(c).toMatchObject({ lidos: 3, atualizados: 1, ignorados: 2 });
  });

  it("mais de 1.000 produtos em lotes", async () => {
    const db = bancoDeProdutos();
    const itens = Array.from({ length: 1500 }, (_, i) => ({ external_id: String(i), nome: `Produto ${i}`, preco: i, estoque: i % 3 }));
    const c = await sincronizarProdutos(itens, "bling", db.porta);
    expect(c.criados).toBe(1500);
    expect(db.chamadas.porExternalId).toBe(8);
    expect(db.chamadas.porNome).toBe(Math.ceil(1500 / MAX_NOMES_POR_BLOCO));
    expect(db.chamadas.inserir).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Achados da revisão final no núcleo (C-1, C-9, D-2 a D-6)
// ---------------------------------------------------------------------------

describe("revisão final: gravação e normalização", () => {
  it("C-1: PATCH só com o que muda; custom_fields junta com o banco na hora (não regrava o lido no começo da página)", async () => {
    const db = bancoDeContatos([{ id: "a", first_name: "Ana", email: "ana@x.com", custom_fields: { nota: "lida" } }]);
    // Entre a leitura da página e a gravação, o atendente grava um campo extra.
    const porta: PortaContatos = {
      ...db.porta,
      async atualizar(lista) {
        Object.assign(db.linhas[0], { custom_fields: { nota: "lida", vip: true } });
        return db.porta.atualizar(lista);
      },
    };
    const c = await sincronizarClientes([{ external_id: "7", nome: "Ana", email: "ana@x.com", cidade: "Recife" }], "bling", porta);
    expect(c).toMatchObject({ atualizados: 1, criados: 0 });
    expect(db.linhas[0].custom_fields).toEqual({ nota: "lida", vip: true, external_id: "bling:7", cidade: "Recife" });
  });

  it("C-1: a linha que sumiu entre a leitura e a gravação (0 linhas) conta como ignorada e não é recriada", async () => {
    const db = bancoDeContatos([{ id: "a", first_name: null, email: "ana@x.com" }]);
    const porta: PortaContatos = {
      ...db.porta,
      async atualizar(lista) { db.linhas.splice(0, 1); return db.porta.atualizar(lista); },
    };
    const c = await sincronizarClientes([{ external_id: "7", nome: "Ana Lima", email: "ana@x.com" }], "bling", porta);
    expect(c).toMatchObject({ atualizados: 0, ignorados: 1, criados: 0 });
    expect(db.linhas).toHaveLength(0);
  });

  it("C-1: PATCH com erro de dado conta falha e segue; produto nunca manda name", async () => {
    const r = await atualizarPorLinha(
      [{ id: "a", campos: { price: 1 } }, { id: "b", campos: { price: 2 } }, { id: "c", campos: { price: 3 } }],
      {
        async lerCustomFields() { return { achou: true, custom_fields: {} }; },
        async gravar(id) { return id === "b" ? { linhas: 0, erro: { codigo: "22003", mensagem: "x" } } : { linhas: id === "c" ? 0 : 1, erro: null }; },
      }, "os produtos", 2,
    );
    expect(r).toEqual({ atualizados: 1, sumidos: 1, iguais: 0, falhas: 1 });
    const db = bancoDeProdutos([{ id: "p", name: "Café", price: 5, custom_fields: {} }]);
    await sincronizarProdutos([{ external_id: "1", nome: "café", preco: 6 }], "bling", db.porta);
    expect(db.chamadas.patches).toEqual([{ price: 6, custom_fields: { external_id: "bling:1" } }]);
    expect(db.linhas[0].name).toBe("Café");
  });

  it("C-1: no máximo 8 PATCH ao mesmo tempo", async () => {
    let agora = 0;
    let pico = 0;
    await atualizarPorLinha(Array.from({ length: 30 }, (_, i) => ({ id: String(i), campos: { x: i } })), {
      async lerCustomFields() { return { achou: true, custom_fields: {} }; },
      async gravar() { agora++; pico = Math.max(pico, agora); await new Promise((r) => setTimeout(r, 1)); agora--; return { linhas: 1, erro: null }; },
    }, "x");
    expect(pico).toBe(8);
  });

  it("D-9: contato novo entra como cliente (status customer)", async () => {
    const db = bancoDeContatos();
    await sincronizarClientes([{ external_id: "1", nome: "Ana" }], "bling", db.porta);
    expect((db.linhas[0] as unknown as NovoContato).status).toBe("customer");
  });

  it("C-9: estoque fracionado vira inteiro para baixo; preço em centavos não é regravado a cada rodada", async () => {
    const db = bancoDeProdutos();
    await sincronizarProdutos([{ external_id: "1", nome: "Queijo kg", preco: 10.555, estoque: 10.5 }], "bling", db.porta);
    expect(db.linhas[0]).toMatchObject({ price: 10.56, stock_quantity: 10 });
    for (let i = 0; i < 3; i++) {
      const c = await sincronizarProdutos([{ external_id: "1", nome: "Queijo kg", preco: 10.555, estoque: 10.5 }], "bling", db.porta);
      expect(c).toMatchObject({ iguais: 1, atualizados: 0 });
    }
    expect(db.chamadas.patches).toHaveLength(0);
    const c = await sincronizarEstoque([{ external_id: "1", estoque: 7.9 }], "bling", db.porta);
    expect(c.atualizados).toBe(1);
    expect(db.linhas[0].stock_quantity).toBe(7);
  });

  it("C-9: 22P02/22003 no insert descarta só o item e conta (a página não trava)", async () => {
    const db = bancoDeProdutos();
    const porta: PortaProdutos = {
      ...db.porta,
      async inserir(novos) {
        if (novos.some((n) => (n.price ?? 0) > 1e10)) return { codigo: "22003", mensagem: "numeric field overflow" };
        return db.porta.inserir(novos);
      },
    };
    const c = await sincronizarProdutos([
      { external_id: "1", nome: "Bom", preco: 10 },
      { external_id: "2", nome: "Caro demais", preco: 1e12 },
      { external_id: "3", nome: "Outro bom", preco: 20 },
    ], "bling", porta);
    expect(c).toMatchObject({ criados: 2, falhas: 1 });
    expect(db.linhas.map((p) => p.name)).toEqual(["Bom", "Outro bom"]);
  });

  it("D-4: nome que é só o telefone, igual ao do sistema, não é regravado em toda rodada", async () => {
    const db = bancoDeContatos([{ id: "w", first_name: "11999998888", phone: "5511999998888", whatsapp_phone: "5511999998888", custom_fields: { external_id: "bling:1" } }]);
    for (let i = 0; i < 3; i++) {
      const c = await sincronizarClientes([{ external_id: "1", nome: "11999998888", telefone: "11999998888" }], "bling", db.porta);
      expect(c).toMatchObject({ iguais: 1, atualizados: 0 });
    }
    expect(db.chamadas.patches).toBe(0);
  });

  it("D-2 e D-3: * vira _ e espaços viram % no padrão do nome; o núcleo confere o nome exato", async () => {
    expect(escaparIlike("*@*.*")).toBe("_@_._");
    expect(escaparIlike("50%_*")).toBe("50\\%\\__");
    expect(padraoDeNome("  Pão de   açúcar ")).toBe("Pão%de%açúcar%");
    // O ilike com o padrão traz também "Pão de açúcar integral"; o núcleo só casa o igual.
    const db = bancoDeProdutos([{ id: "a", name: "Pão  de açúcar " }, { id: "b", name: "Pão de açúcar integral" }]);
    const porta: PortaProdutos = {
      ...db.porta,
      async porNome() { return { linhas: db.linhas, completo: true }; },
    };
    await sincronizarProdutos([{ external_id: "1", nome: "Pão de açúcar", preco: 3 }], "bling", porta);
    expect(db.linhas).toHaveLength(2);
    expect(db.linhas.find((p) => p.id === "a")).toMatchObject({ price: 3, custom_fields: { external_id: "bling:1" } });
    expect(db.linhas.find((p) => p.id === "b")!.custom_fields).toEqual({});
  });

  it("D-6: \\u0000 e controles saem do texto e do cursor", async () => {
    expect(texto("Ana\u0000 Lima\u0007")).toBe("Ana Lima");
    expect(syncEstadoDoCursor({ area: "clientes", estado: { cursor: "ab\u0000c", pagina: 2 } }))
      .toEqual({ area: "clientes", estado: { cursor: "abc", pagina: 2 } });
    const db = bancoDeContatos();
    await sincronizarClientes([{ external_id: "1\u0000", nome: "Ana\u0000", email: "a\u0000@x.com" }], "bling", db.porta);
    expect(JSON.stringify(db.linhas[0])).not.toContain("\\u0000");
    expect(db.linhas[0]).toMatchObject({ first_name: "Ana", email: "a@x.com" });
  });

  it("C-5: nomes longos de catálogo (120 caracteres, com acento) vão em blocos que cabem na URL", async () => {
    const nomes = Array.from({ length: 300 }, (_, i) => `CAMISETA MASCULINA MANGA CURTA ALGODÃO PENTEADO GOLA REDONDA - AZUL MARINHO - TAMANHO GG - LOTE ESPECIAL ${String(i).padStart(4, "0")}`.slice(0, 120));
    const blocos: string[][] = [];
    const db = bancoDeProdutos();
    const porta: PortaProdutos = { ...db.porta, async porNome(b) { blocos.push(b); return { linhas: [], completo: true }; } };
    await sincronizarProdutos(nomes.map((n, i) => ({ external_id: String(i), nome: n })), "bling", porta);
    expect(blocos.flat()).toHaveLength(300);
    for (const b of blocos) expect(b.reduce((s, n) => s + custoNome(n), 0)).toBeLessThanOrEqual(ORCAMENTO_DA_LISTA);
    expect(blocos.length).toBeGreaterThan(3); // antes: 3 blocos de 100 (~18 KB de URL cada)
  });

  it("busca por nome: blocos de no máximo 20 nomes, mesmo com nomes curtos", async () => {
    const blocos: string[][] = [];
    const db = bancoDeProdutos();
    const porta: PortaProdutos = { ...db.porta, async porNome(b) { blocos.push(b); return { linhas: [], completo: true }; } };
    await sincronizarProdutos(Array.from({ length: 200 }, (_, i) => ({ external_id: String(i), nome: `Camiseta ${i}` })), "bling", porta);
    expect(MAX_NOMES_POR_BLOCO).toBe(20);
    expect(blocos).toHaveLength(10); // antes: 1 bloco de 200
    for (const b of blocos) expect(b.length).toBeLessThanOrEqual(20);
  });

  it("bloco de nomes incompleto (passou do teto de páginas): quem achou par casa; quem não achou não é criado e conta como ignorado", async () => {
    const db = bancoDeProdutos([{ id: "a", name: "Camiseta Preta P" }]);
    const porta: PortaProdutos = {
      ...db.porta,
      async porNome(b) {
        return { linhas: b.some((n) => n.startsWith("Camiseta")) ? [db.linhas[0]] : [], completo: !b.some((n) => n.startsWith("Camiseta")) };
      },
    };
    const itens = [
      { external_id: "1", nome: "Camiseta Preta P", preco: 10 },
      { external_id: "2", nome: "Camiseta Preta M", preco: 10 },
      ...Array.from({ length: 25 }, (_, i) => ({ external_id: String(100 + i), nome: `Caneca ${i}` })),
    ];
    const c = await sincronizarProdutos(itens, "bling", porta);
    expect(db.linhas.find((p) => p.id === "a")!.custom_fields).toEqual({ external_id: "bling:1" });
    // "Camiseta Preta M" estava no bloco cortado: o par pode ter ficado de fora, então não cria.
    expect(db.linhas.some((p) => p.name === "Camiseta Preta M")).toBe(false);
    // as canecas do bloco completo foram criadas; a do bloco cortado (o 1º bloco tem 20 nomes) ficou de fora
    const canecasCriadas = db.linhas.filter((p) => p.name.startsWith("Caneca")).length;
    expect(canecasCriadas).toBe(25 - 18);
    expect(c).toMatchObject({ lidos: 27, atualizados: 1, criados: 7, ignorados: 19 });
  });
});

// ---------------------------------------------------------------------------
// Rodada
// ---------------------------------------------------------------------------

const CONEXAO: Conexao = {
  id: "abcdef01-2345-4678-9abc-def012345678", org_id: "org", nome: "Bling", sistema: "bling", status: "conectada",
  segredo: "conexao_abcdef01", webhook_endpoint_id: "w1", liberacoes: { ver: ["clientes", "produtos"], fazer: [] }, sync_estado: {},
  sincronizando_por: "11111111-2222-4333-8444-555555555555",
};

const RECEITA = {
  nome: "Bling", base_url: "https://api.exemplo.com", eventos: {},
  leituras: { clientes: {}, produtos: {}, estoque: {} }, limites: { por_segundo: 3 },
};

type Paginas = Record<string, ResultadoPagina[]>;
const INICIO = Date.parse("2026-11-06T12:00:00Z");
const em = (ms: number) => new Date(INICIO + ms).toISOString();

function montarRodada(
  paginas: Paginas,
  opcoes: { msPorChamada?: number; receita?: typeof RECEITA | null; quebrarGravar?: number; perderTravaNa?: number } = {},
) {
  let agora = INICIO;
  const chamadas: { area: string; estado: unknown }[] = [];
  const esperas: number[] = [];
  const gravacoes: CamposConexao[] = [];
  const contatos = bancoDeContatos();
  const produtos = bancoDeProdutos();
  const deps: DepsRodada<typeof RECEITA> = {
    async carregarReceita() { return opcoes.receita === null ? { ok: false, erro: "sem receita" } : { ok: true, receita: opcoes.receita ?? RECEITA }; },
    async lerPagina(_r, area, estado) {
      chamadas.push({ area, estado });
      agora += opcoes.msPorChamada ?? 100;
      const fila = paginas[area] ?? [];
      const idx = typeof estado === "number" ? estado : 0;
      return fila[idx] ?? { ok: true, itens: [], proximo: null, total: null };
    },
    contatos: contatos.porta,
    produtos: produtos.porta,
    agoraMs: () => agora,
    async esperar(ms) { esperas.push(ms); agora += ms; },
    async gravar(c) {
      gravacoes.push(c);
      if (opcoes.quebrarGravar && gravacoes.length <= opcoes.quebrarGravar) throw new Error("banco fora");
      // A cerca: a partir da N-ª gravação, outra rodada está com a trava (0 linhas).
      return !(opcoes.perderTravaNa && gravacoes.length >= opcoes.perderTravaNa);
    },
  };
  return { deps, chamadas, esperas, gravacoes, contatos, produtos, avancar: (ms: number) => { agora += ms; } };
}

const pagina = (itens: Record<string, unknown>[], proximo: number | null): ResultadoPagina => ({ ok: true, itens, proximo, total: null });
const soltar = (ms: number) => ({ sincronizando_ate: em(ms), sincronizando_por: null });
const renovar = (ms: number, sync_estado: unknown) => ({ sync_estado, sincronizando_ate: em(ms + TRAVA_MS) });

describe("rodada de sincronização", () => {
  it("áreas na ordem, só as liberadas, estoque junto com produtos", () => {
    expect(areasDaRodada({ ver: ["produtos", "clientes"] }, RECEITA)).toEqual(["clientes", "produtos", "estoque"]);
    expect(areasDaRodada({ ver: ["clientes"] }, RECEITA)).toEqual(["clientes"]);
    expect(areasDaRodada({ ver: ["produtos"] }, { leituras: { produtos: {} } })).toEqual(["produtos"]);
    expect(areasDaRodada({}, RECEITA)).toEqual([]);
  });

  it("C-3: grava o cursor a cada página renovando a trava; C-4: no fim solta com agora e sem cerca", async () => {
    const r = montarRodada({
      clientes: [pagina([{ external_id: "1", nome: "Ana", email: "a@x.com" }], 1), pagina([{ external_id: "2", nome: "Bia" }], null)],
      produtos: [pagina([{ external_id: "1", nome: "Café", preco: 10 }], null)],
      estoque: [pagina([{ external_id: "1", estoque: 5 }], null)],
    });
    const res = await rodadaDeSincronizacao(CONEXAO, r.deps);
    expect(res.situacao).toBe("terminou");
    expect(r.chamadas.map((c) => c.area)).toEqual(["clientes", "clientes", "produtos", "estoque"]);
    expect(r.esperas).toEqual([334, 334, 334]);
    expect(r.gravacoes).toEqual([
      renovar(100, { area: "clientes", estado: 1, lidas: 1 }),
      renovar(534, { area: "produtos", estado: null }),
      renovar(968, { area: "estoque", estado: null }),
      { ...soltar(1402), sincronizada_em: em(1402), sync_estado: {}, ultimo_erro: null },
    ]);
    expect(r.contatos.linhas).toHaveLength(2);
    expect(r.produtos.linhas[0]).toMatchObject({ stock_quantity: 5, track_stock: true, price: 10 });
  });

  it("C-3: para em 60 s, grava o cursor e solta a trava com a hora da tentativa, sem sincronizada_em", async () => {
    const r = montarRodada({
      clientes: Array.from({ length: 10 }, (_, i) => pagina([{ external_id: String(i), nome: `C${i}` }], i + 1)),
    }, { msPorChamada: 25_000 });
    const res = await rodadaDeSincronizacao(CONEXAO, r.deps);
    expect(ORCAMENTO_MS).toBe(60_000);
    expect(res).toMatchObject({ situacao: "parou", motivo: "orcamento" });
    expect(r.chamadas).toHaveLength(3);
    expect(r.gravacoes.at(-1)).toEqual({ ...soltar(75_000 + 668), sync_estado: { area: "clientes", estado: 3, lidas: 3 } });
    expect(r.gravacoes.at(-1)).not.toHaveProperty("sincronizada_em");
  });

  it("C-3: até 10 páginas por rodada (cada conexão num pedido próprio)", async () => {
    const r = montarRodada({ clientes: Array.from({ length: 80 }, (_, i) => pagina([], i + 1)) }, { msPorChamada: 1 });
    const res = await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: ["clientes"] } }, { ...r.deps, async esperar() { /* sem espera */ } });
    expect(MAX_PAGINAS_POR_RODADA).toBe(10);
    expect(res.motivo).toBe("paginas");
    expect(r.chamadas).toHaveLength(10);
    // 10 cursores (um por página) e o fim.
    expect(r.gravacoes).toHaveLength(11);
    expect(r.gravacoes.at(-1)).toEqual({ ...soltar(10), sync_estado: { area: "clientes", estado: 10, lidas: 10 } });
  });

  it("C-3: a function que cai no meio não perde o que já leu (o cursor já está gravado)", async () => {
    const r = montarRodada({ clientes: Array.from({ length: 5 }, (_, i) => pagina([{ external_id: String(i), nome: `C${i}` }], i + 1)) });
    let lidas = 0;
    const deps = { ...r.deps, lerPagina: async (...a: Parameters<typeof r.deps.lerPagina>) => {
      if (++lidas === 4) return new Promise<ResultadoPagina>(() => { /* a function morreu aqui */ });
      return r.deps.lerPagina(...a);
    } };
    void rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: ["clientes"] } }, deps);
    await new Promise((x) => setTimeout(x, 20));
    expect(r.gravacoes.at(-1)).toMatchObject({ sync_estado: { area: "clientes", estado: 3 } });
  });

  it("C-2: perdeu a trava (0 linhas) no cursor: para sem gravar mais nada e sem soltar a trava da outra rodada", async () => {
    const r = montarRodada({ clientes: Array.from({ length: 5 }, (_, i) => pagina([], i + 1)) }, { perderTravaNa: 2 });
    const res = await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: ["clientes"] } }, r.deps);
    expect(res.situacao).toBe("perdeu_trava");
    expect(r.chamadas).toHaveLength(2);
    expect(r.gravacoes).toHaveLength(2);
    expect(r.gravacoes.every((g) => !("sincronizando_por" in g))).toBe(true);
  });

  it("C-2: fim com 0 linhas (trava de outra rodada) não tenta soltar de novo", async () => {
    const r = montarRodada({}, { perderTravaNa: 1 });
    const res = await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: [] } }, r.deps);
    expect(res.situacao).toBe("terminou");
    expect(r.gravacoes).toHaveLength(1);
  });

  it("continua do cursor guardado", async () => {
    const r = montarRodada({
      produtos: [pagina([], 1), pagina([], 2), pagina([{ external_id: "9", nome: "Nove" }], null)],
    });
    const res = await rodadaDeSincronizacao({ ...CONEXAO, sync_estado: { area: "produtos", estado: 2 } }, r.deps);
    expect(res.situacao).toBe("terminou");
    expect(r.chamadas).toEqual([{ area: "produtos", estado: 2 }, { area: "estoque", estado: null }]);
  });

  it("cursor de área que não está mais liberada recomeça do início", async () => {
    const r = montarRodada({});
    await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: ["clientes"] }, sync_estado: { area: "produtos", estado: 5 } }, r.deps);
    expect(r.chamadas).toEqual([{ area: "clientes", estado: null }]);
  });

  it("C-4: 429 (pediu_espera) guarda o cursor e tira a conexão da fila por 10 minutos", async () => {
    const r = montarRodada({
      clientes: [pagina([{ external_id: "1", nome: "A" }], 1), { ok: false, motivo: "pediu_espera", erro: "HTTP 429" }],
    });
    const res = await rodadaDeSincronizacao(CONEXAO, r.deps);
    expect(res).toMatchObject({ situacao: "parou", motivo: "pediu_espera" });
    expect(r.gravacoes.at(-1)).toEqual({
      sincronizando_ate: em(534 + ESPERA_429_MS), sincronizando_por: null, sync_estado: { area: "clientes", estado: 1, lidas: 1 },
    });
  });

  it("erro do sistema: ultimo_erro em português, sincronizada_em, cursor e trava solta", async () => {
    const r = montarRodada({
      clientes: [pagina([], null)],
      produtos: [{ ok: false, motivo: "chave_recusada", erro: "HTTP 401 invalid_token" }],
    });
    const res = await rodadaDeSincronizacao(CONEXAO, r.deps);
    expect(res.situacao).toBe("erro");
    const g = r.gravacoes.at(-1)!;
    expect(g).toMatchObject({ sincronizando_por: null, sincronizando_ate: em(534), sincronizada_em: em(534) });
    expect(g.sync_estado).toEqual({ area: "produtos", estado: null });
    expect(g.ultimo_erro).toMatch(/^Não deu para entrar no Bling/);
    expect(g.ultimo_erro).not.toMatch(/HTTP|token/);
  });

  it("D-15: exceção no executor (cofre fora) vira 'outro', nunca 'chave recusada'; solta a trava", async () => {
    const r = montarRodada({});
    r.deps.lerPagina = async () => { throw new Error("o cofre não respondeu (código PGRST301)"); };
    const res = await rodadaDeSincronizacao(CONEXAO, r.deps);
    expect(res).toMatchObject({ situacao: "erro", motivo: "outro" });
    expect(res.erro).not.toMatch(/chave/);
    expect(r.gravacoes.at(-1)).toMatchObject({ sincronizando_por: null });
  });

  it("exceção no banco: grava erro e solta a trava", async () => {
    const r = montarRodada({ clientes: [pagina([{ external_id: "1", nome: "A" }], null)] });
    r.deps.contatos = { ...r.deps.contatos, async inserir() { throw new Error("conexão caiu"); } };
    const res = await rodadaDeSincronizacao(CONEXAO, r.deps);
    expect(res.situacao).toBe("erro");
    expect(r.gravacoes[0]).toMatchObject({ sincronizando_por: null, sync_estado: { area: "clientes", estado: null } });
    expect(r.gravacoes[0].sincronizada_em).toBeTruthy();
    expect(r.gravacoes[0].ultimo_erro).toMatch(/^Não deu para terminar/);
  });

  it("D-16: o log leva só o motivo e o código, nunca o erro técnico do sistema", async () => {
    const logs: string[] = [];
    const r = montarRodada({ clientes: [{ ok: false, motivo: "recusou_dados", erro: "campo email maria@x.com inválido" }] });
    await rodadaDeSincronizacao(CONEXAO, { ...r.deps, log: (m) => logs.push(m) });
    expect(logs.join("\n")).toContain("recusou_dados");
    expect(logs.join("\n")).not.toContain("maria@x.com");
  });

  it("receita indisponível: erro gravado e trava solta, cursor guardado não é apagado", async () => {
    const r = montarRodada({}, { receita: null });
    const res = await rodadaDeSincronizacao({ ...CONEXAO, sync_estado: { area: "clientes", estado: 4 } }, r.deps);
    expect(res.situacao).toBe("erro");
    expect(r.gravacoes[0]).toMatchObject({ sincronizando_por: null });
    expect(r.gravacoes[0]).not.toHaveProperty("sync_estado");
    expect(r.chamadas).toHaveLength(0);
  });

  it("se a gravação do fim falhar, tenta ao menos soltar a trava (com a mesma hora)", async () => {
    const r = montarRodada({}, { quebrarGravar: 1 });
    await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: [] } }, r.deps);
    expect(r.gravacoes).toHaveLength(2);
    expect(r.gravacoes[1]).toEqual(soltar(0));
  });

  it("ultimo_erro até 4.000 caracteres e sync_estado até 55 KB (TextEncoder)", async () => {
    const grande = "ç".repeat(40_000); // 80 KB em UTF-8
    expect(syncEstadoDoCursor({ area: "clientes", estado: { cursor: grande } })).toEqual({ area: "clientes", estado: null });
    expect(syncEstadoDoCursor({ area: "clientes", estado: { cursor: "abc" } })).toEqual({ area: "clientes", estado: { cursor: "abc" } });
    expect(LIMITE_JSON_55KB).toBe(56_320);
    const r = montarRodada({}, { receita: null });
    const res = await rodadaDeSincronizacao({ ...CONEXAO, nome: "X".repeat(5000) }, r.deps);
    expect(Array.from(res.gravado.ultimo_erro!).length).toBe(4000);
  });

  it("mais de 1.000 clientes em várias rodadas de 10 páginas, do cursor", async () => {
    const paginas = Array.from({ length: 12 }, (_, p) =>
      pagina(Array.from({ length: 100 }, (_, i) => ({ external_id: String(p * 100 + i), nome: `Cliente ${p * 100 + i}` })), p < 11 ? p + 1 : null));
    const r = montarRodada({ clientes: paginas });
    const conexao = { ...CONEXAO, liberacoes: { ver: ["clientes"] } };
    const res1 = await rodadaDeSincronizacao(conexao, r.deps);
    expect(res1).toMatchObject({ situacao: "parou", motivo: "paginas" });
    const res2 = await rodadaDeSincronizacao({ ...conexao, sync_estado: r.gravacoes.at(-1)!.sync_estado }, r.deps);
    expect(res2.situacao).toBe("terminou");
    expect((res1.contagem.clientes?.criados ?? 0) + (res2.contagem.clientes?.criados ?? 0)).toBe(1200);
    expect(r.contatos.chamadas.inserir).toBe(12);
    expect(r.contatos.linhas.every((c) => (c.custom_fields as { external_id: string }).external_id.startsWith("bling:") && c.source === "sincronizacao")).toBe(true);
  });

  it("E-8: 2 erros seguidos partindo do mesmo cursor salvo recomeçam a área do início", async () => {
    const falha: ResultadoPagina = { ok: false, motivo: "outro", erro: "HTTP 500 Não existem registros para a página [4]!" };
    const r = montarRodada({
      clientes: [pagina([{ external_id: "1", nome: "Ana" }], null), pagina([], 2), pagina([], 3), falha],
    });
    const conexao = { ...CONEXAO, liberacoes: { ver: ["clientes"] }, sync_estado: { area: "clientes", estado: 3 } };
    expect(MAX_ERROS_DO_CURSOR).toBe(2);
    // 1º erro partindo do cursor: guarda o cursor com a conta.
    const res1 = await rodadaDeSincronizacao(conexao, r.deps);
    expect(res1.situacao).toBe("erro");
    expect(r.gravacoes.at(-1)!.sync_estado).toEqual({ area: "clientes", estado: 3, erros: 1 });
    // 2º erro seguido do mesmo cursor: a mesma rodada recomeça a área e termina.
    const logs: string[] = [];
    const res2 = await rodadaDeSincronizacao({ ...conexao, sync_estado: r.gravacoes.at(-1)!.sync_estado }, { ...r.deps, log: (m) => logs.push(m) });
    expect(r.chamadas).toEqual([{ area: "clientes", estado: 3 }, { area: "clientes", estado: 3 }, { area: "clientes", estado: null }]);
    expect(res2.situacao).toBe("terminou");
    expect(res2.contagem.clientes?.criados).toBe(1);
    expect(r.gravacoes.at(-1)).toMatchObject({ sync_estado: {}, ultimo_erro: null });
    expect(logs.join("\n")).toMatch(/recomeça a área do início/);
    expect(logs.join("\n")).not.toMatch(/registros|HTTP/);
  });

  it("E-8: a página lida com sucesso zera a conta; erro no começo da área não conta", async () => {
    const r = montarRodada({ clientes: [{ ok: false, motivo: "outro", erro: "x" }, pagina([], 2), pagina([], 3), pagina([], 4)] });
    const conexao = { ...CONEXAO, liberacoes: { ver: ["clientes"] } };
    await rodadaDeSincronizacao({ ...conexao, sync_estado: { area: "clientes", estado: 1, erros: 1 } }, { ...r.deps, async esperar() { /* sem espera */ } });
    // Leu 1, 2 e 3 e parou em 4 (fim): a conta não aparece em nenhuma gravação.
    expect(r.gravacoes.every((g) => !g.sync_estado || !("erros" in g.sync_estado))).toBe(true);
    const r2 = montarRodada({ clientes: [{ ok: false, motivo: "outro", erro: "x" }] });
    await rodadaDeSincronizacao({ ...conexao, sync_estado: {} }, r2.deps);
    expect(r2.gravacoes.at(-1)!.sync_estado).toEqual({ area: "clientes", estado: null });
    // Conta inválida ou sem estado é ignorada na leitura.
    expect(lerCursor({ area: "clientes", estado: null, erros: 5 }, ["clientes"])).toEqual({ area: "clientes", estado: null });
    expect(lerCursor({ area: "clientes", estado: 2, erros: "2" }, ["clientes"])).toEqual({ area: "clientes", estado: 2 });
    expect(syncEstadoDoCursor({ area: "clientes", estado: null, erros: 1 })).toEqual({ area: "clientes", estado: null });
  });

  it("E-8: erro no meio da rodada (cursor gravado nesta rodada) conta 1 e para; não recomeça na mesma rodada", async () => {
    const r = montarRodada({ clientes: [pagina([], 1), { ok: false, motivo: "outro", erro: "x" }] });
    const res = await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: ["clientes"] } }, r.deps);
    expect(res.situacao).toBe("erro");
    expect(r.chamadas).toHaveLength(2);
    expect(r.gravacoes.at(-1)!.sync_estado).toEqual({ area: "clientes", estado: 1, erros: 1, lidas: 1 });
  });

  describe("D-9: teto de páginas por área", () => {
    /** Clientes que nunca acabam (sempre há próxima página); as outras áreas acabam como em montarRodada. */
    function semFim(paginas: Paginas = {}) {
      const r = montarRodada(paginas);
      const base = r.deps.lerPagina;
      r.deps.lerPagina = async (receita, area, estado) => {
        if (area !== "clientes") return base(receita, area, estado);
        r.chamadas.push({ area, estado });
        const n = typeof estado === "number" ? estado : 0;
        return pagina([], n + 1);
      };
      return r;
    }

    it("a área que chega a 2.000 páginas para ali; a rodada segue e o fim avisa em ultimo_erro", async () => {
      expect(MAX_PAGINAS_POR_AREA).toBe(2000);
      const r = semFim();
      const res = await rodadaDeSincronizacao({ ...CONEXAO, sync_estado: { area: "clientes", estado: 1995, lidas: 1995 } }, r.deps);
      expect(res.situacao).toBe("terminou");
      expect(r.chamadas.map((c) => c.area)).toEqual(["clientes", "clientes", "clientes", "clientes", "clientes", "produtos", "estoque"]);
      expect(r.gravacoes.find((g) => (g.sync_estado as { area?: string })?.area === "produtos")?.sync_estado)
        .toEqual({ area: "produtos", estado: null, cortadas: ["clientes"] });
      const fim = r.gravacoes.at(-1)!;
      expect(fim).toMatchObject({ sync_estado: {}, sincronizada_em: expect.any(String) });
      expect(fim.ultimo_erro).toBe(mensagemDoCorte(["clientes"], "Bling"));
      expect(fim.ultimo_erro).toBe("O Bling tem mais clientes do que a sincronização consegue trazer por enquanto. Trouxemos uma parte; o resto ainda não aparece no Flow CRM.");
    });

    it("o corte de uma rodada chega ao fim da passada, mesmo terminando em outra rodada", async () => {
      const r = semFim({ produtos: Array.from({ length: 12 }, (_, i) => pagina([], i < 11 ? i + 1 : null)) });
      const conexao = { ...CONEXAO, sync_estado: { area: "clientes", estado: 1999, lidas: 1999 } };
      const res1 = await rodadaDeSincronizacao(conexao, r.deps);
      expect(res1).toMatchObject({ situacao: "parou", motivo: "paginas" });
      const meio = r.gravacoes.at(-1)!;
      expect(meio.sync_estado).toEqual({ area: "produtos", estado: 9, lidas: 9, cortadas: ["clientes"] });
      expect(meio).not.toHaveProperty("ultimo_erro");
      const res2 = await rodadaDeSincronizacao({ ...conexao, sync_estado: meio.sync_estado }, r.deps);
      expect(res2.situacao).toBe("terminou");
      expect(r.gravacoes.at(-1)!.ultimo_erro).toBe(mensagemDoCorte(["clientes"], "Bling"));
    });

    it("sem corte, o fim limpa o ultimo_erro como sempre; recomeçar a área (E-8) zera a conta", async () => {
      const r = montarRodada({ clientes: [pagina([], 1), pagina([], null)] });
      // 2º erro seguido partindo do cursor salvo: recomeça do início com a conta zerada.
      const base = r.deps.lerPagina;
      let primeira = true;
      r.deps.lerPagina = async (receita, area, estado) => {
        if (area === "clientes" && primeira) { primeira = false; r.chamadas.push({ area, estado }); return { ok: false, motivo: "outro", erro: "x" }; }
        return base(receita, area, estado);
      };
      const res = await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: ["clientes"] }, sync_estado: { area: "clientes", estado: 7, erros: 1, lidas: 1500 } }, r.deps);
      expect(res.situacao).toBe("terminou");
      expect(r.gravacoes[0].sync_estado).toEqual({ area: "clientes", estado: 1, lidas: 1 });
      expect(r.gravacoes.at(-1)!.ultimo_erro).toBeNull();
    });

    it("lerCursor e syncEstadoDoCursor: conta e áreas cortadas só quando valem", () => {
      expect(lerCursor({ area: "clientes", estado: 3, lidas: 3 }, ["clientes"])).toEqual({ area: "clientes", estado: 3, lidas: 3 });
      expect(lerCursor({ area: "clientes", estado: null, lidas: 3 }, ["clientes"])).toEqual({ area: "clientes", estado: null });
      expect(lerCursor({ area: "clientes", estado: 3, lidas: -1 }, ["clientes"])).toEqual({ area: "clientes", estado: 3 });
      expect(lerCursor({ area: "clientes", estado: 3, lidas: 2.5 }, ["clientes"])).toEqual({ area: "clientes", estado: 3 });
      expect(lerCursor({ area: "clientes", estado: 3, lidas: 99_999 }, ["clientes"])).toEqual({ area: "clientes", estado: 3, lidas: MAX_PAGINAS_POR_AREA });
      expect(lerCursor({ area: "produtos", estado: null, cortadas: ["clientes", "pedidos", 1, "clientes"] }, ["clientes", "produtos"]))
        .toEqual({ area: "produtos", estado: null, cortadas: ["clientes"] });
      expect(syncEstadoDoCursor({ area: "clientes", estado: null, lidas: 4 })).toEqual({ area: "clientes", estado: null });
      expect(syncEstadoDoCursor({ area: "clientes", estado: { cursor: "ç".repeat(40_000) }, lidas: 4, cortadas: ["produtos"] }))
        .toEqual({ area: "clientes", estado: null, cortadas: ["produtos"] });
      expect(mensagemDoCorte(["produtos", "estoque"], null)).toBe("O seu sistema tem mais produtos do que a sincronização consegue trazer por enquanto. Trouxemos uma parte; o resto ainda não aparece no Flow CRM.");
      expect(mensagemDoCorte(["clientes", "produtos"], "Tiny")).toMatch(/^O Tiny tem mais clientes e produtos /);
    });
  });

  it("E-3: aviso de renovação não gravada vira o pedido para entrar de novo em ultimo_erro", async () => {
    const comAviso = { ...pagina([{ external_id: "1", nome: "Ana" }], null), aviso: "renovacao_nao_gravada" } as unknown as ResultadoPagina;
    const logs: string[] = [];
    const r = montarRodada({ clientes: [comAviso] });
    const res = await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: ["clientes"] } }, { ...r.deps, log: (m) => logs.push(m) });
    expect(res).toMatchObject({ situacao: "terminou", aviso: "renovacao_nao_gravada" });
    expect(r.gravacoes.at(-1)!.ultimo_erro).toBe(
      "Não deu para guardar a autorização nova do Bling. Entre com o Bling de novo em Configurações › Integrações.",
    );
    expect(logs.join("\n")).toContain("renovacao_nao_gravada");
    // Também quando a rodada termina em erro (o pedido para entrar de novo vale mais).
    const falhaComAviso = { ok: false, motivo: "chave_recusada", erro: "x", aviso: "renovacao_nao_gravada" } as unknown as ResultadoPagina;
    const r2 = montarRodada({ clientes: [falhaComAviso] });
    await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: ["clientes"] } }, r2.deps);
    expect(r2.gravacoes.at(-1)!.ultimo_erro).toBe(mensagemDaRenovacaoNaoGravada("Bling"));
    expect(mensagemDaRenovacaoNaoGravada(null)).toBe(
      "Não deu para guardar a autorização nova do seu sistema. Entre com o seu sistema de novo em Configurações › Integrações.",
    );
    // Sem aviso, nada muda.
    const r3 = montarRodada({ clientes: [pagina([], null)] });
    const res3 = await rodadaDeSincronizacao({ ...CONEXAO, liberacoes: { ver: ["clientes"] } }, r3.deps);
    expect(res3).not.toHaveProperty("aviso");
    expect(r3.gravacoes.at(-1)!.ultimo_erro).toBeNull();
  });
});
