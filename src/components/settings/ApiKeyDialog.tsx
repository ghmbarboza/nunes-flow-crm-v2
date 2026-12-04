import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import { Botao, Campo, CampoSenha, Chip } from "@/components/via";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ApiKeyTutorialDialog } from "@/components/settings/ApiKeyTutorialDialog";
import { nomeDoServico } from "@/components/settings/integracoes/nomeDoServico";
import { s } from "@/components/settings/integracoes/estilos";
import { API_KEY_TUTORIALS, tutorialDoServico } from "@/lib/apiKeyTutorials";

/**
 * Diálogo de cadastro/alteração de chave de API: mesmo conteúdo de antes
 * (serviços sugeridos + tutorial passo a passo), aberto pelo "Nova chave" e pela
 * linha da lista "Chaves cadastradas".
 */
export function ApiKeyDialog({
  open,
  onOpenChange,
  service = null,
  nome,
  cadastrados = [],
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Serviço em edição; `null` cadastra uma chave nova. */
  service?: string | null;
  /** O nome que a lista mostra para o serviço em edição (com o nome do sistema da empresa, quando ela sabe). */
  nome?: string;
  /** Os serviços que já têm chave na lista: a "Nova chave" de um deles troca a de antes. */
  cadastrados?: readonly string[];
  onSaved?: () => void;
}) {
  const [serviceName, setServiceName] = useState(service ?? "");
  const [apiKey, setApiKey] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Os erros dos campos só aparecem depois de tentar salvar.
  const [tentou, setTentou] = useState(false);

  useEffect(() => {
    // Fechou: a chave sai da memória. Abriu: começa limpo.
    setApiKey("");
    setTentou(false);
    if (open) setServiceName(service ?? "");
  }, [open, service]);

  const erroServico = tentou && !serviceName.trim() ? "Escolha ou escreva o serviço." : undefined;
  const erroChave = tentou && !apiKey.trim() ? "Cole a chave." : undefined;

  const save = async () => {
    const sn = serviceName.trim();
    setTentou(true);
    if (!sn || !apiKey.trim()) return;
    setSalvando(true);
    const { data, error } = await supabase.functions.invoke("store-api-key", {
      body: { service_name: sn, api_key: apiKey, label: sn },
    });
    setSalvando(false);
    // Recusada: a chave digitada fica no campo, para corrigir sem colar de novo.
    if (error) { toast.error((await erroDeFunction(error, "Falha ao salvar chave.")).message); return; }
    if (!data?.success) { toast.error(data?.error ?? "Falha ao salvar chave."); return; }
    setApiKey(""); // guardada no cofre: não fica mais na memória da tela
    // A chave nova aparece na lista na hora. Ao alterar, ou ao cadastrar de novo um serviço
    // que já está na lista (a chave de antes é trocada), nada muda na tela: aí o aviso diz.
    if (service) toast.success("Chave armazenada com segurança");
    else if (cadastrados.includes(sn)) toast.success("Chave trocada. A de antes deixou de valer.");
    if (typeof data.aviso === "string" && data.aviso.trim()) toast.warning(data.aviso);
    onOpenChange(false);
    onSaved?.();
  };

  const tip = tutorialDoServico(serviceName);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{service ? `Alterar a chave: ${nome ?? nomeDoServico(service)}` : "Nova chave"}</DialogTitle>
          <DialogDescription>
            A chave é guardada no cofre e nunca volta para a tela depois de salva.
          </DialogDescription>
        </DialogHeader>
        <form
          className={s.corpo}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {/* Alterando, o serviço já está no título: o nome técnico não aparece. */}
          {!service && (
            <div className={s.parte}>
              <Campo
                id="api-key-service"
                rotulo="Serviço"
                value={serviceName}
                onChange={(e) => setServiceName(e.target.value)}
                placeholder="Exemplo: openai"
                autoComplete="off"
                erro={erroServico}
              />
              <div className={s.sugestoes} role="group" aria-label="Serviços sugeridos">
                {Object.entries(API_KEY_TUTORIALS).map(([key, t]) => (
                  <span key={key} data-testid="api-key-suggestion">
                    <Chip rotulo={t.label} selecionado={serviceName === key} aoClicar={() => setServiceName(key)} />
                  </span>
                ))}
              </div>
            </div>
          )}
          <CampoSenha
            id="api-key-value"
            rotulo="Chave de API"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            autoComplete="off"
            erro={erroChave}
            rotuloMostrar="Mostrar a chave"
            rotuloOcultar="Ocultar a chave"
          />
          {tip && (
            <div className={s.acoes}>
              <ApiKeyTutorialDialog service={serviceName} />
              <a href={tip.url} target="_blank" rel="noopener noreferrer" className={s.linkExterno}>
                <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" /> Como obter a chave de {tip.label}
              </a>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Botao variante="contorno" onClick={() => onOpenChange(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={salvando}>Salvar</Botao>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
