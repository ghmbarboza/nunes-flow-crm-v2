import { describe, expect, it } from "vitest";
import { PROPOSTA_VENCE_EM_MS, type PropostaAssistente } from "./propostas";
import {
  ALVOS, ALVOS_POR_PREFIXO, ALVOS_QUE_GRAVAM, CARACTERES_POR_SEGUNDO, HZ_DA_DIGITACAO, LEGENDAS, MAX_TRECHOS_DIGITADOS,
  ROTA_DA_IA, ROTA_DAS_CONFIGURACOES, TETO_POR_TRECHO_MS, alvoDaConversa, alvoDaMensagem, estaNaRota, grafemasDe, grafemasDeReserva, naRotaDoPasso,
  alvoDaAba, alvoDoDock, alvoDoMenu, legendaDosOutrosTrechos, pedacosDaDigitacao, roteiroDaEspera, roteiroDaRevisao,
  roteiroDeIrParaTela, roteiroDoAjuste, roteiroDoDiagnostico, roteiroDoFato, rotaDoCaso, seletorDoAlvo, trocasDoDiff,
  type Passo, type Roteiro, type TrocaNoCampo,
} from "./roteiro";
import { TELAS_DO_APP, naTela, telaPorId } from "../../../supabase/functions/_shared/assistente/telas.ts";
import { TEXTOS_DO_SHOW, TEXTO_DA_PARADA } from "./show";
import { diffDeLinhas } from "@/lib/diffDeLinhas";

const ID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const CONVERSA = "11111111-2222-4333-8444-555555555555";
const MENSAGEM = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const FATO = { titulo: "Horário", texto: "Atendemos de 8h às 18h.", pergunta: null, aviso: null };

function proposta(prompt_base: string, conteudo: string | null, extra: Partial<PropostaAssistente> = {}): PropostaAssistente {
  return {
    id: ID, status: "pendente", resumo: "Mais objetiva", mudancas: [],
    sugestoes: { mover_para_conhecimento: [], para_perfil_origem: [], alertas: [] },
    perguntas: [], o_que_testar: [], conteudo, prompt_base, versao_base: 3, versao_aplicada: null,
    editada: false, erro: null, criada_em: "2026-11-19T10:00:00.000Z", pronta_em: null, ...extra,
  };
}

const aplicar = (texto: string, trocas: readonly TrocaNoCampo[]) =>
  trocas.reduce((t, x) => t.slice(0, x.inicio) + x.novo + t.slice(x.inicio + x.velho.length), texto);

/**
 * Faz no texto o que o executor faria no campo: confere que cada trecho está
 * em `inicio` (senão "campoDiferente") e troca, pedaço a pedaço.
 */
function executarNoCampo(antes: string, passos: Passo[]): string {
  let valor = antes;
  for (const p of passos) {
    if (p.tipo === "selecionar") {
      expect(valor.slice(p.inicio, p.inicio + p.trecho.length)).toBe(p.trecho);
    } else if (p.tipo === "digitarNoTrecho") {
      expect(valor.slice(p.inicio, p.inicio + p.velho.length)).toBe(p.velho);
      const prefixo = valor.slice(0, p.inicio);
      const sufixo = valor.slice(p.inicio + p.velho.length);
      let digitado = "";
      for (const pedaco of p.deUmaVez ? [p.novo] : pedacosDaDigitacao(p.novo)) {
        digitado += pedaco;
        valor = prefixo + digitado + sufixo;
      }
      // Os pedaços, juntos, são exatamente o texto novo: o campo fica com o que foi digitado.
      expect(digitado).toBe(p.novo);
    }
  }
  return valor;
}

/** Um prompt de n linhas, e o mesmo com as linhas de `trocar` reescritas. */
function promptComTrocas(n: number, trocar: number[]): { antes: string; depois: string } {
  const linhas = Array.from({ length: n }, (_, i) => `Regra ${i + 1}: responda com calma.`);
  const novas = linhas.map((l, i) => (trocar.includes(i) ? `Regra ${i + 1}: responda em até duas frases, com acento é ção.` : l));
  return { antes: linhas.join("\n"), depois: novas.join("\n") };
}

const alvosDoPasso = (p: Passo): readonly string[] => ("alvos" in p ? p.alvos : []);

function todosOsRoteiros(): Roteiro[] {
  const cinco = promptComTrocas(20, [1, 4, 8, 12, 17]);
  const um = promptComTrocas(5, [2]);
  return [
    roteiroDoDiagnostico({ conversaId: CONVERSA, mensagemId: MENSAGEM }),
    roteiroDaEspera(ID, "inteiro"),
    roteiroDaEspera(ID),
    roteiroDoAjuste(proposta(um.antes, um.depois), diffDeLinhas(um.antes, um.depois)),
    roteiroDaRevisao(proposta(cinco.antes, cinco.depois), diffDeLinhas(cinco.antes, cinco.depois)),
    roteiroDoAjuste(proposta(cinco.antes, cinco.depois), diffDeLinhas(cinco.antes, cinco.depois)),
    roteiroDoFato(FATO),
    roteiroDeIrParaTela(telaPorId("contatos")!),
    roteiroDeIrParaTela(telaPorId("config-ia")!),
  ];
}

describe("rotaDoCaso e estaNaRota", () => {
  it("rotaDoCaso leva a conversa e a mensagem na busca, codificadas", () => {
    expect(rotaDoCaso({ conversaId: CONVERSA, mensagemId: MENSAGEM })).toBe(`/whatsapp?conversa=${CONVERSA}&mensagem=${MENSAGEM}`);
    expect(rotaDoCaso({ conversaId: "a b&c", mensagemId: "x=y" })).toBe("/whatsapp?conversa=a%20b%26c&mensagem=x%3Dy");
  });

  it("o pathname vale igual ou abaixo da rota, nunca com prefixo solto", () => {
    expect(estaNaRota({ pathname: "/settings", search: "" }, "/settings")).toBe(true);
    expect(estaNaRota({ pathname: "/settings/ia", search: "?aba=knowledge" }, "/settings")).toBe(true);
    expect(estaNaRota({ pathname: "/settings/", search: "" }, "/settings")).toBe(true);
    expect(estaNaRota({ pathname: "/settingsx", search: "" }, "/settings")).toBe(false);
    expect(estaNaRota({ pathname: "/whatsapp", search: "" }, "/settings")).toBe(false);
  });

  it("cada parâmetro da busca da rota tem que estar na localização, com o mesmo valor", () => {
    const rota = rotaDoCaso({ conversaId: CONVERSA, mensagemId: MENSAGEM });
    expect(estaNaRota({ pathname: "/whatsapp", search: `?mensagem=${MENSAGEM}&conversa=${CONVERSA}&x=1` }, rota)).toBe(true);
    // Na caixa de entrada, mas em outra conversa ou sem a mensagem: ainda não está.
    expect(estaNaRota({ pathname: "/whatsapp", search: "" }, rota)).toBe(false);
    expect(estaNaRota({ pathname: "/whatsapp", search: `?conversa=${CONVERSA}` }, rota)).toBe(false);
    expect(estaNaRota({ pathname: "/whatsapp", search: `?conversa=outra&mensagem=${MENSAGEM}` }, rota)).toBe(false);
    // Os ids codificados batem com a busca da localização.
    expect(estaNaRota({ pathname: "/whatsapp", search: "?conversa=a%20b%26c&mensagem=x%3Dy" }, rotaDoCaso({ conversaId: "a b&c", mensagemId: "x=y" }))).toBe(true);
  });
});

describe("naRotaDoPasso: o exato da tela de detalhe", () => {
  const local = (caminho: string) => {
    const q = caminho.indexOf("?");
    return { pathname: q < 0 ? caminho : caminho.slice(0, q), search: q < 0 ? "" : caminho.slice(q) };
  };

  it("com exato, a tela de detalhe não é a lista; sem exato, é", () => {
    expect(naRotaDoPasso(local("/deals/abc"), { rota: "/deals", exato: true })).toBe(false);
    expect(naRotaDoPasso(local("/deals/abc"), { rota: "/deals" })).toBe(true);
    expect(naRotaDoPasso(local("/deals/"), { rota: "/deals", exato: true })).toBe(true);
    expect(naRotaDoPasso(local("/settings/ia/versoes"), { rota: "/settings/ia", exato: true })).toBe(false);
    // /settings é a entrada das Configurações: não vale como item, e a página de um item não é a entrada.
    expect(naRotaDoPasso(local("/settings"), { rota: "/settings/perfil", exato: true })).toBe(false);
    expect(naRotaDoPasso(local("/settings/ia"), { rota: "/settings", exato: true })).toBe(false);
    expect(naRotaDoPasso(local("/settings/"), { rota: "/settings", exato: true })).toBe(true);
    expect(naRotaDoPasso(local("/settings/ia"), { rota: "/settings" })).toBe(true);
  });

  it("com exato, a busca da rota continua conferida", () => {
    expect(naRotaDoPasso(local("/whatsapp?conversa=c1&x=1"), { rota: "/whatsapp?conversa=c1", exato: true })).toBe(true);
    expect(naRotaDoPasso(local("/whatsapp"), { rota: "/whatsapp?conversa=c1", exato: true })).toBe(false);
  });

  it("o servidor (naTela) e o app (o último passo do roteiro) concordam em cada caso", () => {
    const atuais = [
      "/deals", "/deals/", "/deals/abc", "/deals?funil=2", "/contacts", "/contacts/123", "/dealsX", "/dashboard",
      "/settings", "/settings/", "/settings/perfil", "/settings/empresa", "/settings/ia", "/settings/ia/versoes", "/settings/integrations",
      "/settingsX", "/agenda", "/settings/agenda", "/help",
    ];
    for (const tela of TELAS_DO_APP) {
      const r = roteiroDeIrParaTela(tela);
      const ultimo = r.passos[r.passos.length - 1];
      for (const atual of atuais) {
        // O app pula a tela quando o último passo já está feito; o servidor diz "já está".
        expect([tela.id, atual, naRotaDoPasso(local(atual), ultimo)]).toEqual([tela.id, atual, naTela(atual, tela)]);
      }
    }
  });
});

describe("os roteiros fixos", () => {
  it("diagnóstico: WhatsApp na conversa do caso, a conversa e a mensagem com \"Foi isto?\"; nada escreve", () => {
    const r = roteiroDoDiagnostico({ conversaId: CONVERSA, mensagemId: MENSAGEM });
    expect(r.caminho).toBe("diagnostico");
    expect(r.passos).toEqual([
      expect.objectContaining({ tipo: "ir", rota: rotaDoCaso(r.caso), alvos: [seletorDoAlvo(ALVOS.menuWhatsapp), seletorDoAlvo(ALVOS.dockWhatsapp)] }),
      expect.objectContaining({ tipo: "clicar", alvos: [seletorDoAlvo(alvoDaConversa(CONVERSA))], opcional: true }),
      expect.objectContaining({ tipo: "marcarMensagem", alvos: [seletorDoAlvo(alvoDaMensagem(MENSAGEM))], legenda: "Foi isto?" }),
    ]);
    expect(r.passos.some((p) => p.tipo === "digitarNoTrecho" || p.tipo === "pararNoAplicar")).toBe(false);
  });

  it("espera: Configurações › IA › Personalidade, o campo, e espera a proposta até PROPOSTA_VENCE_EM_MS", () => {
    const r = roteiroDaEspera(ID, "ajuste");
    expect(r).toMatchObject({ caminho: "espera", propostaId: ID, caminhoDoServidor: "ajuste" });
    expect(roteiroDaEspera(ID).caminhoDoServidor).toBeNull();
    expect(r.passos.map((p) => p.tipo)).toEqual(["ir", "ir", "clicar", "passar", "esperarProposta"]);
    // Exato: o cartão da IA só existe na entrada, então o cursor passa por ela mesmo vindo de outro item.
    expect(r.passos[0]).toMatchObject({ rota: ROTA_DAS_CONFIGURACOES, alvos: [seletorDoAlvo(ALVOS.menuConfiguracoes), seletorDoAlvo(ALVOS.dockConfiguracoes)], exato: true });
    // O cartão da IA é um `ir` (exato, esperando a entrada): na IA aberta, o executor pula os dois.
    expect(r.passos[1]).toMatchObject({ tipo: "ir", rota: ROTA_DA_IA, esperarAlvo: true, exato: true });
    expect(r.passos.slice(1, 4).map(alvosDoPasso)).toEqual([[seletorDoAlvo(ALVOS.abaIa)], [seletorDoAlvo(ALVOS.abaPersonalidade)], [seletorDoAlvo(ALVOS.campoPrompt)]]);
    expect(r.passos[4]).toMatchObject({ tipo: "esperarProposta", propostaId: ID, tetoMs: PROPOSTA_VENCE_EM_MS });
  });

  it("a legenda da espera diz o que vem: a melhora (com o tempo), o ajuste ou a frase geral", () => {
    const legendaDaEspera = (r: Roteiro) => r.passos[r.passos.length - 1];
    expect(legendaDaEspera(roteiroDaEspera(ID, "inteiro"))).toMatchObject({
      tipo: "esperarProposta", legenda: "Preparando a melhora. Leva cerca de 1 minuto.",
    });
    expect(legendaDaEspera(roteiroDaEspera(ID, "ajuste"))).toMatchObject({ legenda: "Preparando o ajuste." });
    expect(legendaDaEspera(roteiroDaEspera(ID))).toMatchObject({ legenda: LEGENDAS.esperando });
  });

  it("fato: Conhecimento › Fatos, passa pelos campos e para em \"Salvar fato\", sem digitar", () => {
    const r = roteiroDoFato(FATO);
    expect(r.fato).toBe(FATO);
    expect(r.passos.map((p) => p.tipo)).toEqual(["ir", "ir", "clicar", "clicar", "passar", "passar", "pararNoAplicar"]);
    expect(r.passos[0]).toMatchObject({ rota: ROTA_DAS_CONFIGURACOES, exato: true });
    expect(r.passos[1]).toMatchObject({ tipo: "ir", rota: ROTA_DA_IA, esperarAlvo: true, exato: true });
    expect(r.passos.slice(1).map(alvosDoPasso)).toEqual(
      [ALVOS.abaIa, ALVOS.abaConhecimento, ALVOS.subAbaFatos, ALVOS.campoTituloDoFato, ALVOS.campoTextoDoFato, ALVOS.salvarFato]
        .map((n) => [seletorDoAlvo(n)]),
    );
    expect(r.passos[6]).toMatchObject({ propostaId: null, legenda: "É só clicar para salvar" });
  });

  it("ir para a área: um ir só, pelo item do menu ou do dock, com \"Abrindo <rótulo>\"", () => {
    const r = roteiroDeIrParaTela(telaPorId("contatos")!);
    expect(r).toEqual({
      caminho: "irParaTela", tela: "contatos",
      passos: [{
        tipo: "ir", rota: "/contacts", alvos: [seletorDoAlvo("menu-contatos"), seletorDoAlvo("dock-contatos")],
        legenda: "Abrindo Contatos", exato: true,
      }],
    });
  });

  it("ir para o item: o ir da entrada (exato) e o do item, que espera o cartão aparecer", () => {
    const r = roteiroDeIrParaTela(telaPorId("config-ia")!);
    expect(r).toEqual({
      caminho: "irParaTela", tela: "config-ia",
      passos: [
        {
          tipo: "ir", rota: ROTA_DAS_CONFIGURACOES,
          alvos: [seletorDoAlvo(ALVOS.menuConfiguracoes), seletorDoAlvo(ALVOS.dockConfiguracoes)], legenda: "Abrindo Configurações",
          exato: true,
        },
        {
          tipo: "ir", rota: "/settings/ia", alvos: [seletorDoAlvo(ALVOS.abaIa)], legenda: "Abrindo Configurações › IA",
          esperarAlvo: true, exato: true,
        },
      ],
    });
  });

  it("toda tela do catálogo vira um roteiro só de ir, com os alvos de menu, dock e aba dela", () => {
    for (const tela of TELAS_DO_APP) {
      const r = roteiroDeIrParaTela(tela);
      expect(r.tela).toBe(tela.id);
      expect(r.passos.every((p) => p.tipo === "ir")).toBe(true);
      const ultimo = r.passos[r.passos.length - 1];
      expect(ultimo.rota).toBe(tela.caminho);
      expect(ultimo.legenda).toBe(`Abrindo ${tela.rotulo}`);
      expect(ultimo.alvos).toEqual(tela.aba
        ? [seletorDoAlvo(alvoDaAba(tela.aba))]
        : [seletorDoAlvo(alvoDoMenu(tela.id)), seletorDoAlvo(alvoDoDock(tela.id))]);
      // Só a aba espera o alvo: o menu e o dock já estão na tela.
      expect(r.passos.map((p) => !!p.esperarAlvo)).toEqual(tela.aba ? [false, true] : [false]);
      // Todo passo é exato: o da entrada também, porque o cartão do item só existe nela.
      expect(r.passos.map((p) => !!p.exato)).toEqual(tela.aba ? [true, true] : [true]);
    }
  });

  it("as legendas das paradas são as mesmas de TEXTOS_DO_SHOW", () => {
    expect(LEGENDAS.foiIsto).toBe(TEXTOS_DO_SHOW.foiIsto);
    expect(LEGENDAS.cliqueParaAplicar).toBe(TEXTOS_DO_SHOW.cliqueParaAplicar);
    expect(LEGENDAS.cliqueParaSalvar).toBe(TEXTOS_DO_SHOW.cliqueParaSalvar);
  });

  it("textos de tela sem travessão", () => {
    const textos = [
      ...Object.values(LEGENDAS), ...Object.values(TEXTOS_DO_SHOW), ...Object.values(TEXTO_DA_PARADA),
      ...[1, 2, 7].map(legendaDosOutrosTrechos),
    ];
    for (const r of todosOsRoteiros()) {
      for (const p of r.passos) {
        const t = p.tipo === "legenda" ? p.texto : p.legenda;
        if (t) textos.push(t);
      }
    }
    expect(textos.length).toBeGreaterThan(30);
    for (const t of textos) expect(t).not.toMatch(/[—–]/);
  });
});

describe("a segurança dos alvos em todos os roteiros", () => {
  it("nenhum alvo que grava fora do pararNoAplicar", () => {
    for (const r of todosOsRoteiros()) {
      for (const p of r.passos) {
        if (p.tipo === "pararNoAplicar") continue;
        for (const a of alvosDoPasso(p)) {
          for (const g of ALVOS_QUE_GRAVAM) expect(a).not.toBe(seletorDoAlvo(g));
        }
      }
    }
  });

  it("todo pararNoAplicar aponta um alvo que grava", () => {
    for (const r of todosOsRoteiros()) {
      for (const p of r.passos) {
        if (p.tipo !== "pararNoAplicar") continue;
        expect(p.alvos.length).toBeGreaterThan(0);
        for (const a of p.alvos) expect([...ALVOS_QUE_GRAVAM].map(seletorDoAlvo)).toContain(a);
      }
    }
  });

  it("nenhum ir usa o \"Mais\" do dock", () => {
    for (const r of todosOsRoteiros()) {
      for (const p of r.passos) {
        if (p.tipo === "ir") expect(p.alvos).not.toContain(seletorDoAlvo(ALVOS.dockMais));
      }
    }
  });

  it("os alvos são seletores de nomes conhecidos", () => {
    const nomes = new Set<string>(Object.values(ALVOS));
    const conhecido = (nome: string) =>
      nomes.has(nome) || Object.values(ALVOS_POR_PREFIXO).some((pre) => nome.startsWith(pre) && nome.length > pre.length);
    for (const r of todosOsRoteiros()) {
      for (const p of r.passos) {
        for (const a of alvosDoPasso(p)) {
          const m = /^\[data-assistente-alvo="([^"]+)"\]$/.exec(a);
          expect(m, a).not.toBeNull();
          expect(conhecido(m![1]), a).toBe(true);
        }
      }
    }
  });
});

describe("trocasDoDiff", () => {
  const casos: [string, string, string][] = [
    ["troca no meio", "a\nb\nc", "a\nB\nc"],
    ["linha nova no meio", "a\nc", "a\nb\nc"],
    ["linha nova no começo", "b\nc", "a\nb\nc"],
    ["linha nova no fim", "a\nb", "a\nb\nc"],
    ["linha removida no meio", "a\nb\nc", "a\nc"],
    ["linha removida no começo", "a\nb\nc", "b\nc"],
    ["linha removida no fim", "a\nb\nc", "a\nb"],
    ["várias mudanças", "1\n2\n3\n4\n5\n6", "1\nx\n3\n5\n6\ny\nz"],
    ["tudo diferente", "a\nb", "c"],
    ["texto vazio vira texto", "", "a\nb"],
    ["texto vira vazio", "a\nb", ""],
    ["quebra no fim", "a\nb\n", "a\nB\n"],
    ["linhas vazias", "a\n\n\nb", "a\n\nb\n\n"],
  ];

  it.each(casos)("%s: aplicar as trocas no antes dá o depois", (_nome, antes, depois) => {
    const trocas = trocasDoDiff(diffDeLinhas(antes, depois));
    expect(aplicar(antes, trocas)).toBe(depois);
    // Cada velho está mesmo em inicio, no texto daquele momento.
    let atual = antes;
    for (const t of trocas) {
      expect(atual.slice(t.inicio, t.inicio + t.velho.length)).toBe(t.velho);
      atual = aplicar(atual, [t]);
    }
  });

  it("diff sem mudança dá []", () => {
    expect(trocasDoDiff(diffDeLinhas("a\nb", "a\nb"))).toEqual([]);
    expect(trocasDoDiff([])).toEqual([]);
  });

  it("bloco só de linhas novas: velho vazio, inicio no começo da linha seguinte ou no fim do texto", () => {
    expect(trocasDoDiff(diffDeLinhas("a\nc", "a\nb\nc"))).toEqual([{ inicio: 2, velho: "", novo: "b\n" }]);
    expect(trocasDoDiff(diffDeLinhas("a\nb", "a\nb\nc"))).toEqual([{ inicio: 3, velho: "", novo: "\nc" }]);
  });

  it("inicio conta no texto já com as trocas anteriores", () => {
    const trocas = trocasDoDiff(diffDeLinhas("a\nb\nc\nd", "a\nBBBB\nc\nD"));
    expect(trocas).toEqual([{ inicio: 2, velho: "b", novo: "BBBB" }, { inicio: 9, velho: "d", novo: "D" }]);
  });

  it("muitos pares sorteados: sempre leva o antes ao depois", () => {
    let semente = 7;
    const sorteio = (n: number) => {
      semente = (semente * 1103515245 + 12345) % 2147483648;
      return semente % n;
    };
    const pecas = ["", "a", "b", "olá", "😀", "ção"];
    const texto = () => Array.from({ length: sorteio(6) }, () => pecas[sorteio(pecas.length)]).join("\n");
    for (let k = 0; k < 400; k++) {
      const antes = texto();
      const depois = texto();
      expect(aplicar(antes, trocasDoDiff(diffDeLinhas(antes, depois)))).toBe(depois);
    }
  });

  it("posições em UTF-16, com acento e emoji", () => {
    const antes = "olá 😀\nlinha dois\nfim";
    const trocas = trocasDoDiff(diffDeLinhas(antes, "olá 😀\nlinha 2 ✅\nfim"));
    // "olá 😀" tem 6 unidades UTF-16 (o emoji conta 2), mais a quebra.
    expect(trocas).toEqual([{ inicio: 7, velho: "linha dois", novo: "linha 2 ✅" }]);
  });
});

describe("roteiroDaRevisao e roteiroDoAjuste", () => {
  it("até 3 trechos: cada um com selecionar e digitarNoTrecho, sem bloco de uma vez", () => {
    const { antes, depois } = promptComTrocas(12, [1, 5, 9]);
    const r = roteiroDaRevisao(proposta(antes, depois), diffDeLinhas(antes, depois));
    expect(r).toMatchObject({ caminho: "revisao", propostaId: ID, antes, depois, digitados: 3, deUmaVez: 0 });
    const noCampo = r.passos.slice(r.primeiroPassoNoCampo);
    expect(noCampo.map((p) => p.tipo)).toEqual([
      "selecionar", "digitarNoTrecho", "selecionar", "digitarNoTrecho", "selecionar", "digitarNoTrecho", "pararNoAplicar", "clicar",
    ]);
    expect(noCampo.every((p) => p.tipo !== "digitarNoTrecho" || !p.deUmaVez)).toBe(true);
    expect(executarNoCampo(r.antes, r.passos)).toBe(r.depois);
  });

  it("mais de 3 trechos: 3 digitados, a legenda \"e mais N trechos\" e um só digitarNoTrecho de uma vez", () => {
    const { antes, depois } = promptComTrocas(20, [1, 4, 8, 12, 17]);
    const r = roteiroDaRevisao(proposta(antes, depois), diffDeLinhas(antes, depois));
    expect(r.digitados).toBe(MAX_TRECHOS_DIGITADOS);
    expect(r.deUmaVez).toBe(2);
    const noCampo = r.passos.slice(r.primeiroPassoNoCampo);
    expect(noCampo.map((p) => p.tipo)).toEqual([
      "selecionar", "digitarNoTrecho", "selecionar", "digitarNoTrecho", "selecionar", "digitarNoTrecho",
      "legenda", "selecionar", "digitarNoTrecho", "pararNoAplicar", "clicar",
    ]);
    expect(noCampo[6]).toEqual(expect.objectContaining({ tipo: "legenda", texto: "e mais 2 trechos" }));
    const digitar = noCampo.filter((p) => p.tipo === "digitarNoTrecho");
    expect(digitar.map((p) => p.deUmaVez)).toEqual([false, false, false, true]);
    // O bloco vai do início da 4ª troca ao fim da última, com o texto igual do meio.
    const bloco = digitar[3];
    expect(bloco.velho).toContain("Regra 14: responda com calma.");
    expect(bloco.velho.startsWith("Regra 13:")).toBe(true);
    expect(bloco.novo.endsWith("Regra 18: responda em até duas frases, com acento é ção.")).toBe(true);
    // Simulado no campo, o texto chega exatamente ao depois.
    expect(executarNoCampo(r.antes, r.passos)).toBe(r.depois);
  });

  it("o fim é parar no Aplicar do campo com a proposta e, depois, a aba Versões", () => {
    const { antes, depois } = promptComTrocas(6, [2]);
    const r = roteiroDaRevisao(proposta(antes, depois), diffDeLinhas(antes, depois));
    expect(r.passos[r.passos.length - 2]).toEqual(expect.objectContaining({
      tipo: "pararNoAplicar", alvos: [seletorDoAlvo(ALVOS.aplicarNoCampo)], propostaId: ID, legenda: "É só clicar para aplicar",
    }));
    expect(r.passos[r.passos.length - 1]).toEqual(expect.objectContaining({ tipo: "clicar", alvos: [seletorDoAlvo(ALVOS.abaVersoes)] }));
  });

  it("começa com os passos da espera até o campo, e primeiroPassoNoCampo aponta o primeiro selecionar", () => {
    const { antes, depois } = promptComTrocas(6, [2]);
    const r = roteiroDaRevisao(proposta(antes, depois), diffDeLinhas(antes, depois));
    const espera = roteiroDaEspera(ID).passos;
    expect(r.passos.slice(0, espera.length - 1)).toEqual(espera.slice(0, -1));
    expect(r.primeiroPassoNoCampo).toBe(espera.length - 1);
    expect(r.passos[r.primeiroPassoNoCampo].tipo).toBe("selecionar");
  });

  it("o ajuste tem o mesmo teto de 3 trechos digitados", () => {
    const { antes, depois } = promptComTrocas(20, [0, 3, 6, 9, 12, 15, 18]);
    const r = roteiroDoAjuste(proposta(antes, depois), diffDeLinhas(antes, depois));
    expect(r.caminho).toBe("ajuste");
    expect(r.digitados).toBe(3);
    expect(r.deUmaVez).toBe(4);
    expect(r.passos).toContainEqual(expect.objectContaining({ tipo: "legenda", texto: "e mais 4 trechos" }));
    expect(r.passos.filter((p) => p.tipo === "digitarNoTrecho").map((p) => p.deUmaVez)).toEqual([false, false, false, true]);
    expect(executarNoCampo(r.antes, r.passos)).toBe(r.depois);
  });

  it("na revisão, cada trecho digitado diz \"Trecho n de N\"; com um só, \"Este trecho muda\"", () => {
    const tres = promptComTrocas(12, [1, 5, 9]);
    const r = roteiroDaRevisao(proposta(tres.antes, tres.depois), diffDeLinhas(tres.antes, tres.depois));
    expect(r.passos.filter((p) => p.tipo === "selecionar").map((p) => p.legenda)).toEqual(["Trecho 1 de 3", "Trecho 2 de 3", "Trecho 3 de 3"]);
    const cinco = promptComTrocas(20, [1, 4, 8, 12, 17]);
    const r5 = roteiroDaRevisao(proposta(cinco.antes, cinco.depois), diffDeLinhas(cinco.antes, cinco.depois));
    // O total conta todas as trocas, também as que entram de uma vez.
    expect(r5.passos.flatMap((p) => (p.tipo === "selecionar" && p.legenda ? [p.legenda] : [])))
      .toEqual(["Trecho 1 de 5", "Trecho 2 de 5", "Trecho 3 de 5"]);
    const um = promptComTrocas(5, [2]);
    const r1 = roteiroDaRevisao(proposta(um.antes, um.depois), diffDeLinhas(um.antes, um.depois));
    expect(r1.passos[r1.primeiroPassoNoCampo]).toMatchObject({ tipo: "selecionar", legenda: "Este trecho muda" });
  });

  it("no ajuste, a legenda diz se a linha muda, entra ou sai", () => {
    const legendas = (antes: string, depois: string) => {
      const r = roteiroDoAjuste(proposta(antes, depois), diffDeLinhas(antes, depois));
      return r.passos.filter((p) => p.tipo === "selecionar").map((p) => p.legenda);
    };
    expect(legendas("a\nb\nc", "a\nB\nc")).toEqual(["Esta é a linha que muda"]);
    expect(legendas("a\nc", "a\nb\nc")).toEqual(["Aqui entra uma linha nova"]);
    expect(legendas("a\nb\nc", "a\nc")).toEqual(["Esta linha sai"]);
  });

  it("o ajuste de uma linha seleciona só ela", () => {
    const antes = "Seja gentil.\nNunca fale de preço.\nResponda rápido.";
    const depois = "Seja gentil.\nInforme o preço da tabela quando pedirem.\nResponda rápido.";
    const r = roteiroDoAjuste(proposta(antes, depois), diffDeLinhas(antes, depois));
    expect(r.passos[r.primeiroPassoNoCampo]).toEqual(expect.objectContaining({ tipo: "selecionar", inicio: 13, trecho: "Nunca fale de preço." }));
  });

  it("\\r\\n vira \\n no antes e no depois, e as posições contam no texto com \\n", () => {
    const base = "Olá 😀\r\nTom: formal\r\nFim";
    const conteudo = "Olá 😀\r\nTom: leve e próximo\r\nFim";
    const r = roteiroDaRevisao(proposta(base, conteudo), diffDeLinhas(base, conteudo));
    expect(r.antes).toBe("Olá 😀\nTom: formal\nFim");
    expect(r.depois).toBe("Olá 😀\nTom: leve e próximo\nFim");
    expect(r.passos[r.primeiroPassoNoCampo]).toEqual(expect.objectContaining({ inicio: 7, trecho: "Tom: formal" }));
    expect(executarNoCampo(r.antes, r.passos)).toBe(r.depois);
  });

  it("lança com proposta fora de pendente, sem conteúdo, sem mudança ou com o diff de outro texto", () => {
    const { antes, depois } = promptComTrocas(4, [1]);
    const linhas = diffDeLinhas(antes, depois);
    expect(() => roteiroDaRevisao(proposta(antes, depois, { status: "aplicada" }), linhas)).toThrow("a proposta não está pendente");
    expect(() => roteiroDaRevisao(proposta(antes, depois, { status: "gerando" }), linhas)).toThrow("a proposta não está pendente");
    expect(() => roteiroDaRevisao(proposta(antes, null), linhas)).toThrow("a proposta não tem conteúdo");
    expect(() => roteiroDaRevisao(proposta(antes, antes), diffDeLinhas(antes, antes))).toThrow("a proposta não muda o prompt");
    expect(() => roteiroDoAjuste(proposta(antes, `${antes}\n`), diffDeLinhas(antes, `${antes}\n`))).toThrow("a proposta não muda o prompt");
    expect(() => roteiroDaRevisao(proposta("outro\ntexto", depois), linhas)).toThrow("o diff não é desta proposta");
  });
});

describe("legendaDosOutrosTrechos", () => {
  it("singular e plural", () => {
    expect(legendaDosOutrosTrechos(1)).toBe("e mais 1 trecho");
    expect(legendaDosOutrosTrechos(2)).toBe("e mais 2 trechos");
    expect(legendaDosOutrosTrechos(12)).toBe("e mais 12 trechos");
  });
});

describe("pedacosDaDigitacao", () => {
  const minimo = Math.ceil(CARACTERES_POR_SEGUNDO / HZ_DA_DIGITACAO);
  const maxPedacos = Math.floor((TETO_POR_TRECHO_MS * HZ_DA_DIGITACAO) / 1000);

  it("texto vazio dá []", () => {
    expect(pedacosDaDigitacao("")).toEqual([]);
  });

  it("texto curto entra no ritmo do protótipo (600 por segundo a 30 Hz: 20 por quadro)", () => {
    const texto = "x".repeat(50);
    expect(pedacosDaDigitacao(texto).map((p) => p.length)).toEqual([20, 20, 10]);
  });

  it("texto longo vira pedaços maiores, sem passar de 2,5 s a 30 Hz, e junto dá o texto exato", () => {
    const texto = "Responda com calma e clareza. ".repeat(800);
    const pedacos = pedacosDaDigitacao(texto);
    expect(pedacos.join("")).toBe(texto);
    expect(pedacos.length).toBeLessThanOrEqual(maxPedacos);
    expect((pedacos.length / HZ_DA_DIGITACAO) * 1000).toBeLessThanOrEqual(TETO_POR_TRECHO_MS);
    expect(pedacos[0].length).toBeGreaterThan(minimo);
    for (const p of pedacos.slice(0, -1)) expect(p.length).toBe(pedacos[0].length);
  });

  it("cada pedaço tem pelo menos o mínimo, menos o último, em qualquer tamanho", () => {
    for (const n of [1, 19, 20, 21, 1499, 1500, 1501, 4000]) {
      const pedacos = pedacosDaDigitacao("a".repeat(n));
      expect(pedacos.join("").length).toBe(n);
      expect(pedacos.length).toBeLessThanOrEqual(maxPedacos);
      for (const p of pedacos.slice(0, -1)) expect(p.length).toBeGreaterThanOrEqual(minimo);
    }
  });

  it("respeita outro teto e outro ritmo", () => {
    const pedacos = pedacosDaDigitacao("a".repeat(1000), 1000, 10);
    expect(pedacos.length).toBeLessThanOrEqual(10);
    expect(pedacos.join("")).toBe("a".repeat(1000));
    expect(pedacosDaDigitacao("abc", 0)).toEqual(["abc"]);
  });

  it("nunca corta um emoji ao meio", () => {
    const texto = "😀".repeat(45) + "ção";
    const pedacos = pedacosDaDigitacao(texto);
    expect(pedacos.join("")).toBe(texto);
    for (const p of pedacos) {
      // Nenhum pedaço começa com a segunda metade de um par nem acaba com a primeira.
      expect(p).not.toMatch(/^[\uDC00-\uDFFF]/);
      expect(p).not.toMatch(/[\uD800-\uDBFF]$/);
    }
    expect(Array.from(pedacos[0]).length).toBe(minimo);
  });

  it("nunca parte um grafema: família com ZWJ, tom de pele, bandeira e acento em NFD", () => {
    const familia = "👨‍👩‍👧";
    const juntos = [familia, "👍🏽", "🇧🇷", "e\u0301", "a"];
    // Cada um é um grafema só, e cai inteiro num pedaço (minimo + 1 grafemas: o corte cai no meio da lista).
    for (const g of juntos) expect(grafemasDe(g)).toEqual([g]);
    for (const deslocamento of [0, 1, 2, 3, 4]) {
      const texto = "x".repeat(minimo - 1 - deslocamento) + juntos.join("").repeat(3);
      const pedacos = pedacosDaDigitacao(texto);
      expect(pedacos.join("")).toBe(texto);
      for (const p of pedacos) {
        // Nenhum pedaço começa no meio de um grafema (ZWJ, tom de pele, acento ou a segunda letra da bandeira).
        expect(p).not.toMatch(/^(\u200D|\p{M}|[\u{1F3FB}-\u{1F3FF}]|👩|👧)/u);
        expect(p).not.toMatch(/\u200D$/u);
        expect(p.match(/[\u{1F1E6}-\u{1F1FF}]/gu)?.length ?? 0).toBeLessThanOrEqual(6);
        expect((p.match(/[\u{1F1E6}-\u{1F1FF}]/gu)?.length ?? 0) % 2).toBe(0);
      }
    }
    expect(pedacosDaDigitacao(familia.repeat(25))[0]).toBe(familia.repeat(minimo));
  });

  it("a reserva sem Intl.Segmenter também junta ZWJ, tom de pele, bandeira e acento", () => {
    expect(grafemasDeReserva("👨‍👩‍👧a👍🏽🇧🇷🇵🇹e\u0301")).toEqual(["👨‍👩‍👧", "a", "👍🏽", "🇧🇷", "🇵🇹", "e\u0301"]);
    const original = (Intl as { Segmenter?: unknown }).Segmenter;
    try {
      (Intl as { Segmenter?: unknown }).Segmenter = undefined;
      expect(grafemasDe("👨‍👩‍👧b")).toEqual(["👨‍👩‍👧", "b"]);
    } finally {
      (Intl as { Segmenter?: unknown }).Segmenter = original;
    }
  });
});
