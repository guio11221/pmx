# PMX — Process Manager X

Gerencia os projetos que você roda em desenvolvimento no Windows: inicia, para, reinicia, mostra portas, consumo e logs. Parecido com o pm2, mas organizado por projeto e sem deixar processos órfãos.

## Instalação

Precisa do Node 22.18 ou mais novo.

```powershell
npm install
npm run build
npm link
```

## Uso

```powershell
cd D:\loja
pmx start "npm run dev" --name api --port 3000
pmx list
pmx logs api
pmx stop api
pmx start api
pmx delete api
```

Os comandos têm os nomes do pm2: `start`, `stop`, `restart`, `delete` (`del`), `list` (`ls`, `l`, `ps`, `status`), `logs` e `kill`. `pmx help` mostra as opções.

Diferenças para o pm2: `start` em um app que já está rodando não o reinicia, e `start`, `stop` e `restart` sem alvo valem para o projeto da pasta atual.

### Ids

Cada app recebe um id, como no pm2, que serve em qualquer comando:

```powershell
pmx restart 0
pmx logs 0 2 --lines 100
pmx stop all
```

O id começa em 0, não muda quando o daemon reinicia e não é reaproveitado se o app for removido. Também dá para usar o nome do projeto, do app ou `projeto/app`.

### pmx.json

Opcional. Fica na raiz do projeto e pode ir para o git; quem clonar só precisa de `pmx start`.

```json
{
  "name": "loja",
  "apps": {
    "api": { "command": "npm run dev", "cwd": "api", "port": 3000 },
    "front": { "command": "npm run dev", "cwd": "front", "env": { "API_URL": "http://localhost:3000" } }
  }
}
```

| Campo | O que faz |
| --- | --- |
| `command` | Comando a executar (obrigatório) |
| `cwd` | Pasta, relativa ao projeto |
| `port` | Impede o início se a porta estiver ocupada e é repassada como `PORT` |
| `env` | Variáveis de ambiente |
| `autorestart` | `false` para não reiniciar se cair |

## Como se comporta

- **Queda:** reinicia após 1, 2, 4, 8 e 16 segundos e depois desiste. Rodar 30 segundos zera a contagem. Código de saída 0 conta como concluído e não reinicia.
- **Daemon caiu:** os apps continuam rodando e gravando logs, e o próximo comando os retoma.
- **PC reiniciado:** os apps ficam como parados. Eles ainda não sobem com o Windows.
- **Logs:** 10 MB por arquivo, com 5 cópias antigas.

## Arquivos

Ficam em `%USERPROFILE%\.pmx` (ou na pasta de `PMX_HOME`): `config.json` (projetos, pode editar), `ids.json` (id de cada app) e `state.json` (o que está rodando), que não devem ser editados, `daemon.log` e `logs\<projeto>\<app>.log`.

## Código

```
src/
├── cli/        comando "pmx": um arquivo por comando, tabela e leitura de logs
├── daemon/     processo em segundo plano
│   ├── main.ts            monta as peças
│   ├── DaemonServer.ts    recebe os pedidos da CLI
│   ├── RequestHandler.ts  traduz pedidos em ações
│   ├── AppManager.ts      cuida do conjunto de apps
│   ├── ManagedApp.ts      ciclo de vida de um app
│   ├── AppLauncher.ts     cria o processo
│   ├── RestartPolicy.ts   quando reiniciar
│   └── StateStore.ts      o que sobrevive a uma queda
├── config/     projetos cadastrados, pmx.json, ids e alvos
├── system/     Windows: processos, árvore e portas
├── storage/    caminhos, JSON seguro e logs com rotação
└── shared/     contrato entre a CLI e o daemon
```

`cli` e `daemon` não se importam; só compartilham o contrato e as camadas de baixo.

```powershell
npm test
npm run typecheck
```

## Limitações

- Parar encerra os processos à força: o Windows não tem um equivalente ao SIGTERM para apps sem janela.
- Um filho cujo pai nasceu e morreu entre duas leituras (até 5 segundos) pode não ser reconhecido.
- Só funciona no Windows.
