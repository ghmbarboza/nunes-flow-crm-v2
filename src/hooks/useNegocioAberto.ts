import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

const PARAMETRO = "negocio";

/** Marca a entrada do histórico criada por `abrir`: só ela pode ser desfeita com o "voltar". */
export interface EstadoDoNegocioAberto {
  negocioNaJanela: true;
}

function veioDoAbrir(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as Partial<EstadoDoNegocioAberto>).negocioNaJanela === true;
}

/**
 * O negócio aberto na janela grande de Negócios mora na URL (`?negocio=<id>`):
 * recarregar reabre, o link funciona direto e o "voltar" do navegador fecha.
 */
export function useNegocioAberto(): {
  id: string | null;
  abrir: (id: string) => void;
  fechar: () => void;
} {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const id = searchParams.get(PARAMETRO) || null;
  // Entrada do histórico que já está sendo fechada. Esc e X quase juntos chamam
  // fechar duas vezes antes do popstate; o segundo navigate(-1) sairia de Negócios.
  const fechandoA = useRef<string | null>(null);
  // Saiu da entrada: solta a trava. O "avançar" volta à mesma chave e tem de poder fechar de novo.
  useEffect(() => {
    if (fechandoA.current !== location.key) fechandoA.current = null;
  }, [location.key]);

  const abrir = useCallback(
    (novoId: string) => {
      const atual = searchParams.get(PARAMETRO);
      // Clique duplo ou repetido: o mesmo negócio já está aberto, nada a empilhar.
      if (atual === novoId) return;
      // Copia os parâmetros para não perder o funil nem a vista.
      const proximos = new URLSearchParams(searchParams);
      proximos.set(PARAMETRO, novoId);
      if (atual) {
        // Troca de negócio com a janela aberta: substitui, para um "voltar" só fechar a janela.
        // Mantém o state de antes, que diz se a entrada veio do abrir.
        setSearchParams(proximos, { replace: true, state: location.state });
        return;
      }
      const estado: EstadoDoNegocioAberto = { negocioNaJanela: true };
      setSearchParams(proximos, { state: estado });
    },
    [location.state, searchParams, setSearchParams],
  );

  const fechar = useCallback(() => {
    if (fechandoA.current === location.key) return;
    fechandoA.current = location.key;
    // Aberto por aqui: voltar desfaz a entrada, e o "avançar" reabre.
    if (veioDoAbrir(location.state)) {
      navigate(-1);
      return;
    }
    // Link aberto direto: não há para onde voltar dentro do app, então só tira o parâmetro.
    const proximos = new URLSearchParams(searchParams);
    proximos.delete(PARAMETRO);
    setSearchParams(proximos, { replace: true });
  }, [location.key, location.state, navigate, searchParams, setSearchParams]);

  return { id, abrir, fechar };
}
