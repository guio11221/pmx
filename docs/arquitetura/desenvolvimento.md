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

A [IDE](../guia/ide.md) fica em `ide` e tem as próprias dependências. Nessa pasta, `npm run typecheck` e `npm test` conferem o código, e o `npm start` baixa o [VSCodium](https://vscodium.com), que é o código aberto do VS Code já montado, confere a soma, põe nele o nosso nome, os ícones, a tradução e a nossa extensão, e o abre. Depois de mudar a extensão, basta fechar a IDE e rodar de novo.

| Arquivo | O que tem |
| --- | --- |
| `ide/prepareApp.ts` | A ordem do que é feito com a base |
| `ide/brand.ts` e `ide/brand` | O nome e os ícones. Se mudar algo, aumente o `BRAND` |
| `ide/languagePack.ts` | Pôr a tradução na base |
| `ide/theme.ts` | Os temas claro e escuro. As cores vêm de `web/client/src/styles/tokens.css`, então mudam junto com o painel |
| `ide/extension/src/extension.ts` | Receber o link e dizer ao VS Code como chegar ao servidor |
| `ide/extension/src/waitServer.ts` | Esperar o servidor ficar pronto, ou voltar ao painel |
| `ide/extension/src/workbench.ts` | Ligar tudo o que a janela mostra sobre o servidor |
| `ide/extension/src/Server.ts` | O servidor da janela, como o painel o vê agora. As telas leem dele |
| `ide/extension/src/views` | As listas da aba do PMX |
| `ide/extension/src/AppPages.ts` e `appPage.ts` | A página de um app |
| `ide/extension/src/HomePage.ts`, `homeSections.ts` e `recent.ts` | A página inicial, com os projetos recentes |
| `ide/extension/src/webview.ts`, `page.ts` e `media` | O que as duas páginas têm em comum. A extensão as desenha, e a página só troca o que mudou |
| `ide/extension/src/StatusBar.ts` | A barra de baixo |
| `ide/extension/src/Arrivals.ts` | Passar o ponto do código que veio com o link para a janela do projeto |
| `ide/extension/src/browser.ts` | Abrir o painel no navegador. O `openExternal` do VS Code procuraria um `localhost` no servidor |
| `ide/extension/src/ProjectSwitch.ts` e `projects.ts` | Trocar de projeto |
| `ide/extension/src/Accesses.ts` | Os acessos guardados, um por servidor |
| `ide/extension/src/AppControls.ts` | Iniciar, parar, reiniciar e abrir o log e o site de um app |
| `ide/extension/src/RepoSync.ts` | Sincronizar e voltar de versão |
| `ide/extension/src/CrashNotices.ts` | Os avisos de queda |
| `ide/extension/src/shared` | Os textos e as regras que o painel e a IDE usam. Os de mesmo nome em `web/client/src/lib` só os repassam |
| `ide/extension/src/CodeLinks.ts` | Levar de um log à linha do código |
| `ide/extension/src/codePlaces.ts` | Achar arquivos com linha em um texto. O painel usa este mesmo arquivo |
| `ide/extension/src/Live.ts` | A conexão de onde vêm a situação e os logs, a mesma da página do painel |
| `ide/extension/src/Updater.ts` | Procurar, baixar e instalar uma versão nova |
| `ide/dist.ts`, `ide/windows` e `ide/linux` | Montar os instaladores |
| `src/shared/editorBase.ts` | A versão da base e a soma de cada arquivo |
| `src/agent/editor/EditorServer.ts` | No servidor, baixar e ligar a parte dele |
| `web/server/live/Tunnels.ts` | No painel, juntar as duas metades de cada conexão |

Para trocar a versão da base, mude o número e todas as somas em `editorBase.ts`: o programa e a parte do servidor só conversam se forem da mesma. O encaixe com o servidor é uma parte do VS Code que ainda pode mudar, então confira o caminho inteiro depois da troca.

### Lançar uma versão da IDE

1. Aumente a versão, com `npm --prefix ide version 0.2.0 --no-git-tag-version`, e leve a mudança até a `master`.
2. Crie e envie a etiqueta: `git tag ide-v0.2.0` e `git push origin ide-v0.2.0`.
3. O GitHub monta os dois instaladores e cria um rascunho na [página de versões](https://github.com/guio11221/pmx/releases). Baixe, instale e confira.
4. Publique o rascunho, marcado como a versão mais recente. O botão do painel e as IDEs instaladas passam a usá-la.

O painel e as IDEs seguem sempre a versão marcada como mais recente. Se um dia o repositório tiver versões de outra coisa, elas não podem levar essa marca.

Para montar o instalador deste computador, em `ide/.dist`, use `npm run dist`. O do Linux precisa do `dpkg-deb`, então só sai em um Ubuntu ou Debian. O primeiro endereço de `node dist.ts http://localhost:8000` troca o lugar de onde a IDE baixa as versões, para testar uma atualização sem publicar.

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
