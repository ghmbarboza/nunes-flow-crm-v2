import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { FatosPanel } from "@/components/settings/ai/ConhecimentoPanel";
import { fatoValido, type EstadoDoFatoSugerido, type FatoSugerido } from "@/lib/assistente/propostas";

/**
 * O fato que a assistente sugeriu, lido do state da navegação, com a chave
 * (location.key) da navegação que o trouxe: outra navegação, outro formulário.
 */
export interface SugestaoDeFato {
  fato: FatoSugerido;
  chave: string;
}

/**
 * Lê o fato do state da navegação a cada location.key e apaga o state do
 * histórico na hora: recarregar ou voltar não preenche de novo (e não duplica o
 * fato). Só o state conta: parâmetro de URL nunca preenche nada. Não desenha nada.
 */
export function LeitorDoFatoSugerido({ aoLer }: { aoLer: (s: SugestaoDeFato) => void }) {
  const { key, state, pathname, search } = useLocation();
  const navegar = useNavigate();
  const aoLerRef = useRef(aoLer);
  aoLerRef.current = aoLer;

  useEffect(() => {
    const fato = fatoValido((state as Partial<EstadoDoFatoSugerido> | null)?.fatoSugerido);
    if (!fato) return;
    navegar(pathname + search, { replace: true, state: null });
    aoLerRef.current({ fato, chave: key });
  }, [key, state, pathname, search, navegar]);

  return null;
}

const NOTA = "Sugerido pela assistente. Confira e clique em Salvar fato.";

/**
 * Conhecimento › Fatos com o formulário preenchido pelo fato sugerido, quando
 * houver, e a nota em cima. Salvar ou cancelar chama `aoTerminar` (a nota some).
 */
export function FatosDaAssistente({ sugestao, aoTerminar }: { sugestao: SugestaoDeFato | null; aoTerminar: () => void }) {
  if (!sugestao) return <FatosPanel key="sem-sugestao" />;
  const { fato, chave } = sugestao;
  return (
    <FatosPanel
      // A chave da navegação: um fato novo remonta o formulário com ele.
      key={chave}
      inicial={{ title: fato.titulo, fact: fato.texto, question: fato.pergunta ?? "" }}
      nota={{ texto: NOTA, aviso: fato.aviso }}
      aoSalvar={aoTerminar}
      aoCancelar={aoTerminar}
    />
  );
}
