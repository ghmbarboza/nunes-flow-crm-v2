import { useState } from "react";
import { Phone, PlugZap, Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { BotaoLink, CONSULTA_DO_CELULAR, EstadoVazio, Estado, Tabela, useMidia, type ColunaDaTabela } from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { useAuth } from "@/hooks/useAuth";
import { INBOUND_LABEL, useVoiceAction, type PhoneNumber, type VoiceStatus } from "@/hooks/useVoz";
import { ConectarNumero } from "./ConectarNumero";
import { avisarErro, erroDoNumero, estadoDoNumero, numeroLegivel } from "./formato";
import { ESCOLHA, s } from "./estilos";

const OPCOES_DE_ENTRADA = Object.entries(INBOUND_LABEL);

function EstadoNaCelula({ n }: { n: PhoneNumber }) {
  const { tom, rotulo } = estadoDoNumero(n);
  // Flex de bloco: solto na linha, o Estado se alinha pelo pé do ícone e sobe uns 3 px.
  return (
    <span className="flex items-center" data-testid="voz-numero-estado">
      <Estado tom={tom} rotulo={rotulo} />
    </span>
  );
}

/**
 * Os números da voz numa `Tabela`. Mudar o comportamento ou a saída não avisa: o
 * controle mostra o valor salvo assim que a lista volta. Remover pede confirmação e
 * também não avisa: a linha some. No celular, os dois ajustes ficam no "...".
 */
export function NumerosDaVoz({ status }: { status: VoiceStatus }) {
  const { isAdmin } = useAuth();
  const acao = useVoiceAction();
  const noCelular = useMidia(CONSULTA_DO_CELULAR);
  const [removendo, setRemovendo] = useState<PhoneNumber | null>(null);
  const [destaque, setDestaque] = useState<string | null>(null);

  const mudar = async (body: Record<string, unknown>, oQueFalhou: string) => {
    try {
      await acao.mutateAsync(body);
    } catch (e) {
      avisarErro(oQueFalhou, e);
    }
  };

  const mudarEntrada = (n: PhoneNumber, valor: string) =>
    mudar({ action: "number_update", phone_number_id: n.id, inbound_behavior: valor }, "Não foi possível mudar as ligações recebidas.");
  const mudarSaida = (n: PhoneNumber, ligado: boolean) =>
    mudar({ action: "number_update", phone_number_id: n.id, outbound_enabled: ligado }, "Não foi possível mudar as ligações feitas.");
  const conectar = (n: PhoneNumber) =>
    mudar({ action: "number_update", phone_number_id: n.id, reconnect: true }, "Não foi possível conectar o número ao agente.");

  const remover = async () => {
    const alvo = removendo;
    setRemovendo(null);
    if (!alvo) return;
    await mudar({ action: "number_release", phone_number_id: alvo.id }, "Não foi possível remover o número.");
  };

  const entrada = (n: PhoneNumber) =>
    isAdmin ? (
      <Select value={n.inbound_behavior} onValueChange={(v) => void mudarEntrada(n, v)}>
        <SelectTrigger className={`${ESCOLHA} w-60`} aria-label={`Ligações recebidas em ${numeroLegivel(n.e164)}`} data-testid="voz-numero-entrada">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {OPCOES_DE_ENTRADA.map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
        </SelectContent>
      </Select>
    ) : (
      INBOUND_LABEL[n.inbound_behavior] ?? n.inbound_behavior
    );

  const saida = (n: PhoneNumber) =>
    isAdmin ? (
      <label className={s.interruptor}>
        <Switch
          checked={n.outbound_enabled}
          onCheckedChange={(v) => void mudarSaida(n, v)}
          aria-label={`Faz ligações por ${numeroLegivel(n.e164)}`}
          data-testid="voz-numero-saida"
        />
        {n.outbound_enabled ? "Sim" : "Não"}
      </label>
    ) : n.outbound_enabled ? (
      "Sim"
    ) : (
      "Não"
    );

  const colunas: ColunaDaTabela<PhoneNumber>[] = [
    {
      id: "numero",
      titulo: "Número",
      celula: (n) => {
        const erro = erroDoNumero(n);
        return (
          <span className={s.celulaDupla}>
            <span className={s.celulaTitulo} style={{ fontVariantNumeric: "tabular-nums" }}>{numeroLegivel(n.e164)}</span>
            {n.label ? <span className={s.celulaApoio}>{n.label}</span> : null}
            {erro ? <span className={s.celulaErro}>{erro}</span> : null}
          </span>
        );
      },
    },
    { id: "situacao", titulo: "Situação", celula: (n) => <EstadoNaCelula n={n} /> },
    { id: "entrada", titulo: "Ligações recebidas", interativa: true, celula: entrada },
    { id: "saida", titulo: "Faz ligações", interativa: true, celula: saida },
  ];

  const menu = (n: PhoneNumber) => (
    <MenuDaLinha rotulo={`Ações para ${numeroLegivel(n.e164)}`} testId="voz-numero-acoes">
      {noCelular ? (
        <>
          <DropdownMenuLabel>Ligações recebidas</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={n.inbound_behavior} onValueChange={(v) => void mudarEntrada(n, v)}>
            {OPCOES_DE_ENTRADA.map(([k, v]) => (
              <DropdownMenuRadioItem key={k} value={k} className="min-h-11">{v}</DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={n.outbound_enabled}
            onCheckedChange={(v) => void mudarSaida(n, v === true)}
            className="min-h-11"
          >
            Faz ligações
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
        </>
      ) : null}
      {!n.elevenlabs_phone_number_id ? (
        <DropdownMenuItem onSelect={() => void conectar(n)} className="min-h-11 min-[900px]:min-h-0">
          <PlugZap className="mr-2 h-4 w-4" strokeWidth={1.5} />
          Conectar ao agente
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem onSelect={() => setRemovendo(n)} className="min-h-11 min-[900px]:min-h-0" data-testid="voz-numero-remover">
        <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
        Remover número
      </DropdownMenuItem>
    </MenuDaLinha>
  );

  return (
    <div className={s.secao} data-testid="voz-numeros">
      <p className={`${s.apoio} flex flex-wrap items-center gap-x-3 gap-y-1`} data-testid="voz-credenciais">
        <span>Credenciais do Twilio e do ElevenLabs em Configurações &gt; Integrações.</span>
        {isAdmin ? (
          <BotaoLink
            to="/settings/integrations?integration=twilio"
            variante="discreto"
            tamanho="compacto"
            data-testid="voz-gerenciar-credenciais"
          >
            Gerenciar
          </BotaoLink>
        ) : null}
      </p>

      <Tabela<PhoneNumber>
        rotulo="Números"
        linhas={status.numbers}
        chave={(n) => n.id}
        colunas={colunas}
        destaque={destaque}
        vazio={
          <EstadoVazio
            forma="tabela"
            icone={<Phone size={20} strokeWidth={1.5} />}
            oQueFalta="Nenhum número ainda"
            porQueImporta="A IA atende e liga por um número do Twilio. Importe um que você já tem ou compre um novo abaixo."
            acao={null}
          />
        }
        acoes={isAdmin ? menu : undefined}
        // No celular o estado desce para a linha de baixo: ao lado, ele cortava o próprio número.
        celular={{
          titulo: (n) => (n.label ? `${numeroLegivel(n.e164)} · ${n.label}` : numeroLegivel(n.e164)),
          detalhe: (n) => (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <EstadoNaCelula n={n} />
              <span>
                {INBOUND_LABEL[n.inbound_behavior] ?? n.inbound_behavior} · {n.outbound_enabled ? "faz ligações" : "não faz ligações"}
              </span>
            </span>
          ),
        }}
        atributosDaLinha={(n) => ({ "data-testid": `voz-numero-${n.e164}` })}
        testId="voz-lista-numeros"
      />

      {isAdmin ? <ConectarNumero aoConectar={setDestaque} /> : null}

      <AlertDialog open={!!removendo} onOpenChange={(aberto) => !aberto && setRemovendo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover este número?</AlertDialogTitle>
            <AlertDialogDescription>
              {removendo ? (
                <>
                  <strong className="font-medium" style={{ color: "var(--via-tinta)" }}>{numeroLegivel(removendo.e164)}</strong>.
                  {" "}Ele sai do agente de voz e do CRM. Continua na sua conta do Twilio.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={remover} data-testid="voz-remover-confirmar">
              Remover número
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
