# Primeiros passos

[Documentação](../README.md) › Guias › Primeiros passos

## 1. Crie a configuração

Na pasta do projeto:

```powershell
cd D:\projetos\loja
pmx init
```

![O pmx init encontrou três apps e criou o pmx.json](../imagens/init.svg)

O PMX descobre como o projeto roda e cria um `pmx.json`. Neste exemplo, a pasta tem três apps. Confira o arquivo e ajuste o que quiser: [Configurar um projeto](configurar-projeto.md) explica cada controle.

## 2. Inicie

```powershell
pmx start
```

![Tabela com os três apps, dois rodando e um com erro](../imagens/start.svg)

Os apps continuam rodando mesmo que você feche o terminal. Se um deles cair logo ao iniciar, como o `worker` da imagem, a resposta já mostra o motivo.

## 3. Acompanhe

```powershell
pmx list
pmx logs api
pmx monit
```

- `list` mostra todos os apps da máquina.
- `logs` acompanha a saída ao vivo. `Ctrl+C` sai, e o app continua rodando.
- `monit` abre um painel com gráficos. Para acompanhar pelo navegador, veja [Painel web](painel-web.md).

## 4. Controle

```powershell
pmx restart api
pmx stop api
pmx start api
```

### Como indicar um app

| Forma | Exemplo | O que alcança |
| --- | --- | --- |
| Id | `pmx stop 0` | O app com esse id na lista |
| App | `pmx stop api` | O app com esse nome |
| Projeto e app | `pmx stop loja/api` | O app de um projeto específico |
| Projeto | `pmx stop loja` | Todos os apps do projeto |
| Tudo | `pmx stop all` | Todos os apps da máquina |
| Nada | `pmx stop` | O projeto da pasta atual |

Dá para indicar vários de uma vez: `pmx restart 0 2`.

O id não muda quando o PMX reinicia e não é reaproveitado se o app for removido.

## Sem arquivo

Para rodar algo rápido, sem criar um `pmx.json`:

```powershell
pmx start "npm run dev" --name api --port 3000
```

O app fica cadastrado, e depois basta `pmx start api`. Se quiser o arquivo mais tarde, o `pmx init` leva para ele o que já estava cadastrado.

---

Próximo: [Configurar um projeto](configurar-projeto.md)
