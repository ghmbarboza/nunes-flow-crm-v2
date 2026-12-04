import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Botao, Campo, CampoDeEscolha, Cartao, rolarAteDestaque } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Interruptor } from "@/components/settings/agenda/pecas";
import {
  RECEITAS_EXEMPLOS, WEBHOOK_EVENTOS_PAINEL, WEBHOOK_EVENTOS_SAIDA, useSaveWebhookEndpoint,
  type EndpointInput, type WebhookFormato,
} from "@/hooks/useWebhooks";
import { EditorReceita } from "./EditorReceita";
import { s } from "./pecas";

/**
 * O destino novo ou em edição, num bloco dentro do cartão. Salvar grava o mesmo de
 * antes; a linha aparece (ou muda) na lista na hora, então `aoSalvar` recebe o id
 * para a lista destacar, sem aviso de sucesso. Erro avisa e o formulário fica.
 * Ao abrir, o campo do nome vem para a vista, com o foco; Esc fecha, como o Cancelar
 * (quem abriu devolve o foco, no `onFechar`), mas só sem mudança por salvar.
 */
export function FormularioDestino({
  inicial,
  onFechar,
  aoSalvar,
}: {
  inicial: EndpointInput;
  onFechar: () => void;
  aoSalvar?: (id: string) => void;
}) {
  const salvar = useSaveWebhookEndpoint();
  const [form, setForm] = useState<EndpointInput>(inicial);
  const raiz = useRef<HTMLDivElement>(null);
  const nome = useRef<HTMLInputElement>(null);

  // Aberto embaixo do topo da seção, ele podia nascer fora da vista. Rola até o campo do
  // nome (com o rótulo), e não até o formulário: mais alto que a tela (no celular, com a
  // lista de eventos), o navegador alinharia o fim dele, e o campo com o foco ficaria acima
  // da vista. O CSS desconta o topo preso e o dock do celular (`.formulario`). O foco não
  // rola de novo: a rolagem (suave, ou direta para quem pede menos movimento) já foi pedida.
  useEffect(() => {
    rolarAteDestaque(nome.current?.closest("[data-campo]") ?? nome.current ?? raiz.current);
    nome.current?.focus({ preventScroll: true });
  }, []);

  // Com mudança por salvar, o Esc não descarta o que foi digitado: fechar é no Cancelar.
  const sujo = JSON.stringify(form) !== JSON.stringify(inicial);

  // Só a tecla que nasce no próprio formulário: o Esc de uma lista aberta por cima (o
  // Formato, o exemplo da receita) fecha só a lista, que mora fora dele na página.
  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (!raiz.current?.contains(e.target as Node)) return;
    if (sujo) return;
    e.preventDefault();
    onFechar();
  };

  const painel = form.format === "painel_preditivo";
  const receita = form.format === "receita";
  const todos = !painel && form.events.includes("*");
  const eventosVisiveis = painel
    ? WEBHOOK_EVENTOS_SAIDA.filter((ev) => WEBHOOK_EVENTOS_PAINEL.includes(ev.value))
    : WEBHOOK_EVENTOS_SAIDA;

  const trocarFormato = (format: WebhookFormato) => {
    setForm((f) => ({
      ...f,
      format,
      // No painel já vêm marcados os três eventos que ele usa.
      events: format === "painel_preditivo" ? [...WEBHOOK_EVENTOS_PAINEL] : f.events,
      // Receita nova começa pelo exemplo mais simples, para o editor nunca abrir vazio.
      recipe: format === "receita" && !(f.recipe ?? "").trim() ? RECEITAS_EXEMPLOS[0].json : f.recipe,
    }));
  };

  const alternar = (evento: string, marcado: boolean) => {
    setForm((f) => {
      const semTodos = f.events.filter((e) => e !== "*");
      if (evento === "*") return { ...f, events: marcado ? ["*"] : [] };
      return { ...f, events: marcado ? [...semTodos, evento] : semTodos.filter((e) => e !== evento) };
    });
  };

  const submeter = async () => {
    try {
      const r = await salvar.mutateAsync(form);
      onFechar();
      if (r?.id) aoSalvar?.(r.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o destino.");
    }
  };

  return (
    <div ref={raiz} className={s.formulario} onKeyDown={aoTeclar}>
      <Cartao
        tom="canvas"
        recheio="compacto"
        ariaLabel={form.id ? `Editar o destino ${inicial.name}` : "Novo destino"}
        data-testid="webhook-form"
      >
        <div className={s.pilha}>
          <div className={s.grade} data-colunas={receita ? undefined : "2"}>
            <Campo
              ref={nome}
              id="wh-nome"
              rotulo="Nome"
              placeholder="Ex.: Plataforma de Lançamento"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            {!receita && (
              <Campo
                id="wh-url"
                rotulo="Endereço de destino"
                type="url"
                inputMode="url"
                placeholder="https://..."
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
            )}
          </div>

          <CampoDeEscolha
            id="wh-formato"
            rotulo="Formato"
            dica={
              receita ? (
                "O endereço, os eventos e a autenticação vêm da própria receita. Testar executa o evento de teste da receita de verdade no destino. Se a ferramenta não aceitar, o registro mostra o passo e a resposta."
              ) : painel ? (
                <>
                  Cole aqui o endereço do webhook que aparece no Painel (Configurações › Integrações › CRM). O Painel acha
                  o corretor pelo e-mail do responsável do negócio, então cada responsável precisa ter usuário lá com o mesmo
                  e-mail. O segredo deste destino vai no cabeçalho <code className={s.codigo}>x-webhook-secret</code>. Negócio
                  perdido não é enviado, porque o Painel não tem esse status.
                </>
              ) : undefined
            }
          >
            <Select value={form.format} onValueChange={(v) => trocarFormato(v as WebhookFormato)}>
              <SelectTrigger
                id="wh-formato"
                className={classesCampo.gatilho}
                aria-describedby={receita || painel ? "wh-formato-dica" : undefined}
                data-testid="webhook-format"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="flowcrm">Padrão do FlowCRM (envelope assinado)</SelectItem>
                <SelectItem value="painel_preditivo">Painel Preditivo de Metas</SelectItem>
                <SelectItem value="receita">Receita (qualquer API com documentação)</SelectItem>
              </SelectContent>
            </Select>
          </CampoDeEscolha>

          {receita && <EditorReceita texto={form.recipe ?? ""} onChange={(v) => setForm((f) => ({ ...f, recipe: v }))} />}

          {!receita && (
            <fieldset className={s.grupo}>
              <legend className={s.rotulo}>Eventos</legend>
              {!painel && (
                <label className={s.opcao}>
                  <Checkbox checked={todos} onCheckedChange={(v) => alternar("*", v === true)} />
                  Todos os eventos, inclusive os que forem criados depois
                </label>
              )}
              {!todos && (
                <div className={s.opcoes} data-colunas="2">
                  {eventosVisiveis.map((ev) => (
                    <label key={ev.value} className={s.opcao}>
                      <Checkbox checked={form.events.includes(ev.value)} onCheckedChange={(v) => alternar(ev.value, v === true)} />
                      <span>
                        {ev.label} <code className={s.codigo}>{ev.value}</code>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          )}

          <Interruptor
            id="wh-ativo"
            rotulo="Ativo"
            dica="Desativado, o destino não recebe nada."
            ligado={form.is_active}
            aoMudar={(v) => setForm({ ...form, is_active: v })}
          />

          <div className={s.botoes}>
            <Botao variante="contorno" onClick={onFechar}>Cancelar</Botao>
            <Botao onClick={submeter} carregando={salvar.isPending} data-testid="webhook-salvar">Salvar destino</Botao>
          </div>
        </div>
      </Cartao>
    </div>
  );
}
