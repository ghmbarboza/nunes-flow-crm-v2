import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  cx,
  DURACAO_VOO_LONGO_MS,
  esperarElemento,
  medirSimbolo,
  movimentoReduzido,
  useVooSimbolo,
  type Classes,
} from "@/components/via";
import { useTour } from "./tour/TourProvider";
import estilos from "./Chegada.module.css";

const s = estilos as Classes<"moldura" | "fechada" | "abre">;

type Revelacao = "0" | "abre" | "ok";

/** Depois de abrir: o guia sai para a 1ª parada (o balão vem 800 ms depois, aos ~2000 ms). */
const GUIA_SAI_MS = 1200;
const ABERTA_MS = 1100;

export interface EstadoChegada {
  chegada?: boolean;
}

/**
 * A chegada do onboarding: a plataforma abre a partir do canto onde o símbolo pousa.
 *
 * Vindo do fim do onboarding (`navigate("/dashboard", { state: { chegada: true } })`)
 * com o símbolo em voo, a moldura monta fechada (só o círculo do canto), o tour começa
 * com o guia escondido na casa dele, o símbolo voa 950 ms até o guia e, quando pousa,
 * os dois cruzam como no onboarding: o símbolo desvanece e o rosto do guia entra no
 * lugar dele em 240 ms (Tour.module.css, `.oculto`); a moldura abre do canto
 * (1,05 s), o menu entra em cascata e o guia sai para a 1ª parada. Enquanto está
 * fechada, a moldura fica `inert` (o Tab não entra no que ainda não aparece).
 *
 * Sem `state.chegada`, sem símbolo em voo ou com movimento reduzido: a plataforma
 * aparece aberta, e o símbolo, se existir, é solto. O `state` da rota é limpo para
 * recarregar não repetir a chegada.
 */
export function Chegada({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const voo = useVooSimbolo();
  const tour = useTour();

  const [comVoo] = useState(
    () => (location.state as EstadoChegada | null)?.chegada === true && voo.ativo && !movimentoReduzido(),
  );
  const [rev, setRev] = useState<Revelacao>(comVoo ? "0" : "ok");
  const [anuncio, setAnuncio] = useState("");

  const refs = useRef({ voo, tour, location, navigate });
  refs.current = { voo, tour, location, navigate };

  useEffect(() => {
    const { location: loc, navigate: nav, voo: v, tour: t } = refs.current;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (fn: () => void, ms: number) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };
    let cancelado = false;

    if ((loc.state as EstadoChegada | null)?.chegada) {
      nav(`${loc.pathname}${loc.search}${loc.hash}`, { replace: true, state: null });
    }

    if (!comVoo) {
      // aberta desde o começo; o símbolo que ainda estiver na tela sai
      if (v.ativo) v.soltar();
      return;
    }

    const abrir = () => {
      setRev("abre");
      setAnuncio("A sua plataforma está pronta.");
      later(() => setRev("ok"), ABERTA_MS);
      later(() => refs.current.tour.liberarGuia(), GUIA_SAI_MS);
    };

    const chegar = async () => {
      // o guia nasce na casa dele (o canto), escondido: é para ele que o símbolo voa
      t.iniciar({ chegada: true });
      const el = await esperarElemento("tour-guia");
      if (cancelado) return;
      const alvo = el ? medirSimbolo(el) : null;
      if (!alvo) {
        refs.current.voo.soltar();
        refs.current.tour.revelarGuia();
        setRev("ok");
        refs.current.tour.liberarGuia();
        return;
      }
      // o guia de 44 px cresce para 52 na casa: o símbolo pousa no tamanho que ele mostra
      await refs.current.voo.voar(
        { ...alvo, tamanho: Math.max(alvo.tamanho, 52) },
        { estado: "acordada", duracaoMs: DURACAO_VOO_LONGO_MS },
      );
      if (cancelado) return;
      // A troca cruza, no mesmo passo: o símbolo desvanece (200 ms) e o rosto do guia entra (240 ms).
      refs.current.voo.soltar({ desvanecer: true });
      refs.current.tour.revelarGuia();
      abrir();
    };
    void chegar();

    return () => {
      cancelado = true;
      timers.forEach(clearTimeout);
      // desmontou no meio: nada fica preso fechado nem com o símbolo na tela
      if (refs.current.voo.ativo) refs.current.voo.soltar();
      refs.current.tour.revelarGuia();
      refs.current.tour.liberarGuia();
    };
    // Só na montagem: o resto é lido pelos refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div
        className={cx(s.moldura, rev === "0" && s.fechada, rev === "abre" && s.abre)}
        data-revelacao={rev}
        data-testid="chegada"
        {...(rev === "0" ? { inert: "" } : {})}
      >
        {children}
      </div>
      <p className="sr-only" aria-live="polite">
        {anuncio}
      </p>
    </>
  );
}
