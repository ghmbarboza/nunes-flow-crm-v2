import { useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BotaoLink, Pagina } from "@/components/via";
import { NegocioCompleto } from "@/components/deals/NegocioCompleto";

// A página só embrulha o negócio: o mesmo miolo abre na janela grande de Negócios.
export default function DealDetailPage() {
  const { id } = useParams<{ id: string }>();

  return (
    <AppShell>
      <Pagina>
        <BotaoLink
          to="/deals"
          variante="discreto"
          tamanho="compacto"
          icone={<ArrowLeft size={18} strokeWidth={1.5} />}
          // A margem negativa igual ao recuo do botão alinha o ícone com o título.
          className="-ml-[var(--via-esp-4)] justify-self-start"
        >
          Negócios
        </BotaoLink>

        <NegocioCompleto id={id ?? ""} />
      </Pagina>
    </AppShell>
  );
}
