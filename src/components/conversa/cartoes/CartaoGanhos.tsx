import { useEffect, useId, useRef, useState } from "react";
import { Check, Lock } from "lucide-react";
import { Botao } from "@/components/via/Botao";
import type { AcaoParaFazer, AreaParaVer, EscolhaGanhos, ItemNaoLibera } from "../conteudo";
import { c } from "./estilos";
import { FRASE_NADA_MARCADO, fraseDeGarantia } from "./util";

const marcados = <T,>(lista: T[], chave: (x: T) => string, marcado: (x: T) => boolean) => lista.filter(marcado).map(chave);

/** O que começa marcado: a `escolha` (retomada), só com as chaves que o cartão mostra; sem ela, o `marcado` de cada item. */
function escolhaInicial(ver: AreaParaVer[], fazer: AcaoParaFazer[], escolha?: EscolhaGanhos): EscolhaGanhos {
  if (escolha) {
    return {
      ver: marcados(ver, (v) => v.area, (v) => escolha.ver.includes(v.area)),
      fazer: marcados(fazer, (f) => f.acao, (f) => escolha.fazer.includes(f.acao)),
    };
  }
  return {
    ver: marcados(ver, (v) => v.area, (v) => v.marcado),
    fazer: marcados(fazer, (f) => f.acao, (f) => f.marcado),
  };
}

const chaveDa = (e?: EscolhaGanhos) => (e ? `${e.ver.join(",")}|${e.fazer.join(",")}` : null);

/**
 * O que a IA ganha com a conexão. Em cima, as áreas que ela passa a ver, cada
 * uma com o interruptor "Liberar". Depois, o que ela pode fazer no sistema,
 * cada ação com a sua caixa. Embaixo, "O que essa conexão não libera" e a frase
 * fixa de garantia. Tudo começa como veio (`marcado`), ou como ele já tinha
 * deixado (`escolha`, na retomada: o cartão acompanha quando ela muda); cada
 * toque avisa em `onMudar`, e o botão do fim (quando há `onConfirmar`) entrega
 * a escolha. Com tudo desmarcado, o botão desliga e o cartão diz o porquê;
 * com `permiteNada`, nada marcado também vale (a IA só lê) e o botão fica ligado.
 * `focar`: ao montar, o foco vai para o primeiro interruptor (ou caixa, ou botão).
 */
export function CartaoGanhos({
  sistema,
  ver,
  fazer,
  naoLibera,
  escolha: escolhaDeFora,
  onMudar,
  onConfirmar,
  rotuloConfirmar = "Liberar o que marquei",
  tituloVer = "O que a IA passa a ver",
  tituloFazer = "O que a IA pode fazer por você",
  travado = false,
  focar = false,
  permiteNada = false,
}: {
  sistema: string;
  ver: AreaParaVer[];
  fazer: AcaoParaFazer[];
  naoLibera: ItemNaoLibera[];
  /** O que ele já marcou (retomada). Manda sobre o `marcado` de cada item. */
  escolha?: EscolhaGanhos;
  onMudar?: (escolha: EscolhaGanhos) => void;
  onConfirmar?: (escolha: EscolhaGanhos) => void;
  rotuloConfirmar?: string;
  tituloVer?: string;
  tituloFazer?: string;
  travado?: boolean;
  focar?: boolean;
  /** Deixar tudo desmarcado também vale ("Mudar o que a IA faz"). */
  permiteNada?: boolean;
}) {
  const id = useId();
  const primeiro = useRef<HTMLButtonElement | HTMLInputElement | null>(null);
  const [escolha, setEscolha] = useState<EscolhaGanhos>(() => escolhaInicial(ver, fazer, escolhaDeFora));
  // A escolha de fora mudou (a conversa regravou o que ele marcou): o cartão acompanha.
  const chaveDeFora = chaveDa(escolhaDeFora);
  const [chaveVista, setChaveVista] = useState(chaveDeFora);
  if (chaveDeFora !== chaveVista) {
    setChaveVista(chaveDeFora);
    if (escolhaDeFora) setEscolha(escolhaInicial(ver, fazer, escolhaDeFora));
  }
  // Nada marcado só barra o botão quando "nada" não é uma resposta válida.
  const nadaMarcado = !permiteNada && escolha.ver.length === 0 && escolha.fazer.length === 0;

  useEffect(() => {
    if (focar && !travado) primeiro.current?.focus({ preventScroll: true });
    // Só ao montar: o cartão novo recebe o foco uma vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const alternar = (lado: keyof EscolhaGanhos, chave: string) => {
    const atual = escolha[lado];
    const nova = { ...escolha, [lado]: atual.includes(chave) ? atual.filter((x) => x !== chave) : [...atual, chave] };
    setEscolha(nova);
    onMudar?.(nova);
  };

  return (
    <section className={c.cartao} aria-label={`O que a IA ganha com o ${sistema}`} data-testid="cartao-ganhos">
      {ver.length > 0 && (
        <div className={c.secao} role="group" aria-labelledby={`${id}-ver`}>
          <h3 id={`${id}-ver`} className={c.secaoTitulo}>{tituloVer}</h3>
          {ver.map((v, i) => {
            const ligado = escolha.ver.includes(v.area);
            return (
              <div key={v.area} className={c.linha} data-testid={`cartao-ganhos-ver-${v.area}`}>
                <div className={c.linhaTexto} id={`${id}-ver-${v.area}`}>
                  <p className={c.linhaTitulo}>{v.rotulo}</p>
                  <p className={c.apoio}>{v.dados}</p>
                  {v.exemplo && <p className={c.apoio}>{v.exemplo}</p>}
                </div>
                <button
                  ref={i === 0 ? (el) => { primeiro.current = el; } : undefined}
                  type="button"
                  role="switch"
                  aria-checked={ligado}
                  aria-label={`Liberar ${v.rotulo}`}
                  aria-describedby={`${id}-ver-${v.area}`}
                  className={c.interruptor}
                  disabled={travado}
                  onClick={() => alternar("ver", v.area)}
                  data-testid={`cartao-ganhos-liberar-${v.area}`}
                >
                  <span aria-hidden="true">Liberar</span>
                  <span className={c.trilha} aria-hidden="true">
                    <span className={c.bolinha}><Check size={16} strokeWidth={2.6} /></span>
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {fazer.length > 0 && (
        <div className={c.secao} role="group" aria-labelledby={`${id}-fazer`}>
          <h3 id={`${id}-fazer`} className={c.secaoTitulo}>{tituloFazer}</h3>
          {fazer.map((f, i) => (
            <label key={f.acao} className={c.caixaLinha} data-testid={`cartao-ganhos-fazer-${f.acao}`}>
              <input
                ref={i === 0 && ver.length === 0 ? (el) => { primeiro.current = el; } : undefined}
                type="checkbox"
                className={c.caixa}
                checked={escolha.fazer.includes(f.acao)}
                disabled={travado}
                onChange={() => alternar("fazer", f.acao)}
                data-testid={`cartao-ganhos-caixa-${f.acao}`}
              />
              <span className={c.linhaTexto}>
                <span className={c.linhaTitulo}>{f.titulo}</span>
                {f.exemplo && <span className={c.apoio}>{f.exemplo}</span>}
              </span>
            </label>
          ))}
        </div>
      )}

      {naoLibera.length > 0 && (
        <div className={c.naoLibera} data-testid="cartao-ganhos-nao-libera">
          <h3 id={`${id}-nao`} className={c.naoLiberaTitulo}>O que essa conexão não libera</h3>
          <ul aria-labelledby={`${id}-nao`}>
            {naoLibera.map((n) => (
              <li key={n.titulo}>
                <p className={c.naoLiberaTitulo}>{n.titulo}</p>
                <p className={c.apoio}>{n.motivo}</p>
                {n.oQueFazer && <p className={c.apoio}>{n.oQueFazer}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className={c.garantia} data-testid="cartao-ganhos-garantia">
        <Lock size={18} strokeWidth={2} aria-hidden="true" />
        <span>{fraseDeGarantia(sistema)}</span>
      </p>

      {onConfirmar && (
        <>
          <div className={c.acoes}>
            <Botao
              ref={ver.length === 0 && fazer.length === 0 ? (el) => { primeiro.current = el; } : undefined}
              className={c.acao}
              tamanho="grande"
              disabled={travado || nadaMarcado}
              aria-describedby={nadaMarcado && !travado ? `${id}-nada` : undefined}
              onClick={() => onConfirmar(escolha)}
              data-testid="cartao-ganhos-confirmar"
            >
              {rotuloConfirmar}
            </Botao>
          </div>
          <p id={`${id}-nada`} className={c.retorno} role="status" data-testid="cartao-ganhos-nada">
            {nadaMarcado && !travado ? FRASE_NADA_MARCADO : ""}
          </p>
        </>
      )}
    </section>
  );
}
