import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEXTO_DO_MOTIVO, type PropostaAssistente } from "@/lib/assistente/propostas";
import { ALVOS, alvoDaAba, alvoDoMenu, rotaDoCaso, roteiroDeIrParaTela, roteiroDoDiagnostico, roteiroDoFato, seletorDoAlvo } from "@/lib/assistente/roteiro";
import { telaPorId } from "../../../../supabase/functions/_shared/assistente/telas.ts";
import type { Passo, Roteiro, RoteiroDaEspera, RoteiroDaRevisao } from "@/lib/assistente/roteiro";
import type { ResultadoDoRoteiro } from "@/lib/assistente/show";
import { ATRIBUTO_DA_CAMADA, ATRIBUTO_DO_ALVO } from "./alvos";
import { DURACAO_MAX_MS } from "./CursorDaAssistente";
import {
  ATRIBUTO_DO_REALCE, FOLGA_DA_CHEGADA_MS, INTERVALO_DO_APLICAR_MS, PAUSA_DO_CLIQUE_MS, TETO_DO_OPCIONAL_MS, useRoteiro, type OpcoesDoRoteiro,
} from "./useRoteiro";

// A digitação em pedaços de 3 caracteres: dá para contar os quadros. O resto
// do roteiro (estaNaRota, os alvos) é o de verdade.
vi.mock("@/lib/assistente/roteiro", async (original) => {
  const real = await original<typeof import("@/lib/assistente/roteiro")>();
  return {
    ...real,
    pedacosDaDigitacao: (texto: string) => texto.match(/[\s\S]{1,3}/g) ?? [],
  };
});

// No jsdom, isTrusted é sempre false: aqui todo evento de fora conta como da pessoa,
// menos quando um teste liga `soEventoDeVerdade` (aí vale a regra real, isTrusted).
// Os do próprio cursor nunca pausam (o executor marca quando é ele que dispara).
const pessoa = vi.hoisted(() => ({ soEventoDeVerdade: false }));
vi.mock("./alvos", async (original) => {
  const real = await original<typeof import("./alvos")>();
  return {
    ...real,
    eventoDaPessoa: (e: Event) => (pessoa.soEventoDeVerdade ? real.eventoDaPessoa(e) : true),
  };
});

const sel = seletorDoAlvo;
const CHEGADA = DURACAO_MAX_MS + FOLGA_DA_CHEGADA_MS;

/** Um elemento marcado e com tamanho (o jsdom não tem layout). */
function alvo<K extends keyof HTMLElementTagNameMap>(tag: K, nome: string, caixa = { left: 100, top: 100, width: 80, height: 30 }) {
  const el = document.createElement(tag);
  el.setAttribute(ATRIBUTO_DO_ALVO, nome);
  el.getBoundingClientRect = () =>
    ({
      ...caixa, x: caixa.left, y: caixa.top, right: caixa.left + caixa.width, bottom: caixa.top + caixa.height, toJSON() {},
    }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

function campoDoPrompt(valor: string) {
  const campo = alvo("textarea", ALVOS.campoPrompt, { left: 100, top: 100, width: 600, height: 300 });
  campo.value = valor;
  return campo;
}

const proposta = (id: string, status: PropostaAssistente["status"] = "pendente") => ({ id, status }) as PropostaAssistente;

/** A revisão com as trocas dadas, já com o depois calculado. */
function revisao(antes: string, trocas: { inicio: number; velho: string; novo: string }[], opcoes: { reduzido?: boolean } = {}): RoteiroDaRevisao {
  const passos: Passo[] = [];
  let depois = antes;
  for (const t of trocas) {
    passos.push({ tipo: "selecionar", alvos: [sel(ALVOS.campoPrompt)], inicio: t.inicio, trecho: t.velho });
    passos.push({ tipo: "digitarNoTrecho", alvos: [sel(ALVOS.campoPrompt)], ...t, deUmaVez: !!opcoes.reduzido });
    depois = depois.slice(0, t.inicio) + t.novo + depois.slice(t.inicio + t.velho.length);
  }
  passos.push({ tipo: "pararNoAplicar", alvos: [sel(ALVOS.aplicarNoCampo)], propostaId: "p1", legenda: "É só clicar para aplicar" });
  passos.push({ tipo: "clicar", alvos: [sel(ALVOS.abaVersoes)] });
  return { caminho: "revisao", propostaId: "p1", antes, depois, primeiroPassoNoCampo: 0, digitados: trocas.length, deUmaVez: 0, passos };
}

const fato = (passos: Passo[]): Roteiro => ({
  caminho: "fato", fato: { titulo: "Horário", texto: "Abre às 8h", pergunta: null, aviso: null }, passos,
});

let local = { pathname: "/dashboard", search: "" };

function montar(extra: Partial<OpcoesDoRoteiro> = {}) {
  const opcoes: OpcoesDoRoteiro = {
    papel: "admin",
    movimentoReduzido: false,
    esperarProposta: vi.fn(async () => null),
    navegar: vi.fn(),
    localizacao: () => local,
    ...extra,
  };
  const h = renderHook(() => useRoteiro(opcoes));
  return { ...h, opcoes };
}

type Montado = ReturnType<typeof montar>;

async function rodar(h: Montado, roteiro: Roteiro) {
  const saida: { r?: ResultadoDoRoteiro } = {};
  await act(async () => {
    void h.result.current.rodar(roteiro).then((r) => {
      saida.r = r;
    });
  });
  return saida;
}

const passar = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

const fase = (h: Montado) => h.result.current.estado.fase;

beforeEach(() => {
  vi.useFakeTimers();
  local = { pathname: "/dashboard", search: "" };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (window as { matchMedia?: unknown }).matchMedia;
  pessoa.soEventoDeVerdade = false;
  document.body.innerHTML = "";
});

describe("useRoteiro: a conferência antes do primeiro passo (critérios 4 e 5)", () => {
  it("alvo desconhecido: o roteiro é recusado e nada na tela se mexe", async () => {
    const h = montar();
    const aba = alvo("button", ALVOS.abaIa);
    const clicou = vi.fn();
    aba.addEventListener("click", clicou);
    const s = await rodar(h, fato([
      { tipo: "clicar", alvos: [sel(ALVOS.abaIa)] },
      { tipo: "clicar", alvos: [sel("botao-de-apagar")] },
    ]));
    await passar(5000);
    expect(s.r).toEqual({ tipo: "alvoRecusado", passo: 1, alvos: [sel("botao-de-apagar")] });
    expect(clicou).not.toHaveBeenCalled();
    expect(h.result.current.cursor.movimento).toBe(0);
    expect(fase(h)).toBe("parado");
  });

  it.each([ALVOS.aplicarNoCampo, ALVOS.salvarFato])(
    "%s num clicar recusa o roteiro inteiro antes do primeiro passo",
    async (nome) => {
      const h = montar();
      const aba = alvo("button", ALVOS.abaIa);
      const grava = alvo("button", nome);
      const tocou = vi.fn();
      aba.addEventListener("mousedown", tocou);
      grava.addEventListener("click", tocou);
      const s = await rodar(h, fato([
        { tipo: "clicar", alvos: [sel(ALVOS.abaIa)] },
        { tipo: "clicar", alvos: [sel(nome)] },
      ]));
      await passar(5000);
      expect(s.r).toEqual({ tipo: "alvoRecusado", passo: 1, alvos: [sel(nome)] });
      expect(tocou).not.toHaveBeenCalled();
      expect(h.result.current.cursor.movimento).toBe(0);
    },
  );

  it("membro: roteiro que não é irParaTela é recusado", async () => {
    const h = montar({ papel: "membro" });
    const aba = alvo("button", ALVOS.abaIa);
    const clicou = vi.fn();
    aba.addEventListener("click", clicou);
    const s = await rodar(h, fato([{ tipo: "clicar", alvos: [sel(ALVOS.abaIa)] }]));
    await passar(5000);
    expect(s.r).toEqual({ tipo: "alvoRecusado", passo: 0, alvos: [] });
    expect(clicou).not.toHaveBeenCalled();
    expect(h.result.current.cursor.movimento).toBe(0);
  });
});

describe("useRoteiro: o clique e o movimento", () => {
  it("o clique dispara pointerdown, mousedown, pointerup, mouseup e click, com o botão principal", async () => {
    const h = montar();
    const aba = alvo("button", ALVOS.abaIa);
    const eventos: string[] = [];
    for (const tipo of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      aba.addEventListener(tipo, (e) => eventos.push(`${e.type}:${(e as MouseEvent).button}`));
    }
    const s = await rodar(h, fato([{ tipo: "clicar", alvos: [sel(ALVOS.abaIa)] }]));
    await passar(CHEGADA + 500);
    expect(eventos).toEqual(["pointerdown:0", "mousedown:0", "pointerup:0", "mouseup:0", "click:0"]);
    expect(h.result.current.cursor.clique).toBe(1);
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("o próprio clique do cursor não pausa o show", async () => {
    const h = montar();
    alvo("button", ALVOS.abaIa);
    alvo("button", ALVOS.abaPersonalidade);
    const s = await rodar(h, fato([
      { tipo: "clicar", alvos: [sel(ALVOS.abaIa)] },
      { tipo: "clicar", alvos: [sel(ALVOS.abaPersonalidade)] },
    ]));
    await passar(2 * CHEGADA + 1000);
    expect(s.r).toEqual({ tipo: "terminou" });
    expect(h.result.current.cursor.clique).toBe(2);
  });

  it("anda até o centro do alvo, e a chegada de um movimento velho é ignorada", async () => {
    const h = montar();
    alvo("button", ALVOS.abaIa, { left: 100, top: 100, width: 80, height: 30 });
    alvo("button", ALVOS.abaPersonalidade, { left: 300, top: 200, width: 40, height: 20 });
    const s = await rodar(h, fato([
      { tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 0 },
      { tipo: "passar", alvos: [sel(ALVOS.abaPersonalidade)], pausaMs: 0 },
    ]));
    expect(h.result.current.cursor).toMatchObject({ posicao: { x: 140, y: 115 }, movimento: 1 });
    await act(async () => h.result.current.aoChegar(1));
    await passar(1);
    expect(h.result.current.cursor).toMatchObject({ posicao: { x: 320, y: 210 }, movimento: 2 });
    // Chega de novo o movimento 1 (velho): o passo 2 não pode seguir por ele.
    await act(async () => h.result.current.aoChegar(1));
    await passar(100);
    expect(s.r).toBeUndefined();
    await act(async () => h.result.current.aoChegar(2));
    await passar(1);
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("sem a chegada, o teto de reserva segue o passo", async () => {
    const h = montar();
    alvo("button", ALVOS.abaIa);
    const s = await rodar(h, fato([{ tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 0 }]));
    await passar(CHEGADA - 50);
    expect(s.r).toBeUndefined();
    await passar(100);
    expect(s.r).toEqual({ tipo: "terminou" });
    // No fim, o cursor volta para casa.
    expect(h.result.current.cursor.posicao).toBeNull();
  });

  it("o alvo que não aparece esgota o tempo", async () => {
    const h = montar();
    const s = await rodar(h, fato([{ tipo: "clicar", alvos: [sel(ALVOS.abaIa)] }]));
    await passar(8200);
    expect(s.r).toEqual({ tipo: "tempoEsgotado", passo: 0 });
  });
});

describe("useRoteiro: o ir", () => {
  it("já na rota, não faz nada", async () => {
    local = { pathname: "/settings/ia", search: "" };
    const h = montar();
    const item = alvo("a", ALVOS.menuConfiguracoes);
    const clicou = vi.fn();
    item.addEventListener("click", clicou);
    const s = await rodar(h, fato([{ tipo: "ir", rota: "/settings", alvos: [sel(ALVOS.menuConfiguracoes)] }]));
    await passar(10);
    expect(clicou).not.toHaveBeenCalled();
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("clica no item do menu e completa a busca da rota com replace", async () => {
    const h = montar();
    const item = alvo("a", ALVOS.menuWhatsapp);
    item.addEventListener("click", () => {
      local = { pathname: "/whatsapp", search: "" };
    });
    const s = await rodar(h, fato([{ tipo: "ir", rota: "/whatsapp?conversa=c1&mensagem=m1", alvos: [sel(ALVOS.menuWhatsapp)] }]));
    await passar(CHEGADA + 500);
    expect(h.opcoes.navegar).toHaveBeenCalledWith("/whatsapp?conversa=c1&mensagem=m1", { replace: true });
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("sem o item à vista, navega pela rota", async () => {
    const h = montar();
    await rodar(h, fato([{ tipo: "ir", rota: "/settings", alvos: [sel(ALVOS.menuConfiguracoes)] }]));
    await passar(10);
    expect(h.opcoes.navegar).toHaveBeenCalledWith("/settings");
  });

  it("com esperarAlvo, espera a aba que chega depois e clica nela, sem ir pela rota", async () => {
    local = { pathname: "/settings", search: "" };
    const h = montar();
    const s = await rodar(h, fato([{ tipo: "ir", rota: "/settings/ia", alvos: [sel(alvoDaAba("ia"))], esperarAlvo: true }]));
    await passar(TETO_DO_OPCIONAL_MS - 500);
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    // A tela de Configurações carregou: a aba aparece antes do teto.
    const aba = alvo("button", alvoDaAba("ia"));
    const clicou = vi.fn(() => {
      local = { pathname: "/settings/ia", search: "" };
    });
    aba.addEventListener("click", clicou);
    await passar(CHEGADA + 500);
    expect(clicou).toHaveBeenCalledTimes(1);
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("com esperarAlvo, a aba que não chega até TETO_DO_OPCIONAL_MS: vai pela rota", async () => {
    local = { pathname: "/settings", search: "" };
    const h = montar();
    const s = await rodar(h, fato([{ tipo: "ir", rota: "/settings/ia", alvos: [sel(alvoDaAba("ia"))], esperarAlvo: true }]));
    await passar(TETO_DO_OPCIONAL_MS - 100);
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    await passar(200);
    expect(h.opcoes.navegar).toHaveBeenCalledWith("/settings/ia");
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("membro: o irParaTela de uma área anda até o item do menu e clica", async () => {
    const h = montar({ papel: "membro" });
    const item = alvo("a", alvoDoMenu("contatos"));
    const clicou = vi.fn(() => {
      local = { pathname: "/contacts", search: "" };
    });
    item.addEventListener("click", clicou);
    const s = await rodar(h, roteiroDeIrParaTela(telaPorId("contatos")!));
    await passar(CHEGADA + 500);
    expect(clicou).toHaveBeenCalledTimes(1);
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("na tela de detalhe, o irParaTela da área não pula: clica no menu e leva à lista", async () => {
    local = { pathname: "/deals/abc", search: "" };
    const h = montar({ papel: "membro" });
    const item = alvo("a", alvoDoMenu("negocios"));
    const clicou = vi.fn(() => {
      local = { pathname: "/deals", search: "" };
    });
    item.addEventListener("click", clicou);
    const s = await rodar(h, roteiroDeIrParaTela(telaPorId("negocios")!));
    await passar(CHEGADA + 500);
    expect(clicou).toHaveBeenCalledTimes(1);
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("na tela de detalhe, o clique que não sai dela: o irParaTela da área leva à lista pela rota, com replace", async () => {
    local = { pathname: "/deals/abc", search: "" };
    const h = montar({ papel: "membro" });
    const item = alvo("a", alvoDoMenu("negocios"));
    // O clique falso não muda a rota: a tela continua no detalhe.
    const clicou = vi.fn();
    item.addEventListener("click", clicou);
    const s = await rodar(h, roteiroDeIrParaTela(telaPorId("negocios")!));
    await passar(CHEGADA + 500);
    expect(clicou).toHaveBeenCalledTimes(1);
    expect(local.pathname).toBe("/deals/abc");
    expect(h.opcoes.navegar).toHaveBeenCalledTimes(1);
    expect(h.opcoes.navegar).toHaveBeenCalledWith("/deals", { replace: true });
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("na própria lista, o irParaTela da área pula o passo", async () => {
    local = { pathname: "/deals/", search: "?funil=2" };
    const h = montar({ papel: "membro" });
    const item = alvo("a", alvoDoMenu("negocios"));
    const clicou = vi.fn();
    item.addEventListener("click", clicou);
    const s = await rodar(h, roteiroDeIrParaTela(telaPorId("negocios")!));
    await passar(10);
    expect(clicou).not.toHaveBeenCalled();
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("o ir sem exato continua pulando dentro da rota (/deals/abc conta como /deals)", async () => {
    local = { pathname: "/deals/abc", search: "" };
    const h = montar();
    const item = alvo("a", alvoDoMenu("negocios"));
    const clicou = vi.fn();
    item.addEventListener("click", clicou);
    const s = await rodar(h, fato([{ tipo: "ir", rota: "/deals", alvos: [sel(alvoDoMenu("negocios"))] }]));
    await passar(10);
    expect(clicou).not.toHaveBeenCalled();
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("membro: o irParaTela de uma tela só de administrador é recusado", async () => {
    const h = montar({ papel: "membro" });
    alvo("a", ALVOS.menuConfiguracoes);
    const s = await rodar(h, roteiroDeIrParaTela(telaPorId("config-ia")!));
    await passar(5000);
    expect(s.r).toEqual({ tipo: "alvoRecusado", passo: 0, alvos: [] });
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
  });
});

describe("useRoteiro: a digitação no campo", () => {
  it("seleciona o trecho e digita só ele, a 30 Hz, em pedaços, e para no Aplicar sem gravar", async () => {
    const h = montar();
    const campo = campoDoPrompt("Seja breve.\nUse emojis.\nFim.");
    alvo("button", ALVOS.aplicarNoCampo);
    const valores: string[] = [];
    campo.addEventListener("input", () => valores.push(campo.value));
    const r = revisao(campo.value, [{ inicio: 12, velho: "Use emojis.", novo: "Sem emojis." }]);
    await rodar(h, r);
    await passar(CHEGADA + 100);
    expect(campo.selectionStart).toBe(12);
    expect(campo.selectionEnd).toBe(23);
    await passar(2000);
    expect(fase(h)).toBe("noAplicar");
    expect(campo.value).toBe(r.depois);
    // "Sem emojis." em pedaços de 3: 4 trocas, cada uma visível para o React.
    expect(valores).toEqual([
      "Seja breve.\nSem\nFim.",
      "Seja breve.\nSem em\nFim.",
      "Seja breve.\nSem emoji\nFim.",
      "Seja breve.\nSem emojis.\nFim.",
    ]);
  });

  it("com movimento reduzido, o texto entra de uma vez e a rolagem não anima", async () => {
    const h = montar({ movimentoReduzido: true });
    const campo = campoDoPrompt("a\nb\nc");
    campo.getBoundingClientRect = () =>
      ({ left: 0, top: 2000, right: 600, bottom: 2300, width: 600, height: 300, x: 0, y: 2000, toJSON() {} }) as DOMRect;
    const rolar = vi.fn();
    campo.scrollIntoView = rolar;
    alvo("button", ALVOS.aplicarNoCampo);
    let trocas = 0;
    campo.addEventListener("input", () => trocas++);
    await rodar(h, revisao(campo.value, [{ inicio: 2, velho: "b", novo: "um texto bem mais comprido que três letras" }]));
    await passar(2 * CHEGADA + 1000);
    expect(fase(h)).toBe("noAplicar");
    expect(trocas).toBe(1);
    expect(campo.value).toBe("a\num texto bem mais comprido que três letras\nc");
    expect(rolar).toHaveBeenCalledWith(expect.objectContaining({ behavior: "auto" }));
  });

  it("espera o campo carregar o texto salvo antes de mexer", async () => {
    const h = montar();
    const campo = campoDoPrompt("");
    alvo("button", ALVOS.aplicarNoCampo);
    const r = revisao("um\ndois", [{ inicio: 3, velho: "dois", novo: "três" }]);
    const s = await rodar(h, r);
    await passar(1500);
    campo.value = "um\ndois";
    await passar(CHEGADA + 3000);
    expect(s.r).toBeUndefined();
    expect(fase(h)).toBe("noAplicar");
    expect(campo.value).toBe("um\ntrês");
  });

  it("campo com outro texto: para com campoDiferente e não toca em nada", async () => {
    const h = montar();
    const campo = campoDoPrompt("o que a pessoa escreveu");
    const s = await rodar(h, revisao("um\ndois", [{ inicio: 3, velho: "dois", novo: "três" }]));
    await passar(8500);
    expect(s.r).toEqual({ tipo: "parou", motivo: "campoDiferente", passo: 0 });
    expect(campo.value).toBe("o que a pessoa escreveu");
  });

  it("trecho fora do lugar: para com campoDiferente", async () => {
    const h = montar();
    campoDoPrompt("um\ndois");
    const r = revisao("um\ndois", [{ inicio: 3, velho: "dois", novo: "três" }]);
    (r.passos[0] as { inicio: number }).inicio = 1;
    const s = await rodar(h, r);
    await passar(100);
    expect(s.r).toEqual({ tipo: "parou", motivo: "campoDiferente", passo: 0 });
  });
});

describe("useRoteiro: pausa, Esc e Parar (critério 3)", () => {
  it("clique da pessoa na página pausa enquanto o cursor anda; dentro da camada, não", async () => {
    const h = montar();
    alvo("button", ALVOS.abaIa);
    const painel = document.createElement("div");
    painel.setAttribute(ATRIBUTO_DA_CAMADA, "");
    const entrada = document.createElement("input");
    painel.appendChild(entrada);
    document.body.appendChild(painel);
    const s = await rodar(h, fato([{ tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 5000 }]));
    await passar(CHEGADA + 100);
    expect(fase(h)).toBe("andando");
    fireEvent.pointerDown(entrada);
    fireEvent.keyDown(entrada, { key: "p" });
    await passar(1);
    expect(fase(h)).toBe("andando");
    fireEvent.pointerDown(document.body);
    await passar(1);
    expect(s.r).toEqual({ tipo: "pausou", passo: 0 });
    expect(fase(h)).toBe("pausado");
    // Continuar segue do passo em que pausou.
    let fim: ResultadoDoRoteiro | undefined;
    await act(async () => {
      void h.result.current.continuar().then((r) => {
        fim = r;
      });
    });
    await passar(CHEGADA + 5100);
    expect(fim).toEqual({ tipo: "terminou" });
  });

  it("tecla da pessoa na página também pausa", async () => {
    const h = montar();
    alvo("button", ALVOS.abaIa);
    const s = await rodar(h, fato([{ tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 5000 }]));
    await passar(100);
    fireEvent.keyDown(document.body, { key: "a" });
    await passar(1);
    expect(s.r).toEqual({ tipo: "pausou", passo: 0 });
  });

  it("parado no Aplicar, clique e tecla não pausam", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    alvo("button", ALVOS.aplicarNoCampo);
    const s = await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]));
    await passar(2 * CHEGADA + 2000);
    expect(fase(h)).toBe("noAplicar");
    fireEvent.pointerDown(campo);
    fireEvent.keyDown(campo, { key: "x" });
    await passar(50);
    expect(fase(h)).toBe("noAplicar");
    expect(s.r).toBeUndefined();
  });

  it("com o \"Foi isto?\" na tela, clique não pausa; o realce sai com o Parar", async () => {
    const h = montar();
    const msg = alvo("div", "whatsapp-mensagem-m1");
    const s = await rodar(h, fato([{ tipo: "marcarMensagem", alvos: [sel("whatsapp-mensagem-m1")], legenda: "Foi isto?" }]));
    await passar(CHEGADA + 100);
    expect(fase(h)).toBe("naMensagem");
    expect(msg.hasAttribute(ATRIBUTO_DO_REALCE)).toBe(true);
    expect(h.result.current.cursor.legenda).toBe("Foi isto?");
    fireEvent.pointerDown(document.body);
    await passar(10);
    expect(fase(h)).toBe("naMensagem");
    await act(async () => h.result.current.parar("respondeu"));
    await passar(1);
    expect(s.r).toEqual({ tipo: "parou", motivo: "respondeu", passo: 0 });
    expect(msg.hasAttribute(ATRIBUTO_DO_REALCE)).toBe(false);
  });

  it("Esc no Aplicar encerra e devolve o campo ao valor salvo", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois\ntrês");
    alvo("button", ALVOS.aplicarNoCampo);
    const r = revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "DOIS NOVO" }]);
    const s = await rodar(h, r);
    await passar(2 * CHEGADA + 2000);
    expect(campo.value).toBe(r.depois);
    const visto: string[] = [];
    campo.addEventListener("input", () => visto.push(campo.value));
    fireEvent.keyDown(document.body, { key: "Escape" });
    await passar(1);
    expect(s.r).toEqual({ tipo: "parou", motivo: "esc", passo: 2 });
    expect(campo.value).toBe("um\ndois\ntrês");
    // O React fica sabendo (o evento input), senão o estado dele mostraria o texto novo.
    expect(visto).toEqual(["um\ndois\ntrês"]);
    expect(fase(h)).toBe("parado");
    expect(h.result.current.cursor.posicao).toBeNull();
  });

  it("Parar no meio da digitação: nada fica pela metade", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    const s = await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "um texto comprido" }]));
    await passar(CHEGADA + 500 + 80);
    expect(campo.value).not.toBe("um\ndois");
    await act(async () => h.result.current.parar());
    await passar(1);
    expect(s.r).toMatchObject({ tipo: "parou", motivo: "pessoa" });
    expect(campo.value).toBe("um\ndois");
  });

  it("pausa no meio da digitação: o trecho volta e, ao continuar, entra de novo inteiro", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    alvo("button", ALVOS.aplicarNoCampo);
    const r = revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "um texto comprido" }]);
    const s = await rodar(h, r);
    await passar(CHEGADA + 500 + 80);
    fireEvent.pointerDown(document.body);
    await passar(1);
    expect(s.r).toEqual({ tipo: "pausou", passo: 1 });
    expect(campo.value).toBe("um\ndois");
    await act(async () => {
      void h.result.current.continuar();
    });
    await passar(CHEGADA + 2000);
    expect(fase(h)).toBe("noAplicar");
    expect(campo.value).toBe(r.depois);
  });

  it("pessoa mexeu no campo durante a pausa: ao continuar, para com campoDiferente", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois\ntrês");
    const r = revisao(campo.value, [
      { inicio: 3, velho: "dois", novo: "2" },
      { inicio: 5, velho: "três", novo: "3" },
    ]);
    await rodar(h, r);
    await passar(CHEGADA + 1000);
    fireEvent.pointerDown(document.body);
    await passar(1);
    expect(fase(h)).toBe("pausado");
    campo.value = "outra coisa";
    let fim: ResultadoDoRoteiro | undefined;
    await act(async () => {
      void h.result.current.continuar().then((x) => {
        fim = x;
      });
    });
    await passar(10);
    expect(fim).toMatchObject({ tipo: "parou", motivo: "campoDiferente" });
  });
});

describe("useRoteiro: o foco", () => {
  it("não tira o foco do painel e, no fim, o foco fica onde estava", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    alvo("button", ALVOS.aplicarNoCampo);
    const painel = document.createElement("div");
    painel.setAttribute(ATRIBUTO_DA_CAMADA, "");
    const entrada = document.createElement("input");
    painel.appendChild(entrada);
    document.body.appendChild(painel);
    entrada.focus();
    await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]));
    await passar(2 * CHEGADA + 2000);
    expect(fase(h)).toBe("noAplicar");
    expect(document.activeElement).toBe(entrada);
  });

  it("com o foco no \"Parar\" da barra (um botão da camada), o selecionar foca o campo e devolve o foco no fim", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    const barra = document.createElement("div");
    barra.setAttribute(ATRIBUTO_DA_CAMADA, "");
    const parar = document.createElement("button");
    parar.textContent = "Parar";
    barra.appendChild(parar);
    document.body.appendChild(barra);
    parar.focus();
    await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]));
    await passar(CHEGADA + 100);
    expect(document.activeElement).toBe(campo);
    expect([campo.selectionStart, campo.selectionEnd]).toEqual([3, 7]);
    await act(async () => h.result.current.parar());
    await passar(1);
    expect(document.activeElement).toBe(parar);
  });

  it("com o foco no compositor do painel (contenteditable), o selecionar não tira o foco dele", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    const painel = document.createElement("div");
    painel.setAttribute(ATRIBUTO_DA_CAMADA, "");
    const compositor = document.createElement("div");
    compositor.setAttribute("contenteditable", "true");
    compositor.tabIndex = 0;
    painel.appendChild(compositor);
    document.body.appendChild(painel);
    compositor.focus();
    expect(document.activeElement).toBe(compositor);
    await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]));
    await passar(CHEGADA + 100);
    expect(document.activeElement).toBe(compositor);
  });

  it("foca o campo para mostrar a seleção e devolve o foco a quem tinha ao terminar", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    const botao = document.createElement("button");
    document.body.appendChild(botao);
    botao.focus();
    await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]));
    await passar(CHEGADA + 100);
    expect(document.activeElement).toBe(campo);
    await act(async () => h.result.current.parar());
    await passar(1);
    expect(document.activeElement).toBe(botao);
  });
});

describe("useRoteiro: o Aplicar e a decisão", () => {
  it("aplicada: segue para a aba Versões e não desfaz o texto no fim", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    alvo("button", ALVOS.aplicarNoCampo);
    const versoes = alvo("button", ALVOS.abaVersoes);
    const abriu = vi.fn();
    versoes.addEventListener("mousedown", abriu);
    const r = revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]);
    const s = await rodar(h, r);
    await passar(2 * CHEGADA + 2000);
    // Outra proposta: ignora.
    await act(async () => h.result.current.registrarDecisao("outra", { ok: true }));
    await passar(10);
    expect(fase(h)).toBe("noAplicar");
    await act(async () => h.result.current.registrarDecisao("p1", { ok: true, versao: 4 }));
    await passar(CHEGADA + 500);
    expect(abriu).toHaveBeenCalledTimes(1);
    expect(s.r).toEqual({ tipo: "terminou" });
    expect(campo.value).toBe(r.depois);
  });

  it("recusada: fica no Aplicar com o aviso", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    alvo("button", ALVOS.aplicarNoCampo);
    await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]));
    await passar(2 * CHEGADA + 2000);
    await act(async () => h.result.current.registrarDecisao("p1", { ok: false, motivo: "prompt_mudou" }));
    await passar(10);
    expect(h.result.current.estado).toMatchObject({ fase: "noAplicar", aviso: expect.any(String) });
  });

  it("descartada: para e o campo volta ao salvo", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    alvo("button", ALVOS.aplicarNoCampo);
    const s = await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]));
    await passar(2 * CHEGADA + 2000);
    await act(async () => h.result.current.registrarDecisao("p1", { ok: true }, "descartar"));
    await passar(10);
    expect(s.r).toEqual({ tipo: "parou", motivo: "descartada", passo: 2 });
    expect(campo.value).toBe("um\ndois");
  });

  it("o \"pode\" clica no Salvar fato só quando está parado nele", async () => {
    const h = montar();
    alvo("button", ALVOS.abaConhecimento);
    const salvar = alvo("button", ALVOS.salvarFato);
    const salvou = vi.fn();
    salvar.addEventListener("click", salvou);
    const s = await rodar(h, fato([
      { tipo: "passar", alvos: [sel(ALVOS.abaConhecimento)], pausaMs: 0 },
      { tipo: "pararNoAplicar", alvos: [sel(ALVOS.salvarFato)], propostaId: null },
    ]));
    expect(h.result.current.clicarNoAplicar()).toBe(false);
    await passar(2 * CHEGADA + 500);
    expect(fase(h)).toBe("noAplicar");
    let clicou = false;
    await act(async () => {
      clicou = h.result.current.clicarNoAplicar();
    });
    expect(clicou).toBe(true);
    expect(salvou).toHaveBeenCalledTimes(1);
    await passar(10);
    expect(s.r).toEqual({ tipo: "terminou" });
  });
});

describe("useRoteiro: a espera e a continuação", () => {
  it("a revisão da mesma proposta segue do campo, sem voltar para casa nem repetir o caminho", async () => {
    const pronta = proposta("p1");
    const h = montar({ esperarProposta: vi.fn(async () => pronta) });
    const aba = alvo("button", ALVOS.abaPersonalidade);
    const campo = campoDoPrompt("um\ndois");
    alvo("button", ALVOS.aplicarNoCampo);
    const tocouAba = vi.fn();
    aba.addEventListener("mousedown", tocouAba);
    const espera: RoteiroDaEspera = {
      caminho: "espera", propostaId: "p1", caminhoDoServidor: "inteiro",
      passos: [
        { tipo: "clicar", alvos: [sel(ALVOS.abaPersonalidade)] },
        { tipo: "passar", alvos: [sel(ALVOS.campoPrompt)], pausaMs: 0 },
        { tipo: "esperarProposta", propostaId: "p1", tetoMs: 180_000 },
      ],
    };
    const s1 = await rodar(h, espera);
    await passar(2 * CHEGADA + 500);
    expect(s1.r).toEqual({ tipo: "terminou", proposta: pronta });
    expect(h.result.current.cursor.posicao).not.toBeNull();
    expect(tocouAba).toHaveBeenCalledTimes(1);

    const base = revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]);
    const continuacao: RoteiroDaRevisao = {
      ...base,
      passos: [espera.passos[0], espera.passos[1], ...base.passos],
      primeiroPassoNoCampo: 2,
    };
    const s2 = await rodar(h, continuacao);
    expect(h.result.current.cursor.posicao).not.toBeNull();
    await passar(2 * CHEGADA + 2000);
    expect(tocouAba).toHaveBeenCalledTimes(1);
    expect(fase(h)).toBe("noAplicar");
    expect(campo.value).toBe("um\ntrês");
    // O campo guardado na espera ainda volta ao salvo se a pessoa parar.
    await act(async () => h.result.current.parar());
    await passar(1);
    expect(s2.r).toMatchObject({ tipo: "parou", motivo: "pessoa" });
    expect(campo.value).toBe("um\ndois");
  });

  it("proposta que falhou: para com propostaFora", async () => {
    const h = montar({ esperarProposta: vi.fn(async () => proposta("p1", "falhou")) });
    const s = await rodar(h, {
      caminho: "espera", propostaId: "p1", caminhoDoServidor: null,
      passos: [{ tipo: "esperarProposta", propostaId: "p1", tetoMs: 180_000 }],
    });
    await passar(10);
    expect(s.r).toEqual({ tipo: "parou", motivo: "propostaFora", passo: 0 });
  });

  it("outro roteiro (que não é continuação) para o que está em curso", async () => {
    const h = montar();
    alvo("button", ALVOS.abaIa);
    alvo("button", ALVOS.abaConhecimento);
    const s1 = await rodar(h, fato([{ tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 5000 }]));
    await passar(100);
    const s2 = await rodar(h, fato([{ tipo: "passar", alvos: [sel(ALVOS.abaConhecimento)], pausaMs: 0 }]));
    await passar(CHEGADA + 100);
    expect(s1.r).toEqual({ tipo: "parou", motivo: "interrompido", passo: 0 });
    expect(s2.r).toEqual({ tipo: "terminou" });
  });
});

/** O Aplicar longe do campo: dá para saber quando o cursor anda até ele. */
const CAIXA_DO_APLICAR = { left: 300, top: 450, width: 80, height: 30 };
const CENTRO_DO_APLICAR = { x: 340, y: 465 };

/** Uma revisão de duas trocas, pausada no meio (o cursor indo ao segundo trecho). */
async function revisaoDeDuasTrocas(h: Montado) {
  const campo = campoDoPrompt("um\ndois\ntrês");
  alvo("button", ALVOS.aplicarNoCampo, CAIXA_DO_APLICAR);
  const r = revisao(campo.value, [
    { inicio: 3, velho: "dois", novo: "2" },
    { inicio: 5, velho: "três", novo: "3" },
  ]);
  const s = await rodar(h, r);
  await passar(CHEGADA + 1000);
  expect(h.result.current.estado).toMatchObject({ fase: "andando", passo: 2 });
  return { campo, r, s };
}

/** Uma revisão de uma troca, já parada no Aplicar. */
async function noAplicar(h: Montado) {
  const campo = campoDoPrompt("um\ndois");
  const aplicar = alvo("button", ALVOS.aplicarNoCampo, CAIXA_DO_APLICAR);
  const r = revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]);
  const s = await rodar(h, r);
  await passar(2 * CHEGADA + 2000);
  expect(fase(h)).toBe("noAplicar");
  return { campo, aplicar, r, s };
}

describe("useRoteiro: o fim que não volta pelo rodar (aoEncerrar)", () => {
  it("Esc com o show pausado encerra, devolve o campo e avisa o contexto", async () => {
    const aoEncerrar = vi.fn();
    const h = montar({ aoEncerrar });
    const { campo, s } = await revisaoDeDuasTrocas(h);
    expect(campo.value).toBe("um\n2\ntrês");
    fireEvent.pointerDown(document.body);
    await passar(1);
    expect(s.r).toEqual({ tipo: "pausou", passo: 2 });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await passar(1);
    expect(aoEncerrar).toHaveBeenCalledTimes(1);
    expect(aoEncerrar).toHaveBeenCalledWith("esc");
    expect(fase(h)).toBe("parado");
    expect(campo.value).toBe("um\ndois\ntrês");
    expect(h.result.current.cursor.posicao).toBeNull();
  });

  it("\"Parar\" com o show pausado também avisa; com o laço rodando, o resultado vai pelo rodar", async () => {
    const aoEncerrar = vi.fn();
    const h = montar({ aoEncerrar });
    const { s } = await revisaoDeDuasTrocas(h);
    fireEvent.pointerDown(document.body);
    await passar(1);
    await act(async () => h.result.current.parar());
    expect(aoEncerrar).toHaveBeenCalledWith("pessoa");
    expect(s.r).toEqual({ tipo: "pausou", passo: 2 });

    const aoEncerrar2 = vi.fn();
    const h2 = montar({ aoEncerrar: aoEncerrar2 });
    alvo("button", ALVOS.abaIa);
    const s2 = await rodar(h2, fato([{ tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 5000 }]));
    await passar(100);
    await act(async () => h2.result.current.parar());
    await passar(1);
    expect(s2.r).toMatchObject({ tipo: "parou", motivo: "pessoa" });
    expect(aoEncerrar2).not.toHaveBeenCalled();
  });
});

describe("useRoteiro: o Aplicar (combinados com a tela)", () => {
  it("a fase vira \"noAplicar\" antes de o cursor andar até o botão", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    alvo("button", ALVOS.aplicarNoCampo, CAIXA_DO_APLICAR);
    await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]));
    let indo = false;
    for (let t = 0; t < 4000 && !indo; t += 20) {
      await passar(20);
      const pos = h.result.current.cursor.posicao;
      indo = pos?.x === CENTRO_DO_APLICAR.x && pos?.y === CENTRO_DO_APLICAR.y;
    }
    expect(indo).toBe(true);
    // O cursor acabou de sair para o Aplicar (a chegada leva até CHEGADA), e a fase já é a dele.
    expect(fase(h)).toBe("noAplicar");
  });

  it("a recusa que chega com o cursor ainda indo fica na fila: no Aplicar, aparece o aviso", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    alvo("button", ALVOS.aplicarNoCampo, CAIXA_DO_APLICAR);
    await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "três" }]));
    while (h.result.current.cursor.posicao?.x !== CENTRO_DO_APLICAR.x) await passar(20);
    await act(async () => h.result.current.registrarDecisao("p1", { ok: false, motivo: "prompt_mudou" }));
    await passar(CHEGADA + 50);
    expect(h.result.current.estado).toMatchObject({ fase: "noAplicar", aviso: TEXTO_DO_MOTIVO.prompt_mudou });
  });

  it("aplicada pelo card com o show pausado: encerra sem devolver o campo e avisa o contexto", async () => {
    const aoEncerrar = vi.fn();
    const h = montar({ aoEncerrar });
    const { campo, r } = await revisaoDeDuasTrocas(h);
    fireEvent.pointerDown(document.body);
    await passar(1);
    expect(fase(h)).toBe("pausado");
    // O AISettings recarrega o campo com o texto aplicado.
    campo.value = r.depois;
    await act(async () => h.result.current.registrarDecisao("p1", { ok: true, versao: 4 }));
    await passar(1);
    expect(aoEncerrar).toHaveBeenCalledWith("aplicada");
    expect(fase(h)).toBe("parado");
    expect(campo.value).toBe(r.depois);
  });

  it("aplicada pelo card com o cursor ainda indo: nada volta ao texto velho, e o show segue para Versões", async () => {
    const h = montar();
    const { campo, r, s } = await revisaoDeDuasTrocas(h);
    const versoes = alvo("button", ALVOS.abaVersoes);
    const abriu = vi.fn();
    versoes.addEventListener("mousedown", abriu);
    campo.value = r.depois;
    await act(async () => h.result.current.registrarDecisao("p1", { ok: true, versao: 4 }));
    await passar(3 * CHEGADA + 2000);
    expect(s.r).toEqual({ tipo: "terminou" });
    expect(abriu).toHaveBeenCalledTimes(1);
    expect(campo.value).toBe(r.depois);
  });

  it("o Aplicar sumiu da tela (a pessoa mudou de tela): para com \"interrompido\"", async () => {
    const h = montar();
    const { aplicar, s } = await noAplicar(h);
    aplicar.remove();
    await passar(INTERVALO_DO_APLICAR_MS + 10);
    expect(s.r).toEqual({ tipo: "parou", motivo: "interrompido", passo: 2 });
    expect(fase(h)).toBe("parado");
  });

  it("o Aplicar trocado por outro igual (a tela redesenhou): continua, e o \"pode\" clica no novo", async () => {
    const h = montar();
    const { aplicar, s } = await noAplicar(h);
    aplicar.remove();
    const novo = alvo("button", ALVOS.aplicarNoCampo, CAIXA_DO_APLICAR);
    const clicou = vi.fn();
    novo.addEventListener("click", clicou);
    await passar(3 * INTERVALO_DO_APLICAR_MS);
    expect(s.r).toBeUndefined();
    expect(fase(h)).toBe("noAplicar");
    let ok = false;
    await act(async () => {
      ok = h.result.current.clicarNoAplicar();
    });
    expect(ok).toBe(true);
    expect(clicou).toHaveBeenCalledTimes(1);
  });

  it("o \"pode\" não clica num botão que deixou de ser um alvo permitido", async () => {
    const h = montar();
    const { aplicar } = await noAplicar(h);
    const clicou = vi.fn();
    aplicar.addEventListener("click", clicou);
    aplicar.setAttribute(ATRIBUTO_DO_ALVO, "botao-de-apagar");
    expect(h.result.current.clicarNoAplicar()).toBe(false);
    expect(clicou).not.toHaveBeenCalled();
  });

  it("cada recusa não deixa um ouvinte de abort a mais", async () => {
    const h = montar();
    await noAplicar(h);
    const prototipo = Object.getPrototypeOf(AbortSignal.prototype) as EventTarget;
    const poe = vi.spyOn(prototipo, "addEventListener");
    const tira = vi.spyOn(prototipo, "removeEventListener");
    const deAbort = (spy: typeof poe) =>
      spy.mock.calls.filter((args, n) => args[0] === "abort" && spy.mock.contexts[n] instanceof AbortSignal).length;
    for (let n = 0; n < 5; n++) {
      await act(async () => h.result.current.registrarDecisao("p1", { ok: false, motivo: "prompt_mudou" }));
      await passar(10);
    }
    expect(fase(h)).toBe("noAplicar");
    expect(deAbort(poe) - deAbort(tira)).toBeLessThanOrEqual(0);
  });
});

describe("useRoteiro: parado no Aplicar ou no \"Foi isto?\", o cursor acompanha a tela", () => {
  it("rolagem e redimensionamento: no máximo um movimento curto por quadro, até o alvo", async () => {
    const h = montar();
    const { aplicar } = await noAplicar(h);
    const antes = h.result.current.cursor.movimento;
    aplicar.getBoundingClientRect = () =>
      ({ left: 300, top: 200, width: 80, height: 30, right: 380, bottom: 230, x: 300, y: 200, toJSON() {} }) as DOMRect;
    const caixa = document.createElement("div");
    document.body.appendChild(caixa);
    // A rolagem de uma caixa qualquer (não sobe): o executor ouve na captura.
    caixa.dispatchEvent(new Event("scroll"));
    caixa.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    await passar(50);
    expect(h.result.current.cursor.movimento).toBe(antes + 1);
    expect(h.result.current.cursor.posicao).toEqual({ x: 340, y: 215, curto: true });
    aplicar.getBoundingClientRect = () =>
      ({ left: 500, top: 200, width: 80, height: 30, right: 580, bottom: 230, x: 500, y: 200, toJSON() {} }) as DOMRect;
    window.dispatchEvent(new Event("resize"));
    await passar(50);
    expect(h.result.current.cursor.movimento).toBe(antes + 2);
    expect(h.result.current.cursor.posicao).toEqual({ x: 540, y: 215, curto: true });
    // Rolagem que não mexe no alvo não move o cursor.
    window.dispatchEvent(new Event("scroll"));
    await passar(50);
    expect(h.result.current.cursor.movimento).toBe(antes + 2);
  });

  it("com o \"Foi isto?\" na tela, também acompanha; depois do Parar, não mais", async () => {
    const h = montar();
    const msg = alvo("div", "whatsapp-mensagem-m1");
    await rodar(h, fato([{ tipo: "marcarMensagem", alvos: [sel("whatsapp-mensagem-m1")], legenda: "Foi isto?" }]));
    await passar(CHEGADA + 100);
    expect(fase(h)).toBe("naMensagem");
    msg.getBoundingClientRect = () =>
      ({ left: 100, top: 300, width: 80, height: 30, right: 180, bottom: 330, x: 100, y: 300, toJSON() {} }) as DOMRect;
    window.dispatchEvent(new Event("scroll"));
    await passar(50);
    expect(h.result.current.cursor.posicao).toEqual({ x: 140, y: 315, curto: true });
    await act(async () => h.result.current.parar("respondeu"));
    await passar(1);
    const depois = h.result.current.cursor.movimento;
    window.dispatchEvent(new Event("scroll"));
    await passar(50);
    expect(h.result.current.cursor.movimento).toBe(depois);
    expect(h.result.current.cursor.posicao).toBeNull();
  });
});

describe("useRoteiro: onde o cursor para e como clica", () => {
  it("no celular, o cursor fica na borda direita do alvo, não em cima do nome", async () => {
    window.matchMedia = vi.fn((q: string) => ({ matches: true, media: q })) as unknown as typeof window.matchMedia;
    const h = montar();
    alvo("button", ALVOS.abaIa, { left: 100, top: 100, width: 80, height: 30 });
    await rodar(h, fato([{ tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 0 }]));
    expect(h.result.current.cursor.posicao).toEqual({ x: 176, y: 115 });
  });

  it("alvo no pé da tela (coberto pela barra ou pelo dock): rola e mede até duas medidas baterem", async () => {
    const h = montar();
    const el = alvo("button", ALVOS.abaIa);
    // Antes de rolar, no pé da tela (700 de 768); rolando, ainda mexe (400) e para em 350.
    const depois = [400, 350, 350];
    let n = -1;
    el.getBoundingClientRect = () => {
      const top = n < 0 ? 700 : depois[Math.min(n++, depois.length - 1)];
      return { left: 100, top, width: 80, height: 30, right: 180, bottom: top + 30, x: 100, y: top, toJSON() {} } as DOMRect;
    };
    const rolar = vi.fn(() => {
      n = 0;
    });
    el.scrollIntoView = rolar;
    await rodar(h, fato([{ tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 0 }]));
    await passar(1000);
    expect(rolar).toHaveBeenCalledTimes(1);
    // A última medida (350), não a de antes da rolagem (700) nem a do meio dela (400).
    expect(h.result.current.cursor.posicao).toEqual({ x: 140, y: 365 });
  });

  it("antes de clicar, acha o alvo de novo: o elemento trocado no caminho recebe o clique, o velho não", async () => {
    const h = montar();
    const velho = alvo("button", ALVOS.abaIa);
    const tocouVelho = vi.fn();
    velho.addEventListener("click", tocouVelho);
    const s = await rodar(h, fato([{ tipo: "clicar", alvos: [sel(ALVOS.abaIa)] }]));
    await passar(100);
    velho.remove();
    const novo = alvo("button", ALVOS.abaIa);
    const tocouNovo = vi.fn();
    novo.addEventListener("click", tocouNovo);
    await passar(CHEGADA + 500);
    expect(tocouVelho).not.toHaveBeenCalled();
    expect(tocouNovo).toHaveBeenCalledTimes(1);
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("o click leva detail 1 e a view da janela", async () => {
    const inits: { tipo: string; init: MouseEventInit }[] = [];
    const Original = globalThis.MouseEvent;
    class Gravador extends Original {
      constructor(tipo: string, init: MouseEventInit = {}) {
        inits.push({ tipo, init });
        // O jsdom recusa a view: grava e cria sem ela.
        const semView = { ...init };
        delete semView.view;
        super(tipo, semView);
      }
    }
    vi.stubGlobal("MouseEvent", Gravador);
    const h = montar();
    const aba = alvo("button", ALVOS.abaIa);
    const detalhes: number[] = [];
    aba.addEventListener("click", (e) => detalhes.push(e.detail));
    await rodar(h, fato([{ tipo: "clicar", alvos: [sel(ALVOS.abaIa)] }]));
    await passar(CHEGADA + 500);
    const click = inits.find((i) => i.tipo === "click");
    expect(click?.init).toMatchObject({ detail: 1, view: window });
    expect(detalhes).toEqual([1]);
  });

  it("a espera do campo tem um prazo só, do começo do passo", async () => {
    const h = montar();
    const s = await rodar(h, revisao("um\ndois", [{ inicio: 3, velho: "dois", novo: "três" }]));
    await passar(6000);
    // O campo aparece tarde, com outro texto: o tempo que sobra é o do mesmo teto, não outro inteiro.
    campoDoPrompt("outro texto");
    await passar(2200);
    expect(s.r).toEqual({ tipo: "parou", motivo: "campoDiferente", passo: 0 });
  });

  it("vai à linha do trecho, não ao meio do campo", async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop");
    // O espelho do campo: 20 px por linha antes da marca.
    Object.defineProperty(HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get(this: HTMLElement) {
        const antes = this.parentElement?.firstChild?.textContent ?? "";
        return (antes.split("\n").length - 1) * 20;
      },
    });
    try {
      const h = montar();
      const campo = campoDoPrompt("linha um\nlinha dois\nlinha três");
      await rodar(h, revisao(campo.value, [{ inicio: 20, velho: "linha três", novo: "linha 3" }]));
      await passar(1);
      const y = 100 + 40 - campo.scrollTop + 10;
      expect(h.result.current.cursor.posicao).toEqual({ x: 140, y });
      expect(h.result.current.cursor.posicao).not.toEqual({ x: 400, y: 250 });
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, "offsetTop", original);
    }
  });
});

describe("useRoteiro: o clique opcional e a volta à rota", () => {
  it("diagnóstico sem o botão da conversa na lista: pula o clique e chega ao \"Foi isto?\" sem esperar o teto", async () => {
    const caso = { conversaId: "c1", mensagemId: "m1" };
    const rota = rotaDoCaso(caso);
    local = { pathname: "/whatsapp", search: rota.slice(rota.indexOf("?")) };
    const h = montar();
    const msg = alvo("div", "whatsapp-mensagem-m1");
    await rodar(h, roteiroDoDiagnostico(caso));
    await passar(TETO_DO_OPCIONAL_MS + CHEGADA + 300);
    expect(fase(h)).toBe("naMensagem");
    expect(msg.hasAttribute(ATRIBUTO_DO_REALCE)).toBe(true);
  });

  it("a pessoa mudou de tela durante a pausa: ao continuar, volta ao último ir", async () => {
    local = { pathname: "/settings", search: "" };
    const aoMudarPasso = vi.fn();
    const h = montar({ aoMudarPasso });
    const menu = alvo("a", ALVOS.menuConfiguracoes);
    const abriu = vi.fn(() => {
      local = { pathname: "/settings", search: "" };
    });
    menu.addEventListener("click", abriu);
    alvo("button", ALVOS.abaIa);
    const s = await rodar(h, fato([
      { tipo: "ir", rota: "/settings", alvos: [sel(ALVOS.menuConfiguracoes)] },
      { tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 5000 },
    ]));
    await passar(CHEGADA + 100);
    fireEvent.pointerDown(document.body);
    await passar(1);
    expect(s.r).toEqual({ tipo: "pausou", passo: 1 });
    expect(abriu).not.toHaveBeenCalled();
    local = { pathname: "/dashboard", search: "" };
    aoMudarPasso.mockClear();
    let fim: ResultadoDoRoteiro | undefined;
    await act(async () => {
      void h.result.current.continuar().then((r) => {
        fim = r;
      });
    });
    await passar(2 * CHEGADA + 5500);
    expect(aoMudarPasso.mock.calls[0][0]).toBe(0);
    expect(abriu).toHaveBeenCalledTimes(1);
    expect(fim).toEqual({ tipo: "terminou" });
  });

  // Pausado no próprio ir, o continuar recomeça dele de todo jeito: a volta só se vê
  // com um passo depois do ir do irParaTela (aqui, um passar de 5 s).
  async function pausarDepoisDoIr(h: Montado, passos: Passo[], alvoDoPassar: string) {
    const s = await rodar(h, fato([...passos, { tipo: "passar", alvos: [sel(alvoDoPassar)], pausaMs: 5000 }]));
    await passar(CHEGADA + 100);
    fireEvent.pointerDown(document.body);
    await passar(1);
    expect(s.r).toEqual({ tipo: "pausou", passo: passos.length });
  }

  async function continuarAteOFim(h: Montado) {
    const saida: { r?: ResultadoDoRoteiro } = {};
    await act(async () => {
      void h.result.current.continuar().then((r) => {
        saida.r = r;
      });
    });
    await passar(2 * CHEGADA + 5500);
    return saida;
  }

  it("a área: a pessoa abriu um negócio durante a pausa; ao continuar, o ir exato volta e leva à lista", async () => {
    local = { pathname: "/deals", search: "" };
    const aoMudarPasso = vi.fn();
    const h = montar({ aoMudarPasso });
    const item = alvo("a", alvoDoMenu("negocios"));
    const abriu = vi.fn(() => {
      local = { pathname: "/deals", search: "" };
    });
    item.addEventListener("click", abriu);
    await pausarDepoisDoIr(h, roteiroDeIrParaTela(telaPorId("negocios")!).passos, alvoDoMenu("negocios"));
    expect(abriu).not.toHaveBeenCalled();
    // /deals/abc está dentro de /deals, mas não é a lista.
    local = { pathname: "/deals/abc", search: "" };
    aoMudarPasso.mockClear();
    const fim = await continuarAteOFim(h);
    expect(aoMudarPasso.mock.calls[0][0]).toBe(0);
    expect(abriu).toHaveBeenCalledTimes(1);
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    expect(fim.r).toEqual({ tipo: "terminou" });
  });

  it("o item: pausado na IA, a pessoa foi a Usuários; ao continuar, o cursor volta ao menu (a entrada) e ao cartão", async () => {
    // Da entrada: o ir de /settings (exato) já está feito, e o do item clica no cartão.
    local = { pathname: "/settings", search: "" };
    const aoMudarPasso = vi.fn();
    const h = montar({ aoMudarPasso });
    const menu = alvo("a", ALVOS.menuConfiguracoes);
    // O cartão só existe na entrada: sai ao abrir o item e volta quando a entrada abre.
    let cartao: HTMLElement | null = null;
    const abriuOItem = vi.fn(() => {
      local = { pathname: "/settings/ia", search: "" };
      cartao?.remove();
    });
    const mostrarCartao = () => {
      cartao = alvo("button", alvoDaAba("ia"));
      cartao.addEventListener("click", abriuOItem);
    };
    mostrarCartao();
    const abriuAEntrada = vi.fn(() => {
      local = { pathname: "/settings", search: "" };
      mostrarCartao();
    });
    menu.addEventListener("click", abriuAEntrada);
    alvo("button", ALVOS.abaConhecimento);
    const passos = roteiroDeIrParaTela(telaPorId("config-ia")!).passos;
    expect(passos.map((p) => p.tipo)).toEqual(["ir", "ir"]);
    const s = await rodar(h, fato([...passos, { tipo: "passar", alvos: [sel(ALVOS.abaConhecimento)], pausaMs: 5000 }]));
    await passar(2 * CHEGADA + PAUSA_DO_CLIQUE_MS + 100);
    fireEvent.pointerDown(document.body);
    await passar(1);
    expect(s.r).toEqual({ tipo: "pausou", passo: passos.length });
    expect(abriuOItem).toHaveBeenCalledTimes(1);
    expect(abriuAEntrada).not.toHaveBeenCalled();
    // Em outro item durante a pausa: o cartão da IA não está na tela.
    local = { pathname: "/settings/team", search: "" };
    aoMudarPasso.mockClear();
    const saida: { r?: ResultadoDoRoteiro } = {};
    await act(async () => {
      void h.result.current.continuar().then((r) => {
        saida.r = r;
      });
    });
    await passar(3 * CHEGADA + 2 * PAUSA_DO_CLIQUE_MS + 5500);
    // Volta ao primeiro ir da sequência (a entrada), não ao do cartão.
    expect(aoMudarPasso.mock.calls[0][0]).toBe(0);
    expect(abriuAEntrada).toHaveBeenCalledTimes(1);
    expect(abriuOItem).toHaveBeenCalledTimes(2);
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    expect(saida.r).toEqual({ tipo: "terminou" });
  });

  it("na IA já aberta, o caminho até ela fica de fora: nem o menu nem o cartão, e nada navega", async () => {
    local = { pathname: "/settings/ia", search: "?aba=personality" };
    const aoMudarPasso = vi.fn();
    const h = montar({ aoMudarPasso });
    const menu = alvo("a", ALVOS.menuConfiguracoes);
    const cartao = alvo("button", alvoDaAba("ia"));
    const clicouNoMenu = vi.fn();
    const clicouNoCartao = vi.fn();
    menu.addEventListener("click", clicouNoMenu);
    cartao.addEventListener("click", clicouNoCartao);
    alvo("button", ALVOS.abaConhecimento);
    // Os dois ir do roteiro do fato (a entrada e o cartão da IA) e um passar na aba de lá.
    const ate = roteiroDoFato({ titulo: "Horário", texto: "Abre às 8h", pergunta: null, aviso: null }).passos.slice(0, 2);
    const s = await rodar(h, fato([...ate, { tipo: "passar", alvos: [sel(ALVOS.abaConhecimento)], pausaMs: 100 }]));
    await passar(CHEGADA + 300);
    expect(aoMudarPasso.mock.calls.map((c) => c[0])).toEqual([0, 1, 2]);
    expect(clicouNoMenu).not.toHaveBeenCalled();
    expect(clicouNoCartao).not.toHaveBeenCalled();
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    expect(s.r).toEqual({ tipo: "terminou" });
  });

  it("pausado na IA já aberta, o continuar segue do passo em que parou (o ir da IA já está feito)", async () => {
    local = { pathname: "/settings/ia", search: "" };
    const aoMudarPasso = vi.fn();
    const h = montar({ aoMudarPasso });
    const menu = alvo("a", ALVOS.menuConfiguracoes);
    const clicouNoMenu = vi.fn();
    menu.addEventListener("click", clicouNoMenu);
    alvo("button", alvoDaAba("ia"));
    alvo("button", ALVOS.abaConhecimento);
    const ate = roteiroDoFato({ titulo: "Horário", texto: "Abre às 8h", pergunta: null, aviso: null }).passos.slice(0, 2);
    const s = await rodar(h, fato([...ate, { tipo: "passar", alvos: [sel(ALVOS.abaConhecimento)], pausaMs: 5000 }]));
    await passar(CHEGADA + 100);
    fireEvent.pointerDown(document.body);
    await passar(1);
    expect(s.r).toEqual({ tipo: "pausou", passo: 2 });
    aoMudarPasso.mockClear();
    const fim = await continuarAteOFim(h);
    expect(aoMudarPasso.mock.calls[0][0]).toBe(2);
    expect(clicouNoMenu).not.toHaveBeenCalled();
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    expect(fim.r).toEqual({ tipo: "terminou" });
  });

  it("na página de outro item, o ir da entrada (exato) volta pelo menu e o cursor abre o cartão", async () => {
    local = { pathname: "/settings/team", search: "" };
    const h = montar();
    const menu = alvo("a", ALVOS.menuConfiguracoes);
    const voltou = vi.fn(() => {
      local = { pathname: "/settings", search: "" };
    });
    menu.addEventListener("click", voltou);
    const cartao = alvo("button", alvoDaAba("ia"));
    const abriu = vi.fn(() => {
      local = { pathname: "/settings/ia", search: "" };
    });
    cartao.addEventListener("click", abriu);
    const s = await rodar(h, fato(roteiroDeIrParaTela(telaPorId("config-ia")!).passos));
    await passar(2 * (CHEGADA + PAUSA_DO_CLIQUE_MS) + 100);
    expect(voltou).toHaveBeenCalledTimes(1);
    expect(abriu).toHaveBeenCalledTimes(1);
    expect(h.opcoes.navegar).not.toHaveBeenCalled();
    expect(s.r).toEqual({ tipo: "terminou" });
  });
});

describe("useRoteiro: o que vem da pessoa, e o desmontar", () => {
  it("sem o atalho dos testes, um pointerdown disparado por script não pausa", async () => {
    pessoa.soEventoDeVerdade = true;
    const h = montar();
    alvo("button", ALVOS.abaIa);
    const s = await rodar(h, fato([{ tipo: "passar", alvos: [sel(ALVOS.abaIa)], pausaMs: 5000 }]));
    await passar(100);
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document.body, { key: "a" });
    await passar(10);
    expect(fase(h)).toBe("andando");
    expect(s.r).toBeUndefined();
  });

  it("desmontar no meio da digitação devolve o campo", async () => {
    const h = montar();
    const campo = campoDoPrompt("um\ndois");
    await rodar(h, revisao(campo.value, [{ inicio: 3, velho: "dois", novo: "um texto comprido" }]));
    await passar(CHEGADA + 500 + 80);
    expect(campo.value).not.toBe("um\ndois");
    h.unmount();
    await passar(10);
    expect(campo.value).toBe("um\ndois");
  });

  it("os ouvintes da página e da janela saem ao desmontar", async () => {
    const h = montar();
    await noAplicar(h);
    const doDocumento = vi.spyOn(document, "removeEventListener");
    const daJanela = vi.spyOn(window, "removeEventListener");
    h.unmount();
    await passar(10);
    const tirados = (spy: typeof doDocumento) => spy.mock.calls.map((c) => c[0]);
    expect(tirados(doDocumento)).toEqual(expect.arrayContaining(["pointerdown", "mousedown", "keydown"]));
    expect(tirados(daJanela)).toEqual(expect.arrayContaining(["scroll", "resize"]));
  });
});
