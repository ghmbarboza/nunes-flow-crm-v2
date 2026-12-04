import { useState } from "react";
import { ChevronLeft } from "lucide-react";
import { Marca } from "@/components/Marca";
import { Botao, cx, type Classes } from "@/components/via";
import { PASSOS_DO_ONBOARDING, type Fase } from "@/components/setup/fase";
import { useImportacaoEmSegundoPlano } from "@/hooks/useImportacaoEmSegundoPlano";
import { textoDaBarra } from "@/lib/importacaoResumo";
import type { EstadoDaImportacao } from "@/lib/importacaoTipos";
import estilos from "./BarraEtapas.module.css";

const s = estilos as Classes<
  | "barra"
  | "marca"
  | "passos"
  | "lista"
  | "passo"
  | "num"
  | "n"
  | "check"
  | "rotulo"
  | "contador"
  | "acao"
  | "voltar"
  | "sr"
  | "importacao"
>;

/** A trilha da barra: os passos de `fase.ts` (cada um é uma fase, que vai no `data-passo`). */
const TRILHA: readonly { id: Fase; rotulo: string }[] = PASSOS_DO_ONBOARDING.map((p) => ({ id: p.fase, rotulo: p.rotulo }));

/**
 * A situação de cada passo na barra. `parou`: a fase mais adiante desta visita
 * (onde a pessoa estava), quando ela está revendo um passo de trás.
 */
export type SituacaoDoPasso = "feito" | "atual" | "parou" | "futuro";

/**
 * Contrato: `indice` é o passo da tela (-1 enquanto o progresso carrega: tudo
 * futuro); `ate` é o mais adiante já alcançado (>= indice). i === indice dá
 * atual; i < ate dá feito; i === ate > indice dá parou; o resto, futuro.
 */
export function situacaoDoPasso(i: number, indice: number, ate: number): SituacaoDoPasso {
  if (indice < 0) return "futuro";
  if (i === indice) return "atual";
  // A revisão nunca fica adiante de onde a pessoa estava: um `ate` atrás vale como o atual.
  const limite = Math.max(ate, indice);
  if (i < limite) return "feito";
  // Aqui i !== indice: o limite só é "parou" quando está adiante do atual.
  if (i === limite) return "parou";
  return "futuro";
}

/** Aceitam clique os passos feitos e o passo onde a pessoa parou: os de depois usam as respostas de antes. */
export function passoClicavel(situacao: SituacaoDoPasso): boolean {
  return situacao === "feito" || situacao === "parou";
}

/** O que o leitor de tela ouve depois do nome do passo. */
const SUFIXO: Record<SituacaoDoPasso, string> = {
  feito: " (feito)",
  atual: " (atual)",
  parou: " (onde você parou)",
  futuro: "",
};

/** Os momentos que o leitor de tela ouve: o começo, a metade e o fim. */
type Marco = "comeco" | "metade" | "fim" | null;

function marcoDoAndamento(e: EstadoDaImportacao, viuRodar: boolean): Marco {
  if (e.fase === "rodando") return e.total !== null && e.total > 0 && e.feitas * 2 >= e.total ? "metade" : "comeco";
  if ((e.fase === "concluida" || e.fase === "falhou") && viuRodar) return "fim";
  return null;
}

export interface PropsBarraEtapas {
  /** A fase atual; null enquanto o progresso carrega (nenhum passo atual). */
  fase: Fase | null;
  /** O preparo puxou o fio: a barra sobe e sai de cena. */
  recolhida?: boolean;
  /** "Continuar depois": libera o app nesta aba e vai para o painel. */
  onDepois: () => void;
  /** "Voltar": a fase anterior da trilha. Sem ela (passo 1 e preparo), o botão não aparece. */
  onVoltar?: () => void;
  /**
   * A fase mais adiante a que a pessoa chegou (onde ela estava antes do "Voltar"). Os passos
   * antes dela continuam feitos enquanto ela revê um passo de trás, e ela fica como "parou".
   */
  alcancada?: Fase | null;
  /**
   * O clique num passo feito ou no passo onde a pessoa parou (passoClicavel).
   * Sem ela, nenhum passo vira botão.
   */
  onIrPara?: (fase: Fase) => void;
}

/**
 * A barra de etapas do onboarding, presa no topo: a marca, os sete passos
 * ("Passo N de 7"), "Voltar" (do passo 2 ao 6) e "Continuar depois". O id
 * `setup-barra` e o `data-recolhe` são lidos pelo kit (`scroll-padding-top` e a
 * área livre do voo do símbolo).
 *
 * Com uma importação nesta aba, o andamento dela aparece numa linha embaixo
 * (a barra cresce, e `--via-barra-etapas` cresce junto).
 */
export function BarraEtapas({ fase, recolhida = false, onDepois, onVoltar, alcancada = null, onIrPara }: PropsBarraEtapas) {
  const indice = fase ? TRILHA.findIndex((p) => p.id === fase) : -1;
  // Até onde os passos estão feitos: antes da fase da tela ou da mais adiante já alcançada.
  const ate = Math.max(indice, alcancada ? TRILHA.findIndex((p) => p.id === alcancada) : -1);
  const total = TRILHA.length;
  const { estado } = useImportacaoEmSegundoPlano();

  // O fim ("chegaram" ou "parou") só vale para a importação que a barra viu
  // rodar: a de antes (de Configurações, ou de outra visita) fica de fora.
  const [viuRodar, setViuRodar] = useState(estado.fase === "rodando");
  if (estado.fase === "rodando" && !viuRodar) setViuRodar(true);
  const andamento = estado.fase === "rodando" || viuRodar ? textoDaBarra(estado) : null;

  // O texto visível muda a cada lote; o leitor de tela ouve só os marcos,
  // para não interromper a conversa (que também fala) a cada 50 linhas.
  const marco = marcoDoAndamento(estado, viuRodar);
  const [anuncio, setAnuncio] = useState<{ marco: Marco; texto: string }>({ marco, texto: marco ? (andamento ?? "") : "" });
  if (anuncio.marco !== marco) setAnuncio({ marco, texto: marco ? (andamento ?? "") : "" });

  return (
    <header
      id="setup-barra"
      className={s.barra}
      data-testid="setup-barra"
      data-recolhe={recolhida || undefined}
      data-importando={andamento ? "" : undefined}
      aria-hidden={recolhida || undefined}
      {...(recolhida ? { inert: "" } : {})}
    >
      <div className={s.marca}>
        <Marca testId="setup-marca" className="h-6 w-auto sm:h-7" />
      </div>
      <nav className={s.passos} aria-label="Etapas do onboarding">
        <ol className={s.lista}>
          {TRILHA.map((passo, i) => {
            const n = i + 1;
            const situacao = situacaoDoPasso(i, indice, ate);
            const texto = `Passo ${n} de ${total}, ${passo.rotulo}${SUFIXO[situacao]}`;
            const conteudo = (
              <>
                <span className={s.sr}>{texto}</span>
                <span className={s.num} aria-hidden="true">
                  <span className={s.n}>{n}</span>
                  <svg className={s.check} viewBox="0 0 24 24">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                <span className={s.rotulo} aria-hidden="true" data-texto={passo.rotulo}>
                  {passo.rotulo}
                </span>
              </>
            );
            return (
              <li key={passo.id} aria-current={situacao === "atual" ? "step" : undefined}>
                {onIrPara && passoClicavel(situacao) ? (
                  <button
                    type="button"
                    className={s.passo}
                    data-estado={situacao}
                    data-passo={passo.id}
                    onClick={() => onIrPara(passo.id)}
                  >
                    {conteudo}
                  </button>
                ) : (
                  <span className={s.passo} data-estado={situacao} data-passo={passo.id}>
                    {conteudo}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <p className={cx(s.contador)} aria-hidden="true" data-testid="setup-barra-contador">
          {indice >= 0 ? `Passo ${indice + 1} de ${total}` : `${total} passos`}
        </p>
      </nav>
      <div className={s.acao}>
        {onVoltar ? (
          <Botao
            variante="discreto"
            icone={<ChevronLeft size={18} strokeWidth={2} />}
            onClick={onVoltar}
            data-testid="setup-voltar"
            // No celular, só a seta: o nome fica para o leitor de tela, e a marca cabe na linha.
            className={s.voltar}
          >
            Voltar
          </Botao>
        ) : null}
        <Botao variante="discreto" onClick={onDepois} data-testid="setup-depois">
          Continuar depois
        </Botao>
      </div>
      {andamento && (
        <p className={s.importacao} data-testid="setup-barra-importacao">
          {andamento}
        </p>
      )}
      {/* Fica montada mesmo vazia: o leitor de tela só anuncia mudança numa região que já existia. */}
      <p className={s.sr} role="status">
        {anuncio.texto}
      </p>
    </header>
  );
}
