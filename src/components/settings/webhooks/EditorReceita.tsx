import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import { AreaTexto, Aviso, Botao, CampoDeEscolha, CampoSenha } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RECEITAS_EXEMPLOS, usePreviewReceita, useSalvarSegredoReceita, type PreviaReceita } from "@/hooks/useWebhooks";
import { s } from "./pecas";

/** Nome do serviço no cofre que a receita cita (auth.segredo), ou null se não usa segredo. */
function segredoDaReceita(texto: string): { servico: string; tipo: string } | null {
  try {
    const r = JSON.parse(texto) as { auth?: { tipo?: string; segredo?: string } };
    const tipo = r?.auth?.tipo ?? "";
    const servico = r?.auth?.segredo;
    return typeof servico === "string" && servico ? { servico, tipo } : null;
  } catch {
    return null;
  }
}

const DICA_SEGREDO: Record<string, string> = {
  api_key: "Cole a chave de API da ferramenta.",
  bearer: "Cole o token que vai em Authorization: Bearer.",
  basic: "Cole usuário:senha, separados por dois-pontos.",
  oauth2_client_credentials: 'Cole um JSON com client_id e client_secret, por exemplo {"client_id":"...","client_secret":"..."}.',
  oauth2_refresh: "Cole um JSON com client_id, client_secret e refresh_token. O refresh_token novo, quando a ferramenta devolver, é gravado sozinho.",
};

/**
 * O editor da receita (RECEITAS.md): começar de um exemplo, o JSON, a validação com a
 * prévia das requisições (sem enviar nada) e o segredo que a receita cita, guardado no
 * cofre. Segredo nunca vai na receita.
 */
export function EditorReceita({ texto, onChange }: { texto: string; onChange: (v: string) => void }) {
  const previa = usePreviewReceita();
  const salvarSegredo = useSalvarSegredoReceita();
  const [exemplo, setExemplo] = useState<string>("");
  const [valorSegredo, setValorSegredo] = useState("");
  const segredo = useMemo(() => segredoDaReceita(texto), [texto]);
  const resultado: PreviaReceita | undefined = previa.data;

  // Nada na tela mostra que o segredo foi para o cofre (o campo só esvazia): o aviso fica.
  const guardarSegredo = async () => {
    if (!segredo) return;
    try {
      await salvarSegredo.mutateAsync({ servico: segredo.servico, valor: valorSegredo });
      setValorSegredo("");
      toast.success(`Segredo "${segredo.servico}" salvo no cofre.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o segredo.");
    }
  };

  return (
    <div className={s.pilha} data-testid="receita-editor">
      <CampoDeEscolha
        id="wh-exemplo"
        rotulo="Começar de um exemplo"
        dica="A receita diz a autenticação, os passos e o mapeamento (contrato em RECEITAS.md). O segredo fica no cofre: a receita só cita o nome dele."
      >
        <Select
          value={exemplo}
          onValueChange={(v) => {
            setExemplo(v);
            const ex = RECEITAS_EXEMPLOS.find((e) => e.value === v);
            if (ex) onChange(ex.json);
          }}
        >
          <SelectTrigger id="wh-exemplo" className={classesCampo.gatilho} aria-describedby="wh-exemplo-dica" data-testid="receita-exemplo">
            <SelectValue placeholder="Escolha um exemplo ou escreva a sua" />
          </SelectTrigger>
          <SelectContent>
            {RECEITAS_EXEMPLOS.map((e) => <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </CampoDeEscolha>

      <AreaTexto
        id="wh-receita"
        rotulo="Receita (JSON)"
        linhas={16}
        spellCheck={false}
        className={s.mono}
        value={texto}
        onChange={(e) => onChange(e.target.value)}
        data-testid="receita-json"
      />

      <div className={s.acoes}>
        <Botao
          variante="contorno"
          tamanho="compacto"
          icone={<ShieldCheck size={18} strokeWidth={1.5} />}
          disabled={!texto.trim()}
          carregando={previa.isPending}
          onClick={() => previa.mutate(texto)}
          data-testid="receita-validar"
        >
          Validar e ver a prévia
        </Botao>
        <span className={s.texto}>Monta as requisições do evento de teste sem enviar nada.</span>
      </div>

      {previa.isError && (
        <Aviso tom="erro" compacto>
          {previa.error instanceof Error ? previa.error.message : "Não foi possível validar a receita."}
        </Aviso>
      )}
      {resultado?.ok === false && (
        <div data-testid="receita-erros">
          <Aviso tom="erro" titulo="A receita tem erros">
            <ul className={s.erros}>
              {resultado.erros.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </Aviso>
        </div>
      )}
      {resultado?.ok === true && (
        <div className={s.pilha} data-testid="receita-previa">
          <p className={s.texto}>
            Receita válida. Evento de teste <code className={s.codigo}>{resultado.evento}</code> · autenticação: {resultado.autenticacao}.
          </p>
          {resultado.passos.map((p) => (
            <details key={p.id} className={s.exemplo}>
              <summary>
                <span className={s.codigo}>{p.id} · {p.metodo} {p.url || "(URL não montada)"}</span>
              </summary>
              {p.quando && <p className={s.texto}>Só quando: <code className={s.codigo}>{p.quando}</code></p>}
              {p.corpo && <pre className={s.bloco} tabIndex={0} aria-label={`Corpo do passo ${p.id}`}>{p.corpo}</pre>}
              {p.observacao && <p className={s.texto}>{p.observacao}</p>}
            </details>
          ))}
        </div>
      )}

      {/* Uma parte do formulário, separada pela linha fina: ele já é o bloco canvas, e
          outro bloco dentro dele seria caixa dentro de caixa. */}
      {segredo && segredo.tipo !== "nenhuma" && segredo.tipo !== "conexao" && (
        <section className={s.parte} aria-label="Segredo da receita" data-testid="receita-segredo">
          <p className={s.rotulo}>
            Segredo <code className={s.codigo}>{segredo.servico}</code> no cofre
          </p>
          <div className={s.campoComBotao}>
            <CampoSenha
              id="wh-segredo-valor"
              rotulo="Valor do segredo"
              rotuloMostrar="Mostrar o segredo"
              rotuloOcultar="Ocultar o segredo"
              autoComplete="off"
              className={s.mono}
              value={valorSegredo}
              onChange={(e) => setValorSegredo(e.target.value)}
              data-testid="receita-segredo-valor"
            />
            <Botao
              variante="contorno"
              disabled={!valorSegredo.trim()}
              carregando={salvarSegredo.isPending}
              onClick={guardarSegredo}
            >
              Salvar no cofre
            </Botao>
          </div>
          <p className={s.texto}>
            {DICA_SEGREDO[segredo.tipo] ?? "Cole o valor do segredo."} Se já estiver cadastrado, deixe em branco.
          </p>
        </section>
      )}
    </div>
  );
}
