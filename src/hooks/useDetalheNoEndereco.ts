import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CONSULTA_DO_CELULAR } from "@/components/via";

type Opcoes = {
  /** Parâmetros que pertencem ao item anterior e saem ao trocar (o `mensagem` da conversa). */
  limparAoTrocar?: readonly string[];
};

function noCelular(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(CONSULTA_DO_CELULAR).matches
  );
}

/**
 * O item aberto ao lado da lista (a conversa, o e-mail), guardado no endereço: o link abre
 * direto e recarregar mantém. No celular o detalhe ocupa a tela inteira, então abrir a partir
 * da lista cria um passo no histórico e o "voltar" do navegador volta para a lista. No
 * computador a lista fica à vista: trocar de item só troca o endereço, sem encher o histórico.
 */
export function useDetalheNoEndereco(
  parametro: string,
  opcoes: Opcoes = {},
): { aberto: string | null; abrir: (id: string) => void; fechar: () => void } {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  // As opções vêm de um ref: array literal a cada render não recria o abrir e o fechar.
  const limpar = useRef(opcoes.limparAoTrocar);
  limpar.current = opcoes.limparAoTrocar;
  const aberto = params.get(parametro) || null;
  // A marca no state diz que este passo do histórico foi criado pela lista: aí o "Voltar"
  // da tela é o mesmo que o do navegador. Sem ela (link direto), voltar só tira o item.
  const marca = `detalheDaLista:${parametro}`;
  const estado = location.state as Record<string, unknown> | null;
  const criadoPelaLista = typeof estado === "object" && estado !== null && Boolean(estado[marca]);

  // Entre o navigate(-1) e a chegada do endereço anterior, o item ainda parece aberto: um
  // segundo toque no "Voltar" sairia da tela. O ref segura até o endereço mudar.
  const saindo = useRef(false);
  useEffect(() => {
    saindo.current = false;
  }, [location.key]);

  const abrir = useCallback(
    (id: string) => {
      if (id === aberto) return;
      const proximos = new URLSearchParams(params);
      proximos.set(parametro, id);
      for (const p of limpar.current ?? []) proximos.delete(p);
      // Só abrir a partir da lista cria passo. Com um item já aberto, trocar só troca o passo
      // atual (e a marca dele fica): o "Voltar" continua levando à lista, não ao item anterior.
      if (noCelular() && !aberto) setParams(proximos, { state: { [marca]: true } });
      else setParams(proximos, { replace: true, state: location.state });
    },
    [aberto, params, parametro, setParams, location.state, marca],
  );

  const fechar = useCallback(() => {
    if (!aberto || saindo.current) return;
    if (criadoPelaLista) {
      saindo.current = true;
      navigate(-1);
      return;
    }
    const proximos = new URLSearchParams(params);
    proximos.delete(parametro);
    for (const p of limpar.current ?? []) proximos.delete(p);
    setParams(proximos, { replace: true, state: location.state });
  }, [aberto, criadoPelaLista, location.state, navigate, params, parametro, setParams]);

  return { aberto, abrir, fechar };
}
