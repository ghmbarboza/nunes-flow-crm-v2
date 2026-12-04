import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { OUTRO_SISTEMA, type OpcaoSistema } from "../conteudo";
import { c } from "./estilos";
import { inicialDe } from "./util";

/**
 * Grade tocável dos sistemas: cada um com o nome e a inicial, mais "Outro
 * sistema" no fim. Um toque escolhe (`onEscolher` recebe o id do catálogo, ou
 * `OUTRO_SISTEMA`). `escolhido` marca o que já foi tocado; `travado`, depois da
 * escolha, deixa o cartão só para ver. `focar`: ao montar, o foco vai para o
 * primeiro sistema.
 */
export function CartaoSistemas({
  sistemas,
  onEscolher,
  escolhido,
  travado = false,
  rotulo = "Escolha o seu sistema",
  focar = false,
}: {
  sistemas: OpcaoSistema[];
  onEscolher: (id: string) => void;
  escolhido?: string | null;
  travado?: boolean;
  rotulo?: string;
  focar?: boolean;
}) {
  const primeiro = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focar && !travado) primeiro.current?.focus({ preventScroll: true });
    // Só ao montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const opcoes = [...sistemas.map((s) => ({ ...s, outro: false })), { id: OUTRO_SISTEMA, nome: "Outro sistema", outro: true }];
  return (
    <div className={c.cartao} role="group" aria-label={rotulo} data-testid="cartao-sistemas">
      <ul className={c.grade}>
        {opcoes.map((o, i) => (
          <li key={o.id}>
            <button
              ref={i === 0 ? primeiro : undefined}
              type="button"
              className={c.sistema}
              data-outro={o.outro || undefined}
              aria-pressed={escolhido === o.id}
              disabled={travado}
              onClick={() => onEscolher(o.id)}
              data-testid={`cartao-sistema-${o.id}`}
            >
              <span className={c.inicial} aria-hidden="true">
                {o.outro ? <Plus size={20} strokeWidth={2.2} /> : inicialDe(o.nome)}
              </span>
              <span className={c.nomeSistema}>{o.nome}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
