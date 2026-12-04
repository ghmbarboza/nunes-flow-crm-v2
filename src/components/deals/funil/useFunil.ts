import { useEffect, useId, useLayoutEffect, useRef, type RefObject } from "react";
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import { SELECT_DO_NEGOCIO, chavesDosNegocios, type Deal } from "@/hooks/useDeals";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import { todasAsLinhas } from "@/lib/paginas";
import {
  POR_PAGINA, cursorDepois, etapasAfetadas, etapasOndeEsta, filtroDepoisDe, mudouOsTotais, somarTotais,
  type ColunaEmCache, type Cursor, type LinhaDosTotais, type MudancaAoVivo, type TotaisDoFunil,
} from "./quadro";

/**
 * As chaves ficam debaixo de `["deals", orgId]` (`chavesDosNegocios`): quem já invalida
 * os negócios (criar, salvar, apagar, a previsão da IA, renomear contato) também
 * atualiza o quadro. `etapaIds` vem do `useStages`, na ordem do funil: a mesma ordem
 * dá a mesma chave dos totais.
 */
export const chaveDaColuna = chavesDosNegocios.coluna;
export const chaveDosTotais = chavesDosNegocios.totaisDoFunil;

/**
 * Os cartões de uma coluna, 20 por vez (`fetchNextPage` traz os seguintes): os
 * negócios em aberto da etapa, do responsável do filtro (null: a equipe toda), o
 * mais novo em cima. Lida de novo sempre que a coluna aparece: enquanto o quadro
 * está fora da tela, o tempo real não escuta.
 */
export function useColunaDoFunil(etapaId: string, responsavel: string | null) {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const consulta = useInfiniteQuery({
    queryKey: chaveDaColuna(orgId, etapaId, responsavel),
    enabled: !!orgId,
    refetchOnMount: "always",
    // Uma tentativa a mais só: com o padrão (três), a pessoa esperaria uns 7 s pelo erro.
    retry: 1,
    initialPageParam: null as Cursor,
    queryFn: async ({ pageParam, signal }): Promise<Deal[]> => {
      let leitura = supabase
        .from("deals")
        .select(SELECT_DO_NEGOCIO)
        .eq("org_id", orgId!)
        .eq("stage_id", etapaId)
        .eq("status", "open");
      if (responsavel) leitura = leitura.eq("owner_id", responsavel);
      if (pageParam) leitura = leitura.or(filtroDepoisDe(pageParam));
      const { data, error } = await leitura
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(POR_PAGINA)
        .abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as unknown as Deal[];
    },
    getNextPageParam: (ultima) => cursorDepois(ultima),
  });

  // Ao sair (a tela, ou a chave: trocou o responsável), a coluna guarda só a primeira
  // página: ao voltar ela é lida de novo, e ler todas as que a pessoa rolou seria lento.
  // Fica depois do `useInfiniteQuery` de propósito: ao desmontar, a leitura no meio é
  // cancelada primeiro (e volta ao que era), e só então a coluna é aparada.
  useEffect(() => {
    const chave = chaveDaColuna(orgId, etapaId, responsavel);
    return () => {
      const dados = queryClient.getQueryData<InfiniteData<Deal[], Cursor>>(chave);
      // Uma página só: nada a cortar. Gravar à toa apagaria a marca de "ler de novo".
      if (!dados || dados.pages.length <= 1) return;
      const estado = queryClient.getQueryState(chave);
      const lendo = estado?.fetchStatus === "fetching";
      const marcada = !!estado?.isInvalidated;
      // Ao trocar de chave, a limpeza roda antes de o observador sair da velha: a leitura
      // no meio é cancelada aqui, e volta ao que era na hora. Cortar antes deixaria a
      // chave velha em erro quando o cancelamento chegasse.
      if (lendo) void queryClient.cancelQueries({ queryKey: chave, exact: true });
      queryClient.setQueryData<InfiniteData<Deal[], Cursor>>(chave, {
        pages: dados.pages.slice(0, 1),
        pageParams: dados.pageParams.slice(0, 1),
      });
      // O corte limpa a marca: a leitura cancelada (ou a marca) fica para quando voltar.
      if (lendo || marcada) {
        void queryClient.invalidateQueries({ queryKey: chave, exact: true, refetchType: "none" });
      }
    };
  }, [queryClient, orgId, etapaId, responsavel]);

  return consulta;
}

/**
 * Quantos e quanto em cada coluna, e no funil todo, de uma leitura leve (só id,
 * etapa e valor) de todos os negócios em aberto das etapas, em páginas de 1.000.
 * Lida de novo sempre que o quadro aparece, como as colunas.
 */
export function useTotaisDoFunil(etapaIds: readonly string[], responsavel: string | null) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: chaveDosTotais(orgId, etapaIds, responsavel),
    enabled: !!orgId && etapaIds.length > 0,
    refetchOnMount: "always",
    retry: 1,
    queryFn: async ({ signal }): Promise<TotaisDoFunil> => {
      const linhas = await todasAsLinhas<LinhaDosTotais>((de, ate) => {
        let leitura = supabase
          .from("deals")
          .select("id, stage_id, value")
          .eq("org_id", orgId!)
          .eq("status", "open")
          .in("stage_id", [...etapaIds]);
        if (responsavel) leitura = leitura.eq("owner_id", responsavel);
        return leitura.order("id").range(de, ate).abortSignal(signal);
      });
      return somarTotais(linhas);
    },
  });
}

/** Quanto o quadro espera para juntar as mudanças ao vivo numa leitura só (importação, ações em sequência). */
export const ESPERA_DO_AO_VIVO = 300;

/**
 * O tempo real do quadro. Cada mudança em `deals` da org:
 * - avisa o quadro na hora (`aoMudar`), que solta ou atualiza o cartão fixado;
 * - marca a Lista para ler de novo quando ela abrir (com o quadro na tela, ela não escuta);
 * - junta, por `ESPERA_DO_AO_VIVO`, as colunas tocadas deste funil e lê cada uma de novo
 *   uma vez; os totais só quando a mudança mexe neles (`mudouOsTotais`).
 *
 * Com RLS, a linha de antes chega só com o id: a etapa de antes sai do que o quadro já
 * leu (os totais e as colunas em cache, `etapasOndeEsta`). O DELETE não chega com o filtro
 * da org (o filtro não tem a coluna na linha apagada): o negócio apagado por outra pessoa
 * sai quando a coluna é lida de novo. Quando a conexão cai e volta, o que mudou no meio
 * não chegou: o quadro todo é lido de novo.
 */
export function useFunilAoVivo(
  etapaIds: readonly string[],
  aoMudar?: (mudanca: MudancaAoVivo) => void,
  responsavel: string | null = null,
) {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const instancia = useId();
  // O mais recente de cada um, sem assinar o canal de novo a cada render.
  const atual = useRef({ etapaIds, aoMudar, responsavel });
  atual.current = { etapaIds, aoMudar, responsavel };

  useEffect(() => {
    if (!orgId) return;
    let etapas = new Set<string>();
    let totais = false;
    let espera: ReturnType<typeof setTimeout> | null = null;
    let conectou = false;
    const marcarALista = () =>
      void queryClient.invalidateQueries({ queryKey: chavesDosNegocios.lista(orgId), exact: true, refetchType: "none" });
    // Uma leitura em andamento não é cortada (a página seguinte de quem está rolando, os
    // totais no meio de uma importação): aquela chave espera a janela seguinte, e a leitura
    // de depois pega o que mudou. Cortar faria uma rajada de mudanças nunca terminar de ler.
    const lerOJuntado = () => {
      espera = null;
      const esperam = new Set<string>();
      for (const etapaId of etapas) {
        const chave = chavesDosNegocios.colunasDaEtapa(orgId, etapaId);
        if (queryClient.isFetching({ queryKey: chave }) > 0) esperam.add(etapaId);
        else void queryClient.invalidateQueries({ queryKey: chave });
      }
      let totaisEsperam = false;
      if (totais) {
        if (queryClient.isFetching({ queryKey: chavesDosNegocios.totais(orgId) }) > 0) totaisEsperam = true;
        else void queryClient.invalidateQueries({ queryKey: chavesDosNegocios.totais(orgId) });
      }
      etapas = esperam;
      totais = totaisEsperam;
      if (etapas.size > 0 || totais) espera = setTimeout(lerOJuntado, ESPERA_DO_AO_VIVO);
    };

    const canal = supabase
      .channel(`funil:${orgId}:${instancia}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "deals", filter: `org_id=eq.${orgId}` },
        (payload) => {
          const mudanca: MudancaAoVivo = {
            tipo: payload.eventType,
            antes: (payload.old ?? {}) as Partial<Deal>,
            depois: (payload.new ?? {}) as Partial<Deal>,
          };
          marcarALista();
          const { etapaIds: ids, responsavel: dono } = atual.current;
          const id = mudanca.depois.id ?? mudanca.antes.id;
          const totaisDoQuadro = queryClient.getQueryData<TotaisDoFunil>(chaveDosTotais(orgId, ids, dono));
          const colunas: ColunaEmCache[] = queryClient
            .getQueriesData<InfiniteData<Deal[], Cursor>>({ queryKey: chavesDosNegocios.colunas(orgId) })
            .map(([chave, dados]) => [String(chave[3]), dados?.pages] as const);
          const ondeEsta = id ? etapasOndeEsta(id, totaisDoQuadro, colunas) : [];
          const afetadas = etapasAfetadas(mudanca, ids, ondeEsta);
          if (afetadas.length > 0) {
            for (const etapaId of afetadas) etapas.add(etapaId);
            if (mudouOsTotais(mudanca, { totais: totaisDoQuadro, etapaIds: ids, responsavel: dono })) totais = true;
            espera ??= setTimeout(lerOJuntado, ESPERA_DO_AO_VIVO);
          }
          atual.current.aoMudar?.(mudanca);
        },
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (conectou) {
          void queryClient.invalidateQueries({ queryKey: chavesDosNegocios.colunas(orgId) });
          void queryClient.invalidateQueries({ queryKey: chavesDosNegocios.totais(orgId) });
          marcarALista();
        }
        conectou = true;
      });
    return () => {
      if (espera) clearTimeout(espera);
      void supabase.removeChannel(canal);
    };
  }, [orgId, queryClient, instancia]);
}

/** O quadro nunca fica mais baixo que isto: abaixo, a página rola um pouco. */
export const ALTURA_MINIMA_DO_QUADRO = 420;
/** No celular, a tela é baixa: com 420, a coluna passaria do dock. */
export const ALTURA_MINIMA_NO_CELULAR = 320;
/**
 * A folga de baixo quando o quadro não está na casca (nos testes), igual à do conteúdo
 * da casca (`Casca.module.css`): 84 no computador, onde fica o botão da assistente, e
 * 200 no celular, onde ficam o dock e o botão. Na casca, vale a folga medida.
 */
export const RESERVA_NO_COMPUTADOR = 84;
export const RESERVA_NO_CELULAR = 200;

/** O conteúdo da casca onde o quadro está: o filho do `<main>` (fora da casca, nenhum). */
function conteudoDaCasca(elemento: HTMLElement): HTMLElement | null {
  const main = elemento.closest("main");
  if (!main) return null;
  let conteudo: HTMLElement | null = elemento;
  while (conteudo && conteudo.parentElement !== main) conteudo = conteudo.parentElement;
  return conteudo;
}

/**
 * A folga de baixo do conteúdo da casca. Medida, e não fixa: com o guia em vídeo acima
 * do botão da assistente, ela cresce (132 e 220).
 */
function folgaDeBaixo(elemento: HTMLElement, celular: boolean): number {
  const conteudo = conteudoDaCasca(elemento);
  if (conteudo) {
    const folga = parseFloat(getComputedStyle(conteudo).paddingBottom);
    if (Number.isFinite(folga)) return folga;
  }
  return celular ? RESERVA_NO_CELULAR : RESERVA_NO_COMPUTADOR;
}

const noCelular = () => typeof window.matchMedia === "function" && window.matchMedia(CONSULTA_DO_CELULAR).matches;

/**
 * A altura do quadro: do topo dele até o fim da tela, menos a folga de baixo da
 * casca, com mínimo de 420 (320 no celular). Gravada em `--altura-do-quadro` no próprio elemento.
 * Medida de novo quando a tela muda de tamanho, quando as fontes chegam, quando o
 * conteúdo da casca muda de altura (um aviso apareceu acima do quadro, o filtro
 * quebrou em duas linhas) e quando `chave` muda. Mudar a altura do quadro não mede
 * de novo em volta: o topo dele não depende dela.
 */
export function useAlturaDoQuadro(ref: RefObject<HTMLElement>, chave?: unknown) {
  useLayoutEffect(() => {
    const elemento = ref.current;
    if (!elemento) return;
    let vivo = true;
    const medir = () => {
      if (!vivo) return;
      // O topo como se a página estivesse no começo: no computador rola o <main>; no celular, a janela.
      const rolagem = (elemento.closest("main")?.scrollTop ?? 0) + (window.scrollY || 0);
      const topo = elemento.getBoundingClientRect().top + rolagem;
      const celular = noCelular();
      const minima = celular ? ALTURA_MINIMA_NO_CELULAR : ALTURA_MINIMA_DO_QUADRO;
      const altura = Math.max(minima, Math.floor(window.innerHeight - topo - folgaDeBaixo(elemento, celular)));
      const valor = `${altura}px`;
      if (elemento.style.getPropertyValue("--altura-do-quadro") !== valor) {
        elemento.style.setProperty("--altura-do-quadro", valor);
      }
    };
    medir();
    window.addEventListener("resize", medir);
    void document.fonts?.ready.then(medir);
    // Do observador, mede no quadro seguinte: mudar a altura dentro do aviso mexe no
    // próprio conteúdo observado, e o navegador reclama do laço ("ResizeObserver loop").
    let pedido = 0;
    const medirDepois = () => {
      cancelAnimationFrame(pedido);
      pedido = requestAnimationFrame(medir);
    };
    const conteudo = conteudoDaCasca(elemento);
    const observador = conteudo && typeof ResizeObserver === "function" ? new ResizeObserver(medirDepois) : null;
    if (conteudo) observador?.observe(conteudo);
    return () => {
      vivo = false;
      window.removeEventListener("resize", medir);
      observador?.disconnect();
      cancelAnimationFrame(pedido);
    };
  }, [ref, chave]);
}
