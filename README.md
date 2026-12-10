# Controle de Viaturas e Abastecimento — 7º GB / CBMPE

**Versão 1.1** · app do motorista (celular) + painel do gerenciador e de consulta.
Banco e login no Supabase (projeto separado do controle de material da SMO); páginas no GitHub Pages.

---

## O que esta versão faz

**Motorista (celular)**
- Entra digitando só a **matrícula** (não há senha).
- Abre a viatura pelo **QR Code** colado no painel (ou escolhe na lista).
- Registra **saída** e **retorno** com km, horímetro (se a viatura tiver), avaria (descrição + foto) e **localização** capturada só no envio.
- **Voltou de ocorrência sem registrar a saída?** Informa a saída no retorno. A viatura nunca espera o sistema.
- Registra **abastecimento**: km, litros, valor, combustível, se completou o tanque, posto e **fotos do cupom e do painel** (reduzidas no próprio celular para ~100 KB).
- Vê o **último abastecimento** e o **saldo da cota do mês** da viatura.
- **Sem sinal:** o registro fica guardado no celular e é enviado sozinho quando a internet volta.
- O app confere o km antes de enviar (menor que o anterior ou salto grande pede confirmação).

**Gerenciador de viaturas (painel)**
- Entra digitando só a **senha** (o e-mail da conta fica no `config.js`).
- **Painel do mês:** km rodados, litros, gasto, consumo (método do tanque cheio), comparação entre viaturas do mesmo modelo, cota usada e **dia em que a cota acaba** no ritmo atual.
- **Alertas:** km fora do padrão, litros acima do tanque, combustível diferente, motorista inapto (categoria, CNH ou curso de emergência vencidos, sem processo de inclusão), avaria, saída sem retorno, cota não lançada ou acabando, revisão por km, armazenamento perto do limite.
- **Conferência:** abre o registro, vê fotos e mapa, anota e marca como conferido. Pode corrigir dados (fica na auditoria).
- **Previsão de cota do mês seguinte** com **memória de cálculo** pronta para colar no SEI e botão para lançar como cota.
- **Multas:** informa viatura + data/hora e vê quem estava conduzindo.
- **Cadastros:** seções, viaturas, quadro de motoristas (com **Desconectar**, para celular perdido ou trocado), cotas, usuários do painel e parâmetros.
- **QR Codes** para imprimir e colar nas viaturas.
- Planilha (CSV) dos abastecimentos.

**Consulta (Comando e chefes de SB):** entra em *Entrar com outro usuário*, com e-mail e senha; só leitura; com seção definida, vê apenas as viaturas daquela seção.

**Regras que valem sempre**
- O sistema **registra e alerta, nunca bloqueia** a viatura.
- Fotos com mais de **12 meses** são apagadas sozinhas (os dados ficam). Isso roda uma vez por dia quando um gerenciador abre o painel.
- Tudo que o gerenciador altera ou exclui fica na tabela de **auditoria**.

---

## Instalação (uns 40 minutos)

### Passo 1 — Projeto no Supabase
1. Em supabase.com, crie um **projeto novo** (use a vaga livre; não use o projeto do controle de material).
   Nome sugerido: `controle-viaturas-7gb` · região: **South America (São Paulo)** · guarde a senha do banco.
2. Espere o projeto ficar pronto.

### Passo 2 — Criar o banco
1. Abra **SQL Editor › New query**, cole todo o arquivo `supabase/01_banco.sql` e clique em **Run**. Deve aparecer *Success*.
2. Nova query, cole `supabase/02_fotos.sql` e clique em **Run**.
3. Nova query, cole `supabase/03_atualizacao_v1.1.sql` e clique em **Run**.

> Se o `02_fotos.sql` der erro de permissão, faça pelo menu **Storage**: crie o bucket **fotos** (privado, limite de 300 KB, tipo permitido `image/jpeg`) e, em **Policies**, as três regras abaixo:
> - **INSERT** para *anon* e *authenticated*: `bucket_id = 'fotos' and public.upload_autorizado(name)`
> - **SELECT** para *authenticated*: `bucket_id = 'fotos' and public.papel_atual() in ('gerenciador','consulta')`
> - **DELETE** para *authenticated*: `bucket_id = 'fotos' and public.eh_gerenciador()`

### Passo 3 — Fechar o cadastro aberto e criar a conta do gerenciador
1. Em **Authentication**, nas opções de cadastro (*Sign In / Providers*), **desligue "Allow new users to sign up"**. Assim só entra quem você criar.
2. **Authentication › Users › Add user › Create new user**: e-mail e senha da conta do gerenciador, marcando **Auto Confirm User**.
   - Esse e-mail vai para o `config.js`, que fica **público** no GitHub: use um e-mail **da função** (não o pessoal).
   - A senha é a única proteção do painel: use **12 caracteres ou mais**.
3. No **SQL Editor**, rode (trocando o e-mail pelo da conta criada):
   ```sql
   insert into public.perfis (user_id, email, papel, nome)
   select id, email, 'gerenciador', 'Gerenciador de viaturas'
     from auth.users
    where lower(email) = lower('email.do.gerenciador@exemplo.com')
   on conflict (user_id) do update set papel = 'gerenciador', nome = excluded.nome
   returning email, papel;
   ```
   Tem que voltar **uma linha** com `gerenciador`. Se não voltar nenhuma, o e-mail não confere com o da conta criada.

### Passo 4 — Ligar as páginas ao banco
1. No Supabase, em **Connect** (ou *Project Settings › API Keys*), copie a **Project URL** e a **chave pública** (*publishable* ou *anon*).
2. Abra o arquivo `config.js` e preencha `SUPABASE_URL`, `SUPABASE_CHAVE_PUBLICA` e `EMAIL_GERENCIADOR` (o e-mail da conta do Passo 3).
   ⚠️ **Nunca** coloque a chave *secret* / *service_role*. A chave pública pode ficar no código: quem protege os dados são as regras do banco.

### Passo 5 — Publicar no GitHub Pages
1. No GitHub, crie um repositório (ex.: `controle-viaturas-7gb`). No plano gratuito, o Pages exige repositório **público**; o código não tem senha nem dado.
2. Envie **todos os arquivos desta pasta** (mantendo as subpastas).
3. **Settings › Pages**: *Deploy from a branch* › `main` › `/ (root)` › **Save**. Em 1–2 minutos aparece o endereço.
4. O app do motorista fica em `…/motorista.html` e o painel em `…/painel.html`.

### Passo 6 — Primeiro uso
1. Abra o **painel** e entre com o seu usuário.
2. **Configurações › Seções:** cadastre as SBs e a sede.
3. **Viaturas:** cadastre cada viatura **com o km do dia** (é a base das conferências), categoria mínima de CNH, combustível, tanque e os 4 últimos dígitos do cartão.
4. **Motoristas:** cadastre o quadro (matrícula, categoria e validade da CNH, curso de emergência, processo SEI). Cadastrado, o militar já entra no app digitando a matrícula.
5. **Cotas:** lance a cota do mês.
6. **Viaturas › Imprimir QR Codes:** imprima, plastifique e cole no painel de cada viatura.
7. Demais usuários do painel (consulta): crie no Supabase (Passo 3, item 2) e defina o papel em **Configurações › Usuários do painel**. Eles entram por *Entrar com outro usuário*.

---

## Uso no dia a dia
- **Motorista:** aponta a câmera para o QR Code → digita a matrícula (só na primeira vez em cada celular) → *Registrar saída*, *Registrar retorno* ou *Registrar abastecimento*.
- **No iPhone**, use pelo Safari (abrindo pelo QR Code). O atalho na tela de início é opcional e tem login separado do Safari.
- **Celular compartilhado:** cada motorista deve tocar em **Sair** ao terminar.
- **Celular perdido ou trocado:** *Motoristas › Desconectar* tira o militar de todos os celulares; ele volta digitando a matrícula.
- **Militar saiu do quadro:** *Motoristas › Editar › Excluir do quadro* (perde o acesso na hora; o histórico fica).
- **Viatura na oficina:** situação **Baixada** com o motivo. **Saiu da unidade:** **Fora da frota**.

## Segurança do acesso
- **Matrícula não é segredo** (aparece em escala, BI e documentos). Quem souber a matrícula de um colega consegue registrar em nome dele. O sistema dificulta robôs: 20 matrículas não cadastradas seguidas, vindas da mesma conexão, bloqueiam essa conexão por 15 minutos.
- **Senha do gerenciador:** como o e-mail fica público no `config.js`, a senha é a única barreira do painel. O Supabase limita as tentativas por endereço (150 a cada 5 minutos, ajustável em *Authentication › Rate Limits*); com 12 caracteres ou mais, isso basta.
- Se várias pessoas usarem a mesma conta de gerenciador, a auditoria não distingue quem fez cada alteração.

## Cuidados com o plano gratuito do Supabase
- Limites: 500 MB de banco e 1 GB de fotos. O painel mostra o uso e alerta a partir de 70%.
- Projeto parado por 7 dias é pausado. Com uso diário, isso não acontece.
- O plano gratuito **não faz backup automático**: baixe a planilha de abastecimentos todo mês.

## Atualizar da v1.0 para a v1.1
1. No **SQL Editor**, rode `supabase/03_atualizacao_v1.1.sql`. Não apaga nenhum registro, e os motoristas já conectados continuam conectados.
2. **Não substitua o seu `config.js`** (ele tem o endereço e a chave do seu projeto). Só acrescente nele a linha `EMAIL_GERENCIADOR: '...'` com o e-mail da conta do gerenciador e mude `VERSAO` para `'1.1.0'`.
3. Substitua no GitHub todos os outros arquivos pelos deste pacote.
4. Se a conta de gerenciador que você usa hoje é do seu e-mail pessoal, crie uma conta com e-mail da função (Passo 3) antes de colocá-lo no `config.js`.

## Atualizar para uma versão nova
Substitua os arquivos no GitHub (menos o `config.js`) e, se o novo pacote trouxer, rode o script SQL da versão. O número em `sw.js` (`VERSAO`) muda a cada versão para os celulares pegarem os arquivos novos.

## Arquivos
| Arquivo | Para quê |
|---|---|
| `supabase/01_banco.sql`, `supabase/02_fotos.sql` | Criação do banco e das fotos (rodar uma vez) |
| `supabase/03_atualizacao_v1.1.sql` | Login só com matrícula (motorista) e só com senha (gerenciador) |
| `config.js` | Endereço e chave pública do Supabase e e-mail da conta do gerenciador |
| `index.html` | Página de entrada |
| `motorista.html`, `js/motorista.js`, `js/fotos.js`, `js/fila.js` | App do motorista |
| `painel.html`, `js/painel/*` | Painel do gerenciador e consulta |
| `qrcodes.html`, `js/qrcodes.js` | Impressão dos QR Codes |
| `sw.js`, `manifest.webmanifest`, `icones/` | Funcionamento sem sinal e ícone do app |
| `vendor/` | Bibliotecas: supabase-js 2.120 e qrcode-generator 1.5.2 (licença MIT) |

## Fica para as próximas versões
- Importar o relatório da empresa do cartão (precisa de um arquivo de exemplo exportado do portal).
- Criar usuários do painel pelo próprio painel (hoje é pelo Supabase).
- Combustível para equipamentos (motobomba, gerador, motosserra).
