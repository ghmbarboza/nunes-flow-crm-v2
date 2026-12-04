import type { ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import { s } from "./estilos";

/**
 * O Switch com o rótulo visível ao lado: o rótulo é o nome dele para o leitor de tela,
 * e tocar no texto também liga e desliga. A dica fica embaixo, ligada pelo
 * `aria-describedby`.
 */
export function Interruptor({
  id,
  rotulo,
  dica,
  ligado,
  aoMudar,
  desabilitado,
  testId,
}: {
  id: string;
  rotulo: string;
  dica?: ReactNode;
  ligado: boolean;
  aoMudar: (ligado: boolean) => void;
  desabilitado?: boolean;
  testId?: string;
}) {
  const idDica = `${id}-dica`;
  return (
    <div className={s.interruptor}>
      <Switch
        id={id}
        checked={ligado}
        onCheckedChange={aoMudar}
        disabled={desabilitado}
        aria-describedby={dica ? idDica : undefined}
        data-testid={testId}
      />
      <div className={s.interruptorTextos}>
        <label htmlFor={id} className={s.rotulo}>
          {rotulo}
        </label>
        {dica ? (
          <p id={idDica} className={s.dica}>
            {dica}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** O rótulo visível de um Select: a peça do kit (antes era uma cópia daqui). */
export { CampoDeEscolha } from "@/components/via";

/** Variável que a mensagem troca na hora do envio, como `{{contact.first_name}}`. */
export function Variavel({ nome }: { nome: string }) {
  return <code className={s.variavel}>{`{{${nome}}}`}</code>;
}
