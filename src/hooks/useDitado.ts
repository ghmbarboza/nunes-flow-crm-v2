import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IDIOMA_DO_DITADO,
  TEXTOS_DO_DITADO,
  avisoDoErro,
  cortarNoLimite,
  juntarTexto,
  reconhecedorDoNavegador,
  textoDosResultados,
  type Reconhecedor,
} from "@/lib/ditado";

/** O ditado num campo controlado: o texto falado entra depois do que já estava escrito, e a pessoa envia. */
export interface Ditado {
  suportado: boolean;
  ouvindo: boolean;
  /** Começa a ouvir; ouvindo, pede para parar (o que já foi dito ainda chega). */
  alternar: () => void;
  /** Para na hora e descarta o que ainda chegaria (travar, fechar, esconder). */
  parar: () => void;
  aviso: string | null;
}

/** Sem o fim depois do `stop()` (o Safari às vezes não manda), o ditado se encerra sozinho. */
export const ESPERA_DO_FIM_MS = 3000;

export function useDitado({
  valor,
  aoMudar,
  max,
}: {
  valor: string;
  aoMudar: (texto: string) => void;
  /** O limite do campo: o `maxLength` não segura o texto posto por código. */
  max?: number;
}): Ditado {
  // Lido uma vez: a API, o contexto seguro e a permissão da página não mudam com a tela aberta.
  const Classe = useMemo(() => reconhecedorDoNavegador(), []);
  const [ouvindo, setOuvindo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  // Em ref: o reconhecedor chama de volta fora do render e precisa do valor de agora.
  const valorRef = useRef(valor);
  valorRef.current = valor;
  const aoMudarRef = useRef(aoMudar);
  aoMudarRef.current = aoMudar;
  const maxRef = useRef(max);
  maxRef.current = max;

  const ativo = useRef<Reconhecedor | null>(null);
  // Todos os textos que o reconhecedor atual escreveu (sem a base). Um só não basta: o
  // `onresult` é evento nativo, e o render de um parcial pode chegar depois do próximo.
  // Fica depois do fim: o render com o último texto pode chegar depois do erro.
  const escritos = useRef<Set<string>>(new Set());
  // O reconhecedor que já recebeu o `stop()` e o timer que encerra se o fim não vier.
  const paradaPedida = useRef<Reconhecedor | null>(null);
  const timerDoFim = useRef<number | undefined>(undefined);

  const limparTimer = useCallback(() => {
    window.clearTimeout(timerDoFim.current);
    timerDoFim.current = undefined;
  }, []);

  /** Solta o reconhecedor: o que ele ainda mandar é ignorado. */
  const encerrar = useCallback(
    (r: Reconhecedor, abortar: boolean) => {
      if (ativo.current !== r) return;
      ativo.current = null;
      paradaPedida.current = null;
      limparTimer();
      setOuvindo(false);
      if (abortar) {
        try {
          r.abort();
        } catch {
          /* já tinha parado */
        }
      }
    },
    [limparTimer],
  );

  const iniciar = useCallback(() => {
    if (!Classe || ativo.current) return;
    const base = valorRef.current;
    const limite = maxRef.current;
    // Campo cheio: não há onde pôr o falado.
    if (limite != null && base.length >= limite) {
      setAviso(TEXTOS_DO_DITADO.limite);
      return;
    }
    limparTimer();
    const r = new Classe();
    r.lang = IDIOMA_DO_DITADO;
    // Uma fala por toque; os parciais aparecem enquanto a pessoa fala.
    r.continuous = false;
    r.interimResults = true;
    let ultimo: string | null = null;
    r.onresult = (e) => {
      if (ativo.current !== r) return;
      const falado = textoDosResultados(e.results);
      // Resultado vazio não apaga o que já foi falado.
      if (!falado) return;
      let texto = juntarTexto(base, falado);
      const passou = limite != null && texto.length > limite;
      if (passou) texto = cortarNoLimite(texto, limite, base.replace(/[ \t]+$/, "").length);
      if (texto !== ultimo) {
        ultimo = texto;
        escritos.current.add(texto);
        aoMudarRef.current(texto);
      }
      if (passou) {
        // Para de propósito: o resto da fala não cabe.
        setAviso(TEXTOS_DO_DITADO.limite);
        encerrar(r, true);
      }
    };
    r.onerror = (e) => {
      if (ativo.current !== r) return;
      const a = avisoDoErro(e.error);
      if (!a) return; // silêncio: o fim chega e só para
      setAviso(a);
      encerrar(r, false);
    };
    // O fim não mexe no aviso: o "end" que vem depois do erro não apaga o que ele disse.
    r.onend = () => encerrar(r, false);
    ativo.current = r;
    paradaPedida.current = null;
    escritos.current = new Set();
    try {
      // Direto no clique, sem await antes: o iPhone só libera o microfone no gesto.
      r.start();
      setOuvindo(true);
    } catch {
      ativo.current = null;
      setAviso(TEXTOS_DO_DITADO.erro);
    }
  }, [Classe, encerrar, limparTimer]);

  const alternar = useCallback(() => {
    setAviso(null);
    const r = ativo.current;
    if (!r) {
      iniciar();
      return;
    }
    // Segundo toque com a parada já pedida (o Safari pode não mandar o fim): para na hora.
    if (paradaPedida.current === r) {
      encerrar(r, true);
      return;
    }
    try {
      r.stop();
    } catch {
      encerrar(r, true);
      return;
    }
    paradaPedida.current = r;
    limparTimer();
    timerDoFim.current = window.setTimeout(() => encerrar(r, true), ESPERA_DO_FIM_MS);
  }, [iniciar, encerrar, limparTimer]);

  const parar = useCallback(() => {
    // O painel que fecha com um aviso não o mostra de novo ao reabrir.
    setAviso(null);
    if (ativo.current) encerrar(ativo.current, true);
  }, [encerrar]);

  // O campo mudou sem ser pelo ditado (a pessoa editou ou enviou): para e fica a edição.
  // E o aviso some quando a pessoa digita.
  const valorVisto = useRef(valor);
  useEffect(() => {
    if (valor === valorVisto.current) return;
    valorVisto.current = valor;
    if (escritos.current.has(valor)) return; // veio do ditado, talvez um parcial atrasado
    if (ativo.current) encerrar(ativo.current, true);
    setAviso(null);
  }, [valor, encerrar]);

  // Página escondida (trocou de aba, bloqueou o celular): para sem esperar o fim.
  useEffect(() => {
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === "hidden" && ativo.current) encerrar(ativo.current, true);
    };
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    return () => document.removeEventListener("visibilitychange", aoMudarVisibilidade);
  }, [encerrar]);

  // Desmontar solta o microfone.
  useEffect(
    () => () => {
      window.clearTimeout(timerDoFim.current);
      const r = ativo.current;
      ativo.current = null;
      if (r) {
        try {
          r.abort();
        } catch {
          /* já tinha parado */
        }
      }
    },
    [],
  );

  return { suportado: !!Classe, ouvindo, alternar, parar, aviso };
}
