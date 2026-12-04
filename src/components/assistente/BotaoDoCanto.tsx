import { forwardRef, useEffect, useRef, useState, type MutableRefObject } from "react";
import { useEscondidoAoRolar } from "./useEscondidoAoRolar";
import { useLocation } from "react-router-dom";
// Direto do arquivo, não do índice da conversa: o índice traria a folha da conversa para o pacote principal.
import { AvatarAssistente } from "@/components/conversa/AvatarAssistente";
import s from "./Assistente.module.css";

/** O id do botão. O CSS também lê: o guia em vídeo sobe quando ele está na tela (`data-acima-do-canto`). */
export const ID_CANTO = "canto-assistente";
export const ANUNCIO_NOVIDADE = "A assistente está no canto inferior direito. Clique nela para conversar.";
export const NOME_DO_CANTO = "Fale com a assistente";

interface Props {
  /** Falso nas rotas sem plataforma, com o tour na tela ou com o painel aberto. */
  mostrar: boolean;
  /** Ponto ciano: o tour acabou e a pessoa ainda não abriu o painel. */
  novidade: boolean;
  /**
   * O número do Seu dia (rotuloDoNumero: "1" a "9" ou "9+"): toma o lugar do ponto de
   * novidade e entra no nome do botão. Sem número, o ponto vale como antes.
   */
  numero?: string | null;
  onAbrir: () => void;
}

/** O nome do botão: com número, quantas coisas esperam a pessoa (o número em si é decoração). */
function nomeDoBotao(numero: string | null | undefined): string {
  if (!numero) return NOME_DO_CANTO;
  const coisas = numero === "9+" ? "Mais de 9 coisas" : numero === "1" ? "1 coisa" : `${numero} coisas`;
  return `${NOME_DO_CANTO}. ${coisas} esperando você.`;
}

/**
 * O número no rosto. Entra com a mola só na primeira vez: o botão sai da tela sempre que o
 * painel abre, o tour roda ou o símbolo voa, e na volta o número já estava lá.
 */
function NumeroDoCanto({ numero, jaEntrou }: { numero: string; jaEntrou: MutableRefObject<boolean> }) {
  // Decidido na montagem: um redesenho no meio da entrada (o número mudou) não corta a mola.
  const [entra] = useState(() => !jaEntrou.current);
  useEffect(() => {
    jaEntrou.current = true;
  }, [jaEntrou]);
  return (
    <span className={s.cantoNumero} data-entra={entra ? "" : undefined} aria-hidden="true" data-testid="canto-numero">
      {numero}
    </span>
  );
}

/**
 * O botão do canto: o rosto da assistente (52 px), o mesmo do onboarding, no canto
 * inferior direito. Quem a conheceu pelo rosto a reconhece aqui. No hover e no foco
 * a sombra cresce; ao apertar, ela baixa, sem mudar de tamanho. Sem animação de
 * entrada: ele sempre substitui o guia do tour (o mesmo rosto) ou o painel no mesmo
 * ponto, e a troca não pisca.
 */
export const BotaoDoCanto = forwardRef<HTMLButtonElement, Props>(function BotaoDoCanto({ mostrar, novidade, numero, onAbrir }, ref) {
  const { pathname } = useLocation();
  const escondido = useEscondidoAoRolar(pathname);
  const [anuncio, setAnuncio] = useState("");
  // Fica com o componente, que continua montado quando o botão sai da tela.
  const numeroJaEntrou = useRef(false);

  // O anúncio entra depois que a região já existe na página: texto presente na montagem
  // não é lido pelos leitores de tela. Com o número no lugar do ponto, o anúncio continua.
  useEffect(() => {
    if (!(mostrar && novidade)) {
      setAnuncio("");
      return;
    }
    const t = window.setTimeout(() => setAnuncio(ANUNCIO_NOVIDADE), 600);
    return () => window.clearTimeout(t);
  }, [mostrar, novidade]);

  return (
    <>
      <span className={s.sr} role="status" aria-live="polite">
        {anuncio}
      </span>
      {mostrar ? (
        <button
          ref={ref}
          type="button"
          id={ID_CANTO}
          className={s.canto}
          data-identidade="via"
          data-canto=""
          data-testid="assistente-abrir"
          data-escondido={escondido ? "" : undefined}
          data-novidade={novidade ? "" : undefined}
          aria-label={nomeDoBotao(numero)}
          aria-haspopup="dialog"
          onClick={onAbrir}
        >
          <AvatarAssistente tamanho={52} testId="canto-rosto" />
          {numero ? (
            <NumeroDoCanto numero={numero} jaEntrou={numeroJaEntrou} />
          ) : novidade ? (
            <span className={s.cantoPonto} aria-hidden="true" data-testid="canto-novidade" />
          ) : null}
        </button>
      ) : null}
    </>
  );
});
