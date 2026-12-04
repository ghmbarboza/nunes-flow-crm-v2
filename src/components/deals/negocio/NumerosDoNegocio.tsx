import { Esqueleto, type Classes } from "@/components/via";
import type { Numero } from "./resumo";
import estilos from "./NumerosDoNegocio.module.css";

const s = estilos as Classes<"rolagem" | "faixa" | "bloco" | "rotulo" | "valor" | "apoio" | "falha">;

export interface PropsNumerosDoNegocio {
  /** Prontos para a tela (`numerosDoNegocio`): 4 ou 5, na ordem. */
  numeros: readonly Numero[];
  /** Antes das leituras chegarem, esqueleto no lugar dos valores (nada de "Nunca" falso). */
  pronto: boolean;
  /** As atividades ou as conversas não vieram: no lugar da faixa, uma linha dizendo isso. */
  falhou: boolean;
}

/** A faixa de números do negócio: último contato, atrasadas, dias na etapa, chance e origem. */
export function NumerosDoNegocio({ numeros, pronto, falhou }: PropsNumerosDoNegocio) {
  if (falhou) {
    return (
      <p className={s.falha} data-testid="negocio-numeros">
        Não deu para carregar os números agora.
      </p>
    );
  }
  // No estreito a faixa rola de lado e não tem nada focável: a região entra no Tab para
  // quem usa o teclado conseguir rolar.
  return (
    <div className={s.rolagem} tabIndex={0} role="region" aria-label="Números do negócio">
      <dl className={s.faixa} data-testid="negocio-numeros" aria-busy={!pronto || undefined}>
        {numeros.map((n) => (
          <div key={n.id} className={s.bloco} data-testid={`numero-${n.id}`} data-alerta={(pronto && n.alerta) || undefined}>
            <dt className={s.rotulo}>{n.rotulo}</dt>
            {pronto ? (
              <>
                <dd className={s.valor}>
                  {n.valor}
                  {/* O alerta é cor: o leitor de tela ouve em palavras. */}
                  {n.alerta ? <span className="sr-only"> (atenção)</span> : null}
                </dd>
                {n.apoio ? <dd className={s.apoio}>{n.apoio}</dd> : null}
              </>
            ) : (
              // A mesma forma do número de verdade: valor e apoio, sem a tela pular.
              <>
                <dd className={s.valor}>
                  <Esqueleto largura="64%" altura="1em" />
                </dd>
                <dd className={s.apoio}>
                  <Esqueleto largura="48%" />
                </dd>
              </>
            )}
          </div>
        ))}
      </dl>
    </div>
  );
}
