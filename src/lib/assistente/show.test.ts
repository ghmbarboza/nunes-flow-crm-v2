import { describe, expect, it } from "vitest";
import { LINHAS_DO_AJUSTE, type PropostaAssistente } from "./propostas";
import { roteiroDaEspera, roteiroDeIrParaTela, roteiroDoDiagnostico, roteiroDoFato } from "./roteiro";
import { telaPorId } from "../../../supabase/functions/_shared/assistente/telas.ts";
import {
  TEXTOS_DO_SHOW, casoValido, confirmaAplicar, legendaDoAparelho, passoAtual, roteiroDaPropostaPronta, roteiroDaResposta,
} from "./show";

const ID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const CONVERSA = "11111111-2222-4333-8444-555555555555";
const MENSAGEM = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const CASO = { conversaId: CONVERSA, mensagemId: MENSAGEM };
const FATO = { titulo: "Horário", texto: "Atendemos de 8h às 18h.", pergunta: null, aviso: null };

function proposta(prompt_base: string, conteudo: string): PropostaAssistente {
  return {
    id: ID, status: "pendente", resumo: null, mudancas: [],
    sugestoes: { mover_para_conhecimento: [], para_perfil_origem: [], alertas: [] },
    perguntas: [], o_que_testar: [], conteudo, prompt_base, versao_base: 1, versao_aplicada: null,
    editada: false, erro: null, criada_em: "2026-11-19T10:00:00.000Z", pronta_em: null,
  };
}

/** Um prompt de 30 linhas e o mesmo com as `n` primeiras linhas pares trocadas (n linhas mudadas). */
function comLinhasMudadas(n: number): PropostaAssistente {
  const linhas = Array.from({ length: 30 }, (_, i) => `Linha ${i}`);
  const novas = linhas.map((l, i) => (i % 2 === 0 && i / 2 < n ? `${l} nova` : l));
  return proposta(linhas.join("\n"), novas.join("\n"));
}

describe("casoValido", () => {
  it("os dois ids uuid viram o caso", () => {
    expect(casoValido({ conversa_id: CONVERSA, mensagem_id: MENSAGEM, outro: 1 })).toEqual(CASO);
  });

  it("os ids saem em minúsculas, como o alvo da tela", () => {
    expect(casoValido({ conversa_id: CONVERSA.toUpperCase(), mensagem_id: MENSAGEM.toUpperCase() })).toEqual(CASO);
  });

  it("qualquer outra coisa dá null", () => {
    for (const bruto of [
      null, undefined, "x", 3, [CONVERSA, MENSAGEM], {},
      { conversa_id: CONVERSA }, { conversa_id: CONVERSA, mensagem_id: "123" },
      { conversa_id: `${CONVERSA}x`, mensagem_id: MENSAGEM }, { conversa_id: 1, mensagem_id: MENSAGEM },
      { conversaId: CONVERSA, mensagemId: MENSAGEM },
    ]) {
      expect(casoValido(bruto)).toBeNull();
    }
  });
});

describe("roteiroDaResposta", () => {
  it("membro não tem o show de fato, proposta nem caso", () => {
    expect(roteiroDaResposta({ papel: "membro", proposta: { id: ID }, caso: CASO, fato: FATO })).toBeNull();
    expect(roteiroDaResposta({ papel: "membro", proposta: null, caso: CASO, fato: null })).toBeNull();
  });

  it("navegar: a tela do catálogo vira o irParaTela, para administrador e para membro", () => {
    const contatos = roteiroDeIrParaTela(telaPorId("contatos")!);
    expect(roteiroDaResposta({ papel: "admin", proposta: null, caso: null, fato: null, navegar: "contatos" })).toEqual(contatos);
    expect(roteiroDaResposta({ papel: "membro", proposta: null, caso: null, fato: null, navegar: "contatos" })).toEqual(contatos);
    expect(roteiroDaResposta({ papel: "admin", proposta: null, caso: null, fato: null, navegar: "config-ia" }))
      .toEqual(roteiroDeIrParaTela(telaPorId("config-ia")!));
  });

  it("navegar: tela só de administrador não vira roteiro para o membro", () => {
    for (const id of ["configuracoes", "config-ia", "config-perfil", "config-empresa"]) {
      expect(roteiroDaResposta({ papel: "membro", proposta: null, caso: null, fato: null, navegar: id })).toBeNull();
      // O admin recebe o roteiro: a recusa acima é pelo papel, não por o id faltar no catálogo.
      expect(roteiroDaResposta({ papel: "admin", proposta: null, caso: null, fato: null, navegar: id })).not.toBeNull();
    }
  });

  it("navegar: id fora do catálogo, ou que não é texto, não vira roteiro", () => {
    for (const navegar of ["sair", "/settings", "", null, undefined, 3, { id: "contatos" }, ["contatos"]]) {
      expect(roteiroDaResposta({ papel: "admin", proposta: null, caso: null, fato: null, navegar })).toBeNull();
    }
  });

  it("navegar vem por último e só vale sem os outros", () => {
    const base = { papel: "admin" as const, navegar: "contatos" };
    expect(roteiroDaResposta({ ...base, proposta: { id: ID }, caso: CASO, fato: FATO })).toEqual(roteiroDoFato(FATO));
    expect(roteiroDaResposta({ ...base, proposta: { id: ID }, caso: CASO, fato: null })).toEqual(roteiroDaEspera(ID, null));
    expect(roteiroDaResposta({ ...base, proposta: null, caso: CASO, fato: null })).toEqual(roteiroDoDiagnostico(CASO));
    // O membro não tem os outros: a tela vale para ele mesmo com eles na resposta.
    expect(roteiroDaResposta({ papel: "membro", navegar: "contatos", proposta: { id: ID }, caso: CASO, fato: FATO }))
      .toEqual(roteiroDeIrParaTela(telaPorId("contatos")!));
  });

  it("precedência: fato, depois proposta, depois caso", () => {
    expect(roteiroDaResposta({ papel: "admin", proposta: { id: ID, caminho: "ajuste" }, caso: CASO, fato: FATO }))
      .toEqual(roteiroDoFato(FATO));
    expect(roteiroDaResposta({ papel: "admin", proposta: { id: ID, caminho: "ajuste" }, caso: CASO, fato: null }))
      .toEqual(roteiroDaEspera(ID, "ajuste"));
    expect(roteiroDaResposta({ papel: "admin", proposta: null, caso: CASO, fato: null }))
      .toEqual(roteiroDoDiagnostico(CASO));
    expect(roteiroDaResposta({ papel: "admin", proposta: null, caso: null, fato: null })).toBeNull();
  });

  it("a espera leva o caminho do servidor, ou null quando não veio", () => {
    const r = roteiroDaResposta({ papel: "admin", proposta: { id: ID }, caso: null, fato: null });
    expect(r).toMatchObject({ caminho: "espera", propostaId: ID, caminhoDoServidor: null });
    const inteiro = roteiroDaResposta({ papel: "admin", proposta: { id: ID, caminho: "inteiro" }, caso: null, fato: null });
    expect(inteiro).toMatchObject({ caminhoDoServidor: "inteiro" });
  });

  it("caminho desconhecido vale como ausente: a espera leva null", () => {
    const r = roteiroDaResposta({ papel: "admin", proposta: { id: ID, caminho: "outro" as "inteiro" }, caso: null, fato: null });
    expect(r).toMatchObject({ caminho: "espera", caminhoDoServidor: null });
  });

  it("caso com id fora do formato, passado direto, não vira show", () => {
    expect(roteiroDaResposta({ papel: "admin", proposta: null, caso: { conversaId: "abc", mensagemId: MENSAGEM }, fato: null })).toBeNull();
    expect(roteiroDaResposta({ papel: "admin", proposta: null, caso: { conversaId: CONVERSA, mensagemId: `${MENSAGEM}"]` }, fato: null })).toBeNull();
  });

  it("proposta sem id uuid não vale: cai no caso, ou em nada", () => {
    expect(roteiroDaResposta({ papel: "admin", proposta: { id: "abc" }, caso: CASO, fato: null })).toEqual(roteiroDoDiagnostico(CASO));
    expect(roteiroDaResposta({ papel: "admin", proposta: { id: "" }, caso: null, fato: null })).toBeNull();
  });
});

describe("roteiroDaPropostaPronta", () => {
  it("o caminho do servidor decide: ajuste dá o ajuste, inteiro dá a revisão", () => {
    const p = comLinhasMudadas(2);
    expect(roteiroDaPropostaPronta(p, "ajuste").caminho).toBe("ajuste");
    expect(roteiroDaPropostaPronta(p, "inteiro").caminho).toBe("revisao");
  });

  it(`sem caminho: até ${LINHAS_DO_AJUSTE} linhas mudadas vai para o ajuste, mais que isso para a revisão`, () => {
    expect(roteiroDaPropostaPronta(comLinhasMudadas(1), null).caminho).toBe("ajuste");
    expect(roteiroDaPropostaPronta(comLinhasMudadas(LINHAS_DO_AJUSTE), null).caminho).toBe("ajuste");
    expect(roteiroDaPropostaPronta(comLinhasMudadas(LINHAS_DO_AJUSTE + 1), null).caminho).toBe("revisao");
  });

  it("monta o roteiro com o diff da própria proposta", () => {
    const p = comLinhasMudadas(5);
    const r = roteiroDaPropostaPronta(p, "inteiro");
    expect(r).toMatchObject({ propostaId: ID, antes: p.prompt_base, depois: p.conteudo, digitados: 3, deUmaVez: 2 });
  });
});

describe("passoAtual", () => {
  const roteiro = roteiroDoDiagnostico(CASO);

  it("o passo do índice, ou null fora da lista", () => {
    expect(passoAtual({ roteiro, passo: 0 })).toBe(roteiro.passos[0]);
    expect(passoAtual({ roteiro, passo: 2 })?.tipo).toBe("marcarMensagem");
    expect(passoAtual({ roteiro, passo: 3 })).toBeNull();
    expect(passoAtual({ roteiro, passo: -1 })).toBeNull();
    expect(passoAtual({ roteiro, passo: 1.5 })).toBeNull();
  });
});

describe("confirmaAplicar", () => {
  it.each([
    "pode", "Pode!", "sim", "SIM.", "ok, aplica", "pode aplicar por favor", "sim, aplica", "ok pfv",
    "Aplique", "aplique pfv", "aplicar", "claro", "isso aí", "pode sim 👍", "Pode, por favor.", "✅ pode", "ok 👌",
    "pode 👍🏽", "ok ✅\uFE0F", "pode ai",
  ])("aceita %j", (texto) => {
    expect(confirmaAplicar(texto)).toBe(true);
  });

  it.each([
    "pode não", "pode nao", "sim, mas muda o tom", "espera", "espere um pouco", "cancela", "não aplica", "nunca",
    "", "   ", "!!!", "👍", "aplica e salva", "pode mudar o tom?", "não", "ok mas depois", "cancelar",
  ])("recusa %j", (texto) => {
    expect(confirmaAplicar(texto)).toBe(false);
  });

  it.each(["pode?", "isso?", "sim?", "¿pode", "ok ?"])("pergunta recusa: %j", (texto) => {
    expect(confirmaAplicar(texto)).toBe(false);
  });

  it.each(["pode 👎", "ok ❌", "sim 😡", "pode 🙄", "isso ❤️", "pode :(", "ok #", "sim $", "pode 👍\u200D"])(
    "emoji ou símbolo fora de 👍 ✅ 👌 recusa: %j",
    (texto) => {
      expect(confirmaAplicar(texto)).toBe(false);
    },
  );

  it.each(["aplicativo", "aplicação", "aplicando", "por favor", "pfv", "aí", "ai", "por favor pfv", "👍 pfv"])(
    "sem palavra de confirmação, ou com palavra parecida, recusa: %j",
    (texto) => {
      expect(confirmaAplicar(texto)).toBe(false);
    },
  );
});

describe("legendaDoAparelho", () => {
  it("no celular, quem fala em clicar diz tocar", () => {
    expect(legendaDoAparelho(TEXTOS_DO_SHOW.cliqueParaAplicar, true)).toBe("É só tocar em Aplicar");
    expect(legendaDoAparelho(TEXTOS_DO_SHOW.cliqueParaSalvar, true)).toBe("É só tocar em Salvar fato");
  });

  it("no computador, e nas outras legendas, nada muda", () => {
    expect(legendaDoAparelho(TEXTOS_DO_SHOW.cliqueParaAplicar, false)).toBe(TEXTOS_DO_SHOW.cliqueParaAplicar);
    expect(legendaDoAparelho("Foi isto?", true)).toBe("Foi isto?");
    expect(legendaDoAparelho(null, true)).toBeNull();
  });
});
