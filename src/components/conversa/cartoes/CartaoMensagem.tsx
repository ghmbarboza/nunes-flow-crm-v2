import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Botao } from "@/components/via/Botao";
import { c } from "./estilos";
import { copiarTexto, FRASE_NAO_COPIOU } from "./copiar";
import { TEMPO_COPIADA_MS } from "./util";

type Estado = "pronto" | "copiada" | "marcado";

/**
 * Texto pronto (a mensagem para o suporte do sistema) com "Copiar mensagem".
 * Copiou: o botão vira "Copiada" por um instante e o aviso ("Mensagem
 * copiada.") vai para o leitor de tela uma vez só: a troca do rótulo do botão
 * não é anunciada (o texto à vista é escondido do leitor e o nome vem do
 * `aria-label`), e copiar de novo anuncia de novo. Sem área de transferência (navegador antigo, página sem permissão), o
 * cartão tenta o jeito antigo; se nem isso, deixa o texto marcado e diz como
 * seguir. Nunca quebra.
 */
export function CartaoMensagem({
  texto,
  titulo,
  rotuloCopiar = "Copiar mensagem",
  avisoCopiado = "Mensagem copiada.",
  onCopiar,
  focar = false,
}: {
  texto: string;
  titulo?: string;
  rotuloCopiar?: string;
  /** O aviso do leitor de tela ao copiar (o link de volta usa "Link copiado."). */
  avisoCopiado?: string;
  /** Avisa quem chama que a mensagem foi copiada (ex.: para a assistente seguir). */
  onCopiar?: () => void;
  /** Ao montar, o foco vai para "Copiar mensagem". */
  focar?: boolean;
}) {
  const [estado, setEstado] = useState<Estado>("pronto");
  // Cada cópia troca o nó do aviso: o leitor de tela anuncia de novo, mesmo com o mesmo texto.
  const [vez, setVez] = useState(0);
  const botao = useRef<HTMLButtonElement>(null);
  const citacao = useRef<HTMLParagraphElement>(null);
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (relogio.current) clearTimeout(relogio.current); }, []);
  useEffect(() => {
    if (focar) botao.current?.focus({ preventScroll: true });
    // Só ao montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copiou = () => {
    setEstado("copiada");
    setVez((v) => v + 1);
    onCopiar?.();
    if (relogio.current) clearTimeout(relogio.current);
    relogio.current = setTimeout(() => setEstado("pronto"), TEMPO_COPIADA_MS);
  };

  const copiar = async () => {
    if ((await copiarTexto(texto, citacao.current)) === "copiado") copiou();
    else {
      setEstado("marcado");
      setVez((v) => v + 1);
    }
  };

  const rotuloDoBotao = estado === "copiada" ? "Copiada" : rotuloCopiar;
  const retorno =
    estado === "copiada" ? avisoCopiado : estado === "marcado" ? FRASE_NAO_COPIOU : "";

  return (
    <section className={c.cartao} aria-label={titulo ?? "Mensagem pronta"} data-testid="cartao-mensagem">
      {titulo && <p className={c.titulo}>{titulo}</p>}
      <p ref={citacao} className={c.citacao} data-testid="cartao-mensagem-texto">{texto}</p>
      <div className={c.acoes}>
        <Botao
          ref={botao}
          className={c.acao}
          tamanho="grande"
          icone={estado === "copiada" ? <Check size={20} strokeWidth={2.2} /> : <Copy size={20} strokeWidth={2} />}
          aria-label={rotuloDoBotao}
          onClick={() => void copiar()}
          data-testid="cartao-mensagem-copiar"
        >
          {/* O leitor de tela lê o nome pelo aria-label (muda sem ser anunciado); o aviso fica com o status. */}
          <span aria-hidden="true">{rotuloDoBotao}</span>
        </Botao>
      </div>
      {/* "Copiada" já está no botão: o aviso fica só para o leitor de tela. A queda segura aparece para todos. */}
      <p className={estado === "marcado" ? c.retorno : c.sr} role="status" aria-live="polite" data-testid="cartao-mensagem-retorno">
        {retorno && <span key={vez}>{retorno}</span>}
      </p>
    </section>
  );
}
