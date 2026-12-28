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
pmx init
pmx start
```

O `pmx init` descobre como o projeto roda e cria um `pmx.json` já configurado. O `pmx start` usa esse arquivo.

Também dá para iniciar sem arquivo:

```powershell
pmx start "npm run dev" --name api --port 3000
pmx list
pmx logs api
pmx stop api
pmx start api
pmx delete api
```

Os comandos têm os nomes do pm2: `start`, `stop`, `restart`, `delete` (`del`), `list` (`ls`, `l`, `ps`, `status`), `describe` (`show`, `info`), `monit`, `logs`, `flush` e `kill`. `init` também existe no pm2, mas aqui gera um `pmx.json`. `pmx help` mostra as opções.

Diferenças para o pm2: `start` em um app que já está rodando não o reinicia, e `start`, `stop` e `restart` sem alvo valem para o projeto da pasta atual.

### Monitoramento

```powershell
pmx monit
pmx describe api
pmx history
```

- **`monit`**: painel ao vivo com gráficos de CPU e memória e o log do app escolhido. Setas escolhem, `r` reinicia, `s` inicia ou para e `q` sai.
- **`describe`**: configuração, processos, portas, consumo dos últimos 5 minutos, pico de memória e últimos eventos.
- **`history`**: quando cada app iniciou, caiu, travou ou voltou, e por quê.

Um processo pode estar vivo e travado. Para perceber isso, informe um endereço que o app deve responder:

```powershell
pmx start "npm run dev" --name api --port 3000 --health /health --max-memory-restart 500M
```

O endereço é checado a cada 5 segundos, e qualquer resposta 2xx ou 3xx vale. Depois de 3 falhas seguidas, a coluna "saúde" mostra "sem resposta". O PMX avisa, mas não reinicia o app por isso. No primeiro minuto depois de iniciar, não responder é considerado normal.

### Logs

Como no pm2, a saída normal e os erros ficam em arquivos separados e aparecem juntos no `pmx logs`: verde para a saída, vermelho para erros e azul para avisos do PMX.

```powershell
pmx logs api
pmx logs api --err
pmx logs api --lines 200 --nostream
pmx logs api --highlight usuario --timestamp
```

Primeiro vem o final de cada arquivo, em blocos, e depois as linhas novas dos dois, conforme chegam. As linhas não são gravadas com horário, então `--timestamp` vale só para as novas.

### Ids

Cada app recebe um id, como no pm2, que serve em qualquer comando:

```powershell
pmx restart 0
pmx logs 0 2 --lines 100
pmx stop all
```

O id começa em 0, não muda quando o daemon reinicia e não é reaproveitado se o app for removido. Também dá para usar o nome do projeto, do app ou `projeto/app`.

### pmx.json

Fica na raiz do projeto e pode ir para o git; quem clonar só precisa de `pmx start`. O `pmx init` cria o arquivo com todos os controles à vista:

```json
{
  "$schema": "https://raw.githubusercontent.com/guio11221/pmx/master/schema/pmx.schema.json",
  "name": "loja",
  "apps": {
    "api": {
      "command": "npm run dev",
      "cwd": "api",
      "port": 3000,
      "health": "/health",
      "maxMemory": null,
      "autorestart": true,
      "env": {}
    }
  }
}
```

`null` é um controle desligado. Depois de editar o arquivo, use `pmx restart` para aplicar em quem já está rodando.

O `init` reconhece Node (npm, pnpm, yarn e bun), Python, Laravel, Go, Rust e .NET. Se a pasta não for um projeto, ele procura nas subpastas, incluindo as de `apps`, `packages` e `services`. A porta só é preenchida se estiver no script ou como `PORT` no `.env`; nada mais do `.env` é copiado. Se a pasta já tem apps cadastrados, eles são levados para o arquivo, com os mesmos ids.

| Campo | O que faz |
| --- | --- |
| `command` | Comando a executar (obrigatório) |
| `cwd` | Pasta, relativa ao projeto |
| `port` | Impede o início se a porta estiver ocupada e é repassada como `PORT` |
| `health` | Caminho (usa `port`) ou URL que deve responder |
| `maxMemory` | Reinicia se passar disso, como `"500M"` ou `"1G"` |
| `env` | Variáveis de ambiente |
| `autorestart` | `false` para não reiniciar se cair |

## Como se comporta

- **Queda:** reinicia após 1, 2, 4, 8 e 16 segundos e depois desiste. Rodar 30 segundos zera a contagem. Código de saída 0 conta como concluído e não reinicia.
- **Daemon caiu:** os apps continuam rodando e gravando logs, e o próximo comando os retoma.
- **PC reiniciado:** os apps ficam como parados. Eles ainda não sobem com o Windows.
- **Logs:** 10 MB por arquivo, com 5 cópias antigas.

## Arquivos

Ficam em `%USERPROFILE%\.pmx` (ou na pasta de `PMX_HOME`): `config.json` (projetos, pode editar), `ids.json` (id de cada app) e `state.json` (o que está rodando), que não devem ser editados, `events.jsonl` (histórico), `daemon.log` e `logs\<projeto>\<app>-out.log` e `<app>-error.log`.

## Código

```
src/
├── cli/        comando "pmx": um arquivo por comando, tabelas, logs, o painel monit e a detecção do init
├── daemon/     processo em segundo plano
│   ├── main.ts            monta as peças
│   ├── DaemonServer.ts    recebe os pedidos da CLI
│   ├── RequestHandler.ts  traduz pedidos em ações
│   ├── AppManager.ts      cuida do conjunto de apps
│   ├── ManagedApp.ts      ciclo de vida de um app
│   ├── AppLauncher.ts     cria o processo
│   ├── RestartPolicy.ts   quando reiniciar
│   ├── HealthProbe.ts     se o app responde
│   ├── MetricsHistory.ts  consumo recente
│   └── StateStore.ts      o que sobrevive a uma queda
├── config/     projetos cadastrados, pmx.json, ids e alvos
├── system/     Windows: processos, árvore e portas
├── storage/    caminhos, JSON seguro e logs com rotação
└── shared/     contrato entre a CLI e o daemon
schema/         descrição dos campos do pmx.json para os editores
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
