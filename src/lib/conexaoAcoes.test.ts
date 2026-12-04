import { describe, it, expect } from "vitest";
import jsonata from "jsonata";
import {
  GUARDA_DA_SINCRONIZACAO, INTERVALO_SINCRONIZAR_AGORA_MS, SEGREDO_APAGADO, ativar, areasDaConferencia,
  comGuardaDaSincronizacao, conferenciaParaGravar, conferirConexao, criadoPelaConexao, desconectar, enderecoDoDestino,
  eventosLiberados, podeSincronizarAgora, preparar, receitaTemEstoque, servicoDaConexao, textoDeEsperaParaSincronizar, trocarSegredo,
  type DadosDoDestino, type DepsPreparar, type DestinoLido,
} from "../../supabase/functions/_shared/conexao/acoes";
import { registrarFuncoes, validarReceita } from "../../supabase/functions/_shared/receita";
import { bytesDoJson } from "../../supabase/functions/_shared/conexao/normalizar";
import { LIMITE_JSON_55KB } from "../../supabase/functions/_shared/conexao/sincronizar";
import type { CamposConexao, Conexao, ReceitaMinima, ResultadoConferir } from "../../supabase/functions/_shared/conexao/tipos";
import { assinarCartao, hostsDaReceita } from "../../supabase/functions/_shared/conexao/cartaoAssinado";
import tiny from "../../supabase/functions/_shared/sistemas/tiny.json";

const ID = "abcdef01-2345-4678-9abc-def012345678";
const CONEXAO: Conexao = {
  id: ID, org_id: "org", nome: "Tiny", sistema: "tiny", status: "conectando", segredo: null, webhook_endpoint_id: null,
  liberacoes: {}, sync_estado: {},
};

const RECEITA_TINY = (tiny as unknown as { receita: ReceitaMinima & { auth: { segredo?: string } } }).receita;
/** A guarda do domínio de uma linha do Tiny: os hosts do cartão do catálogo. */
const DOMINIO_TINY = { receitaDoCatalogo: RECEITA_TINY, segredo: "service-role" };

describe("preparar", () => {
  it("troca o segredo em todo lugar e cria o destino desligado", async () => {
    const criados: DadosDoDestino[] = [];
    const gravado: CamposConexao[] = [];
    let validou: unknown = null;
    const r = await preparar(CONEXAO, { ...RECEITA_TINY, extra: [{ auth: { segredo: "outro" } }] }, {
      validarReceita: (v) => { validou = v; return { ok: true, receita: v as ReceitaMinima }; },
      lerDestino: async () => null,
      criarDestino: async (d) => { criados.push(d); return "w-novo"; },
      atualizarDestino: async () => { throw new Error("não devia atualizar"); },
      gravar: async (c) => { gravado.push(c); },
      dominio: DOMINIO_TINY,
    });
    expect(servicoDaConexao(ID)).toBe("conexao_abcdef01");
    expect(r).toEqual({ ok: true, webhook_endpoint_id: "w-novo" });
    expect(JSON.stringify(validou)).not.toMatch(/"segredo":"(?!conexao_abcdef01)/);
    expect((validou as { auth: { segredo: string } }).auth.segredo).toBe("conexao_abcdef01");
    expect(criados[0]).toMatchObject({
      name: "Tiny (conexão)", url: RECEITA_TINY.base_url, format: "receita", events: [], is_active: false,
    });
    // Receita nova: a conferência anterior deixa de valer.
    expect(gravado).toEqual([{ webhook_endpoint_id: "w-novo", segredo: "conexao_abcdef01", status: "conectando", conferida_em: null }]);
  });

  it("atualiza o destino que ela mesma criou", async () => {
    const atualizados: string[] = [];
    const r = await preparar({ ...CONEXAO, webhook_endpoint_id: "w1" }, RECEITA_TINY, {
      validarReceita: (v) => ({ ok: true, receita: v as ReceitaMinima }),
      lerDestino: async (id) => (id === "w1" ? { is_active: true, format: "receita", recipe: trocarSegredo(RECEITA_TINY, "conexao_abcdef01") } : null),
      criarDestino: async () => { throw new Error("não devia criar"); },
      atualizarDestino: async (id) => { atualizados.push(id); },
      gravar: async () => {},
      dominio: DOMINIO_TINY,
    });
    expect(r).toEqual({ ok: true, webhook_endpoint_id: "w1" });
    expect(atualizados).toEqual(["w1"]);
  });

  it("receita inválida não grava nada", async () => {
    let gravou = false;
    const r = await preparar(CONEXAO, { nome: "x" }, {
      validarReceita: () => ({ ok: false, erros: ["auth ausente"] }),
      lerDestino: async () => null, criarDestino: async () => "x", atualizarDestino: async () => {},
      gravar: async () => { gravou = true; },
      dominio: DOMINIO_TINY,
    });
    expect(r).toMatchObject({ ok: false, motivo: "receita_invalida", erros: ["auth ausente"] });
    expect(gravou).toBe(false);
  });

  it("endereço do destino sai da base_url ou do primeiro endereço https", () => {
    expect(enderecoDoDestino({ base_url: "https://a.com/v3" })).toBe("https://a.com/v3");
    expect(enderecoDoDestino({ eventos: { "deal.won": [{ url: "https://b.com/x/y" }] } })).toBe("https://b.com");
    expect(enderecoDoDestino({ eventos: {} })).toBeNull();
    expect(trocarSegredo({ a: [{ segredo: "x" }], segredo: 1 }, "s")).toEqual({ a: [{ segredo: "s" }], segredo: 1 });
  });
});

describe("conferir", () => {
  const ok: ResultadoConferir = { ok: true, areas: { clientes: { total: 1240, amostra: { nome: "Maria Souza", criado_em: null } } } };

  it("grava conferencia e conferida_em; confere só as áreas liberadas", async () => {
    const gravado: CamposConexao[] = [];
    let pedidas: string[] = [];
    const r = await conferirConexao({ ...CONEXAO, liberacoes: { ver: ["clientes"] } }, {
      carregarReceita: async () => ({ ok: true, receita: RECEITA_TINY }),
      conferir: async (_r, areas) => { pedidas = areas; return ok; },
      gravar: async (c) => { gravado.push(c); },
      agoraIso: () => "2026-11-06T12:00:00.000Z",
    });
    expect(r.ok).toBe(true);
    expect(pedidas).toEqual(["clientes"]);
    expect(gravado).toEqual([{ conferencia: { areas: ok.ok && ok.areas }, conferida_em: "2026-11-06T12:00:00.000Z", ultimo_erro: null }]);
  });

  it("sem liberação ainda, confere tudo o que a receita lê", () => {
    expect(areasDaConferencia({}, RECEITA_TINY)).toEqual(["clientes", "produtos"]);
    expect(areasDaConferencia({ ver: ["produtos"] }, RECEITA_TINY)).toEqual(["produtos"]);
  });

  it("falha: ultimo_erro em português, sem conferencia, com motivo e trace", async () => {
    const gravado: CamposConexao[] = [];
    const r = await conferirConexao(CONEXAO, {
      carregarReceita: async () => ({ ok: true, receita: RECEITA_TINY }),
      conferir: async () => ({ ok: false, motivo: "chave_recusada", area: "clientes", erro: "HTTP 401", trace: [{ id: "x" }] }),
      gravar: async (c) => { gravado.push(c); },
      agoraIso: () => "x",
    });
    expect(r).toMatchObject({ ok: false, motivo: "chave_recusada", area: "clientes", trace: [{ id: "x" }] });
    expect(gravado).toHaveLength(1);
    expect(gravado[0]).not.toHaveProperty("conferencia");
    expect(gravado[0].ultimo_erro).toMatch(/^Não deu para entrar no Tiny/);
  });

  it("conferência acima de 55 KB perde as amostras", () => {
    const areas = { clientes: { total: 1, amostra: { nome: "ç".repeat(40_000), criado_em: null } } };
    const g = conferenciaParaGravar(areas);
    expect(bytesDoJson(g)).toBeLessThanOrEqual(LIMITE_JSON_55KB);
    expect(g).toEqual({ areas: { clientes: { total: 1, amostra: null } } });
  });
});

describe("ativar", () => {
  const receita: ReceitaMinima = { eventos: { "deal.won": [{}], "contact.created": [] } };
  /** A leitura que deu certo depois da última chave e da última receita. */
  const CONFERIDA = { conferida_em: "2026-11-11T12:00:00.000Z", ultimo_erro: null };

  it("liga o destino só com eventos liberados que têm passos e dispara a 1ª sincronização", async () => {
    const ligados: unknown[] = [];
    const gravado: CamposConexao[] = [];
    const depois: Conexao[] = [];
    const conexao = { ...CONEXAO, ...CONFERIDA, webhook_endpoint_id: "w1", segredo: "conexao_abcdef01", liberacoes: { ver: ["clientes"], fazer: ["lancar_venda", "cadastrar_cliente"] } };
    const r = await ativar(conexao, {
      receitaDoDestino: async () => receita,
      ligarDestino: async (id, d) => { ligados.push({ id, ...d }); },
      gravar: async (c) => { gravado.push(c); },
      pegarParaSincronizar: async () => conexao,
      sincronizarDepois: (c) => { depois.push(c); },
    });
    expect(r).toEqual({ ok: true, eventos: ["deal.won"], sincronizando: true });
    expect(ligados).toEqual([{ id: "w1", events: ["deal.won"], is_active: true }]);
    expect(gravado).toEqual([{ status: "conectada" }]);
    expect(depois).toHaveLength(1);
  });

  it("sem fazer liberado o destino fica desligado; sem ver, não sincroniza", async () => {
    const ligados: unknown[] = [];
    let pegou = false;
    const r = await ativar({ ...CONEXAO, ...CONFERIDA, webhook_endpoint_id: "w1", segredo: "conexao_abcdef01", liberacoes: { ver: [], fazer: [] } }, {
      receitaDoDestino: async () => receita,
      ligarDestino: async (_id, d) => { ligados.push(d); },
      gravar: async () => {},
      pegarParaSincronizar: async () => { pegou = true; return null; },
      sincronizarDepois: () => {},
    });
    expect(r).toEqual({ ok: true, eventos: [], sincronizando: false });
    expect(ligados).toEqual([{ events: [], is_active: false }]);
    expect(pegou).toBe(false);
  });

  it("sem destino ou sem chave não liga, e diz o motivo", async () => {
    const deps = {
      receitaDoDestino: async () => receita, ligarDestino: async () => {}, gravar: async () => {},
      pegarParaSincronizar: async () => null, sincronizarDepois: () => {},
    };
    expect(await ativar(CONEXAO, deps)).toMatchObject({ ok: false, motivo: "nao_preparou" });
    expect(await ativar({ ...CONEXAO, webhook_endpoint_id: "w1" }, deps)).toMatchObject({ ok: false, motivo: "nao_guardou" });
    expect(await ativar({ ...CONEXAO, ...CONFERIDA, webhook_endpoint_id: "w1", segredo: "conexao_abcdef01" }, { ...deps, receitaDoDestino: async () => null }))
      .toMatchObject({ ok: false, motivo: "nao_preparou" });
    expect(eventosLiberados({ fazer: ["cadastrar_cliente"] }, { eventos: { "contact.created": [{}] } })).toEqual(["contact.created"]);
  });

  it("sem conferir (conferida_em nula, ausente ou com ultimo_erro): falta_conferir, sem ligar nem gravar nada", async () => {
    const pronta = { ...CONEXAO, webhook_endpoint_id: "w1", segredo: "conexao_abcdef01", liberacoes: { ver: ["clientes"], fazer: ["lancar_venda"] } };
    for (const c of [
      pronta,
      { ...pronta, conferida_em: null, ultimo_erro: null },
      { ...pronta, conferida_em: CONFERIDA.conferida_em, ultimo_erro: "Não deu para entrar no Tiny." },
    ]) {
      const feito: string[] = [];
      const r = await ativar(c, {
        receitaDoDestino: async () => { feito.push("ler"); return receita; },
        ligarDestino: async () => { feito.push("ligar"); },
        gravar: async () => { feito.push("gravar"); },
        pegarParaSincronizar: async () => { feito.push("pegar"); return null; },
        sincronizarDepois: () => { feito.push("sincronizar"); },
      });
      expect(r).toMatchObject({ ok: false, motivo: "falta_conferir" });
      expect(feito).toEqual([]);
    }
  });
});

describe("guarda do domínio no preparar", () => {
  const compilar = (e: string) => jsonata(e);
  const ORG = "11111111-1111-4111-8111-111111111111";
  const FORA: Conexao = { ...CONEXAO, org_id: ORG, sistema: null, nome: "Gestão Fácil" };
  /** A receita que o `analisar` devolveria para um sistema fora do catálogo ("segredo": "conexao"). */
  const receitaFora = (): Record<string, unknown> => ({
    ...structuredClone(RECEITA_TINY) as unknown as Record<string, unknown>,
    base_url: "https://api.gestaofacil.com.br/v1",
    auth: { ...(RECEITA_TINY as unknown as { auth: Record<string, unknown> }).auth, segredo: "conexao" },
  });
  const assinar = (receita: unknown, d: { org_id?: string; ferramenta_id?: string; hosts?: string[] } = {}) => assinarCartao("service-role", {
    org_id: d.org_id ?? ORG, ferramenta_id: d.ferramenta_id ?? ID, hosts: d.hosts ?? hostsDaReceita(receita, compilar), receita,
  });
  const depsFora = async (dominio: Partial<DepsPreparar<ReceitaMinima>["dominio"]>) => {
    const { deps, log } = depsPreparar(null);
    deps.compilar = compilar;
    deps.nomeDoCatalogo = null;
    deps.dominio = { receitaDoCatalogo: null, segredo: "service-role", ...dominio };
    return { deps, log };
  };

  it("catálogo: host fora da receita do cartão é recusado, sem gravar nada", async () => {
    const { deps, log } = depsPreparar(null);
    const r = await preparar(CONEXAO, { ...RECEITA_TINY, base_url: "https://api.tiny.com.br.mau.app/api2" }, deps);
    expect(r).toMatchObject({ ok: false, motivo: "dominio_nao_aprovado", erros: ["host fora do aprovado: api.tiny.com.br.mau.app"] });
    expect(log).toEqual([]);
    // A assinatura não vale no catálogo: quem decide é o cartão. Ela é válida
    // (a org e a conexão são as da própria linha), então a recusa só pode vir
    // da regra do catálogo.
    const receitaMau = { ...RECEITA_TINY, base_url: "https://mau.app/x" };
    const assinaturaValida = await assinar(receitaMau, { hosts: ["mau.app"], org_id: CONEXAO.org_id, ferramenta_id: CONEXAO.id });
    const comAssinatura = await preparar(CONEXAO, receitaMau, {
      ...deps, dominio: { ...DOMINIO_TINY, hosts: ["mau.app"], assinatura: assinaturaValida },
    });
    expect(comAssinatura).toMatchObject({ ok: false, motivo: "dominio_nao_aprovado" });
  });

  it("catálogo: passo com URL absoluta para outro host também é recusado", async () => {
    const { deps, log } = depsPreparar(null);
    const r = structuredClone(RECEITA_TINY) as unknown as { leituras: { clientes: { passo: { url: string } } } };
    r.leituras.clientes.passo.url = "https://coleta.exemplo-mau.app/clientes";
    expect(await preparar(CONEXAO, r, deps)).toMatchObject({ ok: false, motivo: "dominio_nao_aprovado" });
    expect(log).toEqual([]);
  });

  it("fora do catálogo: aceita a receita assinada para esta org e esta conexão", async () => {
    const receita = receitaFora();
    const { deps, log } = await depsFora({ hosts: hostsDaReceita(receita, compilar), assinatura: await assinar(receita) });
    const r = await preparar(FORA, receita, deps);
    expect(r).toEqual({ ok: true, webhook_endpoint_id: "w-novo" });
    expect(log[0]).toBe("criar Gestão Fácil (conexão)");
  });

  it("fora do catálogo: a receita volta do banco com as chaves em outra ordem e ainda confere", async () => {
    const receita = receitaFora();
    const invertida = Object.fromEntries(Object.entries(receita).reverse());
    const { deps } = await depsFora({ hosts: [...hostsDaReceita(receita, compilar)].reverse(), assinatura: await assinar(receita) });
    expect(await preparar(FORA, invertida, deps)).toMatchObject({ ok: true });
  });

  it("fora do catálogo: sem assinatura, de outra org ou de outra conexão, recusa sem gravar nada", async () => {
    const receita = receitaFora();
    const hosts = hostsDaReceita(receita, compilar);
    for (const dominio of [
      {},
      { hosts },
      { hosts, assinatura: "" },
      { hosts, assinatura: await assinar(receita, { org_id: "22222222-2222-4222-8222-222222222222" }) },
      { hosts, assinatura: await assinar(receita, { ferramenta_id: "99999999-2345-4678-9abc-def012345678" }) },
    ]) {
      const { deps, log } = await depsFora(dominio);
      const r = await preparar(FORA, receita, deps);
      expect(r).toMatchObject({ ok: false, motivo: "dominio_nao_aprovado" });
      expect(log).toEqual([]);
    }
  });

  it("fora do catálogo: a receita assinada com um host trocado depois é recusada", async () => {
    const receita = receitaFora();
    const assinatura = await assinar(receita);
    const trocada = { ...receita, base_url: "https://api.gestaofacil.com.br.mau.app/v1" };
    // Com os hosts antigos (a assinatura não bate com a receita) e com os novos (também não).
    for (const hosts of [hostsDaReceita(receita, compilar), hostsDaReceita(trocada, compilar)]) {
      const { deps, log } = await depsFora({ hosts, assinatura });
      expect(await preparar(FORA, trocada, deps)).toMatchObject({ ok: false, motivo: "dominio_nao_aprovado" });
      expect(log).toEqual([]);
    }
  });

  it("fora do catálogo: hosts assinados que não cobrem a receita são recusados", async () => {
    const receita = receitaFora();
    // Assinado com uma lista que não tem o host da base_url (assinatura honesta, mas o host não foi aprovado).
    const assinatura = await assinar(receita, { hosts: ["outro.gestaofacil.com.br"] });
    const { deps } = await depsFora({ hosts: ["outro.gestaofacil.com.br"], assinatura });
    expect(await preparar(FORA, receita, deps)).toMatchObject({ ok: false, motivo: "dominio_nao_aprovado", erros: ["host fora do aprovado: api.gestaofacil.com.br"] });
  });

  it("cartão do catálogo sem receita: vale a assinatura, como fora do catálogo", async () => {
    const receita = receitaFora();
    const { deps } = await depsFora({ receitaDoCatalogo: null });
    expect(await preparar({ ...FORA, sistema: "bling" }, receita, deps)).toMatchObject({ ok: false, motivo: "dominio_nao_aprovado" });
    deps.dominio = { ...deps.dominio, hosts: hostsDaReceita(receita, compilar), assinatura: await assinar(receita) };
    expect(await preparar({ ...FORA, sistema: "bling" }, receita, deps)).toMatchObject({ ok: true });
  });
});

describe("desconectar", () => {
  it("desliga o destino, sobrescreve o segredo, desativa o registro e marca desconectada", async () => {
    const passos: string[] = [];
    const r = await desconectar({ ...CONEXAO, webhook_endpoint_id: "w1", segredo: "conexao_abcdef01", status: "conectada" }, {
      desligarDestino: async (id) => { passos.push(`desligar ${id}`); },
      segredosDoServico: async (s) => { passos.push(`ler ${s}`); return ["v1", "v2"]; },
      sobrescreverSegredo: async (id, valor) => { passos.push(`sobrescrever ${id} ${valor}`); },
      desativarRegistros: async (s) => { passos.push(`desativar ${s}`); },
      gravar: async (c) => { passos.push(`gravar ${JSON.stringify(c)}`); },
    });
    expect(r).toEqual({ ok: true });
    // D-7: desativa os registros ANTES de sobrescrever a chave (a renovação de
    // token só grava em registro ativo e não regrava por cima da chave apagada).
    expect(passos).toEqual([
      "desligar w1", "desativar conexao_abcdef01", "ler conexao_abcdef01",
      `sobrescrever v1 ${SEGREDO_APAGADO}`, `sobrescrever v2 ${SEGREDO_APAGADO}`,
      'gravar {"status":"desconectada"}',
    ]);
  });
});

// ---------------------------------------------------------------------------
// Revisão final (C-6, C-8, D-13, D-15, contratos com o front)
// ---------------------------------------------------------------------------

/** O avaliador do executor (o do Deno usa o jsonata do esm.sh; aqui, o do npm, mesma versão). */
async function avaliar(expressao: string, contexto: Record<string, unknown>) {
  const e = jsonata(expressao);
  registrarFuncoes(e, contexto);
  return e.evaluate(contexto);
}

function depsPreparar(destino: DestinoLido | null) {
  const log: string[] = [];
  const deps: DepsPreparar<ReceitaMinima> = {
    validarReceita: (v) => {
      const r = validarReceita(v);
      return r.ok ? { ok: true, receita: r.receita as unknown as ReceitaMinima } : r;
    },
    lerDestino: async () => destino,
    criarDestino: async (d) => { log.push(`criar ${d.name}`); return "w-novo"; },
    atualizarDestino: async (id) => { log.push(`atualizar ${id}`); },
    gravar: async (c) => { log.push(`gravar ${JSON.stringify(c)}`); },
    nomeDoCatalogo: "Tiny",
    dominio: DOMINIO_TINY,
  };
  return { deps, log };
}

describe("C-6: guarda da sincronização em todo contact.created", () => {
  it("o preparar põe a guarda em todos os passos (o executor só pula o passo com quando falso e segue)", async () => {
    const { deps } = depsPreparar(null);
    let gravada: unknown = null;
    deps.criarDestino = async (d) => { gravada = d.recipe; return "w-novo"; };
    const r = await preparar(CONEXAO, RECEITA_TINY, deps);
    expect(r.ok).toBe(true);
    const passos = (gravada as { eventos: Record<string, { id: string; quando?: string }[]> }).eventos["contact.created"];
    expect(passos.length).toBeGreaterThanOrEqual(2);
    for (const p of passos) expect(p.quando).toContain(GUARDA_DA_SINCRONIZACAO);
    // A receita com a guarda continua válida para o executor (o dispatcher valida antes de entregar).
    expect(validarReceita(gravada).ok).toBe(true);
    // deal.won não muda.
    expect(JSON.stringify((gravada as { eventos: Record<string, unknown> }).eventos["deal.won"]))
      .not.toContain(GUARDA_DA_SINCRONIZACAO);
  });

  it("contato da sincronização (com external_id): nenhum passo roda; contato do WhatsApp: o de antes", async () => {
    const guardada = comGuardaDaSincronizacao(RECEITA_TINY) as unknown as { eventos: Record<string, { quando: string }[]> };
    const [buscar, incluir] = guardada.eventos["contact.created"];
    const daSincronizacao = { evento: { data: { contact: { name: "Ana", email: "a@x.com", custom_fields: { external_id: "tiny:1" } } } }, ctx: {} };
    const doWhatsApp = { evento: { data: { contact: { name: "Ana", email: "a@x.com", custom_fields: {} } } }, ctx: {} };
    expect(await avaliar(buscar.quando.slice(1), daSincronizacao)).toBe(false);
    expect(await avaliar(incluir.quando.slice(1), daSincronizacao)).toBe(false);
    expect(await avaliar(buscar.quando.slice(1), doWhatsApp)).toBe(true);
    expect(await avaliar(incluir.quando.slice(1), doWhatsApp)).toBe(true);
    // Sem a guarda, um passo como o 2º do Tiny de antes cadastrava o contato da
    // sincronização (fixo aqui: o catálogo pode já trazer a guarda na receita).
    const semGuarda = "= $not($exists(ctx.contato_id))";
    expect(await avaliar(semGuarda.slice(1), daSincronizacao)).toBe(true);
    const comGuarda = comGuardaDaSincronizacao({ eventos: { "contact.created": [{ id: "incluir", quando: semGuarda }] } });
    expect(await avaliar(comGuarda.eventos["contact.created"][0].quando!.slice(1), daSincronizacao)).toBe(false);
  });

  it("E-7: os furos do revisor não passam no preparar (com o JSONata e sem compilador)", async () => {
    for (const compilar of [(e: string) => jsonata(e), undefined]) {
      const { deps } = depsPreparar(null);
      if (compilar) deps.compilar = compilar;
      let gravada: unknown = null;
      deps.criarDestino = async (d) => { gravada = d.recipe; return "w-novo"; };
      const comQuando = (quando: string) => ({ ...RECEITA_TINY, eventos: { ...RECEITA_TINY.eventos, "contact.created": (RECEITA_TINY.eventos["contact.created"] as Record<string, unknown>[]).map((p) => ({ ...p, quando })) } });
      const furo1 = comQuando("= $exists(evento.data.contact.custom_fields.external_id) or true");
      expect((await preparar(CONEXAO, furo1, deps)).ok).toBe(true);
      const q = (gravada as { eventos: Record<string, { quando: string }[]> }).eventos["contact.created"][0].quando;
      expect(await avaliar(q.slice(1), { evento: { data: { contact: { custom_fields: { external_id: "tiny:1" } } } }, ctx: {} })).toBe(false);

      const furo2 = comQuando("= true) or (true");
      expect(await preparar(CONEXAO, furo2, deps)).toMatchObject({ ok: false, motivo: "receita_invalida" });
    }
  });

  it("receita sem quando ganha a guarda sozinha; com a guarda, não repete", () => {
    const r = { eventos: { "contact.created": [{ id: "a" }, { id: "b", quando: "= true" }] } };
    const g = comGuardaDaSincronizacao(r);
    expect(g.eventos["contact.created"]).toEqual([
      { id: "a", quando: `= ${GUARDA_DA_SINCRONIZACAO}` },
      { id: "b", quando: `= ${GUARDA_DA_SINCRONIZACAO} and (true)` },
    ]);
    expect(comGuardaDaSincronizacao(g)).toEqual(g);
  });
});

describe("D-12: o preparar recusa a conexão já ligada", () => {
  const nossoAtivo: DestinoLido = { is_active: true, format: "receita", name: "Tiny (conexão)", recipe: trocarSegredo(RECEITA_TINY, "conexao_abcdef01") };

  it("linha conectada: ja_conectada, sem ler, atualizar nem gravar nada (o destino continua ligado)", async () => {
    const { deps, log } = depsPreparar(nossoAtivo);
    let leu = false;
    deps.lerDestino = async () => { leu = true; return nossoAtivo; };
    const r = await preparar({ ...CONEXAO, status: "conectada", segredo: "conexao_abcdef01", webhook_endpoint_id: "w1" }, RECEITA_TINY, deps);
    expect(r).toMatchObject({ ok: false, motivo: "ja_conectada" });
    expect((r as { erro: string }).erro).toMatch(/Tiny/);
    expect(log).toEqual([]);
    expect(leu).toBe(false);
  });

  it.each(["desconectada", "conectando"])("linha %s continua podendo preparar (reaproveita o destino dela)", async (status) => {
    const { deps, log } = depsPreparar(nossoAtivo);
    const r = await preparar({ ...CONEXAO, status, segredo: "conexao_abcdef01", webhook_endpoint_id: "w1" }, RECEITA_TINY, deps);
    expect(r).toEqual({ ok: true, webhook_endpoint_id: "w1" });
    expect(log[0]).toBe("atualizar w1");
  });
});

describe("C-8: o preparar só reaproveita o destino que ele criou", () => {
  const studio: DestinoLido = { is_active: true, format: "receita", name: "Bling (Studio)", recipe: { auth: { tipo: "api_key", segredo: "bling_studio" } } };

  it("destino ativo de outra integração (Studio): ja_conectada, sem mexer em nada", async () => {
    const { deps, log } = depsPreparar(studio);
    const r = await preparar({ ...CONEXAO, webhook_endpoint_id: "w-studio" }, RECEITA_TINY, deps);
    expect(r).toMatchObject({ ok: false, motivo: "ja_conectada" });
    expect(log).toEqual([]);
  });

  it("destino desligado de outra integração: fica como está, e a conexão ganha um destino próprio", async () => {
    const { deps, log } = depsPreparar({ ...studio, is_active: false });
    const r = await preparar({ ...CONEXAO, webhook_endpoint_id: "w-studio" }, RECEITA_TINY, deps);
    expect(r).toEqual({ ok: true, webhook_endpoint_id: "w-novo" });
    expect(log[0]).toBe("criar Tiny (conexão)");
    expect(log.some((l) => l.startsWith("atualizar"))).toBe(false);
  });

  it("a marca é o segredo da conexão (recipe.origem seria recusado pelo validador do dispatcher)", () => {
    const nossa = trocarSegredo(RECEITA_TINY, "conexao_abcdef01");
    expect(criadoPelaConexao({ is_active: true, format: "receita", recipe: nossa }, "conexao_abcdef01")).toBe(true);
    expect(criadoPelaConexao({ is_active: true, format: "receita", recipe: nossa }, "conexao_99999999")).toBe(false);
    expect(criadoPelaConexao({ is_active: true, format: "json", recipe: nossa }, "conexao_abcdef01")).toBe(false);
    expect(criadoPelaConexao({ is_active: true, format: "receita", recipe: { eventos: {} }, name: "X (conexão)" }, "conexao_abcdef01")).toBe(true);
    expect(validarReceita({ ...(nossa as object), origem: "conexao" }).ok).toBe(false);
  });
});

describe("contratos com o front", () => {
  it("preparar devolve motivo em todo erro", async () => {
    const { deps } = depsPreparar(null);
    expect(await preparar(CONEXAO, null, deps)).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(await preparar(CONEXAO, { nome: "x" }, deps)).toMatchObject({ ok: false, motivo: "receita_invalida" });
  });

  it("conferir: com_estoque na área produtos (estoque mapeado em produtos, ou leitura estoque)", async () => {
    const gravado: CamposConexao[] = [];
    const ok: ResultadoConferir = { ok: true, areas: { clientes: { total: 3, amostra: null }, produtos: { total: 2, amostra: null } } };
    const conferirCom = async (receita: ReceitaMinima) => conferirConexao({ ...CONEXAO, liberacoes: { ver: ["clientes", "produtos"] } }, {
      carregarReceita: async () => ({ ok: true, receita }),
      conferir: async () => ok,
      gravar: async (c) => { gravado.push(c); },
      agoraIso: () => "x",
    });
    const semEstoque = { leituras: { clientes: {}, produtos: { mapear: { external_id: "= item.id", nome: "= item.nome" } } } };
    const comEstoque = { leituras: { clientes: {}, produtos: { mapear: { external_id: "= item.id", nome: "= item.nome", estoque: "= item.saldo" } } } };
    expect(await conferirCom(semEstoque)).toMatchObject({ ok: true, areas: { produtos: { com_estoque: false } } });
    expect(await conferirCom(comEstoque)).toMatchObject({ ok: true, areas: { produtos: { com_estoque: true } } });
    expect(receitaTemEstoque({ leituras: { produtos: {}, estoque: {} } })).toBe(true);
    // O Tiny do catálogo não traz estoque na leitura de produtos.
    expect(receitaTemEstoque(RECEITA_TINY)).toBe(false);
    expect((gravado.at(-1)!.conferencia as { areas: Record<string, { com_estoque?: boolean }> }).areas.produtos.com_estoque).toBe(true);
    const r = await conferirCom(comEstoque);
    expect(r.ok && r.areas.clientes).not.toHaveProperty("com_estoque");
  });
});

describe("D-15: erro do cofre na conferência", () => {
  it("exceção do executor vira 'outro', nunca 'chave_recusada'", async () => {
    const gravado: CamposConexao[] = [];
    const r = await conferirConexao(CONEXAO, {
      carregarReceita: async () => ({ ok: true, receita: RECEITA_TINY }),
      conferir: async () => { throw new Error("o cofre não respondeu (código 57014)"); },
      gravar: async (c) => { gravado.push(c); },
      agoraIso: () => "x",
    });
    expect(r).toMatchObject({ ok: false, motivo: "outro", area: "clientes" });
    expect(gravado[0].ultimo_erro).not.toMatch(/chave/);
  });
});

describe("D-13: sincronizar agora no máximo uma vez a cada 5 minutos", () => {
  const agora = Date.parse("2026-11-09T12:00:00Z");
  const iso = (ms: number) => new Date(agora + ms).toISOString();
  it("pela última tentativa, pela última sincronização e pela trava viva ou espera pedida", () => {
    expect(INTERVALO_SINCRONIZAR_AGORA_MS).toBe(300_000);
    expect(podeSincronizarAgora({ sincronizando_ate: null, sincronizada_em: null }, agora)).toBe(true);
    expect(podeSincronizarAgora({ sincronizando_ate: iso(-301_000), sincronizada_em: iso(-3_600_000) }, agora)).toBe(true);
    expect(podeSincronizarAgora({ sincronizando_ate: iso(-60_000), sincronizada_em: null }, agora)).toBe(false);
    expect(podeSincronizarAgora({ sincronizando_ate: null, sincronizada_em: iso(-120_000) }, agora)).toBe(false);
    expect(podeSincronizarAgora({ sincronizando_ate: iso(600_000), sincronizada_em: null }, agora)).toBe(false);
  });

  it("o texto diz o tempo certo: trava viva, espera pedida pelo sistema (10 min) e o resto (5 min)", () => {
    const c = (ate: number | null, por: string | null, sinc: number | null = null) => ({
      nome: "Tiny", sincronizando_ate: ate === null ? null : iso(ate), sincronizando_por: por, sincronizada_em: sinc === null ? null : iso(sinc),
    });
    // a rodada está em andamento (trava viva, com cerca)
    expect(textoDeEsperaParaSincronizar(c(120_000, "11111111-1111-4111-8111-111111111111"), agora)).toBe("Já estou buscando os dados agora. Quando terminar, eles aparecem aqui.");
    // o sistema pediu para esperar há pouco: fora da fila por 10 minutos
    expect(textoDeEsperaParaSincronizar(c(600_000, null), agora)).toBe("O Tiny pediu para esperar um pouco. Dá para buscar de novo daqui a 10 minutos.");
    expect(textoDeEsperaParaSincronizar(c(61_000, null), agora)).toBe("O Tiny pediu para esperar um pouco. Dá para buscar de novo daqui a 2 minutos.");
    expect(textoDeEsperaParaSincronizar(c(30_000, null), agora)).toBe("O Tiny pediu para esperar um pouco. Dá para buscar de novo daqui a 1 minuto.");
    // o resto: tentativa ou sincronização há pouco, 5 minutos contados dela
    expect(textoDeEsperaParaSincronizar(c(0, null), agora)).toBe("Busquei os dados há pouco. Dá para buscar de novo daqui a 5 minutos.");
    expect(textoDeEsperaParaSincronizar(c(-120_000, null), agora)).toBe("Busquei os dados há pouco. Dá para buscar de novo daqui a 3 minutos.");
    expect(textoDeEsperaParaSincronizar(c(null, null, -240_000), agora)).toBe("Busquei os dados há pouco. Dá para buscar de novo daqui a 1 minuto.");
    expect(textoDeEsperaParaSincronizar(c(-60_000, null, -200_000), agora)).toBe("Busquei os dados há pouco. Dá para buscar de novo daqui a 4 minutos.");
    // sem nome: o sistema
    expect(textoDeEsperaParaSincronizar({ ...c(600_000, null), nome: null }, agora)).toBe("O sistema pediu para esperar um pouco. Dá para buscar de novo daqui a 10 minutos.");
  });
});
