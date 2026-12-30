# IDE

[Documentação](../README.md) › Guias › IDE

A PMX IDE é um programa do seu computador, para Windows e Linux, que edita os arquivos de um projeto direto no servidor. Você a abre pelo [painel web](painel-web.md), que continua no navegador: ela já chega conectada, sem SSH e sem digitar endereço.

Ela usa a base aberta do VS Code, com os mesmos recursos: terminal, Git, depurador, temas e extensões. As cores são as do painel.

## Instalar

No painel, clique em **Abrir na IDE** e depois em **Baixar a IDE**. Os arquivos também estão na [página de versões](https://github.com/guio11221/pmx/releases/latest).

| Sistema | Arquivo | Como instalar |
| --- | --- | --- |
| Windows 10 ou mais novo | `PMX-IDE-windows-x64.exe` | Abra o arquivo. Não precisa ser administrador |
| Ubuntu, Debian e derivados | `PMX-IDE-linux-x64.deb` | `sudo apt install ./PMX-IDE-linux-x64.deb` |

O instalador do Windows ainda não tem assinatura digital, então o sistema pode mostrar "O Windows protegeu o computador". Se você o baixou do endereço acima, clique em **Mais informações** e em **Executar assim mesmo**.

Em outro sistema, ou para usar o que está na pasta do PMX, com o Node.js 22.18 ou mais novo:

```powershell
npm --prefix ide ci
npm --prefix ide start
```

A primeira vez baixa cerca de 220 MB.

## Atualizar

A IDE procura uma versão nova ao abrir e a cada hora, baixa em segundo plano, com o andamento na barra de baixo, e pergunta se pode reiniciar. A troca leva um ou dois minutos. No Linux, o sistema pede a sua senha para instalar.

Para procurar na hora, aperte `F1` e escolha **PMX: Procurar versão nova da IDE**. Para não procurar sozinha, mude `update.mode` nas configurações para `manual`.

## Preparar o servidor

O PMX do servidor precisa ser desta versão, com `pmx link --terminal`. Ao abrir o primeiro projeto, ele baixa a parte da IDE que roda lá, de cerca de 80 MB, então o servidor precisa chegar ao GitHub.

## Abrir um projeto

1. No painel, abra o projeto ou os arquivos dele e clique em **Abrir na IDE**.
2. Se o painel pedir, confirme a sua senha.
3. Deixe o navegador abrir a PMX IDE.
4. Na primeira vez com cada painel, a IDE pergunta se pode se conectar. Confira o endereço.

Cada projeto abre em uma janela. Clicar de novo no mesmo projeto volta à janela dele.

O botão pede as mesmas coisas que os [arquivos no painel](painel-web.md#arquivos): `pmx link --terminal` no servidor e acesso completo na equipe.

### Direto na linha de um erro

No painel, um [problema](painel-web.md#problemas) ou uma linha de log que cita o código do projeto também tem **Abrir na IDE**. A IDE abre o projeto já nessa linha ou, se ele estiver aberto, vai até ela. Se o arquivo foi compilado e o mapa está ao lado, abre o original.

### Voltar a um projeto

Sem projeto aberto, a IDE começa em uma página com os **projetos recentes**. Clique em um para abri-lo, sem passar pelo painel. Se o acesso àquele servidor já terminou, o clique leva ao projeto no painel, para você clicar em **Abrir na IDE** de novo.

Para voltar a essa página, aperte `F1` e escolha **PMX: Página inicial**. Para a IDE começar de outro jeito, mude `workbench.startupEditor` nas configurações.

### Trocar de projeto

Clique no nome do projeto, na barra de baixo, e escolha outro. A lista traz os projetos de todos os servidores do painel que você pode abrir na IDE. Ele toma o lugar do atual. Para manter os dois, use o botão de outra janela ao lado dele.

## A barra de baixo

Ao lado do nome do servidor ficam o projeto, quantos apps estão rodando, os erros em aberto e os commits novos. Os dois últimos só aparecem se houver algum. O item dos apps fica vermelho se um deles tiver problema. Cada item leva à lista dele, e o dos commits começa a sincronizar.

## A aba do PMX

O ícone do PMX, na barra da esquerda, reúne o que o painel sabe do projeto da janela. O que você fizer aqui entra no histórico do painel. O número sobre o ícone conta os apps com problema.

| Lista | O que mostra |
| --- | --- |
| **Projeto** | O ramo, os commits que faltam baixar ou enviar e os arquivos `.env` |
| **Apps** | Os apps do servidor, com o projeto da janela primeiro |
| **Erros** | Os [problemas em aberto](painel-web.md#problemas) no painel |
| **Bancos** | Os bancos PostgreSQL que os apps usam, e há quanto tempo cada um tem um backup |
| **Servidor** | CPU, memória e disco. Ficam em amarelo a partir de 80% e em vermelho a partir de 90% |

A lista de bancos só aparece se os apps usarem algum. Se a pasta aberta não é de um projeto do PMX, elas mostram o servidor inteiro.

Para ver a mesma coisa no navegador, clique com o botão direito em um item e escolha **Ver no painel**. O globo, no alto da lista de apps, abre o projeto da janela.

### Sincronizar

Clique no ramo para conferir se há commits novos. Se houver, a IDE mostra as etapas, como instalar as dependências, compilar e reiniciar os apps, e você tira as que não quiser. Se o Git pedir um usuário ou uma senha, a pergunta aparece na IDE.

Para desfazer uma atualização feita pela IDE ou pelo painel, clique com o botão direito no ramo e escolha **Voltar à versão anterior**. O banco de dados não volta.

Ao salvar um `.env`, a IDE oferece reiniciar os apps daquela pasta, porque eles só o leem ao iniciar.

### A página de um app

Clique em um app para abrir a página dele em uma aba do editor, com os últimos minutos de CPU e memória, os erros, o que aconteceu e os processos. Em um app Node.js, ela também traz as [métricas e ações dele](metricas-e-acoes.md). Os botões iniciam, param, reiniciam e abrem o app no navegador.

O log ao vivo abre no painel **Saída**, por **Ver o log** ou pelo primeiro botão ao lado do app.

### Erros

Clique em um erro para ir à linha dele. O botão direito mostra os detalhes, com a pilha de chamadas e o log de antes, e marca como resolvido ou ignorado, também no painel.

### Bancos

O botão ao lado de um banco faz um backup agora. Para restaurar, agendar ou ver as tabelas, use o [painel](painel-web.md#bancos-de-dados).

## Do log ao código

**No log**, segure `Ctrl` e clique em um arquivo com linha, como `src/pedido.js:5`, para abri-lo nesse ponto. Se ele foi compilado e o mapa está ao lado, abre o original.

**Quando um app cai**, para de responder ou não inicia, a IDE avisa com o motivo. O aviso leva ao log e, se o erro cita o código do projeto, à linha dele. Aparecem só os apps do projeto da janela, e o mesmo aviso não se repete por 5 minutos. Parar um app de propósito não avisa.

## Abrir o app no seu navegador

Clique com o botão direito em um app que usa uma porta e escolha **Abrir no navegador**. A IDE traz a porta do servidor até o seu computador pela mesma conexão, então o app não precisa estar aberto na internet. Se a porta já estiver em uso aqui, ela escolhe outra.

As portas em uso ficam na aba **Portas**, ao lado do terminal. Nela você também pode trazer uma que não é de um app do PMX.

## Bom saber

- **Ela começa em português.** A tradução é a da Microsoft, e alguns textos ainda não têm uma, então aparecem em inglês. Para mudar a língua, aperte `F1` e escolha **Configurar Idioma de Exibição**.
- **Para mudar as cores**, use **Aparência** na página inicial: claro, escuro ou igual ao sistema. Um tema que você já tinha escolhido continua valendo.
- **As extensões** vêm da [Open VSX](https://open-vsx.org), e não da loja da Microsoft. Algumas, como o Pylance, não existem lá.
- **Se a conexão cair**, a IDE tenta de novo sozinha, e os terminais continuam abertos no servidor.
- **Se o PMX do servidor reiniciar a conexão**, com `pmx link --restart`, os terminais abertos na IDE se fecham.
- **Se o acesso terminar**, clique em **Abrir na IDE** outra vez.

## Segurança

- **O link vale uma vez, por um minuto.** Ele leva um código, e não a sua senha.
- **A IDE pode o mesmo que você** no painel. O acesso dura até 12 horas, mesmo se você fechar a janela, e fica no cofre de senhas do sistema.
- **Você pode encerrá-lo antes**: ele aparece como **PMX IDE** em **Minha conta**, no painel.
- **Depois de 30 minutos com a IDE fechada**, ela pede a sua senha. Com a janela aberta, não pede.
- **Nenhuma porta é aberta no servidor.** A conexão passa pelo painel, e a parte que roda lá só escuta dentro dele. Ela desliga depois de 15 minutos sem nenhuma IDE ligada.
- **Sem `https`**, o que você edita passa aberto pela rede. A IDE avisa antes de conectar.
- **As atualizações** só são instaladas se a soma do arquivo for a publicada.

## Nada abriu

Para ver em que etapa a conexão parou, aperte `F1` e escolha **PMX: Ver o registro da conexão**. Ele não guarda senhas nem o código do link.

- **O navegador não perguntou nada**: a IDE não está instalada. No painel, clique em **Baixar a IDE**.
- **O link já foi usado ou venceu**: clique em **Abrir na IDE** de novo.
- **O servidor está desconectado do painel**: a IDE espera por ele por um minuto. Depois disso, confira no servidor com `pmx link`.
- **No Linux, apareceu um aviso sobre chaveiro**: o sistema não tem onde guardar senhas. Instale o `gnome-keyring` ou escolha **Usar criptografia mais fraca**.
- **O painel é de uma versão anterior**: [atualize-o](painel-web.md#atualizar).

## Remover

No Windows, use **Aplicativos instalados**. No Linux, `sudo apt remove pmx-ide`. As suas configurações ficam em `%APPDATA%\PMX IDE` e `%USERPROFILE%\.pmx-ide`, ou em `~/.config/PMX IDE` e `~/.pmx-ide`.
