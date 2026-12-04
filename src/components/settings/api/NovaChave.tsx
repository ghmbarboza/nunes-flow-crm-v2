import { useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { Botao, Campo, MensagemCampo, cx, type Classes } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { API_SCOPES, useCreateApiKey } from "@/hooks/useApiKeys";
import { copiarTexto } from "./copiar";
import estilos from "./Api.module.css";

const s = estilos as Classes<"formulario" | "escopos" | "grade" | "escopo" | "chave" | "texto">;

const ESCOPOS_INICIAIS = ["contacts:read", "deals:read", "pipelines:read"];
const LIMITE_PADRAO = 120;

/**
 * A janela da chave nova: o nome, o que ela pode fazer e o limite por minuto. Depois de
 * criar, mostra a chave uma vez só (o CRM guarda só uma impressão dela).
 */
export function NovaChave({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const criar = useCreateApiKey();
  const [nome, setNome] = useState("");
  const [escopos, setEscopos] = useState<string[]>(ESCOPOS_INICIAIS);
  // Texto, para dar para apagar e digitar outro número sem o campo pular para 120.
  const [limite, setLimite] = useState(String(LIMITE_PADRAO));
  const [chave, setChave] = useState<string | null>(null);

  const fechar = (o: boolean) => {
    if (!o) {
      setNome("");
      setEscopos(ESCOPOS_INICIAIS);
      setLimite(String(LIMITE_PADRAO));
      setChave(null);
    }
    onOpenChange(o);
  };

  const semEscopo = escopos.length === 0;
  const pronto = !!nome.trim() && !semEscopo;

  const gerar = async () => {
    if (!pronto) return;
    try {
      // O mesmo de antes: vazio ou zero vira 120.
      const r = await criar.mutateAsync({ name: nome, scopes: escopos, rateLimit: Number(limite) || LIMITE_PADRAO });
      setChave(r.key);
    } catch (e) {
      // O que foi digitado fica na janela: é só tentar de novo.
      toast.error(e instanceof Error ? e.message : "Não foi possível criar a chave.");
    }
  };

  const alternar = (valor: string, marcado: boolean) =>
    setEscopos((atual) => (marcado ? [...atual, valor] : atual.filter((x) => x !== valor)));

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{chave ? "Chave criada" : "Nova chave de API"}</DialogTitle>
          <DialogDescription>
            {chave
              ? "Copie agora. Por segurança, o CRM guarda só uma impressão da chave."
              : "Dê o nome da ferramenta que vai usar a chave e escolha o que ela pode fazer."}
          </DialogDescription>
        </DialogHeader>
        {chave ? (
          <div className={s.formulario}>
            <pre className={s.chave} data-testid="api-key-value">{chave}</pre>
            <div>
              <Botao
                variante="contorno"
                icone={<Copy size={18} strokeWidth={1.5} />}
                onClick={() => void copiarTexto(chave, "Chave copiada. Guarde em lugar seguro: ela não aparece de novo.")}
              >
                Copiar chave
              </Botao>
            </div>
          </div>
        ) : (
          <div className={s.formulario}>
            <Campo
              id="api-key-name"
              rotulo="Nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Nina Zernio, n8n, site..."
              autoComplete="off"
              data-testid="api-key-name"
            />
            <fieldset className={s.escopos} aria-describedby={semEscopo ? "api-key-escopos-erro" : undefined}>
              <legend className={classesCampo.rotulo}>O que a chave pode fazer</legend>
              <div className={s.grade}>
                {API_SCOPES.map((e) => (
                  // A linha toda marca o escopo: o hover mostra que ela é clicável. Só
                  // -ml-2 (sem -mr): o fundo não invade a coluna ao lado.
                  <label
                    key={e.value}
                    className={cx(
                      s.escopo,
                      "-ml-2 flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-[var(--via-canvas)] motion-reduce:transition-none",
                    )}
                  >
                    <Checkbox
                      checked={escopos.includes(e.value)}
                      onCheckedChange={(v) => alternar(e.value, v === true)}
                      aria-label={e.label}
                      data-testid={`api-key-escopo-${e.value}`}
                    />
                    {e.label}
                  </label>
                ))}
              </div>
              <MensagemCampo id="api-key-escopos" erro={semEscopo ? "Escolha pelo menos uma permissão." : undefined} />
            </fieldset>
            <Campo
              id="api-key-limit"
              rotulo="Chamadas por minuto"
              type="number"
              inputMode="numeric"
              largura="curta"
              min={10}
              max={3000}
              value={limite}
              onChange={(e) => setLimite(e.target.value)}
              dica="Acima disso, a chamada é recusada até o minuto seguinte."
            />
          </div>
        )}
        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={() => fechar(false)}>
            {chave ? "Fechar" : "Cancelar"}
          </Botao>
          {!chave && (
            <Botao onClick={() => void gerar()} disabled={!pronto} carregando={criar.isPending} data-testid="api-key-create">
              Criar chave
            </Botao>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
