import { useCallback, useMemo, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

type Historico = "push" | "replace";

type Opcoes<K extends string> = {
  /** "replace" (padrão): mudar o filtro não cria passo no "voltar". "push": cria. */
  historico?: Historico;
  /** Os valores aceitos de cada parâmetro. Fora da lista (endereço velho ou digitado), vale o padrão. */
  validos?: Partial<Record<K, readonly string[]>>;
};

/** Para uma mudança só: "push" para a vista que abre no lugar da lista, com um `state` que diga isso. */
type OpcoesDaVez = { historico?: Historico; state?: unknown };

/**
 * A vista e os filtros de uma tela guardados no endereço: recarregar ou mandar o link
 * mantém o que a pessoa escolheu. O valor padrão não aparece no endereço. Os outros
 * parâmetros (o negócio aberto, o funil) ficam como estão, e o "replace" guarda o
 * `state` do histórico, que a janela do negócio usa para saber se fecha com o "voltar".
 * Mude tudo de uma vez num `mudar({...})`: duas chamadas seguidas partem do mesmo endereço.
 */
export function useFiltrosNaUrl<K extends string>(
  padroes: Readonly<Record<K, string>>,
  opcoes: Opcoes<K> = {},
): [Record<K, string>, (parcial: Partial<Record<K, string>>, daVez?: OpcoesDaVez) => void] {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  // Os padrões e as opções vêm de um ref: objeto literal a cada render não recria o `mudar`.
  const config = useRef({ padroes, opcoes });
  config.current = { padroes, opcoes };

  const chaves = Object.keys(padroes) as K[];
  const assinatura = chaves
    .map((k) => `${k}=${params.get(k) ?? ""}|${padroes[k]}|${opcoes.validos?.[k]?.join(",") ?? ""}`)
    .join("&");

  const valores = useMemo(() => {
    const { padroes: p, opcoes: o } = config.current;
    return Object.fromEntries(
      (Object.keys(p) as K[]).map((k) => {
        const lido = params.get(k);
        const aceitos = o.validos?.[k];
        const valido = lido !== null && lido !== "" && (!aceitos || aceitos.includes(lido));
        return [k, valido ? lido : p[k]];
      }),
    ) as Record<K, string>;
    // A assinatura resume os parâmetros, os padrões e os válidos: objeto novo só quando algum muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinatura]);

  const mudar = useCallback(
    (parcial: Partial<Record<K, string>>, daVez: OpcoesDaVez = {}) => {
      const { padroes: p, opcoes: o } = config.current;
      const proximos = new URLSearchParams(params);
      for (const [k, v] of Object.entries(parcial) as [K, string | undefined][]) {
        if (v === undefined) continue;
        if (v === "" || v === p[k]) proximos.delete(k);
        else proximos.set(k, v);
      }
      if (proximos.toString() === params.toString()) return;
      const historico = daVez.historico ?? o.historico ?? "replace";
      if (historico === "replace") setParams(proximos, { replace: true, state: "state" in daVez ? daVez.state : state });
      else setParams(proximos, { state: daVez.state });
    },
    [params, setParams, state],
  );

  return [valores, mudar];
}
