import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Send, ShieldCheck } from "lucide-react";
import { Botao, BotaoLink, Campo, Cartao, CartaoTopo, Esqueleto, Estado, type Classes } from "@/components/via";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { situacaoNoResend } from "@/components/settings/email/dominio";
import { useEmailConnection } from "@/hooks/useEmailConnection";
import { useOrgApiKey } from "@/hooks/useOrgApiKey";
import {
  useCheckEmailDomain, useEmailSettings, useSaveEmailSettings, useSendTestEmail,
  type DomainStatus, type EmailProvider,
} from "@/hooks/useEmailSettings";
import estilos from "@/components/settings/email/Email.module.css";

const s = estilos as Classes<
  | "pilha" | "opcao" | "opcaoTitulo" | "opcaoDica" | "campos" | "botoes" | "linhaDoLink" | "link" | "texto"
  | "dominio" | "registros" | "registro"
>;

const INTEGRACOES = "/settings/integrations?integration=gmail";

/** O que falta para verificar o domínio: só o que falta de fato (com a chave salva, não pede a chave). */
function faltaParaVerificar(temChave: boolean, temRemetente: boolean): string {
  if (!temChave && !temRemetente) return "Cadastre a chave em Integrações e salve o e-mail do remetente para verificar o domínio.";
  if (!temChave) return "Cadastre a chave em Integrações para verificar o domínio.";
  return "Salve o e-mail do remetente para verificar o domínio.";
}

/**
 * Configurações > E-mail: por onde os e-mails da organização saem.
 *
 * Resend é o e-mail de sistema (notificações, automações, sequências) e sai em
 * nome da empresa. Gmail é a conta pessoal conectada pelo Google, usada nas
 * respostas do inbox e como reserva quando o Resend não está pronto.
 * Chave do Resend e credenciais do Google ficam em Configurações > Integrações;
 * aqui só remetente, domínio e teste de envio.
 */
export default function EmailSettings() {
  const { data: config, isLoading } = useEmailSettings();
  const salvar = useSaveEmailSettings();
  const verificarDominio = useCheckEmailDomain();
  const enviarTeste = useSendTestEmail();
  const { data: gmail } = useEmailConnection();
  const { data: temChaveResend } = useOrgApiKey("resend");

  const [provider, setProvider] = useState<EmailProvider>("gmail");
  const [fromName, setFromName] = useState("");
  const [fromEmail, setFromEmail] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [dominio, setDominio] = useState<DomainStatus | null>(null);

  useEffect(() => {
    if (!config) return;
    setProvider(config.provider === "resend" ? "resend" : "gmail");
    setFromName(config.from_name ?? "");
    setFromEmail(config.from_email ?? "");
    setReplyTo(config.reply_to ?? "");
  }, [config]);

  // Um formulário que só salva: o aviso de sucesso fica (nada na tela mostra que gravou).
  const salvarRemetente = async () => {
    try {
      await salvar.mutateAsync({
        provider,
        from_name: fromName.trim() || null,
        from_email: fromEmail.trim().toLowerCase() || null,
        reply_to: replyTo.trim().toLowerCase() || null,
      });
      toast.success("Configuração de e-mail salva.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  // O resultado aparece na hora no cartão do Resend: só o erro avisa.
  const conferirDominio = async () => {
    try {
      setDominio(await verificarDominio.mutateAsync());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível consultar o domínio.");
    }
  };

  // O e-mail chega fora da tela: o aviso diz para onde foi.
  const testar = async () => {
    try {
      const r = await enviarTeste.mutateAsync();
      toast.success(`E-mail de teste enviado para ${r.to} pelo ${r.provider === "resend" ? "Resend" : "Gmail"}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar o teste.");
    }
  };

  if (isLoading) {
    return (
      <div className={s.pilha} role="status" aria-label="Carregando a configuração de e-mail">
        <Esqueleto forma="bloco" altura={320} raio="card" />
        <Esqueleto forma="bloco" altura={160} raio="card" />
        <Esqueleto forma="bloco" altura={120} raio="card" />
      </div>
    );
  }

  const resendPronto = !!temChaveResend && !!fromEmail.trim();

  return (
    <div className={s.pilha} data-testid="email-settings">
      <Cartao ariaLabelledby="email-envio-titulo">
        <CartaoTopo
          id="email-envio-titulo"
          titulo="Por onde os e-mails saem"
          apoio="Escolha o envio e quem aparece como remetente."
        />
        <RadioGroup
          value={provider}
          onValueChange={(v) => setProvider(v as EmailProvider)}
          aria-labelledby="email-envio-titulo"
          className="grid gap-3 sm:grid-cols-2"
        >
          <label className={s.opcao} htmlFor="provider-resend">
            <RadioGroupItem value="resend" id="provider-resend" className="mt-1" data-testid="email-provider-resend" />
            <span>
              <span className={s.opcaoTitulo}>Resend (e-mail da empresa)</span>
              <span className={s.opcaoDica}>
                Notificações, automações e sequências saem em nome da empresa, de um domínio seu.
              </span>
            </span>
          </label>
          <label className={s.opcao} htmlFor="provider-gmail">
            <RadioGroupItem value="gmail" id="provider-gmail" className="mt-1" data-testid="email-provider-gmail" />
            <span>
              <span className={s.opcaoTitulo}>Gmail (conta conectada)</span>
              <span className={s.opcaoDica}>
                Tudo sai pela conta do Google de quem conectou. Sem o Resend, é a reserva das automações.
              </span>
            </span>
          </label>
        </RadioGroup>

        {/* Exemplos curtos: os três campos ficam lado a lado em 1280 e o exemplo longo saía cortado. */}
        <div className={s.campos}>
          <Campo
            id="from_name"
            rotulo="Nome do remetente"
            value={fromName}
            onChange={(e) => setFromName(e.target.value)}
            placeholder="Equipe da Empresa"
            data-testid="email-from-name"
          />
          <Campo
            id="from_email"
            rotulo="E-mail do remetente"
            type="email"
            value={fromEmail}
            onChange={(e) => setFromEmail(e.target.value)}
            placeholder="contato@empresa.com"
            data-testid="email-from-email"
          />
          <Campo
            id="reply_to"
            rotulo="Responder para (opcional)"
            type="email"
            value={replyTo}
            onChange={(e) => setReplyTo(e.target.value)}
            placeholder="vendas@empresa.com"
          />
        </div>
        <div className={s.botoes}>
          <Botao onClick={salvarRemetente} carregando={salvar.isPending} data-testid="email-save">
            Salvar
          </Botao>
          <Botao
            variante="contorno"
            icone={<Send size={18} strokeWidth={1.5} />}
            onClick={testar}
            carregando={enviarTeste.isPending}
            data-testid="email-send-test"
          >
            Enviar teste para mim
          </Botao>
        </div>
      </Cartao>

      <Cartao ariaLabelledby="email-resend-titulo" data-testid="resend-section">
        <CartaoTopo
          id="email-resend-titulo"
          titulo="Resend"
          apoio="O envio em nome da empresa, de um domínio seu."
          acao={
            <span data-testid="email-resend-chave">
              <Estado tom={temChaveResend ? "sucesso" : "atencao"} rotulo={temChaveResend ? "Chave salva" : "Falta a chave"} />
            </span>
          }
        />
        <div className={s.linhaDoLink}>
          {/* Sem a chave, o estado no topo e a frase do domínio já dizem que ela falta. */}
          {temChaveResend ? <p className={s.texto}>A chave do Resend está guardada em Integrações.</p> : null}
          <BotaoLink
            to={INTEGRACOES}
            variante="discreto"
            tamanho="compacto"
            iconeDepois={<ArrowRight size={18} strokeWidth={1.5} />}
            className={s.link}
            data-testid="email-resend-integracoes"
          >
            {temChaveResend ? "Gerenciar em Integrações" : "Cadastrar em Integrações"}
          </BotaoLink>
        </div>

        <div className={s.dominio}>
          <div className={s.botoes}>
            <Botao
              variante="contorno"
              icone={<ShieldCheck size={18} strokeWidth={1.5} />}
              onClick={conferirDominio}
              disabled={!resendPronto}
              carregando={verificarDominio.isPending}
              data-testid="email-check-domain"
            >
              Verificar domínio do remetente
            </Botao>
            {config?.domain_verified && !dominio && (
              <Estado tom="sucesso" rotulo="Domínio verificado na última consulta" />
            )}
          </div>
          {!resendPronto && <p className={s.texto}>{faltaParaVerificar(!!temChaveResend, !!fromEmail.trim())}</p>}
          {dominio && (
            <Cartao tom="canvas" recheio="compacto" data-testid="email-domain-status">
              <Estado
                tom={dominio.verified ? "sucesso" : dominio.found ? "atencao" : "erro"}
                rotulo={
                  dominio.verified
                    ? `${dominio.domain}: verificado`
                    : dominio.found
                      ? // Cadastrado sem situação ainda: aguardando, não "dominio.com: " com o fim vazio.
                        `${dominio.domain}: ${situacaoNoResend(dominio.status) || "aguardando"}`
                      : `${dominio.domain}: não cadastrado no Resend`
                }
              />
              {!dominio.verified && dominio.records.length > 0 && (
                <>
                  <p className={s.texto}>Cadastre estes registros no painel do seu domínio:</p>
                  <ul className={s.registros}>
                    {dominio.records.map((r) => (
                      <li key={`${r.type}-${r.name}`} className={s.registro}>
                        {r.record} {r.type} {r.name} = {r.value} {r.status ? `(${situacaoNoResend(r.status)})` : ""}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Cartao>
          )}
        </div>
      </Cartao>

      <Cartao ariaLabelledby="email-gmail-titulo" data-testid="gmail-section">
        <CartaoTopo
          id="email-gmail-titulo"
          titulo="Gmail"
          apoio="A conta do Google conectada. Traz as suas conversas para o CRM e envia as respostas em seu nome."
        />
        <div className={s.linhaDoLink}>
          <span data-testid="email-gmail-estado">
            <Estado
              tom={gmail ? "sucesso" : "neutro"}
              rotulo={gmail ? `Conta conectada${gmail.email ? `: ${gmail.email}` : ""}` : "Nenhuma conta conectada"}
            />
          </span>
          <BotaoLink
            to={INTEGRACOES}
            variante="discreto"
            tamanho="compacto"
            iconeDepois={<ArrowRight size={18} strokeWidth={1.5} />}
            className={s.link}
            data-testid="email-gmail-integracoes"
          >
            {gmail ? "Gerenciar em Integrações" : "Conectar em Integrações"}
          </BotaoLink>
        </div>
      </Cartao>
    </div>
  );
}
