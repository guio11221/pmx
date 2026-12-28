# Painel web

[Documentação](../README.md) › Guias › Painel web

Um site com login, onde você acompanha e controla os apps de um ou mais computadores. Cada computador se conecta a ele com um token, como no PM2 Plus.

O painel é um projeto separado, na pasta `web/`. Quem só usa o `pmx` no terminal não precisa instalá-lo.

## Instalar

Precisa do Node.js 22.18 ou mais novo e de um Postgres 14 ou mais novo.

```powershell
cd web
npm install
copy .env.example .env
```

Abra o `web/.env` e ponha no `DATABASE_URL` o usuário e a senha do seu Postgres. O banco é criado sozinho se não existir. Se a senha tiver símbolos como `@` ou `#`, [codifique-os](https://developer.mozilla.org/docs/Glossary/Percent-encoding): `@` vira `%40`.

```powershell
npm run setup
npm start
```

Abra `http://localhost:7690` e crie sua conta. Só a primeira pode ser criada pela página, então faça isso antes de deixar o painel acessível a outras pessoas.

## Conectar um servidor

1. No painel, clique em **Conectar** e dê um nome ao computador.
2. Copie o comando que aparece. O token só é mostrado nessa hora.
3. Rode o comando no computador, com o PMX instalado:

```powershell
pmx link https://painel.exemplo.com pmx_token
```

Os apps aparecem no painel na mesma hora. Gere um token para cada computador: dois com o mesmo token derrubam um ao outro.

`pmx link` sem nada mostra a situação da conexão, e `pmx unlink` desconecta. A conexão volta sozinha depois de uma queda da internet e sempre que o PMX abrir. O `pmx kill` a encerra junto com o resto.

## As telas

| Tela | O que mostra |
| --- | --- |
| **Servidores** | Cada computador, com CPU, memória e versões, e os apps dele. Abra a linha de um app para ver detalhes, iniciar, parar e reiniciar |
| **Apps** | As últimas 24 horas de todos os apps: um quadrado por hora, erros, CPU e memória |
| **Problemas** | Erros e quedas, com os iguais agrupados |
| **Logs** | O log ao vivo de até 20 apps juntos |
| **Eventos** | O que iniciou, parou, caiu ou travou |
| **Avisos** | O que avisar, e para onde |

Embaixo, em **App**, o menu tem as telas de um app só. O **Painel** dele mostra os últimos 7 dias hora a hora e o consumo ao vivo ou de até 30 dias.

Ao iniciar pelo painel, o app recebe as variáveis de ambiente do terminal que abriu o PMX.

## Problemas

Entram na lista:

- Erros com pilha de chamadas que aparecem no log, do Node.js, Python, .NET e Java. Não precisa mudar nada no app.
- Quedas, travamentos e apps que não iniciam.

Os iguais são somados, mesmo que mude um número na mensagem. Marque como **resolvido** o que corrigiu: se acontecer de novo, ele volta para a lista. O que você **ignorar** continua sendo contado, mas não volta nem gera aviso.

Só contam os erros que aparecerem depois de conectar, porque as linhas antigas do log não têm horário.

## Avisos

Em **Avisos**, cole o endereço de um webhook do Slack ou do Discord e use **Salvar e testar**. Outros endereços recebem um JSON com a mensagem em `text` e `content`.

O mesmo aviso não se repete em menos de 5 minutos.

## O que sai do computador

| Dado | Vai para o painel? | Fica no banco? |
| --- | --- | --- |
| Nome, situação, portas, comando e pasta dos apps | Sim | Só o nome |
| CPU e memória | Sim | 30 dias, um ponto por minuto |
| CPU, memória, processador e versões do computador | Sim | Não |
| Eventos, como quedas | Sim | 30 dias |
| Erros achados no log, com a pilha e até 20 linhas anteriores | Sim | 30 dias desde a última vez |
| O resto do log | Só o dos apps abertos na página | Não |
| `env` do `pmx.json` | Não | Não |

Se os seus apps escrevem senhas ou dados de clientes nas mensagens de erro, eles vão junto para o banco e para o webhook.

O painel só age sobre apps já cadastrados na máquina. Não há como enviar um comando novo por ele.

## Deixar na internet

1. Ponha um proxy com https na frente, como o Caddy ou o Nginx, repassando também WebSocket.
2. No `web/.env`, ponha o endereço público em `PUBLIC_URL` e ligue `TRUST_PROXY`.
3. Reinicie o painel.

Sem https, o `pmx link` recusa endereços de fora do próprio computador, porque o token passaria aberto pela rede. Em uma rede de confiança, `--insecure` permite.

## Senhas e tokens

O banco guarda só o hash das senhas, dos logins e dos tokens. Dez senhas erradas seguidas bloqueiam novas tentativas por 15 minutos.

Se um token vazar, use **Token**, ao lado do nome do servidor, e gere outro: o antigo para de valer na hora. Trocar a senha tira da conta os outros navegadores.

## Atualizar

```powershell
npm install
npm run setup
```

Depois, reinicie o painel. Se o PMX dos computadores também foi atualizado, rode em cada um, sem parar os apps:

```powershell
pmx link --restart
```

---

Próximo: [Logs](logs.md)
