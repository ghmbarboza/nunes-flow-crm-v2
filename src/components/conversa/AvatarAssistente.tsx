import { useState } from "react";

/**
 * O rosto da assistente, o mesmo em todo lugar onde ela aparece (conversa,
 * canto, painel, barra do show, tour e ajuda): a foto, redonda. `pensando`
 * acende um anel que pulsa enquanto ela escreve (classe global
 * `via-conversa-avatar-pulso`, em src/index.css).
 *
 * A imagem vem de /public (public/avatar-assistente.webp, 192×192, 5 KB) e é
 * a mesma em qualquer remix. É um retrato gerado por IA (Canva), não uma
 * pessoa real: nenhum direito de imagem envolvido. Para trocar, basta
 * substituir o arquivo mantendo o nome. Se ela não carregar, entra o rosto
 * desenhado em SVG com os tokens da marca, para a assistente nunca ficar sem
 * rosto.
 */
export const AVATAR_ASSISTENTE = "/avatar-assistente.webp";

export function AvatarAssistente({ tamanho = 32, pensando = false, className = "", testId = "conversa-avatar" }: {
  tamanho?: number;
  pensando?: boolean;
  className?: string;
  /** A tela pode ter vários rostos (o canto, o painel, cada resposta): cada um com o seu. */
  testId?: string;
}) {
  const [semFoto, setSemFoto] = useState(false);
  return (
    <span
      className={`relative inline-flex shrink-0 overflow-visible rounded-full ${pensando ? "via-conversa-avatar-pulso" : ""} ${className}`}
      style={{ width: tamanho, height: tamanho }}
      aria-hidden
      data-testid={testId}
    >
      {semFoto ? (
        <RostoDesenhado tamanho={tamanho} testId={`${testId}-reserva`} />
      ) : (
        <img
          src={AVATAR_ASSISTENTE}
          alt=""
          width={tamanho}
          height={tamanho}
          loading="eager"
          decoding="async"
          onError={() => setSemFoto(true)}
          className="h-full w-full rounded-full object-cover"
        />
      )}
    </span>
  );
}

/** Reserva: disco navy plano com um sorriso, nos tokens da marca (sem gradiente). */
function RostoDesenhado({ tamanho, testId }: { tamanho: number; testId: string }) {
  return (
    <svg viewBox="0 0 32 32" width={tamanho} height={tamanho} className="rounded-full" data-testid={testId}>
      <circle cx="16" cy="16" r="16" fill="var(--via-tinta, #0a1f3b)" />
      <rect x="10.6" y="11.2" width="3.2" height="5.8" rx="1.6" fill="#ffffff" />
      <rect x="18.2" y="11.2" width="3.2" height="5.8" rx="1.6" fill="#ffffff" />
      <path d="M11.6 21.2c1.3 1.6 2.8 2.4 4.4 2.4s3.1-.8 4.4-2.4" fill="none" stroke="var(--via-ciano, #0bc8d5)" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}
