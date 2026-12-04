/** Os textos das confirmações dos Webhooks (WebhooksSettings.tsx), à parte para os testes. */

/** Trocar o segredo quebra a verificação do outro lado na hora (INT-18): a pergunta diz o que para. */
export const CONFIRMAR_SEGREDO = {
  titulo: "Trocar o segredo deste destino?",
  descricao:
    "O segredo de hoje para de valer na hora: as próximas entregas saem com o novo, e o destino passa a recusar até você atualizar o segredo lá.",
  acao: "Trocar segredo",
} as const;

/** A receita roda de verdade no destino: pode criar dado de teste na ferramenta. */
export const CONFIRMAR_TESTE = {
  titulo: "Testar a receita de verdade?",
  descricao:
    "O teste executa o evento de exemplo da receita no destino real: pode criar um contato, cliente ou pedido de teste na ferramenta. Confira a prévia antes. O resultado de cada passo fica nas últimas entregas.",
  acao: "Testar agora",
} as const;
