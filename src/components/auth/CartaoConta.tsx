import type { ReactNode, Ref } from "react";
import { Check } from "lucide-react";

import { Marca } from "@/components/Marca";
import { type Classes } from "@/components/via/cx";

import { conferirSenha } from "./validacao";
import estilos from "./CartaoConta.module.css";

export const classesConta = estilos as Classes<
  | "tela"
  | "sr"
  | "marca"
  | "logo"
  | "cab"
  | "titulo"
  | "sub"
  | "form"
  | "formLista"
  | "regras"
  | "regrasTitulo"
  | "regrasLista"
  | "regra"
  | "regraIcone"
  | "comAtalho"
  | "esqueci"
  | "rodape"
  | "link"
  | "acoes"
>;

const s = classesConta;

interface PropsCartao {
  idTitulo: string;
  titulo: ReactNode;
  subtitulo: ReactNode;
  /** Texto da região de anúncio (leitor de tela). */
  anuncio?: string;
  refTitulo?: Ref<HTMLHeadingElement>;
  /** Marcadores da tela (test id, classes que os e2e procuram). */
  testId?: string;
  className?: string;
  children?: ReactNode;
}

/**
 * O conteúdo do cartão de conta. O cartão em si (o fundo branco, a sombra, o quadrado gigante
 * atrás) é do `PalcoConta`: aqui só a tela, em coluna. O cabeçalho é o bloco 0 da entrada; os
 * campos (o `Campo` já marca com `data-campo`), o botão (`data-bloco="2"`) e o rodapé
 * (`data-bloco="3"`) vêm nos `children`.
 */
export function CartaoConta({
  idTitulo,
  titulo,
  subtitulo,
  anuncio = "",
  refTitulo,
  testId,
  className,
  children,
}: PropsCartao) {
  return (
    <section className={[s.tela, className].filter(Boolean).join(" ")} aria-labelledby={idTitulo} data-testid={testId}>
      <p className={s.sr} role="status" aria-live="polite">
        {anuncio}
      </p>
      <div className={s.cab} data-bloco="0">
        <div className={s.marca}>
          <Marca className={s.logo} testId="auth-marca" />
        </div>
        <h1 id={idTitulo} ref={refTitulo} tabIndex={-1} className={s.titulo}>
          {titulo}
        </h1>
        <p className={s.sub}>{subtitulo}</p>
      </div>
      {children}
    </section>
  );
}

/**
 * A lista da senha nova (Criar conta e Redefinir senha), sob o campo: aparece antes de digitar e
 * marca cada item a cada tecla. Sem `aria-live`, que falaria a cada tecla: a lista descreve o
 * campo (`aria-describedby`), e cada item diz no texto escondido se está feito ou falta.
 */
export function RegrasDaSenha({ senha, id }: { senha: string; id: string }) {
  const { itens } = conferirSenha(senha);
  const idTitulo = `${id}-titulo`;
  // O `id` é do bloco inteiro (o título e a lista): é ele que descreve o campo, e o leitor de
  // tela ouve "A senha precisa ter" antes dos itens.
  return (
    <div id={id} className={s.regras} data-testid="auth-regras-descricao">
      <p id={idTitulo} className={s.regrasTitulo}>
        A senha precisa ter
      </p>
      <ul className={s.regrasLista} aria-labelledby={idTitulo} data-testid="auth-regras">
        {itens.map((item) => (
          <li key={item.id} className={s.regra} data-regra={item.id} data-ok={item.ok || undefined}>
            <span className={s.regraIcone} aria-hidden="true">
              <Check size={10} strokeWidth={3.5} />
            </span>
            <span>{item.texto}</span>
            {/* Com o ponto, a descrição lida no campo não emenda um item no outro. */}
            <span className={s.sr}>{item.ok ? ", feito." : ", falta."}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
