import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Giro } from "@/components/via";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * A pergunta antes do que não se desfaz (apagar, revogar, trocar um segredo, desfazer uma
 * importação): o título em pergunta, uma frase do que deixa de funcionar, "Voltar" e a
 * ação, no desenho das outras confirmações do app.
 *
 * Confirmar espera o `aoConfirmar` e só então fecha (`aoFechar`). Enquanto espera, os
 * botões travam (um clique duplo não repete a ação), o da ação mostra o giro e a janela
 * não fecha pelo Esc. Para a janela ficar aberta quando a ação falha, o `aoConfirmar`
 * avisa o erro e relança (throw): handler que só avisa e não relança deixa a janela fechar.
 *
 * `carregando` (quem chama ainda prepara a ação, como conferir o que depende dela) trava
 * só o botão da ação: "Voltar" e o Esc seguem fechando. Sem `acao` (null), a janela só
 * explica e oferece "Voltar". Enquanto fecha, a janela mantém o último texto: quem chama
 * costuma limpar o item junto, e o título ficaria com o nome vazio.
 */
export function Confirmar({
  aberto,
  titulo,
  descricao,
  acao,
  carregando = false,
  aoConfirmar,
  aoFechar,
  testId,
}: {
  aberto: boolean;
  /** Em pergunta, com o nome entre aspas: 'Revogar a chave "Zapier"?' */
  titulo: string;
  /** O que deixa de funcionar, antes do clique (não num aviso depois). */
  descricao: ReactNode;
  /** O botão que confirma: "Revogar chave". Null quando não há o que confirmar (só "Voltar"). */
  acao: string | null;
  /** Trava só o botão da ação, com o giro. */
  carregando?: boolean;
  aoConfirmar: () => void | Promise<void>;
  aoFechar: () => void;
  /** Vai na janela; o botão que confirma leva `${testId}-sim`. */
  testId?: string;
}) {
  const [ocupado, setOcupado] = useState(false);
  // O ref barra o segundo clique antes de o botão travar na tela.
  const rodando = useRef(false);
  const montado = useRef(true);
  useEffect(() => {
    // Volta a true na montagem: no StrictMode o efeito desmonta e monta de novo, e sem
    // isto a próxima pergunta abria travada.
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // O texto da janela aberta, para a saída (uns 200 ms) não mostrar o item já limpo.
  const ultimo = useRef({ titulo, descricao, acao });
  useLayoutEffect(() => {
    if (aberto) ultimo.current = { titulo, descricao, acao };
  });
  const texto = aberto ? { titulo, descricao, acao } : ultimo.current;
  const esperando = carregando || ocupado;

  const confirmar = async () => {
    if (rodando.current) return;
    rodando.current = true;
    setOcupado(true);
    try {
      await aoConfirmar();
      aoFechar();
    } catch {
      // A janela fica aberta: o aoConfirmar já avisou o erro.
    } finally {
      rodando.current = false;
      if (montado.current) setOcupado(false);
    }
  };

  return (
    <AlertDialog
      open={aberto}
      onOpenChange={(abrir) => {
        if (!abrir && !ocupado) aoFechar();
      }}
    >
      <AlertDialogContent data-testid={testId}>
        <AlertDialogHeader>
          <AlertDialogTitle>{texto.titulo}</AlertDialogTitle>
          <AlertDialogDescription>{texto.descricao}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={ocupado}>Voltar</AlertDialogCancel>
          {texto.acao !== null ? (
            <AlertDialogAction
              disabled={esperando}
              aria-busy={esperando || undefined}
              onClick={(evento) => {
                // Sem fechar já: a janela espera o aoConfirmar.
                evento.preventDefault();
                void confirmar();
              }}
              data-testid={testId ? `${testId}-sim` : undefined}
            >
              {esperando ? <Giro tamanho={16} /> : null}
              {texto.acao}
            </AlertDialogAction>
          ) : null}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
