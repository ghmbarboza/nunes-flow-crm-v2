import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDIOMA_DO_DITADO, TEXTOS_DO_DITADO } from "@/lib/ditado";
import { ReconhecedorFalso, instalarReconhecedorFalso } from "@/test/reconhecedorFalso";
import { ESPERA_DO_FIM_MS, useDitado } from "./useDitado";

/** Um campo controlado de verdade em volta do hook. */
function usar(inicial = "", max?: number) {
  return renderHook(() => {
    const [valor, setValor] = useState(inicial);
    const ditado = useDitado({ valor, aoMudar: setValor, max });
    return { valor, setValor, ...ditado };
  });
}

let tirar: (() => void) | null = null;
beforeEach(() => {
  tirar = instalarReconhecedorFalso();
});
afterEach(() => {
  tirar?.();
  tirar = null;
  delete (document as unknown as Record<string, unknown>).visibilityState;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Um navegador que não manda o fim depois do stop (o Safari, às vezes). */
function semFimNoStop() {
  vi.spyOn(ReconhecedorFalso.prototype, "terminar").mockImplementation(function (this: ReconhecedorFalso) {
    this.terminado = true;
  });
}

describe("useDitado", () => {
  it("sem a API do navegador, não é suportado e tocar não faz nada", () => {
    tirar?.();
    tirar = null;
    const { result } = usar();
    expect(result.current.suportado).toBe(false);
    act(() => result.current.alternar());
    expect(result.current.ouvindo).toBe(false);
  });

  it("com a API, é suportado", () => {
    expect(usar().result.current.suportado).toBe(true);
  });

  it("começa no clique, na hora (sem await), em pt-BR, uma fala por toque e com parciais", () => {
    const { result } = usar();
    act(() => {
      result.current.alternar();
      // O iPhone exige o start dentro do gesto: nada de esperar antes.
      expect(ReconhecedorFalso.ultima.iniciado).toBe(1);
    });
    const r = ReconhecedorFalso.ultima;
    expect(r.lang).toBe(IDIOMA_DO_DITADO);
    expect(IDIOMA_DO_DITADO).toBe("pt-BR");
    expect(r.continuous).toBe(false);
    expect(r.interimResults).toBe(true);
    expect(result.current.ouvindo).toBe(true);
  });

  it("o parcial aparece no campo e o último texto fica no fim", () => {
    const { result } = usar("Oi,");
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => r.falar("bom"));
    expect(result.current.valor).toBe("Oi, bom");
    act(() => r.falar("bom dia"));
    expect(result.current.valor).toBe("Oi, bom dia");
    act(() => r.terminar());
    expect(result.current.ouvindo).toBe(false);
    expect(result.current.valor).toBe("Oi, bom dia");
  });

  it("soma todos os trechos ouvidos", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    act(() => ReconhecedorFalso.ultima.falar("bom dia", " tudo bem"));
    expect(result.current.valor).toBe("bom dia tudo bem");
  });

  it("tocar de novo pede para parar; o que já foi dito ainda chega, e o toque duplo não cria outro reconhecedor", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    expect(ReconhecedorFalso.instancias).toHaveLength(1);
    expect(r.parado).toBe(1);
    act(() => r.falar("tchau"));
    expect(result.current.valor).toBe("tchau");
    act(() => r.terminar());
    expect(result.current.ouvindo).toBe(false);
  });

  it("parar de falar para (o fim do reconhecedor) e o próximo toque usa um reconhecedor novo", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    act(() => ReconhecedorFalso.ultima.terminar());
    expect(result.current.ouvindo).toBe(false);
    act(() => result.current.alternar());
    expect(ReconhecedorFalso.instancias).toHaveLength(2);
    expect(ReconhecedorFalso.ultima.iniciado).toBe(1);
    expect(result.current.ouvindo).toBe(true);
  });

  it("sem permissão dá o aviso, para, e o fim que chega depois não apaga o aviso", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => r.errar("not-allowed"));
    expect(result.current.aviso).toBe(TEXTOS_DO_DITADO.semPermissao);
    expect(result.current.ouvindo).toBe(false);
    act(() => r.terminar());
    expect(result.current.aviso).toBe(TEXTOS_DO_DITADO.semPermissao);
  });

  it("outro erro dá o aviso geral; silêncio só para, sem aviso", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    act(() => ReconhecedorFalso.ultima.errar("network"));
    expect(result.current.aviso).toBe(TEXTOS_DO_DITADO.erro);

    act(() => result.current.alternar());
    expect(result.current.aviso).toBeNull();
    const r = ReconhecedorFalso.ultima;
    act(() => r.errar("no-speech"));
    act(() => r.terminar());
    expect(result.current.aviso).toBeNull();
    expect(result.current.ouvindo).toBe(false);
  });

  it("o aviso some quando a pessoa digita", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    act(() => ReconhecedorFalso.ultima.errar("not-allowed"));
    act(() => result.current.setValor("o"));
    expect(result.current.aviso).toBeNull();
  });

  it("editar durante para e mantém a edição", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => r.falar("bom"));
    act(() => result.current.setValor("bom!"));
    expect(r.abortado).toBe(1);
    expect(result.current.ouvindo).toBe(false);
    act(() => r.falar("bom dia"));
    expect(result.current.valor).toBe("bom!");
  });

  it("enviar durante não devolve o texto", () => {
    const { result } = usar("Oi");
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => r.falar("tudo"));
    expect(result.current.valor).toBe("Oi tudo");
    // O compositor limpou o campo ao enviar.
    act(() => result.current.setValor(""));
    act(() => r.falar("tudo bem"));
    act(() => r.terminar());
    expect(result.current.valor).toBe("");
  });

  it("com a página escondida, aborta e para sem esperar o fim", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    // Um navegador que demora a mandar o fim.
    const abort = vi.fn();
    r.abort = abort;
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(abort).toHaveBeenCalledTimes(1);
    expect(result.current.ouvindo).toBe(false);
  });

  it("parar aborta na hora e descarta o que chegaria", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => result.current.parar());
    expect(r.abortado).toBe(1);
    expect(result.current.ouvindo).toBe(false);
    act(() => r.falar("atrasado"));
    expect(result.current.valor).toBe("");
  });

  it("desmontar para de ouvir", () => {
    const { result, unmount } = usar();
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    unmount();
    expect(r.abortado).toBe(1);
  });

  it("se o navegador recusar o início, avisa e não fica ouvindo", () => {
    const { result } = usar();
    const start = vi.spyOn(ReconhecedorFalso.prototype, "start").mockImplementation(() => {
      throw new Error("InvalidStateError");
    });
    act(() => result.current.alternar());
    start.mockRestore();
    expect(result.current.ouvindo).toBe(false);
    expect(result.current.aviso).toBe(TEXTOS_DO_DITADO.erro);
    // E o próximo toque tenta de novo, com outro reconhecedor.
    act(() => result.current.alternar());
    expect(result.current.ouvindo).toBe(true);
    expect(ReconhecedorFalso.instancias).toHaveLength(2);
  });

  it("o render atrasado de um parcial não aborta no meio da fala (o onresult é evento nativo)", () => {
    const aoMudar = vi.fn();
    const { result, rerender } = renderHook(({ valor }) => useDitado({ valor, aoMudar }), { initialProps: { valor: "" } });
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => r.falar("bom"));
    act(() => r.falar("bom dia"));
    // Só agora o React desenha o primeiro parcial.
    rerender({ valor: "bom" });
    expect(r.abortado).toBe(0);
    expect(result.current.ouvindo).toBe(true);
    rerender({ valor: "bom dia" });
    expect(r.abortado).toBe(0);
    expect(aoMudar).toHaveBeenLastCalledWith("bom dia");
  });

  it("cada ditado começa sem os textos do anterior: a edição para um texto de antes ainda para o novo", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    const primeiro = ReconhecedorFalso.ultima;
    act(() => primeiro.falar("bom"));
    act(() => primeiro.terminar());
    act(() => result.current.setValor(""));
    act(() => result.current.alternar());
    const segundo = ReconhecedorFalso.ultima;
    expect(segundo).not.toBe(primeiro);
    act(() => segundo.falar("bom dia"));
    // "bom" foi escrito pelo ditado anterior: agora é edição da pessoa, e o novo para.
    act(() => result.current.setValor("bom"));
    expect(segundo.abortado).toBe(1);
    expect(result.current.ouvindo).toBe(false);
    expect(result.current.valor).toBe("bom");
  });

  it("resultado vazio não apaga o que já foi falado", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => r.falar("bom dia"));
    act(() => r.falar());
    act(() => r.falar("  "));
    expect(result.current.valor).toBe("bom dia");
    expect(result.current.ouvindo).toBe(true);
  });

  it("sem o fim depois do stop (Safari), o segundo toque para na hora", () => {
    semFimNoStop();
    const { result } = usar();
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => result.current.alternar());
    expect(r.parado).toBe(1);
    expect(result.current.ouvindo).toBe(true);
    act(() => result.current.alternar());
    expect(r.abortado).toBe(1);
    expect(result.current.ouvindo).toBe(false);
    expect(ReconhecedorFalso.instancias).toHaveLength(1);
  });

  it("sem o fim depois do stop, encerra sozinho em 3 s", () => {
    vi.useFakeTimers();
    semFimNoStop();
    const { result } = usar();
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => result.current.alternar());
    act(() => vi.advanceTimersByTime(ESPERA_DO_FIM_MS - 1));
    expect(result.current.ouvindo).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(ESPERA_DO_FIM_MS).toBe(3000);
    expect(r.abortado).toBe(1);
    expect(result.current.ouvindo).toBe(false);
  });

  it("o timer da parada some com o fim: não derruba o ditado seguinte", () => {
    vi.useFakeTimers();
    const { result } = usar();
    act(() => result.current.alternar());
    act(() => result.current.alternar());
    act(() => ReconhecedorFalso.ultima.terminar());
    act(() => result.current.alternar());
    const r2 = ReconhecedorFalso.ultima;
    act(() => vi.advanceTimersByTime(ESPERA_DO_FIM_MS * 2));
    expect(r2.abortado).toBe(0);
    expect(result.current.ouvindo).toBe(true);
  });

  it("no limite, corta sem partir palavra, para de propósito e avisa", () => {
    const { result } = usar("Oi", 10);
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => r.falar("tudo"));
    expect(result.current.valor).toBe("Oi tudo");
    act(() => r.falar("tudo bem com você"));
    expect(result.current.valor).toBe("Oi tudo");
    expect(result.current.aviso).toBe(TEXTOS_DO_DITADO.limite);
    expect(r.abortado).toBe(1);
    expect(result.current.ouvindo).toBe(false);
  });

  it("no limite, sem espaço, corta no limite", () => {
    const { result } = usar("", 5);
    act(() => result.current.alternar());
    act(() => ReconhecedorFalso.ultima.falar("abcdefgh"));
    expect(result.current.valor).toBe("abcde");
    expect(result.current.aviso).toBe(TEXTOS_DO_DITADO.limite);
  });

  it("com o campo já no limite, tocar não começa e avisa", () => {
    const { result } = usar("12345", 5);
    act(() => result.current.alternar());
    expect(ReconhecedorFalso.instancias).toHaveLength(0);
    expect(result.current.ouvindo).toBe(false);
    expect(result.current.aviso).toBe(TEXTOS_DO_DITADO.limite);
  });

  it("parar também limpa o aviso", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    act(() => ReconhecedorFalso.ultima.errar("not-allowed"));
    expect(result.current.aviso).toBe(TEXTOS_DO_DITADO.semPermissao);
    act(() => result.current.parar());
    expect(result.current.aviso).toBeNull();
  });

  it("o fim ou o erro de um reconhecedor antigo não mexe no novo", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    const r1 = ReconhecedorFalso.ultima;
    act(() => r1.errar("network"));
    act(() => result.current.alternar());
    const r2 = ReconhecedorFalso.ultima;
    expect(r2).not.toBe(r1);
    act(() => r1.terminar());
    act(() => r1.errar("not-allowed"));
    act(() => r1.falar("velho"));
    expect(result.current.ouvindo).toBe(true);
    expect(result.current.aviso).toBeNull();
    expect(result.current.valor).toBe("");
    act(() => r2.falar("novo"));
    expect(result.current.valor).toBe("novo");
  });

  it("o erro que chega depois do fim não avisa", () => {
    const { result } = usar();
    act(() => result.current.alternar());
    const r = ReconhecedorFalso.ultima;
    act(() => r.terminar());
    act(() => r.errar("network"));
    expect(result.current.aviso).toBeNull();
    expect(result.current.ouvindo).toBe(false);
  });

  it("alternar duas vezes no mesmo act não cria dois reconhecedores", () => {
    const { result } = usar();
    act(() => {
      result.current.alternar();
      result.current.alternar();
    });
    expect(ReconhecedorFalso.instancias).toHaveLength(1);
    expect(ReconhecedorFalso.ultima.parado).toBe(1);
  });
});
