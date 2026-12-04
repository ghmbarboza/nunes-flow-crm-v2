import { useEffect, useRef, type KeyboardEvent as TecladoReact } from "react";
import { Link, useLocation } from "react-router-dom";
import { X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { BotaoIcone } from "@/components/via";
import { useModeloDoCRM } from "@/hooks/useModeloDoCRM";
import { areaDoCaminho, menuDaEmpresa } from "./areas";
import s from "./Casca.module.css";

const FOCAVEIS = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A folha de baixo do "Mais" (celular): o menu inteiro em lista, sobre o véu.
 * Modal: Esc e o véu fecham, o Tab fica preso na folha, o foco entra no
 * primeiro item e volta ao "Mais" ao fechar (o Dock cuida da volta).
 */
export function MenuMais({ onFechar }: { onFechar: (voltarFoco?: boolean) => void }) {
  const { isAdmin } = useAuth();
  const { pathname } = useLocation();
  const ativa = areaDoCaminho(pathname);
  const folha = useRef<HTMLDivElement>(null);
  const caminhoInicial = useRef(pathname);

  const { modelo, carregando } = useModeloDoCRM();
  const menu = menuDaEmpresa(isAdmin, modelo);
  // Enquanto a organização carrega, só o rodapé, como no menu lateral e no dock:
  // quem tem modelo não vê o menu antigo piscar.
  const blocos = [...(carregando ? [] : menu.blocos), { id: "rodape", titulo: null, areas: menu.rodape }].filter(
    (b) => b.areas.length > 0,
  );
  const chaveDosBlocos = blocos.map((b) => `${b.id}:${b.areas.map((a) => a.id).join(",")}`).join("|");

  // O foco entra no primeiro item ao abrir. E, se os blocos mudam com a folha aberta
  // (o modelo chegou), o item focado pode sumir e levar o foco para fora da folha,
  // onde o Esc e a trava do Tab não valem: ele volta para o primeiro item.
  useEffect(() => {
    const el = folha.current;
    if (!el) return;
    const ativo = document.activeElement;
    if (ativo && ativo !== document.body && el.contains(ativo)) return;
    el.querySelector<HTMLElement>("a[href]")?.focus();
  }, [chaveDosBlocos]);

  // Trocou de rota (um item foi escolhido): a folha fecha sem roubar o foco.
  useEffect(() => {
    if (pathname !== caminhoInicial.current) onFechar(false);
  }, [pathname, onFechar]);

  const teclado = (e: TecladoReact<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onFechar(true);
      return;
    }
    if (e.key !== "Tab" || !folha.current) return;
    const lista = Array.from(folha.current.querySelectorAll<HTMLElement>(FOCAVEIS));
    if (lista.length === 0) return;
    const primeiro = lista[0];
    const ultimo = lista[lista.length - 1];
    if (e.shiftKey && document.activeElement === primeiro) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primeiro.focus();
    }
  };

  return (
    <div className={s.mais} data-identidade="via">
      <div className={s.maisVeu} aria-hidden="true" onClick={() => onFechar(true)} data-testid="menu-mais-veu" />
      <div
        ref={folha}
        className={s.maisFolha}
        role="dialog"
        aria-modal="true"
        aria-labelledby="menu-mais-titulo"
        onKeyDown={teclado}
        data-testid="menu-mais"
      >
        <div className={s.maisCabeca}>
          <h2 id="menu-mais-titulo" className={s.maisTitulo}>
            Menu
          </h2>
          <BotaoIcone
            rotulo="Fechar o menu"
            variante="discreto"
            semDica
            icone={<X size={20} strokeWidth={1.5} />}
            onClick={() => onFechar(true)}
          />
        </div>
        <div className={s.maisCorpo} aria-busy={carregando ? "true" : undefined}>
          {blocos.map((bloco) => (
            <section
              key={bloco.id}
              className={s.maisGrupo}
              // Só o rodapé ganha nome sem título; o bloco do Dashboard no topo fica sem nome, como no menu lateral.
              aria-label={bloco.titulo ?? (bloco.id === "rodape" ? "Conta e ajuda" : undefined)}
              data-testid={`menu-mais-bloco-${bloco.id}`}
            >
              {bloco.titulo ? <h3 className={s.maisGrupoTitulo}>{bloco.titulo}</h3> : null}
              <ul className={s.ladoLista}>
                {bloco.areas.map((area) => {
                  const Icone = area.icone;
                  return (
                    <li key={area.id}>
                      <Link
                        to={area.caminho}
                        className={s.maisItem}
                        aria-current={ativa?.id === area.id ? "page" : undefined}
                        onClick={() => {
                          if (ativa?.id === area.id) onFechar(false);
                        }}
                      >
                        <Icone className={s.itemIcone} aria-hidden="true" strokeWidth={1.5} />
                        <span className={s.maisItemTexto}>
                          <span className={s.maisItemNome}>{area.rotulo}</span>
                          <span className={s.maisItemDescricao}>{area.descricao}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
