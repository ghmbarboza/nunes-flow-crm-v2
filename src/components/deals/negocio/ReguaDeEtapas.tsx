import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { Check } from "lucide-react";
import { Esqueleto, type Classes } from "@/components/via";
import type { PipelineStage } from "@/hooks/useDeals";
import estilos from "./ReguaDeEtapas.module.css";

const s = estilos as Classes<
  "regua" | "linha" | "onde" | "quanto" | "lista" | "passo" | "etapa" | "nome" | "check" | "ossoDoNome" | "falha"
>;

/** Como está a leitura das etapas do funil (`useResumoDoNegocio`). */
export type EstadoDasEtapas = "carregando" | "pronto" | "falhou";

export interface PropsReguaDeEtapas {
  /** As etapas do funil do negócio, em ordem. */
  etapas: readonly PipelineStage[];
  /** A etapa do negócio; null quando ele não está em etapa nenhuma. */
  etapaAtualId: string | null;
  /**
   * O nome da etapa guardado no negócio (`deal.stage?.name`): vale enquanto as etapas
   * carregam ou se a leitura delas falhar, para a régua não dizer "Sem etapa" sem ser.
   */
  etapaAtualNome: string | null;
  /** Carregando: esqueleto no lugar da lista. Falhou: uma linha dizendo isso. */
  estadoDasEtapas: EstadoDasEtapas;
  /** O nome do funil, só quando a organização tem mais de um (`data-testid="deal-funil-nome"`). */
  funilNome: string | null;
  /** null: sem número (o registro de etapa está desligado). */
  diasNaEtapa: number | null;
  /** Negócio fechado: as etapas são só texto, sem botão (nada de "Mover para" desativado). */
  somenteLeitura: boolean;
  /** Mudança de etapa a caminho: os botões ficam desativados (o duplo clique não move duas vezes). */
  travada: boolean;
  /** Clicou noutra etapa: o NegocioCompleto confere os campos obrigatórios e move. */
  aoEscolher: (etapaId: string) => void;
}

/** "Funil Vendas"; o nome que já começa com "Funil" não repete a palavra. */
function rotuloDoFunil(nome: string): string {
  return /^funil\b/i.test(nome.trim()) ? nome.trim() : `Funil ${nome.trim()}`;
}

function textoDosDias(dias: number): string {
  if (dias <= 0) return "entrou hoje";
  return dias === 1 ? "1 dia na etapa" : `${dias} dias na etapa`;
}

/**
 * Rola a própria lista (e não a janela) até a etapa atual ficar à vista, centrada quando
 * cabe. `scrollIntoView` rolaria também quem está por fora, como a janela do funil.
 */
function rolarAteAtual(lista: HTMLOListElement) {
  const sobra = lista.scrollWidth - lista.clientWidth;
  if (sobra <= 0) return;
  const atual = lista.querySelector<HTMLElement>('[aria-current="step"]')?.closest("li");
  if (!atual) return;
  const alvo = atual.offsetLeft - (lista.clientWidth - atual.offsetWidth) / 2;
  lista.scrollLeft = Math.max(0, Math.min(sobra, Math.round(alvo)));
}

/** A régua das etapas: onde o negócio está, quantas faltam e há quanto tempo está ali. */
export function ReguaDeEtapas({
  etapas,
  etapaAtualId,
  etapaAtualNome,
  estadoDasEtapas,
  funilNome,
  diasNaEtapa,
  somenteLeitura,
  travada,
  aoEscolher,
}: PropsReguaDeEtapas) {
  const listaRef = useRef<HTMLOListElement>(null);
  // A etapa escolhida dentro da lista: quando a mudança terminar, o foco volta para a régua.
  const escolhida = useRef<string | null>(null);
  const comLista = estadoDasEtapas === "pronto" && etapas.length > 0;
  const indiceAtual = comLista && etapaAtualId ? etapas.findIndex((e) => e.id === etapaAtualId) : -1;
  const atual = indiceAtual >= 0 ? etapas[indiceAtual] : null;
  const nomeDaAtual = atual?.name ?? (etapaAtualId ? etapaAtualNome?.trim() || null : null);

  // Ao montar e quando a etapa muda: no estreito, a atual aparece sem a pessoa rolar.
  useLayoutEffect(() => {
    if (listaRef.current) rolarAteAtual(listaRef.current);
  }, [etapaAtualId, etapas.length, comLista]);

  // O botão escolhido fica desativado e depois vira a atual (um span): o foco cairia no
  // body. Quem move pelo teclado continua na régua, na etapa atual.
  useEffect(() => {
    const lista = listaRef.current;
    if (travada || !escolhida.current || !lista) return;
    const ativo = document.activeElement;
    if (ativo && ativo !== document.body && !lista.contains(ativo)) return;
    lista.querySelector<HTMLElement>('[aria-current="step"]')?.focus();
    // Chegou na escolhida: acabou. Antes disso (a trava soltou e o negócio ainda relê),
    // a escolha segue de pé para o foco acompanhar a etapa nova.
    if (etapaAtualId === escolhida.current) escolhida.current = null;
  }, [etapaAtualId, travada]);

  return (
    <div className={s.regua}>
      <div className={s.linha}>
        <p className={s.onde}>
          {funilNome ? (
            <>
              <span data-testid="deal-funil-nome">{rotuloDoFunil(funilNome)}</span>
              <span aria-hidden="true"> · </span>
            </>
          ) : null}
          {nomeDaAtual ? (
            <span>{nomeDaAtual}</span>
          ) : estadoDasEtapas === "carregando" && etapaAtualId ? (
            <Esqueleto largura={96} className={s.ossoDoNome} />
          ) : (
            <span>Sem etapa</span>
          )}
        </p>
        {atual ? (
          <p className={s.quanto}>
            Etapa {indiceAtual + 1} de {etapas.length}
            {diasNaEtapa !== null ? ` · ${textoDosDias(diasNaEtapa)}` : null}
          </p>
        ) : null}
      </div>

      {estadoDasEtapas === "carregando" ? (
        <Esqueleto forma="bloco" altura="var(--via-controle-compacto)" rotulo="Carregando as etapas" />
      ) : estadoDasEtapas === "falhou" ? (
        <p className={s.falha}>Não deu para carregar as etapas agora.</p>
      ) : comLista ? (
        <ol
          ref={listaRef}
          className={s.lista}
          data-testid="deal-regua"
          aria-label="Etapas do funil"
          style={{ "--etapas": etapas.length } as CSSProperties}
          onBlur={(evento) => {
            // O foco foi para fora da régua (e não para o body): a escolha já não é dela.
            const destino = evento.relatedTarget as Node | null;
            if (destino && !evento.currentTarget.contains(destino)) escolhida.current = null;
          }}
        >
          {etapas.map((e, i) => {
            const posicao = indiceAtual < 0 || i > indiceAtual ? "depois" : i < indiceAtual ? "antes" : "atual";
            const conteudo = (
              <>
                {posicao === "antes" ? <Check className={s.check} size={14} strokeWidth={1.5} aria-hidden="true" /> : null}
                <span className={s.nome}>{e.name}</span>
              </>
            );
            return (
              <li key={e.id} className={s.passo}>
                {posicao === "atual" || somenteLeitura ? (
                  <span
                    className={s.etapa}
                    data-posicao={posicao}
                    aria-current={posicao === "atual" ? "step" : undefined}
                    // Focável só pelo código: recebe o foco depois de uma mudança pelo teclado.
                    tabIndex={posicao === "atual" ? -1 : undefined}
                    title={e.name}
                    data-testid="deal-etapa"
                    data-etapa-id={e.id}
                  >
                    {conteudo}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={s.etapa}
                    data-posicao={posicao}
                    disabled={travada}
                    aria-label={`Mover para ${e.name}`}
                    title={e.name}
                    onClick={() => {
                      if (travada) return;
                      escolhida.current = e.id;
                      aoEscolher(e.id);
                    }}
                    data-testid="deal-etapa"
                    data-etapa-id={e.id}
                  >
                    {conteudo}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}
