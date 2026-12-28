# Solução de problemas

[Documentação](../README.md) › Guias › Solução de problemas

Comece sempre por aqui:

```powershell
pmx describe <app>
pmx logs <app> --err --nostream --lines 50
```

## "O PMX foi atualizado, mas o daemon antigo ainda está ativo"

O programa em segundo plano é de uma versão anterior. Troque-o (isso para os apps por alguns segundos):

```powershell
pmx kill
pmx start all
```

## "A porta 3000 já está em uso"

A mensagem diz quem está usando. Se for um app do PMX, pare-o com `pmx stop`. Se for outro programa, feche-o ou mude a `port` no `pmx.json`.

## O app fica em "erro"

Ele continuou caindo depois de 5 tentativas de reinício, está com `autorestart` desligado ou não conseguiu nem iniciar. Veja o motivo nos logs de erro, corrija e rode `pmx start <app>`.

Causas comuns:

- **Pasta errada:** o `npm run` só funciona onde está o `package.json`. Confira a linha "pasta" do `describe`.
- **Dependências:** falta rodar `npm install`.
- **Script inexistente:** confira o nome em `scripts`, no `package.json`.

## Está "rodando", mas o site não abre

O processo está vivo, mas pode estar travado ou ainda compilando. Veja a coluna "portas" do `pmx list`: se estiver vazia, o app ainda não abriu nenhuma. Configure [`health`](monitoramento.md#saber-se-o-app-responde) para o PMX avisar disso.

## Mudei o pmx.json e nada aconteceu

O arquivo é lido quando o app inicia. Rode `pmx restart`.

## "Nenhum projeto nesta pasta"

Não há `pmx.json` aqui nem nas pastas acima, e a pasta não está cadastrada. Crie o arquivo com `pmx init` ou indique o app: `pmx start api`.

## O PC reiniciou e os apps não voltaram

O PMX ainda não inicia com o computador. Rode `pmx start all`.

## No Git Bash, `--health /` vira um caminho do Windows

O Git Bash converte argumentos que começam com `/`. Use o PowerShell, coloque o campo no `pmx.json` ou desligue a conversão:

```bash
MSYS_NO_PATHCONV=1 pmx start "npm run dev" --name api --port 3000 --health /
```

## O daemon não inicia

O motivo fica em `%USERPROFILE%\.pmx\daemon.log`, ou em `~/.pmx/daemon.log` no Linux. Se não conseguir resolver, [abra uma issue](https://github.com/guio11221/pmx/issues) com o final desse arquivo, depois de conferir que ele não tem nada privado.
