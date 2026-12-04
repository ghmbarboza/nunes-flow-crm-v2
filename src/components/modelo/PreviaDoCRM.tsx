import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { MoreHorizontal } from "lucide-react";
import { menuDaEmpresa, nomeDaEmpresa, rotuloNoDock, type Area, type BlocoDoMenu } from "@/components/casca/areas";
import type { AreaDoModelo } from "@/lib/modeloDoCRM";
import { exemplosDoSetor, type ExemplosDoSetor } from "./exemplos";
import { MINIATURAS } from "./miniaturas";
import s from "./Previa.module.css";

export interface PropsPreviaDoCRM {
  /** As áreas do modelo, na ordem (o grupo "Seu CRM"); as outras aparecem no grupo "Mais". */
  areas: AreaDoModelo[];
  /** A área que abre primeiro: leva o selo "Abre aqui" e é a tela mostrada ao abrir. */
  abreEm: AreaDoModelo;
  /** As etapas do funil: as colunas da tela de exemplo de Negócios. */
  etapas: string[];
  /** O setor da empresa (`organizations.business_sector`), para os exemplos. */
  setor: string | null | undefined;
  /** O nome da empresa, no topo da miniatura. */
  empresa?: string | null;
}

/** O mesmo corte da casca: abaixo de 900 px a plataforma vira celular. */
const CORTE_CELULAR = "(max-width: 899px)";

function consultaDoCorte(): MediaQueryList | undefined {
  return typeof window !== "undefined" ? window.matchMedia?.(CORTE_CELULAR) : undefined;
}

function assinarCorte(avisar: () => void): () => void {
  const mq = consultaDoCorte();
  if (!mq) return () => {};
  if (mq.addEventListener) {
    mq.addEventListener("change", avisar);
    return () => mq.removeEventListener("change", avisar);
  }
  // navegador antigo (Safari < 14): só a API velha
  mq.addListener?.(avisar);
  return () => mq.removeListener?.(avisar);
}

function useCelular(): boolean {
  return useSyncExternalStore(
    assinarCorte,
    () => consultaDoCorte()?.matches ?? false,
    () => false,
  );
}

/**
 * Setas, Home e End andam entre as áreas do mesmo menu; Enter e Espaço escolhem.
 * As áreas também ficam todas no Tab: as setas são um atalho, não a única via.
 */
function teclaNaArea(ev: KeyboardEvent<HTMLButtonElement>, escolher: () => void) {
  if (ev.key === "Enter" || ev.key === " ") {
    // sem isto o botão ainda dispararia o clique dele; a escolha é uma só
    ev.preventDefault();
    escolher();
    return;
  }
  const avancar = ev.key === "ArrowDown" || ev.key === "ArrowRight";
  const voltar = ev.key === "ArrowUp" || ev.key === "ArrowLeft";
  if (!avancar && !voltar && ev.key !== "Home" && ev.key !== "End") return;
  const menu = ev.currentTarget.closest("[data-previa-menu]");
  if (!menu) return;
  const botoes = Array.from(menu.querySelectorAll<HTMLButtonElement>("[data-previa-area]"));
  const atual = botoes.indexOf(ev.currentTarget);
  if (atual < 0) return;
  ev.preventDefault();
  let destino: number;
  if (ev.key === "Home") destino = 0;
  else if (ev.key === "End") destino = botoes.length - 1;
  else destino = (atual + (avancar ? 1 : -1) + botoes.length) % botoes.length;
  botoes[destino]?.focus();
}

/**
 * A prévia clicável do CRM planejado: a plataforma em miniatura, com o menu do
 * modelo e uma tela de exemplo por área (dados fictícios do setor). Só mostra:
 * quem muda o modelo é quem a usa, e ela acompanha as props.
 *
 * O menu sai de `menuDaEmpresa`, a mesma função do menu de verdade, com o
 * rascunho no lugar do modelo aprovado. Abaixo de 900 px, a moldura é a de um
 * telefone, com o dock e o "Mais" da casca do celular.
 */
export function PreviaDoCRM({ areas, abreEm, etapas, setor, empresa }: PropsPreviaDoCRM) {
  const celular = useCelular();
  const menu = useMemo(() => menuDaEmpresa(true, { areas, abre_em: abreEm }), [areas, abreEm]);
  const exemplos = useMemo(() => exemplosDoSetor(setor), [setor]);

  // Mudou a tela inicial: a prévia mostra a nova. Mudaram só as áreas ou as etapas: a aberta fica.
  const [aberta, setAberta] = useState<string>(abreEm);
  const [abreAnterior, setAbreAnterior] = useState(abreEm);
  const [maisAberto, setMaisAberto] = useState(false);
  if (abreEm !== abreAnterior) {
    setAbreAnterior(abreEm);
    setAberta(abreEm);
    setMaisAberto(false);
  }

  const principais = useMemo(() => menu.blocos.flatMap((b) => b.areas), [menu]);
  const areaAberta = principais.find((a) => a.id === aberta) ?? menu.inicio;
  const botaoMais = useRef<HTMLButtonElement>(null);

  const base = useId();
  const idTitulo = `${base}-titulo`;
  const idMais = `${base}-mais`;
  const idGrupo = (id: string) => `${base}-grupo-${id}`;

  const escolher = (id: string) => {
    setAberta(id);
    if (maisAberto) {
      // a lista do "Mais" sai da tela com o foco dentro: ele volta ao botão (como no Esc),
      // que fica ativo, porque a área escolhida está no "Mais"
      setMaisAberto(false);
      botaoMais.current?.focus();
    }
  };

  const tela = (
    <TelaDeExemplo
      area={areaAberta}
      exemplos={exemplos}
      etapas={etapas}
      idTitulo={idTitulo}
      // no celular o selo do dock é só um ponto: o texto "Abre aqui" aparece na tela que abre primeiro
      abreAqui={celular && areaAberta.id === abreEm}
    />
  );

  const itemDoMenu = (area: Area) => {
    const Icone = area.icone;
    return (
      <li key={area.id}>
        <button
          type="button"
          className={s.item}
          data-testid={`previa-area-${area.id}`}
          data-previa-area=""
          aria-current={area.id === areaAberta.id ? "true" : undefined}
          onClick={() => escolher(area.id)}
          onKeyDown={(ev) => teclaNaArea(ev, () => escolher(area.id))}
        >
          <Icone className={s.itemIcone} aria-hidden="true" strokeWidth={1.5} />
          <span className={s.itemNome}>{area.rotulo}</span>
          {area.id === abreEm ? (
            <span className={s.selo} data-testid="previa-abre-aqui">
              Abre aqui
            </span>
          ) : null}
        </button>
      </li>
    );
  };

  const grupos = (blocos: BlocoDoMenu[]) =>
    blocos.map((bloco) =>
      // Bloco sem título (o Dashboard no topo do menu sem modelo): sem título vazio, como no menu lateral.
      bloco.titulo ? (
        <div key={bloco.id} className={s.grupo} role="group" aria-labelledby={idGrupo(bloco.id)} data-grupo={bloco.id}>
          <p id={idGrupo(bloco.id)} className={s.grupoTitulo}>
            {bloco.titulo}
          </p>
          <ul className={s.listaMenu}>{bloco.areas.map(itemDoMenu)}</ul>
        </div>
      ) : (
        <div key={bloco.id} className={s.grupo} data-grupo={bloco.id}>
          <ul className={s.listaMenu}>{bloco.areas.map(itemDoMenu)}</ul>
        </div>
      ),
    );

  if (celular) {
    const noDock = new Set(menu.dock.map((a) => a.id));
    const blocosDoMais = menu.blocos
      .map((b) => ({ ...b, areas: b.areas.filter((a) => !noDock.has(a.id)) }))
      .filter((b) => b.areas.length > 0);
    const abertaNoMais = !noDock.has(areaAberta.id);

    return (
      <div className={s.telefone} data-testid="modelo-previa" data-variante="celular">
        <div className={s.telefoneTela}>
          <div className={s.topoCelular} aria-hidden="true">
            <span className={s.topoEmpresa}>{nomeDaEmpresa(empresa)}</span>
            <span className={s.topoArea}>{maisAberto ? "Mais" : areaAberta.rotulo}</span>
          </div>
          <div className={s.conteudo}>
            {maisAberto ? (
              <ListaDoMais
                id={idMais}
                onFechar={() => {
                  setMaisAberto(false);
                  botaoMais.current?.focus();
                }}
              >
                {grupos(blocosDoMais)}
              </ListaDoMais>
            ) : (
              tela
            )}
          </div>
          <div className={s.dock} role="group" aria-label="Menu da prévia" data-previa-menu="">
            {menu.dock.map((area) => {
              const Icone = area.icone;
              return (
                <button
                  key={area.id}
                  type="button"
                  className={s.dockItem}
                  data-testid={`previa-area-${area.id}`}
                  data-previa-area=""
                  data-ativo={!maisAberto && area.id === areaAberta.id ? "" : undefined}
                  // com o "Mais" aberto, nenhum item do dock é o atual (nem na tela, nem no leitor)
                  aria-current={!maisAberto && area.id === areaAberta.id ? "true" : undefined}
                  onClick={() => escolher(area.id)}
                  onKeyDown={(ev) => teclaNaArea(ev, () => escolher(area.id))}
                >
                  <span className={s.dockCapsula}>
                    <Icone className={s.dockIcone} aria-hidden="true" strokeWidth={1.5} />
                    {area.id === abreEm ? (
                      // no dock não cabe o selo inteiro: um ponto, com o texto para o leitor de tela
                      <span className={s.ponto} data-testid="previa-abre-aqui">
                        <span className={s.sr}>Abre aqui</span>
                      </span>
                    ) : null}
                  </span>
                  <span className={s.dockRotulo}>{rotuloNoDock(area, menu)}</span>
                </button>
              );
            })}
            <button
              ref={botaoMais}
              type="button"
              className={s.dockItem}
              data-testid="previa-mais"
              data-ativo={maisAberto || abertaNoMais ? "" : undefined}
              aria-expanded={maisAberto}
              aria-controls={maisAberto ? idMais : undefined}
              onClick={() => setMaisAberto((v) => !v)}
            >
              <span className={s.dockCapsula}>
                <MoreHorizontal className={s.dockIcone} aria-hidden="true" strokeWidth={1.5} />
              </span>
              <span className={s.dockRotulo}>Mais</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={s.janela} data-testid="modelo-previa" data-variante="computador">
      <div className={s.barraJanela} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className={s.app}>
        <div className={s.menu} role="group" aria-label="Menu da prévia" data-previa-menu="">
          <p className={s.marca}>
            <span className={s.monograma} aria-hidden="true">
              {nomeDaEmpresa(empresa).charAt(0).toUpperCase()}
            </span>
            <span className={s.marcaNome}>{nomeDaEmpresa(empresa)}</span>
          </p>
          {grupos(menu.blocos)}
          {/* Configurações e Ajuda: só o desenho do rodapé, para a miniatura ser a plataforma inteira */}
          <ul className={`${s.listaMenu} ${s.rodape}`} aria-hidden="true">
            {menu.rodape.map((area) => {
              const Icone = area.icone;
              return (
                <li key={area.id} className={s.itemEnfeite}>
                  <Icone className={s.itemIcone} strokeWidth={1.5} />
                  <span className={s.itemNome}>{area.rotulo}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className={s.coluna}>
          <div className={s.topo} aria-hidden="true">
            {areaAberta.rotulo}
          </div>
          <div className={s.conteudo}>{tela}</div>
        </div>
      </div>
    </div>
  );
}

function TelaDeExemplo({
  area,
  exemplos,
  etapas,
  idTitulo,
  abreAqui,
}: {
  area: Area;
  exemplos: ExemplosDoSetor;
  etapas: string[];
  idTitulo: string;
  /** Mostra o selo "Abre aqui" ao lado do nome (no celular, na área que abre primeiro). */
  abreAqui: boolean;
}) {
  const Miniatura = MINIATURAS[area.id as AreaDoModelo];
  return (
    <section className={s.tela} data-testid="previa-tela" data-area={area.id} aria-labelledby={idTitulo}>
      <div className={s.telaCabeca}>
        {/* o selo fica fora do <p>: o nome da tela continua sendo só o nome da área */}
        <div className={s.telaNome}>
          <p id={idTitulo} className={s.telaTitulo}>
            {area.rotulo}
          </p>
          {abreAqui ? <span className={s.selo}>Abre aqui</span> : null}
        </div>
        <span className={s.ficticio}>Exemplo com dados fictícios</span>
      </div>
      <p className={s.telaDescricao}>{area.descricao}</p>
      {Miniatura ? (
        <div className={s.telaCorpo}>
          <Miniatura exemplos={exemplos} etapas={etapas} />
        </div>
      ) : null}
    </section>
  );
}

/** A lista do "Mais" dentro do telefone: as áreas que não couberam no dock, nos grupos do menu. */
function ListaDoMais({ id, onFechar, children }: { id: string; onFechar: () => void; children: ReactNode }) {
  const raiz = useRef<HTMLDivElement>(null);
  // Abriu a lista: o foco vai para a primeira área, como na folha "Mais" da casca.
  useEffect(() => {
    raiz.current?.querySelector<HTMLButtonElement>("[data-previa-area]")?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      id={id}
      ref={raiz}
      className={s.mais}
      data-previa-menu=""
      onKeyDown={(ev) => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        onFechar();
      }}
    >
      {children}
    </div>
  );
}
