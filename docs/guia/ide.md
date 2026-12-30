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
