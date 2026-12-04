// Catálogo dos sistemas mapeados (Bling, Omie, Tiny) para a jornada
// "conectar o sistema da empresa". Lado Deno (edge functions).
//
// Cada sistema é um JSON nosso, escrito a partir da documentação oficial
// (campo `fontes`), com o que não foi confirmado em `pendencias`. Nada aqui foi
// conferido com conta real (`conferido_com_conta_real: false`).
//
// Tipos, ordem, conferência e busca ficam em catalogo.ts (uma fonte só); o
// front lê os mesmos JSON em src/lib/sistemas.ts e monta o catálogo ali.

import bling from "./bling.json" with { type: "json" };
import omie from "./omie.json" with { type: "json" };
import tiny from "./tiny.json" with { type: "json" };
import { montarCatalogo, type IdSistema, type Sistema } from "./catalogo.ts";

export * from "./ganhos.ts";
export {
  IDS_SISTEMAS, PARAMETROS_DE_AUTORIZACAO, RE_SERVICO_CONEXAO, SERVICO_MARCADOR, montarCatalogo, parametroPermitido, problemasDoSistema, receitaDaConexao,
  type AplicativoDoSistema, type CampoDaChave, type ChaveDoSistema, type Fonte, type IdSistema, type NaoLibera, type OauthDoSistema, type Sistema,
} from "./catalogo.ts";

// Os tipos da Receita v2 vêm do executor (_shared/receita.ts); os nomes antigos continuam valendo.
export type { AreaLeitura, AuthCorpo, AuthV2, ExtrasOAuth, Leitura, ReceitaV2 } from "../receita.ts";

export const SISTEMAS: readonly Sistema[] = montarCatalogo({ bling, omie, tiny });

export function sistemaPorId(id: string | null | undefined): Sistema | null {
  return SISTEMAS.find((s) => s.id === (id as IdSistema)) ?? null;
}

