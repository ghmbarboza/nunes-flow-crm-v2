import { useId, useLayoutEffect, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { CabecalhoDaTela, CartaoLink, CONSULTA_DO_CELULAR, Pagina, useMidia, type Classes } from "@/components/via";
import { alvoDaAba } from "@/lib/assistente/roteiro";
import {
  DADOS_DOS_ITENS,
  GRUPOS_DAS_CONFIGURACOES,
  caminhoDoItem,
  podeAbrir,
  type ItemDasConfiguracoes,
} from "./catalogo";
import { abrirNoTopo, focarSeOFocoSaiu, guardarRolagemDaEntrada, voltarARolagemDaEntrada } from "./rolagem";
import estilos from "./EntradaDasConfiguracoes.module.css";

const s = estilos as Classes<
  "grupo" | "tituloDoGrupo" | "grade" | "celula" | "corpo" | "icone" | "textos" | "titulo" | "descricao" | "lista" | "linha" | "seta"
>;

const ordem = (n: number) => ({ "--via-ordem": Math.min(n, 3) }) as CSSProperties;

/**
 * A entrada das Configurações (/settings): os grupos, cada item com o título e uma
 * linha do que ele faz. No computador, um cartão por item; abaixo de 900 px, cada grupo
 * é uma lista num cartão. Tocar no item abre a página dele.
 *
 * O nome do link é só o título (a linha vai na descrição dele): o leitor de tela e os
 * e2e acham o item pelo nome. Cada item é alvo do cursor da assistente (`config-aba-<item>`).
 */
export function EntradaDasConfiguracoes({ ehAdmin }: { ehAdmin: boolean }) {
  const celular = useMidia(CONSULTA_DO_CELULAR);
  // De volta de um item: a entrada abre onde a pessoa estava, com o foco no cartão dele.
  // Sem volta guardada (veio de outra tela, ou do item aberto direto), abre no topo.
  useLayoutEffect(() => {
    const item = voltarARolagemDaEntrada();
    if (item) focarSeOFocoSaiu(document.querySelector<HTMLElement>(`[data-testid="config-item"][data-item="${item}"]`));
    else abrirNoTopo();
  }, []);
  const grupos = GRUPOS_DAS_CONFIGURACOES.map((g) => ({ ...g, itens: g.itens.filter((item) => podeAbrir(item, ehAdmin)) })).filter(
    (g) => g.itens.length > 0,
  );

  return (
    <Pagina>
      <CabecalhoDaTela titulo="Configurações" />
      {grupos.map((grupo, i) => (
        <Grupo key={grupo.titulo} titulo={grupo.titulo} itens={grupo.itens} celular={celular} ordemDeEntrada={i + 1} />
      ))}
    </Pagina>
  );
}

function Grupo({
  titulo,
  itens,
  celular,
  ordemDeEntrada,
}: {
  titulo: string;
  itens: readonly ItemDasConfiguracoes[];
  celular: boolean;
  ordemDeEntrada: number;
}) {
  const id = useId();
  return (
    <section className={s.grupo} aria-labelledby={id} data-entrada style={ordem(ordemDeEntrada)} data-testid="config-grupo">
      <h2 id={id} className={s.tituloDoGrupo}>
        {titulo}
      </h2>
      {celular ? (
        <ul className={s.lista}>
          {itens.map((item) => (
            <li key={item}>
              <LinhaDoItem item={item} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className={s.grade}>
          {itens.map((item) => (
            <li key={item} className={s.celula}>
              <CartaoDoItem item={item} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CartaoDoItem({ item }: { item: ItemDasConfiguracoes }) {
  const dados = DADOS_DOS_ITENS[item];
  const Icone = dados.icone;
  const idDaDescricao = useId();
  return (
    <CartaoLink
      to={caminhoDoItem(item)}
      recheio="compacto"
      aria-label={dados.titulo}
      aria-describedby={idDaDescricao}
      onClick={() => guardarRolagemDaEntrada(item)}
      data-testid="config-item"
      data-item={item}
      data-assistente-alvo={alvoDaAba(item)}
    >
      <span className={s.corpo}>
        <span className={s.icone} aria-hidden="true">
          <Icone size={20} strokeWidth={1.5} />
        </span>
        <span className={s.textos}>
          <span className={s.titulo}>{dados.titulo}</span>
          <span id={idDaDescricao} className={s.descricao}>
            {dados.descricao}
          </span>
        </span>
      </span>
    </CartaoLink>
  );
}

function LinhaDoItem({ item }: { item: ItemDasConfiguracoes }) {
  const dados = DADOS_DOS_ITENS[item];
  const Icone = dados.icone;
  const idDaDescricao = useId();
  return (
    <Link
      to={caminhoDoItem(item)}
      className={s.linha}
      aria-label={dados.titulo}
      aria-describedby={idDaDescricao}
      onClick={() => guardarRolagemDaEntrada(item)}
      data-testid="config-item"
      data-item={item}
      data-assistente-alvo={alvoDaAba(item)}
    >
      <span className={s.icone} aria-hidden="true">
        <Icone size={20} strokeWidth={1.5} />
      </span>
      <span className={s.textos}>
        <span className={s.titulo}>{dados.titulo}</span>
        <span id={idDaDescricao} className={s.descricao}>
          {dados.descricao}
        </span>
      </span>
      <ChevronRight className={s.seta} size={18} strokeWidth={1.5} aria-hidden="true" />
    </Link>
  );
}
