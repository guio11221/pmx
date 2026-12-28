# Configurar um projeto

[Documentação](../README.md) › Guias › Configurar um projeto

O `pmx.json` fica na raiz do projeto e diz ao PMX quais apps existem e como rodá-los. Ele pode ir para o git: quem clonar o projeto só precisa de `pmx start`.

## O que o init descobre

| Projeto | Reconhece por | Comando gerado |
| --- | --- | --- |
| Node | script `dev`, `start:dev`, `develop`, `serve` ou `start` | `npm run dev`, ou com pnpm, yarn ou bun, conforme o arquivo de trava |
| Node, sem esses scripts | `main` no `package.json` | `node "index.js"` |
| Python | `manage.py`, `main.py` ou `app.py` | `python ...`, usando o ambiente virtual se houver |
| Laravel | `artisan` | `php artisan serve` |
| Go | `go.mod` e `main.go` | `go run .` |
| Rust | `Cargo.toml` e `src/main.rs` | `cargo run` |
| .NET | `*.csproj` | `dotnet watch run` |

- **Mais de um tipo na mesma pasta:** vale o primeiro da tabela. Um Laravel com script `dev` no `package.json`, por exemplo, sai com `npm run dev`. Se faltar o `php artisan serve`, acrescente-o como outro app.
- **Vários apps:** se a pasta não for um projeto, o `init` procura nas subpastas, incluindo as de `apps`, `packages` e `services`.
- **Porta:** só é preenchida se estiver no script (`--port 3000`) ou como `PORT` em `.env.local`, `.env.development` ou `.env`. Nada mais do `.env` é copiado.
- **Nada encontrado:** o arquivo sai com um exemplo, e você ajusta o `command`.

## Os controles

O arquivo já vem com todos os controles à vista. `null` significa desligado.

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
      "maxMemory": "500M",
      "autorestart": true,
      "restartAt": null,
      "env": { "LOG_LEVEL": "debug" }
    },
    "web": {
      "command": "npm run dev",
      "cwd": "web",
      "port": 5173,
      "health": null,
      "maxMemory": null,
      "autorestart": true,
      "env": {}
    }
  }
}
```

Os detalhes de cada campo estão na [referência do pmx.json](../referencia/pmx-json.md). Com a linha `$schema`, editores como o VS Code sugerem os campos e explicam cada um.

> [!WARNING]
> Se o arquivo vai para o git, não coloque senhas em `env`. Deixe-as no `.env` do projeto, que o próprio app lê.

## Aplicar uma mudança

O PMX lê o arquivo quando inicia o app. Para aplicar uma edição em quem já está rodando:

```powershell
pmx restart
```

Se o arquivo tiver um erro, o `restart` explica qual é e não derruba o app.

## Adicionar ou remover um app

Edite o arquivo e rode `pmx start`: os apps novos iniciam e os que já estavam rodando não são afetados. Antes de tirar um app do arquivo, pare-o com `pmx stop <app>`.

---

Próximo: [Monitoramento](monitoramento.md)
