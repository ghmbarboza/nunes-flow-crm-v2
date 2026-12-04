import { useState } from "react";
import { Unplug } from "lucide-react";
import { Botao, type TamanhoBotao } from "@/components/via";
import { Confirmar } from "@/components/settings/Confirmar";

/**
 * Botão de desconectar padrão das integrações.
 *
 * Sempre com confirmação: desconectar é silencioso do lado de fora (ninguém
 * recebe um aviso de que o CRM parou de responder), então o custo precisa
 * estar escrito antes do clique, não num aviso depois. Por dentro é o
 * `Confirmar`: espera o `onConfirmar`, trava os botões enquanto isso e só então
 * fecha. Para a janela ficar aberta quando falha, o `onConfirmar` avisa e relança.
 */
export function DesconectarIntegracao({
  titulo,
  consequencia,
  rotulo = "Desconectar",
  onConfirmar,
  disabled,
  tamanho = "compacto",
  testId,
}: {
  titulo: string;
  /** O que deixa de funcionar. Aparece na confirmação, antes do clique. */
  consequencia: string;
  rotulo?: string;
  onConfirmar: () => Promise<void> | void;
  disabled?: boolean;
  /** Compacto por padrão (entre os botões compactos dos cartões); ao lado de um salvar de
      tamanho padrão, como no Cal.com, vai `padrao`, para os dois terem a mesma altura. */
  tamanho?: TamanhoBotao;
  /** Vai no botão; a confirmação leva `${testId}-confirmar` e o botão dela, `${testId}-confirmar-sim`. */
  testId?: string;
}) {
  const [aberto, setAberto] = useState(false);

  return (
    <>
      {/* Destrutiva fora da confirmação: o contorno vermelho do kit. */}
      <Botao
        variante="perigo"
        tamanho={tamanho}
        icone={<Unplug size={tamanho === "compacto" ? 16 : 18} strokeWidth={1.5} />}
        onClick={() => setAberto(true)}
        disabled={disabled}
        data-testid={testId}
      >
        {rotulo}
      </Botao>

      <Confirmar
        aberto={aberto}
        titulo={titulo}
        descricao={consequencia}
        acao={rotulo}
        aoConfirmar={onConfirmar}
        aoFechar={() => setAberto(false)}
        testId={testId ? `${testId}-confirmar` : undefined}
      />
    </>
  );
}
