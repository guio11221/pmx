<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/imagens/logo-escuro.svg">
    <img src="docs/imagens/logo.svg" alt="PMX" width="300">
  </picture>
</p>

<p align="center">Process Manager X</p>

<p align="center">
  <a href="docs/guia/primeiros-passos.md">Primeiros passos</a> ·
  <a href="docs/README.md">Documentação</a> ·
  <a href="docs/referencia/comandos.md">Comandos</a> ·
  <a href="docs/versoes/README.md">Versões</a>
</p>

O PMX inicia, monitora e reinicia os projetos que você roda em desenvolvimento, no Windows e no Linux. Os comandos são os do pm2, mas os apps são organizados por projeto e nenhum processo fica órfão quando você para um deles.

![Painel do pmx monit com apps, gráficos e log](docs/imagens/monit.svg)

## Destaques

- **Configuração automática:** `pmx init` descobre como o projeto roda e cria o `pmx.json`.
- **Para de verdade:** encerra o `npm run dev` e tudo o que ele abriu, liberando a porta.
- **Resistente:** se o PMX cair, os apps continuam rodando e são retomados.
- **Monitoramento:** painel ao vivo, checagem de saúde, limite de memória e histórico de quedas.
- **Painel web:** site com login para acompanhar e controlar vários computadores, com histórico. [Como instalar](docs/guia/painel-web.md).
- **Logs organizados:** saída e erros em arquivos separados, mostrados juntos.
- **Leve:** nenhuma dependência além do Node. Só o painel web, que é opcional, usa Postgres e outros pacotes.

## Instalação

Precisa do Windows 10 ou 11, ou do Linux, e do Node.js 22.18 ou mais novo.

```powershell
git clone https://github.com/guio11221/pmx.git
cd pmx
npm install
npm run build
npm link
```

## Uso

Na pasta do seu projeto:

```powershell
pmx init
pmx start
```

![Tabela do pmx start com três apps](docs/imagens/start.svg)

| Comando | O que faz |
| --- | --- |
| `pmx list` | Lista os apps |
| `pmx logs api` | Acompanha a saída e os erros |
| `pmx monit` | Abre o painel ao vivo |
| `pmx link` | Conecta ao painel web |
| `pmx restart api` | Reinicia |
| `pmx stop all` | Para todos |

Veja [todos os comandos](docs/referencia/comandos.md).

## Limitações

- Não funciona no macOS.
- Ainda não inicia os apps junto com o computador.
- No Windows, parar um app encerra os processos à força. [Entenda por quê](docs/arquitetura/processos.md#limitações).

## Contribuir

[Desenvolvimento](docs/arquitetura/desenvolvimento.md) explica o código, os testes e como lançar uma versão. Problemas e ideias vão nas [issues](https://github.com/guio11221/pmx/issues).
