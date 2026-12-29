# Comandos

[Documentação](../README.md) › Referência › Comandos

`<alvo>` é um id, projeto, app, `projeto/app` ou `all`. Veja [como indicar um app](../guia/primeiros-passos.md#como-indicar-um-app).

| Comando | Apelidos | O que faz |
| --- | --- | --- |
| [`init`](#pmx-init) | | Cria o `pmx.json` |
| [`start`](#pmx-start) | | Cadastra e inicia |
| [`stop`](#pmx-stop) | | Para |
| [`restart`](#pmx-restart) | | Reinicia |
| [`delete`](#pmx-delete) | `del` | Para e tira do cadastro |
| [`list`](#pmx-list) | `ls`, `l`, `ps`, `status` | Lista os apps |
| [`describe`](#pmx-describe) | `show`, `info`, `desc` | Mostra tudo sobre um app |
| [`monit`](#pmx-monit) | | Painel ao vivo |
| [`logs`](#pmx-logs) | | Acompanha a saída |
| [`history`](#pmx-history) | | Mostra o que aconteceu |
| [`flush`](#pmx-flush) | | Esvazia os logs |
| [`link`](#pmx-link) | | Conecta a um painel web |
| [`unlink`](#pmx-unlink) | | Desconecta do painel web |
| [`kill`](#pmx-kill) | | Para tudo e encerra o daemon |

## pmx init

```
pmx init [--name <nome>] [--force]
```

Cria o `pmx.json` da pasta atual, já configurado.

| Opção | O que faz |
| --- | --- |
| `--name <nome>` | Nome do projeto. Padrão: nome da pasta |
| `--force` | Substitui o arquivo se ele já existir |

## pmx start

```
pmx start [alvo...]
pmx start "<comando>" --name <app> [opções]
```

Sem alvo, inicia os apps do projeto da pasta atual. Com um comando, cadastra um app novo na pasta atual e o inicia. Um app que já está rodando não é reiniciado.

| Opção | O que faz |
| --- | --- |
| `--name <app>`, `-n` | Nome do app. Padrão: nome do arquivo ou da pasta |
| `--port <n>` | Confere se a porta está livre e define `PORT` |
| `--project <nome>` | Nome do projeto. Padrão: nome da pasta |
| `--health <caminho\|url>` | Endereço que deve responder |
| `--max-memory-restart <n>` | Reinicia se passar disso, como `300M` ou `1G` |
| `--no-autorestart` | Não reinicia se cair |

O comando pode ser escrito de três formas:

```powershell
pmx start "npm run dev" --name api
pmx start app.js
pmx start npm --name api -- run dev
```

## pmx stop

```
pmx stop [alvo...]
```

Encerra o app e todos os processos que ele abriu. Sem alvo, vale para o projeto da pasta atual.

## pmx restart

```
pmx restart [alvo...]
```

Para e inicia de novo, relendo o `pmx.json`. Sem alvo, vale para o projeto da pasta atual.

## pmx delete

```
pmx delete <alvo...>
```

Para e tira do cadastro. Os logs não são apagados.

- **Um app**: `pmx delete 3` ou `pmx delete loja/api`. Os outros apps do projeto continuam rodando. Se ele vem de um `pmx.json`, o bloco dele também é apagado do arquivo.
- **Um projeto**: `pmx delete loja` para e remove **todos** os apps dele. O `pmx.json` não é apagado.

Se o `pmx.json` está no git, faça o commit da mudança, ou o app pode voltar em uma atualização.

## pmx list

```
pmx list [alvo...]
```

Mostra status, saúde, portas, consumo, tempo e reinícios. Sem alvo, mostra todos.

## pmx describe

```
pmx describe <alvo...>
```

Mostra a configuração, os processos, o consumo dos últimos 5 minutos, os arquivos de log e os últimos eventos.

## pmx monit

```
pmx monit [alvo...]
```

Abre o [painel ao vivo](../guia/monitoramento.md#painel-ao-vivo). Precisa de um terminal interativo.

## pmx logs

```
pmx logs [alvo...] [opções]
```

| Opção | O que faz |
| --- | --- |
| `--lines <n>` | Linhas antigas de cada arquivo. Padrão: 15 |
| `--err` | Só os erros |
| `--out` | Só a saída normal |
| `--nostream` | Mostra e sai, sem acompanhar |
| `--timestamp` | Hora em que cada linha nova chegou |
| `--highlight <texto>` | Destaca um texto |
| `--raw` | Só o texto do app; os erros saem no stderr |

## pmx history

```
pmx history [alvo...] [--lines <n>]
```

Mostra inícios, quedas, travamentos e paradas. `--lines` limita a quantidade. Padrão: 30.

## pmx flush

```
pmx flush [alvo...]
```

Esvazia os logs e apaga as cópias antigas. Sem alvo, vale para todos.

## pmx link

```
pmx link [<endereço> <token>] [--insecure] [--terminal]
pmx link --terminal
pmx link --no-terminal
pmx link --restart
```

Conecta esta máquina a um [painel web](../guia/painel-web.md). O painel mostra o comando pronto, com o token. Sem argumentos, mostra a situação da conexão.

| Opção | O que faz |
| --- | --- |
| `--insecure` | Aceita um endereço sem https fora deste computador. O token passa aberto pela rede |
| `--terminal` | Permite usar o [terminal](../guia/painel-web.md#terminal), os [arquivos](../guia/painel-web.md#arquivos) e os [bancos de dados](../guia/painel-web.md#bancos-de-dados) deste computador pelo painel, e [criar projetos](../guia/painel-web.md#criar-um-projeto) |
| `--no-terminal` | Tira essa permissão e fecha os terminais abertos |
| `--restart` | Reinicia a conexão com o painel já configurado, sem mexer nos apps. Use depois de atualizar o PMX |

Se o painel recusar o token, a conexão anterior é mantida.

## pmx unlink

```
pmx unlink
```

Desconecta esta máquina do painel web. O histórico continua lá até você remover a máquina.

## pmx kill

```
pmx kill
```

Para todos os apps e encerra o daemon e a conexão com o painel web. O cadastro é mantido, e o próximo comando abre o daemon de novo.

## Em scripts

Os comandos saem com código 0 se deu certo e 1 se algo falhou. O `start` e o `restart` também saem com 1 se um app cair logo ao iniciar.

As cores são desligadas quando a saída não vai para um terminal ou com a variável `NO_COLOR`.
