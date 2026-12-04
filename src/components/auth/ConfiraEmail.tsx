import { useEffect, useRef, useState, type ReactNode } from "react";

import { Aviso, Botao } from "@/components/via";
import { ESPERA_REENVIO_S } from "@/lib/confirmacaoEmail";

import { CartaoConta, classesConta as s } from "./CartaoConta";
import { reenviarConfirmacao, type Reenvio } from "./confirmacao";

/** O cartão "Confira seu e-mail", no Criar conta e no Entrar. */
export interface PropsConfiraEmail {
  /** O e-mail que precisa ser confirmado. */
  email: string;
  /** Criar conta (o link acabou de sair) ou Entrar (o e-mail ainda não foi confirmado). */
  origem: "criar" | "entrar";
  /**
   * A cópia também exige a aprovação de um admin: o cartão diz os dois passos. Só vem quando o
   * Criar conta sabe a aprovação; sem saber, a linha não aparece.
   */
  precisaAprovacao?: boolean;
  /** O envio que abriu o cartão. No Criar conta, `{ ok: true }`. */
  envio: Reenvio;
  /** "Ir para Entrar" (Criar conta) ou "Voltar para Entrar" (Entrar). */
  aoVoltar: () => void;
}

export const TEXTO_DOIS_PASSOS = "Confirme o e-mail. Depois, um administrador libera a sua entrada.";

/** Quantos segundos o envio deixa de espera: o link saiu (60), o Auth pediu espera (os dele) ou deu erro (nenhum). */
function esperaDoEnvio(envio: Reenvio): number {
  if (envio.ok) return ESPERA_REENVIO_S;
  return "segundos" in envio ? envio.segundos : 0;
}

/** O texto de abertura e o que o leitor de tela ouve ao abrir o cartão. */
function abertura(email: string, origem: PropsConfiraEmail["origem"], envio: Reenvio): { texto: ReactNode; anuncio: string } {
  const e = <b>{email}</b>;
  if (origem === "criar") {
    return {
      texto: <>Enviamos um link de confirmação para {e}. Abra o link e depois entre na sua conta.</>,
      anuncio: "Conta criada. Confira seu e-mail para confirmar.",
    };
  }
  if (envio.ok) {
    return {
      texto: <>Enviamos um novo link de confirmação para {e}. Abra o link e depois entre.</>,
      anuncio: `Confira seu e-mail. Enviamos um novo link de confirmação para ${email}.`,
    };
  }
  if ("segundos" in envio) {
    return {
      texto: <>Enviamos um link de confirmação para {e} há pouco. Abra o link e depois entre.</>,
      anuncio: `Confira seu e-mail. Enviamos um link de confirmação para ${email} há pouco.`,
    };
  }
  return {
    texto: <>Falta confirmar o e-mail {e}. Abra o link que enviamos para ele e depois entre.</>,
    anuncio: `Confira seu e-mail. Falta confirmar o e-mail ${email}.`,
  };
}

/**
 * "Confira seu e-mail": a conta existe e só entra depois do link. Tem a volta para o Entrar e o
 * "Reenviar o link", que espera 60 segundos entre um envio e outro (o limite do Auth).
 */
export function ConfiraEmail({ email, origem, precisaAprovacao = false, envio, aoVoltar }: PropsConfiraEmail) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const montado = useRef(true);
  const enviandoRef = useRef(false);
  const inicio = abertura(email, origem, envio);

  const [agora, setAgora] = useState(() => Date.now());
  const [liberaEm, setLiberaEm] = useState(() => Date.now() + esperaDoEnvio(envio) * 1000);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ tom: "sucesso" | "erro"; texto: ReactNode } | null>(() =>
    !envio.ok && "erro" in envio ? { tom: "erro", texto: envio.erro } : null,
  );
  // A região de anúncio nasce vazia e recebe o texto logo depois de montar: muitos leitores de tela
  // não leem uma região que já nasce preenchida.
  const [anuncio, setAnuncio] = useState("");

  const restante = Math.max(0, Math.ceil((liberaEm - agora) / 1000));
  const esperando = restante > 0;

  useEffect(() => {
    montado.current = true;
    // Ao abrir, o foco vai para o título: quem usa teclado ou leitor de tela começa por ele.
    titulo.current?.focus({ preventScroll: true });
    // O texto de abertura entra na região já montada, para ser anunciado.
    const id = window.setTimeout(() => {
      if (montado.current) setAnuncio(inicio.anuncio);
    }, 0);
    return () => {
      montado.current = false;
      window.clearTimeout(id);
    };
    // Só ao abrir: o texto de abertura não muda depois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A contagem do "Reenviar em N s": um tique por segundo enquanto espera, e nenhum depois.
  useEffect(() => {
    if (!esperando) return;
    const id = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [esperando]);

  const reenviar = async () => {
    // Dois toques seguidos fazem um envio só.
    if (enviandoRef.current || esperando) return;
    enviandoRef.current = true;
    setEnviando(true);
    setAviso(null);
    const r = await reenviarConfirmacao(email);
    enviandoRef.current = false;
    // Defesa: o cartão que fechou no meio do envio não mexe mais no estado.
    if (!montado.current) return;
    setEnviando(false);
    const t = Date.now();
    setAgora(t);
    if (r.ok) {
      setLiberaEm(t + ESPERA_REENVIO_S * 1000);
      setAviso({ tom: "sucesso", texto: <>Enviamos outro link para <b>{email}</b>.</> });
      setAnuncio(`Enviamos outro link para ${email}.`);
      return;
    }
    if ("segundos" in r) {
      setLiberaEm(t + r.segundos * 1000);
      setAnuncio(`Um link saiu há pouco. Dá para pedir outro em ${r.segundos} segundos.`);
      return;
    }
    // O aviso de erro já se anuncia sozinho (role="alert").
    if ("erro" in r) setAviso({ tom: "erro", texto: r.erro });
  };

  const rotuloReenviar = enviando ? "Enviando o link" : esperando ? `Reenviar em ${restante} s` : "Reenviar o link";

  return (
    <CartaoConta
      idTitulo={origem === "criar" ? "criar-titulo" : "entrar-confira-titulo"}
      refTitulo={titulo}
      titulo="Confira seu e-mail"
      subtitulo={inicio.texto}
      anuncio={anuncio}
      testId="auth-confira-email"
    >
      <div className={s.acoes}>
        {precisaAprovacao ? (
          <Aviso tom="info" compacto>
            {TEXTO_DOIS_PASSOS}
          </Aviso>
        ) : null}
        {aviso ? (
          <Aviso tom={aviso.tom} compacto>
            {aviso.texto}
          </Aviso>
        ) : null}
        <Botao tamanho="grande" largo onClick={aoVoltar} data-bloco="2" data-testid="auth-ir-entrar">
          {origem === "criar" ? "Ir para Entrar" : "Voltar para Entrar"}
        </Botao>
      </div>
      <p className={s.rodape} data-bloco="3">
        Se não chegar em alguns minutos, olhe a caixa de spam.
        <br />
        {/* Enquanto espera ou envia, o botão fica `aria-disabled` (não `disabled`): o foco continua nele. */}
        <button
          type="button"
          className={s.link}
          onClick={() => void reenviar()}
          aria-disabled={enviando || esperando || undefined}
          data-testid="auth-reenviar"
        >
          {rotuloReenviar}
        </button>
      </p>
    </CartaoConta>
  );
}
