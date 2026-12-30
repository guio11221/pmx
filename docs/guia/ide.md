# IDE

[Documentação](../README.md) › Guias › IDE

A PMX IDE é um programa do seu computador, para Windows, que edita os arquivos de um projeto direto no servidor. Você a abre pelo [painel web](painel-web.md), que continua no navegador: ela já chega conectada, sem SSH e sem digitar endereço.

Está no começo. Tem a árvore de arquivos, as abas, o editor e a busca. O terminal, o Git, os apps e os logs continuam no painel. Ainda não há instalador, nem atualização automática.

## Instalar

Precisa do Node.js 22.18 ou mais novo. Na pasta do PMX, no seu computador:

```powershell
npm --prefix web ci
npm --prefix desktop ci
npm --prefix desktop start
```

Ao abrir pela primeira vez, a IDE avisa o Windows de que os links `pmx://` são dela. Depois disso, o painel a abre sozinho. Se você mudar a pasta do PMX de lugar, rode o último comando de novo.

No Linux, ela roda, mas o sistema ainda não entrega os links a ela.

## Abrir um projeto

1. No painel, abra o projeto ou os arquivos dele e clique em **Abrir na IDE**.
2. Se o painel pedir, confirme a sua senha.
3. Deixe o navegador abrir a PMX IDE.
4. Na primeira vez com cada painel, a IDE pergunta se pode se conectar. Confira o endereço.

Cada projeto abre em uma janela. Clicar de novo no mesmo projeto volta à janela dele.

O botão pede as mesmas coisas que os [arquivos no painel](painel-web.md#arquivos): `pmx link --terminal` no servidor e acesso completo na equipe.

## Usar

O editor é o do painel, com as [mesmas teclas](painel-web.md#arquivos). A tecla `Alt` mostra o menu da janela.

| Para | Use |
| --- | --- |
| Salvar | `Ctrl S` |
| Abrir um arquivo | `Ctrl P` |
| Buscar em todos os arquivos | `Ctrl Shift F` |
| Recarregar | `F5` |
| Aumentar, diminuir e voltar ao normal | `Ctrl +`, `Ctrl -` e `Ctrl 0` |

- **Fechar ou recarregar** pergunta antes, se houver um arquivo por salvar.
- **Se a conexão cair**, a IDE tenta de novo sozinha, e o que falta salvar continua na tela.
- **Depois de 30 minutos sem uso**, ela pede a sua senha, como o painel.
- **Se o acesso terminar**, clique em **Abrir na IDE** outra vez. A mesma janela volta, com o que faltava salvar.

## Protótipo com a base do VS Code

A próxima versão da IDE usa a base do VS Code, com o mesmo visual e os mesmos recursos: terminal, Git, depurador, temas e extensões. Ela já abre pelo mesmo botão, mas ainda é um teste, sem instalador.

Na pasta do PMX, no seu computador:

```powershell
npm --prefix ide ci
npm --prefix ide start
```

A primeira vez baixa cerca de 220 MB. Os links do painel abrem a última das duas IDEs que você iniciou. Para voltar à outra, inicie-a de novo.

O ícone do PMX, na barra da esquerda, abre a aba com os apps do servidor, com o projeto da janela primeiro. Clique em um app para ver o log ao vivo, no painel **Saída**. Os botões ao lado dele iniciam, param e reiniciam, e o que você fizer entra no histórico do painel. O número sobre o ícone conta os apps com problema.

- **No servidor**, o PMX precisa ser desta versão, com `pmx link --terminal`. Ao abrir o primeiro projeto, ele baixa a parte dele, de cerca de 80 MB, então o servidor precisa chegar ao GitHub.
- **Nenhuma porta é aberta.** A conexão passa pelo painel, e a parte do servidor só escuta dentro dele. Ela desliga depois de 15 minutos sem nenhuma IDE ligada.
- **Ela começa em português.** A tradução é a da Microsoft, e alguns textos ainda não têm uma, então aparecem em inglês. Para mudar a língua, aperte `F1` e escolha **Configurar Idioma de Exibição**.
- **As extensões** vêm da [Open VSX](https://open-vsx.org), e não da loja da Microsoft. Algumas, como o Pylance, não existem lá.
- **O acesso dura até 12 horas**, mesmo se você fechar a janela, e fica no cofre de senhas do sistema. Para encerrá-lo antes, use **Minha conta**, no painel.
- **Com a janela aberta**, a senha não é pedida de novo por falta de uso.
- **Se o PMX do servidor reiniciar a conexão**, com `pmx link --restart`, os terminais abertos na IDE se fecham.

## Segurança

- **O link vale uma vez, por um minuto.** Ele leva um código, e não a sua senha.
- **A IDE pode o mesmo que você** no painel. O acesso dura até 12 horas e termina quando a janela fecha.
- **Você pode encerrá-lo antes**: ele aparece como **PMX IDE** em **Minha conta**, no painel.
- **O acesso fica só na memória.** Em `%APPDATA%\PMX IDE\settings.json` ficam os painéis aceitos, os últimos projetos e o tamanho da janela.
- **Sem `https`**, o que você edita passa aberto pela rede. A IDE avisa antes de conectar.

## Nada abriu

- **O navegador não perguntou nada**: rode `npm --prefix desktop start` uma vez, para registrar os links.
- **O link já foi usado ou venceu**: clique em **Abrir na IDE** de novo.
- **O painel é de uma versão anterior**: [atualize-o](painel-web.md#atualizar).
