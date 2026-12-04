import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/** O que a janela de formulário avisa ao salvar. `desde` é o `Date.now()` de antes de gravar. */
export type Salvo = { id: string; criado: boolean; desde: number };

type Opcoes<T> = {
  /** Todos os registros carregados, sem os filtros da tela: é onde o salvo é procurado. */
  todos: readonly T[] | undefined;
  /** O `dataUpdatedAt` da consulta de `todos`: quando passa do `desde`, a lista já tem o salvo. */
  versao: number;
  /** Os que estão na tela, com a busca e os filtros. */
  visiveis: readonly T[];
  chave: (registro: T) => string;
  /** O aviso quando o salvo não aparece na tela. `null` quando ele não está nem em `todos`. */
  avisoSeEscondido: (registro: T | null, salvo: Salvo) => string;
};

/** Sem recarga nesse tempo (consulta parada, sem rede), decide com o que tem. */
export const ESPERA_MAXIMA = 4000;
/** O brilho da linha salva dura o mesmo que a animação da Tabela (`acendeLinha`). */
export const DURACAO_DO_DESTAQUE = 2400;

type Pendente = { salvo: Salvo; venceu: boolean };

/**
 * A regra dos avisos de Vendas (19/11): depois de salvar numa janela, o aviso de sucesso
 * só aparece quando o resultado não aparece na tela. Se a linha salva está na lista com
 * os filtros de agora, a lista a destaca e rola até ela; se o filtro a esconde, avisa.
 *
 * A decisão espera a consulta recarregar depois do `desde` (a `versao` passa dele): com
 * os dados de antes, a linha mudada ainda estaria no filtro antigo. Serve para mutação que
 * espera o refetch e para a que não espera, e para array recriado a cada render.
 */
export function useResultadoNaLista<T>(opcoes: Opcoes<T>): {
  marcar: (salvo: Salvo) => void;
  /** A chave da linha a destacar agora; some sozinha em 2,4 s. */
  destaque: string | null;
} {
  const { todos, versao, visiveis } = opcoes;
  const atual = useRef(opcoes);
  atual.current = opcoes;
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  const [destaque, setDestaque] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const destaqueAgora = useRef<string | null>(null);
  destaqueAgora.current = destaque;

  // Dois salvos seguidos ficam na fila: cada um é decidido, nenhum some.
  const marcar = useCallback((salvo: Salvo) => {
    setPendentes((fila) => [...fila.filter((p) => p.salvo.id !== salvo.id), { salvo, venceu: false }]);
  }, []);

  const aguardando = pendentes.some((p) => !p.venceu);
  useEffect(() => {
    if (!aguardando) return;
    const relogio = window.setTimeout(
      () => setPendentes((fila) => fila.map((p) => ({ ...p, venceu: true }))),
      ESPERA_MAXIMA,
    );
    return () => window.clearTimeout(relogio);
  }, [aguardando]);

  useEffect(() => {
    if (pendentes.length === 0) return;
    const prontos = pendentes.filter((p) => p.venceu || versao >= p.salvo.desde);
    if (prontos.length === 0) return;
    const { chave, avisoSeEscondido } = atual.current;
    let ultimoVisivel: string | null = null;
    for (const { salvo } of prontos) {
      const registro = todos?.find((r) => chave(r) === salvo.id) ?? null;
      if (registro && visiveis.some((r) => chave(r) === salvo.id)) ultimoVisivel = salvo.id;
      else toast.success(avisoSeEscondido(registro, salvo));
    }
    setPendentes((fila) => fila.filter((p) => !prontos.includes(p)));
    if (!ultimoVisivel) return;
    const id = ultimoVisivel;
    const acender = () => {
      setDestaque(id);
      setVez((v) => v + 1);
    };
    // O mesmo id ainda aceso: apaga e acende de novo, para o brilho e a rolagem recomeçarem.
    if (destaqueAgora.current === id) {
      setDestaque(null);
      window.setTimeout(acender, 0);
    } else acender();
  }, [pendentes, todos, versao, visiveis]);

  useEffect(() => {
    if (vez === 0) return;
    const relogio = window.setTimeout(() => setDestaque(null), DURACAO_DO_DESTAQUE);
    return () => window.clearTimeout(relogio);
  }, [vez]);

  return { marcar, destaque };
}
