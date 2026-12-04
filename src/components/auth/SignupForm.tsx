import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/hooks/useAuth";
import { Aviso, Botao, Campo, CampoSenha } from "@/components/via";

import { CartaoConta, classesConta as s, RegrasDaSenha } from "./CartaoConta";
import { ConfiraEmail } from "./ConfiraEmail";
import { registrarEnvio } from "./confirmacao";
import { traduzirErroConta, type ErroConta } from "./erros";
import { ESPERA_NO_CENTRO_MS, palcoParado, TEMPO_GIRO_MS, usePalcoConta } from "./PalcoConta";
import {
  conferirSenha,
  detalheContaCriada,
  emailValido,
  ERRO_EMAIL_FORMATO,
  esquemaCriar,
  primeiroProblema,
  type CampoFormulario,
} from "./validacao";

const ANUNCIO_CRIADA = "Conta criada. Preparando o seu espaço…";
const ID_REGRAS = "su-pass-regras";

const ID_CAMPO: Record<CampoFormulario, string> = {
  nome: "su-name",
  email: "su-email",
  senha: "su-pass",
  confirmar: "su-pass2",
};

function focar(id: string) {
  setTimeout(() => {
    const el = document.getElementById(id);
    if (el && !(el as HTMLInputElement).disabled) el.focus({ preventScroll: true });
  }, 60);
}

interface Props {
  /** Instância sem ninguém: esta conta vira a administradora (o banco já faz isso). */
  primeiroAcesso?: boolean;
  /** "Já tem conta? Entrar": troca a tela dentro do mesmo palco. */
  aoEntrar?: () => void;
  /** Liga enquanto a conta é criada: o /auth não redireciona sozinho no meio da passagem. */
  aoSegurar?: (segurando: boolean) => void;
}

/**
 * Criar conta, no cartão do palco "Presença". `signUp` → a conta sem sessão (`confirmarEmail`) ou
 * sem aprovação conhecida mostra "Confira seu e-mail"; senão, `isApproved === true` vai para
 * /setup e `false` para /pending-approval. Conta aprovada: o cartão fecha no olho, o quadrado se contrai até o centro,
 * o símbolo em trânsito pousa no lugar dele com a legenda "Preparando o seu espaço" e, 660 ms
 * depois, a rota troca para /setup, onde o canal recebe o símbolo voando.
 */
export function SignupForm({ primeiroAcesso = false, aoEntrar, aoSegurar }: Props) {
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const palco = usePalcoConta();
  const queryClient = useQueryClient();

  const [nome, setNome] = useState("");
  // O e-mail digitado no Entrar vem junto (a senha nunca).
  const [email, setEmail] = useState(() => palco.email);
  const [senha, setSenha] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [emailTocado, setEmailTocado] = useState(false);
  const [criando, setCriando] = useState(false);
  const [criada, setCriada] = useState(false);
  const [erro, setErro] = useState<ErroConta | null>(null);
  const [erroCampo, setErroCampo] = useState<{ campo: CampoFormulario; mensagem: string } | null>(null);
  /** A conta espera o link: o e-mail e se ela também espera a aprovação de um admin. */
  const [confirmarEmail, setConfirmarEmail] = useState<{ email: string; precisaAprovacao: boolean } | null>(null);

  const montado = useRef(true);
  const titulo = useRef<HTMLHeadingElement>(null);
  const campoSenha = useRef<HTMLInputElement>(null);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // A lista da senha também descreve o campo, junto com o erro: quem usa leitor de tela ouve o que
  // falta e por que o botão ainda não liga. O `Campo` só liga o erro ou a dica ao
  // `aria-describedby`, e o React só reescreve o atributo quando o erro muda: depois de cada
  // render, a lista volta para o atributo.
  useLayoutEffect(() => {
    const el = campoSenha.current;
    if (!el) return;
    const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== ID_REGRAS);
    el.setAttribute("aria-describedby", [...ids, ID_REGRAS].join(" "));
  });

  const emailOk = emailValido(email);
  const erroFormatoEmail = email.trim().length > 0 && !emailOk && (emailTocado || senha.length > 0);
  const bloqueada = !(nome.trim() && emailOk && conferirSenha(senha).ok && confirmar.length > 0) || criando;

  const irPara = (destino: string) => navigate(destino, { replace: true });

  /** A passagem do palco: no fim, o símbolo em trânsito já pousou no centro com a legenda. */
  const passarEIr = async () => {
    const ok = await palco.passagem({
      voo: true,
      legenda: { titulo: "Preparando o seu espaço", detalhe: detalheContaCriada(nome.trim()) },
    });
    // Com a passagem feita, a sessão já existe: ir não depende desta tela continuar montada.
    if (ok) {
      setTimeout(() => irPara("/setup"), ESPERA_NO_CENTRO_MS);
      return;
    }
    if (montado.current) irPara("/setup");
  };

  const limparErro = (campo: CampoFormulario) => {
    if (erroCampo?.campo === campo) setErroCampo(null);
    if (erro && (erro.campo === campo || !erro.campo)) setErro(null);
  };

  const onSubmit = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (bloqueada) return;
    const parsed = esquemaCriar.safeParse({ fullName: nome, email, password: senha, confirmPassword: confirmar });
    if (!parsed.success) {
      const p = primeiroProblema(parsed.error);
      setErroCampo(p);
      focar(ID_CAMPO[p.campo]);
      return;
    }
    // Enviar durante a entrada não espera a coreografia: a tela assenta na hora.
    palco.assentar();
    const inicio = Date.now();
    setCriando(true);
    setErro(null);
    setErroCampo(null);
    aoSegurar?.(true);

    // O nome e o e-mail vão aparados (o zod já aparou): um espaço no fim não vira "domínio não permitido".
    const { fullName, email: emailLimpo } = parsed.data;
    let resposta: Awaited<ReturnType<typeof signUp>>;
    try {
      resposta = await signUp(fullName, emailLimpo, senha);
    } catch (falha) {
      resposta = { error: falha instanceof Error && falha.message ? falha.message : "falha" };
    }
    if (!montado.current) return;

    if (resposta.error) {
      const problema = traduzirErroConta(resposta.error, "criar");
      setCriando(false);
      setErro(problema);
      aoSegurar?.(false);
      if (problema.campo) focar(problema.campo === "email" ? ID_CAMPO.email : ID_CAMPO.senha);
      return;
    }
    // A conta existe: a instância já não está vazia. Sem isto, quem sai em até 5 min (o
    // staleTime do primeiro acesso) volta ao /auth em "Crie a conta de administrador".
    queryClient.setQueryData(["primeiro-acesso"], false);
    // A conta nasceu sem sessão (a confirmação de e-mail está ligada no projeto): sem o link,
    // ninguém entra, aprovado ou não. Vale antes da aprovação; quem também espera o admin vê os
    // dois passos no mesmo cartão. `isApproved` sem valor (o perfil não deu para ler) cai aqui também.
    if (resposta.confirmarEmail || resposta.isApproved === undefined) {
      registrarEnvio(emailLimpo);
      palco.definirEmail(emailLimpo);
      setCriando(false);
      setConfirmarEmail({ email: emailLimpo, precisaAprovacao: resposta.isApproved === false });
      aoSegurar?.(false);
      return;
    }
    if (resposta.isApproved === false) {
      // Sem passagem: a tela de espera mostra a mensagem no mesmo palco.
      irPara("/pending-approval");
      return;
    }

    // O anúncio vai para a tela já: da passagem em diante o cartão fica inert, e a região de
    // anúncio dele sai da árvore de acessibilidade.
    flushSync(() => setCriada(true));
    if (palcoParado()) {
      irPara("/setup");
      return;
    }
    // O botão gira pelo menos 380 ms antes de o cartão fechar.
    setTimeout(
      () => (montado.current ? void passarEIr() : irPara("/setup")),
      Math.max(0, TEMPO_GIRO_MS - (Date.now() - inicio)),
    );
  };

  if (confirmarEmail) {
    return (
      <ConfiraEmail
        email={confirmarEmail.email}
        origem="criar"
        precisaAprovacao={confirmarEmail.precisaAprovacao}
        envio={{ ok: true }}
        aoVoltar={() => aoEntrar?.()}
      />
    );
  }

  const erroDe = (campo: CampoFormulario) => (erroCampo?.campo === campo ? erroCampo.mensagem : undefined);
  const erroEmail = erroFormatoEmail
    ? ERRO_EMAIL_FORMATO
    : (erroDe("email") ?? (erro?.campo === "email" && !erro.acao ? erro.mensagem : undefined));
  const erroSenha = erroDe("senha") ?? (erro?.campo === "senha" ? erro.mensagem : undefined);
  const erroGeral = erro && (!erro.campo || erro.acao) ? erro : null;
  const anuncio = criada ? ANUNCIO_CRIADA : criando ? "Criando sua conta…" : "";

  return (
    <CartaoConta
      idTitulo="criar-titulo"
      refTitulo={titulo}
      titulo={primeiroAcesso ? "Crie a conta de administrador" : "Crie sua conta"}
      subtitulo={
        primeiroAcesso
          ? "É a primeira conta deste Flow CRM e vai administrar a plataforma. Depois você conecta o canal de atendimento."
          : "Depois você conecta o canal de atendimento e a assistente deixa o Flow CRM pronto com você."
      }
      anuncio={anuncio}
      className="auth-form-box register"
    >
      <form className={`${s.form} ${s.formLista}`} onSubmit={onSubmit} noValidate>
        <Campo
          id={ID_CAMPO.nome}
          data-testid="auth-nome"
          rotulo="Seu nome"
          type="text"
          autoComplete="name"
          value={nome}
          onChange={(e) => {
            setNome(e.target.value);
            limparErro("nome");
          }}
          placeholder="Como você quer ser chamado"
          erro={erroDe("nome")}
        />
        <Campo
          id={ID_CAMPO.email}
          data-testid="auth-email"
          rotulo="E-mail de trabalho"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            palco.definirEmail(e.target.value);
            limparErro("email");
          }}
          onBlur={() => setEmailTocado(true)}
          placeholder="voce@empresa.com.br"
          erro={erroEmail}
        />
        <CampoSenha
          ref={campoSenha}
          id={ID_CAMPO.senha}
          data-testid="auth-senha"
          rotulo="Senha"
          autoComplete="new-password"
          value={senha}
          onChange={(e) => {
            setSenha(e.target.value);
            limparErro("senha");
          }}
          placeholder="Crie uma senha"
          erro={erroSenha}
        />
        <RegrasDaSenha senha={senha} id={ID_REGRAS} />
        <CampoSenha
          id={ID_CAMPO.confirmar}
          data-testid="auth-confirmar"
          rotulo="Confirme a senha"
          rotuloMostrar="Mostrar a confirmação da senha"
          rotuloOcultar="Ocultar a confirmação da senha"
          autoComplete="new-password"
          value={confirmar}
          onChange={(e) => {
            setConfirmar(e.target.value);
            limparErro("confirmar");
          }}
          placeholder="Digite a senha de novo"
          erro={erroDe("confirmar")}
        />
        {erroGeral ? (
          <Aviso
            tom="erro"
            compacto
            acao={
              erroGeral.acao === "entrar" ? (
                <Botao variante="contorno" tamanho="compacto" onClick={aoEntrar}>
                  Entrar
                </Botao>
              ) : undefined
            }
          >
            {erroGeral.mensagem}
          </Aviso>
        ) : null}
        <Botao
          type="submit"
          tamanho="grande"
          largo
          disabled={bloqueada && !criando}
          carregando={criando}
          data-bloco="2"
          data-testid="auth-criar"
        >
          {criando ? "Criando sua conta" : "Criar conta"}
        </Botao>
      </form>
      {/* Enquanto cria a conta, a troca de tela fica travada. */}
      <p className={s.rodape} data-bloco="3" {...(criando ? { inert: "" } : {})}>
        Já tem conta?{" "}
        <button type="button" className={s.link} onClick={aoEntrar} data-testid="auth-trocar-entrar">
          Entrar
        </button>
      </p>
    </CartaoConta>
  );
}
