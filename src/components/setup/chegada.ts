import { useCallback, useEffect, useRef, type MouseEvent } from "react";

/**
 * Logo depois de montar, a tela ignora cliques por este tempo. Ela entra no
 * lugar do botão que a pessoa acabou de clicar na tela anterior, e a segunda
 * batida de um duplo clique cairia num controle dela: "Começar do zero" na
 * tela dos dados (pula a importação). Medido no navegador, em vários tamanhos
 * de janela. É o mesmo tempo da guarda que a TelaCanal já tinha.
 */
export const GUARDA_DA_CHEGADA_MS = 1000;

/**
 * O `onClickCapture` para a seção da tela: durante a guarda, cancela os cliques
 * (os links, os botões, o envio de formulário pelo Enter). Os controles não
 * mudam de cara nem ganham `disabled`: o leitor de tela os diria indisponíveis.
 * Com `ligada` falso (a tela abriu numa reabertura, sem clique antes), não segura nada.
 */
export function useGuardaDaChegada(ligada = true): (e: MouseEvent) => void {
  const chegando = useRef(ligada);
  useEffect(() => {
    chegando.current = ligada;
    if (!ligada) return;
    const id = setTimeout(() => {
      chegando.current = false;
    }, GUARDA_DA_CHEGADA_MS);
    return () => clearTimeout(id);
    // Só na montagem: a guarda é da chegada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return useCallback((e: MouseEvent) => {
    if (!chegando.current) return;
    e.preventDefault();
    e.stopPropagation();
  }, []);
}
