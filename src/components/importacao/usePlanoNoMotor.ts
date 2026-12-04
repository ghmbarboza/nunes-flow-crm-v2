import { useCallback, useEffect, useState } from "react";
import { chaveDaOrigem } from "@/components/importacao/textos";
import type { EstadoDaImportacao } from "@/lib/importacaoTipos";

export type FimDoPlano = Extract<EstadoDaImportacao, { fase: "concluida" | "falhou" }>;

/**
 * Acompanha, no motor da aba, o plano que esta tela entregou. O motor é um só
 * e guarda o último estado: só vale um estado novo (diferente do que havia na
 * entrega) e da mesma origem. O fim fica guardado aqui, porque o motor segue
 * para o próximo plano (de outro cartão, por exemplo).
 *
 * `adotar`: a chave de origem desta tela (o CRM de um cartão). Se o motor
 * rodar essa origem sem a tela ter entregue (a sub-aba foi trocada e voltou),
 * a tela passa a acompanhar.
 */
export function usePlanoNoMotor(estado: EstadoDaImportacao | undefined, adotar?: string) {
  const [acompanhando, setAcompanhando] = useState<{ chave: string; noInicio: EstadoDaImportacao | undefined } | null>(null);
  const [fim, setFim] = useState<FimDoPlano | null>(null);

  useEffect(() => {
    if (!estado) return;
    if (!acompanhando) {
      if (adotar && estado.fase === "rodando" && chaveDaOrigem(estado.origem) === adotar) {
        setFim(null);
        setAcompanhando({ chave: adotar, noInicio: undefined });
      }
      return;
    }
    if (estado === acompanhando.noInicio) return;
    if (estado.fase === "rodando" && chaveDaOrigem(estado.origem) === acompanhando.chave) return;
    if ((estado.fase === "concluida" || estado.fase === "falhou") && chaveDaOrigem(estado.resumo.origem) === acompanhando.chave) setFim(estado);
    // Fim visto ou o plano saiu do motor sem a tela ver: em qualquer caso, larga.
    setAcompanhando(null);
  }, [estado, acompanhando, adotar]);

  const rodandoEste =
    !!acompanhando && !!estado && estado !== acompanhando.noInicio && estado.fase === "rodando" && chaveDaOrigem(estado.origem) === acompanhando.chave;

  /** Logo depois de o motor aceitar o plano. `noInicio` é o estado de antes da entrega. */
  const acompanhar = useCallback((chave: string, noInicio: EstadoDaImportacao | undefined) => {
    setFim(null);
    setAcompanhando({ chave, noInicio });
  }, []);

  const esquecer = useCallback(() => {
    setFim(null);
    setAcompanhando(null);
  }, []);

  return { rodandoEste, esperando: !!acompanhando, fim, acompanhar, esquecer };
}
