# Aplicativo

[Documentação](../README.md) › Guias › Aplicativo

O aplicativo abre o [painel web](painel-web.md) em uma janela própria, no Windows ou no Linux, sem as abas e os atalhos do navegador. Ele não substitui o painel: precisa de um no ar, neste computador ou em um servidor.

Está no começo. Ainda não tem instalador, nem se atualiza sozinho.

## Abrir

Precisa do Node.js 22.18 ou mais novo. Na pasta do PMX:

```powershell
cd desktop
npm install
npm start
```

A primeira vez baixa o Electron, então demora mais.

Digite o endereço do painel, o mesmo que você abre no navegador, como `pmx.exemplo.com` ou `localhost:7690`. Sem nada na frente, ele usa `https`, menos para este computador. Se o painel está na sua rede sem `https`, digite o endereço com `http://`: assim, a senha passa pela rede sem proteção.

O aplicativo lembra o endereço, o tamanho e o lugar da janela. O login é o do painel, e continua ao reabrir se você marcar **Manter conectado**.

## Usar

A tecla `Alt` mostra o menu.

| Para | Use |
| --- | --- |
| Conectar a outro painel | **Painel › Trocar de painel** |
| Recarregar | `F5` |
| Aumentar, diminuir e voltar ao normal | `Ctrl +`, `Ctrl -` e `Ctrl 0` |
| Tela cheia | `F11` |

- **Fechar, recarregar ou trocar de painel** pergunta antes, se houver um arquivo por salvar.
- **Links para outros sites** abrem no seu navegador, e os do VS Code e do Cursor, no editor.
- **Sem resposta do painel**, a tela de conexão volta com o motivo.

## Segurança

A página do painel tem o mesmo acesso que teria em um navegador: não lê arquivos deste computador nem executa programas nele. Ela também não sai do próprio endereço, e só pode copiar textos e usar a tela cheia.

O endereço e o tamanho da janela ficam em `settings.json`, junto com o login, em `%APPDATA%\PMX Desktop` no Windows e em `~/.config/PMX Desktop` no Linux. Apagar essa pasta desconecta o aplicativo.
