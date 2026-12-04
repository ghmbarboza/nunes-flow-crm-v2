import { RotateCcw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Botao } from "@/components/via";
import { useResetSetup } from "@/hooks/useSetup";
import { s } from "./primeiros-passos/estilos";

/**
 * Configurações > Primeiros passos > Refazer.
 *
 * Refazer zera SÓ o progresso do assistente (`setup_progress`) e reabre /setup na
 * primeira etapa. O hook legado `useOnboarding` (tabela `onboarding_progress`)
 * saiu daqui: ele resetava uma tabela morta e mandava o usuário para a última
 * etapa, dando a impressão de que o refazer não funcionava.
 *
 * É o miolo da seção: o cartão e o título são da página (sem cartão dentro de cartão).
 */
export default function OnboardingSettings() {
  const reiniciar = useResetSetup();
  const navigate = useNavigate();

  // Sem aviso de sucesso: a tela troca para os primeiros passos, do começo. O erro avisa.
  const handleReset = async () => {
    try {
      await reiniciar.mutateAsync();
      navigate("/setup");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível reiniciar o assistente.");
    }
  };

  return (
    <div className={s.pilha}>
      <p className={s.texto}>
        Refazer reabre os primeiros passos na mesma ordem: a conversa sobre o negócio, o seu CRM,
        os seus dados, a atendente, o canal e o preparo. Nada é apagado e nada é importado de
        novo: os dados que já entraram aparecem no passo dos dados.
      </p>
      <div className={s.botoes}>
        <Botao
          variante="contorno"
          icone={<RotateCcw size={18} strokeWidth={1.5} />}
          onClick={() => void handleReset()}
          carregando={reiniciar.isPending}
          data-testid="onboarding-refazer"
        >
          Refazer os primeiros passos
        </Botao>
      </div>
    </div>
  );
}
