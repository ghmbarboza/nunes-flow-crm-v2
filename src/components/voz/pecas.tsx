import type { ReactNode } from "react";
import { s } from "./estilos";

/** O rótulo visível de um Select, no desenho do rótulo do `Campo`. */
export function CampoDeEscolha({ id, rotulo, children }: { id: string; rotulo: string; children: ReactNode }) {
  return (
    <div className={s.campoDeEscolha}>
      <label htmlFor={id} className={s.rotulo}>
        {rotulo}
      </label>
      {children}
    </div>
  );
}

/** Título e apoio no topo de um cartão. */
export function TopoDoBloco({ titulo, apoio, id }: { titulo: string; apoio?: ReactNode; id?: string }) {
  return (
    <div className={s.topoDoBloco}>
      <h2 id={id} className={s.tituloDoBloco}>
        {titulo}
      </h2>
      {apoio ? <p className={s.apoio}>{apoio}</p> : null}
    </div>
  );
}
