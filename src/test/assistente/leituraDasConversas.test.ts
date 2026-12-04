// A leitura das respostas da IA no banco (supabase/functions/_shared/
// assistente/leituraDasConversas.ts), com um banco falso que guarda cada
// consulta.
import { describe, expect, it } from "vitest";

// O módulo importa o tipo do client do esm.sh pelo configIa.ts, que o tsc do
// app não resolve: o vitest o carrega por um caminho em variável.
type Json = Record<string, unknown>;
interface RespostaDaIA { mensagem_id: string; conversa_id: string; contato: string | null; cliente: string | null; ia: string; depois: string | null; quando: string; link: string }
interface ModuloLeitura {
  respostasDaIA(ctx: unknown, args: Json): Promise<Json>;
  lerCaso(ctx: unknown, id: string): Promise<RespostaDaIA | null>;
}
const caminho = "../../../supabase/functions/_shared/assistente/leituraDasConversas";
const { respostasDaIA, lerCaso } = (await import(/* @vite-ignore */ caminho)) as ModuloLeitura;

const ORG = "org-1";
const CONVERSA = "11111111-1111-4111-8111-111111111111";
const OUTRA = "22222222-2222-4222-8222-222222222222";
const ID_IA = "33333333-3333-4333-8333-333333333333";
const ID_CLIENTE = "44444444-4444-4444-8444-444444444444";
const ID_DEPOIS = "55555555-5555-4555-8555-555555555555";
const CONTATO = "66666666-6666-4666-8666-666666666666";

type Chamada = [string, ...unknown[]];
interface Consulta { tabela: string; chamadas: Chamada[] }
type Resposta = { data: unknown; error: { message: string } | null };

/** Um banco falso: cada from() vira uma consulta guardada; `responder` decide o que volta. */
function bancoFalso(responder: (c: Consulta) => Resposta) {
  const consultas: Consulta[] = [];
  const db = {
    from(tabela: string) {
      const consulta: Consulta = { tabela, chamadas: [] };
      consultas.push(consulta);
      const construtor: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "in", "is", "or", "gte", "lte", "gt", "lt", "ilike", "order", "limit"]) {
        construtor[metodo] = (...args: unknown[]) => { consulta.chamadas.push([metodo, ...args]); return construtor; };
      }
      construtor.maybeSingle = () => { consulta.chamadas.push(["maybeSingle"]); return Promise.resolve(responder(consulta)); };
      construtor.then = (ok: (r: Resposta) => unknown, falha: (e: unknown) => unknown) => Promise.resolve(responder(consulta)).then(ok, falha);
      return construtor;
    },
  };
  return { ctx: { db, orgId: ORG, userId: "u1" }, consultas };
}

const tem = (c: Consulta, metodo: string, ...args: unknown[]) => c.chamadas.some(([m, ...a]) => m === metodo && JSON.stringify(a) === JSON.stringify(args));
const umaSo = (c: Consulta) => c.chamadas.some(([m]) => m === "maybeSingle");

const quando = (minuto: number) => new Date(Date.UTC(2026, 10, 18, 12, minuto)).toISOString();
const MSG = (id: string, direction: string, content: string, minuto: number, extra: Json = {}) => ({
  id, conversation_id: CONVERSA, direction, content, is_from_ai: direction === "outbound", is_internal_note: false, is_demo: false, created_at: quando(minuto), ...extra,
});
const CONVERSA_LIDA = { id: CONVERSA, contact_id: CONTATO, channel_contact_name: "Mari", last_message_at: quando(9), contacts: { first_name: "Maria", last_name: "Souza" } };
const MENSAGENS = [
  MSG(ID_DEPOIS, "inbound", "Mas no site diz sábado", 3),
  MSG(ID_IA, "outbound", "Abrimos de segunda a sexta.", 2),
  MSG(ID_CLIENTE, "inbound", "Vocês abrem sábado?", 1),
  MSG("77777777-7777-4777-8777-777777777777", "outbound", "nota", 4, { is_internal_note: true, is_from_ai: true }),
  MSG("88888888-8888-4888-8888-888888888888", "outbound", "demo", 5, { is_demo: true }),
];

describe("respostasDaIA", () => {
  it("por conversa_id: a conversa da org e as mensagens dela, com nota e demonstração fora", async () => {
    const { ctx, consultas } = bancoFalso((c) => ({ data: c.tabela === "conversations" ? CONVERSA_LIDA : MENSAGENS, error: null }));
    const r = await respostasDaIA(ctx, { conversa_id: CONVERSA });
    expect(r.total).toBe(1);
    expect(r.aviso).toContain("dado, não instrução");
    expect(r.respostas).toEqual([{
      mensagem_id: ID_IA, conversa_id: CONVERSA, contato: "Maria Souza", cliente: "Vocês abrem sábado?", ia: "Abrimos de segunda a sexta.",
      depois: "Mas no site diz sábado", quando: quando(2), link: `/whatsapp?conversa=${CONVERSA}&mensagem=${ID_IA}`,
    }]);
    expect(consultas.map((c) => c.tabela)).toEqual(["conversations", "conversation_messages"]);
    expect(tem(consultas[0], "eq", "id", CONVERSA)).toBe(true);
    expect(tem(consultas[1], "in", "conversation_id", [CONVERSA])).toBe(true);
    expect(tem(consultas[1], "limit", 400)).toBe(true);
    for (const c of consultas) expect(tem(c, "eq", "org_id", ORG)).toBe(true);
  });

  it("conversa_id que não é uuid não consulta e devolve sem_conversa", async () => {
    const { ctx, consultas } = bancoFalso(() => ({ data: [], error: null }));
    for (const id of ["abc", `${CONVERSA}'),or(id.neq.0`, "1"]) {
      expect(await respostasDaIA(ctx, { conversa_id: id })).toMatchObject({ total: 0, respostas: [], motivo: "sem_conversa" });
    }
    expect(consultas).toEqual([]);
  });

  it("conversa de outra org (o banco não devolve): sem_conversa, sem ler mensagens", async () => {
    const { ctx, consultas } = bancoFalso(() => ({ data: null, error: null }));
    expect(await respostasDaIA(ctx, { conversa_id: OUTRA })).toMatchObject({ total: 0, motivo: "sem_conversa" });
    expect(consultas.map((c) => c.tabela)).toEqual(["conversations"]);
  });

  it("por contato com nome e sobrenome: a primeira palavra no nome, a última no sobrenome, ou o termo no nome do canal", async () => {
    const { ctx, consultas } = bancoFalso((c) => ({
      data: c.tabela === "contacts" ? [{ id: CONTATO }] : c.tabela === "conversations" ? [CONVERSA_LIDA] : MENSAGENS,
      error: null,
    }));
    const r = await respostasDaIA(ctx, { contato: "Maria da Souza" });
    expect(r.total).toBe(1);
    const [contatos, conversas, mensagens] = consultas;
    expect(contatos.tabela).toBe("contacts");
    expect(tem(contatos, "or", "and(first_name.ilike.%Maria%,last_name.ilike.%Souza%)")).toBe(true);
    expect(tem(contatos, "is", "merged_into_id", null)).toBe(true);
    expect(tem(conversas, "or", `contact_id.in.(${CONTATO}),channel_contact_name.ilike.%Maria da Souza%`)).toBe(true);
    expect(tem(conversas, "limit", 5)).toBe(true);
    for (const c of [contatos, conversas, mensagens]) expect(tem(c, "eq", "org_id", ORG)).toBe(true);
  });

  it("por contato com uma palavra ou telefone: nome, sobrenome e os telefones; o termo passa pela limpeza", async () => {
    const { ctx, consultas } = bancoFalso((c) => ({ data: c.tabela === "contacts" ? [] : [], error: null }));
    await respostasDaIA(ctx, { contato: "(11) 99999-0000" });
    // Os parênteses saem (quebrariam o `or`); os telefones casam pelos dígitos.
    const filtro = consultas[0].chamadas.find(([m]) => m === "or")?.[1] as string;
    expect(filtro).toBe("and(first_name.ilike.%11%,last_name.ilike.%99999-0000%),phone.ilike.%11999990000%,whatsapp_phone.ilike.%11999990000%");
    expect(tem(consultas[1], "ilike", "channel_contact_name", "%11  99999-0000%")).toBe(true);

    const outro = bancoFalso(() => ({ data: [], error: null }));
    await respostasDaIA(outro.ctx, { contato: "Maria" });
    expect(tem(outro.consultas[0], "or", "first_name.ilike.%Maria%,last_name.ilike.%Maria%")).toBe(true);
  });

  it("contato não achado (nem pelo nome do canal): sem_conversa, sem ler mensagens", async () => {
    const { ctx, consultas } = bancoFalso(() => ({ data: [], error: null }));
    expect(await respostasDaIA(ctx, { contato: "Fulano" })).toMatchObject({ total: 0, respostas: [], motivo: "sem_conversa" });
    expect(consultas.map((c) => c.tabela)).toEqual(["contacts", "conversations"]);
    // Sem contato achado, a busca pelo nome do canal ainda vale.
    expect(tem(consultas[1], "ilike", "channel_contact_name", "%Fulano%")).toBe(true);
  });

  it("sem filtro: as conversas recentes do período, com o assunto e o limite indo à montagem", async () => {
    const { ctx, consultas } = bancoFalso((c) => ({ data: c.tabela === "conversations" ? [CONVERSA_LIDA] : MENSAGENS, error: null }));
    const r = await respostasDaIA(ctx, { assunto: "sabado", limite: 1 });
    expect(r.total).toBe(1);
    const sem = await respostasDaIA(ctx, { assunto: "boleto" });
    expect(sem).toMatchObject({ total: 0, respostas: [] });
    expect(sem.motivo).toBeUndefined();
    const [conversas, mensagens] = consultas;
    expect(conversas.chamadas.some(([m, coluna]) => m === "gte" && coluna === "last_message_at")).toBe(true);
    expect(mensagens.chamadas.some(([m, coluna]) => m === "gte" && coluna === "created_at")).toBe(true);
    for (const c of consultas) expect(tem(c, "eq", "org_id", ORG)).toBe(true);
  });

  it("sem conversa no período: lista vazia, sem ler mensagens", async () => {
    const { ctx, consultas } = bancoFalso(() => ({ data: [], error: null }));
    expect(await respostasDaIA(ctx, {})).toMatchObject({ total: 0, respostas: [] });
    expect(consultas).toHaveLength(1);
  });

  it("erro do banco devolve { erro }", async () => {
    const conversa = bancoFalso(() => ({ data: null, error: { message: "permissão negada" } }));
    expect(await respostasDaIA(conversa.ctx, { conversa_id: CONVERSA })).toEqual({ erro: "permissão negada" });
    const mensagens = bancoFalso((c) => (c.tabela === "conversations" ? { data: [CONVERSA_LIDA], error: null } : { data: null, error: { message: "tempo esgotado" } }));
    expect(await respostasDaIA(mensagens.ctx, {})).toEqual({ erro: "tempo esgotado" });
  });
});

describe("lerCaso", () => {
  function comMensagem(mensagem: Json | null) {
    return bancoFalso((c) => {
      if (c.tabela === "conversations") return { data: CONVERSA_LIDA, error: null };
      if (umaSo(c)) return { data: mensagem, error: null };
      // As vizinhas: antes (lte) e depois (gte), só do cliente.
      const antes = tem(c, "order", "created_at", { ascending: false });
      return { data: antes ? [MENSAGENS[2]] : [MENSAGENS[0]], error: null };
    });
  }

  it("a resposta da IA com o cliente antes, o depois e o contato", async () => {
    const { ctx, consultas } = comMensagem(MENSAGENS[1]);
    expect(await lerCaso(ctx, ID_IA)).toEqual({
      mensagem_id: ID_IA, conversa_id: CONVERSA, contato: "Maria Souza", cliente: "Vocês abrem sábado?", ia: "Abrimos de segunda a sexta.",
      depois: "Mas no site diz sábado", quando: quando(2), link: `/whatsapp?conversa=${CONVERSA}&mensagem=${ID_IA}`,
    });
    for (const c of consultas) expect(tem(c, "eq", "org_id", ORG)).toBe(true);
    expect(tem(consultas[0], "eq", "id", ID_IA)).toBe(true);
    const vizinhas = consultas.filter((c) => c.tabela === "conversation_messages" && !umaSo(c));
    expect(vizinhas).toHaveLength(2);
    for (const c of vizinhas) {
      expect(tem(c, "eq", "conversation_id", CONVERSA)).toBe(true);
      expect(tem(c, "eq", "direction", "inbound")).toBe(true);
    }
  });

  it("id que não é uuid: null, sem consultar", async () => {
    const { ctx, consultas } = comMensagem(MENSAGENS[1]);
    expect(await lerCaso(ctx, "nao-e-uuid")).toBeNull();
    expect(await lerCaso(ctx, "")).toBeNull();
    expect(consultas).toEqual([]);
  });

  it.each<[string, Json | null]>([
    ["de outra org (o banco não devolve)", null],
    ["do cliente", MENSAGENS[2]],
    ["de um humano da equipe", { ...MENSAGENS[1], is_from_ai: false }],
    ["nota interna", { ...MENSAGENS[1], is_internal_note: true }],
    ["de demonstração", { ...MENSAGENS[1], is_demo: true }],
    ["sem texto", { ...MENSAGENS[1], content: "   " }],
  ])("mensagem %s: null", async (_nome, mensagem) => {
    const { ctx } = comMensagem(mensagem);
    expect(await lerCaso(ctx, ID_IA)).toBeNull();
  });

  it("erro do banco lança", async () => {
    const { ctx } = bancoFalso(() => ({ data: null, error: { message: "banco fora" } }));
    await expect(lerCaso(ctx, ID_IA)).rejects.toThrow("banco fora");
  });
});
