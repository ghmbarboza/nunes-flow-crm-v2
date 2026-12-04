---
name: gerar-receita
description: Escreve a receita de integração do FlowCRM (JSON do RECEITAS.md) para qualquer ferramenta com API documentada, a partir da documentação que o cliente entregou. Use quando o pedido for "integrar o CRM com X", "mandar o negócio ganho para o ERP/sistema do cliente", "criar uma receita para ..." ou quando alguém colar a documentação de uma API e pedir a integração.
---

# gerar-receita

Você vai transformar **documentação de uma API** em uma **receita** que o `webhook-dispatcher` executa (ver `RECEITAS.md`). A receita é dados, nunca código: passos HTTP com expressões JSONata sobre o evento do CRM. O que sai daqui é um JSON validado, uma prévia das requisições e a lista do que o cliente precisa fazer na tela.

## 1. Junte o que precisa antes de escrever

Leia, nesta ordem, e só então comece:

1. `RECEITAS.md` — o contrato: campos, tipos de autenticação, expressões, funções (`$telefone`, `$documento`, `$dataBR`, `$padrao`, `$centavos`), regras de captura e `tratar`, limites.
2. `WEBHOOKS.md`, seção "Eventos" — o envelope que chega em `evento`. **Só existe o que está lá**: `deal` (id, title, value, status, stage, owner, custom_fields) e `contact` (id, name, email, whatsapp, company). Não invente `contact.document` nem `deal.products`; se a ferramenta exige CPF/CNPJ ou itens, pergunte onde o cliente guarda isso (campo extra em `custom_fields`?) ou combine um valor fixo.
3. `supabase/functions/_shared/receitas/schema.json` e os exemplos em `exemplos/` (webhook genérico, Tiny, HubSpot).
4. `supabase/functions/_shared/receitas/benchmark/gestor-erp/` — uma documentação completa e a receita esperada: é o gabarito do nível de cuidado.
5. A documentação da ferramenta do cliente (arquivo, URL ou texto colado). Leia inteira antes de decidir: autenticação, ambientes, formato de erro, idempotência, limites, formatos de valor e data.

Pergunte **só** o que a documentação não responde e muda a receita, de uma vez:
- Quais eventos do CRM disparam (padrão: `deal.won`) e o que deve acontecer na ferramenta em cada um.
- Como o cliente autentica (qual tipo da tabela do `RECEITAS.md`) e se já existe conexão em `crm_connections` (`auth.tipo: "conexao"`).
- Regras de negócio que a documentação não decide: cadastrar cliente se não existir? qual lista de preço? o que vai em observações?

## 2. Confira se cabe na v1

Cabe: REST ou GraphQL com JSON, autenticação por chave, bearer, basic, OAuth2 client credentials ou refresh token, ou conexão existente; até 8 passos por evento; só HTTPS.

Não cabe (diga isso, aponte o **webhook genérico** + n8n/Make, e não gere receita quebrada): SOAP/XML, multipart/upload de arquivo, OAuth2 com login do usuário (authorization code), paginação ou leitura em massa, laços, ramificações além de `quando`, chamadas em paralelo, assinatura de corpo exigida pela ferramenta.

## 3. Desenhe os passos

Para cada evento, a sequência mínima que entrega o resultado:

- **Buscar antes de criar.** Se a ferramenta não impede duplicado (quase nenhuma impede), o primeiro passo busca pelo identificador mais estável que o evento tem (e-mail, CPF/CNPJ, id externo); captura o id (`"= resposta.total > 0 ? resposta.dados[0].id : null"`); o passo de criar leva `"quando": "= $not($exists(ctx.<id>))"`. Lembre: captura nula **não** entra em `ctx`, é isso que faz o `$exists` funcionar.
- **Idempotência.** Se a documentação oferece header de idempotência, use `idempotencia`. Se o id externo é único na ferramenta, mande o id do negócio nele. Se ela responde `409` para repetido, `"tratar": { "409": "sucesso" }` e capture o registro original do corpo do 409 (`$padrao(resposta.id, resposta.pedido.id)`).
- **Formatos como a documentação manda**, não como o CRM manda: reais com decimais ou centavos (`$centavos`), `AAAA-MM-DD` (`$substring(evento.occurred_at, 0, 10)`) ou `DD/MM/AAAA` (`$dataBR`), telefone com DDI (`$telefone`), documento só dígitos (`$documento`), `form` em vez de `json` quando a API é formulário.
- **Listas**: `$map(...)[]` (o `[]` no fim impede o JSONata de desmontar lista de um item).
- **Autenticação só no bloco `auth`.** Nunca `Authorization` nem o header da chave em `headers`; o validador recusa. `segredo` é o **nome do serviço** no Vault (`[a-z0-9_-]`), nunca o valor.
- **`tratar`** para o que foge do padrão (ex.: `404` na busca que "continua", `422` que deve virar `falhar` já é o padrão).
- **`teste`**: dados que criam um registro reconhecível e inofensivo na ferramenta ("Cliente de Teste FlowCRM", "Pedido de teste do FlowCRM", valor pequeno). Sem `teste` a receita não ativa.
- Ignore o que a documentação tem e o fluxo não usa (webhooks da ferramenta, relatórios, notas fiscais...).

## 4. Valide e olhe a prévia

Salve o JSON (sugestão: `receitas/<ferramenta>.json` na pasta de trabalho) e rode:

```
npx vite-node scripts/receita.ts validar receitas/<ferramenta>.json
npx vite-node scripts/receita.ts previa  receitas/<ferramenta>.json [evento]
```

Corrija até `validar` passar limpo. Na prévia, confira **passo a passo contra a documentação**: método, caminho, query, nomes dos campos do corpo, formatos de valor e data, header de idempotência. Valores que vêm de capturas aparecem vazios na prévia — isso é esperado.

Se a receita será usada em um projeto com a sandbox (`e2e/hard`), o cenário completo é `npm run test:hard -- receitas`.

## 5. Entregue

Na resposta, nesta ordem:

1. O JSON da receita (ou o caminho do arquivo).
2. **Segredos a cadastrar na tela** (Configurações → Webhooks → destino com formato Receita → "Salvar no Vault"): nome do serviço e **o que colar** conforme o tipo (`api_key`/`bearer`: a chave; `basic`: `usuario:senha`; OAuth2: JSON com `client_id`, `client_secret` e, no refresh, `refresh_token`).
3. Eventos a assinar no destino (vêm das chaves de `eventos`).
4. O que o botão **Testar** vai criar na ferramenta do cliente, para ele saber antes de apertar.
5. **Suposições a confirmar no Testar**: nomes de campos de resposta deduzidos da documentação (`resposta.dados[0].id`...), códigos de erro, unidade dos valores. É o Testar que prova; a documentação só sugere.

## Erros que o benchmark pega

Centavos onde a API quer reais (e vice-versa) · campo do envelope que não existe · `Authorization` em `headers` · criar sem buscar antes · `$exists` em captura que pode vir nula sem a regra de captura nula · `$map` sem `[]` em lista de um item · `409` sem `tratar` · receita sem `teste` · id de passo repetido · mais de 8 passos · URL `http://` · valor de segredo dentro da receita.
