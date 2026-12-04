import { useEffect, useRef } from "react";
import { Check } from "lucide-react";
import { Botao } from "@/components/via/Botao";
import type { OpcaoResposta } from "../conteudo";
import { c } from "./estilos";

/**
 * De 1 a 3 respostas rápidas (até 5 com `maximo`), em botões grandes (56 px). A que tiver
 * `principal` fica navy; as outras, em contorno. Tocar é o mesmo que escrever a
 * resposta: quem chama recebe o `valor`. As que passarem do `maximo` são
 * ignoradas (a conversa vira uma pergunta escrita).
 *
 * As `discreto` ("Fazer depois") são um caminho a mais, sem peso: botão de
 * texto, sempre depois das outras, e não contam no `maximo`.
 *
 * Depois da resposta (`escolhido`), a escolhida fica navy com o check, e as
 * outras ficam claras, também com o cartão travado: o cartão antigo mostra o
 * que ele respondeu. `focar`: ao montar, o foco vai para a principal (ou a
 * primeira que não é discreta).
 */
export function BotoesResposta({
  opcoes,
  onEscolher,
  escolhido,
  travado = false,
  rotulo = "Respostas rápidas",
  focar = false,
  maximo = 3,
}: {
  opcoes: OpcaoResposta[];
  onEscolher: (valor: string) => void;
  escolhido?: string | null;
  travado?: boolean;
  rotulo?: string;
  focar?: boolean;
  /** Quantas cabem (fora as discretas): 3 por padrão, até 5. */
  maximo?: number;
}) {
  const normais = opcoes.filter((o) => !o.discreto).slice(0, Math.min(5, Math.max(1, maximo)));
  const visiveis = [...normais, ...opcoes.filter((o) => o.discreto)];
  const respondido = escolhido != null;
  const alvo = Math.max(0, normais.findIndex((o) => o.principal));
  const primeiro = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focar && !travado) primeiro.current?.focus({ preventScroll: true });
    // Só ao montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={c.respostas} role="group" aria-label={rotulo} data-testid="botoes-resposta" data-respondido={respondido || undefined}>
      {visiveis.map((o, i) => {
        const escolhida = respondido && escolhido === o.valor;
        const variante = escolhida || (!respondido && o.principal && !o.discreto) ? "principal" : o.discreto ? "discreto" : "contorno";
        return (
          <Botao
            key={o.valor}
            ref={i === alvo ? primeiro : undefined}
            className={escolhida ? `${c.acao} ${c.escolhida}` : c.acao}
            tamanho="grande"
            variante={variante}
            icone={escolhida ? <Check size={20} strokeWidth={2.4} /> : undefined}
            aria-pressed={respondido ? escolhida : undefined}
            disabled={travado}
            onClick={() => onEscolher(o.valor)}
            data-testid={`botoes-resposta-${o.valor}`}
          >
            {o.rotulo}
          </Botao>
        );
      })}
    </div>
  );
}
