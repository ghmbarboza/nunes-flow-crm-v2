import ImportSettings from "./ImportSettings";
import { s } from "./importacao/estilos";
import { FRASE_COM_IMPORTACAO } from "./importacao/textos";
import { useImports } from "@/hooks/useImportacao";
import { useImportacaoEmSegundoPlano } from "@/hooks/useImportacaoEmSegundoPlano";
import { temDadosImportados } from "@/lib/importacaoResumo";

/**
 * Importação (/settings/importacao). Com importação feita (ou rodando nesta aba), uma
 * frase em cima aponta para o histórico e para as três formas de trazer mais, com os
 * nomes do seletor logo abaixo dela. Sem importação, a página começa direto nas formas
 * de trazer (a descrição fica no cartão da entrada).
 */
export default function ImportacaoSettings() {
  const { data: imports } = useImports();
  const { estado } = useImportacaoEmSegundoPlano();
  const comImportacao = estado.fase === "rodando" || temDadosImportados(imports ?? []);
  return (
    <div className={s.secoes}>
      {comImportacao ? (
        <p className={s.frase} data-testid="importacao-frase">
          {FRASE_COM_IMPORTACAO}
        </p>
      ) : null}
      <ImportSettings />
    </div>
  );
}
