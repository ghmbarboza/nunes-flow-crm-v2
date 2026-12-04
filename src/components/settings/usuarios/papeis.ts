import type { AppRole } from "@/types/auth";

/**
 * O nome do papel na tela. O banco grava `admin` e `member`; a pessoa lê em
 * português (CFG-20). O valor gravado não muda.
 */
export const ROTULO_DO_PAPEL: Readonly<Record<AppRole, string>> = {
  admin: "Administrador",
  member: "Membro",
};

/** Sem papel gravado, a tela trata como membro (o mesmo valor que o seletor mostra). */
export function rotuloDoPapel(papel: AppRole | null): string {
  return ROTULO_DO_PAPEL[papel ?? "member"];
}
