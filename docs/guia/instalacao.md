# Instalação

[Documentação](../README.md) › Guias › Instalação

## Requisitos

- Windows 10 ou 11, ou Linux
- Node.js 22.18 ou mais novo (`node -v` mostra a sua versão)
- Git

## Instalar

```powershell
git clone https://github.com/guio11221/pmx.git
cd pmx
npm install
npm run build
npm link
```

O `npm link` cria o comando `pmx`, que passa a funcionar em qualquer pasta. Ele aponta para a pasta clonada, então não a apague nem mude de lugar. Se precisar mudar, rode `npm link` de novo na pasta nova.

No Linux, se o `npm link` reclamar de permissão, o Node foi instalado para o computador todo: use `sudo npm link`.

Confira:

```powershell
pmx help
```

## Atualizar

Na pasta do PMX:

```powershell
git pull
npm install
npm run build
```

O daemon continua na memória com a versão antiga. Se a comunicação com ele tiver mudado, os comandos avisam, e você precisa trocá-lo:

```powershell
pmx kill
pmx start all
```

> [!IMPORTANT]
> O `pmx kill` para todos os apps. Eles voltam com o `pmx start all`.

Veja em [Versões](../versoes/README.md) o que mudou em cada uma.

## Remover

```powershell
pmx kill
npm rm -g pmx
```

Seus cadastros e logs continuam em `%USERPROFILE%\.pmx`, ou em `~/.pmx` no Linux. Apague essa pasta se não precisar mais deles.

---

Próximo: [Primeiros passos](primeiros-passos.md)
