import { useState } from "react";
import { toast } from "sonner";
import { useOrganization, useUpdateOrganization } from "@/hooks/useSetup";
import { Interruptor } from "./agenda/pecas";

/**
 * Liga/desliga a abertura automática de negócio a cada conversa nova.
 *
 * Vem ligado: sem isso o lead entra pelo WhatsApp, conversa com a IA e o funil
 * continua vazio, porque negócio só nascia de alguém criar à mão.
 *
 * O custo de deixar ligado é real e por isso está escrito na tela: todo "oi"
 * abre um negócio, inclusive engano e suporte, e a taxa de conversão cai porque
 * o denominador cresce. Quem quiser o funil só com oportunidades qualificadas
 * desliga aqui; a criação por intenção de compra continua valendo.
 *
 * Sem aviso de sucesso: o interruptor no lugar já diz que gravou. Erro avisa.
 */
export function NegocioAutomaticoSwitch() {
  const { data: org } = useOrganization();
  const salvar = useUpdateOrganization();
  // O interruptor muda no toque e mostra o escolhido só enquanto grava. A gravação termina
  // depois de a organização ser lida de novo (o onSuccess espera a releitura): aí volta a
  // valer o banco. Na falha, volta ao que estava.
  const [escolhido, setEscolhido] = useState<boolean | null>(null);
  const ativo = escolhido ?? org?.auto_create_deal_on_conversation ?? true;

  const alternar = async (valor: boolean) => {
    const antes = escolhido;
    setEscolhido(valor);
    try {
      await salvar.mutateAsync({ auto_create_deal_on_conversation: valor });
      setEscolhido(null);
    } catch (e) {
      setEscolhido(antes);
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  return (
    <Interruptor
      id="negocio-automatico"
      rotulo="Abrir negócio a cada conversa nova"
      dica="Cada contato que chamar pela primeira vez entra no funil, na primeira etapa. Um contato nunca tem dois negócios abertos ao mesmo tempo. Desligado, o negócio é criado à mão, quando a IA detecta intenção de compra ou quando ela move o negócio de etapa na conversa."
      ligado={ativo}
      aoMudar={alternar}
      desabilitado={salvar.isPending}
      testId="toggle-negocio-automatico"
    />
  );
}
