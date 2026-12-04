import { API_KEY_TUTORIALS } from "@/lib/apiKeyTutorials";

/**
 * O nome que a pessoa lê para cada chave guardada no cofre. O cofre guarda o nome
 * técnico (`twilio_account_sid`); a lista mostra "Twilio: Account SID". O nome do campo
 * do provedor fica em inglês quando é assim que ele aparece no painel de lá.
 */
const NOMES: Record<string, string> = {
  anthropic: "Anthropic (Claude)",
  openai: "OpenAI (GPT)",
  gemini: "Google (Gemini)",
  elevenlabs: "ElevenLabs",
  resend: "Resend",
  twilio_account_sid: "Twilio: Account SID",
  twilio_auth_token: "Twilio: Auth Token",
  nylas_client_id: "Nylas: Client ID",
  nylas_api_key: "Nylas: API Key",
  salesforce_client_id: "Salesforce: Consumer Key",
  salesforce_client_secret: "Salesforce: Consumer Secret",
  google_client_id: "Google (Gmail): Client ID",
  google_client_secret: "Google (Gmail): Client Secret",
};

/** O prefixo que a conversa de conexão dá à chave do sistema da empresa. */
const PREFIXO_DA_CONEXAO = "conexao_";
/** O rótulo que o estúdio de integração grava no segredo da receita. */
const PREFIXO_DA_RECEITA = "receita: ";
const SISTEMA_DA_EMPRESA = "Sistema da empresa";

/**
 * `sistemas`: o nome de cada sistema da empresa pela chave da conexão dele no cofre
 * (`nomesDasConexoes`, de "Sistemas da sua empresa"). Sem o nome, a chave da conexão leva
 * o fim do id, para duas chaves diferentes nunca terem o mesmo nome na lista.
 */
export function nomeDoServico(
  servico: string,
  rotulo?: string | null,
  sistemas?: Readonly<Record<string, string>>,
): string {
  const chave = servico.trim().toLowerCase();
  if (NOMES[chave]) return NOMES[chave];
  if (chave.startsWith(PREFIXO_DA_CONEXAO)) {
    const sistema = sistemas?.[chave];
    if (sistema) return `${SISTEMA_DA_EMPRESA}: ${sistema}`;
    const fim = chave.slice(PREFIXO_DA_CONEXAO.length);
    return fim ? `${SISTEMA_DA_EMPRESA} (${fim})` : SISTEMA_DA_EMPRESA;
  }
  if (rotulo?.startsWith(PREFIXO_DA_RECEITA)) return `Integração: ${servico}`;
  return API_KEY_TUTORIALS[chave]?.label ?? servico;
}
