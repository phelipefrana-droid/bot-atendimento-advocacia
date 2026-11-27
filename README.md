# Bot de atendimento no WhatsApp para escritório de advocacia

Robô que atende **quem manda mensagem** para o WhatsApp do escritório, faz a triagem do lead e avisa o advogado com um resumo pronto.

**O que ele faz:**

1. Cumprimenta (bom dia/tarde/noite) e avisa que é atendimento automático + aviso de privacidade (LGPD).
2. Pergunta nome → área (Trabalhista, Família, Previdenciário, Cível/Consumidor, Criminal, Outro) → relato → cidade → melhor horário para contato.
3. Registra o lead com número (nº 1, nº 2…) e responde ao cliente que o advogado vai retornar (avisa se estiver fora do horário).
4. Manda para o **WhatsApp pessoal do advogado** um aviso com todos os dados e, se configurado, um resumo de 3 linhas feito por IA.
5. O advogado controla tudo pelo próprio WhatsApp: `leads` (pendentes), `ver 3` (detalhes), `ok 3` (marcar como contatado).
6. O cliente pode enviar `novo` (outro assunto) ou `apagar meus dados` (LGPD) a qualquer momento.

**Proteções:** só responde conversas individuais iniciadas pelo cliente (nunca grupos, status ou disparos), limite de 20 mensagens/min por número, ignora mensagens repetidas, pausa de "digitando…" antes de responder, IA nunca dá opinião jurídica e o bot funciona normalmente sem IA.

---

## Como funciona

```
Cliente no WhatsApp
      │
      ▼
[ponte]  bridge/index.mjs   (Node + Baileys: conecta como "aparelho conectado")
      │  POST http://127.0.0.1:8787/message
      ▼
[motor]  motor/bot.py       (Python, só biblioteca padrão: fluxo, regras, banco SQLite)
      │
      ├── responde ao cliente
      └── avisa o advogado (e, opcional, pede resumo à IA Gemini)
```

Dois serviços pequenos, sem Docker, sem banco externo. Roda numa VPS gratuita ou em qualquer PC.

> Este guia também está em PDF: [Bot-Atendimento-Advocacia.pdf](Bot-Atendimento-Advocacia.pdf).

```
bridge/   ponte WhatsApp (Node)
motor/    regras do atendimento (Python)
deploy/   bot.env.example + serviços systemd
```

---

## 0. Antes de começar

| Item | Observação |
|---|---|
| **Chip/número para o bot** | Recomendo um número **novo**, só para o atendimento (veja o aviso abaixo). Pode ser WhatsApp Business no celular. |
| Celular com esse número | Só para ler o QR code uma vez; depois pode ficar guardado (precisa entrar no WhatsApp pelo menos a cada ~14 dias para a sessão não expirar). |
| Servidor | VPS Linux (Oracle grátis, ver o PDF do repositório [jarvis-guia](https://github.com/phelipefrana-droid/jarvis-guia)) **ou** um PC/mini PC ligado 24h. |
| Chave Gemini (opcional) | Grátis em [aistudio.google.com](https://aistudio.google.com) → *Get API key*. Só para resumir o relato. |

> ⚠️ **Risco do número.** A ponte usa o **Baileys**, que conecta como "WhatsApp Web" não oficial. Isso **viola os Termos do WhatsApp** e o número pode ser banido se a Meta detectar automação. O bot reduz o risco (só responde quem chamou, pausa de digitação, limite por minuto), mas não elimina. Por isso: **não use o número principal do escritório** no começo. Para algo 100% oficial, veja [Alternativas → WhatsApp Cloud API](#apêndice-alternativas).

> ⚖️ **Ética da OAB e LGPD.** O bot já foi escrito para: só responder a quem iniciou o contato (sem captação ativa), se identificar como automático, **não dar parecer nem prometer resultado**, avisar quais dados guarda e permitir apagar. Confira com a seccional se o texto das mensagens atende ao Código de Ética e ao Provimento 205/2021 (publicidade). Sobre a IA: o plano **gratuito** do Gemini pode usar os dados enviados para melhorar o produto; para relatos sensíveis, deixe `GEMINI_API_KEY` vazio ou use uma chave de projeto com faturamento ativo.

---

## 1. Preparar o servidor (Ubuntu 22.04/24.04)

```bash
sudo apt update && sudo apt -y upgrade
sudo timedatectl set-timezone America/Sao_Paulo
sudo apt -y install git python3

# Node 22 (o Node do apt do Ubuntu é antigo; o Baileys pede 20+)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt -y install nodejs
node -v      # deve mostrar v22.x
```

---

## 2. Usuário e pastas

O bot roda num usuário próprio, sem senha e sem sudo:

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin atendimento
sudo mkdir -p /opt/atendimento /var/lib/atendimento /etc/atendimento
sudo chown atendimento: /var/lib/atendimento
sudo chmod 700 /var/lib/atendimento        # guarda a sessão do WhatsApp e os leads
```

---

## 3. Baixar o código

```bash
sudo git clone https://github.com/phelipefrana-droid/bot-atendimento-advocacia /opt/atendimento
cd /opt/atendimento/bridge
sudo npm ci --omit=dev || sudo npm install --omit=dev
```

---

## 4. Configurar

```bash
sudo cp /opt/atendimento/deploy/bot.env.example /etc/atendimento/bot.env
sudo nano /etc/atendimento/bot.env
sudo chown root:atendimento /etc/atendimento/bot.env
sudo chmod 640 /etc/atendimento/bot.env
```

| Variável | O que colocar |
|---|---|
| `ESCRITORIO` | Nome que aparece na saudação. |
| `ADVOGADO` | Ex.: `Dr. Fulano` ou `nossa equipe` (sem artigo na frente). |
| `HORA_INICIO` / `HORA_FIM` | Horário de atendimento (seg–sex). Fora dele, o cliente é avisado de que o retorno é no próximo dia útil. |
| `OWNER_PHONES` | **Seu número pessoal** com 55 + DDD (ex.: `5511999998888`). Recebe os avisos e pode usar os comandos. Mais de um: separe por vírgula. |
| `GEMINI_API_KEY` | Opcional. Vazio = sem resumo por IA. |

As áreas do menu e as palavras-chave ficam no topo de `motor/bot.py` (`AREAS` e `PALAVRAS`). Edite à vontade.

---

## 5. Parear o WhatsApp (uma vez)

Com o terminal **maximizado** (o QR precisa aparecer inteiro):

```bash
cd /opt/atendimento/bridge
sudo -u atendimento bash -c 'set -a; . /etc/atendimento/bot.env; set +a; node index.mjs --parear'
```

No celular do **número do bot**: WhatsApp → ⋮ → **Aparelhos conectados** → **Conectar aparelho** → leia o QR.
Quando aparecer `Conectado ao WhatsApp.` ele sai sozinho. A sessão fica em `/var/lib/atendimento/auth`.

---

## 6. Ligar 24h

```bash
sudo cp /opt/atendimento/deploy/atendimento-*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now atendimento-motor atendimento-ponte
sudo systemctl status atendimento-motor atendimento-ponte
```

Ver o que está acontecendo:

```bash
sudo journalctl -u atendimento-ponte -u atendimento-motor -f
```

---

## 7. Testar

1. De **outro** celular (não o do bot), mande "Oi" para o número do bot e siga a conversa até o fim.
2. No seu WhatsApp pessoal (o de `OWNER_PHONES`) deve chegar o aviso `Novo lead nº 1`.
3. Responda ao bot, do seu número: `leads`, depois `ver 1`, depois `ok 1`.

> Do seu número pessoal você também pode conversar com o bot como cliente: qualquer texto que não seja comando segue o fluxo normal.

Testar só o motor, sem WhatsApp:

```bash
curl -s localhost:8787/message -H 'content-type: application/json' \
  -d '{"id":"t1","jid":"5511900000000@s.whatsapp.net","phone":"5511900000000","text":"oi"}'
```

---

## 8. Manutenção

| Ação | Comando |
|---|---|
| Reiniciar | `sudo systemctl restart atendimento-motor atendimento-ponte` |
| Logs | `sudo journalctl -u atendimento-ponte -n 100` |
| Mudou o `bot.env` ou `bot.py` | reinicie o serviço correspondente |
| Ver leads (planilha) | `sudo sqlite3 -header -csv /var/lib/atendimento/leads.sqlite "select * from leads" > leads.csv` (instale `sqlite3` com apt) |
| Backup | `sudo tar czf atendimento-$(date +%F).tgz -C /var/lib atendimento` (contém dados pessoais: guarde com cuidado) |
| Atualizar código | `cd /opt/atendimento && sudo git pull && sudo systemctl restart atendimento-motor atendimento-ponte` |
| WhatsApp desconectou ("Sessão encerrada") | `sudo systemctl stop atendimento-ponte`, `sudo mv /var/lib/atendimento/auth /var/lib/atendimento/auth.velho`, repita o passo 5 e ligue de novo. |

**Retenção (LGPD):** defina por quanto tempo guarda leads não convertidos e apague periodicamente, por exemplo leads com mais de 6 meses:

```bash
sudo sqlite3 /var/lib/atendimento/leads.sqlite \
  "delete from leads where criado < date('now','-6 months');
   delete from conversas where atualizado < date('now','-6 months');"
```

---

## 9. Hospedar localmente (sem VPS)

O código é o mesmo. Muda só como os dois programas ficam ligados.

### Linux em casa (mini PC, notebook velho, Raspberry Pi 4/5)

Siga o guia inteiro igual. Desative a suspensão: `sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target`.

### Windows

1. Instale **Python 3.12+** (python.org, marque *Add to PATH*) e **Node 22** (nodejs.org) — ou `winget install Python.Python.3.12 OpenJS.NodeJS.LTS`.
2. Copie a pasta do projeto para, por exemplo, `C:\atendimento`, e rode `npm install` dentro de `C:\atendimento\bridge`.
3. Crie `C:\atendimento\iniciar.ps1`:

   ```powershell
   Get-Content C:\atendimento\deploy\bot.env | Where-Object { $_ -match '^\s*[^#].*=' } | ForEach-Object {
       $k, $v = $_ -split '=', 2; [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim())
   }
   $env:DB_PATH = "C:\atendimento\dados\leads.sqlite"
   $env:BRIDGE_AUTH_DIR = "C:\atendimento\dados\auth"
   New-Item -ItemType Directory -Force C:\atendimento\dados | Out-Null
   Start-Process python -ArgumentList "C:\atendimento\motor\bot.py" -WindowStyle Hidden
   Set-Location C:\atendimento\bridge
   node index.mjs
   ```

   (preencha `deploy\bot.env` antes; para parear a primeira vez, rode o script num PowerShell visível.)
4. Para ligar sozinho: **Agendador de Tarefas** → Criar tarefa → *Ao iniciar o computador* → Ação: `powershell -ExecutionPolicy Bypass -File C:\atendimento\iniciar.ps1` → marque *Executar estando o usuário conectado ou não*. Alternativa mais robusta: [NSSM](https://nssm.cc) para registrar os dois como serviços do Windows.
5. Energia: *Suspender* → **Nunca** com o PC na tomada.

### macOS

Instale com `brew install python node`, rode igual ao Linux e use um **LaunchAgent** (`~/Library/LaunchAgents/*.plist` com `KeepAlive`) para cada um dos dois programas. Evite que o Mac durma: `sudo pmset -c sleep 0`.

### Docker (qualquer sistema)

Dois containers (`python:3.12-slim` rodando `motor/bot.py` e `node:22-slim` rodando `bridge/index.mjs`), mesma rede, `env_file: bot.env`, `BOT_URL=http://motor:8787/message`, volume para `/var/lib/atendimento` e `restart: unless-stopped`. **Atenção:** o motor só escuta em `127.0.0.1`; no Docker troque para `0.0.0.0` na última linha de `bot.py` e **não publique a porta** para fora.

---

## Apêndice: alternativas

| Peça | Usado aqui | Alternativas |
|---|---|---|
| Conexão WhatsApp | Baileys (não oficial, grátis) | **WhatsApp Cloud API oficial** (Meta): sem risco de banimento, exige conta Meta Business verificada, cobra por conversa iniciada pela empresa (conversas iniciadas pelo cliente têm cota/janela grátis — confira a tabela atual da Meta). Também: provedores oficiais (Twilio, Z-API, 360dialog, Blip) com painel pronto e custo mensal. |
| Onde roda | VPS Linux | Oracle Free, Hetzner, Contabo, DigitalOcean, PC/mini PC em casa, Raspberry Pi |
| IA do resumo | Gemini (chave grátis) | Sem IA (funciona igual), Groq, OpenRouter, Claude/OpenAI (API paga), modelo local com **Ollama** (dados não saem do servidor — melhor para sigilo) |
| Banco | SQLite em arquivo | Google Sheets (via API), Postgres/Supabase, CRM jurídico (ADVBOX, Astrea, Projuris…) via API |
| Avisos ao advogado | WhatsApp pessoal | E-mail (SMTP), Telegram, grupo interno, Slack |
| Serviço 24h | systemd | Agendador de Tarefas/NSSM (Windows), launchd (macOS), Docker, PM2 (`pm2 start index.mjs`) |
| Sem programar nada | — | Ferramentas prontas de chatbot (Blip, Zenvia, Take, ManyChat, Typebot + Evolution API) — mensalidade, mas com painel visual |

### Ideias para evoluir

- **Agenda:** depois da triagem, enviar um link do Google Agenda / Calendly para o cliente marcar a consulta.
- **Documentos e áudio:** hoje o bot lê só texto. Dá para salvar fotos/PDFs enviados (Baileys `downloadMediaMessage`) e transcrever áudios com Whisper local.
- **Perguntas frequentes:** respostas fixas para "quanto custa a consulta?", "onde fica o escritório?", "atendem online?".
- **Painel:** página simples (ou planilha) listando os leads e o status.
- **Encaminhar ao humano:** comando `assumir 3` para o advogado pausar o bot naquela conversa e responder pelo celular.
