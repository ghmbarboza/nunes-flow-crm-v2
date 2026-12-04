import type { ReactNode } from "react";
import { Giro } from "@/components/via/Giro";
import { Balao, type Autor, type MensagemDaConversa } from "./Balao";
import { iniciosDeTurno, porGrupo } from "./mensagens";
import { Digitando } from "./Digitando";
import { s } from "./estilos";

/**
 * O rolo do chat: os grupos de balões (o último é `conversa-atual`), o
 * "Carregando…" do começo e o "digitando" da assistente no pé. O rolo é
 * `column-reverse`: a conversa cresce de baixo para cima, como no WhatsApp.
 *
 * O conteúdo rico é de quem chama (`renderConteudo`): o onboarding mostra QR e
 * andamento, a conexão mostra cartões tocáveis.
 */
export function ListaDeMensagens<M extends MensagemDaConversa>({
  mensagens,
  carregando,
  escrevendo,
  renderConteudo,
  rotulo = "Conversa com a assistente",
  testidCarregando = "conversa-carregando",
}: {
  mensagens: M[];
  carregando: boolean;
  /** A assistente está escrevendo ou trabalhando: aparece o balão de três pontinhos. */
  escrevendo: boolean;
  renderConteudo?: (mensagem: M) => ReactNode;
  rotulo?: string;
  testidCarregando?: string;
}) {
  const grupos = porGrupo(mensagens);
  const inicioDeTurno = iniciosDeTurno(mensagens);
  const ultimaDe: Autor | null = mensagens.length ? mensagens[mensagens.length - 1].de : null;

  return (
    <div className={s.rolo}>
      <div className={s.lista} role="log" aria-live="polite" aria-label={rotulo}>
        {carregando && (
          <div className={s.carregando} data-testid={testidCarregando}>
            <Giro tamanho={18} />
            Carregando…
          </div>
        )}
        {grupos.map((g, i) => (
          <div
            key={g[0].grupo}
            className={s.grupo}
            data-testid={i === grupos.length - 1 ? "conversa-atual" : i === grupos.length - 2 ? "conversa-anterior" : "conversa-grupo"}
          >
            {g.map((m) => (
              <Balao
                key={m.id}
                de={m.de}
                turno={inicioDeTurno.has(m.id)}
                texto={m.texto}
                testid={m.conteudo ? `conversa-conteudo-${m.conteudo.tipo}` : undefined}
              >
                {m.conteudo ? (renderConteudo?.(m) ?? null) : undefined}
              </Balao>
            ))}
          </div>
        ))}
        {escrevendo && <Digitando turno={ultimaDe !== "plataforma"} />}
      </div>
    </div>
  );
}
