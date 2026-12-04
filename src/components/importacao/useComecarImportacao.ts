import { useDemoStatus, useClearDemo } from "@/hooks/useDemoData";
import { useImportacaoEmSegundoPlano } from "@/hooks/useImportacaoEmSegundoPlano";
import { MotorOcupado } from "@/components/importacao/textos";
import type { EstadoDaImportacao, PlanoDeImportacao } from "@/lib/importacaoTipos";

/**
 * Configurações › Importação: os dados de exemplo saem antes (nunca se
 * misturam com os da pessoa) e o plano vai para o motor desta aba. Erro lançado
 * aqui fica na tela do importador.
 *
 * A ordem importa: primeiro o motor livre (para não apagar o exemplo e não
 * importar nada), depois o status do exemplo lido de novo do banco (o cache
 * não envelhece: outra aba ou outro admin pode ter populado), e só então
 * limpar e iniciar.
 *
 * `antesDeIniciar` (onboarding): roda depois de limpar o exemplo e antes do
 * motor, com as mesmas checagens (aplicar o funil, gravar a etapa). Se lançar,
 * o motor não começa. Configurações chama sem ele.
 */
export interface OpcoesDoComeco {
  antesDeIniciar?: () => Promise<void>;
}

export function useComecarImportacao(): {
  estado: EstadoDaImportacao;
  rodandoAqui: ReadonlySet<string>;
  temDemo: boolean;
  comecar: (plano: PlanoDeImportacao, opcoes?: OpcoesDoComeco) => Promise<void>;
  /** Esquece o resultado guardado no motor (depois de desfazer a importação dele). */
  limpar: () => void;
} {
  const motor = useImportacaoEmSegundoPlano();
  const demo = useDemoStatus();
  const limparDemo = useClearDemo();

  const comecar = async (plano: PlanoDeImportacao, opcoes?: OpcoesDoComeco) => {
    if (motor.estado.fase === "rodando") throw new MotorOcupado();
    const lido = await demo.refetch();
    if (lido.error) throw lido.error;
    if (lido.data === undefined) throw new Error("não deu para conferir os dados de exemplo");
    if (lido.data) await limparDemo.mutateAsync();
    if (opcoes?.antesDeIniciar) await opcoes.antesDeIniciar();
    if (!motor.iniciar(plano)) throw new MotorOcupado();
  };

  return { estado: motor.estado, rodandoAqui: motor.rodandoAqui, temDemo: !!demo.data, comecar, limpar: motor.limpar };
}
