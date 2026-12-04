/**
 * Onde fica o manual de conexão (a "documentação da API") dos sistemas mais
 * pedidos que ainda não estão no catálogo. A conversa "Conectar meu sistema"
 * lê estes links antes de procurar na internet: assim ela acha o manual sem a
 * chave da Anthropic (a busca na internet só existe com ela).
 *
 * Só o link, sem receita pronta: a leitura do manual faz o resto. Cada link
 * foi aberto e conferido (a página fala dos clientes ou dos produtos). Link
 * muda: confira esta lista a cada versão.
 */
import { normalizarNome } from "@/lib/sistemas";

export interface ManualConhecido {
  /** Como as pessoas escrevem o nome ("conta azul", "contaazul"), já sem acento e em minúsculas. */
  nomes: string[];
  /** De 1 a 3 páginas do manual, em https. */
  links: string[];
}

/**
 * Conferidos em 15/11/2026: cada página abriu sem login e trouxe, no próprio
 * HTML, como ler os clientes (ou contatos) ou os produtos. Fora daqui ficaram
 * os sistemas cujo manual não abriu na conferência (Conta Azul, Agendor,
 * Ploomes, vhsys, Tray, Loja Integrada, Sankhya e GestãoClick).
 */
export const MANUAIS_CONHECIDOS: readonly ManualConhecido[] = [
  { nomes: ["asaas"], links: ["https://docs.asaas.com/reference/listar-clientes"] },
  {
    nomes: ["nuvemshop", "nuvem shop", "tiendanube"],
    links: [
      "https://tiendanube.github.io/api-documentation/resources/customer",
      "https://tiendanube.github.io/api-documentation/resources/product",
    ],
  },
  { nomes: ["yampi"], links: ["https://docs.yampi.com.br/api-reference/clientes/listar-clientes", "https://docs.yampi.com.br/api-reference/cat%C3%A1logo--produtos/listar-produtos"] },
  { nomes: ["vnda"], links: ["https://developers.vnda.com.br/api/operations/get-api-v2-clients-id/"] },
  {
    nomes: ["mercos"],
    links: ["https://docs.mercos.com/reference/obter-um-cliente-espec%C3%ADfico", "https://docs.mercos.com/reference/obter-um-produto-espec%C3%ADfico"],
  },
  // Só o RD Station CRM: o RD Station Marketing tem outro manual.
  {
    nomes: ["rd station crm", "rdstation crm", "rd crm"],
    links: ["https://developers.rdstation.com/reference/crm-v1-list-contacts", "https://developers.rdstation.com/reference/crm-v1-list-products"],
  },
  { nomes: ["pipedrive"], links: ["https://developers.pipedrive.com/docs/api/v1/Persons"] },
  { nomes: ["hubspot", "hub spot"], links: ["https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide"] },
  { nomes: ["kommo", "amocrm", "amo crm"], links: ["https://developers.kommo.com/reference/contacts-list"] },
];

/** Os links do manual de um sistema pelo nome que ele escreveu; vazio quando não conhecemos. */
export function linksDoManual(nome: string | null | undefined): string[] {
  const n = ` ${normalizarNome(nome ?? "")} `;
  if (!n.trim()) return [];
  const achado = MANUAIS_CONHECIDOS.find((m) => m.nomes.some((a) => n.includes(` ${normalizarNome(a)} `)));
  return achado ? [...achado.links] : [];
}
