# pmx.json

[Documentação](../README.md) › Referência › pmx.json

Para aprender a usar o arquivo, veja [Configurar um projeto](../guia/configurar-projeto.md).

## Raiz

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `apps` | objeto | **Obrigatório.** Os apps, pelo nome |
| `name` | texto | Nome do projeto. Padrão: nome da pasta |
| `$schema` | texto | Endereço da descrição dos campos, usada pelos editores |

O `name` vale quando o projeto é cadastrado, no primeiro `pmx start`. Para mudá-lo depois, rode `pmx delete <projeto>` e `pmx start`.

## Cada app

| Campo | Tipo | Padrão | Descrição |
| --- | --- | --- | --- |
| `command` | texto | | **Obrigatório.** Comando que inicia o app |
| `cwd` | texto | pasta do arquivo | Pasta onde o comando roda, relativa ao `pmx.json` |
| `port` | número | desligado | Não inicia se a porta estiver ocupada e a repassa como `PORT` |
| `health` | texto | desligado | Caminho (`/health`) ou URL (`http://...`) que deve responder 2xx ou 3xx |
| `maxMemory` | texto | desligado | Reinicia se passar disso: `300M`, `1.5G` |
| `autorestart` | booleano | `true` | Reinicia se cair |
| `restartAt` | texto | desligado | Reinicia todo dia neste horário, como `"04:00"`, se o app estiver rodando |
| `metrics` | booleano | `true` | Mede o app por dentro e habilita ações pelo painel, se ele for Node. Veja [Métricas e ações](../guia/metricas-e-acoes.md) |
| `env` | objeto | vazio | Variáveis de ambiente. Os valores são sempre textos |

- `null` em qualquer campo opcional equivale a não ter o campo.
- `health` com um caminho precisa de `port`. Com uma URL completa, não.
- `port` não muda a porta do app: ela só é repassada em `PORT`, e o app precisa ler essa variável. O Vite, por exemplo, usa `--port` no comando.

## Nomes

Projetos e apps aceitam letras, números, `-` e `_`, e começam com letra ou número. Maiúsculas viram minúsculas. `all` é reservado.

## Variáveis de ambiente

Quando uma variável aparece em mais de um lugar, vale a última desta lista:

1. O terminal onde você rodou o `pmx start`
2. `PORT`, se `port` estiver definida
3. `env`
