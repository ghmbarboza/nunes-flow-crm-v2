import { describe, expect, it } from "vitest";
import { sistemaPorId } from "@/lib/sistemas";
import { guiaDeAcesso, guiaDoManual, minutosDoSistema, type GuiaDeAcesso } from "./guiasDeAcesso";
import type { ChaveDaAnalise } from "./jornada";

const LINK = "https://flow.exemplo.com/conexao/volta";

function urls(guia: GuiaDeAcesso): string[] {
  return guia.partes.flatMap((p) => (p.abrir ? [p.abrir.url] : []));
}

describe("guiaDeAcesso", () => {
  it("Omie: os textos da proposta, o custo antes e o botão de abrir na primeira parte", () => {
    const g = guiaDeAcesso("omie")!;
    expect(g.sistema).toBe("omie");
    expect(g.titulo).toBe("Onde fica a chave do Omie");
    expect(g.custo).toBe("Antes de começar: para liberar essa conexão, o próprio Omie cobra R$ 49,90 por mês. Quer seguir?");
    expect(g.partes.map((p) => p.texto)).toEqual([
      "Entre no Omie com o usuário de administrador. Só ele vê a chave.",
      "Em “Meus Aplicativos”, toque na engrenagem do cartão da sua empresa. Depois, toque em “Resumo do App”.",
      "No fim da página, em “Chave de Integração (API)”, está a chave de acesso. Copie a “App Key”, a primeira parte, e cole aqui embaixo.",
      "Toque em “exibir”, copie a “App Secret”, a segunda parte, e cole aqui embaixo.",
    ]);
    expect(g.partes[0].abrir).toEqual({ rotulo: "Abrir o Omie", url: "https://app.omie.com.br/login" });
    expect(g.partes[1].seNaoAchar).toBe("Se “Meus Aplicativos” não aparece, o seu usuário não é o administrador. Quem criou a conta do Omie consegue ver.");
    expect(g.partes.map((p) => p.campo ?? null)).toEqual([null, null, { nome: "app_key", rotulo: "App Key" }, { nome: "app_secret", rotulo: "App Secret" }]);
  });

  it("Tiny: os textos da proposta, sem custo, e o Token na última parte", () => {
    const g = guiaDeAcesso("tiny")!;
    expect(g.titulo).toBe("Onde fica a chave do Tiny");
    expect(g.custo).toBeUndefined();
    expect(g.partes.map((p) => p.texto)).toEqual([
      "Entre no Tiny com um usuário de administrador.",
      "Toque em “Menu”, em “Início” e em “Extensões da Olist”. Em “Vendas”, ache “Token API”, a extensão que cria a chave de acesso, e toque em “Instalar”. Confirme.",
      "Toque em “Menu” de novo e em “Configurações”. Abra a aba “E-commerce” e toque em “Token API”.",
      "Copie o que está no campo “Token”, que é a chave de acesso, e cole aqui embaixo.",
    ]);
    expect(g.partes[0].abrir).toEqual({ rotulo: "Abrir o Tiny", url: "https://erp.tiny.com.br/login/" });
    expect(g.partes[1].seNaoAchar).toBe("Se “Token API”, a extensão da chave de acesso, não aparece, o seu plano do Tiny pode ser o Começar, que não tem essa conexão.");
    expect(g.partes.map((p) => p.campo ?? null)).toEqual([null, null, null, { nome: "token", rotulo: "Token" }]);
  });

  it("Bling: as 5 partes, o Client ID e depois o Client Secret, e o nome e o link para copiar", () => {
    const g = guiaDeAcesso("bling", { linkDeVolta: LINK })!;
    expect(g.titulo).toBe("Como criar o aplicativo no Bling");
    expect(g.custo).toBeUndefined();
    expect(g.partes.map((p) => p.texto)).toEqual([
      "Abra a “Área do Integrador” do Bling e entre com o usuário de administrador.",
      "Toque em “Criar aplicativo” e escolha “privado”.",
      "Preencha assim. Nome: Flow CRM. Link de redirecionamento, o endereço para onde o Bling volta depois da autorização: o link abaixo. Categoria e descrição: as que você quiser.",
      "Em “Lista de escopos”, que são as permissões do aplicativo, marque Contatos, Produtos e Estoque. Depois, salve.",
      "Abra “Informações do app”. Copie o “Client ID”, o nome do aplicativo para o Bling, e cole aqui embaixo.",
    ]);
    expect(g.partes[0].abrir).toEqual({ rotulo: "Abrir o Bling", url: "https://www.bling.com.br/login" });
    expect(g.partes[0].seNaoAchar).toBe(
      "Se a “Área do Integrador” não aparece, o seu usuário pode não ser o administrador, ou o seu plano do Bling pode não ter a conexão com outros programas (a “API”).",
    );
    expect(g.partes[2].copiar).toEqual([
      { rotulo: "Nome", valor: "Flow CRM" },
      { rotulo: "Link de redirecionamento", valor: LINK },
    ]);
    expect(g.partes[4].campo).toEqual({ nome: "client_id", rotulo: "Client ID" });
    expect(g.partes[4].depois).toEqual({ texto: "Agora o “Client Secret”, a senha do aplicativo.", campo: { nome: "client_secret", rotulo: "Client Secret" } });
    expect(g.partes.filter((p) => p.campo)).toHaveLength(1);
  });

  it("Bling sem o link de volta: a frase troca e o link sai do Copiar (o nome fica)", () => {
    for (const linkDeVolta of [undefined, null, "", "   "]) {
      const parte = guiaDeAcesso("bling", { linkDeVolta })!.partes[2];
      expect(parte.texto).toBe(
        "Preencha assim. Nome: Flow CRM. Link de redirecionamento, o endereço para onde o Bling volta depois da autorização: ainda não tenho esse link. Toque em “Precisa de ajuda?”, lá no alto, e o suporte do Flow CRM te passa o link. Categoria e descrição: as que você quiser.",
      );
      expect(parte.copiar).toEqual([{ rotulo: "Nome", valor: "Flow CRM" }]);
    }
    expect(guiaDeAcesso("bling")!.partes[2].copiar).toHaveLength(1);
  });

  it("os campos de Omie e Tiny são os do catálogo, na mesma ordem", () => {
    for (const id of ["omie", "tiny"]) {
      const doGuia = guiaDeAcesso(id)!.partes.flatMap((p) => (p.campo ? [p.campo] : []));
      const doCatalogo = (sistemaPorId(id)?.chave.campos ?? []).map((c) => ({ nome: c.nome, rotulo: c.rotulo }));
      expect(doCatalogo.length).toBeGreaterThan(0);
      expect(doGuia).toEqual(doCatalogo);
    }
  });

  it("todo endereço de abrir é https e só a primeira parte tem o botão de abrir", () => {
    for (const id of ["omie", "tiny", "bling"]) {
      const g = guiaDeAcesso(id, { linkDeVolta: LINK })!;
      expect(urls(g)).toHaveLength(1);
      expect(g.partes[0].abrir).toBeDefined();
      for (const url of urls(g)) expect(new URL(url).protocol).toBe("https:");
    }
  });

  it("nenhum texto tem travessão", () => {
    for (const id of ["omie", "tiny", "bling"]) {
      for (const comLink of [LINK, null]) {
        const g = guiaDeAcesso(id, { linkDeVolta: comLink })!;
        const textos = [g.titulo, g.custo ?? "", ...g.partes.flatMap((p) => [p.texto, p.seNaoAchar ?? "", p.depois?.texto ?? ""])];
        for (const t of textos) expect(t).not.toContain("—");
      }
    }
  });

  it("fora do catálogo, ou sem id: null", () => {
    expect(guiaDeAcesso("conta-azul")).toBeNull();
    expect(guiaDeAcesso(null)).toBeNull();
    expect(guiaDeAcesso(undefined)).toBeNull();
    expect(guiaDeAcesso("")).toBeNull();
  });
});

describe("guiaDoManual", () => {
  const chave = (extra: Partial<ChaveDaAnalise> = {}): ChaveDaAnalise => ({ modo: "chave", nome_no_sistema: "Token", passos: [], ...extra });

  it("com os passos do manual: uma parte por passo, e a última pede o primeiro campo", () => {
    const g = guiaDoManual("Conta Azul", chave({
      passos: ["Entre como administrador.", "  ", "Abra “Integrações”.", "Copie o token e cole aqui."],
      campos: [
        { nome: "token", rotulo: "Token", onde_achar: "Em “Integrações”, no fim da página." },
        { nome: "segredo", rotulo: "Segredo" },
      ],
    }));
    expect(g.titulo).toBe("Onde fica a chave do Conta Azul");
    expect(g.custo).toBeUndefined();
    expect(g.partes.map((p) => p.texto)).toEqual(["Entre como administrador.", "Abra “Integrações”.", "Copie o token e cole aqui."]);
    expect(g.partes.map((p) => p.campo ?? null)).toEqual([null, null, { nome: "token", rotulo: "Token" }]);
    expect(g.partes[2].seNaoAchar).toBe("Em “Integrações”, no fim da página.");
    expect(g.partes.some((p) => p.abrir)).toBe(false);
  });

  it("sem passos: as 3 partes genéricas da proposta, com o nome do sistema", () => {
    for (const c of [chave(), null, undefined]) {
      const g = guiaDoManual("Agendor", c);
      expect(g.titulo).toBe("Onde fica a chave do Agendor");
      expect(g.partes.map((p) => p.texto)).toEqual([
        "Entre no Agendor com um usuário de administrador.",
        "Procure em “Configurações”, ou no seu nome no alto da tela, por “API”, “Token” ou “Integrações”. É assim que muitos sistemas chamam a chave de acesso.",
        "Se ele pedir, crie uma chave nova. Copie a chave inteira e cole aqui embaixo.",
      ]);
      expect(g.partes.some((p) => p.abrir || p.seNaoAchar)).toBe(false);
      expect(g.custo).toBeUndefined();
    }
  });

  it("sem campos: a última parte pede a chave inteira", () => {
    const g = guiaDoManual("Agendor", chave({ passos: ["Abra “API”.", "Copie o token."] }));
    expect(g.partes.map((p) => p.campo ?? null)).toEqual([null, { nome: "_", rotulo: "chave" }]);
    expect(guiaDoManual("Agendor", null).partes[2].campo).toEqual({ nome: "_", rotulo: "chave" });
  });

  // Item 25 da correção: com mais de um campo, a última parte genérica pede a primeira parte pelo nome, com o artigo certo.
  it("com mais de um campo e sem passos: a última parte pede a primeira parte pelo nome", () => {
    const fem = guiaDoManual("Agendor", chave({ campos: [{ nome: "chave_api", rotulo: "Chave da API" }, { nome: "senha", rotulo: "Senha" }] }));
    expect(fem.partes[2].texto).toBe("Se ele pedir, crie uma chave nova. Copie a “Chave da API”, a primeira parte da chave, e cole aqui embaixo.");
    const masc = guiaDoManual("Agendor", chave({ campos: [{ nome: "usuario", rotulo: "Usuário" }, { nome: "senha", rotulo: "Senha" }] }));
    expect(masc.partes[2].texto).toBe("Se ele pedir, crie uma chave nova. Copie o “Usuário”, a primeira parte da chave, e cole aqui embaixo.");
    expect(masc.partes[2].campo).toEqual({ nome: "usuario", rotulo: "Usuário" });
  });

  it("com campos e sem passos: as partes genéricas pedem o primeiro campo", () => {
    const g = guiaDoManual("Agendor", chave({ campos: [{ nome: "token", rotulo: "Token da API" }] }));
    expect(g.partes).toHaveLength(3);
    expect(g.partes[2].campo).toEqual({ nome: "token", rotulo: "Token da API" });
    expect(g.partes[2].seNaoAchar).toBeUndefined();
  });
});

describe("minutosDoSistema", () => {
  it("Omie e Tiny 5, Bling 15, fora do catálogo 10", () => {
    expect([minutosDoSistema("omie"), minutosDoSistema("tiny"), minutosDoSistema("bling"), minutosDoSistema(null), minutosDoSistema("x")]).toEqual([5, 5, 15, 10, 10]);
  });
});
