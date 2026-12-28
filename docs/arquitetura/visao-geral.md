# Visão geral

[Documentação](../README.md) › Por dentro › Visão geral

O PMX tem duas partes: a **CLI**, que é o comando `pmx` e termina logo, e o **daemon**, que fica em segundo plano cuidando dos apps. A CLI abre o daemon quando precisa dele.

```mermaid
flowchart LR
  cli["CLI<br/>comando pmx"] -- "pedidos por<br/>named pipe" --> daemon["Daemon<br/>segundo plano"]
  daemon -- "inicia, para<br/>e observa" --> apps["Apps"]
  daemon -- grava --> files[("Pasta .pmx")]
  apps -- "saída e erros" --> files
  cli -- "lê logs e histórico" --> files
```

## Pastas do código

| Pasta | Responsabilidade |
| --- | --- |
| `src/cli` | Comandos, telas, leitura de logs e a detecção do `init` |
| `src/daemon` | Ciclo de vida dos apps e atendimento dos pedidos |
| `src/config` | Projetos cadastrados, `pmx.json`, ids e alvos |
| `src/system` | O que depende do Windows: processos e portas |
| `src/storage` | Caminhos, gravação segura e rotação de arquivos |
| `src/shared` | O contrato entre a CLI e o daemon |

`cli` e `daemon` não se importam. Os dois só dependem do contrato e das camadas de baixo.

## Classes do daemon

| Classe | O que faz |
| --- | --- |
| `DaemonServer` | Recebe os pedidos |
| `RequestHandler` | Traduz cada pedido em ações |
| `AppManager` | Cuida do conjunto de apps e das leituras periódicas |
| `ManagedApp` | Ciclo de vida de um app |
| `AppLauncher` | Cria o processo |
| `RestartPolicy` | Decide quando reiniciar |
| `HealthProbe` | Checa se o app responde |
| `MetricsHistory` | Guarda o consumo recente |
| `StateStore` | Guarda o que permite retomar os apps |

## Decisões

**Por que um named pipe, e não uma porta?** O daemon executa comandos. Em uma porta, um site aberto no navegador poderia tentar falar com ele. O pipe também garante um único daemon: o Windows só deixa um processo abri-lo e o libera se esse processo cair.

**Por que arquivos, e não um banco de dados?** São poucos dados, dá para abrir e ler, e o PMX não precisa de nenhuma dependência para funcionar.

**Por que os apps gravam direto nos logs?** Se a saída passasse pelo daemon, uma queda dele perderia linhas e poderia derrubar os apps.

**Por que uma versão no contrato?** O daemon continua na memória depois de uma atualização. O número em `src/shared/protocol.ts` impede que uma CLI nova converse com um daemon antigo e aja no app errado.
