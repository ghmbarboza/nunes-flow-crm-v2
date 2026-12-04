import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from "react";
import { ArrowUp } from "lucide-react";
import { BotaoDeDitado } from "@/components/ditado/BotaoDeDitado";
import { useDitado } from "@/hooks/useDitado";
import { deveEsconder } from "@/lib/segredo";
import { ROTULO_VER_DETALHES } from "./cartoes/util";
import { ID_ENTRADA_CHAT, s } from "./estilos";

/**
 * O que o campo precisa saber da pergunta ativa. A `PerguntaAtiva` do
 * onboarding (setup/conversa/useConversa) já tem esta forma; outra conversa
 * monta a sua com os mesmos campos.
 */
export interface PerguntaDoCompositor {
  turnoId: string;
  exemplo?: string;
  multilinha?: boolean;
  obrigatorio: boolean;
  /** Chave ou senha: campo mascarado. */
  secreto?: boolean;
  /**
   * O campo fica à vista para palavras e esconde o que tem quando
   * `deveEsconder(valor, { campoDaChave })` (src/lib/segredo.ts) diz que sim:
   * `true`, quando há um segredo no meio; `"campo-da-chave"`, também quando é
   * um bloco só que não é palavra (a chave curta, a senha com símbolo). O campo
   * nunca vira `type="password"`: escondido, ele troca as letras por pontos pelo
   * CSS (`data-escondido`, `-webkit-text-security`), e assim o navegador não
   * oferece "Salvar senha?". Corretor, maiúscula automática e sugestões ficam
   * desligados (a chave não pode ser mexida nem lembrada). Só no campo de uma
   * linha: a pergunta de várias linhas (`textarea`) ignora isto.
   */
  esconderChave?: boolean | "campo-da-chave";
  /** Uma linha embaixo do campo; `detalhe` fica recolhido em "Ver detalhes". */
  ajuda?: { texto: string; detalhe?: string };
  max: number;
  testid?: string;
  valorInicial: string;
}

/**
 * A base do chat: a pílula com o campo e o botão redondo. Quem usa remonta o
 * compositor a cada pergunta (`key`), para ele nascer limpo e com o valor
 * inicial dela. Enter envia (Shift+Enter quebra linha na pergunta longa); Enter
 * com o campo vazio pula a pergunta opcional. Sem pergunta ativa, o campo fica
 * travado com o aviso de quem fala.
 */
export function Compositor({ pergunta, travadoComo, focar, onEnviar, onPular, ocupado, id = ID_ENTRADA_CHAT }: {
  pergunta: PerguntaDoCompositor | null;
  /** Placeholder sem pergunta ativa. */
  travadoComo: string;
  focar: boolean;
  onEnviar: (valor: string) => void;
  onPular?: () => void;
  ocupado: boolean;
  id?: string;
}) {
  const [valor, setValor] = useState(pergunta?.valorInicial ?? "");
  const [vendoDetalhe, setVendoDetalhe] = useState(false);
  const idDetalhe = useId();
  const idAjuda = useId();
  const idAviso = useId();
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const travado = !pergunta || ocupado;
  // Responder falando: o texto ditado entra no campo e a pessoa envia.
  const ditado = useDitado({ valor, aoMudar: setValor });
  const { parar: pararDitado } = ditado;
  // Chave não se dita: nem no campo secreto nem no da chave (também na pergunta de várias linhas).
  const podeDitar = !!pergunta && !pergunta.secreto && !pergunta.esconderChave;

  // Travou ouvindo (enviou, a conversa pensando): o ditado para.
  useEffect(() => {
    if (travado) pararDitado();
  }, [travado, pararDitado]);

  useEffect(() => {
    if (focar && pergunta) ref.current?.focus({ preventScroll: true });
    // Só ao montar (cada pergunta remonta o compositor).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A pergunta longa cresce com o texto, até o limite do CSS.
  useEffect(() => {
    const el = ref.current;
    if (!el || el.tagName !== "TEXTAREA") return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [valor]);

  const max = pergunta?.max ?? 500;
  const vazio = valor.trim().length === 0;
  const pode = !!pergunta && (!pergunta.obrigatorio || !vazio) && valor.length <= max;
  const pertoDoLimite = !!pergunta && valor.length >= max * 0.8;
  // A chave colada some da tela assim que aparece; palavras ficam à vista. A textarea não mascara: fica de fora.
  const esconder = pergunta?.esconderChave;
  const campoDaChave = !!esconder && !pergunta?.multilinha;
  const escondido = campoDaChave && deveEsconder(valor, { campoDaChave: esconder === "campo-da-chave" });
  // Só o `secreto` (o campo do erro, o onboarding) vira senha de verdade.
  const secreto = !!pergunta?.secreto;

  const enviar = () => {
    if (travado) return;
    if (vazio && onPular) { onPular(); return; }
    if (pode && !vazio) onEnviar(valor);
  };
  const aoTeclar = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      enviar();
    }
  };

  const placeholder = pergunta
    ? [pergunta.exemplo ?? "Escreva sua resposta e aperte Enter", onPular && !pergunta.exemplo?.includes("Enter") ? "Enter para pular" : undefined].filter(Boolean).join("  ·  ")
    : travadoComo;
  const comuns = {
    id,
    className: s.entrada,
    value: valor,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValor(e.target.value),
    onKeyDown: aoTeclar,
    placeholder,
    maxLength: max + 50,
    disabled: travado,
    "data-testid": pergunta ? (pergunta.testid ?? `campo-${pergunta.turnoId}`) : undefined,
    // Campo secreto: "new-password" evita o preenchimento com a senha guardada.
    autoComplete: secreto ? "new-password" : "off",
    // A linha de ajuda ("Fica guardada com segurança…") é lida junto com o campo; o aviso do ditado toma o lugar dela.
    "aria-describedby": ditado.aviso ? idAviso : pergunta?.ajuda ? idAjuda : undefined,
  };
  // Campo da chave: nada de corretor nem de maiúscula automática mexendo no que foi colado.
  const daChave = campoDaChave
    ? { autoCorrect: "off", autoCapitalize: "off", spellCheck: false, "data-escondido": escondido || undefined }
    : {};

  return (
    <>
      <div className={s.compositor} data-testid="conversa-campo" data-travado={travado || undefined}>
        <label htmlFor={id} className={s.sr}>Sua resposta</label>
        {pergunta?.multilinha ? (
          <textarea ref={ref as RefObject<HTMLTextAreaElement>} rows={1} {...comuns} />
        ) : (
          <input ref={ref as RefObject<HTMLInputElement>} type={secreto ? "password" : "text"} {...comuns} {...daChave} />
        )}
        {podeDitar && <BotaoDeDitado ditado={ditado} travado={travado} className={s.ditar} />}
        <button
          type="button"
          className={s.enviar}
          aria-label="Enviar resposta"
          data-testid="conversa-enviar"
          disabled={travado || !pode || vazio}
          // O toque não tira o foco do campo (o teclado do celular continua aberto)...
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            enviar();
            // ...e quem chegou ao botão pelo Tab volta ao campo.
            ref.current?.focus({ preventScroll: true });
          }}
        >
          <ArrowUp size={20} strokeWidth={2} aria-hidden="true" />
        </button>
        {/* Sempre montada: o leitor de tela só anuncia a mudança numa região que já existia.
            Dentro da pílula (e fora do fluxo, pelo .sr): embaixo dela não sobra nada a mais. */}
        <span className={s.sr} role="status" data-testid="conversa-ditado-anuncio">{ditado.aviso ?? ""}</span>
      </div>
      {ditado.aviso ? (
        <p id={idAviso} className={s.ajuda} data-testid="conversa-ditado-aviso">{ditado.aviso}</p>
      ) : pergunta?.ajuda && (
        <>
          <p className={s.ajuda} data-testid="conversa-campo-ajuda">
            <span id={idAjuda}>{pergunta.ajuda.texto}</span>
            {pergunta.ajuda.detalhe && (
              <button
                type="button"
                className={s.ajudaBotao}
                aria-expanded={vendoDetalhe}
                aria-controls={idDetalhe}
                onClick={() => setVendoDetalhe((v) => !v)}
                data-testid="conversa-campo-detalhes"
              >
                {ROTULO_VER_DETALHES}
              </button>
            )}
          </p>
          {pergunta.ajuda.detalhe && (
            <p id={idDetalhe} className={s.ajudaDetalhe} hidden={!vendoDetalhe} data-testid="conversa-campo-detalhe">
              {pergunta.ajuda.detalhe}
            </p>
          )}
        </>
      )}
      {pertoDoLimite && (
        <p className={s.limite} data-passou={valor.length > max || undefined}>{valor.length}/{max}</p>
      )}
    </>
  );
}
