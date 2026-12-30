# Arquivos e variáveis

[Documentação](../README.md) › Referência › Arquivos e variáveis

## Pasta de dados

Fica em `%USERPROFILE%\.pmx`, ou em `~/.pmx` no Linux:

```
.pmx/
├── config.json      projetos cadastrados
├── ids.json         id de cada app
├── state.json       o que está rodando agora
├── events.jsonl     histórico, um evento por linha
├── daemon.log       log do próprio PMX
├── log-limits.json  quanto guardar dos logs, se você mudou
├── link.json        endereço e token do painel web
├── agent.log        log da conexão com o painel web
├── editor/          a parte da PMX IDE que roda no servidor
└── logs/
    └── loja/
        ├── api-out.log
        └── api-error.log
```

| Arquivo | Pode editar? |
| --- | --- |
| `config.json` | Sim. É relido a cada comando |
| `link.json` | Não. Use `pmx link` e `pmx unlink`. Tem um token, então não o compartilhe |
| Os outros | Não. O PMX os regrava |

Os arquivos JSON são gravados em um temporário e depois renomeados, então uma queda de energia não os deixa pela metade.

## Limites

| Arquivo | Tamanho | Cópias antigas |
| --- | --- | --- |
| Logs dos apps, [se você não mudar](../guia/logs.md#mudar-quanto-guardar) | 10 MB cada | 5, por até 90 dias |
| `daemon.log` e `agent.log` | 10 MB cada | 5, por até 90 dias |
| `events.jsonl` | 2 MB | 1 |

## Variáveis de ambiente

| Variável | O que faz |
| --- | --- |
| `PMX_HOME` | Usa outra pasta de dados, com um daemon separado |
| `NO_COLOR` | Desliga as cores |

O PMX define para os apps `PORT`, se houver `port` na configuração, e `PYTHONUNBUFFERED=1`, para o Python não atrasar os logs. Para as [métricas de dentro do app](../guia/metricas-e-acoes.md), define também `PMX_APP` e `PMX_PIPE` e acrescenta um `--require` ao `NODE_OPTIONS`, sem apagar o que já estiver lá.
