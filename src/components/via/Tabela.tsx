import {
  useEffect, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent, type ReactNode,
} from "react";
import { cx, type Classes } from "./cx";
import { rolarAteDestaque } from "./destaque";
import { Esqueleto } from "./Esqueleto";
import { useMidia } from "./useMidia";
import estilos from "./Tabela.module.css";

const s = estilos as Classes<
  | "rolagem"
  | "tabela"
  | "linha"
  | "clicavel"
  | "abrir"
  | "lista"
  | "item"
  | "itemInicio"
  | "itemAbrir"
  | "itemCorpo"
  | "itemTextos"
  | "itemTitulo"
  | "itemDetalhe"
  | "itemLado"
  | "itemAcoes"
  | "linhaDestaque"
  | "carregando"
>;

/** Abaixo de 900 px a casca é a do celular, e a tabela vira lista. */
export const CONSULTA_DO_CELULAR = "(max-width: 899px)";

export type ColunaDaTabela<T> = {
  /** Chave estável da coluna (vira `data-coluna`). */
  id: string;
  titulo: string;
  /** O título fica só para o leitor de tela (a coluna da caixa de concluir). */
  tituloOculto?: boolean;
  /** O conteúdo da célula. Na coluna principal, só texto e `span`: ele vai dentro de um botão. */
  celula: (linha: T) => ReactNode;
  /** Números e valores: à direita, com algarismos de mesma largura. */
  numero?: boolean;
  /** A coluna do nome: vira o botão que abre a linha, para quem usa o teclado. */
  principal?: boolean;
  /** Abaixo desta largura de tela a coluna sai; a informação continua na ficha. */
  esconderAbaixoDe?: 1280 | 1440;
  /** O clique na célula não abre a linha (caixa de marcar, link próprio). */
  interativa?: boolean;
};

export type PropsTabela<T> = {
  /** O nome da lista para o leitor de tela: "Contatos". */
  rotulo: string;
  linhas: readonly T[];
  chave: (linha: T) => string;
  colunas: readonly ColunaDaTabela<T>[];
  carregando?: boolean;
  /** O que aparece sem nenhuma linha (um `EstadoVazio`). */
  vazio: ReactNode;
  /** Abre a linha (a ficha ou a janela). Sem ele, a linha não é clicável. */
  aoAbrir?: (linha: T) => void;
  /** O "..." da linha. No mouse aparece no hover e no foco; no toque, sempre. */
  acoes?: (linha: T) => ReactNode;
  /** Abaixo de 900 px cada linha vira um item com estas partes. */
  celular: {
    inicio?: (linha: T) => ReactNode;
    titulo: (linha: T) => ReactNode;
    detalhe?: (linha: T) => ReactNode;
    lado?: (linha: T) => ReactNode;
  };
  /** Atributos extras (`data-testid` e outros), iguais no `<tr>` e no `<li>`. */
  atributosDaLinha?: (linha: T) => Record<string, string | undefined>;
  /** Linha apagada, como a tarefa concluída: o texto fica mais claro. */
  apagada?: (linha: T) => boolean;
  /** A chave da linha que acabou de ser salva: brilha e vem para a vista. */
  destaque?: string | null;
  /**
   * Mudar a ordem arrastando a linha, só no computador: no toque não há arrastar, e a
   * tela dá outro caminho (as setas, o menu). Recebe a posição de onde saiu e a de onde caiu.
   */
  arrastar?: { aoSoltar: (de: number, para: number) => void };
  /** Lista de pessoas: a telemetria não lê o rótulo dos cliques dentro dela. */
  "data-via-mask"?: boolean;
  testId?: string;
  className?: string;
};

const LINHAS_DO_ESQUELETO = 5;
/** Depois da 14ª linha a cascata para de atrasar: lista longa não espera. */
const ULTIMA_DA_CASCATA = 14;
/**
 * O tipo do dado do arrasto: próprio da lista, para a chave da linha não cair como texto
 * num campo (com "text/plain", soltar num campo de busca colava o id).
 */
export const TIPO_DO_ARRASTO = "application/x-via-linha";

const parar = (e: MouseEvent) => e.stopPropagation();

function sim(condicao: boolean | undefined) {
  return condicao ? "" : undefined;
}

/**
 * A lista das telas internas. No computador é uma tabela sem caixa, com a linha fina
 * entre os registros; abaixo de 900 px vira lista num cartão. Uma forma só, para a
 * pessoa achar nome, estado e ações no mesmo lugar em toda tela.
 */
export function Tabela<T>({
  rotulo,
  linhas,
  chave,
  colunas,
  carregando = false,
  vazio,
  aoAbrir,
  acoes,
  celular,
  atributosDaLinha,
  apagada,
  destaque = null,
  arrastar,
  "data-via-mask": mascarar = false,
  testId,
  className,
}: PropsTabela<T>) {
  const noCelular = useMidia(CONSULTA_DO_CELULAR);
  const caixa = useRef<HTMLElement | null>(null);
  const jaRolou = useRef<string | null>(null);
  // A linha que está sendo arrastada e a linha embaixo do cursor.
  const [arrasto, setArrasto] = useState<{ de: number; sobre: number | null } | null>(null);

  if (import.meta.env.DEV && aoAbrir && !colunas.some((c) => c.principal)) {
    // Sem a coluna principal, o teclado não tem como abrir a linha.
    console.warn(`Tabela "${rotulo}": com aoAbrir, uma coluna precisa ser principal.`);
  }

  // A linha salva vem para a vista uma vez (a lista pode estar rolada, ou ser longa).
  // Espera o carregando e a linha chegar; destaque novo (ou o mesmo de novo) rola outra vez.
  useEffect(() => {
    if (!destaque) {
      jaRolou.current = null;
      return;
    }
    if (jaRolou.current === destaque || !caixa.current) return;
    const alvo = Array.from(caixa.current.querySelectorAll("[data-chave]")).find(
      (el) => el.getAttribute("data-chave") === destaque,
    );
    if (!alvo) return;
    jaRolou.current = destaque;
    rolarAteDestaque(alvo);
  }, [destaque, noCelular, carregando, linhas]);

  // Quem arrasta para copiar o telefone não quer abrir a linha.
  const abrirSemSelecao = (linha: T) => {
    if (typeof window !== "undefined" && window.getSelection?.()?.toString()) return;
    aoAbrir?.(linha);
  };

  if (carregando) {
    return (
      <div className={cx(s.carregando, className)} role="status" data-testid={testId}>
        <span className="sr-only">Carregando {rotulo.toLowerCase()}</span>
        {Array.from({ length: LINHAS_DO_ESQUELETO }, (_, i) => (
          <Esqueleto key={i} forma="bloco" altura={48} raio="item" />
        ))}
      </div>
    );
  }

  if (linhas.length === 0) return <>{vazio}</>;

  const ordem = (i: number) => ({ "--i": Math.min(i, ULTIMA_DA_CASCATA) }) as CSSProperties;

  // Onde a linha vai cair: a marca fica acima de quem sobe e abaixo de quem desce.
  const alvo = (i: number) => {
    if (!arrasto || arrasto.sobre !== i || arrasto.de === i) return undefined;
    return arrasto.de > i ? "antes" : "depois";
  };

  const aoSoltar = arrastar?.aoSoltar;
  const eventosDeArrastar = (i: number, k: string) =>
    aoSoltar
      ? {
          draggable: true,
          onDragStart: (e: DragEvent) => {
            // O Firefox só começa a arrastar com algum dado no evento.
            e.dataTransfer?.setData(TIPO_DO_ARRASTO, k);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
            setArrasto({ de: i, sobre: null });
          },
          onDragOver: (e: DragEvent) => {
            // Só aceita a linha desta lista: um arquivo arrastado por cima não cai aqui.
            if (!arrasto) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
            // Pela função: um dragleave no mesmo instante (o Safari antigo manda sem o destino)
            // pode ter zerado o "sobre" depois desta renderização, e o traço tem que voltar.
            setArrasto((atual) => (atual && atual.sobre !== i ? { de: atual.de, sobre: i } : atual));
          },
          onDrop: (e: DragEvent) => {
            e.preventDefault();
            const de = arrasto?.de;
            setArrasto(null);
            if (de !== undefined && de !== i) aoSoltar(de, i);
          },
          onDragEnd: () => setArrasto(null),
        }
      : {};

  // O arrasto saiu do corpo da tabela (para o cabeçalho ou para fora): o traço sai da
  // última linha. Passar de uma linha para outra também dispara o dragleave, e aí o
  // destino ainda está no corpo: o traço só anda, sem piscar.
  const aoSairDoCorpo = (e: DragEvent<HTMLTableSectionElement>) => {
    const destino = e.relatedTarget;
    if (destino instanceof Node && e.currentTarget.contains(destino)) return;
    setArrasto((atual) => (atual && atual.sobre !== null ? { de: atual.de, sobre: null } : atual));
  };

  if (noCelular) {
    return (
      <ul
        ref={(el) => {
          caixa.current = el;
        }}
        className={cx(s.lista, className)}
        // Sem marcador visível o VoiceOver do Safari deixa de anunciar a lista.
        role="list"
        aria-label={rotulo}
        data-via-mask={mascarar ? "" : undefined}
        data-testid={testId}
      >
        {linhas.map((linha, i) => {
          const k = chave(linha);
          const corpo = (
            <>
              <span className={s.itemTextos}>
                <span className={s.itemTitulo}>{celular.titulo(linha)}</span>
                {celular.detalhe ? <span className={s.itemDetalhe}>{celular.detalhe(linha)}</span> : null}
              </span>
              {celular.lado ? <span className={s.itemLado}>{celular.lado(linha)}</span> : null}
            </>
          );
          return (
            <li
              key={k}
              {...atributosDaLinha?.(linha)}
              data-chave={k}
              data-apagada={sim(apagada?.(linha))}
              className={cx(s.item, k === destaque && s.linhaDestaque)}
              style={ordem(i)}
            >
              {celular.inicio ? <span className={s.itemInicio}>{celular.inicio(linha)}</span> : null}
              {aoAbrir ? (
                <button type="button" className={s.itemAbrir} onClick={() => aoAbrir(linha)}>
                  {corpo}
                </button>
              ) : (
                <span className={s.itemCorpo}>{corpo}</span>
              )}
              {acoes ? <span className={s.itemAcoes}>{acoes(linha)}</span> : null}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div
      ref={(el) => {
        caixa.current = el;
      }}
      className={cx(s.rolagem, className)}
      data-testid={testId}
    >
      <table className={s.tabela} aria-label={rotulo}>
        <thead>
          <tr>
            {colunas.map((c) => (
              <th
                key={c.id}
                scope="col"
                data-coluna={c.id}
                data-numero={sim(c.numero)}
                data-principal={sim(c.principal)}
                data-esconder={c.esconderAbaixoDe}
              >
                {c.tituloOculto ? <span className="sr-only">{c.titulo}</span> : c.titulo}
              </th>
            ))}
            {acoes ? (
              <th scope="col" data-acoes="">
                <span className="sr-only">Ações</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody data-via-mask={mascarar ? "" : undefined} onDragLeave={aoSoltar ? aoSairDoCorpo : undefined}>
          {linhas.map((linha, i) => {
            const k = chave(linha);
            return (
              <tr
                key={k}
                {...atributosDaLinha?.(linha)}
                {...eventosDeArrastar(i, k)}
                data-chave={k}
                data-apagada={sim(apagada?.(linha))}
                data-arrastando={sim(arrasto?.de === i)}
                data-alvo={alvo(i)}
                className={cx(s.linha, aoAbrir && s.clicavel, k === destaque && s.linhaDestaque)}
                style={ordem(i)}
                onClick={aoAbrir ? () => abrirSemSelecao(linha) : undefined}
              >
                {colunas.map((c) => (
                  <td
                    key={c.id}
                    data-coluna={c.id}
                    data-numero={sim(c.numero)}
                    data-principal={sim(c.principal)}
                    data-esconder={c.esconderAbaixoDe}
                    onClick={c.interativa ? parar : undefined}
                  >
                    {c.principal && aoAbrir ? (
                      <button
                        type="button"
                        className={s.abrir}
                        onClick={(e) => {
                          e.stopPropagation();
                          aoAbrir(linha);
                        }}
                      >
                        {c.celula(linha)}
                      </button>
                    ) : (
                      c.celula(linha)
                    )}
                  </td>
                ))}
                {acoes ? (
                  <td data-acoes="" onClick={parar}>
                    {acoes(linha)}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
