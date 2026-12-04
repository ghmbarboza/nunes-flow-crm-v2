import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Ban, Copy, KeyRound, RotateCcw } from "lucide-react";
import {
  Aviso, Botao, Campo, Cartao, CartaoTopo, Estado, EstadoVazio, Tabela, type ColunaDaTabela, type TomEstado,
} from "@/components/via";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { Confirmar } from "@/components/settings/Confirmar";
import { ErroDeLeitura } from "@/components/settings/integracoes/ErroDeLeitura";
import {
  WEBHOOK_ACOES_ENTRADA, useCreateWebhookKey, useSetWebhookKeyActive, useWebhookInboundKeys, useWebhookInboundLogs,
  type WebhookInboundKey, type WebhookInboundLog,
} from "@/hooks/useWebhooks";
import { quandoComHora } from "@/lib/format";
import { ICONE_MENU, copiar, s } from "./pecas";

const RESULTADO: Record<string, { rotulo: (l: WebhookInboundLog) => string; tom: TomEstado }> = {
  success: { rotulo: () => "Deu certo", tom: "sucesso" },
  failed: { rotulo: (l) => `Erro ${l.http_status ?? ""}`.trim(), tom: "erro" },
  duplicate: { rotulo: () => "Repetida", tom: "neutro" },
};
const PROCESSANDO = { rotulo: () => "Processando", tom: "andamento" as TomEstado };

function ResultadoDaChamada({ log }: { log: WebhookInboundLog }) {
  const r = RESULTADO[log.status] ?? PROCESSANDO;
  return <Estado tom={r.tom} rotulo={r.rotulo(log)} />;
}

function SituacaoDaChave({ chave }: { chave: WebhookInboundKey }) {
  return chave.is_active ? <Estado tom="sucesso" rotulo="Ativa" /> : <Estado tom="neutro" rotulo="Revogada" />;
}

const usoDaChave = (k: WebhookInboundKey) => (k.last_used_at ? `Usada ${quandoComHora(k.last_used_at)}` : "Nunca usada");

/**
 * Receber: uma chave por sistema que manda dados para o CRM, com o endereço, os
 * exemplos de corpo e o registro das chamadas.
 */
export function Receber() {
  const leituraDasChaves = useWebhookInboundKeys();
  const leituraDosLogs = useWebhookInboundLogs();
  const { data: chaves, isLoading: carregandoChaves } = leituraDasChaves;
  const { data: logs, isLoading: carregandoLogs } = leituraDosLogs;
  const criar = useCreateWebhookKey();
  const alternar = useSetWebhookKeyActive();
  const [nome, setNome] = useState("");
  const [nova, setNova] = useState<string | null>(null);
  const [revogando, setRevogando] = useState<WebhookInboundKey | null>(null);
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/webhook-inbound`;

  const exemploCurl = (chave: string) =>
    `curl -X POST ${url} \\\n  -H "Authorization: Bearer ${chave}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"event":"lead.created","data":{"name":"Maria","email":"maria@empresa.com"}}'`;

  // A chave nova aparece na hora, com o "copie agora": sem aviso de sucesso.
  const criarChave = async (e: FormEvent) => {
    e.preventDefault();
    // Sem nome a chave não se distingue das outras na lista (INT-27).
    if (!nome.trim() || criar.isPending) return;
    try {
      const r = await criar.mutateAsync(nome);
      setNova(r.key);
      setNome("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível criar a chave.");
    }
  };

  // Revogar e reativar mudam a linha na hora: sem aviso de sucesso. Revogar avisa a
  // falha e relança, para a confirmação ficar aberta.
  const mudarChave = async (k: WebhookInboundKey, ativa: boolean) => {
    try {
      await alternar.mutateAsync({ id: k.id, ativa });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível alterar a chave.");
      throw err;
    }
  };

  const colunasDasChaves: ColunaDaTabela<WebhookInboundKey>[] = [
    {
      id: "chave",
      titulo: "Chave",
      celula: (k) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{k.name}</span>
          <span className={s.celulaApoio}>{k.key_prefix}…</span>
        </span>
      ),
    },
    { id: "uso", titulo: "Último uso", celula: (k) => <span className={s.meta}>{usoDaChave(k)}</span> },
    { id: "situacao", titulo: "Situação", celula: (k) => <SituacaoDaChave chave={k} /> },
  ];

  const colunasDosLogs: ColunaDaTabela<WebhookInboundLog>[] = [
    { id: "acao", titulo: "Ação", celula: (l) => <code className={s.codigo}>{l.action ?? "(inválida)"}</code> },
    { id: "resultado", titulo: "Resultado", celula: (l) => <ResultadoDaChamada log={l} /> },
    {
      id: "detalhe",
      titulo: "Detalhe",
      celula: (l) => (l.error ? <span className={s.celulaErro} title={l.error}>{l.error}</span> : null),
    },
    { id: "quando", titulo: "Quando", celula: (l) => <span className={s.meta}>{quandoComHora(l.created_at)}</span> },
  ];

  return (
    <section className={s.secao} aria-labelledby="wh-receber-titulo" data-testid="webhooks-receber">
      <CartaoTopo
        id="wh-receber-titulo"
        nivel={3}
        titulo="Receber de outros sistemas"
        apoio="Cada sistema que manda dados para o CRM usa uma chave própria."
      />

      <div className={s.pilha}>
        <div className={s.campoComBotao}>
          <Campo id="wh-inbound-url" rotulo="Endereço do webhook de entrada" readOnly value={url} className={s.mono} />
          <Botao variante="contorno" icone={<Copy size={18} strokeWidth={1.5} />} onClick={() => copiar(url, "Endereço copiado.")}>
            Copiar
          </Botao>
        </div>
        <p className={s.texto}>
          Mande a chave no cabeçalho <code className={s.codigo}>Authorization: Bearer fcrm_...</code> (ou{" "}
          <code className={s.codigo}>x-webhook-token</code>). Com <code className={s.codigo}>Idempotency-Key</code>, a mesma
          chamada nunca é processada duas vezes.
        </p>
      </div>

      <form className={s.campoComBotao} onSubmit={criarChave}>
        <Campo
          id="wh-chave-nome"
          rotulo="Nome da chave"
          placeholder="Ex.: TypeFlow"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          data-testid="webhook-key-name"
        />
        <Botao
          type="submit"
          icone={<KeyRound size={18} strokeWidth={1.5} />}
          disabled={!nome.trim()}
          carregando={criar.isPending}
          data-testid="webhook-key-criar"
        >
          Criar chave
        </Botao>
      </form>

      {nova && (
        <Cartao tom="canvas" recheio="compacto" ariaLabelledby="wh-chave-nova-titulo" data-testid="webhook-new-key">
          <div className={s.pilha}>
            {/* A única vez que a chave aparece: o aviso de atenção, e o leitor de tela ouve na hora. */}
            <div id="wh-chave-nova-titulo">
              <Aviso tom="atencao" compacto>Copie a chave agora: ela não aparece de novo.</Aviso>
            </div>
            <div className={s.campoComBotao}>
              <Campo id="wh-chave-nova" rotulo="Chave nova" readOnly value={nova} className={s.mono} />
              <Botao variante="contorno" icone={<Copy size={18} strokeWidth={1.5} />} onClick={() => copiar(nova, "Chave copiada.")}>
                Copiar
              </Botao>
            </div>
            <pre className={s.bloco} tabIndex={0} aria-label="Exemplo de chamada com a chave nova">{exemploCurl(nova)}</pre>
            <div className={s.botoes}>
              <Botao variante="contorno" tamanho="compacto" onClick={() => setNova(null)}>Já copiei</Botao>
            </div>
          </div>
        </Cartao>
      )}

      {/* Com erro, a lista vazia diria "nenhuma chave ainda": o erro fica no lugar dela. */}
      {leituraDasChaves.isError && chaves === undefined ? (
        <ErroDeLeitura
          titulo="Não foi possível carregar as chaves de entrada"
          tentando={leituraDasChaves.isFetching}
          aoTentarDeNovo={() => void leituraDasChaves.refetch()}
        />
      ) : (
        <Tabela<WebhookInboundKey>
          rotulo="Chaves de entrada"
          linhas={chaves ?? []}
          chave={(k) => k.id}
          colunas={colunasDasChaves}
          carregando={!!carregandoChaves}
          apagada={(k) => !k.is_active}
          vazio={
            <EstadoVazio
              compacto
              forma="tabela"
              nivelTitulo={4}
              oQueFalta="Nenhuma chave ainda"
              porQueImporta="Crie uma chave para cada sistema que manda dados para o CRM."
              acao={null}
            />
          }
          acoes={(k) => (
            <MenuDaLinha rotulo={`Ações para a chave ${k.name}`} testId="webhook-key-acoes">
              {k.is_active ? (
                <DropdownMenuItem onSelect={() => setRevogando(k)} data-testid="webhook-key-revogar">
                  <Ban className={ICONE_MENU} strokeWidth={1.5} />
                  Revogar
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onSelect={() => void mudarChave(k, true).catch(() => undefined)}
                  disabled={alternar.isPending}
                  data-testid="webhook-key-reativar"
                >
                  <RotateCcw className={ICONE_MENU} strokeWidth={1.5} />
                  Reativar
                </DropdownMenuItem>
              )}
            </MenuDaLinha>
          )}
          celular={{
            titulo: (k) => k.name,
            detalhe: (k) => `${k.key_prefix}… · ${usoDaChave(k)}`,
            lado: (k) => <SituacaoDaChave chave={k} />,
          }}
          atributosDaLinha={(k) => ({ "data-testid": "webhook-key-row", "data-ativa": k.is_active ? "true" : "false" })}
          testId="webhook-chaves"
          className={s.tabelaNoCartao}
        />
      )}

      <div className={s.pilha}>
        <p className={s.rotulo}>O que o CRM entende</p>
        <ul className={s.lista}>
          {WEBHOOK_ACOES_ENTRADA.map((a) => (
            <li key={a.value}>
              <details className={s.exemplo}>
                <summary>
                  <span>
                    <code className={s.codigo}>{a.value}</code> {a.label}
                  </span>
                </summary>
                <pre className={s.bloco} tabIndex={0} aria-label={`Exemplo da ação ${a.value}`}>{a.example}</pre>
              </details>
            </li>
          ))}
        </ul>
        <p className={s.texto}>
          Também aceita os nomes que as soluções já usam (envelope.completed, transaction.confirmed, booking.created,
          feedback.received…) e, sem campo event, trata o corpo como um lead novo.
        </p>
      </div>

      <div className={s.pilha}>
        <p className={s.rotulo} id="wh-chamadas-titulo">Últimas chamadas recebidas</p>
        {leituraDosLogs.isError && logs === undefined ? (
          <ErroDeLeitura
            titulo="Não foi possível carregar as últimas chamadas recebidas"
            tentando={leituraDosLogs.isFetching}
            aoTentarDeNovo={() => void leituraDosLogs.refetch()}
          />
        ) : (
          <Tabela<WebhookInboundLog>
            rotulo="Últimas chamadas recebidas"
            linhas={logs ?? []}
            chave={(l) => l.id}
            colunas={colunasDosLogs}
            carregando={!!carregandoLogs}
            vazio={
              <EstadoVazio
                compacto
                forma="tabela"
                nivelTitulo={4}
                oQueFalta="Nenhuma chamada ainda"
                porQueImporta="Cada chamada ao endereço de entrada aparece aqui, com o erro quando falha."
                acao={null}
              />
            }
            celular={{
              titulo: (l) => l.action ?? "(inválida)",
              detalhe: (l) => [quandoComHora(l.created_at), l.error].filter(Boolean).join(" · "),
              lado: (l) => <ResultadoDaChamada log={l} />,
            }}
            atributosDaLinha={() => ({ "data-testid": "webhook-inbound-log-row" })}
            testId="webhook-chamadas"
            className={s.tabelaNoCartao}
          />
        )}
      </div>

      <Confirmar
        aberto={!!revogando}
        titulo={revogando ? `Revogar a chave "${revogando.name}"?` : ""}
        descricao="As chamadas com esta chave passam a ser recusadas na hora. Dá para reativar depois."
        acao="Revogar chave"
        aoConfirmar={() => (revogando ? mudarChave(revogando, false) : undefined)}
        aoFechar={() => setRevogando(null)}
        testId="webhook-key-revogar-confirmar"
      />
    </section>
  );
}
