import { describe, it, expect } from "vitest";
import jsonata from "jsonata";
import {
  type Avaliador, type Dependencias, type Envelope, type ExpressaoCompilada, type Receita,
  conferir, criarAvaliadorComCache, executarEntrega, lerPagina, preverEntrega, validarReceita,
} from "../../supabase/functions/_shared/receita";
import {
  SISTEMAS, eventosLiberados, ganhosDaReceita, mensagemParaOSuporte, receitaDaConexao, sistemaPorId, sistemaPorNome,
  type Sistema,
} from "./sistemas";
import { SISTEMAS as SISTEMAS_DENO, sistemaPorId as sistemaPorIdDeno } from "../../supabase/functions/_shared/sistemas/index.ts";
import * as sistemasDeno from "../../supabase/functions/_shared/sistemas/index.ts";
import { montarCatalogo, problemasDoSistema, SERVICO_MARCADOR } from "../../supabase/functions/_shared/sistemas/catalogo.ts";
import bling from "../../supabase/functions/_shared/sistemas/bling.json";
import omie from "../../supabase/functions/_shared/sistemas/omie.json";
import tiny from "../../supabase/functions/_shared/sistemas/tiny.json";

// O mesmo avaliador da produção (compila uma vez, funções auxiliares registradas).
const avaliar: Avaliador = criarAvaliadorComCache((texto) => jsonata(texto) as unknown as ExpressaoCompilada);
const compilar = (texto: string) => jsonata(texto);

const AGORA = new Date("2026-11-06T15:00:00.000Z");
const SEGREDOS: Record<string, string> = {
  tiny: JSON.stringify({ token: "tok-tiny-abcdef123456" }),
  omie: JSON.stringify({ app_key: "1234567890123", app_secret: "segredo-omie-abc123" }),
  bling: JSON.stringify({ client_id: "cid-bling", client_secret: "csec-bling", refresh_token: "rtok-bling-123", access_token: "atok-bling-123456", expira_em: "2027-01-01T00:00:00.000Z" }),
};

type Resposta = { status?: number; corpo: unknown };
type Chamada = { url: string; metodo: string; headers: Record<string, string>; corpo: string | null };

/** Dependências falsas: cada chamada pega a próxima resposta (ou a da função). */
function depsFalsas(id: string, respostas: Resposta[] | ((c: Chamada) => Resposta)) {
  const chamadas: Chamada[] = [];
  const fila = Array.isArray(respostas) ? [...respostas] : null;
  const deps: Dependencias = {
    fetch: async (url, init) => {
      const c: Chamada = { url, metodo: String(init.method), headers: Object.fromEntries(new Headers(init.headers).entries()), corpo: typeof init.body === "string" ? init.body : null };
      chamadas.push(c);
      const r = fila ? fila.shift() : (respostas as (c: Chamada) => Resposta)(c);
      if (!r) throw new Error(`chamada a mais: ${url}`);
      return new Response(typeof r.corpo === "string" ? r.corpo : JSON.stringify(r.corpo), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
    },
    avaliar,
    lerSegredo: async () => SEGREDOS[id],
    agora: () => AGORA,
    esperar: async () => {},
  };
  return { deps, chamadas };
}

const receitaDe = (id: string): Receita => sistemaPorId(id)!.receita!;

function envelope(evento: string, data: Record<string, unknown>): Envelope {
  return { id: "evt-1", event: evento, org_id: "org-1", occurred_at: "2026-11-06T15:00:00.000Z", source: "flowcrm", data };
}

/** Corpo enviado: JSON ou o campo JSON de um formulário do Tiny. */
function corpoEnviado(c: Chamada, campoForm?: string): Record<string, unknown> {
  if (campoForm) return JSON.parse(new URLSearchParams(c.corpo!).get(campoForm)!);
  return JSON.parse(c.corpo!);
}

// Os mesmos domínios oficiais do brief; tudo em https.
const DOMINIOS_OFICIAIS: Record<string, string[]> = {
  bling: ["developer.bling.com.br", "ajuda.bling.com.br", "blog.bling.com.br", "www.bling.com.br"],
  omie: ["ajuda.omie.com.br", "developer.omie.com.br", "app.omie.com.br", "www.omie.com.br"],
  tiny: ["api-docs.erp.olist.com", "tiny.com.br"],
};

const TERMO_TECNICO = /\b(API|token|endpoint|OAuth|JSON|webhook|payload|request|POST|GET)\b/i;
const semAspas = (t: string) => t.replace(/"[^"]*"/g, "");

// Contatos de borda: e-mail e WhatsApp nulos, vazios ou ausentes; nome com acento; nome vazio.
const CONTATOS_DE_BORDA: Array<[string, Record<string, unknown>]> = [
  ["completo", { id: "c1", name: "Maria Aparecida dos Santos Oliveira", email: "Maria@Exemplo.com ", whatsapp: "5511999998888" }],
  ["e-mail e WhatsApp nulos", { id: "c2", name: "João Conceição", email: null, whatsapp: null }],
  ["e-mail e WhatsApp vazios", { id: "c3", name: "Ana", email: "", whatsapp: "" }],
  ["sem e-mail nem WhatsApp", { id: "c4", name: "Zé" }],
  ["WhatsApp curto", { id: "c5", name: "Bia", whatsapp: "123" }],
  ["sem nome", { id: "c6", name: null, email: "x@y.com", whatsapp: "11988887777" }],
  ["nome vazio", { id: "c7", name: "  ", whatsapp: "5511988887777" }],
];

/** Uma resposta "não achei" para cada busca e "criado" para cada cadastro. */
function respostaNeutra(id: string) {
  return (c: Chamada): Resposta => {
    if (id === "tiny") {
      if (c.url.includes("contatos.pesquisa")) return { corpo: { retorno: { status_processamento: 2, status: "Erro", codigo_erro: 20, erros: [{ erro: "A Consulta não retornou registros" }] } } };
      return { corpo: { retorno: { status: "OK", registros: [{ registro: { sequencia: "1", status: "OK", id: 9001 } }] } } };
    }
    if (id === "omie") return { corpo: { codigo_cliente_omie: 555, codigo_status: "0", descricao_status: "Cliente cadastrado com sucesso!" } };
    return c.metodo === "GET" ? { corpo: { data: [] } } : { status: 201, corpo: { data: { id: 777 } } };
  };
}

// ---------------------------------------------------------------------------

describe("catálogo de sistemas", () => {
  it("tem Bling, Omie e Tiny, na mesma ordem e montados pela mesma função no front e no Deno", () => {
    expect(SISTEMAS.map((s) => s.id)).toEqual(["bling", "omie", "tiny"]);
    expect(SISTEMAS_DENO.map((s) => s.id)).toEqual(["bling", "omie", "tiny"]);
    expect(sistemaPorIdDeno("omie")?.nome).toBe("Omie");
    expect(sistemaPorId("sap")).toBeNull();
    expect(sistemaPorId(null)).toBeNull();
  });

  it("D16: a conferência do catálogo recusa um JSON fora do tipo", () => {
    expect(problemasDoSistema("bling", bling)).toEqual([]);
    expect(() => montarCatalogo({ bling, omie, tiny })).not.toThrow();
    expect(() => montarCatalogo({ bling, omie: { ...omie, nao_libera: undefined }, tiny })).toThrow(/omie\.nao_libera/);
    expect(() => montarCatalogo({ bling: { ...bling, id: "x" }, omie, tiny })).toThrow(/bling: id/);
    expect(() => montarCatalogo({ bling, omie, tiny: { ...tiny, suporte: { como: "x", link: "http://a.com" } } })).toThrow(/tiny\.suporte/);
    expect(() => montarCatalogo({ bling: { ...bling, oauth: { ...bling.oauth, authorize_url: null } }, omie, tiny })).toThrow(/bling\.oauth/);
  });

  it("conexão universal: o modo autorização exige o aplicativo próprio e o OAuth em https, com parâmetros só da lista fechada", () => {
    const semApp: Record<string, unknown> = { ...bling };
    delete semApp.aplicativo;
    expect(problemasDoSistema("bling", semApp).join(" ")).toMatch(/bling\.aplicativo/);
    expect(problemasDoSistema("bling", { ...bling, aplicativo: { ...bling.aplicativo, passos: [] } }).join(" ")).toMatch(/bling\.aplicativo/);
    expect(problemasDoSistema("bling", { ...bling, aplicativo: { passos: bling.aplicativo.passos } }).join(" ")).toMatch(/bling\.aplicativo/);
    expect(problemasDoSistema("bling", { ...bling, oauth: { ...bling.oauth, token_url: "http://api.bling.com.br/Api/v3/oauth/token" } }).join(" ")).toMatch(/bling\.oauth/);
    const semOauth: Record<string, unknown> = { ...bling };
    delete semOauth.oauth;
    expect(problemasDoSistema("bling", semOauth).join(" ")).toMatch(/bling\.oauth/);
    for (const parametros of [{ state: "x" }, { client_id: "x" }, { redirect_uri: "https://evil.com" }, { response_type: "token" }, { access_type: "online" }, { prompt: "none" }, "x"]) {
      expect(problemasDoSistema("bling", { ...bling, oauth: { ...bling.oauth, parametros } }).join(" "), JSON.stringify(parametros)).toMatch(/bling\.oauth\.parametros/);
    }
    expect(problemasDoSistema("bling", { ...bling, oauth: { ...bling.oauth, parametros: { access_type: "offline", prompt: "consent" }, escopos: "contatos produtos" } })).toEqual([]);
    expect(problemasDoSistema("bling", { ...bling, oauth: { ...bling.oauth, escopos: ["a"] } }).join(" ")).toMatch(/bling\.oauth\.escopos/);
    expect(problemasDoSistema("bling", { ...bling, oauth: { ...bling.oauth, credenciais_em: "query" } }).join(" ")).toMatch(/credenciais_em/);
    expect(problemasDoSistema("bling", { ...bling, chave: { ...bling.chave, plano: " " } }).join(" ")).toMatch(/bling\.chave\.plano/);
    expect(problemasDoSistema("tiny", { ...tiny, chave: { ...tiny.chave, campos: [{ ...tiny.chave.campos[0], onde_achar: "" }] } }).join(" ")).toMatch(/tiny\.chave\.campos/);
  });

  it.each(SISTEMAS.map((s) => [s.id, s] as [string, Sistema]))("%s: campos do contrato, fontes oficiais em https e sem conta real", (_id, s) => {
    expect(s.conferido_com_conta_real).toBe(false);
    expect(s.inicial).toBe(s.nome[0]);
    expect(s.tipo).toBe("erp");
    expect(s.manual.urls.length).toBeGreaterThan(0);
    expect(s.chave.passos.length).toBeGreaterThanOrEqual(3);
    expect(s.pendencias.length).toBeGreaterThan(0);
    expect(s.fontes.length).toBeGreaterThanOrEqual(3);
    for (const f of [...s.fontes.map((x) => x.url), ...s.manual.urls, s.suporte.link].filter(Boolean) as string[]) {
      const u = new URL(f);
      expect(u.protocol, f).toBe("https:");
      expect(DOMINIOS_OFICIAIS[s.id], `${s.id}: ${f}`).toContain(u.host);
    }
    // D13: nada de arquivo com hash de build (muda a cada publicação do site).
    expect(JSON.stringify(s)).not.toMatch(/openapi-[A-Za-z0-9_]+\.json/);
  });

  it("C11: manual.resumo é interno (técnico) e marcado assim", () => {
    for (const s of SISTEMAS) expect(s.manual.resumo, s.id).toMatch(/^Interno \(IA e equipe, nunca na tela\)\./);
  });

  it("textos que o dono lê: frases curtas, sem travessão, termo técnico só entre aspas", () => {
    for (const s of SISTEMAS) {
      const textos = [
        ...s.chave.passos, s.suporte.como,
        ...s.nao_libera.flatMap((n) => [n.titulo, n.motivo, n.o_que_fazer]),
        ...(s.chave.plano ? [s.chave.plano] : []),
        ...(s.chave.campos ?? []).flatMap((c) => (c.onde_achar ? [c.onde_achar] : [])),
        ...(s.aplicativo ? [s.aplicativo.onde_criar, ...s.aplicativo.passos] : []),
      ];
      // O rótulo do campo é o nome exato que o sistema mostra ("App Key"); a conversa o põe entre aspas.
      for (const c of s.chave.campos ?? []) expect(s.chave.passos.some((p) => p.includes(`"${c.rotulo}"`)), `${s.id}: ${c.rotulo}`).toBe(true);
      for (const t of textos) {
        expect(t, `${s.id}: ${t}`).not.toMatch(/[—–]/);
        expect(semAspas(t), `${s.id}: ${t}`).not.toMatch(TERMO_TECNICO);
      }
      for (const p of [...s.chave.passos, ...(s.aplicativo?.passos ?? [])]) expect(p.length, `${s.id}: ${p}`).toBeLessThanOrEqual(90);
      expect(s.chave.passos.some((p) => /"[^"]+"/.test(p))).toBe(true);
      // O suporte é "onde mandar" (a conversa diz "Onde mandar: …"): frase curta, com ponto.
      expect(s.suporte.como, s.id).toMatch(/^[A-ZÀ-Ú].{5,100}\.$/);
    }
    const ganhos = SISTEMAS.flatMap((s) => {
      const g = ganhosDaReceita(s.receita, s.nome);
      return [...g.ver.flatMap((v) => [v.titulo, v.dados, v.exemplo]), ...g.fazer.flatMap((f) => [f.titulo, f.exemplo ?? ""])];
    });
    for (const t of ganhos) expect(semAspas(t), t).not.toMatch(TERMO_TECNICO);
  });

  it("C12: o suporte do Tiny vai sem link (o endereço não foi confirmado) e explica quem é a Olist", () => {
    const t = sistemaPorId("tiny")!;
    expect(t.suporte.link).toBeUndefined();
    expect(t.suporte.como).toMatch(/Olist, a empresa do Tiny/);
    expect(t.pendencias.join(" ")).toMatch(/Suporte: o endereço/);
  });

  it("C10: nao_libera diz por que Bling e Omie não lançam a venda e quem não traz estoque", () => {
    const titulos = (id: string) => sistemaPorId(id)!.nao_libera.map((n) => n.titulo);
    expect(titulos("bling")).toContain("Lançar a venda");
    expect(sistemaPorId("bling")!.nao_libera[0].motivo).toMatch(/parcelas/);
    expect(titulos("omie")).toContain("Lançar a venda");
    expect(sistemaPorId("omie")!.nao_libera[0].motivo).toMatch(/código do produto.*categoria.*conta corrente/);
    for (const s of SISTEMAS) {
      const temEstoque = !!s.receita?.leituras?.estoque || "estoque" in (s.receita?.leituras?.produtos?.mapear ?? {});
      expect(titulos(s.id).includes("Estoque"), s.id).toBe(!temEstoque);
      // Quem não lança a venda (sem passos em deal.won) explica no nao_libera.
      const lanca = (s.receita?.eventos?.["deal.won"]?.length ?? 0) > 0;
      expect(titulos(s.id).includes("Lançar a venda"), s.id).toBe(!lanca);
      // Quem não cadastra cliente novo (sem passos em contact.created) também explica.
      const cadastra = (s.receita?.eventos?.["contact.created"]?.length ?? 0) > 0;
      expect(titulos(s.id).includes(`Cadastrar no ${s.nome} os clientes novos`), s.id).toBe(!cadastra);
    }
  });

  it("E-9: \"Cadastrar no Omie\" sai da receita ativa, fica no rascunho e entra no nao_libera com o texto da decisão", () => {
    const o = sistemaPorId("omie")!;
    expect(o.receita!.eventos["contact.created"]).toBeUndefined();
    expect(Object.keys(o.receita!.eventos)).toEqual([]);
    expect(o.rascunho_receita!.aviso).toMatch(/NÃO CONFERIDO/);
    expect(o.rascunho_receita!.receita.eventos["contact.created"].map((p) => p.id)).toEqual(["incluir_cliente"]);
    const n = o.nao_libera.find((x) => x.titulo === "Cadastrar no Omie os clientes novos")!;
    expect(`${n.titulo}: ${n.motivo[0].toLowerCase()}${n.motivo.slice(1)}`).toBe(
      "Cadastrar no Omie os clientes novos: ainda estamos conferindo como o Omie acha um cliente que já existe, para não duplicar.",
    );
    expect(o.pendencias.join(" ")).toMatch(/Cadastrar no Omie/);
  });

  it("modo chave tem os campos do cofre e onde achar cada um; modo autorização tem o aplicativo próprio e o OAuth, sem segredo do projeto", () => {
    for (const s of SISTEMAS) {
      if (s.chave.modo === "chave") {
        expect(s.chave.campos?.length).toBeGreaterThan(0);
        for (const c of s.chave.campos ?? []) expect(c.onde_achar, `${s.id}.${c.nome}`).toMatch(/^[A-ZÀ-Ú].{5,120}\.$/);
        expect(s.oauth).toBeUndefined();
        expect(s.aplicativo).toBeUndefined();
      } else {
        expect(s.chave.campos).toBeUndefined();
        expect(s.aplicativo!.passos.length, s.id).toBeGreaterThanOrEqual(5);
        expect(s.aplicativo!.passos.length, s.id).toBeLessThanOrEqual(8);
        // Só o que o cartão precisa: nada que aponte para um segredo do projeto.
        expect(Object.keys(s.oauth!).sort(), s.id).toEqual(["authorize_url", "credenciais_em", "headers_api", "headers_token", "token_url"]);
      }
    }
  });

  it("conexão universal: o Bling é aplicativo próprio, com o link de volta e o Client Id nos passos", () => {
    const b = sistemaPorId("bling")!;
    expect(b.chave.modo).toBe("autorizacao");
    const passos = b.aplicativo!.passos.join(" ");
    expect(b.aplicativo!.onde_criar).toMatch(/"Central de Extensões".*"Área do Integrador"/);
    expect(passos).toMatch(/"Criar aplicativo"/);
    expect(passos).toMatch(/privado/);
    expect(passos).toMatch(/"Link de redirecionamento".*link de volta/);
    expect(passos).toMatch(/contatos, produtos e estoque/);
    expect(passos).toMatch(/"Client Id".*"Client Secret"/);
    expect(b.chave.passos.join(" ")).toMatch(/"Client Id".*"Client Secret"/);
    expect(b.chave.passos.join(" ")).toMatch(/"Entrar com o Bling"/);
    // O plano do Bling não foi confirmado: só pede para conferir.
    expect(b.chave.plano).toMatch(/^Confira se o seu plano do Bling/);
  });

  it("conexão universal: o plano do Omie e o do Tiny avisam antes de pedir a chave", () => {
    expect(sistemaPorId("omie")!.chave.plano).toMatch(/R\$ 49,90 por mês, por aplicativo/);
    expect(sistemaPorId("omie")!.chave.plano).toMatch(/14\/09\/2026/);
    expect(sistemaPorId("tiny")!.chave.plano).toMatch(/plano Começar do Tiny não tem/);
  });

  it("conexão universal: nenhum cartão aponta para segredo do projeto, e o catálogo não entrega credencial do ambiente", () => {
    for (const json of [bling, omie, tiny]) expect(JSON.stringify(json)).not.toMatch(/[A-Z]+_CLIENT_(ID|SECRET)/);
    expect("credenciaisDoProjeto" in sistemasDeno).toBe(false);
    expect("credenciaisDoProjetoNoCatalogo" in sistemasDeno).toBe(false);
  });

  it("D12: o OAuth do Bling é o mesmo no catálogo e na receita (a function e o executor leem lugares diferentes)", () => {
    const b = sistemaPorId("bling")!;
    const auth = b.receita!.auth as Record<string, unknown>;
    expect(auth.tipo).toBe("oauth2_refresh");
    for (const k of ["token_url", "credenciais_em", "headers_token", "headers_api"] as const) expect(auth[k], k).toEqual(b.oauth![k]);
    const rascunho = b.rascunho_receita!.receita.auth as Record<string, unknown>;
    for (const k of ["token_url", "credenciais_em", "headers_token", "headers_api"] as const) expect(rascunho[k], k).toEqual(b.oauth![k]);
    expect(b.oauth!.authorize_url).toBe("https://www.bling.com.br/Api/v3/oauth/authorize");
    expect(b.oauth!.token_url).toBe("https://api.bling.com.br/Api/v3/oauth/token");
    expect(b.oauth!.headers_api).toEqual({ "enable-jwt": "1" });
    // O Accept do exemplo oficial fica no cartão (não no código da troca).
    expect(b.oauth!.headers_token).toEqual({ "enable-jwt": "1", Accept: "1.0" });
  });

  it("C13: as pendências do Bling trazem a validade da doc oficial e o que falta", () => {
    const p = sistemaPorId("bling")!.pendencias.join(" ");
    expect(p).toMatch(/6 horas/);
    expect(p).toMatch(/30 dias/);
    expect(p).toMatch(/30 segundos/);
    expect(p).toMatch(/filtroSaldoEstoque/);
    expect(p).toMatch(/Lançar a venda/);
    expect(p).not.toMatch(/não achadas na documentação oficial/);
    const fontes = sistemaPorId("bling")!.fontes.map((f) => f.url);
    for (const pagina of ["referencia", "aplicativos", "migracao-jwt", "limites"]) expect(fontes).toContain(`https://developer.bling.com.br/${pagina}`);
  });
});

// ---------------------------------------------------------------------------

describe("receitas do catálogo", () => {
  const todas = (): Array<[string, Receita]> => SISTEMAS.flatMap((s) => [
    ...(s.receita ? [[s.id, s.receita] as [string, Receita]] : []),
    ...(s.rascunho_receita ? [[`${s.id} (rascunho)`, s.rascunho_receita.receita] as [string, Receita]] : []),
  ]);

  it("as três têm receita (a do Bling também)", () => {
    for (const s of SISTEMAS) expect(s.receita, s.id).not.toBeNull();
  });

  it.each(todas())("T1 %s: passa no validarReceita de verdade, com as expressões compiladas", (_id, receita) => {
    const r = validarReceita(receita, { compilar });
    expect(r.ok, JSON.stringify((r as { erros?: string[] }).erros)).toBe(true);
  });

  it.each(todas())("D11 %s: o serviço do cofre é o marcador", (_id, receita) => {
    expect((receita.auth as { segredo: string }).segredo).toBe(SERVICO_MARCADOR);
  });

  it("auth \"corpo\" usa os campos que o dono cola", () => {
    for (const s of SISTEMAS) {
      if (s.receita?.auth.tipo !== "corpo") continue;
      expect(Object.values(s.receita.auth.campos).sort()).toEqual(s.chave.campos!.map((c) => c.nome).sort());
    }
  });

  it("Bling: 3 chamadas por segundo (página limites)", () => {
    expect(receitaDe("bling").limites?.por_segundo).toBe(3);
  });

  it("D11: receitaDaConexao troca o serviço, só aceita conexao_<8 hex> e não mexe no catálogo", () => {
    for (const s of SISTEMAS) {
      const r = receitaDaConexao(s, "conexao_ab12cd34")!;
      expect((r.auth as { segredo: string }).segredo).toBe("conexao_ab12cd34");
      expect((s.receita!.auth as { segredo: string }).segredo).toBe(SERVICO_MARCADOR);
    }
    for (const ruim of ["tiny", "omie", "bling", "conexao_x1", "conexao_AB12CD34", "conexao_ab12cd345", " conexao_ab12cd34", ""]) {
      expect(() => receitaDaConexao(sistemaPorId("tiny")!, ruim), ruim).toThrow(/Serviço do cofre inválido/);
    }
  });

  it.each(todas())("%s: a prévia de cada evento monta todos os passos, com o teste e com os contatos de borda", async (_id, receita) => {
    for (const evento of Object.keys(receita.eventos)) {
      const datas = [receita.teste!.data, ...CONTATOS_DE_BORDA.map(([, contact]) => ({ ...receita.teste!.data, contact }))];
      for (const data of datas) {
        const previa = await preverEntrega(receita, envelope(evento, data), { avaliar });
        expect(previa.ok, JSON.stringify(data)).toBe(true);
        if (previa.ok) for (const p of previa.passos) expect(p.observacao ?? "", `${evento}.${p.id} ${JSON.stringify(data)}`).not.toMatch(/Erro|erro/);
      }
    }
  });
});

// ---------------------------------------------------------------------------

describe("B3: a sincronização nunca volta como cadastro no sistema do dono", () => {
  const GUARDA = "$not($exists(evento.data.contact.custom_fields.external_id))";
  const comCadastro = SISTEMAS.filter((s) => s.receita?.eventos["contact.created"]).map((s) => s.id);

  it("Bling e Tiny cadastram cliente novo (o Omie só no rascunho, E-9), e todo passo do contact.created tem a guarda, também no rascunho", () => {
    expect(comCadastro).toEqual(["bling", "tiny"]);
    const receitas: Array<[string, Receita]> = [
      ...comCadastro.map((id) => [id, receitaDe(id)] as [string, Receita]),
      ["omie (rascunho)", sistemaPorId("omie")!.rascunho_receita!.receita],
    ];
    for (const [id, receita] of receitas) {
      for (const p of receita.eventos["contact.created"]) {
        expect(p.quando, `${id}.${p.id}`).toContain(GUARDA);
        expect(p.quando, `${id}.${p.id}`).toContain("$not(evento.data.contact.source = 'sincronizacao')");
      }
    }
  });

  it.each(comCadastro)("%s: contato que veio da sincronização não gera nenhuma chamada", async (id) => {
    const contatos = [
      { id: "c1", name: "Maria", email: "maria@exemplo.com", whatsapp: "5511999998888", source: "sincronizacao", custom_fields: { external_id: `${id}:123` } },
      { id: "c2", name: "Maria", email: "maria@exemplo.com", whatsapp: "5511999998888", custom_fields: { external_id: `${id}:123` } },
      { id: "c3", name: "Maria", email: "maria@exemplo.com", whatsapp: "5511999998888", source: "sincronizacao" },
      { id: "c4", name: "Maria", custom_fields: { external_id: null } },
    ];
    for (const contact of contatos) {
      const { deps, chamadas } = depsFalsas(id, respostaNeutra(id));
      const r = await executarEntrega(receitaDe(id), envelope("contact.created", { contact }), deps);
      expect(r.ok, JSON.stringify(r)).toBe(true);
      expect(chamadas, JSON.stringify(contact)).toHaveLength(0);
      expect(r.trace.every((t) => t.pulado)).toBe(true);
    }
  });

  it.each(comCadastro)("%s: contato do WhatsApp (sem external_id) é cadastrado, com os campos de borda", async (id) => {
    for (const [nome, contact] of CONTATOS_DE_BORDA) {
      const { deps, chamadas } = depsFalsas(id, respostaNeutra(id));
      const r = await executarEntrega(receitaDe(id), envelope("contact.created", { contact: { ...contact, source: "whatsapp", custom_fields: {} } }), deps);
      expect(r.ok, `${nome}: ${r.erro}`).toBe(true);
      const cadastro = chamadas.at(-1)!;
      expect(cadastro.metodo).toBe("POST");
      // Nada vai como null nem vazio para o sistema do dono.
      const enviado = id === "tiny" ? corpoEnviado(cadastro, "contato") : corpoEnviado(cadastro);
      expect(JSON.stringify(enviado), nome).not.toMatch(/:null|:""/);
    }
  });
});

// ---------------------------------------------------------------------------

describe("Tiny: leituras contra respostas no formato da documentação", () => {
  const receita = receitaDe("tiny");
  const contatos = (lista: unknown[], pagina: unknown = "1", paginas: unknown = "3") =>
    ({ retorno: { status_processamento: 3, status: "OK", pagina, numero_paginas: paginas, contatos: lista } });

  it("C8: lê só os contatos ativos e manda o token no corpo, nunca no trace", async () => {
    const { deps, chamadas } = depsFalsas("tiny", [{ corpo: contatos([], "1", "1") }]);
    const r = await lerPagina(receita, "clientes", null, deps);
    expect(r.ok).toBe(true);
    const corpo = new URLSearchParams(chamadas[0].corpo!);
    expect(corpo.get("situacao")).toBe("Ativo");
    expect(corpo.get("pesquisa")).toBe("");
    expect(corpo.get("pagina")).toBe("1");
    expect(corpo.get("token")).toBe("tok-tiny-abcdef123456");
    expect(JSON.stringify(r)).not.toContain("tok-tiny-abcdef123456");
  });

  it("lista de um contato só continua lista; nome com acento, número em texto e data viram o certo", async () => {
    const { deps } = depsFalsas("tiny", [{ corpo: contatos([{ contato: {
      id: 46829062, codigo: "123", nome: "  Conceição Souza ", tipo_pessoa: "F", cpf_cnpj: "123.456.789-01",
      cidade: "São José", uf: "SC", email: "maria@exemplo.com", fone: "(51) 99999-8888", situacao: "A", data_criacao: "05/11/2026 14:30:00",
    } }], "1", "1") }]);
    const r = await lerPagina(receita, "clientes", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.itens).toEqual([{
      external_id: "46829062", nome: "Conceição Souza", email: "maria@exemplo.com", telefone: "5551999998888",
      documento: "12345678901", cidade: "São José", criado_em: "2026-11-05T14:30:00-03:00",
    }]);
    expect(r.proximo).toBeNull();
  });

  it("D4/D5: null, vazio, campo ausente e dois telefones no mesmo campo não derrubam a página", async () => {
    const { deps } = depsFalsas("tiny", [{ corpo: contatos([
      { contato: { id: "1", nome: "A", email: null, fone: "(11) 3333-4444 / (11) 99999-8888", data_criacao: null, cidade: "" } },
      { contato: { id: "2", nome: "B", email: "", fone: "3333-4444", data_criacao: "" } },
      { contato: { id: "3" } },
      { contato: { id: null, nome: "Sem id" } },
      { contato: { id: "", nome: "Id vazio" } },
    ], "1", "1") }]);
    const r = await lerPagina(receita, "clientes", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.itens.map((i) => i.external_id)).toEqual(["1", "2", "3"]);
    expect(r.itens[0]).toMatchObject({ telefone: null, email: null, criado_em: null, cidade: null });
    expect(r.itens[1]).toMatchObject({ telefone: null, email: null, criado_em: null });
    expect(r.trace.descartados).toBe(2);
  });

  it("B1: chave errada (código 2) é chave recusada, nunca lista vazia", async () => {
    const { deps } = depsFalsas("tiny", [{ corpo: { retorno: { status_processamento: 3, status: "Erro", codigo_erro: 2, erros: [{ erro: "token invalido" }] } } }]);
    const r = await lerPagina(receita, "clientes", null, deps);
    expect(r).toMatchObject({ ok: false, motivo: "chave_recusada" });
  });

  it("B1: código desconhecido, em texto ou número, é falha \"outro\"; resposta sem retorno também", async () => {
    for (const corpo of [
      { retorno: { status: "Erro", codigo_erro: "6", erros: [{ erro: "API Bloqueada" }] } },
      { retorno: { status: "Erro", codigo_erro: 99 } },
      { retorno: { status: "Erro" } },
      { outra: "coisa" },
      [],
    ]) {
      const { deps } = depsFalsas("tiny", [{ corpo }]);
      const r = await lerPagina(receita, "produtos", null, deps);
      expect(r, JSON.stringify(corpo)).toMatchObject({ ok: false, motivo: "outro" });
    }
  });

  it("consulta sem registros (código 20) é lista vazia e encerra", async () => {
    const { deps } = depsFalsas("tiny", [{ corpo: { retorno: { status_processamento: 2, status: "Erro", codigo_erro: "20", erros: [{ erro: "A Consulta não retornou registros" }] } } }]);
    const r = await lerPagina(receita, "clientes", null, deps);
    expect(r).toMatchObject({ ok: true, itens: [], proximo: null });
  });

  it("D6: última página pelo numero_paginas, em texto, vazio ou ausente, sem erro e sem laço", async () => {
    const cheia = Array.from({ length: 100 }, (_, i) => ({ contato: { id: String(i + 1), nome: `C${i}` } }));
    for (const [pagina, paginas, temProxima] of [["1", "3", true], ["3", "3", false], [2, 2, false], ["1", "", true], ["1", undefined, true]] as const) {
      const { deps } = depsFalsas("tiny", [{ corpo: contatos(cheia, pagina, paginas) }]);
      const r = await lerPagina(receita, "clientes", { pagina: Number(pagina), offset: 0, cursor: null }, deps);
      if (r.ok !== true) throw new Error(`${pagina}/${paginas}: ${JSON.stringify(r)}`);
      expect(r.proximo !== null, `${pagina}/${paginas}`).toBe(temProxima);
    }
  });

  it("conferência: o total sai exato com uma chamada à última página (paginas)", async () => {
    const pagina = (n: number, qtd: number) => contatos(Array.from({ length: qtd }, (_, i) => ({ contato: { id: `${n}-${i}`, nome: `C${i}`, data_criacao: "05/11/2026" } })), String(n), "13");
    const { deps, chamadas } = depsFalsas("tiny", [{ corpo: pagina(1, 100) }, { corpo: pagina(13, 7) }]);
    const r = await conferir(receita, ["clientes"], deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.areas.clientes?.total).toBe(1207);
    expect(chamadas).toHaveLength(2);
    expect(new URLSearchParams(chamadas[1].corpo!).get("pagina")).toBe("13");
  });

  it("D7: produto excluído e produto pai de variações ficam de fora; preço vazio vira null sem derrubar", async () => {
    const { deps } = depsFalsas("tiny", [{ corpo: { retorno: { status: "OK", pagina: 1, numero_paginas: 1, produtos: [
      { produto: { id: "1", nome: "Ração 15 kg", preco: "189.90", situacao: "A" } },
      { produto: { id: "2", nome: "Coleira", preco: "35.00", situacao: "I" } },
      { produto: { id: "3", nome: "Apagado", preco: "1.00", situacao: "E" } },
      { produto: { id: "4", nome: "Camiseta", preco: "0.00", situacao: "A", tipoVariacao: "P" } },
      { produto: { id: "5", nome: "Camiseta Azul", preco: "49.90", situacao: "A", tipoVariacao: "V" } },
      { produto: { id: "6", nome: "Sem preço", preco: "", situacao: "A" } },
    ] } } }]);
    const r = await lerPagina(receita, "produtos", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.itens).toEqual([
      { external_id: "1", nome: "Ração 15 kg", preco: 189.9, ativo: true },
      { external_id: "2", nome: "Coleira", preco: 35, ativo: false },
      { external_id: "5", nome: "Camiseta Azul", preco: 49.9, ativo: true },
      { external_id: "6", nome: "Sem preço", preco: null, ativo: true },
    ]);
  });
});

describe("Tiny: venda e cliente novo", () => {
  const receita = receitaDe("tiny");
  const negocio = (deal: Record<string, unknown>, contact: Record<string, unknown>) => ({ deal: { id: "d-1", title: "Venda de ração", value: 1200.5, ...deal }, contact });

  it("C5/C6/D9: nome do cliente em 30, atualizar_cliente N, valor em texto vira número, sem null", async () => {
    const { deps, chamadas } = depsFalsas("tiny", [{ corpo: { retorno: { status: "OK", registros: [{ registro: { status: "OK", id: 9001, numero: 77 } }] } } }]);
    const r = await executarEntrega(receita, envelope("deal.won", negocio({ value: "1200.5" }, { id: "c1", name: "Maria Aparecida dos Santos Oliveira", email: null, whatsapp: "(11) 99999-8888" })), deps);
    expect(r.ok, r.erro ?? "").toBe(true);
    const corpo = new URLSearchParams(chamadas[0].corpo!);
    const pedido = (JSON.parse(corpo.get("pedido")!) as { pedido: { cliente: { nome: string }; itens: Array<{ item: unknown }>; numero_pedido_ecommerce: string; data_pedido: string; obs: string } }).pedido;
    expect(pedido.cliente).toEqual({ nome: "Maria Aparecida dos Santos Oli", fone: "5511999998888", atualizar_cliente: "N" });
    expect(pedido.cliente.nome).toHaveLength(30);
    expect(pedido.itens[0].item).toEqual({ descricao: "Venda de ração", unidade: "UN", quantidade: 1, valor_unitario: 1200.5 });
    expect(pedido.numero_pedido_ecommerce).toBe("flowcrm-d-1");
    expect(pedido.data_pedido).toBe("06/11/2026");
    expect(pedido.obs.length).toBeLessThanOrEqual(100);
  });

  it("D9: negócio sem valor (0, null, vazio ou texto) não lança venda", async () => {
    for (const value of [0, null, "", "abc", undefined, -5]) {
      const { deps, chamadas } = depsFalsas("tiny", []);
      const r = await executarEntrega(receita, envelope("deal.won", negocio({ value }, { id: "c1", name: "Ana" })), deps);
      expect(r.ok).toBe(true);
      expect(chamadas, String(value)).toHaveLength(0);
    }
  });

  it("C7: só o pedido repetido vira sucesso; outro \"já existe\" é recusa", async () => {
    const captura = receita.eventos["deal.won"][0].captura!.pedido_id.slice(1);
    const evento = { data: { deal: { id: "d-1" } } };
    const erro = (msg: string) => ({ retorno: { status: "Erro", registros: [{ registro: { status: "Erro", codigo_erro: 30, erros: [{ erro: msg }] } }] } });
    expect((await avaliar(captura, { evento, resposta: erro("Pedido com número flowcrm-d-1 já existe") })) ?? null).toBeNull();
    await expect(avaliar(captura, { evento, resposta: erro("O e-mail informado já existe em outro cadastro") })).rejects.toThrow(/Tiny recusou o pedido/);
    await expect(avaliar(captura, { evento, resposta: erro("Campo obrigatório") })).rejects.toThrow(/Tiny recusou o pedido/);
    expect(await avaliar(captura, { evento, resposta: { retorno: { status: "OK", registros: [{ registro: { status: "OK", id: 9001 } }] } } })).toBe(9001);
  });

  it("B2: busca pelo nome e casa pelo e-mail (sem diferença de maiúscula e espaço) ou pelo telefone", async () => {
    const captura = receita.eventos["contact.created"][0].captura!.contato_id.slice(1);
    const resposta = { retorno: { status: "OK", contatos: [
      { contato: { id: "1", nome: "Maria Outra", email: null, fone: null } },
      { contato: { id: "2", nome: "Maria", email: "outra@exemplo.com", fone: "(11) 3333-4444" } },
      { contato: { id: "3", nome: "Maria", email: "MARIA@exemplo.com ", fone: "" } },
      { contato: { id: "4", nome: "Maria", fone: "(11) 98888-7777" } },
    ] } };
    const contato = (c: Record<string, unknown>) => ({ data: { contact: { name: "Maria", ...c } } });
    expect(await avaliar(captura, { evento: contato({ email: " Maria@Exemplo.com" }), resposta })).toBe("3");
    expect(await avaliar(captura, { evento: contato({ email: null, whatsapp: "5511988887777" }), resposta })).toBe("4");
    // Sem e-mail e sem telefone que case: não casa com homônimo (cadastra).
    for (const c of [{ email: null }, { email: "" }, {}, { email: "nao@tem.com", whatsapp: "" }]) {
      expect(await avaliar(captura, { evento: contato(c), resposta }), JSON.stringify(c)).toBeUndefined();
    }
    expect(await avaliar(captura, { evento: contato({}), resposta: { retorno: { status: "OK", contatos: { contato: { id: "9", nome: "Maria", email: "maria@x.com" } } } } })).toBeUndefined();
    expect((await avaliar(captura, { evento: contato({}), resposta: { retorno: { status: "Erro", codigo_erro: 20 } } })) ?? null).toBeNull();
    await expect(avaliar(captura, { evento: contato({}), resposta: { retorno: { status: "Erro", codigo_erro: 2 } } })).rejects.toThrow(/Tiny recusou a pesquisa/);
  });

  it("B2: contato sem nome pula a busca e é cadastrado; contato achado não é cadastrado de novo", async () => {
    const semNome = depsFalsas("tiny", respostaNeutra("tiny"));
    const r1 = await executarEntrega(receita, envelope("contact.created", { contact: { id: "c1", name: "", email: null, whatsapp: null } }), semNome.deps);
    expect(r1.ok).toBe(true);
    expect(semNome.chamadas.map((c) => c.url)).toEqual(["https://api.tiny.com.br/api2/contato.incluir.php"]);
    expect((corpoEnviado(semNome.chamadas[0], "contato") as { contatos: Array<{ contato: unknown }> }).contatos[0].contato).toEqual({ sequencia: 1, nome: "Contato do WhatsApp", situacao: "A", tipos_contato: [{ tipo: "Cliente" }] });

    const achado = depsFalsas("tiny", [{ corpo: { retorno: { status: "OK", contatos: [{ contato: { id: "42", nome: "Ana", email: "ana@x.com" } }] } } }]);
    const r2 = await executarEntrega(receita, envelope("contact.created", { contact: { id: "c2", name: "Ana", email: "ANA@x.com " } }), achado.deps);
    expect(r2.ok).toBe(true);
    expect(achado.chamadas).toHaveLength(1);
    expect(new URLSearchParams(achado.chamadas[0].corpo!).get("situacao")).toBe("Ativo");
  });
});

// ---------------------------------------------------------------------------

describe("Omie: leituras contra respostas no formato da ajuda", () => {
  const receita = receitaDe("omie");

  it("C1/C2/C3/D2: total de registros, entidades HTML desfeitas, cidade sem UF e data em ISO", async () => {
    const { deps, chamadas } = depsFalsas("omie", [{ corpo: { pagina: 1, total_de_paginas: 25, registros: 1, total_de_registros: 1240, clientes_cadastro: [{
      codigo_cliente_omie: 3792227, razao_social: "ALFA &amp; BETA SERVIÇOS LTDA", nome_fantasia: "D&apos;Ávila &amp; Cia", cnpj_cpf: "18.511.742/0001-47",
      email: "ajuda@omie.com.br", telefone1_ddd: "011", telefone1_numero: "99999-8888", cidade: "SAO PAULO (SP)", info: { dInc: "05/11/2026", hInc: "14:30:00" },
    }] } }]);
    const r = await lerPagina(receita, "clientes", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.total).toBe(1240);
    expect(r.itens).toEqual([{
      external_id: "3792227", nome: "D'Ávila & Cia", email: "ajuda@omie.com.br", telefone: "5511999998888",
      documento: "18511742000147", cidade: "SAO PAULO", criado_em: "2026-11-05T14:30:00-03:00",
    }]);
    const corpo = JSON.parse(chamadas[0].corpo!);
    expect(corpo).toMatchObject({ call: "ListarClientes", app_key: "1234567890123", app_secret: "segredo-omie-abc123", param: [{ pagina: 1, registros_por_pagina: 50 }] });
    expect(JSON.stringify(r.trace)).not.toContain("segredo-omie-abc123");
  });

  it("C1: data só com o dia, data nula e hora estranha", async () => {
    const criado = receita.leituras!.clientes!.mapear.criado_em.slice(1);
    expect(await avaliar(criado, { item: { info: { dInc: "05/11/2026" } } })).toBe("2026-11-05T00:00:00-03:00");
    expect(await avaliar(criado, { item: { info: { dInc: "05/11/2026", hInc: "xx" } } })).toBe("2026-11-05T00:00:00-03:00");
    expect(await avaliar(criado, { item: { info: { dInc: null } } })).toBeUndefined();
    expect(await avaliar(criado, { item: {} })).toBeUndefined();
  });

  it("razão social quando não há nome fantasia; campos nulos não derrubam", async () => {
    const { deps } = depsFalsas("omie", [{ corpo: { pagina: 1, total_de_paginas: 1, total_de_registros: "2", clientes_cadastro: [
      { codigo_cliente_omie: 1, razao_social: "Padaria &#124; Pão", nome_fantasia: "", email: null, telefone1_ddd: null, telefone1_numero: null, cidade: null, info: {} },
      { codigo_cliente_omie: "2", razao_social: "Só razão" },
    ] } }]);
    const r = await lerPagina(receita, "clientes", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.total).toBe(2);
    expect(r.itens).toEqual([
      { external_id: "1", nome: "Padaria | Pão", email: null, telefone: null, documento: null, cidade: null, criado_em: null },
      { external_id: "2", nome: "Só razão", email: null, telefone: null, documento: null, cidade: null, criado_em: null },
    ]);
    expect(r.proximo).toBeNull();
  });

  it("C3/D1/D6: produtos com total, preço em texto, entidades e total_de_paginas em texto", async () => {
    const { deps } = depsFalsas("omie", [{ corpo: { pagina: 1, total_de_paginas: "2", total_de_registros: 60, produto_servico_cadastro: [
      { codigo_produto: 101, descricao: "Ração &amp; Cia 15 kg", valor_unitario: "189.90", inativo: "N" },
      { codigo_produto: 102, descricao: "Coleira", valor_unitario: 35, inativo: "S" },
    ] } }]);
    const r = await lerPagina(receita, "produtos", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.total).toBe(60);
    expect(r.itens).toEqual([
      { external_id: "101", nome: "Ração & Cia 15 kg", preco: 189.9, ativo: true },
      { external_id: "102", nome: "Coleira", preco: 35, ativo: false },
    ]);
    expect(r.proximo).toBeNull(); // página curta (2 de 50)
    const ultima = receita.leituras!.produtos!.paginacao!.ultima!.slice(1);
    expect(await avaliar(ultima, { resposta: { total_de_paginas: "2" }, pagina: 1 })).toBe(false);
    expect(await avaliar(ultima, { resposta: { total_de_paginas: "2" }, pagina: 2 })).toBe(true);
    expect(await avaliar(ultima, { resposta: {}, pagina: 1 })).toBe(true);
    expect(await avaliar(ultima, { resposta: { total_de_paginas: 0 }, pagina: 1 })).toBe(true);
  });

  it("B4: o Omie não promete estoque (não mapeia estoque)", () => {
    expect(receita.leituras!.produtos!.mapear.estoque).toBeUndefined();
    expect(receita.leituras!.estoque).toBeUndefined();
  });

  // E-8: o Omie responde erro com HTTP 500 e { faultstring, faultcode } (conhecido, não conferido com conta real).
  const fault = (faultstring: unknown, status = 500): Resposta => ({ status, corpo: { faultstring, faultcode: "SOAP-ENV:Client-5113" } });

  it("E-8: o falha das duas leituras lê a faultstring (vazia, chave recusada, pedir espera, outro)", async () => {
    const casos: Array<[unknown, number, unknown]> = [
      ["ERROR: Não existem registros para a página [2]!", 500, "vazia"],
      ["ERROR: Nao existem registros para a pagina [1]!", 500, "vazia"],
      ["ERROR: A chave de acesso não está preenchida ou não é válida!", 500, "chave_recusada"],
      ["ERROR: Chave de acesso inválida!", 500, "chave_recusada"],
      ["ERROR: O app_secret informado não é válido!", 500, "chave_recusada"],
      ["ERROR: Consumo redundante detectado. Aguarde 30 segundos.", 500, "pediu_espera"],
      ["ERROR: API bloqueada por consumo indevido.", 500, "pediu_espera"],
      ["ERROR: Tag [FOO] não faz parte da estrutura do tipo complexo", 500, "outro"],
      ["ERROR: Não existem registros para a página [2]!", 200, "vazia"],
    ];
    for (const area of ["clientes", "produtos"] as const) {
      const falha = receita.leituras![area]!.falha!.slice(1);
      for (const [f, status, esperado] of casos) {
        const r = fault(f, status);
        expect(await avaliar(falha, { resposta: r.corpo, status }), `${area}: ${String(f)}`).toBe(esperado);
      }
      // Resposta normal, sem faultstring, ou faultstring vazia: o falha não decide (o status decide).
      for (const resposta of [{ pagina: 1, clientes_cadastro: [] }, { faultstring: "" }, { faultstring: null }, "texto", null]) {
        expect((await avaliar(falha, { resposta, status: 200 })) ?? null, JSON.stringify(resposta)).toBeNull();
      }
    }
  });

  it("E-8: chave errada (HTTP 500) vira chave recusada e consumo redundante pede espera, na leitura de verdade", async () => {
    const casos: Array<[Resposta, string]> = [
      [fault("ERROR: A chave de acesso não está preenchida ou não é válida!"), "chave_recusada"],
      [fault("ERROR: Consumo redundante detectado. Aguarde 30 segundos."), "pediu_espera"],
      [fault("ERROR: algo novo"), "outro"],
    ];
    for (const area of ["clientes", "produtos"] as const) {
      for (const [resposta, motivo] of casos) {
        const { deps } = depsFalsas("omie", [resposta]);
        expect(await lerPagina(receita, area, null, deps), `${area} ${JSON.stringify(resposta)}`).toMatchObject({ ok: false, motivo });
      }
    }
  });

  // Depende do executor (receita.ts) aceitar "vazia" no falha (contrato novo da revisão final de edge).
  it("E-8: conta sem produtos (\"Não existem registros\", HTTP 500) é o fim da leitura, sem erro", async () => {
    for (const area of ["clientes", "produtos"] as const) {
      const { deps } = depsFalsas("omie", [fault("ERROR: Não existem registros para a página [1]!")]);
      const r = await lerPagina(receita, area, { pagina: 3, offset: 0, cursor: null }, deps);
      expect(r, area).toMatchObject({ ok: true, itens: [], proximo: null });
    }
  });

  it("E-8: a leitura da faultstring está nas pendências (conhecido, não conferido)", () => {
    expect(sistemaPorId("omie")!.pendencias.join(" ")).toMatch(/faultstring.*não conferid/i);
  });

  it("lançar a venda ficou de fora e está nas pendências", () => {
    expect(receita.eventos["deal.won"]).toBeUndefined();
    expect(sistemaPorId("omie")!.pendencias.join(" ")).toMatch(/Lançar a venda/);
  });
});

describe("Omie: cliente novo (rascunho, fora da receita ativa até conferir a busca: E-9)", () => {
  const receita = () => sistemaPorId("omie")!.rascunho_receita!.receita;
  const enviar = async (contact: Record<string, unknown>) => {
    const { deps, chamadas } = depsFalsas("omie", respostaNeutra("omie"));
    const r = await executarEntrega(receita(), envelope("contact.created", { contact }), deps);
    expect(r.ok, r.erro ?? "").toBe(true);
    return { r, param: (corpoEnviado(chamadas[0]) as { param: Record<string, unknown>[] }).param[0], corpo: corpoEnviado(chamadas[0]) };
  };

  it("D3: nome da pessoa (não a empresa), DDD com zero como no exemplo oficial, captura o código", async () => {
    const { r, param, corpo } = await enviar({ id: "c1", name: "Maria Souza", email: " maria@x.com ", whatsapp: "5511999998888", company: { name: "Empresa X" } });
    expect(corpo).toMatchObject({ call: "IncluirCliente", app_key: "1234567890123" });
    expect(param).toEqual({ codigo_cliente_integracao: "flowcrm-c1", razao_social: "Maria Souza", nome_fantasia: "Maria Souza", email: "maria@x.com", telefone1_ddd: "011", telefone1_numero: "999998888" });
    expect(r.trace[0].captura).toEqual({ cliente_id: 555 });
  });

  it("C4: sem WhatsApp, com WhatsApp curto ou sem e-mail, os campos ficam de fora (sem erro)", async () => {
    for (const c of [{ whatsapp: null, email: null }, { whatsapp: "", email: "" }, {}, { whatsapp: "123" }]) {
      const { param } = await enviar({ id: "c2", name: "João", ...c });
      expect(param, JSON.stringify(c)).toEqual({ codigo_cliente_integracao: "flowcrm-c2", razao_social: "João", nome_fantasia: "João" });
    }
    const fixo = await enviar({ id: "c3", name: "Loja", whatsapp: "1133334444" });
    expect(fixo.param).toMatchObject({ telefone1_ddd: "011", telefone1_numero: "33334444" });
    const longo = await enviar({ id: "c4", name: "X".repeat(80) });
    expect((longo.param.razao_social as string).length).toBe(60);
    const semNome = await enviar({ id: "c5", name: null });
    expect(semNome.param.razao_social).toBe("Contato do WhatsApp");
  });
});

// ---------------------------------------------------------------------------

describe("Bling: leituras contra respostas no formato da referência", () => {
  const receita = receitaDe("bling");

  it("clientes: Bearer, enable-jwt, todos os critérios; tira os excluídos sem encurtar a página", async () => {
    const lista = Array.from({ length: 100 }, (_, i) => ({ id: 1000 + i, nome: `Contato ${i}`, codigo: "", situacao: i % 10 === 0 ? "E" : "A", numeroDocumento: "", telefone: "", celular: "" }));
    const { deps, chamadas } = depsFalsas("bling", [{ corpo: { data: lista } }]);
    const r = await lerPagina(receita, "clientes", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.itens).toHaveLength(90);
    expect(r.trace.descartados).toBe(10);
    expect(r.proximo).toMatchObject({ pagina: 2 });
    const u = new URL(chamadas[0].url);
    expect(u.origin + u.pathname).toBe("https://api.bling.com.br/Api/v3/contatos");
    expect(Object.fromEntries(u.searchParams)).toEqual({ pagina: "1", limite: "100", criterio: "1" });
    expect(chamadas[0].headers.authorization).toBe("Bearer atok-bling-123456");
    expect(chamadas[0].headers["enable-jwt"]).toBe("1");
    expect(JSON.stringify(r.trace)).not.toContain("atok-bling-123456");
  });

  it("clientes: celular ou telefone, documento só dígitos, sem e-mail/cidade/data; lista de 1 item", async () => {
    const { deps } = depsFalsas("bling", [{ corpo: { data: [
      { id: 12345678901, nome: "José Antônio", situacao: "A", numeroDocumento: "123.456.789-01", telefone: "(11) 3333-4444", celular: "(11) 99999-8888" },
      { id: 2, nome: "Fixo", situacao: "I", numeroDocumento: null, telefone: "(11) 3333-4444", celular: "" },
      { id: 3, nome: "Sem fone", situacao: "A", telefone: null, celular: "999" },
    ] } }]);
    const r = await lerPagina(receita, "clientes", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.itens).toEqual([
      { external_id: "12345678901", nome: "José Antônio", telefone: "5511999998888", documento: "12345678901" },
      { external_id: "2", nome: "Fixo", telefone: "551133334444", documento: null },
      { external_id: "3", nome: "Sem fone", telefone: null, documento: null },
    ]);
    expect(r.proximo).toBeNull();
    const um = depsFalsas("bling", [{ corpo: { data: { id: 7, nome: "Um só", situacao: "A" } } }]);
    const r1 = await lerPagina(receita, "clientes", null, um.deps);
    expect(r1.ok && r1.itens.map((i) => i.external_id)).toEqual(["7"]);
  });

  it("produtos: preço, estoque do saldo virtual, situação e descrição sem HTML", async () => {
    const { deps, chamadas } = depsFalsas("bling", [{ corpo: { data: [
      { id: 1, nome: "Ração 15 kg", codigo: "R15", preco: 189.9, precoCusto: 120, estoque: { saldoVirtualTotal: 12 }, tipo: "P", situacao: "A", formato: "S", descricaoCurta: "<p>Ração <b>premium</b> &amp; saudável</p>\n<p>15 kg</p>" },
      { id: 2, nome: "Coleira", preco: "35,50", estoque: { saldoVirtualTotal: "0" }, situacao: "I", descricaoCurta: "" },
      { id: 3, nome: "Sem estoque", preco: null, estoque: null, situacao: "A" },
    ] } }]);
    const r = await lerPagina(receita, "produtos", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.itens).toEqual([
      { external_id: "1", nome: "Ração 15 kg", descricao: "Ração premium & saudável 15 kg", preco: 189.9, estoque: 12, ativo: true },
      { external_id: "2", nome: "Coleira", descricao: null, preco: 35.5, estoque: 0, ativo: false },
      { external_id: "3", nome: "Sem estoque", descricao: null, preco: null, estoque: null, ativo: true },
    ]);
    expect(new URL(chamadas[0].url).searchParams.get("criterio")).toBe("5");
  });

  it("D-14: produtos sem o produto pai de variações (formato V); as variações (com idProdutoPai) entram", async () => {
    const { deps } = depsFalsas("bling", [{ corpo: { data: [
      { id: 10, idProdutoPai: 0, nome: "Camiseta", preco: 0, estoque: { saldoVirtualTotal: 0 }, situacao: "A", formato: "V" },
      { id: 11, idProdutoPai: 10, nome: "Camiseta P", preco: 49.9, estoque: { saldoVirtualTotal: 3 }, situacao: "A", formato: "S" },
      { id: 12, nome: "Caneca", preco: 20, estoque: { saldoVirtualTotal: 1 }, situacao: "A", formato: "S" },
    ] } }]);
    const r = await lerPagina(receita, "produtos", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.itens.map((i) => i.external_id)).toEqual(["11", "12"]);
    expect(r.trace.descartados).toBe(1);
  });

  it("E-10: a leitura estoque lê os produtos zerados (filtroSaldoEstoque=0, todos) e grava o saldo, sem o pai de variações", async () => {
    const e = receita.leituras!.estoque!;
    expect(Object.keys(e.mapear).sort()).toEqual(["estoque", "external_id"]);
    const { deps, chamadas } = depsFalsas("bling", [{ corpo: { data: [
      { id: 2, nome: "Coleira", preco: 35, estoque: { saldoVirtualTotal: 0 }, situacao: "A", formato: "S" },
      { id: 3, nome: "Guia", estoque: { saldoVirtualTotal: "0" }, situacao: "I", formato: "S" },
      { id: 10, nome: "Camiseta", estoque: { saldoVirtualTotal: 0 }, situacao: "A", formato: "V" },
      { id: 4, nome: "Sem saldo", estoque: null, situacao: "A" },
    ] } }]);
    const r = await lerPagina(receita, "estoque", null, deps);
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.itens).toEqual([{ external_id: "2", estoque: 0 }, { external_id: "3", estoque: 0 }]);
    expect(r.trace.descartados).toBe(2);
    const u = new URL(chamadas[0].url);
    expect(u.origin + u.pathname).toBe("https://api.bling.com.br/Api/v3/produtos");
    expect(Object.fromEntries(u.searchParams)).toEqual({ pagina: "1", limite: "100", criterio: "5", filtroSaldoEstoque: "0" });
    expect(chamadas[0].headers["enable-jwt"]).toBe("1");
    // Erro no corpo e 429, como nas outras leituras do Bling.
    const espera = depsFalsas("bling", [{ status: 429, corpo: { error: { type: "TOO_MANY_REQUESTS" } } }]);
    expect(await lerPagina(receita, "estoque", null, espera.deps)).toMatchObject({ ok: false, motivo: "pediu_espera" });
    expect(sistemaPorId("bling")!.pendencias.join(" ")).toMatch(/filtroSaldoEstoque=0/);
  });

  it("erros: 429 pede espera, 401 é chave recusada, erro no corpo com 200 é \"outro\"", async () => {
    // O 401 com token guardado renova à força uma vez antes de recusar a chave
    // (E-4): a 2ª resposta é a da renovação, recusada pelo Bling.
    const casos: Array<[Resposta[], string]> = [
      [[{ status: 429, corpo: { error: { type: "TOO_MANY_REQUESTS", message: "Limite", description: "", limit: 3, period: "second" } } }], "pediu_espera"],
      [[{ status: 401, corpo: { error: { type: "invalid_token", message: "invalid_token" } } }, { status: 400, corpo: { error: { type: "invalid_grant", message: "invalid_grant" } } }], "chave_recusada"],
      [[{ status: 200, corpo: { error: { type: "UNKNOWN", message: "x" } } }], "outro"],
      [[{ status: 403, corpo: { error: { type: "FORBIDDEN" } } }], "sem_permissao"],
    ];
    for (const [respostas, motivo] of casos) {
      const { deps, chamadas } = depsFalsas("bling", respostas);
      const r = await lerPagina(receita, "produtos", null, deps);
      expect(r, JSON.stringify(respostas)).toMatchObject({ ok: false, motivo });
      expect(chamadas).toHaveLength(respostas.length);
      if (respostas.length === 2) expect(chamadas[1].url).toBe("https://api.bling.com.br/Api/v3/oauth/token");
    }
  });

  it("conferência sem total e sem data: conta lendo, espera entre chamadas, amostra \"um deles\"", async () => {
    const pagina = (n: number, qtd: number) => ({ corpo: { data: Array.from({ length: qtd }, (_, i) => ({ id: n * 1000 + i, nome: `Cliente ${n}-${i}`, situacao: "A" })) } });
    const esperas: number[] = [];
    const { deps } = depsFalsas("bling", [pagina(1, 100), pagina(2, 40)]);
    const r = await conferir(receita, ["clientes"], { ...deps, esperar: async (ms) => { esperas.push(ms); } });
    if (r.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.areas.clientes).toEqual({ total: 140, amostra: { nome: "Cliente 1-0", criado_em: null, mais_recente: false } });
    expect(esperas).toEqual([334]);
  });
});

describe("Bling: cliente novo", () => {
  const receita = receitaDe("bling");

  it("acha pelo e-mail e não cadastra de novo (pulando o excluído)", async () => {
    const { deps, chamadas } = depsFalsas("bling", [{ corpo: { data: [{ id: 1, nome: "Maria", situacao: "E" }, { id: 2, nome: "Maria", situacao: "A" }] } }]);
    const r = await executarEntrega(receita, envelope("contact.created", { contact: { id: "c1", name: "Maria", email: " maria@x.com ", whatsapp: "5511999998888" } }), deps);
    expect(r.ok).toBe(true);
    expect(chamadas).toHaveLength(1);
    expect(Object.fromEntries(new URL(chamadas[0].url).searchParams)).toEqual({ pesquisa: "maria@x.com", criterio: "1", limite: "100" });
    expect(r.trace.map((t) => [t.id, t.pulado ?? false, t.captura?.contato_id])).toEqual([
      ["buscar_por_email", false, 2], ["buscar_por_telefone", true, undefined], ["buscar_por_nome", true, undefined], ["incluir_contato", true, undefined],
    ]);
  });

  it("sem e-mail, acha pelo telefone conferindo os dígitos (não pelo primeiro da lista)", async () => {
    const { deps, chamadas } = depsFalsas("bling", [{ corpo: { data: [
      { id: 5, nome: "Outro", situacao: "A", telefone: "(11) 3333-4444", celular: "" },
      { id: 6, nome: "Maria", situacao: "A", telefone: "", celular: "(11) 99999-8888" },
    ] } }]);
    const r = await executarEntrega(receita, envelope("contact.created", { contact: { id: "c1", name: "Maria", email: null, whatsapp: "5511999998888" } }), deps);
    expect(r.ok).toBe(true);
    expect(chamadas).toHaveLength(1);
    expect(new URL(chamadas[0].url).searchParams.get("telefone")).toBe("11999998888");
    expect(r.trace.find((t) => t.id === "buscar_por_telefone")?.captura).toEqual({ contato_id: 6 });
  });

  it("pelo nome exato (sem diferença de maiúscula), e cadastra quando nada casa", async () => {
    const achou = depsFalsas("bling", [{ corpo: { data: [{ id: 8, nome: "Maria Souza Lima", situacao: "A" }, { id: 9, nome: " maria souza", situacao: "A" }] } }]);
    const r1 = await executarEntrega(receita, envelope("contact.created", { contact: { id: "c1", name: "Maria Souza" } }), achou.deps);
    expect(r1.ok).toBe(true);
    expect(achou.chamadas).toHaveLength(1);
    expect(r1.trace.find((t) => t.id === "buscar_por_nome")?.captura).toEqual({ contato_id: 9 });

    const nada = depsFalsas("bling", respostaNeutra("bling"));
    const r2 = await executarEntrega(receita, envelope("contact.created", { contact: { id: "c2", name: "Ana Lúcia", email: "ana@x.com", whatsapp: "5511988887777" } }), nada.deps);
    expect(r2.ok).toBe(true);
    expect(nada.chamadas.map((c) => c.metodo)).toEqual(["GET", "GET", "GET", "POST"]);
    expect(corpoEnviado(nada.chamadas[3])).toEqual({ nome: "Ana Lúcia", tipo: "F", situacao: "A", email: "ana@x.com", celular: "11988887777" });
    expect(nada.chamadas[3].headers["enable-jwt"]).toBe("1");
    expect(r2.trace.at(-1)?.captura).toEqual({ contato_id: 777 });
  });

  it("D-15: pelo nome, só com um homônimo exato; com mais de um, não acha e não cadastra", async () => {
    // Dois "Maria Souza" ativos (o excluído não conta): não sabemos qual é, e cadastrar duplicaria.
    const dois = depsFalsas("bling", [{ corpo: { data: [
      { id: 8, nome: "Maria Souza", situacao: "A" }, { id: 9, nome: " maria souza", situacao: "A" }, { id: 7, nome: "Maria Souza", situacao: "E" },
    ] } }]);
    const r = await executarEntrega(receita, envelope("contact.created", { contact: { id: "c1", name: "Maria Souza" } }), dois.deps);
    expect(r.ok).toBe(true);
    expect(dois.chamadas.map((c) => c.metodo)).toEqual(["GET"]);
    expect(r.trace.find((t) => t.id === "buscar_por_nome")?.captura?.contato_id).toBeUndefined();
    expect(r.trace.find((t) => t.id === "incluir_contato")?.pulado).toBe(true);

    // Um ativo e um excluído com o mesmo nome: acha o ativo.
    const um = depsFalsas("bling", [{ corpo: { data: [{ id: 7, nome: "Maria Souza", situacao: "E" }, { id: 8, nome: "Maria Souza", situacao: "A" }] } }]);
    const r1 = await executarEntrega(receita, envelope("contact.created", { contact: { id: "c1", name: "Maria Souza" } }), um.deps);
    expect(r1.trace.find((t) => t.id === "buscar_por_nome")?.captura).toMatchObject({ contato_id: 8 });
    expect(um.chamadas).toHaveLength(1);

    // Lista de 1 item (objeto) e lista vazia: o primeiro acha, o segundo cadastra.
    const so = depsFalsas("bling", [{ corpo: { data: { id: 5, nome: "Maria Souza", situacao: "A" } } }]);
    const r2 = await executarEntrega(receita, envelope("contact.created", { contact: { id: "c1", name: "Maria Souza" } }), so.deps);
    expect(r2.trace.find((t) => t.id === "buscar_por_nome")?.captura).toMatchObject({ contato_id: 5 });
    const nada = depsFalsas("bling", respostaNeutra("bling"));
    await executarEntrega(receita, envelope("contact.created", { contact: { id: "c1", name: "Maria Souza" } }), nada.deps);
    expect(nada.chamadas.map((c) => c.metodo)).toEqual(["GET", "POST"]);
  });

  it("deal.won fica no rascunho (aviso das parcelas), fora da receita ativa", () => {
    const b = sistemaPorId("bling")!;
    expect(b.receita!.eventos["deal.won"]).toBeUndefined();
    expect(b.rascunho_receita!.aviso).toMatch(/NÃO CONFERIDO.*parcelas/);
    expect(b.rascunho_receita!.receita.eventos["deal.won"].length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------

describe("ganhos", () => {
  it("C9: só vem marcado o que está disponível", () => {
    for (const s of [...SISTEMAS.map((x) => x.receita), null]) {
      const g = ganhosDaReceita(s, "X");
      for (const x of [...g.ver, ...g.fazer]) if (x.marcado) expect(x.disponivel).toBe(true);
    }
    const omie = ganhosDaReceita(receitaDe("omie"), "Omie");
    expect(omie.fazer.map((g) => [g.acao, g.disponivel, g.marcado])).toEqual([["lancar_venda", false, false], ["cadastrar_cliente", false, false]]);
    const bling = ganhosDaReceita(receitaDe("bling"), "Bling");
    expect(bling.fazer.map((g) => [g.acao, g.disponivel, g.marcado])).toEqual([["lancar_venda", false, false], ["cadastrar_cliente", true, false]]);
    const tiny = ganhosDaReceita(receitaDe("tiny"), "Tiny");
    expect(tiny.fazer.map((g) => [g.acao, g.disponivel, g.marcado])).toEqual([["lancar_venda", true, true], ["cadastrar_cliente", true, false]]);
    expect(tiny.fazer[0].titulo).toBe("Lançar a venda no Tiny quando você fecha um negócio");
    expect(ganhosDaReceita(null, "X").ver.every((g) => !g.disponivel && !g.marcado)).toBe(true);
  });

  it("B4: os dados de cada área saem dos campos que a receita mapeia", () => {
    const ver = (id: string) => Object.fromEntries(ganhosDaReceita(receitaDe(id), id).ver.map((g) => [g.area, [g.titulo, g.dados, g.exemplo]]));
    expect(ver("bling")).toEqual({
      clientes: ["Clientes", "Nome e telefone.", "Quando um cliente chama no WhatsApp, a IA já sabe quem ele é."],
      produtos: ["Produtos e estoque", "Quantidade disponível e preço.", "A IA responde se tem o produto e quanto custa, sem você precisar olhar."],
    });
    for (const id of ["omie", "tiny"]) {
      expect(ver(id)).toEqual({
        clientes: ["Clientes", "Nome, telefone, e-mail e cidade.", "Quando um cliente chama no WhatsApp, a IA já sabe quem ele é."],
        produtos: ["Produtos", "Preço de cada produto.", "A IA responde quanto custa cada produto, sem você precisar olhar."],
      });
    }
    // Estoque pela área complementar também conta.
    const comEstoque = ganhosDaReceita({ leituras: { produtos: { mapear: { external_id: "=1", nome: "=1", preco: "=1" } }, estoque: { mapear: {} } } }, "X");
    expect(comEstoque.ver.find((g) => g.area === "produtos")?.titulo).toBe("Produtos e estoque");
  });

  it("pedidos não aparecem (entrega 2)", () => {
    expect(ganhosDaReceita(null, "X").ver.map((g) => g.area)).not.toContain("pedidos");
  });

  it("C9: eventosLiberados com a receita descarta o evento sem passos; sem a receita, todos", () => {
    expect(eventosLiberados(["lancar_venda", "cadastrar_cliente", "lancar_venda"])).toEqual(["deal.won", "contact.created"]);
    expect(eventosLiberados(["lancar_venda", "cadastrar_cliente"], receitaDe("omie"))).toEqual([]);
    expect(eventosLiberados(["lancar_venda", "cadastrar_cliente"], receitaDe("bling"))).toEqual(["contact.created"]);
    expect(eventosLiberados(["lancar_venda", "cadastrar_cliente"], receitaDe("tiny"))).toEqual(["deal.won", "contact.created"]);
    expect(eventosLiberados(["lancar_venda"], null)).toEqual([]);
    expect(eventosLiberados(["lancar_venda"], { eventos: { "deal.won": [] } })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe("sistemaPorNome", () => {
  it.each([
    ["Bling", "bling"], ["bling erp", "bling"], ["BLING ERP", "bling"], ["Uso o Bling.", "bling"], ["bling!", "bling"],
    ["Omie", "omie"], ["omie erp", "omie"], ["  OMIE  ", "omie"],
    ["tiny", "tiny"], ["Tiny ERP", "tiny"], ["olist tiny", "tiny"], ["Olist Tiny", "tiny"], ["olist erp", "tiny"], ["o tiny da olist", "tiny"],
  ])("%s → %s", (nome, id) => {
    expect(sistemaPorNome(nome)?.id).toBe(id);
  });

  it.each([[""], ["   "], [null], [undefined], ["SAP"], ["Conta Azul"], ["blingueiro"], ["omies"], ["bling ou omie"], ["olist"]])("%s → null", (nome) => {
    expect(sistemaPorNome(nome as string)).toBeNull();
  });
});

describe("mensagemParaOSuporte", () => {
  it("com nome e empresa: o texto aprovado no doc da jornada", () => {
    const m = mensagemParaOSuporte({ sistema: " Gestão Fácil ", empresa: "Pet Shop Almir", nome: "Almir" });
    expect(m).toBe([
      "Olá! Sou cliente do Gestão Fácil na empresa Pet Shop Almir. Quero conectar o meu Gestão Fácil a outro programa que uso, o Flow CRM, da Viver de IA. Vocês podem me enviar:",
      '1. o manual de conexão de vocês (também chamado de "documentação da API"), em link ou PDF;',
      '2. o passo a passo para eu gerar a minha chave de acesso (também chamada de "token" ou "chave de API").',
      "Obrigado!",
      "Almir",
    ].join("\n"));
    expect(m).not.toMatch(/[—–]/);
  });

  it("sem empresa, a apresentação fica sem ela; sem nome, termina no Obrigado", () => {
    const semEmpresa = mensagemParaOSuporte({ sistema: "X", nome: "Almir", empresa: " " }).split("\n");
    expect(semEmpresa[0]).toMatch(/^Olá! Sou cliente do X\. Quero conectar o meu X/);
    expect(semEmpresa.at(-1)).toBe("Almir");
    const semNome = mensagemParaOSuporte({ sistema: "X", empresa: "Loja", nome: "  " }).split("\n");
    expect(semNome[0]).toMatch(/^Olá! Sou cliente do X na empresa Loja\./);
    expect(semNome.at(-1)).toBe("Obrigado!");
    expect(mensagemParaOSuporte({ sistema: "X" }).split("\n")).toHaveLength(4);
  });

  it("D17: sem o nome do sistema, fala \"de vocês\" e \"o meu sistema\"", () => {
    for (const sistema of ["", "   ", null, undefined]) {
      const m = mensagemParaOSuporte({ sistema, empresa: "Loja" });
      expect(m).not.toMatch(/do \.| {2}/);
      expect(m.split("\n")[0]).toBe("Olá! Sou cliente de vocês na empresa Loja. Quero conectar o meu sistema a outro programa que uso, o Flow CRM, da Viver de IA. Vocês podem me enviar:");
    }
    expect(mensagemParaOSuporte({ sistema: "" }).split("\n")[0]).toMatch(/^Olá! Sou cliente de vocês\. Quero conectar o meu sistema/);
  });
});
