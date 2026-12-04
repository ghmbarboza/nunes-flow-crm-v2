import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent } from "react";
import { Plus } from "lucide-react";
import { Botao, BotaoIcone, Esqueleto, rolarAteDestaque, type Classes } from "@/components/via";
import { DealCard } from "@/components/deals/DealCard";
import type { Deal, PipelineStage } from "@/hooks/useDeals";
import { formatCurrency } from "@/lib/format";
import { cartoesDaColuna, type Fixado, type TotaisDaEtapa } from "./quadro";
import { useColunaDoFunil } from "./useFunil";
import estilos from "../DealsKanban.module.css";

const s = estilos as Classes<
  | "coluna" | "topo" | "nome" | "ponto" | "numero" | "total" | "rolagem" | "cartoes" | "vazia"
  | "situacao" | "mais" | "sentinela"
>;

/** Quanto antes do fim a coluna já busca os seguintes: a pessoa não chega a ver o fim. */
export const MARGEM_DO_SENTINELA = "0px 0px 200px 0px";

interface Props {
  etapa: PipelineStage;
  /** O filtro de responsável (null: a equipe toda). */
  responsavel: string | null;
  fixados: readonly Fixado[];
  /** Os números do topo, da etapa inteira. `undefined` enquanto os totais não chegam. */
  totais: TotaisDaEtapa | undefined;
  destaque: string | null;
  /** O cartão que acabou de ser solto nesta coluna: ela rola até ele. Um objeto novo a cada soltar. */
  solto?: { id: string } | null;
  /** O cartão que está sendo arrastado agora. */
  arrastando: string | null;
  /** O cartão arrastado está por cima desta coluna. */
  sobre: boolean;
  onSelect: (deal: Deal) => void;
  onCreate: (stageId: string) => void;
  onDragStart: (deal: Deal) => void;
  onDragEnd: () => void;
  onDragOver: (etapaId: string) => void;
  onDragLeave: () => void;
  onDrop: (etapa: PipelineStage) => void;
}

/**
 * Uma coluna do quadro: o topo parado (nome, quantos e quanto da etapa inteira, o "+")
 * e, embaixo, os cartões que rolam. Busca 20 por vez e os seguintes quando a pessoa
 * chega perto do fim.
 */
export function ColunaDoFunil({
  etapa, responsavel, fixados, totais, destaque, solto = null, arrastando, sobre,
  onSelect, onCreate, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop,
}: Props) {
  const coluna = useColunaDoFunil(etapa.id, responsavel);
  const {
    data, isPending, isError, isFetching, isFetchingNextPage, isFetchNextPageError, hasNextPage, fetchNextPage, refetch,
  } = coluna;
  const cartoes = useMemo(() => cartoesDaColuna(etapa.id, data?.pages, fixados), [etapa.id, data?.pages, fixados]);

  const area = useRef<HTMLDivElement>(null);
  const sentinela = useRef<HTMLDivElement>(null);
  const jaRolou = useRef<string | null>(null);
  // O "Tentar de novo" da primeira página: o botão fica na tela, girando, enquanto lê.
  const [tentando, setTentando] = useState(false);
  // Navegador antigo, sem o observador: a pessoa pede os seguintes por um botão.
  const [observa] = useState(() => typeof IntersectionObserver === "function");
  const [fimAVista, setFimAVista] = useState(false);

  // O fim só é observado depois da primeira página: com a coluna ainda vazia, ele está à
  // vista, e a coluna buscaria a segunda página sem a pessoa rolar.
  const temPagina = !!data;
  useEffect(() => {
    const raiz = area.current;
    const alvo = sentinela.current;
    if (!observa || !temPagina || !raiz || !alvo) return;
    const observador = new IntersectionObserver(
      (entradas) => {
        const ultima = entradas[entradas.length - 1];
        if (ultima) setFimAVista(ultima.isIntersecting);
      },
      { root: raiz, rootMargin: MARGEM_DO_SENTINELA },
    );
    observador.observe(alvo);
    return () => {
      observador.disconnect();
      setFimAVista(false);
    };
  }, [observa, temPagina]);

  // Com o fim à vista, busca de novo cada vez que a leitura anterior termina: uma
  // página curta (muitos fixados, coluna alta) não deixa a coluna parada. Depois de um
  // erro (da página seguinte ou de uma releitura), só o "Tentar de novo" busca, para não
  // repetir a falha sem parar. As páginas lidas entram na conta: uma resposta rápida pode
  // chegar sem a tela ver o "buscando".
  const paginas = data?.pages.length ?? 0;
  useEffect(() => {
    if (fimAVista && hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [fimAVista, hasNextPage, isFetching, isError, fetchNextPage, paginas]);

  // O cartão salvo vem para a vista uma vez, mesmo lá embaixo na coluna. Destaque novo
  // (ou o mesmo de novo, que passa pelo null) rola outra vez.
  useEffect(() => {
    if (!destaque) {
      jaRolou.current = null;
      return;
    }
    if (jaRolou.current === destaque || !area.current || !cartoes.some((d) => d.id === destaque)) return;
    const alvo = Array.from(area.current.querySelectorAll("[data-deal-id]")).find(
      (el) => el.getAttribute("data-deal-id") === destaque,
    );
    if (!alvo) return;
    jaRolou.current = destaque;
    rolarAteDestaque(alvo);
  }, [destaque, cartoes]);

  // O cartão solto vai para o topo da coluna: rolada para baixo, a pessoa não o veria.
  useEffect(() => {
    if (!solto || !area.current) return;
    const alvo = Array.from(area.current.querySelectorAll("[data-deal-id]")).find(
      (el) => el.getAttribute("data-deal-id") === solto.id,
    );
    rolarAteDestaque(alvo ?? null);
  }, [solto]);

  const semPrimeiraPagina = !data;
  const falhouAPrimeira = semPrimeiraPagina && (isError || tentando);
  // Qualquer erro com cartões na tela: da página seguinte ou de uma releitura ao vivo. O
  // erro fica até a leitura dar certo, então o aviso não some enquanto ela tenta de novo.
  const falhouAMais = !!data && isError;
  const situacao = isFetchingNextPage
    ? "Carregando mais"
    : falhouAMais
      ? "Não deu para carregar mais."
      : falhouAPrimeira
        ? "Não deu para carregar os negócios desta etapa."
        : null;
  // Um botão só no fim da coluna: o mesmo elemento entre "Carregar mais" e "Tentar de novo",
  // e na tela enquanto busca (girando, ainda focável), para o foco do teclado não cair no body.
  const botao = falhouAPrimeira || falhouAMais ? "Tentar de novo" : !observa && hasNextPage ? "Carregar mais" : null;
  const tentarAPrimeira = () => {
    setTentando(true);
    void refetch().finally(() => setTentando(false));
  };
  // A releitura que falhou se tenta de novo relendo; a página seguinte, buscando ela.
  const tentarOFim = () => void (isFetchNextPageError || !isError ? fetchNextPage() : refetch());

  // Quem usou o botão pelo teclado: quando ele some (deu certo), o foco iria para o body.
  // Vai para o primeiro cartão que chegou (ou para a área da coluna).
  const focoNoBotao = useRef<{ antes: number } | null>(null);
  const comFoco = (acao: () => void) => (e: MouseEvent<HTMLButtonElement>) => {
    focoNoBotao.current = e.currentTarget === document.activeElement ? { antes: cartoes.length } : null;
    acao();
  };
  useEffect(() => {
    if (botao || !focoNoBotao.current || !area.current) return;
    const { antes } = focoNoBotao.current;
    focoNoBotao.current = null;
    const cartoesNaTela = area.current.querySelectorAll<HTMLElement>("[data-deal-id]");
    (cartoesNaTela[antes] ?? area.current).focus();
  }, [botao]);

  return (
    <div
      data-testid="kanban-column"
      // Cada coluna é um grupo com o nome da etapa: o leitor de tela diz onde está o cartão.
      role="group"
      aria-label={etapa.name}
      data-stage-id={etapa.id}
      data-stage-name={etapa.name}
      data-sobre={sobre ? "" : undefined}
      className={s.coluna}
      onDragOver={(e: DragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        onDragOver(etapa.id);
      }}
      onDragLeave={(e: DragEvent) => {
        // Só limpa quando o cursor sai da coluna inteira, não ao passar por um filho.
        if (!e.currentTarget.contains(e.relatedTarget as Node)) onDragLeave();
      }}
      onDrop={(e: DragEvent) => {
        // No Firefox, soltar sem isto pode abrir o texto arrastado como endereço.
        e.preventDefault();
        onDrop(etapa);
      }}
    >
      <div className={s.topo}>
        <div className={s.nome}>
          <span className={s.ponto} style={{ background: etapa.color }} aria-hidden="true" />
          <span>{etapa.name}</span>
          {/* Da etapa inteira, e não só dos cartões já lidos. Enquanto soma, fica vazio: um "0" mentiria. */}
          <span className={s.numero} data-testid="kanban-column-count">
            {totais ? totais.quantos.toLocaleString("pt-BR") : null}
          </span>
          {/* O leitor de tela diria só "63": o que é o número vai junto. */}
          {totais && <span className="sr-only">{totais.quantos === 1 ? " negócio" : " negócios"}</span>}
        </div>
        {/* O tom discreto do kit (tinta 2 sobre o branco ou o canvas) passa de 5:1:
            o "+" se vê sem competir com os cartões. */}
        <BotaoIcone
          rotulo={`Novo negócio em ${etapa.name}`}
          variante="discreto"
          tamanho="compacto"
          alinharDica="fim"
          icone={<Plus size={18} strokeWidth={1.75} />}
          onClick={() => onCreate(etapa.id)}
        />
      </div>

      {/* O espaço fixo segura a altura enquanto os totais chegam: os cartões não pulam. */}
      <p className={s.total} data-testid="kanban-column-total">
        {totais ? formatCurrency(totais.total) : " "}
      </p>

      {/* tabIndex -1: no Firefox a área que rola vira uma parada de Tab sem nome; os cartões já levam o foco. */}
      <div ref={area} className={s.rolagem} aria-busy={isPending || undefined} tabIndex={-1}>
        <div className={s.cartoes}>
          {cartoes.map((deal) => (
            <DealCard
              key={deal.id}
              deal={deal}
              onClick={onSelect}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              isDragging={arrastando === deal.id}
              destacado={deal.id === destaque}
            />
          ))}
          {semPrimeiraPagina && !falhouAPrimeira && (
            <>
              <Esqueleto forma="bloco" raio="card" altura={96} />
              <Esqueleto forma="bloco" raio="card" altura={96} />
              <Esqueleto forma="bloco" raio="card" altura={96} />
            </>
          )}
          {!semPrimeiraPagina && cartoes.length === 0 && <div className={s.vazia}>Arraste um negócio para cá</div>}
        </div>

        {/* Fica sempre na tela: o leitor de tela anuncia quando o texto muda. */}
        <div role="status" className={s.situacao}>
          {situacao}
        </div>
        {botao && (
          <div className={s.mais}>
            <Botao
              variante="contorno"
              tamanho="compacto"
              // Relendo a coluna, buscar mais cancelaria a releitura: espera girando.
              carregando={falhouAPrimeira ? tentando : isFetching}
              onClick={comFoco(falhouAPrimeira ? tentarAPrimeira : tentarOFim)}
            >
              {botao}
            </Botao>
          </div>
        )}
        {temPagina && <div ref={sentinela} className={s.sentinela} aria-hidden="true" />}
      </div>
    </div>
  );
}
