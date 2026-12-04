import type { LinhaConferencia } from "../conteudo";
import { c } from "./estilos";
import { fraseSemNumero } from "./util";

const numeroBR = new Intl.NumberFormat("pt-BR");

/**
 * O que a assistente leu no sistema dele, só leitura: uma linha por área, com o
 * número em destaque ("Clientes · 1.240") e o detalhe embaixo ("O mais recente
 * é Maria Souza, cadastrada ontem."). Sem total, a linha diz só que achou
 * ("Encontrei os seus clientes."), sem inventar um número.
 */
export function CartaoConferencia({ sistema, titulo, linhas }: { sistema: string; titulo?: string; linhas: LinhaConferencia[] }) {
  const cabeca = titulo ?? `O que encontrei no seu ${sistema}`;
  return (
    <section className={c.cartao} aria-label={cabeca} data-testid="cartao-conferencia">
      <p className={c.titulo}>{cabeca}</p>
      <ul className={c.conferencia}>
        {linhas.map((l) => (
          <li key={l.area} className={c.conferenciaLinha} data-testid={`cartao-conferencia-${l.area}`}>
            <span className={c.principal}>{l.rotulo}</span>
            {l.numero === null ? (
              <span className={c.apoio} data-sem-numero data-testid={`cartao-conferencia-${l.area}-sem-numero`}>{fraseSemNumero(l.rotulo)}</span>
            ) : (
              <span className={c.conferenciaNumero}>{numeroBR.format(l.numero)}</span>
            )}
            {l.detalhe && <span className={c.apoio}>{l.detalhe}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
