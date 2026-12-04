import { s } from "./estilos";

/** feito: aprendido (ou deixado para depois) · atual: a parte de agora · pendente: ainda não. */
export type SituacaoDoItem = "feito" | "atual" | "pendente";

export interface ItemDoPainel {
  /** Vira o test id da linha (`<testid>-<chave>`). */
  chave: string;
  rotulo: string;
  situacao: SituacaoDoItem;
  /** O texto embaixo do rótulo ("Aprendido", "Perguntando agora…", "Ainda não sei"). */
  estado: string;
  /**
   * Um botão pequeno na linha ("Trocar", no sistema que veio do convite). Só
   * aparece enquanto a conversa aceita a ação: quem chama tira quando não vale.
   * Test id: `testid` ou `<testid do painel>-<chave>-acao`. `descricao` é o nome
   * lido pelo leitor de tela ("Trocar o sistema"), quando o rótulo sozinho não diz.
   */
  acao?: { rotulo: string; onClick: () => void; testid?: string; descricao?: string };
}

/**
 * O painel "O que eu já sei": título, contador "3 de 5", barra e a lista das
 * partes com o estado de cada uma. Só leitura, e sem as respostas: o painel diz
 * o que já se sabe, não o que foi dito. No celular, a lista some e fica a frase
 * `ultimo` ("Acabei de aprender · Público"); no largo, ela é só do leitor de
 * tela (aria-live).
 *
 * A contagem e a barra seguem `feitos`/`total`, que quem chama calcula (podem
 * diferir dos itens, como no onboarding, onde o nome do cadastro já conta).
 */
export function PainelSaber({
  titulo = "O que eu já sei",
  itens,
  feitos,
  total,
  ultimo,
  oculto = false,
  testid = "conversa-painel",
  idTitulo = "saber-titulo",
}: {
  titulo?: string;
  itens: ItemDoPainel[];
  feitos: number;
  total: number;
  ultimo: string;
  /** Enquanto o chat não abriu: o painel espera invisível (só fade). */
  oculto?: boolean;
  testid?: string;
  idTitulo?: string;
}) {
  const fracao = total > 0 ? Math.min(feitos / total, 1) : 0;
  return (
    <aside className={s.saber} aria-labelledby={idTitulo} data-testid={testid} data-oculto={oculto || undefined}>
      <div className={s.saberTopo}>
        <h2 id={idTitulo}>{titulo}</h2>
        <span className={s.saberConta} data-testid={`${testid}-conta`}>{feitos} de {total}</span>
      </div>
      <div className={s.barra} aria-hidden="true">
        <span style={{ transform: `scaleX(${fracao.toFixed(4)})` }} />
      </div>
      <p className={s.saberUltimo} data-testid={`${testid}-ultimo`} aria-live="polite">{ultimo}</p>
      <ol className={s.saberLista}>
        {itens.map((item, i) => (
          <li
            key={item.chave}
            className={s.saberLinha}
            data-situacao={item.situacao}
            data-acao={item.acao ? "" : undefined}
            data-testid={`${testid}-${item.chave}`}
          >
            <span className={s.passo} aria-hidden="true">
              <span>{i + 1}</span>
              <svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5" /></svg>
            </span>
            <span className={s.saberRotulo}>{item.rotulo}</span>
            <span key={item.situacao} className={s.saberEstado}>{item.estado}</span>
            {item.acao && (
              <button
                type="button"
                className={s.saberAcao}
                onClick={item.acao.onClick}
                aria-label={item.acao.descricao}
                data-testid={item.acao.testid ?? `${testid}-${item.chave}-acao`}
              >
                {item.acao.rotulo}
              </button>
            )}
          </li>
        ))}
      </ol>
    </aside>
  );
}
