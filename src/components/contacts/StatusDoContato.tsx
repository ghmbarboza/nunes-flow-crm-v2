import { Estado } from "@/components/via";
import { CONTACT_STATUS_LABEL, type ContactStatus } from "@/hooks/useContacts";
import { TOM_DO_STATUS } from "./contato";
import s from "./StatusDoContato.module.css";

type Props = {
  status: ContactStatus;
  /** Nas listas, um ponto no lugar do ícone: a coluna fica leve. */
  ponto?: boolean;
  tamanho?: "apoio" | "meta";
};

/** O status do contato como texto e cor (lead, prospect, cliente, perdido), sem pílula. */
export function StatusDoContato({ status, ponto = false, tamanho }: Props) {
  return (
    <Estado
      tom={TOM_DO_STATUS[status]}
      rotulo={CONTACT_STATUS_LABEL[status]}
      icone={ponto ? <span className={s.ponto} /> : undefined}
      tamanho={tamanho}
    />
  );
}
