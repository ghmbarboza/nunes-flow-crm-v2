/** Os textos do cartão do ERP (ErpSettings.tsx), à parte para os testes. */

/** Os tipos de autenticação de saída, com o nome da tela. O valor gravado não muda. */
export const AUTH_TYPES = [
  { value: "none", label: "Nenhuma" },
  { value: "bearer", label: "Token" },
  { value: "basic", label: "Usuário e senha" },
  { value: "api_key", label: "Chave no cabeçalho" },
] as const;

/** A credencial salva não volta para a tela: o campo fica vazio e diz que está salva. */
export const PLACEHOLDER_SALVA = "Salvo. Digite para trocar.";

/** Uma URL http antiga trava o salvar da tela inteira: diz o porquê e o que fazer. */
export const ERRO_URL_HTTP =
  "Este endereço começa com http://, que não protege os dados no caminho. Troque o começo para https:// para salvar qualquer mudança nesta tela.";

/** Os avisos chamam o campo pelo nome dele na tela ("Endereço de destino"), nunca de URL. */
export const ERRO_SALVAR_SEM_HTTPS = "O endereço de destino precisa começar com https://.";
export const ERRO_TESTAR_SEM_ENDERECO = "Informe e salve o endereço de destino antes de testar.";

/** Trocar o token quebra a entrada na hora (INT-18): a pergunta diz o que para. */
export const CONFIRMAR_TOKEN = {
  titulo: "Trocar o token de entrada?",
  descricao: "O token de hoje para de valer na hora: o ERP passa a ser recusado até você colocar o novo nele.",
  acao: "Trocar token",
} as const;

export const SUCESSO_SALVAR = "Integração ERP salva.";
export const SUCESSO_TESTE = "O ERP aceitou o envio de teste.";
