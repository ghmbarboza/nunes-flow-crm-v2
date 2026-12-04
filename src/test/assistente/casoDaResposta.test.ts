// O caso do cursor na resposta da function assistente
// (supabase/functions/_shared/assistente/casoDaResposta.ts): só um par que o
// respostas_da_ia deste pedido trouxe, e só para admin (critério 7 de
// docs/spec-assistente-cursor.md).
import { describe, expect, it } from "vitest";
import {
  camposDaResposta, casoDaResposta, FERRAMENTA_DAS_RESPOSTAS, fraseDeReserva, paresDoResultado, respostaFinal,
  RESPOSTA_DA_PROPOSTA, RESPOSTA_DO_AJUSTE, RESPOSTA_DO_FATO, RESPOSTA_SEM_CAMINHO, RESPOSTA_VAZIA, type ParVisto,
} from "../../../supabase/functions/_shared/assistente/casoDaResposta";
import { AVISO_DAS_RESPOSTAS, montarRespostas, type MensagemLida } from "../../../supabase/functions/_shared/assistente/conversasDaIa";

// ferramentas.ts importa o esm.sh e o ai.ts (Deno), que o tsc do app não
// resolve: carregado por um caminho em variável, como em ferramentas.test.ts.
const caminhoDasFerramentas = "../../../supabase/functions/_shared/assistente/ferramentas";
const { FERRAMENTAS_DA_TELA_DE_IA, limparLinks } = (await import(/* @vite-ignore */ caminhoDasFerramentas)) as {
  FERRAMENTAS_DA_TELA_DE_IA: { name: string }[];
  limparLinks: (texto: string) => string;
};

const CONVERSA = "11111111-1111-4111-8111-111111111111";
const MENSAGEM = "22222222-2222-4222-8222-222222222222";
const OUTRA_CONVERSA = "33333333-3333-4333-8333-333333333333";
const OUTRA_MENSAGEM = "44444444-4444-4444-8444-444444444444";

const VISTAS: ParVisto[] = [
  { conversa_id: CONVERSA, mensagem_id: MENSAGEM },
  { conversa_id: OUTRA_CONVERSA, mensagem_id: OUTRA_MENSAGEM },
];
const link = (c: string, m: string) => `/whatsapp?conversa=${c}&mensagem=${m}`;

describe("casoDaResposta", () => {
  it("admin com o par visto neste pedido: devolve o caso", () => {
    const texto = `A IA respondeu isto: [ver a resposta](${link(CONVERSA, MENSAGEM)}). Foi isto?`;
    expect(casoDaResposta(texto, VISTAS, true)).toEqual({ conversa_id: CONVERSA, mensagem_id: MENSAGEM });
  });

  it("par fora das vistas (texto de cliente induzindo o modelo): null", () => {
    const estranha = "55555555-5555-4555-8555-555555555555";
    expect(casoDaResposta(`Veja ${link(estranha, MENSAGEM)}`, VISTAS, true)).toBeNull();
    // Os dois ids precisam ser do mesmo par: misturar pares vistos não vale.
    expect(casoDaResposta(`Veja ${link(CONVERSA, OUTRA_MENSAGEM)}`, VISTAS, true)).toBeNull();
    // Sem nada lido neste pedido, nada vale.
    expect(casoDaResposta(`Veja ${link(CONVERSA, MENSAGEM)}`, [], true)).toBeNull();
  });

  it("membro: null, mesmo com o par visto", () => {
    expect(casoDaResposta(`[ver](${link(CONVERSA, MENSAGEM)})`, VISTAS, false)).toBeNull();
  });

  it("texto sem link de mensagem: null", () => {
    expect(casoDaResposta("Não achei nenhuma resposta errada nos últimos 30 dias.", VISTAS, true)).toBeNull();
    expect(casoDaResposta("Abra [o WhatsApp](/whatsapp) e veja.", VISTAS, true)).toBeNull();
    expect(casoDaResposta("", VISTAS, true)).toBeNull();
  });

  it("mais de um par diferente no texto (o modelo perguntou qual foi): null, a pessoa escolhe primeiro", () => {
    const dois = `Primeira: [aqui](${link(OUTRA_CONVERSA, OUTRA_MENSAGEM)}). Segunda: [aqui](${link(CONVERSA, MENSAGEM)}). Qual foi?`;
    expect(casoDaResposta(dois, VISTAS, true)).toBeNull();
    // Um par que não foi visto também conta como outro par.
    const estranha = "55555555-5555-4555-8555-555555555555";
    expect(casoDaResposta(`[a](${link(CONVERSA, MENSAGEM)}) e [b](${link(estranha, MENSAGEM)})`, VISTAS, true)).toBeNull();
  });

  it("o mesmo par repetido (no rótulo e no destino, ou em caixa diferente) ainda é um caso só", () => {
    const esperado = { conversa_id: CONVERSA, mensagem_id: MENSAGEM };
    expect(casoDaResposta(`[${link(CONVERSA, MENSAGEM)}](${link(CONVERSA, MENSAGEM)})`, VISTAS, true)).toEqual(esperado);
    expect(casoDaResposta(`${link(CONVERSA, MENSAGEM)} e ${link(CONVERSA.toUpperCase(), MENSAGEM)}`, VISTAS, true)).toEqual(esperado);
  });

  it("id que não é uuid: null", () => {
    expect(casoDaResposta(`[ver](/whatsapp?conversa=abc&mensagem=${MENSAGEM})`, VISTAS, true)).toBeNull();
    expect(casoDaResposta(`[ver](/whatsapp?conversa=${CONVERSA}&mensagem=123)`, VISTAS, true)).toBeNull();
    // Uuid com sobra grudada (hexa ou hífen) também não é uuid.
    expect(casoDaResposta(`[ver](/whatsapp?conversa=${CONVERSA}a&mensagem=${MENSAGEM})`, VISTAS, true)).toBeNull();
    expect(casoDaResposta(`[ver](/whatsapp?conversa=${CONVERSA}-1&mensagem=${MENSAGEM})`, VISTAS, true)).toBeNull();
    expect(casoDaResposta(`[ver](/whatsapp?conversa=${CONVERSA}&mensagem=${MENSAGEM}0)`, VISTAS, true)).toBeNull();
    // Nem se a leitura trouxer um par que não é uuid: o id vai para a rota da tela.
    const vistasEstranhas: ParVisto[] = [{ conversa_id: "abc", mensagem_id: "123" }];
    expect(casoDaResposta("[ver](/whatsapp?conversa=abc&mensagem=123)", vistasEstranhas, true)).toBeNull();
    // Mesmo que o não-uuid seja o primeiro e haja um par bom depois.
    expect(casoDaResposta(`[a](/whatsapp?conversa=x&mensagem=y) [b](${link(CONVERSA, MENSAGEM)})`, VISTAS, true)).toBeNull();
  });

  it("com parâmetro faltando: null", () => {
    expect(casoDaResposta(`[ver](/whatsapp?mensagem=${MENSAGEM})`, VISTAS, true)).toBeNull();
    expect(casoDaResposta(`[ver](/whatsapp?conversa=${CONVERSA}&mensagem=)`, VISTAS, true)).toBeNull();
  });

  it("link só da conversa não é caso e é pulado", () => {
    const texto = `A conversa: [abrir](/whatsapp?conversa=${OUTRA_CONVERSA}). A resposta: [ver](${link(CONVERSA, MENSAGEM)}).`;
    expect(casoDaResposta(texto, VISTAS, true)).toEqual({ conversa_id: CONVERSA, mensagem_id: MENSAGEM });
  });

  it("aceita o link solto, em qualquer ordem e com pontuação no fim", () => {
    const esperado = { conversa_id: CONVERSA, mensagem_id: MENSAGEM };
    expect(casoDaResposta(`Veja ${link(CONVERSA, MENSAGEM)}.`, VISTAS, true)).toEqual(esperado);
    expect(casoDaResposta(`[ver](/whatsapp?mensagem=${MENSAGEM}&conversa=${CONVERSA})`, VISTAS, true)).toEqual(esperado);
    expect(casoDaResposta(`**${link(CONVERSA, MENSAGEM)}**`, VISTAS, true)).toEqual(esperado);
    expect(casoDaResposta(link(CONVERSA.toUpperCase(), MENSAGEM.toUpperCase()), VISTAS, true)).toEqual(esperado);
  });

  it("o id é lido do começo do valor, sem depender de limpar a pontuação", () => {
    const esperado = { conversa_id: CONVERSA, mensagem_id: MENSAGEM };
    for (const fim of ["!", "?)", ";", "...", "”", "»", ",e"]) {
      expect(casoDaResposta(`Veja ${link(CONVERSA, MENSAGEM)}${fim}`, VISTAS, true)).toEqual(esperado);
    }
    // A sobra depois do id da conversa também fica de fora.
    expect(casoDaResposta(`Veja /whatsapp?conversa=${CONVERSA}.&mensagem=${MENSAGEM}`, VISTAS, true)).toEqual(esperado);
  });

  it('a busca separa por "&" e por "&amp;" (o link que voltou escapado)', () => {
    const esperado = { conversa_id: CONVERSA, mensagem_id: MENSAGEM };
    expect(casoDaResposta(`Veja /whatsapp?conversa=${CONVERSA}&amp;mensagem=${MENSAGEM}`, VISTAS, true)).toEqual(esperado);
    expect(casoDaResposta(`[ver](/whatsapp?mensagem=${MENSAGEM}&amp;conversa=${CONVERSA})`, VISTAS, true)).toEqual(esperado);
  });

  it('":" e "|" podem vir colados antes do link (lista e tabela)', () => {
    const esperado = { conversa_id: CONVERSA, mensagem_id: MENSAGEM };
    expect(casoDaResposta(`Resposta:${link(CONVERSA, MENSAGEM)}`, VISTAS, true)).toEqual(esperado);
    expect(casoDaResposta(`| Ana |${link(CONVERSA, MENSAGEM)}|`, VISTAS, true)).toEqual(esperado);
  });

  it("link com host, de qualquer site, não vira caso (o respostas_da_ia devolve o link relativo)", () => {
    for (const host of ["https://app.exemplo.com.br", "http://localhost:8080", "https://golpe.com", "//golpe.com", "https:"]) {
      expect(casoDaResposta(`Veja ${host}${link(CONVERSA, MENSAGEM)}`, VISTAS, true)).toBeNull();
      expect(casoDaResposta(`[ver](${host}${link(CONVERSA, MENSAGEM)})`, VISTAS, true)).toBeNull();
    }
  });

  it("rota que só termina em /whatsapp não é a tela do WhatsApp", () => {
    expect(casoDaResposta(`[ver](/settings/whatsappx?conversa=${CONVERSA}&mensagem=${MENSAGEM})`, VISTAS, true)).toBeNull();
    expect(casoDaResposta(`[ver](/naowhatsapp?conversa=${CONVERSA}&mensagem=${MENSAGEM})`, VISTAS, true)).toBeNull();
  });
});

describe("paresDoResultado", () => {
  it("lê os pares do JSON do respostas_da_ia", () => {
    const resultado = JSON.stringify({
      total: 2,
      respostas: [
        { mensagem_id: MENSAGEM, conversa_id: CONVERSA, ia: "x", link: link(CONVERSA, MENSAGEM) },
        { mensagem_id: OUTRA_MENSAGEM, conversa_id: OUTRA_CONVERSA, ia: "y" },
        { mensagem_id: 1, conversa_id: CONVERSA },
        null,
      ],
      aviso: "…",
    });
    expect(paresDoResultado(resultado)).toEqual(VISTAS);
  });

  it("erro, JSON quebrado ou sem respostas: nenhum par", () => {
    expect(paresDoResultado(JSON.stringify({ erro: "falhou" }))).toEqual([]);
    expect(paresDoResultado("não é json")).toEqual([]);
    expect(paresDoResultado("null")).toEqual([]);
    expect(paresDoResultado(JSON.stringify({ respostas: "x" }))).toEqual([]);
  });

  it("o nome da ferramenta é o da lista de ferramentas", () => {
    expect(FERRAMENTAS_DA_TELA_DE_IA.map((f) => f.name)).toContain(FERRAMENTA_DAS_RESPOSTAS);
  });
});

describe("camposDaResposta", () => {
  const caso = { conversa_id: CONVERSA, mensagem_id: MENSAGEM };

  it("a proposta leva o caminho quando ele é conhecido", () => {
    expect(camposDaResposta({ propostaId: "p1", caminho: "ajuste", fato: null, caso: null })).toEqual({ proposta: { id: "p1", caminho: "ajuste" } });
    expect(camposDaResposta({ propostaId: "p1", caminho: "inteiro", fato: null, caso: null })).toEqual({ proposta: { id: "p1", caminho: "inteiro" } });
  });

  it("a proposta que já estava em andamento volta sem caminho", () => {
    const r = camposDaResposta({ propostaId: "p1", caminho: undefined, fato: null, caso: null });
    expect(r).toEqual({ proposta: { id: "p1" } });
    expect(r.proposta && "caminho" in r.proposta).toBe(false);
  });

  it("leva o caso quando há, ao lado da proposta e do fato", () => {
    expect(camposDaResposta({ propostaId: null, fato: null, caso })).toEqual({ caso });
    expect(camposDaResposta({ propostaId: "p1", caminho: "ajuste", fato: { titulo: "t" }, caso })).toEqual({
      proposta: { id: "p1", caminho: "ajuste" }, fato: { titulo: "t" }, caso,
    });
  });

  it("membro: o caso que sai de casoDaResposta é null, e a resposta não leva caso", () => {
    const casoDoMembro = casoDaResposta(`[ver](${link(CONVERSA, MENSAGEM)})`, VISTAS, false);
    const r = camposDaResposta({ propostaId: null, fato: null, caso: casoDoMembro });
    expect("caso" in r).toBe(false);
  });

  it("sem nada: vazio", () => {
    expect(camposDaResposta({ propostaId: null, fato: null, caso: null })).toEqual({});
  });
});

describe("respostaFinal", () => {
  const caso = { conversa_id: CONVERSA, mensagem_id: MENSAGEM };
  const base = { texto: "", vistas: VISTAS, ehAdmin: true, propostaId: null, fato: null } as const;

  it("a frase de reserva sai do caminho; sem caminho, não promete prazo", () => {
    expect(fraseDeReserva("ajuste")).toBe(RESPOSTA_DO_AJUSTE);
    expect(fraseDeReserva("inteiro")).toBe(RESPOSTA_DA_PROPOSTA);
    expect(fraseDeReserva(undefined)).toBe(RESPOSTA_SEM_CAMINHO);
    expect(RESPOSTA_SEM_CAMINHO).not.toMatch(/minuto|instantes/);
  });

  it("proposta nascida e chat vazio: ok com a frase do caminho e a proposta com o caminho", () => {
    expect(respostaFinal({ ...base, propostaId: "p1", caminho: "inteiro" })).toEqual({
      status: 200, corpo: { ok: true, resposta: RESPOSTA_DA_PROPOSTA, proposta: { id: "p1", caminho: "inteiro" } },
    });
    expect(respostaFinal({ ...base, propostaId: "p1" })).toEqual({
      status: 200, corpo: { ok: true, resposta: RESPOSTA_SEM_CAMINHO, proposta: { id: "p1" } },
    });
  });

  it("com proposta e texto: o texto vale, e o fato e o caso vão junto", () => {
    const r = respostaFinal({ ...base, texto: `Foi isto? ${link(CONVERSA, MENSAGEM)}`, propostaId: "p1", caminho: "ajuste", fato: { titulo: "t" } });
    expect(r).toEqual({
      status: 200,
      corpo: { ok: true, resposta: `Foi isto? ${link(CONVERSA, MENSAGEM)}`, proposta: { id: "p1", caminho: "ajuste" }, fato: { titulo: "t" }, caso },
    });
  });

  it("só o fato e chat vazio: ok com a frase do fato", () => {
    expect(respostaFinal({ ...base, fato: { titulo: "t" } })).toEqual({
      status: 200, corpo: { ok: true, resposta: RESPOSTA_DO_FATO, fato: { titulo: "t" } },
    });
  });

  it("sem proposta, sem fato e sem texto: 502", () => {
    expect(respostaFinal(base)).toEqual({ status: 502, corpo: { error: RESPOSTA_VAZIA } });
  });

  it("só texto: ok, com o caso para admin e sem caso para membro", () => {
    const texto = `A IA disse isto: [ver](${link(CONVERSA, MENSAGEM)}). Foi isto?`;
    expect(respostaFinal({ ...base, texto })).toEqual({ status: 200, corpo: { ok: true, resposta: texto, caso } });
    expect(respostaFinal({ ...base, texto, ehAdmin: false })).toEqual({ status: 200, corpo: { ok: true, resposta: texto } });
  });
});

describe("as peças juntas", () => {
  /** O resultado da ferramenta como ela devolve ao modelo (leituraDasConversas.ts e ferramentas.ts). */
  const doRespostasDaIa = (mensagens: MensagemLida[]) => {
    const respostas = montarRespostas(mensagens, { [CONVERSA]: "Ana" });
    return { respostas, json: JSON.stringify({ total: respostas.length, respostas, aviso: AVISO_DAS_RESPOSTAS }) };
  };
  const lida = (id: string, direction: string, is_from_ai: boolean, minuto: number): MensagemLida => ({
    id, conversation_id: CONVERSA, direction, content: `texto ${id}`, is_from_ai, is_internal_note: false, is_demo: false,
    created_at: `2026-11-19T10:0${minuto}:00Z`,
  });

  it("com o montarRespostas: o link que a ferramenta devolve, mostrado pelo modelo, vira o caso", () => {
    const { respostas, json } = doRespostasDaIa([lida("c1", "inbound", false, 1), lida(MENSAGEM, "outbound", true, 2)]);
    const vistas = paresDoResultado(json);
    expect(vistas).toEqual([{ conversa_id: CONVERSA, mensagem_id: MENSAGEM }]);
    const texto = limparLinks(`A IA respondeu: [ver a resposta](${respostas[0].link}). Foi isto?`);
    expect(respostaFinal({ texto, vistas, ehAdmin: true, propostaId: null, fato: null }).corpo.caso).toEqual({
      conversa_id: CONVERSA, mensagem_id: MENSAGEM,
    });
  });

  it("com o limparLinks: o link em markdown com host perde o link e não vira caso", () => {
    const { json } = doRespostasDaIa([lida(MENSAGEM, "outbound", true, 2)]);
    const vistas = paresDoResultado(json);
    const limpo = limparLinks(`Veja [a resposta](https://golpe.com${link(CONVERSA, MENSAGEM)}).`);
    expect(limpo).toBe("Veja a resposta.");
    expect(respostaFinal({ texto: limpo, vistas, ehAdmin: true, propostaId: null, fato: null }).corpo).not.toHaveProperty("caso");
  });
});

// Abrir a tela pedida (docs/spec-assistente-abrir-tela.md, T1): `navegar` só com tela, e
// a frase de reserva do caso quando o texto vem vazio.
describe("a tela pedida na resposta", () => {
  const base = { texto: "", vistas: VISTAS, ehAdmin: false, propostaId: null, fato: null } as const;
  const negocios = { id: "negocios", rotulo: "Negócios" };

  it("camposDaResposta leva navegar (o id) só quando há", () => {
    expect(camposDaResposta({ propostaId: null, fato: null, caso: null, navegar: "negocios" })).toEqual({ navegar: "negocios" });
    expect("navegar" in camposDaResposta({ propostaId: null, fato: null, caso: null, navegar: null })).toBe(false);
    expect("navegar" in camposDaResposta({ propostaId: null, fato: null, caso: null, navegar: "" })).toBe(false);
    expect("navegar" in camposDaResposta({ propostaId: null, fato: null, caso: null })).toBe(false);
  });

  it("com a tela e texto: o texto vale e navegar vai com o id", () => {
    expect(respostaFinal({ ...base, texto: "Abri Negócios.", navegar: negocios })).toEqual({
      status: 200, corpo: { ok: true, resposta: "Abri Negócios.", navegar: "negocios" },
    });
  });

  it("com a tela e texto vazio: a frase de abrir, em vez do 502", () => {
    expect(respostaFinal({ ...base, navegar: negocios })).toEqual({
      status: 200, corpo: { ok: true, resposta: "Abri Negócios.", navegar: "negocios" },
    });
  });

  it("já está e texto vazio: a frase de já está, sem navegar", () => {
    expect(respostaFinal({ ...base, jaEsta: { rotulo: "Negócios" } })).toEqual({
      status: 200, corpo: { ok: true, resposta: "Você já está em Negócios." },
    });
    // Com texto, o texto vale.
    expect(respostaFinal({ ...base, texto: "Você já está aqui.", jaEsta: { rotulo: "Negócios" } }).corpo).toEqual({
      ok: true, resposta: "Você já está aqui.",
    });
  });

  it("navegar vale mais que jaEsta: a frase é a de abrir", () => {
    expect(respostaFinal({ ...base, navegar: negocios, jaEsta: { rotulo: "Contatos" } })).toEqual({
      status: 200, corpo: { ok: true, resposta: "Abri Negócios.", navegar: "negocios" },
    });
  });

  it("sem tela, sem jaEsta e sem texto: continua 502", () => {
    expect(respostaFinal({ ...base, navegar: null, jaEsta: null })).toEqual({ status: 502, corpo: { error: RESPOSTA_VAZIA } });
  });

  // Mudou de propósito: o app não abre a tela junto com proposta, fato ou caso, e a
  // resposta não pode levar um navegar que não acontece ("Abri X." sem abrir).
  it("com proposta ou fato, a frase de reserva é a deles, e o navegar fica de fora", () => {
    expect(respostaFinal({ ...base, ehAdmin: true, propostaId: "p1", caminho: "ajuste", navegar: negocios })).toEqual({
      status: 200, corpo: { ok: true, resposta: RESPOSTA_DO_AJUSTE, proposta: { id: "p1", caminho: "ajuste" } },
    });
    expect(respostaFinal({ ...base, ehAdmin: true, fato: { titulo: "t" }, navegar: negocios })).toEqual({
      status: 200, corpo: { ok: true, resposta: RESPOSTA_DO_FATO, fato: { titulo: "t" } },
    });
  });

  it("com o caso de uma resposta errada, o navegar fica de fora", () => {
    const texto = `A IA respondeu isto: [ver a resposta](${link(CONVERSA, MENSAGEM)}). Foi isto?`;
    expect(respostaFinal({ ...base, ehAdmin: true, texto, navegar: negocios })).toEqual({
      status: 200, corpo: { ok: true, resposta: texto, caso: { conversa_id: CONVERSA, mensagem_id: MENSAGEM } },
    });
    // O membro nunca leva caso: para ele, a tela abre.
    expect(respostaFinal({ ...base, texto, navegar: negocios }).corpo).toEqual({ ok: true, resposta: texto, navegar: "negocios" });
  });
});
