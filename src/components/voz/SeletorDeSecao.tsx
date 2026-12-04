import { Segmentado } from "@/components/via";
import { ROTULO_DA_SECAO, SECOES, type Secao } from "./formato";

// O `voz-tab-<seção>` de cada opção é o que os testes e a e2e procuram.
const OPCOES = SECOES.map((valor) => ({ valor, rotulo: ROTULO_DA_SECAO[valor], testId: `voz-tab-${valor}` }));

/** As 4 seções da Voz, à vista no cabeçalho. */
export function SeletorDeSecao({ valor, aoMudar }: { valor: Secao; aoMudar: (secao: Secao) => void }) {
  return <Segmentado<Secao> rotulo="Seções da voz" opcoes={OPCOES} valor={valor} aoMudar={aoMudar} testId="voz-secoes" />;
}
