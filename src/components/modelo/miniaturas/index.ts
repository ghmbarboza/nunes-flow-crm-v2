import type { ComponentType } from "react";
import type { AreaDoModelo } from "@/lib/modeloDoCRM";
import { MiniaturaAgenda } from "./Agenda";
import { MiniaturaContatos } from "./Contatos";
import { MiniaturaDashboard } from "./Dashboard";
import { MiniaturaEmail } from "./Email";
import { MiniaturaEmpresas } from "./Empresas";
import { MiniaturaMetas } from "./Metas";
import { MiniaturaNegocios } from "./Negocios";
import { MiniaturaProdutos } from "./Produtos";
import { MiniaturaTarefas } from "./Tarefas";
import { MiniaturaVoz } from "./Voz";
import { MiniaturaWhatsApp } from "./WhatsApp";
import type { PropsMiniatura } from "./tipos";

export type { PropsMiniatura } from "./tipos";

/** Uma tela de exemplo por área do modelo (o Record obriga a ter todas). */
export const MINIATURAS: Record<AreaDoModelo, ComponentType<PropsMiniatura>> = {
  dashboard: MiniaturaDashboard,
  metas: MiniaturaMetas,
  contatos: MiniaturaContatos,
  empresas: MiniaturaEmpresas,
  negocios: MiniaturaNegocios,
  tarefas: MiniaturaTarefas,
  agenda: MiniaturaAgenda,
  produtos: MiniaturaProdutos,
  whatsapp: MiniaturaWhatsApp,
  email: MiniaturaEmail,
  voz: MiniaturaVoz,
};
