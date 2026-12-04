import { ImportadorCrm } from "@/components/importacao/ImportadorCrm";
import { useComecarImportacao } from "@/components/importacao/useComecarImportacao";

/**
 * Configurações > Importação > Outro CRM: liga a conta de outro CRM por
 * token (ou OAuth no Salesforce), mostra a estrutura lida (funis, etapas,
 * contagens), pede o de/para de etapas e sincroniza empresas, contatos e
 * negócios nessa ordem. A sincronização roda no motor desta aba.
 */
export default function CrmConnectPanel() {
  const { estado, temDemo, comecar } = useComecarImportacao();
  return <ImportadorCrm modo="configuracoes" estado={estado} avisoDemo={temDemo} onConfirmar={comecar} />;
}
