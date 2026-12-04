import { Aviso } from "@/components/via/Aviso";
import { Botao } from "@/components/via/Botao";
import { ALVOS } from "@/lib/assistente/roteiro";
import type { PropostaAssistente } from "@/lib/assistente/propostas";

/**
 * "Aplicar" e "Descartar" logo abaixo do campo do prompt, só durante o show
 * do cursor (docs/spec-assistente-cursor.md, "Contratos"). Quem grava é a RPC
 * da Fase 1 (aplicar_proposta_assistente, pelo useAplicarProposta).
 *
 * Dono: construtor (c), na integração do AISettings.
 *
 * Contrato do comportamento (a construir):
 * - o "Aplicar" leva data-assistente-alvo = ALVOS.aplicarNoCampo (o cursor
 *   para nele); o "Descartar" não leva: o cursor nunca descarta;
 * - não leva o atributo de camada (ATRIBUTO_DA_CAMADA): fica na página, e na
 *   fase "noAplicar" o clique nele não pausa nada;
 * - `editada`: o texto do campo é diferente do conteudo da proposta (as duas
 *   com "\n"); o botão diz "Aplicar o texto editado" e quem monta manda o
 *   valor do campo em `_prompt`;
 * - quem monta passa o resultado da RPC a ControleDoShow.registrarDecisao;
 * - `ocupado` desliga os dois botões e mostra o carregando no que foi clicado;
 * - `aviso`: o texto da recusa (TEXTO_DO_MOTIVO), quando houver;
 * - `travado`: o cursor ainda está indo até o Aplicar (fase diferente de
 *   "noAplicar"): os dois botões ficam desligados, mas na tela, para o
 *   executor achar o alvo;
 * - texto navy, ciano só como detalhe; data-testid "aplicar-no-campo",
 *   "aplicar-no-campo-aplicar" e "aplicar-no-campo-descartar".
 */
export interface PropsAplicarNoCampo {
  proposta: PropostaAssistente;
  /** A pessoa mexeu no texto depois que o cursor digitou. */
  editada: boolean;
  aplicar: () => void;
  descartar: () => void;
  /** Qual botão está esperando a RPC, ou null. */
  ocupado: "aplicar" | "descartar" | null;
  aviso?: string | null;
  /** O cursor ainda não parou no Aplicar: os botões ficam na tela, desligados. */
  travado?: boolean;
}

export function AplicarNoCampo({ proposta, editada, aplicar, descartar, ocupado, aviso, travado = false }: PropsAplicarNoCampo) {
  return (
    <div className="space-y-2" data-testid="aplicar-no-campo" data-proposta={proposta.id}>
      {aviso ? <Aviso tom="atencao" compacto>{aviso}</Aviso> : null}
      <div className="flex flex-wrap items-center gap-2">
        {/* O cursor para aqui; quem clica é a pessoa (ou o cursor, depois do "pode"). */}
        <Botao
          tamanho="compacto" carregando={ocupado === "aplicar"} disabled={travado || ocupado === "descartar"} onClick={aplicar}
          data-assistente-alvo={ALVOS.aplicarNoCampo} data-testid="aplicar-no-campo-aplicar"
        >
          {editada ? "Aplicar o texto editado" : "Aplicar"}
        </Botao>
        {/* Sem o atributo de alvo: o cursor nunca descarta. */}
        <Botao
          tamanho="compacto" variante="discreto" carregando={ocupado === "descartar"} disabled={travado || ocupado === "aplicar"}
          onClick={descartar} data-testid="aplicar-no-campo-descartar"
        >
          Descartar
        </Botao>
        <span className="text-xs" style={{ color: "var(--via-tinta)" }}>Nada muda na IA até você aplicar.</span>
      </div>
    </div>
  );
}
