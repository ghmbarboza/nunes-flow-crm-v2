import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { Check, Copy, PlayCircle } from "lucide-react";
import { Botao } from "@/components/via/Botao";
import { AncoraBotao } from "@/components/via";
import type { AcaoDoGuia, PassoDoGuia } from "../conteudo";
import { ID_ENTRADA_CHAT } from "../ids";
import { copiarTexto, FRASE_NAO_COPIOU } from "./copiar";
import { c } from "./estilos";
import { ROTULOS_DO_GUIA, TEMPO_COPIADA_MS } from "./util";

type Props = {
  titulo?: string;
  passos: PassoDoGuia[];
  /** A parte aberta (0 a passos.length). Sem ela, a lista simples. */
  atual?: number;
  /** Mostra "Ver em vídeo" no alto. */
  video?: boolean;
  onAcao?: (acao: AcaoDoGuia) => void;
  /** A conversa não espera este cartão: fica só para ver. */
  travado?: boolean;
  /**
   * Ao montar, o foco vai para a ação da parte aberta. Depois, a cada troca de
   * parte, o foco segue para a parte nova (se estava no cartão ou solto).
   */
  focar?: boolean;
};

/**
 * Passos numerados (onde criar a chave de acesso no sistema dele).
 *
 * Sem `atual`, a lista simples de sempre: cada passo é texto, com o print
 * embaixo quando a equipe mandar. O onboarding e o modo antigo usam assim, e
 * nada mais muda nele (nem `travado`, nem `video`, nem `onAcao`).
 *
 * Com `atual`, é o passo a passo por partes (ver `conteudo.ts`, tipo "guia").
 * Quando `atual` muda e o foco estava no cartão (o [Pronto] que some) ou solto
 * na página, ele vai para a ação principal da parte nova; na parte que pede o
 * campo, para o campo da conversa. "Parte X de N" é anunciado.
 */
export function CartaoGuia(props: Props) {
  if (props.atual === undefined) return <ListaSimples titulo={props.titulo} passos={props.passos} />;
  return <PorPartes {...props} atual={props.atual} />;
}

function ListaSimples({ titulo, passos }: { titulo?: string; passos: PassoDoGuia[] }) {
  return (
    <section className={c.cartao} aria-label={titulo ?? "Passo a passo"} data-testid="cartao-guia">
      {titulo && <p className={c.titulo}>{titulo}</p>}
      <ol className={c.passos}>
        {passos.map((p, i) => (
          <li key={i} className={c.passoGuia} data-testid="cartao-guia-passo">
            <span className={c.numero} aria-hidden="true">{i + 1}</span>
            <p className={c.principal}>
              <span className={c.sr}>Passo {i + 1}: </span>
              {p.texto}
            </p>
            {p.imagem && <img className={c.imagem} src={p.imagem.src} alt={p.imagem.alt} loading="lazy" />}
          </li>
        ))}
      </ol>
    </section>
  );
}

type Situacao = "feita" | "atual" | "falta";

/**
 * A lista inteira à vista, uma linha por parte: as feitas com o check, a de
 * agora aberta (o texto, o print, os valores para copiar e as ações), as que
 * faltam mais claras. As fechadas ficam numa linha só, cortada com
 * reticências. `atual` igual ao total: tudo feito, nada aberto. Travado: sem
 * ações (o "Copiar" fica, porque copiar não mexe na conversa).
 */
function PorPartes({ titulo, passos, atual: cru, video = false, onAcao, travado = false, focar = false }: Props & { atual: number }) {
  const total = passos.length;
  const atual = Math.min(Math.max(0, Math.trunc(cru)), total);
  const tudoFeito = atual >= total;
  const principal = useRef<HTMLElement | null>(null);
  const cartao = useRef<HTMLElement>(null);
  const anterior = useRef(atual);

  useEffect(() => {
    // Na parte que pede o campo não há ação principal: o foco fica com o campo da conversa.
    if (focar && !travado) principal.current?.focus({ preventScroll: true });
    // Só ao montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (anterior.current === atual) return;
    anterior.current = atual;
    if (travado || atual >= total) return;
    // O [Pronto] tocado some com a parte: sem isto, o foco cairia no começo da página.
    // Foco em outro lugar (o campo, outro cartão) é de quem pôs lá: fica.
    const ativo = document.activeElement;
    const solto = !ativo || ativo === document.body;
    if (!solto && !cartao.current?.contains(ativo)) return;
    const alvo = passos[atual]?.campo ? document.getElementById(ID_ENTRADA_CHAT) : principal.current;
    alvo?.focus({ preventScroll: true });
  }, [atual, total, travado, passos]);

  const situacao = (i: number): Situacao => (i < atual ? "feita" : i === atual ? "atual" : "falta");

  return (
    <section ref={cartao} className={c.cartao} aria-label={titulo ?? "Passo a passo"} data-testid="cartao-guia" data-modo="partes">
      <div className={c.guiaTopo}>
        <div className={c.guiaCabeca}>
          {titulo && <p className={c.titulo}>{titulo}</p>}
          {/* Região viva: a troca de parte é anunciada (o texto da montagem não é lido). */}
          <p className={c.parteContador} role="status" aria-live="polite" data-testid="cartao-guia-parte">
            {tudoFeito ? ROTULOS_DO_GUIA.tudoPronto : ROTULOS_DO_GUIA.parte(atual + 1, total)}
          </p>
        </div>
        {video && !travado && (
          <Botao
            className={c.discreto}
            variante="discreto"
            icone={<PlayCircle size={18} strokeWidth={2} />}
            onClick={() => onAcao?.("video")}
            data-testid="cartao-guia-video"
          >
            {ROTULOS_DO_GUIA.video}
          </Botao>
        )}
      </div>
      <ol className={c.partes}>
        {passos.map((p, i) => {
          const s = situacao(i);
          return (
            <li
              key={i}
              className={c.parte}
              data-situacao={s}
              aria-current={s === "atual" ? "step" : undefined}
              data-testid="cartao-guia-passo"
            >
              <span className={c.parteMarca} aria-hidden="true">
                {s === "feita" ? <Check size={16} strokeWidth={3} /> : i + 1}
              </span>
              {s === "atual" ? (
                <div className={c.parteCorpo}>
                  <p className={c.principal}>
                    <span className={c.sr}>Parte {i + 1}, agora: </span>
                    {p.texto}
                  </p>
                  {p.imagem && <img className={c.imagemParte} src={p.imagem.src} alt={p.imagem.alt} loading="lazy" />}
                  {p.copiar && p.copiar.length > 0 && <ValoresParaCopiar valores={p.copiar} />}
                  {!travado && <AcoesDaParte parte={p} onAcao={onAcao} principal={principal} />}
                </div>
              ) : (
                <p className={c.parteLinha}>
                  <span className={c.sr}>{s === "feita" ? `Parte ${i + 1}, feita: ` : `Parte ${i + 1}: `}</span>
                  {p.texto}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * As ações da parte aberta. Com `abrir`: o link de verdade (o navegador não
 * bloqueia a aba nova) e [Não achei]. Com `campo`: só [Não achei], porque colar
 * no campo da conversa é o que avança. Sem os dois: [Pronto] e [Não achei].
 */
function AcoesDaParte({
  parte,
  onAcao,
  principal,
}: {
  parte: PassoDoGuia;
  onAcao?: (acao: AcaoDoGuia) => void;
  principal: MutableRefObject<HTMLElement | null>;
}) {
  return (
    <div className={c.acoes}>
      {parte.abrir ? (
        <AncoraBotao
          ref={(el) => { principal.current = el; }}
          className={c.acao}
          tamanho="grande"
          href={parte.abrir.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onAcao?.("abrir")}
          // O clique do meio e o "abrir em nova aba" do menu também abrem o sistema.
          onAuxClick={() => onAcao?.("abrir")}
          data-testid="cartao-guia-abrir"
        >
          {parte.abrir.rotulo}
        </AncoraBotao>
      ) : !parte.campo ? (
        <Botao
          ref={(el) => { principal.current = el; }}
          className={c.acao}
          tamanho="grande"
          onClick={() => onAcao?.("pronto")}
          data-testid="cartao-guia-pronto"
        >
          {ROTULOS_DO_GUIA.pronto}
        </Botao>
      ) : null}
      <Botao
        className={c.acao}
        variante="contorno"
        tamanho="grande"
        onClick={() => onAcao?.("nao_achei")}
        data-testid="cartao-guia-nao-achei"
      >
        {ROTULOS_DO_GUIA.naoAchei}
      </Botao>
    </div>
  );
}

/**
 * Os valores prontos da parte ("Nome: Flow CRM", o link de volta), cada um com
 * o seu [Copiar]. O aviso ("Copiado.") vai para o leitor de tela e fica à vista
 * por um instante; copiar de novo anuncia de novo. Sem área de transferência,
 * o valor fica marcado e o cartão diz como seguir.
 */
function ValoresParaCopiar({ valores }: { valores: { rotulo: string; valor: string }[] }) {
  const [copiado, setCopiado] = useState<{ indice: number; como: "copiado" | "marcado" } | null>(null);
  // Cada cópia troca o nó do aviso: o leitor de tela anuncia de novo, mesmo com o mesmo texto.
  const [vez, setVez] = useState(0);
  const textos = useRef<(HTMLSpanElement | null)[]>([]);
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (relogio.current) clearTimeout(relogio.current); }, []);

  const copiar = async (indice: number) => {
    const como = await copiarTexto(valores[indice].valor, textos.current[indice]);
    setCopiado({ indice, como });
    setVez((v) => v + 1);
    if (relogio.current) clearTimeout(relogio.current);
    // O "Copiado." sai depois de um instante; o "não deu" fica, porque diz o que fazer.
    if (como === "copiado") relogio.current = setTimeout(() => setCopiado(null), TEMPO_COPIADA_MS);
  };

  const aviso = copiado?.como === "copiado" ? ROTULOS_DO_GUIA.copiado : copiado?.como === "marcado" ? FRASE_NAO_COPIOU : "";

  return (
    <div className={c.copiar}>
      <ul className={c.copiarLista}>
        {valores.map((v, i) => {
          const foi = copiado?.indice === i && copiado.como === "copiado";
          return (
            <li key={`${i}-${v.rotulo}`} className={c.copiarLinha}>
              <p className={c.copiarValor}>
                <span className={c.copiarRotulo}>{v.rotulo}: </span>
                <span ref={(el) => { textos.current[i] = el; }} data-testid="cartao-guia-valor">{v.valor}</span>
              </p>
              <Botao
                className={c.acao}
                variante="contorno"
                tamanho="grande"
                icone={foi ? <Check size={20} strokeWidth={2.2} /> : <Copy size={20} strokeWidth={2} />}
                aria-label={`${ROTULOS_DO_GUIA.copiar} ${v.rotulo}`}
                onClick={() => void copiar(i)}
                data-testid="cartao-guia-copiar"
              >
                {ROTULOS_DO_GUIA.copiar}
              </Botao>
            </li>
          );
        })}
      </ul>
      {/* Sem `:empty { display: none }`: a região do aviso precisa existir antes do aviso, para o leitor de tela ouvir. */}
      <p className={c.copiarAviso} role="status" aria-live="polite" data-testid="cartao-guia-copiado">
        {aviso && <span key={vez}>{aviso}</span>}
      </p>
    </div>
  );
}
