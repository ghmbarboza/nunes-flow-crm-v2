import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import {
  Botao,
  Simbolo,
  medirSimbolo,
  movimentoReduzido,
  rolarAteEMedir,
  useVooSimbolo,
  type EstadoSimbolo,
} from "@/components/via";
import { useImportacaoEmSegundoPlano } from "@/hooks/useImportacaoEmSegundoPlano";
import s from "./Despertar.module.css";

/** Id do símbolo de 144: o alvo de um voo que chegue e o ponto de partida do voo até a conversa. */
export const ID_SIMBOLO_DESPERTAR = "despertar-simbolo";
const ID_BOTAO = "despertar-botao";

/**
 * dorme (sem viajante: o símbolo daqui começa cinza) · chega (o viajante ainda voa) ·
 * acende (o halo acende) · fala (o título entra letra por letra) · fim (texto e botão) ·
 * sai (o texto apaga antes do voo até a conversa).
 */
export type FaseDespertar = "dorme" | "chega" | "acende" | "fala" | "fim" | "sai";

/** Tempos do dossiê (B4). Com movimento reduzido, fala em 0 e fim em 40 ms. */
export const TEMPOS_DESPERTAR = { dorme: 600, fala: 750, fim: 2400, sai: 180, mira: 60 } as const;

export const TITULO_DESPERTAR = "Oi! Eu sou a sua assistente.";
const SUB_CONECTADO = "O canal já está conectado. Agora quero conhecer o seu negócio e montar o CRM do seu jeito.";
const SUB_IMPORTANDO = "Enquanto os seus dados chegam, quero conhecer o seu negócio e montar o CRM do seu jeito.";
const SUB_PADRAO = "Quero conhecer o seu negócio e montar o CRM do seu jeito. Depois, ligamos o canal de atendimento.";

/** As letras do título, cada uma com o atraso do dossiê (120 ms + 38 ms por letra). */
const PALAVRAS = (() => {
  let i = 0;
  return TITULO_DESPERTAR.split(" ").map((palavra) => ({
    palavra,
    letras: Array.from(palavra).map((ch) => ({ ch, atraso: 120 + i++ * 38 })),
  }));
})();

/** Temporizadores que morrem com a tela; `geracao` muda a cada `limpar` (o "Pular animação"). */
function useTemporizadores() {
  const lista = useRef(new Set<ReturnType<typeof setTimeout>>());
  const gen = useRef(0);
  const api = useRef({
    depois(fn: () => void, ms: number) {
      const t = setTimeout(() => {
        lista.current.delete(t);
        fn();
      }, ms);
      lista.current.add(t);
    },
    limpar() {
      lista.current.forEach(clearTimeout);
      lista.current.clear();
      gen.current += 1;
    },
    geracao: () => gen.current,
  }).current;
  useEffect(() => () => api.limpar(), [api]);
  return api;
}

export interface PropsDespertar {
  /** O canal já está conectado (conta antiga, que passou pelo canal antes): muda o subtítulo. */
  conectado: boolean;
  onContinuar(): void;
  /**
   * Aberta pelo "Voltar" da barra: a apresentação já foi vista. O botão aparece na hora e diz
   * "Seguir", porque leva de volta para onde a pessoa estava, que pode não ser a conversa.
   */
  revisao?: boolean;
}

/**
 * "Oi! Eu sou a sua assistente." (dossiê B4): o Símbolo de 144 px com o halo, o
 * título letra por letra e o convite para a conversa. É a primeira tela do
 * onboarding: quem chega de Criar conta traz o símbolo em voo, que pousa aqui.
 * Sem viajante (o Refazer, uma reabertura), o símbolo daqui começa dormindo e acende.
 */
export function EtapaDespertar({ conectado, onContinuar, revisao = false }: PropsDespertar) {
  const voo = useVooSimbolo();
  const vooRef = useRef(voo);
  vooRef.current = voo;
  const t = useTemporizadores();
  // Os dados que a pessoa trouxe chegam nesta aba enquanto ela conversa.
  const importando = useImportacaoEmSegundoPlano().estado.fase === "rodando";
  const [fase, setFase] = useState<FaseDespertar>(() =>
    revisao && !voo.ativo ? "fim" : voo.ativo ? "chega" : movimentoReduzido() ? "acende" : "dorme",
  );

  const despertar = useCallback(() => {
    const mov = !movimentoReduzido();
    setFase("acende");
    t.depois(() => setFase("fala"), mov ? TEMPOS_DESPERTAR.fala : 0);
    t.depois(() => {
      setFase("fim");
      t.depois(() => document.getElementById(ID_BOTAO)?.focus({ preventScroll: true }), 60);
    }, mov ? TEMPOS_DESPERTAR.fim : 40);
  }, [t]);

  useEffect(() => {
    // Revista pelo "Voltar": já começa no fim, sem apresentar de novo.
    if (revisao && !vooRef.current.ativo) return;
    if (!vooRef.current.ativo) {
      if (movimentoReduzido()) despertar();
      else t.depois(despertar, TEMPOS_DESPERTAR.dorme);
      return;
    }
    const rodada = t.geracao();
    t.depois(() => {
      void (async () => {
        const alvo = await rolarAteEMedir(ID_SIMBOLO_DESPERTAR);
        // "Pular animação" durante a rolagem: o pulo já soltou o símbolo e foi ao fim.
        if (t.geracao() !== rodada) return;
        if (alvo) await vooRef.current.voar(alvo, { estado: "acordada" });
        if (t.geracao() !== rodada) return;
        vooRef.current.soltar();
        despertar();
      })();
    }, TEMPOS_DESPERTAR.mira);
    // só na montagem: a chegada é uma só
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pular = () => {
    t.limpar();
    vooRef.current.soltar();
    setFase("fim");
    t.depois(() => document.getElementById(ID_BOTAO)?.focus({ preventScroll: true }), 60);
  };

  // Um clique só: o segundo (inclusive com movimento reduzido, que segue na hora) avançaria de novo.
  const saiu = useRef(false);
  const continuar = () => {
    if (saiu.current) return;
    saiu.current = true;
    if (movimentoReduzido()) {
      onContinuar();
      return;
    }
    t.limpar();
    setFase("sai");
    t.depois(() => {
      const ponto = medirSimbolo(ID_SIMBOLO_DESPERTAR);
      if (ponto) vooRef.current.pousar(ponto, "acordada");
      onContinuar();
    }, TEMPOS_DESPERTAR.sai);
  };

  const estado: EstadoSimbolo = fase === "dorme" ? "dormindo" : fase === "fala" ? "fala" : "acordada";
  const mostraTitulo = fase === "fala" || fase === "fim" || fase === "sai";
  const fim = fase === "fim" || fase === "sai";

  return (
    <section
      className={s.despertar}
      data-identidade="via"
      data-testid="despertar"
      data-fase={fase}
      aria-labelledby="despertar-titulo"
    >
      <div className={s.grupo}>
        <div
          className={s.wrap}
          data-acesa={(fase !== "chega" && fase !== "dorme") || undefined}
          data-apaga={fase === "sai" || undefined}
        >
          <span className={s.halo} aria-hidden="true" />
          <span id={ID_SIMBOLO_DESPERTAR} className={s.simbolo} data-oculto={fase === "chega" || undefined}>
            <Simbolo decorativo tamanho={144} estado={estado} digitando={fase === "fala"} />
          </span>
        </div>
        <div className={s.texto} data-sai={fase === "sai" || undefined}>
          <h1 id="despertar-titulo" className={s.titulo} aria-label={TITULO_DESPERTAR} tabIndex={-1}>
            {mostraTitulo && (
              <span className={s.palavras} aria-hidden="true">
                {PALAVRAS.map((w, wi) => (
                  <span key={wi} className={s.palavra}>
                    {w.letras.map((l, i) => (
                      <span key={i} className={s.letra} style={{ animationDelay: `${l.atraso}ms` }}>
                        {l.ch}
                      </span>
                    ))}
                  </span>
                ))}
              </span>
            )}
          </h1>
          {fim && (
            <>
              <p className={s.sub}>{conectado ? SUB_CONECTADO : importando ? SUB_IMPORTANDO : SUB_PADRAO}</p>
              <div className={s.acoes}>
                <Botao
                  id={ID_BOTAO}
                  tamanho="grande"
                  onClick={continuar}
                  iconeDepois={<ArrowRight size={18} strokeWidth={2} />}
                  data-testid="despertar-continuar"
                >
                  {revisao ? "Seguir" : "Vamos conversar"}
                </Botao>
              </div>
            </>
          )}
        </div>
      </div>
      {!fim && (
        <Botao variante="discreto" tamanho="compacto" className={s.pular} onClick={pular}>
          Pular animação
        </Botao>
      )}
    </section>
  );
}
