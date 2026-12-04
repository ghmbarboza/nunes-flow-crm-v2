import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { Aviso, Botao, Campo, Cartao, CartaoTopo, Chip, Esqueleto } from "@/components/via";
import { toast } from "sonner";

const DOMAIN_REGEX = /^([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/;

/**
 * Usuários › Segurança e acesso: como novas pessoas entram (aprovação) e quais
 * domínios de e-mail podem se cadastrar. Vive dentro do cartão da seção, por isso
 * cada regra é um bloco `canvas`. Grava em `project_config` como antes; a falha do
 * servidor segue no aviso de erro (o "salvo sem gravar" é o CFG-16, da trilha Bugs).
 * Sem aviso de sucesso: o interruptor e a lista de domínios mostram o resultado.
 */
export default function SecuritySettings() {
  const [requireApproval, setRequireApproval] = useState(false);
  const [restrictDomain, setRestrictDomain] = useState(false);
  const [domains, setDomains] = useState<string[]>([]);
  const [newDomain, setNewDomain] = useState("");
  const [erroDominio, setErroDominio] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("project_config").select("key, value");
      const map: Record<string, string> = {};
      (data ?? []).forEach((r) => { map[r.key] = r.value; });
      setRequireApproval(map.require_account_approval === "true");
      setRestrictDomain(map.restrict_signup_by_domain === "true");
      setDomains((map.allowed_email_domains ?? "").split(",").map((d) => d.trim()).filter(Boolean));
      setLoading(false);
    })();
  }, []);

  const updateConfig = async (key: string, value: string) => {
    const { error } = await supabase.from("project_config").update({ value, updated_at: new Date().toISOString() }).eq("key", key);
    if (error) { toast.error(error.message); return false; }
    return true;
  };

  const onToggleApproval = async (val: boolean) => {
    setRequireApproval(val);
    await updateConfig("require_account_approval", val ? "true" : "false");
  };

  const onToggleDomain = async (val: boolean) => {
    setRestrictDomain(val);
    await updateConfig("restrict_signup_by_domain", val ? "true" : "false");
  };

  const addDomain = async (e: FormEvent) => {
    e.preventDefault();
    const d = newDomain.trim().toLowerCase();
    // A validação fica no campo: o erro aparece onde a pessoa está escrevendo.
    if (!DOMAIN_REGEX.test(d)) { setErroDominio("Escreva só o domínio, como empresa.com.br."); return; }
    if (domains.includes(d)) { setErroDominio("Este domínio já está na lista."); return; }
    setErroDominio(undefined);
    const next = [...domains, d];
    if (await updateConfig("allowed_email_domains", next.join(","))) {
      setDomains(next); setNewDomain("");
    }
  };

  const removeDomain = async (d: string) => {
    const next = domains.filter((x) => x !== d);
    if (await updateConfig("allowed_email_domains", next.join(","))) {
      setDomains(next);
    }
  };

  if (loading) {
    return (
      <div className="grid gap-4" aria-busy="true">
        <Esqueleto forma="bloco" altura={112} raio="item" rotulo="Carregando as regras de acesso" />
        <Esqueleto forma="bloco" altura={88} raio="item" />
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <Cartao as="div" tom="canvas" recheio="compacto" data-testid="seguranca-aprovacao">
        <CartaoTopo
          nivel={3}
          titulo="Exigir aprovação para novas contas"
          apoio="Quem se cadastra só entra depois que um administrador aprovar."
          acao={
            <Switch
              aria-label="Exigir aprovação para novas contas"
              checked={requireApproval}
              onCheckedChange={onToggleApproval}
            />
          }
        />
        <Aviso tom="info" compacto>
          A primeira pessoa cadastrada, o administrador, entra sempre sem aprovação.
        </Aviso>
      </Cartao>

      <Cartao as="div" tom="canvas" recheio="compacto" data-testid="seguranca-dominios">
        <CartaoTopo
          nivel={3}
          titulo="Restringir cadastro por domínio de e-mail"
          apoio="Só e-mails dos domínios da lista podem se cadastrar."
          acao={
            <Switch
              aria-label="Restringir cadastro por domínio de e-mail"
              checked={restrictDomain}
              onCheckedChange={onToggleDomain}
            />
          }
        />
        {restrictDomain && (
          <>
            <form className="flex flex-wrap items-start gap-2" onSubmit={(e) => void addDomain(e)} noValidate>
              <Campo
                id="seguranca-novo-dominio"
                rotulo="Novo domínio"
                placeholder="empresa.com.br"
                autoComplete="off"
                value={newDomain}
                erro={erroDominio}
                onChange={(e) => { setNewDomain(e.target.value); setErroDominio(undefined); }}
                className="min-w-0 flex-1 basis-56"
              />
              {/* O rótulo do campo ocupa a primeira linha: o botão desce para ficar ao lado da caixa. */}
              <Botao type="submit" variante="contorno" className="sm:mt-7">Adicionar</Botao>
            </form>
            {domains.length === 0 ? (
              <Aviso tom="atencao" compacto>
                Nenhum domínio na lista: ninguém novo consegue se cadastrar.
              </Aviso>
            ) : (
              <ul className="flex flex-wrap gap-2" aria-label="Domínios permitidos">
                {domains.map((d) => (
                  <li key={d}>
                    <Chip rotulo={d} aoRemover={() => void removeDomain(d)} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Cartao>
    </div>
  );
}
