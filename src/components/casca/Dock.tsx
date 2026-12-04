import { useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useModeloDoCRM } from "@/hooks/useModeloDoCRM";
import { alvoDoDock } from "@/lib/assistente/roteiro";
import { areaDoCaminho, menuDaEmpresa, rotuloNoDock } from "./areas";
import { MenuMais } from "./MenuMais";
import s from "./Casca.module.css";

/**
 * O dock do celular (< 900 px): 4 áreas do dia a dia e "Mais", que abre o
 * menu inteiro numa folha de baixo. Some no computador (o menu lateral cobre).
 * Ids `dock-{area.id}` e `dock-mais`: o tour mede por eles. O nome de cada
 * item é o rótulo curto que aparece ("Início", "Conversas").
 */
export function Dock() {
  const { pathname } = useLocation();
  const ativa = areaDoCaminho(pathname);
  const { isAdmin } = useAuth();
  const { modelo, carregando } = useModeloDoCRM();
  const menu = menuDaEmpresa(isAdmin, modelo);
  // Enquanto a organização carrega, os atalhos esperam (o "Mais" fica): sem piscar o dock antigo.
  const atalhos = carregando ? [] : menu.dock;
  const [maisAberto, setMaisAberto] = useState(false);
  const botaoMais = useRef<HTMLButtonElement>(null);
  const foraDoDock = !carregando && !!ativa && !menu.dock.some((a) => a.id === ativa.id);

  return (
    <>
      <nav
        className={s.dock}
        aria-label="Atalhos"
        aria-busy={carregando ? "true" : undefined}
        data-identidade="via"
        data-testid="dock"
      >
        {atalhos.map((area) => {
          const Icone = area.icone;
          const ativo = ativa?.id === area.id;
          return (
            <Link
              key={area.id}
              to={area.caminho}
              id={`dock-${area.id}`}
              // Todo atalho é alvo do cursor da assistente. O "Mais" não: sem o item à vista, o cursor vai pela rota.
              data-assistente-alvo={alvoDoDock(area.id)}
              className={s.dockItem}
              aria-current={ativo ? "page" : undefined}
            >
              <span className={s.dockCapsula} aria-hidden="true">
                <Icone strokeWidth={1.5} />
              </span>
              {/* o nome acessível é o rótulo que se vê (WCAG 2.5.3) */}
              <span className={s.dockRotulo}>{rotuloNoDock(area, menu)}</span>
            </Link>
          );
        })}
        <button
          ref={botaoMais}
          type="button"
          id="dock-mais"
          className={s.dockItem}
          data-ativo={foraDoDock ? "" : undefined}
          aria-haspopup="dialog"
          aria-expanded={maisAberto}
          onClick={() => setMaisAberto(true)}
        >
          <span className={s.dockCapsula} aria-hidden="true">
            <MoreHorizontal strokeWidth={1.5} />
          </span>
          <span className={s.dockRotulo}>Mais</span>
        </button>
      </nav>
      {maisAberto ? (
        <MenuMais
          onFechar={(voltarFoco) => {
            setMaisAberto(false);
            if (voltarFoco) botaoMais.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}
