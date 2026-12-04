import {
  useCallback, useLayoutEffect, useRef, useState,
  type CSSProperties, type FocusEvent, type MouseEvent,
} from "react";
import { Link, useLocation } from "react-router-dom";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useSidebar } from "@/components/ui/sidebar";
import { useAuth } from "@/hooks/useAuth";
import { useOrganization } from "@/hooks/useSetup";
import { Marca } from "@/components/Marca";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { Avatar, BotaoIcone } from "@/components/via";
import { MenuDaConta } from "./MenuDaConta";
import { useModeloDoCRM } from "@/hooks/useModeloDoCRM";
import { alvoDoMenu } from "@/lib/assistente/roteiro";
import { areaDoCaminho, menuDaEmpresa, nomeDaEmpresa, type Area } from "./areas";
import s from "./Casca.module.css";

/** A dica do trilho, presa na janela à direita do item: o menu rola e recortaria uma dica de dentro dele. */
interface DicaFixa {
  rotulo: string;
  top: number;
  left: number;
}

type GatilhoDica = {
  onMouseEnter: (ev: MouseEvent<HTMLElement>) => void;
  onMouseLeave: () => void;
  onFocus: (ev: FocusEvent<HTMLElement>) => void;
  onBlur: () => void;
};

function focoDeTeclado(el: Element): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

/**
 * O menu lateral do computador (900 px ou mais): navy, 240 px, com a marca e o
 * botão de recolher em cima, os grupos das áreas, o rodapé (Configurações, só
 * admin, e Ajuda) e, no pé, a conta e o sino. No computador não há topo. O botão
 * da assistente mora no canto direito, fora do menu.
 *
 * Recolhido (`useSidebar().open === false`, o modo foco do WhatsApp faz isso)
 * vira um trilho de 72 px só com os ícones, com o nome na dica. Só a navegação
 * rola (tela baixa); a marca e a conta ficam. As dicas ficam presas na janela,
 * fora do recorte da rolagem.
 *
 * Cada item leva `id="menu-{area.id}"`, `data-menu-item` e `--i` (a ordem): a
 * chegada do onboarding anima a cascata por esses atributos e o tour mede os ids.
 */
export function MenuLateral() {
  const { open, setOpen } = useSidebar();
  const { isAdmin } = useAuth();
  const { pathname } = useLocation();
  const ativa = areaDoCaminho(pathname);
  const recolhido = !open;
  const { modelo, carregando } = useModeloDoCRM();
  const menu = menuDaEmpresa(isAdmin, modelo);
  const { rodape } = menu;
  // Enquanto a organização carrega, os grupos de cima esperam: quem tem modelo não vê o menu antigo piscar.
  const blocos = carregando ? [] : menu.blocos;

  const [dica, setDica] = useState<DicaFixa | null>(null);
  const esconder = useCallback(() => setDica(null), []);
  const gatilho = useCallback(
    (rotulo: string): GatilhoDica => {
      const mostrar = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        setDica({ rotulo, top: r.top + r.height / 2, left: r.right + 8 });
      };
      return {
        onMouseEnter: (ev) => mostrar(ev.currentTarget),
        onMouseLeave: esconder,
        onFocus: (ev) => {
          if (focoDeTeclado(ev.currentTarget)) mostrar(ev.currentTarget);
        },
        onBlur: esconder,
      };
    },
    [esconder],
  );

  // O fundo da área ativa é uma peça só, que desliza de um item para o outro na
  // troca de tela. Ela só ganha transição depois da primeira medida: abrir o app
  // não mostra o fundo voando do topo até o item.
  const navRef = useRef<HTMLElement>(null);
  const idAtiva = ativa?.id;
  const areasNaOrdem = [...blocos.flatMap((b) => b.areas), ...rodape];
  const assinatura = areasNaOrdem.map((a) => a.id).join(",");
  const indiceAtivo = areasNaOrdem.findIndex((a) => a.id === idAtiva);
  const [marcador, setMarcador] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [marcadorPronto, setMarcadorPronto] = useState(false);
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const medir = () => {
      const alvo = idAtiva ? nav.querySelector<HTMLElement>(`#menu-${idAtiva}`) : null;
      if (!alvo) {
        setMarcador(null);
        return;
      }
      // Em coordenadas do conteúdo da navegação: ela rola, e o marcador rola junto.
      const rn = nav.getBoundingClientRect();
      const ra = alvo.getBoundingClientRect();
      setMarcador({
        x: ra.left - rn.left + nav.scrollLeft,
        y: ra.top - rn.top + nav.scrollTop,
        w: ra.width,
        h: ra.height,
      });
    };
    medir();
    const quadro = requestAnimationFrame(() => setMarcadorPronto(true));
    if (typeof ResizeObserver === "undefined") return () => cancelAnimationFrame(quadro);
    const ro = new ResizeObserver(medir);
    ro.observe(nav);
    return () => {
      cancelAnimationFrame(quadro);
      ro.disconnect();
    };
  }, [idAtiva, recolhido, assinatura]);

  let ordem = 0;
  const item = (area: Area) => (
    <li key={area.id}>
      <ItemMenu
        area={area}
        ativo={ativa?.id === area.id}
        recolhido={recolhido}
        indice={ordem++}
        dica={recolhido ? gatilho(area.rotulo) : undefined}
      />
    </li>
  );

  return (
    <aside
      className={s.lado}
      data-identidade="via"
      data-recolhido={recolhido ? "" : undefined}
      data-testid="menu-lateral-lado"
    >
      <div className={s.ladoTopo}>
        {recolhido ? (
          <span className={s.monograma} aria-hidden="true">
            V
          </span>
        ) : (
          <Marca className={s.marca} testId="menu-marca" />
        )}
        <span className={s.ladoRecolher}>
          <BotaoIcone
            rotulo={recolhido ? "Abrir o menu" : "Recolher o menu"}
            variante="discreto"
            tamanho="compacto"
            sobrePalco
            semDica
            icone={recolhido ? <PanelLeftOpen size={18} strokeWidth={1.5} /> : <PanelLeftClose size={18} strokeWidth={1.5} />}
            aria-expanded={!recolhido}
            aria-controls="menu-lateral"
            onClick={() => setOpen(recolhido)}
            data-testid="menu-recolher"
          />
        </span>
      </div>

      <nav
        ref={navRef}
        id="menu-lateral"
        aria-label="Menu"
        aria-busy={carregando ? "true" : undefined}
        className={s.ladoNav}
        data-testid="menu-lateral"
        onScroll={dica ? esconder : undefined}
      >
        {marcador ? (
          <span
            className={s.marcador}
            data-pronto={marcadorPronto ? "" : undefined}
            aria-hidden="true"
            data-testid="menu-marcador"
            data-menu-marcador=""
            style={{
              "--m-x": `${marcador.x}px`,
              "--m-y": `${marcador.y}px`,
              "--m-w": `${marcador.w}px`,
              "--m-h": `${marcador.h}px`,
              "--i": Math.max(0, indiceAtivo),
            } as CSSProperties}
          />
        ) : null}
        {blocos.map((bloco) => {
          // Bloco sem título (o Dashboard no topo): sem h2 vazio e sem nome que aponta para o nada.
          // O espaço até o próximo grupo é o mesmo `gap` da navegação.
          if (!bloco.titulo) {
            return (
              <div key={bloco.id} className={s.ladoGrupo} data-testid={`menu-bloco-${bloco.id}`}>
                <ul className={s.ladoLista}>{bloco.areas.map(item)}</ul>
              </div>
            );
          }
          const idTitulo = `menu-grupo-${bloco.id}`;
          return (
            <div key={bloco.id} className={s.ladoGrupo} role="group" aria-labelledby={idTitulo}>
              <h2 id={idTitulo} className={recolhido ? s.sr : s.ladoTitulo}>
                {bloco.titulo}
              </h2>
              <ul className={s.ladoLista}>{bloco.areas.map(item)}</ul>
            </div>
          );
        })}

        <div className={s.ladoPe}>
          <ul className={s.ladoLista}>{rodape.map(item)}</ul>
        </div>
      </nav>

      {/* A conta e o sino moram no pé do menu: no computador não há barra de topo. */}
      <div id="lado-conta" className={s.ladoConta}>
        <ContaNoMenu recolhido={recolhido} dica={recolhido ? gatilho("Sua conta") : undefined} />
        <span className={s.ladoSino} {...(recolhido ? gatilho("Notificações") : {})}>
          <NotificationBell lado="direita" />
        </span>
      </div>

      {dica ? (
        <span
          className={s.dicaFixa}
          style={{ top: dica.top, left: dica.left }}
          aria-hidden="true"
          data-testid="menu-dica"
        >
          {dica.rotulo}
        </span>
      ) : null}
    </aside>
  );
}

function ItemMenu({
  area,
  ativo,
  recolhido,
  indice,
  dica,
}: {
  area: Area;
  ativo: boolean;
  recolhido: boolean;
  indice: number;
  dica?: GatilhoDica;
}) {
  const Icone = area.icone;
  return (
    <Link
      to={area.caminho}
      id={`menu-${area.id}`}
      className={s.item}
      aria-current={ativo ? "page" : undefined}
      data-menu-item=""
      // Todo item é alvo do cursor da assistente: ele abre a tela que a pessoa pediu.
      data-assistente-alvo={alvoDoMenu(area.id)}
      style={{ "--i": indice } as CSSProperties}
      {...dica}
    >
      <Icone className={s.itemIcone} aria-hidden="true" strokeWidth={1.5} />
      <span className={recolhido ? s.sr : s.itemNome}>{area.rotulo}</span>
    </Link>
  );
}

/** A conta no pé do menu: avatar, nome e empresa. Abre o menu da conta para cima (ao lado, no trilho). */
function ContaNoMenu({ recolhido, dica }: { recolhido: boolean; dica?: GatilhoDica }) {
  const { profile, isAdmin } = useAuth();
  const { data: organizacao } = useOrganization();
  const nome = profile?.full_name?.trim() || "Você";
  const meta = `${isAdmin ? "Admin" : "Equipe"} · ${nomeDaEmpresa(organizacao?.name)}`;

  return (
    <div className={s.contaLado}>
      <MenuDaConta lado={recolhido ? "right" : "top"} alinhamento={recolhido ? "end" : "start"} prefixo="menu">
        <button
          type="button"
          className={s.contaLadoBotao}
          aria-label={recolhido ? `Conta de ${nome}` : undefined}
          data-testid="menu-conta"
          {...dica}
        >
          <Avatar nome={nome} src={profile?.avatar_url} tamanho="p" tom="ciano" />
          {recolhido ? null : (
            <span className={s.contaLadoTexto}>
              <span className={s.contaLadoNome}>{nome}</span>
              <span className={s.contaLadoMeta}>{meta}</span>
            </span>
          )}
        </button>
      </MenuDaConta>
    </div>
  );
}
