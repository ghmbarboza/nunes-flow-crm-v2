import { useState } from "react";
import { Plus } from "lucide-react";
import { Botao } from "@/components/via";
import { ApiKeyDialog } from "@/components/settings/ApiKeyDialog";
import { useInvalidateApiKeysRegistry } from "@/hooks/useApiKeysRegistry";

/** A ação da seção "Chaves cadastradas" (no topo dela, em Integrações): cadastrar uma chave de API. */
export function NewApiKeyButton({ cadastrados = [] }: { cadastrados?: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const invalidar = useInvalidateApiKeysRegistry();

  return (
    <>
      <Botao
        variante="contorno"
        tamanho="compacto"
        icone={<Plus size={18} strokeWidth={1.5} />}
        onClick={() => setOpen(true)}
        data-testid="nova-chave-api"
      >
        Nova chave
      </Botao>
      <ApiKeyDialog open={open} onOpenChange={setOpen} cadastrados={cadastrados} onSaved={invalidar} />
    </>
  );
}
