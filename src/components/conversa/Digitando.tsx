import { s } from "./estilos";

/**
 * Os três pontinhos da assistente, num balão. `turno`: a fala anterior foi da
 * pessoa, então este balão abre um turno novo (14 px acima e a pontinha).
 */
export function Digitando({ turno }: { turno: boolean }) {
  return (
    <div className={s.msg} data-de="plataforma" data-turno={turno || undefined} data-testid="conversa-digitando">
      <div className={s.bolha} data-digitando="">
        <span className={s.pontos} aria-hidden="true"><i /><i /><i /></span>
        <span className={s.sr}>A assistente está escrevendo</span>
      </div>
    </div>
  );
}
