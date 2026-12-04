// Os textos de Configurações › Importação que os testes conferem.

/** A frase de cima, com os nomes das opções do seletor logo abaixo dela. */
export const FRASE_COM_IMPORTACAO =
  "Em Histórico, veja o que entrou em cada importação, com os erros e o desfazer. Para trazer mais, use Planilha, Outro CRM ou Conversas.";

/** O que as conversas importadas fazem (e o que não fazem) no CRM. */
export const TEXTO_CONVERSAS =
  "Traga conversas do Chatwoot, do Zendesk, do Intercom ou de um CSV. Elas entram encerradas, aparecem na ficha do contato e nas conversas, e não acionam a IA nem as automações.";

export const ROTULO_IMPORTAR_CONVERSAS = "Importar conversas";

/** O desfazer não tem volta: a pergunta diz o que sai do CRM. */
export const PERGUNTA_DESFAZER = "Desfazer esta importação?";
export const EFEITO_DESFAZER =
  "Os contatos, as empresas, os negócios e as atividades que ela trouxe saem do CRM. Não dá para trazer de volta.";

/** De onde vêm as conversas: o valor gravado (`source_platform`), o nome na janela e o nome curto da lista. */
export const ORIGENS_DAS_CONVERSAS = [
  { value: "flowcrm_csv", label: "CSV genérico (formato do FlowCRM)", curto: "CSV do FlowCRM" },
  { value: "chatwoot", label: "Chatwoot (exportação em CSV)", curto: "Chatwoot" },
  { value: "zendesk", label: "Zendesk (exportação em CSV)", curto: "Zendesk" },
  { value: "intercom", label: "Intercom (exportação em CSV)", curto: "Intercom" },
  { value: "csv_livre", label: "Outro (CSV livre, você liga as colunas)", curto: "Outro CSV" },
] as const;
