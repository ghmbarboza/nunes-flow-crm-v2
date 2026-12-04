import { useState } from "react";
import { toast } from "sonner";
import { Database, Trash2 } from "lucide-react";
import { Aviso, Botao, Esqueleto, Estado } from "@/components/via";
import { useClearDemo, useDemoStatus, useSeedDemo } from "@/hooks/useDemoData";
import { useImports } from "@/hooks/useImportacao";
import { useImportacaoEmSegundoPlano } from "@/hooks/useImportacaoEmSegundoPlano";
import { temDadosImportados } from "@/lib/importacaoResumo";
import { Confirmar } from "./Confirmar";
import { s } from "./primeiros-passos/estilos";

/**
 * Configurações › Primeiros passos › Dados de demonstração (`#demonstracao`, o destino
 * dos links da Ajuda e do assistente). É o miolo da seção: o cartão e o título são da
 * página. Sem aviso de sucesso ao popular e ao limpar: o estado da seção muda na hora.
 */
export default function DemonstrationSettings() {
  const { data: hasDemoData, isLoading, error, refetch } = useDemoStatus();
  const seedDemo = useSeedDemo();
  const clearDemo = useClearDemo();
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Exemplo e dados trazidos não se misturam: com importação, não se popula.
  const imports = useImports();
  const { estado } = useImportacaoEmSegundoPlano();
  const comImportacao = estado.fase === "rodando" || temDadosImportados(imports.data ?? []);
  const importacoesCarregando = imports.isLoading && estado.fase !== "rodando";
  // Sem saber se houve importação, não se popula: o exemplo poderia cair em cima dos dados reais.
  const importacoesComErro = !!imports.error;
  const [conferindo, setConferindo] = useState(false);

  const handleSeed = async () => {
    setConferindo(true);
    try {
      // O cache não envelhece: outra aba ou outro admin pode ter importado
      // depois que esta tela leu. Confere de novo antes de popular.
      const lido = await imports.refetch();
      if (lido.error || lido.data === undefined) throw lido.error ?? new Error("Não foi possível criar os dados.");
      // Achou importação: não popula, e a tela passa a mostrar o aviso.
      if (temDadosImportados(lido.data)) return;
      // Criados ou já presentes, o estado da seção passa a "Dados carregados".
      await seedDemo.mutateAsync();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível criar os dados.");
    } finally {
      setConferindo(false);
    }
  };

  // Avisa e relança: a confirmação fica aberta quando a limpeza falha.
  const handleClear = async () => {
    try {
      await clearDemo.mutateAsync();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível remover os dados.");
      throw err;
    }
  };

  if (error) {
    return (
      <Aviso
        tom="erro"
        titulo="Não foi possível verificar os dados de demonstração."
        acao={
          <Botao variante="contorno" tamanho="compacto" onClick={() => void refetch()}>
            Tentar de novo
          </Botao>
        }
      >
        {error instanceof Error ? error.message : undefined}
      </Aviso>
    );
  }

  return (
    <div className={s.pilha}>
      <p className={s.texto}>
        São empresas, contatos, negócios, atividades e produtos fictícios. Ficam marcados por dentro e saem sem tocar
        nos seus dados reais.
      </p>
      <div data-testid="demo-estado">
        {isLoading ? (
          <Esqueleto largura={160} rotulo="Conferindo os dados de demonstração" />
        ) : hasDemoData ? (
          <Estado tom="sucesso" rotulo="Dados de demonstração carregados" />
        ) : (
          <Estado tom="neutro" rotulo="Sem dados de demonstração" />
        )}
      </div>
      <div className={s.botoes}>
        <Botao
          icone={<Database size={18} strokeWidth={1.5} />}
          onClick={() => void handleSeed()}
          carregando={seedDemo.isPending || conferindo}
          // O giro trava o clique enquanto confere e popula; o resto desliga.
          disabled={isLoading || importacoesCarregando || importacoesComErro || clearDemo.isPending || hasDemoData === true || comImportacao}
          data-testid="demo-seed"
        >
          Popular dados de demonstração
        </Botao>
        <Botao
          variante="perigo"
          icone={<Trash2 size={18} strokeWidth={1.5} />}
          onClick={() => setConfirmOpen(true)}
          carregando={clearDemo.isPending}
          disabled={isLoading || seedDemo.isPending || conferindo || hasDemoData !== true}
          data-testid="demo-clear"
        >
          Limpar dados de demonstração
        </Botao>
      </div>
      {comImportacao && (
        <p className={s.texto} data-testid="demo-bloqueado">
          Os dados de exemplo são para quem começou do zero. Como você já trouxe os seus, eles ficam desligados para não se misturarem.
        </p>
      )}

      <Confirmar
        aberto={confirmOpen}
        titulo="Limpar os dados de demonstração?"
        descricao="As empresas, os contatos, os negócios, as atividades e os produtos fictícios saem de vez. Os seus dados reais ficam como estão."
        acao="Limpar dados"
        aoConfirmar={handleClear}
        aoFechar={() => setConfirmOpen(false)}
        testId="demo-clear-confirmar"
      />
    </div>
  );
}
