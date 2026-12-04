import { useState } from "react";
import { FlaskConical, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import { CartaoTopo, Estado, EstadoVazio, Tabela, type ColunaDaTabela, type TomEstado } from "@/components/via";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { ApiKeyDialog } from "@/components/settings/ApiKeyDialog";
import { Confirmar } from "@/components/settings/Confirmar";
import { NewApiKeyButton } from "@/components/settings/NewApiKeyButton";
import { ErroDeLeitura } from "@/components/settings/integracoes/ErroDeLeitura";
import { nomeDoServico } from "@/components/settings/integracoes/nomeDoServico";
import { ICONE_MENU, s } from "@/components/settings/integracoes/estilos";
import { useApiKeysRegistry, useInvalidateApiKeysRegistry, type ApiKeyRegistryRow } from "@/hooks/useApiKeysRegistry";

type StatusChave = "valid" | "invalid" | "unconfigured" | "checking" | undefined;

const SITUACAO: Record<NonNullable<StatusChave> | "nenhum", { tom: TomEstado; rotulo: string }> = {
  valid: { tom: "sucesso", rotulo: "Ativa" },
  invalid: { tom: "erro", rotulo: "Inválida" },
  unconfigured: { tom: "atencao", rotulo: "Não configurada" },
  checking: { tom: "andamento", rotulo: "Verificando…" },
  nenhum: { tom: "neutro", rotulo: "Não verificada" },
};

/**
 * "Chaves cadastradas", a última seção de Integrações: sempre à vista, com o "Nova chave"
 * no topo dela e o vazio do kit quando não há chave. É uma seção de lista, sem cartão
 * (como as listas do Funil e da IA).
 * Cada linha mostra o nome que a pessoa lê ("Twilio: Account SID"), nunca o nome técnico
 * do cofre; a chave do sistema da empresa leva o nome dele, quando a página sabe
 * (`nomesDosSistemas`). A linha abre o "Alterar"; "Testar" e "Remover" ficam no "...".
 */
export function ApiKeysList({ nomesDosSistemas }: { nomesDosSistemas?: Readonly<Record<string, string>> }) {
  const { data: chaves, isLoading, isError, isFetching, refetch } = useApiKeysRegistry();
  const invalidar = useInvalidateApiKeysRegistry();
  const [status, setStatus] = useState<Record<string, StatusChave>>({});
  const [editando, setEditando] = useState<ApiKeyRegistryRow | null>(null);
  const [removendo, setRemovendo] = useState<ApiKeyRegistryRow | null>(null);

  // A linha some da lista quando a chave sai: sem aviso de sucesso. O erro avisa e
  // relança, para a confirmação ficar aberta.
  const remover = async (servico: string) => {
    const { error } = await supabase.functions.invoke("delete-api-key", {
      body: { service_name: servico },
    });
    if (error) {
      const mensagem = (await erroDeFunction(error, "Falha ao remover a chave.")).message;
      toast.error(mensagem);
      throw new Error(mensagem);
    }
    invalidar();
  };

  const testar = async (servico: string) => {
    const anterior = status[servico];
    setStatus((p) => ({ ...p, [servico]: "checking" }));
    const { data, error } = await supabase.functions.invoke("validate-api-key", {
      body: { service_name: servico },
    });

    // Falha da function não é veredito sobre a chave do usuário.
    if (error) {
      setStatus((p) => ({ ...p, [servico]: anterior }));
      toast.error((await erroDeFunction(error, "Não foi possível validar a chave.")).message);
      return;
    }

    const aviso = typeof data?.aviso === "string" && data.aviso.trim() ? data.aviso : null;

    // Não deu para falar com o provedor: não é veredito, o selo fica como estava.
    if (data?.status === "error") {
      setStatus((p) => ({ ...p, [servico]: anterior }));
      toast.error(aviso ?? "Não deu para testar a chave agora. Tente de novo.");
      return;
    }

    setStatus((p) => ({ ...p, [servico]: (data?.status as StatusChave) ?? "invalid" }));
    if (data?.status === "valid") {
      if (aviso) toast.warning(aviso);
      else toast.success("Chave válida");
    }
    else if (data?.status === "unconfigured") toast.error("Chave não configurada");
    else toast.error("Chave inválida");
  };

  const nome = (c: ApiKeyRegistryRow) => nomeDoServico(c.service_name, c.label, nomesDosSistemas);
  const situacao = (c: ApiKeyRegistryRow) => {
    const { tom, rotulo } = SITUACAO[status[c.service_name] ?? "nenhum"];
    return <Estado tom={tom} rotulo={rotulo} />;
  };

  const colunas: ColunaDaTabela<ApiKeyRegistryRow>[] = [
    {
      id: "servico",
      titulo: "Serviço",
      principal: true,
      celula: (c) => <span className={s.celulaTitulo}>{nome(c)}</span>,
    },
    { id: "situacao", titulo: "Situação", celula: situacao },
  ];

  return (
    <section className={s.corpo} aria-labelledby="chaves-cadastradas-titulo" data-testid="chaves-cadastradas">
      <CartaoTopo
        id="chaves-cadastradas-titulo"
        nivel={2}
        titulo="Chaves cadastradas"
        apoio="As chaves guardadas no cofre da empresa. O valor nunca volta para a tela."
        acao={<NewApiKeyButton cadastrados={(chaves ?? []).map((c) => c.service_name)} />}
      />
      {/* Com erro, a lista vazia diria "nenhuma chave": o erro fica no lugar dela. */}
      {isError && chaves === undefined ? (
        <ErroDeLeitura titulo="Não foi possível carregar as chaves" tentando={isFetching} aoTentarDeNovo={() => void refetch()} />
      ) : (
        <Tabela<ApiKeyRegistryRow>
          rotulo="Chaves cadastradas"
          linhas={chaves ?? []}
          chave={(c) => c.service_name}
          colunas={colunas}
          carregando={isLoading}
          vazio={
            <EstadoVazio
              compacto
              forma="tabela"
              nivelTitulo={3}
              oQueFalta="Nenhuma chave cadastrada"
              porQueImporta={'As chaves que você guarda nos cartões acima ou em "Nova chave" aparecem aqui.'}
              acao={null}
            />
          }
          aoAbrir={setEditando}
          acoes={(c) => (
            <MenuDaLinha rotulo={`Ações da chave ${nome(c)}`} testId="chave-acoes">
              <DropdownMenuItem onSelect={() => setEditando(c)} data-testid="chave-alterar">
                <Pencil className={ICONE_MENU} strokeWidth={1.5} />
                Alterar
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={status[c.service_name] === "checking"}
                onSelect={() => void testar(c.service_name)}
                data-testid="chave-testar"
              >
                <FlaskConical className={ICONE_MENU} strokeWidth={1.5} />
                Testar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setRemovendo(c)} data-testid="chave-remover">
                <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
                Remover
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{ titulo: nome, lado: situacao }}
          atributosDaLinha={(c) => ({ "data-testid": `chave-${c.service_name}` })}
        />
      )}

      <ApiKeyDialog
        open={!!editando}
        onOpenChange={(o) => !o && setEditando(null)}
        service={editando?.service_name ?? null}
        nome={editando ? nome(editando) : undefined}
        onSaved={invalidar}
      />

      <Confirmar
        aberto={!!removendo}
        titulo={removendo ? `Remover a chave "${nome(removendo)}"?` : ""}
        descricao="O que usa esta chave para de funcionar até você cadastrar outra. A chave sai do cofre e não dá para recuperar."
        acao="Remover chave"
        aoConfirmar={() => (removendo ? remover(removendo.service_name) : undefined)}
        aoFechar={() => setRemovendo(null)}
        testId="chave-remover-confirmar"
      />
    </section>
  );
}
