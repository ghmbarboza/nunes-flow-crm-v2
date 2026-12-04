import { useEffect, useState } from "react";
import { novaJornada, type PassoDaJornada } from "@/components/conexao/jornada";
import { lerPassosCrus, type LinhaFerramenta } from "@/lib/ferramentaExterna";
import { lerPasso } from "./linhas";

/** A versão da jornada que a conversa retoma: outra versão ela recomeça do passo 1 (`lerJornada`). */
const VERSAO_DA_JORNADA = String(novaJornada().v);

/**
 * Onde parou cada conexão que falta terminar (`status = conectando`) da org: só
 * o passo e a versão da `jornada`, porque o resto dela (os textos do manual)
 * pesa até 220 KB por linha. Passo desconhecido ou jornada de outra versão
 * ficam de fora (a conversa recomeçaria do passo 1). Erro do banco: lança.
 */
export async function lerPassosDasConexoes(orgId: string): Promise<Record<string, PassoDaJornada>> {
  const passos: Record<string, PassoDaJornada> = {};
  for (const linha of await lerPassosCrus(orgId)) {
    const passo = lerPasso(linha.passo);
    if (passo && linha.v === VERSAO_DA_JORNADA) passos[linha.id] = passo;
  }
  return passos;
}

/**
 * O passo de cada linha `conectando` do cartão, por id. Lê ao montar (quem
 * volta da conversa vê onde parou agora) e de novo quando o id ou o
 * `updated_at` de uma delas muda (cada passo salvo pela conversa muda o
 * `updated_at`). A resposta de uma leitura velha não vence a da nova. Na
 * falha, nenhum passo: o cartão diz só "Falta terminar".
 */
export function usePassosDasConexoes(orgId: string | null, linhas: LinhaFerramenta[]): Record<string, PassoDaJornada> {
  const chave = linhas
    .filter((l) => l.status === "conectando")
    .map((l) => `${l.id}@${l.updated_at}`)
    .join("|");
  const [passos, setPassos] = useState<Record<string, PassoDaJornada>>({});
  useEffect(() => {
    if (!orgId || !chave) {
      // Nada por terminar: some o que foi lido antes, para não voltar velho se a linha voltar a faltar terminar.
      setPassos((p) => (Object.keys(p).length ? {} : p));
      return;
    }
    let valendo = true;
    lerPassosDasConexoes(orgId).then(
      (lidos) => {
        if (valendo) setPassos(lidos);
      },
      (erro) => {
        if (!valendo) return;
        console.warn("Não deu para ler onde as conexões pararam.", erro);
        setPassos({});
      },
    );
    return () => {
      valendo = false;
    };
  }, [orgId, chave]);
  return passos;
}
