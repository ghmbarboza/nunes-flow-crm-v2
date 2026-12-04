import type { CSSProperties, ReactNode } from "react";
import { cx, type Classes } from "./cx";
import estilos from "./CabecalhoDaTela.module.css";

const s = estilos as Classes<"cabecalho" | "linha" | "titulos" | "titulo" | "resumo" | "acoes" | "ferramentas">;

type Props = {
  /** O nome da tela. É o único lugar onde ele aparece: a trilha do topo mostra só a empresa. */
  titulo: string;
  /** Uma linha curta de contexto (contagem, período). Nunca instrução de uso. */
  resumo?: ReactNode;
  /** Ações da tela: o menu "Mais ações" e, por último, a ação principal. */
  acoes?: ReactNode;
  /** A barra de busca e filtros, logo abaixo do título. */
  children?: ReactNode;
  /** `data-testid` do título, para a e2e achar o nome da tela (a ficha do contato). */
  testIdTitulo?: string;
  className?: string;
};

/**
 * O cabeçalho das telas internas: título, uma linha de contexto, as ações e a barra
 * de filtros. A mesma forma em toda tela, para a pessoa achar as coisas no mesmo lugar.
 * Fica dentro de `Pagina`: é ela que liga a fonte da identidade e a entrada em cascata.
 */
export function CabecalhoDaTela({ titulo, resumo, acoes, children, testIdTitulo, className }: Props) {
  return (
    <header className={cx(s.cabecalho, className)}>
      {/* A entrada da tela: título e ações primeiro, a barra de filtros 60 ms depois. */}
      <div className={s.linha} data-entrada style={{ "--via-ordem": 0 } as CSSProperties}>
        <div className={s.titulos}>
          <h1 className={s.titulo} data-testid={testIdTitulo}>
            {titulo}
          </h1>
          {resumo ? <p className={s.resumo}>{resumo}</p> : null}
        </div>
        {acoes ? <div className={s.acoes}>{acoes}</div> : null}
      </div>
      {children ? (
        <div className={s.ferramentas} data-entrada style={{ "--via-ordem": 1 } as CSSProperties}>
          {children}
        </div>
      ) : null}
    </header>
  );
}
