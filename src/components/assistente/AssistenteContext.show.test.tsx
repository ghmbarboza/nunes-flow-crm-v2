import type { ReactNode } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEXTO_DO_MOTIVO, type PropostaAssistente } from "@/lib/assistente/propostas";
import { roteiroDeIrParaTela, type Roteiro } from "@/lib/assistente/roteiro";
import { telaPorId } from "../../../supabase/functions/_shared/assistente/telas.ts";
import { TEXTO_DA_PARADA, chaveDoBrilho } from "@/lib/assistente/show";

/**
 * O show do cursor no contexto: quem pode, que roteiro começa, o "pode" e a
 * decisão. O executor (useRoteiro) e as funções puras de show.ts são falsos
 * aqui: os deles têm testes próprios.
 */
const banco = vi.hoisted(() => ({
  propostas: new Map<string, Record<string, unknown>>(),
  /** Propostas cuja leitura falha (rede, permissão). */
  falham: new Set<string>(),
  invoke: vi.fn(),
  upsert: vi.fn(async (_linha: unknown) => ({ error: null })),
}));
const auth = vi.hoisted(() => ({ user: { id: "u1" }, profile: { org_id: "org-1" }, isAdmin: true }));
/** O texto do erro inesperado (TEXTO_DA_PARADA.erro, do corretor A; o real vale quando existir). */
const ERRO_INESPERADO = vi.hoisted(() => "Algo deu errado. Parei por aqui.");

/** O executor falso: o teste diz quando o roteiro acaba e em que fase ele está. */
const exec = vi.hoisted(() => ({
  estado: { fase: "parado" } as Record<string, unknown>,
  rodar: vi.fn(),
  continuar: vi.fn(),
  pausar: vi.fn(),
  parar: vi.fn(),
  clicarNoAplicar: vi.fn(() => true),
  registrarDecisao: vi.fn(),
  aoChegar: vi.fn(),
  soltar: [] as Array<(r: unknown) => void>,
  redesenhar: () => {},
  opcoes: null as null | {
    esperarProposta: (id: string, sinal: AbortSignal) => Promise<PropostaAssistente | null>;
    aoEncerrar?: (motivo: string) => void;
  },
}));

const puras = vi.hoisted(() => ({
  roteiroDaResposta: vi.fn(),
  casoValido: vi.fn(() => null),
  // "pode" sozinho confirma; o resto não (a regra de verdade é de show.ts).
  confirmaAplicar: vi.fn((t: string) => t.trim().toLowerCase() === "pode"),
  roteiroDaPropostaPronta: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/assistente/show", async (original) => {
  const real = await original<typeof import("@/lib/assistente/show")>();
  return { ...real, ...puras, TEXTO_DA_PARADA: { erro: ERRO_INESPERADO, ...real.TEXTO_DA_PARADA } };
});
vi.mock("@/components/assistente/cursor/CursorDaAssistente", () => ({ CursorDaAssistente: () => null }));
vi.mock("@/components/assistente/cursor/useRoteiro", async () => {
  const { useState: useEstado } = await import("react");
  return {
    useRoteiro: (opcoes: typeof exec.opcoes) => {
      const [, forcar] = useEstado(0);
      exec.redesenhar = () => forcar((n) => n + 1);
      exec.opcoes = opcoes;
      return {
        rodar: exec.rodar, continuar: exec.continuar, pausar: exec.pausar, parar: exec.parar,
        clicarNoAplicar: exec.clicarNoAplicar, registrarDecisao: exec.registrarDecisao, aoChegar: exec.aoChegar,
        estado: exec.estado, cursor: { posicao: null, movimento: 0, legenda: null, clique: 0 },
      };
    },
  };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: banco.invoke },
    from: (tabela: string) => {
      if (tabela === "assistente_conversas") {
        return {
          upsert: banco.upsert,
          select: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }),
          delete: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (tabela === "assistente_propostas") {
        return {
          select: (colunas: string) => ({
            eq: (_c: string, id: string) => ({
              maybeSingle: async () => {
                if (banco.falham.has(id)) return { data: null, error: { message: "sem rede" } };
                const l = banco.propostas.get(id);
                if (!l) return { data: null, error: null };
                return { data: Object.fromEntries(colunas.split(",").map((c) => c.trim()).filter((c) => c in l).map((c) => [c, l[c]])), error: null };
              },
            }),
          }),
        };
      }
      throw new Error(`tabela inesperada ${tabela}`);
    },
  },
}));

import { AssistenteProvider, useAssistente } from "./AssistenteContext";

const P1 = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const P2 = "7a2d3b8f-4c5e-4f60-9b0c-1d2e3f4a5b6c";
const CONVERSA = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d";
const MENSAGEM = "2c3d4e5f-6071-4b8c-9d0e-1f2a3b4c5d6e";

const ESPERA: Roteiro = { caminho: "espera", propostaId: P1, caminhoDoServidor: "inteiro", passos: [] };
const REVISAO: Roteiro = {
  caminho: "revisao", propostaId: P1, antes: "a", depois: "b", primeiroPassoNoCampo: 4, digitados: 1, deUmaVez: 0, passos: [],
};
const DIAGNOSTICO: Roteiro = { caminho: "diagnostico", caso: { conversaId: CONVERSA, mensagemId: MENSAGEM }, passos: [] };
const IR_PARA_CONTATOS: Roteiro = roteiroDeIrParaTela(telaPorId("contatos")!);
const PRONTA = {
  id: P1, status: "pendente", resumo: "Mais curto", mudancas: [], sugestoes: { mover_para_conhecimento: [], para_perfil_origem: [], alertas: [] },
  perguntas: [], o_que_testar: [], conteudo: "b", prompt_base: "a", versao_base: 3, versao_aplicada: null, editada: false,
  erro: null, criada_em: new Date().toISOString(), pronta_em: new Date().toISOString(),
} satisfies PropostaAssistente;

let atual: ReturnType<typeof useAssistente>;
let navegar: ReturnType<typeof useNavigate>;
function Espia() {
  atual = useAssistente();
  navegar = useNavigate();
  return null;
}

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const arvore = (filhos: ReactNode) => (
    <QueryClientProvider client={cliente}><MemoryRouter initialEntries={["/settings/ia"]}><AssistenteProvider>{filhos}</AssistenteProvider></MemoryRouter></QueryClientProvider>
  );
  return render(arvore(<Espia />));
}

/** O executor muda de fase (como faria ao chegar no Aplicar, por exemplo). */
const fase = (estado: Record<string, unknown>) => act(() => { exec.estado = estado; exec.redesenhar(); });
/** O último rodar (ou continuar) do executor acaba com `r`. */
const acabar = (r: unknown) => act(async () => { exec.soltar[exec.soltar.length - 1](r); await Promise.resolve(); });
const enviar = (texto: string) => act(async () => { await atual.enviar(texto); });

/** Um show começado pela resposta da function, com `roteiro` saindo de roteiroDaResposta. */
async function comecar(roteiro: Roteiro, data: Record<string, unknown> = { ok: true, resposta: "Vou mostrar.", proposta: { id: P1, caminho: "inteiro" } }) {
  puras.roteiroDaResposta.mockReturnValue(roteiro);
  banco.invoke.mockResolvedValueOnce({ data, error: null });
  await enviar("Melhore o prompt do meu agente");
  await waitFor(() => expect(atual.show).not.toBeNull());
}

beforeEach(() => {
  banco.propostas.clear();
  banco.falham.clear();
  banco.upsert.mockClear();
  auth.user = { id: "u1" };
  banco.invoke.mockReset();
  banco.invoke.mockResolvedValue({ data: { ok: true, resposta: "Certo." }, error: null });
  auth.isAdmin = true;
  exec.estado = { fase: "parado" };
  exec.soltar = [];
  for (const f of [exec.rodar, exec.continuar]) {
    f.mockReset();
    f.mockImplementation(() => new Promise((ok) => { exec.soltar.push(ok); }));
  }
  for (const f of [exec.pausar, exec.parar, exec.registrarDecisao, exec.aoChegar]) f.mockReset();
  exec.clicarNoAplicar.mockReset();
  exec.clicarNoAplicar.mockReturnValue(true);
  puras.roteiroDaResposta.mockReset();
  puras.roteiroDaResposta.mockReturnValue(null);
  puras.casoValido.mockReset();
  puras.casoValido.mockReturnValue(null);
  puras.roteiroDaPropostaPronta.mockReset();
  window.localStorage.clear();
});

describe("quem tem show", () => {
  it("membro: o roteiroDaResposta decide (sem roteiro, nada roda), e iniciar recusa o que não é irParaTela", async () => {
    auth.isAdmin = false;
    montar();
    banco.invoke.mockResolvedValueOnce({ data: { ok: true, resposta: "Pronto.", proposta: { id: P1, caminho: "inteiro" } }, error: null });
    await enviar("Melhore o prompt do meu agente");
    expect(puras.roteiroDaResposta).toHaveBeenCalledWith({ papel: "membro", proposta: { id: P1, caminho: "inteiro" }, caso: null, fato: null });
    expect(exec.rodar).not.toHaveBeenCalled();
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    act(() => atual.controleDoShow.iniciar(ESPERA));
    expect(exec.rodar).not.toHaveBeenCalled();
    expect(atual.show).toBeNull();
    aviso.mockRestore();
  });

  it("navegar vai para o roteiroDaResposta e o irParaTela inicia, para administrador e para membro", async () => {
    for (const admin of [true, false]) {
      auth.isAdmin = admin;
      const { unmount } = montar();
      await comecar(IR_PARA_CONTATOS, { ok: true, resposta: "Abri Contatos.", navegar: "contatos" });
      expect(puras.roteiroDaResposta).toHaveBeenLastCalledWith({
        papel: admin ? "admin" : "membro", proposta: null, caso: null, fato: null, navegar: "contatos",
      });
      expect(exec.rodar).toHaveBeenLastCalledWith(IR_PARA_CONTATOS);
      expect(atual.show).toMatchObject({ roteiro: IR_PARA_CONTATOS });
      expect(atual.conversa?.mensagens.at(-1)?.texto).toBe("Abri Contatos.");
      unmount();
    }
  });

  it("com as regras de verdade: o membro abre a área, mas tela só de administrador não vira show", async () => {
    const real = await vi.importActual<typeof import("@/lib/assistente/show")>("@/lib/assistente/show");
    puras.roteiroDaResposta.mockImplementation(real.roteiroDaResposta);
    auth.isAdmin = false;
    montar();
    banco.invoke.mockResolvedValueOnce({ data: { ok: true, resposta: "Abri Configurações › IA.", navegar: "config-ia" }, error: null });
    await enviar("Me leva para a IA");
    expect(exec.rodar).not.toHaveBeenCalled();
    expect(atual.show).toBeNull();
    expect(atual.avisoDoShow).toBeNull();
    banco.invoke.mockResolvedValueOnce({ data: { ok: true, resposta: "Abri Contatos.", navegar: "contatos" }, error: null });
    await enviar("Me leva para contatos");
    expect(exec.rodar).toHaveBeenCalledWith(IR_PARA_CONTATOS);
    expect(atual.show).toMatchObject({ roteiro: IR_PARA_CONTATOS });
  });

  it("admin: a proposta com caminho inicia o roteiro que roteiroDaResposta escolheu", async () => {
    montar();
    await comecar(ESPERA);
    expect(puras.roteiroDaResposta).toHaveBeenCalledWith({ papel: "admin", proposta: { id: P1, caminho: "inteiro" }, caso: null, fato: null });
    expect(exec.rodar).toHaveBeenCalledWith(ESPERA);
    expect(atual.show).toMatchObject({ roteiro: ESPERA, fase: "andando", passo: 0, aviso: null });
    // A resposta aparece na conversa mesmo com o show.
    expect(atual.conversa?.mensagens.at(-1)?.texto).toBe("Vou mostrar.");
  });

  it("o caso passa por casoValido, e um roteiro que não se monta não derruba a resposta", async () => {
    montar();
    const caso = { conversaId: CONVERSA, mensagemId: MENSAGEM };
    puras.casoValido.mockReturnValue(caso);
    puras.roteiroDaResposta.mockImplementation(() => { throw new Error("roteiro torto"); });
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    banco.invoke.mockResolvedValueOnce({ data: { ok: true, resposta: "Achei.", caso: { conversa_id: CONVERSA, mensagem_id: MENSAGEM } }, error: null });
    await enviar("A IA respondeu errado o cliente");
    expect(puras.casoValido).toHaveBeenCalledWith({ conversa_id: CONVERSA, mensagem_id: MENSAGEM });
    expect(puras.roteiroDaResposta).toHaveBeenCalledWith(expect.objectContaining({ caso, proposta: null }));
    expect(exec.rodar).not.toHaveBeenCalled();
    expect(atual.conversa?.mensagens.at(-1)).toMatchObject({ texto: "Achei." });
    aviso.mockRestore();
  });
});

describe("o brilho e a espera", () => {
  it("o brilho fica ligado durante o show inteiro e apaga quando ele para", async () => {
    montar();
    const iniciar = vi.spyOn(atual.acao, "iniciar");
    // Sem proposta (o diagnóstico): só o show liga o brilho.
    await comecar(DIAGNOSTICO, { ok: true, resposta: "Foi isto?" });
    expect(iniciar).toHaveBeenCalledWith(chaveDoBrilho(atual.show!));
    await waitFor(() => expect(atual.agindo).toBe(true));
    act(() => atual.controleDoShow.parar());
    expect(atual.show).toBeNull();
    expect(exec.parar).toHaveBeenCalledWith("pessoa");
    await waitFor(() => expect(atual.agindo).toBe(false), { timeout: 2000 });
  });

  it("Parar na espera apaga o brilho, mesmo com a proposta ainda sendo gerada no servidor", async () => {
    // A proposta segue "gerando": antes, o brilho dela ficava aceso depois do Parar.
    banco.propostas.set(P1, { ...PRONTA, status: "gerando", conteudo: null, pronta_em: null });
    montar();
    await comecar(ESPERA);
    await waitFor(() => expect(atual.agindo).toBe(true));
    act(() => atual.controleDoShow.parar());
    expect(atual.show).toBeNull();
    await waitFor(() => expect(atual.agindo).toBe(false), { timeout: 2500 });
  });

  it("pedir de novo a proposta que ainda gera religa o brilho", async () => {
    banco.propostas.set(P1, { ...PRONTA, status: "gerando", conteudo: null, pronta_em: null });
    montar();
    await comecar(ESPERA);
    act(() => atual.controleDoShow.parar());
    await waitFor(() => expect(atual.agindo).toBe(false), { timeout: 2500 });
    // O servidor devolve a mesma proposta em andamento, sem caminho.
    await comecar(ESPERA, { ok: true, resposta: "Ainda estou preparando.", proposta: { id: P1 } });
    await waitFor(() => expect(atual.agindo).toBe(true));
  });

  it("a espera pronta continua no mesmo show, pelo roteiro da proposta pronta", async () => {
    montar();
    await comecar(ESPERA);
    const id = atual.show!.id;
    puras.roteiroDaPropostaPronta.mockReturnValue(REVISAO);
    await acabar({ tipo: "terminou", proposta: PRONTA });
    expect(puras.roteiroDaPropostaPronta).toHaveBeenCalledWith(PRONTA, "inteiro");
    expect(exec.rodar).toHaveBeenLastCalledWith(REVISAO);
    expect(atual.show).toMatchObject({ id, roteiro: REVISAO, passo: REVISAO.primeiroPassoNoCampo });
    // Continuação: o executor não foi parado (nada de voltar para casa nem restaurar o campo).
    expect(exec.parar).not.toHaveBeenCalled();
  });

  it("esperarProposta devolve a linha inteira quando fica pendente, e null com o sinal abortado", async () => {
    montar();
    banco.propostas.set(P1, PRONTA);
    // Fora do act: a espera monta um componente, que só desenha depois do act.
    let pronta: PropostaAssistente | null | undefined;
    act(() => { void exec.opcoes!.esperarProposta(P1, new AbortController().signal).then((p) => { pronta = p; }); });
    await waitFor(() => expect(pronta).toMatchObject({ id: P1, status: "pendente", conteudo: "b", prompt_base: "a" }));
    const sinal = new AbortController();
    sinal.abort();
    expect(await exec.opcoes!.esperarProposta(P2, sinal.signal)).toBeNull();
  });

  it("parou porque o campo mudou: o painel diz por quê, até o próximo envio", async () => {
    montar();
    await comecar(REVISAO);
    await acabar({ tipo: "parou", motivo: "campoDiferente", passo: 5 });
    expect(atual.show).toBeNull();
    expect(atual.avisoDoShow).toBe(TEXTO_DA_PARADA.campoDiferente);
    await enviar("ok, e agora?");
    expect(atual.avisoDoShow).toBeNull();
  });
});

describe("o pode e a decisão", () => {
  it('"pode" com o show no Aplicar faz o cursor clicar, e o texto não vai para a function', async () => {
    montar();
    await comecar(REVISAO);
    await fase({ fase: "noAplicar", passo: 6, legenda: "É só clicar para aplicar", aviso: null });
    banco.invoke.mockClear();
    await enviar("pode");
    expect(exec.clicarNoAplicar).toHaveBeenCalledTimes(1);
    expect(banco.invoke).not.toHaveBeenCalled();
  });

  it('o "pode" aparece na conversa como mensagem da pessoa, só nesta tela: não vai para o histórico da IA nem para o banco', async () => {
    montar();
    await comecar(REVISAO);
    await fase({ fase: "noAplicar", passo: 6, legenda: "É só clicar para aplicar", aviso: null });
    await enviar("pode");
    expect(atual.conversa?.mensagens.at(-1)).toEqual({ papel: "usuario", texto: "pode", local: true });
    // A próxima pergunta: o histórico que vai para a function não leva o "pode".
    act(() => atual.controleDoShow.parar());
    banco.invoke.mockClear();
    banco.upsert.mockClear();
    await enviar("e agora?");
    const corpo = banco.invoke.mock.calls[0][1].body as { historico: { texto: string }[] };
    expect(corpo.historico.map((m) => m.texto)).not.toContain("pode");
    expect(corpo.historico.length).toBeGreaterThan(0);
    // O banco também não guarda.
    await waitFor(() => expect(banco.upsert).toHaveBeenCalled());
    const guardadas = (banco.upsert.mock.calls.at(-1)![0] as { mensagens: { texto: string }[] }).mensagens;
    expect(guardadas.map((m) => m.texto)).not.toContain("pode");
    expect(guardadas.map((m) => m.texto)).toContain("e agora?");
  });

  it('"pode não" não clica e vai para a function', async () => {
    montar();
    await comecar(REVISAO);
    await fase({ fase: "noAplicar", passo: 6, legenda: "É só clicar para aplicar", aviso: null });
    banco.invoke.mockClear();
    await enviar("pode não");
    expect(exec.clicarNoAplicar).not.toHaveBeenCalled();
    expect(banco.invoke).toHaveBeenCalledTimes(1);
  });

  it('"pode" com o cursor ainda andando não clica', async () => {
    montar();
    await comecar(REVISAO);
    await fase({ fase: "andando", passo: 2, legenda: null, aviso: null });
    banco.invoke.mockClear();
    await enviar("pode");
    expect(exec.clicarNoAplicar).not.toHaveBeenCalled();
    expect(banco.invoke).toHaveBeenCalledTimes(1);
  });

  it("a resposta ao Foi isto? encerra a marca e segue para a function", async () => {
    montar();
    await comecar(DIAGNOSTICO, { ok: true, resposta: "Foi isto?" });
    await fase({ fase: "naMensagem", passo: 2, legenda: "Foi isto?", aviso: null });
    banco.invoke.mockClear();
    await enviar("sim");
    expect(exec.parar).toHaveBeenCalledWith("respondeu");
    expect(banco.invoke).toHaveBeenCalledTimes(1);
  });

  it("recusa ao aplicar: o show fica no Aplicar, com o aviso que o executor guarda (o contexto não guarda outro)", async () => {
    montar();
    await comecar(REVISAO);
    await fase({ fase: "noAplicar", passo: 6, legenda: "É só clicar para aplicar", aviso: null });
    act(() => atual.controleDoShow.registrarDecisao(P1, { ok: false, motivo: "prompt_mudou" }));
    expect(exec.registrarDecisao).toHaveBeenCalledWith(P1, { ok: false, motivo: "prompt_mudou" }, "aplicar");
    // Sem o executor publicar, não há aviso: o dono é ele.
    expect(atual.show).toMatchObject({ fase: "noAplicar", aviso: null });
    await fase({ fase: "noAplicar", passo: 6, legenda: "É só clicar para aplicar", aviso: TEXTO_DO_MOTIVO.prompt_mudou });
    expect(atual.show).toMatchObject({ fase: "noAplicar", aviso: TEXTO_DO_MOTIVO.prompt_mudou });
  });

  it("aplicada no Aplicar: a situação da proposta muda na conversa, o show segue e o aviso some", async () => {
    montar();
    await comecar(REVISAO);
    await fase({ fase: "noAplicar", passo: 6, legenda: "É só clicar para aplicar", aviso: TEXTO_DO_MOTIVO.prompt_mudou });
    // O executor, com o ok, limpa o aviso e segue para a aba Versões.
    exec.registrarDecisao.mockImplementation(() => { exec.estado = { fase: "andando", passo: 7, legenda: "Versões", aviso: null }; });
    act(() => { atual.controleDoShow.registrarDecisao(P1, { ok: true, versao: 4 }); exec.redesenhar(); });
    expect(exec.registrarDecisao).toHaveBeenCalledWith(P1, { ok: true, versao: 4 }, "aplicar");
    expect(atual.conversa?.mensagens.at(-1)?.proposta).toMatchObject({ id: P1, situacao: "aplicada" });
    expect(atual.show).toMatchObject({ fase: "andando", passo: 7, aviso: null });
    expect(exec.parar).not.toHaveBeenCalled();
  });

  it("decisão de outra proposta é ignorada; descartar a do show encerra o show", async () => {
    montar();
    await comecar(REVISAO);
    act(() => atual.controleDoShow.registrarDecisao(P2, { ok: true, versao: 9 }));
    expect(exec.registrarDecisao).not.toHaveBeenCalled();
    expect(atual.show).not.toBeNull();
    act(() => atual.controleDoShow.registrarDecisao(P1, { ok: true }, "descartar"));
    expect(exec.registrarDecisao).toHaveBeenCalledWith(P1, { ok: true }, "descartar");
    expect(atual.show).toBeNull();
  });

  it("pausado: continuar segue pelo executor e o resultado volta ao show", async () => {
    montar();
    await comecar(REVISAO);
    await acabar({ tipo: "pausou", passo: 3 });
    await fase({ fase: "pausado", passo: 3, legenda: null, aviso: null });
    expect(atual.show?.fase).toBe("pausado");
    act(() => atual.controleDoShow.continuar());
    expect(exec.continuar).toHaveBeenCalledTimes(1);
    await acabar({ tipo: "terminou" });
    expect(atual.show).toBeNull();
  });
});

describe("como o show acaba", () => {
  it("troca de conta no meio do show: o executor para e o show some", async () => {
    montar();
    await comecar(REVISAO);
    auth.user = { id: "u2" };
    act(() => exec.redesenhar());
    await waitFor(() => expect(atual.show).toBeNull());
    expect(exec.parar).toHaveBeenCalledWith("interrompido");
  });

  it("o rodar que rejeita: o show some com o aviso de erro", async () => {
    montar();
    exec.rodar.mockImplementationOnce(() => Promise.reject(new Error("quebrou")));
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    await comecar(REVISAO).catch(() => {});
    await waitFor(() => expect(atual.show).toBeNull());
    expect(atual.avisoDoShow).toBe(ERRO_INESPERADO);
    expect(atual.avisoDoShow).not.toBe(TEXTO_DA_PARADA.tempoEsgotado);
    erro.mockRestore();
  });

  it("a espera que termina sem proposta: o executor para (o cursor sai do campo) e o show some com o aviso", async () => {
    montar();
    await comecar(ESPERA);
    // O executor avisa o fim dentro do parar: o aviso do contexto não se perde.
    exec.parar.mockImplementation(() => exec.opcoes?.aoEncerrar?.("interrompido"));
    await acabar({ tipo: "terminou" });
    expect(exec.parar).toHaveBeenCalledWith("interrompido");
    expect(atual.show).toBeNull();
    expect(atual.avisoDoShow).toBe(TEXTO_DA_PARADA.propostaFora);
  });

  it("a espera que para com propostaFora: o show some com o aviso", async () => {
    montar();
    await comecar(ESPERA);
    await acabar({ tipo: "parou", motivo: "propostaFora", passo: 5 });
    expect(atual.show).toBeNull();
    expect(atual.avisoDoShow).toBe(TEXTO_DA_PARADA.propostaFora);
  });

  it("todo resultado final passa pelo parar do executor antes de o show sair", async () => {
    montar();
    await comecar(REVISAO);
    await acabar({ tipo: "tempoEsgotado", passo: 2 });
    expect(exec.parar).toHaveBeenCalledWith("interrompido");
    expect(atual.show).toBeNull();
    expect(atual.avisoDoShow).toBe(TEXTO_DA_PARADA.tempoEsgotado);
  });

  it("Esc (ou Parar) com o show pausado: o executor avisa pelo aoEncerrar, e a barra, o brilho e o Salvar voltam", async () => {
    montar();
    await comecar(REVISAO);
    await acabar({ tipo: "pausou", passo: 3 });
    await fase({ fase: "pausado", passo: 3, legenda: null, aviso: null });
    await waitFor(() => expect(atual.agindo).toBe(true));
    await act(async () => { exec.estado = { fase: "parado" }; exec.opcoes?.aoEncerrar?.("esc"); });
    expect(atual.show).toBeNull();
    expect(atual.avisoDoShow).toBeNull();
    await waitFor(() => expect(atual.agindo).toBe(false), { timeout: 2000 });
  });

  it("o fim do show velho que o executor avisa durante o iniciar não derruba o show novo", async () => {
    montar();
    await comecar(REVISAO);
    exec.rodar.mockImplementationOnce(() => {
      exec.opcoes?.aoEncerrar?.("interrompido");
      return new Promise((ok) => { exec.soltar.push(ok); });
    });
    act(() => atual.controleDoShow.iniciar(DIAGNOSTICO));
    expect(atual.show).toMatchObject({ roteiro: DIAGNOSTICO });
  });

  it("um roteiro recusado (alvo desconhecido) não derruba o show em curso", async () => {
    montar();
    await comecar(REVISAO);
    const id = atual.show!.id;
    const torto = { ...DIAGNOSTICO, passos: [{ tipo: "clicar", alvos: ["#botao-qualquer"] }] } as unknown as Roteiro;
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    act(() => atual.controleDoShow.iniciar(torto));
    expect(exec.rodar).toHaveBeenCalledTimes(1);
    expect(exec.parar).not.toHaveBeenCalled();
    expect(atual.show).toMatchObject({ id, roteiro: REVISAO });
    aviso.mockRestore();
  });

  it("um roteiro recusado sem show em curso: nada roda, e o painel diz por quê", async () => {
    montar();
    const torto = { ...DIAGNOSTICO, passos: [{ tipo: "clicar", alvos: ["#botao-qualquer"] }] } as unknown as Roteiro;
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    act(() => atual.controleDoShow.iniciar(torto));
    expect(exec.rodar).not.toHaveBeenCalled();
    expect(atual.show).toBeNull();
    expect(atual.avisoDoShow).toBe(TEXTO_DA_PARADA.alvoRecusado);
    aviso.mockRestore();
  });

  it("esperarProposta: a leitura que falha termina a espera com null", async () => {
    montar();
    banco.falham.add(P1);
    let pronta: PropostaAssistente | null | undefined;
    act(() => { void exec.opcoes!.esperarProposta(P1, new AbortController().signal).then((p) => { pronta = p; }); });
    await waitFor(() => expect(pronta).toBeNull());
  });

  for (const parada of ["noAplicar", "naMensagem", "pausado"] as const) {
    it(`trocar de tela com o show ${parada} encerra o show`, async () => {
      montar();
      await comecar(parada === "naMensagem" ? DIAGNOSTICO : REVISAO, { ok: true, resposta: "Vou mostrar." });
      await fase({ fase: parada, passo: 3, legenda: null, aviso: null });
      act(() => navegar("/whatsapp"));
      await waitFor(() => expect(atual.show).toBeNull());
      expect(exec.parar).toHaveBeenCalledWith("interrompido");
    });
  }

  it("trocar de tela com o cursor andando não encerra (é ele quem troca a tela)", async () => {
    montar();
    await comecar(REVISAO);
    await fase({ fase: "andando", passo: 1, legenda: null, aviso: null });
    act(() => navegar("/settings"));
    expect(atual.show).not.toBeNull();
    expect(exec.parar).not.toHaveBeenCalled();
  });
});

describe("o fim do irParaTela", () => {
  /** O aparelho: no celular, a media query de largura bate. */
  function aparelho(celular: boolean) {
    window.matchMedia = vi.fn((consulta: string) => ({
      matches: celular && consulta.includes("max-width"), media: consulta, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
  afterEach(() => {
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  async function abertoComShow(roteiro: Roteiro, data: Record<string, unknown>) {
    montar();
    act(() => atual.abrir());
    expect(atual.aberto).toBe(true);
    await comecar(roteiro, data);
  }

  it("celular: o fim fecha o painel, para a tela aparecer", async () => {
    aparelho(true);
    await abertoComShow(IR_PARA_CONTATOS, { ok: true, resposta: "Abri Contatos.", navegar: "contatos" });
    expect(atual.aberto).toBe(true);
    await acabar({ tipo: "terminou" });
    expect(atual.show).toBeNull();
    expect(atual.aberto).toBe(false);
    // A resposta fica na conversa, para quando a pessoa reabrir o painel.
    expect(atual.conversa?.mensagens.at(-1)?.texto).toBe("Abri Contatos.");
  });

  it("computador: o fim não fecha o painel", async () => {
    aparelho(false);
    await abertoComShow(IR_PARA_CONTATOS, { ok: true, resposta: "Abri Contatos.", navegar: "contatos" });
    await acabar({ tipo: "terminou" });
    expect(atual.show).toBeNull();
    expect(atual.aberto).toBe(true);
  });

  it("celular: parar, Esc e o fim de outro show não fecham o painel", async () => {
    aparelho(true);
    await abertoComShow(IR_PARA_CONTATOS, { ok: true, resposta: "Abri Contatos.", navegar: "contatos" });
    act(() => atual.controleDoShow.parar());
    expect(atual.show).toBeNull();
    expect(atual.aberto).toBe(true);

    await comecar(IR_PARA_CONTATOS, { ok: true, resposta: "Abri Contatos.", navegar: "contatos" });
    act(() => exec.opcoes!.aoEncerrar!("esc"));
    expect(atual.show).toBeNull();
    expect(atual.aberto).toBe(true);

    await comecar(IR_PARA_CONTATOS, { ok: true, resposta: "Abri Contatos.", navegar: "contatos" });
    await acabar({ tipo: "parou", motivo: "pessoa", passo: 0 });
    expect(atual.show).toBeNull();
    expect(atual.aberto).toBe(true);

    await comecar(DIAGNOSTICO, { ok: true, resposta: "Foi isto?" });
    await acabar({ tipo: "terminou" });
    expect(atual.show).toBeNull();
    expect(atual.aberto).toBe(true);
  });
});
