import type { ReactNode } from "react";
import { Aviso, Botao } from "@/components/via";

/**
 * A leitura do banco falhou: o aviso de erro com "Tentar de novo" no lugar da lista ou do
 * formulário. A lista vazia diria "nada cadastrado"; o formulário com os valores padrão
 * gravaria por cima do que está salvo. O testid é o que os e2e procuram para dizer que a
 * tela quebrou.
 */
export function ErroDeLeitura({
  titulo,
  tentando = false,
  aoTentarDeNovo,
  children,
}: {
  /** "Não foi possível carregar as últimas chamadas" */
  titulo: string;
  /** A releitura em andamento: o botão gira e não repete o pedido. */
  tentando?: boolean;
  aoTentarDeNovo: () => void;
  children?: ReactNode;
}) {
  return (
    <div data-testid="error-state">
      <Aviso
        tom="erro"
        titulo={titulo}
        acao={
          <Botao variante="contorno" tamanho="compacto" carregando={tentando} onClick={aoTentarDeNovo}>
            Tentar de novo
          </Botao>
        }
      >
        {children}
      </Aviso>
    </div>
  );
}
