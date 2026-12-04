// Os pares de respostas da IA de atendimento (supabase/functions/_shared/
// assistente/conversasDaIa.ts): a montagem pura, sem banco.
import { describe, expect, it } from "vitest";
import {
  MAX_RESPOSTAS, MAX_TEXTO_DA_MENSAGEM, RESPOSTAS_PADRAO, montarRespostas, type MensagemLida,
} from "../../../supabase/functions/_shared/assistente/conversasDaIa";

const C1 = "c1";
const C2 = "c2";
let seq = 0;
function msg(conversa: string, direcao: "inbound" | "outbound", texto: string | null, minuto: number, extra: Partial<MensagemLida> = {}): MensagemLida {
  seq++;
  return {
    id: `m${String(seq).padStart(3, "0")}`,
    conversation_id: conversa,
    direction: direcao,
    content: texto,
    is_from_ai: direcao === "outbound",
    is_internal_note: false,
    is_demo: false,
    created_at: new Date(Date.UTC(2026, 10, 18, 12, minuto)).toISOString(),
    ...extra,
  };
}

describe("montarRespostas", () => {
  it("pareia a resposta da IA com o cliente antes e o depois, em várias conversas misturadas", () => {
    const a1 = msg(C1, "inbound", "Vocês abrem sábado?", 1);
    const b1 = msg(C2, "inbound", "Qual o prazo?", 2);
    const a2 = msg(C1, "outbound", "Abrimos de segunda a sexta.", 3);
    const b2 = msg(C2, "outbound", "O prazo é de 5 dias.", 4);
    const a3 = msg(C1, "inbound", "Mas no site diz sábado", 5);
    const a4 = msg(C1, "inbound", "Oi?", 6);
    // Fora de ordem: a montagem ordena por created_at.
    const r = montarRespostas([a4, b2, a2, a3, b1, a1], { [C1]: "Maria Souza" });
    expect(r).toEqual([
      {
        mensagem_id: b2.id, conversa_id: C2, contato: null, cliente: "Qual o prazo?", ia: "O prazo é de 5 dias.", depois: null,
        quando: b2.created_at, link: `/whatsapp?conversa=${C2}&mensagem=${b2.id}`,
      },
      {
        mensagem_id: a2.id, conversa_id: C1, contato: "Maria Souza", cliente: "Vocês abrem sábado?", ia: "Abrimos de segunda a sexta.",
        depois: "Mas no site diz sábado", quando: a2.created_at, link: `/whatsapp?conversa=${C1}&mensagem=${a2.id}`,
      },
    ]);
  });

  it("o cliente antes é a última inbound antes da resposta; sem nenhuma, null", () => {
    const r = montarRespostas([
      msg(C1, "outbound", "Olá! Sou a Ana.", 1),
      msg(C1, "inbound", "primeira", 2),
      msg(C1, "inbound", "segunda", 3),
      msg(C1, "outbound", "Resposta", 4),
    ], {});
    expect(r.map((p) => [p.ia, p.cliente, p.depois])).toEqual([
      ["Resposta", "segunda", null],
      ["Olá! Sou a Ana.", null, "primeira"],
    ]);
  });

  it("mensagem de humano (outbound sem is_from_ai) não é resposta da IA nem cliente", () => {
    const r = montarRespostas([
      msg(C1, "inbound", "pergunta", 1),
      msg(C1, "outbound", "resposta do vendedor", 2, { is_from_ai: false }),
      msg(C1, "outbound", "resposta da IA", 3),
    ], {});
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ ia: "resposta da IA", cliente: "pergunta" });
  });

  it.each<[string, Partial<MensagemLida>]>([
    ["demonstração", { is_demo: true }],
    ["nota interna", { is_internal_note: true }],
  ])("%s fica fora nos três papéis", (_nome, marca) => {
    const r = montarRespostas([
      msg(C1, "inbound", "cliente bom", 1),
      msg(C1, "inbound", "cliente marcado", 2, marca),
      msg(C1, "outbound", "IA marcada", 3, marca),
      msg(C1, "outbound", "IA boa", 4),
      msg(C1, "inbound", "depois marcado", 5, marca),
      msg(C1, "inbound", "depois bom", 6),
    ], {});
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ cliente: "cliente bom", ia: "IA boa", depois: "depois bom" });
  });

  it("mensagem vazia ou só com espaço fica fora nos três papéis", () => {
    const r = montarRespostas([
      msg(C1, "inbound", "pergunta", 1),
      msg(C1, "inbound", "   ", 2),
      msg(C1, "outbound", null, 3),
      msg(C1, "outbound", "  resposta  ", 4),
      msg(C1, "inbound", "", 5),
      msg(C1, "inbound", "reação", 6),
    ], {});
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ cliente: "pergunta", ia: "resposta", depois: "reação" });
  });

  it(`corta cada texto em ${MAX_TEXTO_DA_MENSAGEM} caracteres, terminando em "…"`, () => {
    const longo = "a".repeat(MAX_TEXTO_DA_MENSAGEM + 50);
    const exato = "b".repeat(MAX_TEXTO_DA_MENSAGEM);
    const [p] = montarRespostas([msg(C1, "inbound", longo, 1), msg(C1, "outbound", exato, 2), msg(C1, "inbound", longo, 3)], {});
    expect(p.cliente).toHaveLength(MAX_TEXTO_DA_MENSAGEM);
    expect(p.cliente?.endsWith("…")).toBe(true);
    expect(p.depois?.endsWith("…")).toBe(true);
    // No limite exato, nada é cortado.
    expect(p.ia).toBe(exato);
  });

  it("filtra por assunto sem acento e sem caixa, no cliente, na resposta ou no depois", () => {
    const lista = [
      msg(C1, "inbound", "Vocês abrem no SÁBADO?", 1),
      msg(C1, "outbound", "Abrimos sim.", 2),
      msg(C2, "inbound", "Qual o preço?", 3),
      msg(C2, "outbound", "R$ 50.", 4),
      msg(C2, "inbound", "E no sábado?", 5),
      msg(C1, "inbound", "Obrigado", 6),
      msg(C1, "outbound", "Até mais.", 7),
    ];
    expect(montarRespostas(lista, {}, { assunto: "sabado" }).map((p) => p.ia)).toEqual(["R$ 50.", "Abrimos sim."]);
    expect(montarRespostas(lista, {}, { assunto: "Preço" }).map((p) => p.ia)).toEqual(["R$ 50."]);
    expect(montarRespostas(lista, {}, { assunto: "  " })).toHaveLength(3);
  });

  it(`o limite: padrão ${RESPOSTAS_PADRAO}, teto ${MAX_RESPOSTAS} e mínimo 1`, () => {
    const lista: MensagemLida[] = [];
    for (let i = 0; i < 20; i++) lista.push(msg(C1, "inbound", `p${i}`, i * 2), msg(C1, "outbound", `r${i}`, i * 2 + 1));
    expect(montarRespostas(lista, {})).toHaveLength(RESPOSTAS_PADRAO);
    expect(montarRespostas(lista, {}, { limite: 100 })).toHaveLength(MAX_RESPOSTAS);
    expect(montarRespostas(lista, {}, { limite: 0 })).toHaveLength(RESPOSTAS_PADRAO);
    expect(montarRespostas(lista, {}, { limite: -3 })).toHaveLength(1);
    expect(montarRespostas(lista, {}, { limite: 3 }).map((p) => p.ia)).toEqual(["r19", "r18", "r17"]);
  });

  it("mais recentes primeiro; no empate de horário, o maior id primeiro", () => {
    const quando = new Date(Date.UTC(2026, 10, 18, 15)).toISOString();
    const antiga = msg(C1, "outbound", "antiga", 0);
    const r = montarRespostas([
      antiga,
      { ...msg(C1, "outbound", "x", 0), id: "a", created_at: quando },
      { ...msg(C2, "outbound", "y", 0), id: "b", created_at: quando },
    ], {});
    expect(r.map((p) => p.mensagem_id)).toEqual(["b", "a", antiga.id]);
  });

  it("lista vazia ou sem resposta da IA: nenhum par", () => {
    expect(montarRespostas([], {})).toEqual([]);
    expect(montarRespostas([msg(C1, "inbound", "oi", 1)], {})).toEqual([]);
  });
});
