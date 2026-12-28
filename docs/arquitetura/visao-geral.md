# Visão geral

[Documentação](../README.md) › Por dentro › Visão geral

O PMX tem duas partes: a **CLI**, que é o comando `pmx` e termina logo, e o **daemon**, que fica em segundo plano cuidando dos apps. A CLI abre o daemon quando precisa dele.

Quem usa o [painel web](../guia/painel-web.md) tem mais duas: o **agente**, que envia a situação dos apps, e o **painel**, que pode ficar em outro computador.

```mermaid
flowchart LR
  cli["CLI<br/>comando pmx"] -- "pedidos por<br/>canal local" --> daemon["Daemon<br/>segundo plano"]
  daemon -- "inicia, para<br/>e observa" --> apps["Apps"]
  daemon -- grava --> files[("Pasta .pmx")]
  apps -- "saída e erros" --> files
  cli -- "lê logs e histórico" --> files
  agent["Agente<br/>pmx link"] -- "pedidos por<br/>canal local" --> daemon
  agent -- "lê logs e histórico" --> files
  agent -- "WebSocket<br/>com token" --> web["Painel web"]
  web --> db[("Postgres")]
```

## Pastas do código

| Pasta | Responsabilidade |
| --- | --- |
| `src/cli` | Comandos, telas, leitura de logs e a detecção do `init` |
| `src/daemon` | Ciclo de vida dos apps e atendimento dos pedidos |
| `src/module` | O que roda dentro dos apps em Node.js: métricas, ações e perfis. Conversa com o daemon por um canal só dele |
| `src/config` | Projetos cadastrados, `pmx.json`, ids e alvos |
| `src/system` | O que muda entre Windows e Linux: processos, portas e canais |
| `src/storage` | Caminhos, gravação segura e rotação de arquivos, e a limpeza dos logs antigos |
| `src/agent` | A conexão com o painel web e a busca de erros nos logs |
| `src/shared` | Os contratos entre a CLI e o daemon (`protocol.ts`) e entre o agente e o painel (`link.ts`) |
| `web/server` | Login, máquinas, repasse ao vivo, problemas, avisos e gravação no banco, com Fastify e Prisma |
| `web/client` | A página, em React |
| `web/prisma` | As tabelas e as migrações |

`cli` e `daemon` não se importam. Os dois só dependem do contrato e das camadas de baixo. O agente usa da CLI o cliente do daemon e a leitura de logs. O painel usa de `src` só os contratos.

## Classes do daemon

| Classe | O que faz |
| --- | --- |
| `DaemonServer` | Recebe os pedidos |
| `RequestHandler` | Traduz cada pedido em ações |
| `AppManager` | Cuida do conjunto de apps e das leituras periódicas |
| `ManagedApp` | Ciclo de vida de um app |
| `AppLauncher` | Cria o processo |
| `RestartPolicy` | Decide quando reiniciar |
| `ModuleServer` | Recebe as métricas de dentro dos apps e pede a eles as ações e os perfis |
| `HealthProbe` | Checa se o app responde |
| `MetricsHistory` | Guarda o consumo recente |
| `StateStore` | Guarda o que permite retomar os apps |

## Decisões

**Por que um canal local, e não uma porta?** O daemon executa comandos. Em uma porta, um site aberto no navegador poderia tentar falar com ele. O canal é um named pipe no Windows e um socket Unix no Linux, em uma pasta que só o dono abre. Ele também garante um único daemon: o sistema só deixa um processo tê-lo, e o libera se esse processo cair.

**Por que o agente é um processo à parte?** Para um problema de rede ou uma falha nele não alcançar quem cuida dos apps. É ele quem procura o painel, então o computador não abre nenhuma porta. O terminal do painel também roda nele, e por isso fecha quando o agente reinicia.

**Por que o PMX usa arquivos, e o painel um banco?** No PMX, são poucos dados, dá para abrir e ler, e o PMX não precisa de nenhuma dependência para funcionar.

**Por que os apps gravam direto nos logs?** Se a saída passasse pelo daemon, uma queda dele perderia linhas e poderia derrubar os apps.

**Por que uma versão no contrato?** O daemon continua na memória depois de uma atualização. O número em `src/shared/protocol.ts` impede que uma CLI nova converse com um daemon antigo e aja no app errado.
