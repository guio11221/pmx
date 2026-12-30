# Desenvolvimento

[Documentação](../README.md) › Por dentro › Desenvolvimento

## Comandos

```powershell
npm install
npm run typecheck
npm test
npm run build
```

O `pmx` instalado com `npm link` usa a pasta `dist`, então rode `npm run build` para ver suas mudanças nele. Os testes usam o código de `src` direto.

## Testes

| Pasta | O que testa |
| --- | --- |
| `test/unit` | Classes e funções isoladas |
| `test/e2e` | A CLI e o daemon de verdade, com processos reais |

Cada arquivo de `test/e2e` cria um `Sandbox`: um projeto e uma pasta de dados temporários, com daemon próprio. Seus apps não são afetados. A suíte leva cerca de um minuto.

## Mexer no painel web

Com o painel [instalado](../guia/painel-web.md#instalar), em dois terminais na pasta `web`:

```powershell
npm start
npm run dev
```

O segundo abre a página com recarga automática. Mudanças em `web/server` pedem reiniciar o primeiro.

| Pasta de `web` | O que tem |
| --- | --- |
| `server/routes` | As rotas da API, um arquivo por assunto |
| `server/http` | O que vale para todo pedido: origem, login e erros |
| `server/auth` | Senhas, logins e limite de tentativas |
| `server/live` | As conexões com as máquinas e com as páginas, e o que é gravado e avisado a partir delas |
| `shared` | O contrato entre o servidor e a página |
| `client/src/app` | A moldura da página: menu, barra, busca e escolha da tela |
| `client/src/pages` | As telas, uma pasta para cada |
| `client/src/components` | Peças usadas por várias telas |
| `client/src/charts` | Os gráficos e as contas por trás deles |
| `client/src/live` | A conexão ao vivo e o estado que as telas compartilham |
| `client/src/lib` | Pedidos à API, endereços, tema e formatação |
| `client/src/styles` | O CSS. As cores dos dois temas ficam em `tokens.css` |

Na página, `@/` aponta para `client/src`, `@web/` para `web/shared` e `@pmx/` para `src/shared`.

Para mudar as tabelas, edite `web/prisma/schema.prisma` e rode `npm run db:migrate`. A migração criada vai para o git.

Os testes criam e apagam bancos próprios, no servidor que você indicar:

```powershell
$env:TEST_DATABASE_URL = "postgresql://postgres:SENHA@localhost:5432/postgres"
npm test
```

Mudou uma mensagem entre o agente e o painel? Aumente `LINK_PROTOCOL`, em `src/shared/link.ts`.

## Mexer na IDE

A [IDE](../guia/ide.md) fica em `desktop` e tem as próprias dependências. Nessa pasta, `npm start` monta a página e abre a IDE, e `npm run typecheck` e `npm test` conferem o código. O Electron roda o TypeScript direto, sem compilar.

| Arquivo | O que tem |
| --- | --- |
| `desktop/src/main.ts` | O início, os links `pmx://` e qual janela abre |
| `desktop/src/PanelConnection.ts` | A conversa com o painel: trocar o código, reconectar e encerrar o acesso |
| `desktop/src/IdeWindow.ts` | Uma janela, e o que a página dela não pode fazer |
| `web/client/src/ide` | A página da janela, que usa a árvore e o editor do painel |
| `web/shared/ide.ts` | O formato do link, e o que a página pode pedir ao programa |
| `web/server/routes/ide.ts` | No painel, criar o link e trocar o código pelo acesso |

A página vem com a IDE e não fala com a rede. O cookie e a chave ficam no processo principal, então um arquivo aberto não chega a eles.

### O protótipo com a base do VS Code

Fica em `ide`. O `npm start` baixa o [VSCodium](https://vscodium.com), que é o código aberto do VS Code já montado, confere a soma, põe nele o nosso nome, os ícones, a tradução e a nossa extensão, e o abre. Depois de mudar a extensão, basta fechar a IDE e rodar de novo.

| Arquivo | O que tem |
| --- | --- |
| `ide/prepareApp.ts` | A ordem do que é feito com a base |
| `ide/brand.ts` e `ide/brand` | O nome e os ícones. Se mudar algo, aumente o `BRAND` |
| `ide/language.ts` | Pôr a tradução na base e começar em português |
| `ide/extension/src/extension.ts` | Receber o link e dizer ao VS Code como chegar ao servidor |
| `ide/extension/src/AppsView.ts` | A aba com os apps e os logs |
| `ide/extension/src/Live.ts` | A conexão de onde vêm a situação e os logs, a mesma da página do painel |
| `src/shared/editorBase.ts` | A versão da base e a soma de cada arquivo |
| `src/agent/editor/EditorServer.ts` | No servidor, baixar e ligar a parte dele |
| `web/server/live/Tunnels.ts` | No painel, juntar as duas metades de cada conexão |

Para trocar a versão da base, mude o número e todas as somas em `editorBase.ts`: o programa e a parte do servidor só conversam se forem da mesma. O encaixe com o servidor é uma parte do VS Code que ainda pode mudar, então confira o caminho inteiro depois da troca.

## Criar um comando

1. Crie uma classe em `src/cli/commands` que implemente `Command`.
2. Registre-a em `src/cli/Cli.ts`. O `pmx help` a mostra sozinho.
3. Se ela precisar do daemon, acrescente o pedido em `src/shared/protocol.ts` e trate-o em `RequestHandler`.
4. Documente em [Comandos](../referencia/comandos.md). Um teste falha se faltar.

Mudou o formato de um pedido, ou o que o daemon precisa entender? Aumente `PROTOCOL_VERSION`.

## Criar um campo no pmx.json

1. `src/config/types.ts`: o tipo
2. `src/config/parseApps.ts`: a validação
3. `src/cli/init/projectFile.ts`: o valor inicial que o `init` gera
4. `schema/pmx.schema.json`: a descrição para os editores
5. [Referência do pmx.json](../referencia/pmx-json.md)

## Lançar uma versão

1. Crie `docs/versoes/<versão>.md` e acrescente-a em [Versões](../versoes/README.md) e na página inicial da documentação.
2. Mude o número com `npm version <versão> --no-git-tag-version`.
3. Rode `npm run typecheck`, `npm test` e `npm run build`.
4. Faça o commit e envie.

O número segue `maior.menor.correção`: funcionalidade nova aumenta o do meio, e correção aumenta o último. Antes da 1.0, uma versão do meio pode mudar algo que já existia, e a página dela avisa.
