import type { SetupStepKey } from "@/hooks/useSetup";
import type { Opcao } from "./interpretar";
import type { ContextoConversa } from "./roteiro";
import type { Servicos } from "./servicos";

/**
 * O que um roteiro de ação (acoes/) pode fazer na conversa.
 *
 * Um roteiro só fala, mostra e pergunta, e espera a resposta digitada. Nada
 * que ele mostre é clicável: a pessoa responde escrevendo, sempre no mesmo
 * campo. Os serviços (gerar prompt, aplicar funil, conectar canal…) chegam
 * injetados, para o roteiro ser testável com um diálogo de mentira.
 */

/**
 * Conteúdo além de texto num balão da plataforma. Só o que a pessoa precisa
 * VER para conectar o canal: o QR Code e os valores para copiar. O resto da
 * conversa é texto puro: nada de ícone, pílula ou cartão.
 */
export type ConteudoRico =
  /** Algo para a pessoa copiar (endereço de webhook, token). Um toque seleciona tudo. */
  | { tipo: "codigo"; rotulo: string; valor: string }
  | { tipo: "qr"; imagem: string; estado: "aguardando" | "conectado" | "expirado"; detalhe?: string }
  /** Trabalho em andamento ("Escrevendo o perfil…"): um balão comum, com a plataforma "pensando" embaixo. */
  | { tipo: "andamento"; texto: string }
  /** Só quando o navegador bloqueia a janela de autorização: o link para abrir. */
  | { tipo: "link"; url: string; rotulo: string };

export interface OpcoesDaPergunta {
  /**
   * Com opções, a resposta é interpretada; sem, é texto livre. As opções
   * nunca aparecem como lista: a pergunta já traz as alternativas na frase.
   */
  opcoes?: Opcao[];
  /**
   * Quem lê a resposta como uma das `opcoes`, quando a pergunta tem regra
   * própria. Padrão: `interpretarEscolha`. Null é "não entendi".
   */
  interpretar?: (texto: string, opcoes: Opcao[]) => Opcao | null;
  /** Como perguntar de novo quando a resposta não foi entendida ("É sim ou não?"). */
  reformular?: string;
  /** Placeholder do campo. */
  exemplo?: string;
  multilinha?: boolean;
  /** Padrão: true. Falso deixa responder em branco (Enter); `pular` é o que aparece no balão. */
  obrigatorio?: boolean;
  pular?: string;
  /** Chave ou senha: campo mascarado e balão com •••. */
  secreto?: boolean;
  max?: number;
  testid?: string;
  valorInicial?: string;
  /** Cancela a espera (ex.: o QR pareou enquanto a pessoa ainda não respondeu). */
  sinal?: AbortSignal;
}

export interface Resposta {
  /** O que a pessoa escreveu (vazio quando pulou ou foi cancelada). */
  texto: string;
  /** Valor da opção reconhecida, nas perguntas com opções. */
  opcao?: string;
  vazio: boolean;
  cancelada?: boolean;
}

export interface ResultadoAcao {
  /** O que a plataforma conta ao terminar ("Funil criado com 6 etapas."). */
  resumo?: string;
  /** A parte ficou para depois: a etapa é marcada como pulada, não concluída. */
  pulou?: boolean;
  /** Outras etapas que esta ação também fechou (a do negócio fecha "voce" e "publico"). */
  etapasTambem?: SetupStepKey[];
  /**
   * Roda DEPOIS de a etapa ser registrada e o resumo dito. Para o que tira a
   * pessoa da tela (a autorização do Google): a etapa precisa estar salva
   * antes de o navegador ir embora.
   */
  aoTerminar?: () => Promise<void>;
}

export interface Dialogo {
  ctx: ContextoConversa;
  /** Um ou mais balões da plataforma, com a pausa de "digitando". */
  falar(texto: string | string[]): Promise<void>;
  /** Um balão com conteúdo rico. Devolve o id, para `atualizar` depois (QR que renova, andamento que termina). */
  mostrar(conteudo: ConteudoRico): Promise<string>;
  /** Troca o conteúdo de um balão (null remove). */
  atualizar(id: string, conteudo: ConteudoRico | null): void;
  /** Pergunta e espera a resposta digitada. Com opções, insiste até entender uma. */
  perguntar(pergunta: string | string[], opcoes?: OpcoesDaPergunta): Promise<Resposta>;
  esperar(ms: number): Promise<void>;
  /** A tela fechou: parar sem efeitos colaterais. */
  encerrado(): boolean;
  servicos: Servicos;
}

export type RoteiroDeAcao = (d: Dialogo) => Promise<ResultadoAcao>;
