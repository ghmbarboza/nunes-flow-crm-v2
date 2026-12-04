import type { ReactNode } from "react";
import { AvatarAssistente } from "./AvatarAssistente";
import { ID_AVATAR_CHAT, s } from "./estilos";

/**
 * O topo do chat: o rosto da assistente (onde o símbolo pousa), o nome, o
 * estado ("online", "digitando…") e o contador à direita ("Pergunta 2 de 4",
 * "Passo 3 de 5"). `fim`: no celular, o contador some quando a conversa acaba.
 *
 * O rosto é sempre o mesmo, no onboarding e na conversa de conectar o sistema:
 * o que ela está fazendo vai no `estado`, embaixo do nome. O id do avatar fica
 * no envoltório, para o voo medir o mesmo ponto.
 *
 * `extra`: uma faixa embaixo da linha do nome, na largura toda ("Passo X de 5"
 * com a barra de etapas e "Precisa de ajuda?", sempre no alto), para a conversa
 * de conectar o sistema. Sem ela, o cabeçalho é o de sempre (o do onboarding).
 */
export function CabecalhoConversa({
  titulo = "Sua assistente",
  estado,
  escrevendo,
  contador,
  fim = false,
  avatarOculto = false,
  idAvatar = ID_AVATAR_CHAT,
  extra,
}: {
  titulo?: string;
  estado: string;
  /** Acende o anel do avatar e marca o estado (peso, nunca ciano). */
  escrevendo: boolean;
  /** O contador à direita. Vazio, não aparece (o passo pode ir no `extra`). */
  contador: string;
  fim?: boolean;
  /** Enquanto o símbolo voa até o avatar (ou volta dele), o lugar fica vazio. */
  avatarOculto?: boolean;
  idAvatar?: string;
  /** Faixa embaixo da linha do nome, na largura toda. */
  extra?: ReactNode;
}) {
  return (
    <header className={s.cab} data-fim={fim || undefined} data-extra={extra ? true : undefined}>
      <span id={idAvatar} className={s.avatar} data-oculto={avatarOculto || undefined} aria-hidden="true">
        <AvatarAssistente tamanho={40} pensando={escrevendo} />
      </span>
      <div className={s.id}>
        <h2>{titulo}</h2>
        <p className={s.estado} data-ativo={escrevendo || undefined} data-testid="conversa-estado">{estado}</p>
      </div>
      {(contador || !extra) && <span className={s.contador} data-testid="conversa-contador">{contador}</span>}
      {extra && <div className={s.cabExtra} data-testid="conversa-cabecalho-extra">{extra}</div>}
    </header>
  );
}
