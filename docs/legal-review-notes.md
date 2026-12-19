# Notas para a revisão jurídica (Termos de Uso e Política de Privacidade)

Este arquivo acompanha `apps/site/content/legal/privacidade.md` e `apps/site/content/legal/termos.md`.
Foi escrito em português porque quem lê é o advogado. Os dois textos são rascunhos feitos por IA
(decisão do Mateus em 09/12/2026), conferidos contra o código por uma segunda revisão em
14/12/2026, e **só podem ir ao ar depois da aprovação de um advogado**. Quando o advogado
aprovar, ele ou o Mateus remove a primeira linha ("Texto em revisão jurídica") de cada arquivo.

## 1. Como ler

- A seção 2 diz onde cada afirmação dos textos foi conferida no sistema (especificações em
  `docs/superpowers/specs/` e código).
- A seção 3 lista o que **o sistema ainda não faz** e que os textos não podem prometer. Cada item
  precisa de uma decisão do advogado e, depois, de uma mudança no sistema.
- A seção 4 lista os pontos de redação que **precisam de decisão do advogado**. O texto atual traz
  a escolha mais provável, mas não é decisão final.

## 2. Afirmações dos textos e a origem de cada uma

| Afirmação nos textos | De onde vem |
| --- | --- |
| Dados do atleta (nome, CPF, RG, nascimento, sexo, telefone, e-mail, endereço, escola e série, contato de emergência, tamanhos, cartão do SUS, registro na CBAt, foto) | `packages/shared/src/enrollment/form.ts` (formulário de matrícula) e cadastro do atleta |
| Dados de saúde (tipo sanguíneo, alergias, observações médicas) | mesmo arquivo; spec do sistema §3.3 |
| Dados socioeconômicos (faixa de renda, pessoas na casa, tipo de escola, programa social). A lei não os classifica como sensíveis (art. 5, II), mas o sistema os protege como tal | mesmo arquivo |
| Dados dos responsáveis (nome, CPF, parentesco, telefone, e-mail), até 3 por matrícula | mesmo arquivo; `MAX_ENROLLMENT_GUARDIANS` |
| Quem vê o quê: atleta e responsáveis veem tudo do atleta; treinadores veem cadastro e saúde dos atletas que treinam, sem CPF, RG e cartão do SUS, nunca socioeconômico; coordenação e administração veem tudo | spec do sistema §3.2 e §3.3; `packages/shared/src/permissions/` |
| Frequência, justificativas com anexo, respostas aos treinos, empréstimos de uniforme, convocações, resultados e marcas, autorização de viagem | specs M5 a M7 |
| Pasta digital com versões, nada é apagado | spec do sistema §4.4 |
| Fotos no mural, sem marcar atletas; mural por público (todos, perfil, turma, atleta); coordenação e administração veem tudo; publicações públicas vão ao site | spec M8; `packages/shared/src/feed/audience.ts` |
| Senha guardada com argon2id; sessão de 30 dias desde o último uso; convite vale 7 dias e redefinição 1 hora | spec do sistema §3.1; `apps/api/src/modules/auth/session-expiry.ts`, `user-token-expiry.ts` |
| Histórico de uso (quem fez o quê, com IP) que o sistema não altera nem apaga; guarda valores antigos de dados cadastrais e texto de comentários editados; saúde e socioeconômicos só pelo nome do campo | spec do sistema §3.4 (tabela só de inclusão); `apps/api/src/modules/post-comments/` |
| IP e navegador de cada sessão; IP de cada matrícula enviada | tabelas `auth_sessions` e `enrollments` |
| E-mails enviados: apenas quatro modelos (convite, redefinição de senha, novo documento, frequência mensal). O resumo mensal vai só para o e-mail de avisos da coordenação | `apps/api/src/modules/email/email.templates.ts`; `apps/api/src/modules/attendance/monthly-email.service.ts` |
| Arquivos em área privada, entregues pela API depois de conferir permissão; só imagens do site ficam em área pública | spec do sistema §5.2 |
| Cópia de segurança diária criptografada do banco de dados em local separado, guardada por até 12 meses. Os arquivos (documentos, fotos) não têm cópia própria | spec do sistema §6; `deploy/bin/backup.sh` |
| Servidor (VPS) alugado pelo desenvolvedor e compartilhado com outros projetos dele; arquivos na Cloudflare R2; e-mails pela Resend (EUA) | spec do sistema §2; `apps/api/src/modules/email/email.drivers.ts` |
| Site sem cookies próprios, sem estatística, sem publicidade; mapa do Google pode gravar cookies; Hub usa um cookie de sessão; links para WhatsApp, Instagram, inscrições em corridas e parceiros | spec M9; `apps/site` |
| IP usado para limitar abusos | limite de requisições da API (`/api/public/*` e login) |
| Retenção por prazo indeterminado para atletas e responsáveis. Matrícula sem resposta ou recusada é apagada, com os arquivos, 6 meses depois do envio ou da recusa (resposta da advogada em 2026-12-19) | decisão do cliente, spec do sistema §1; DEV-327 |
| Aceite único dos Termos e da Política na matrícula | `apps/web/src/features/enrollment-form/consents-section.tsx` |

## 3. O que o sistema ainda não faz (os textos foram escritos sem prometer isso)

Cada item abaixo foi conferido no código em 14/12/2026. O advogado deve dizer o que a lei exige. O
Mateus decide e abre as mudanças no sistema depois da resposta.

1. **Consentimentos separados.** Hoje existe uma única caixa obrigatória: "Li e concordo com os
   Termos e a Política e sei que vou receber e-mails de serviço da escola". Ela é usada como
   consentimento para tudo. O sistema também não registra se quem marcou foi o atleta maior de
   idade ou o responsável (art. 14, §5). Proposta a validar: caixas separadas para (a) Termos e
   Política, (b) "sou o atleta maior de 18 anos ou o responsável legal", (c) dados de saúde,
   (d) uso de imagem.
2. **Autorização de imagem.** Na aprovação da matrícula, o sistema grava "imagem autorizada" com
   data quando a caixa única foi marcada, embora a caixa nunca fale em imagem. Além disso, nada
   no mural ou no site lê essa autorização: retirar a autorização no painel não tira fotos do
   mural nem do site. Os textos dizem apenas que o uso de imagem depende de autorização do atleta
   adulto ou do responsável. Falta decidir como colher e fazer valer essa autorização.
3. **Exclusão de dados.** Não existe ferramenta de exclusão nem de anonimização. Nenhum código grava
   a data de exclusão de pessoas ou usuários. Matrículas aprovadas ficam com saúde e dados socioeconômicos.
   Matrículas sem resposta ou recusadas passam a ser apagadas, com os arquivos, 6 meses depois do
   envio ou da recusa (DEV-327), por pedido da advogada. O histórico de uso (tabela só de
   inclusão) guarda valores antigos de cadastro e textos de comentários, e impede a anonimização.
   Os textos dizem que a exclusão é feita pela equipe técnica, caso a caso, e que o histórico não
   é apagado. O advogado deve dizer se isso basta e se o histórico pode guardar esses valores.
4. **Responsáveis depois dos 18 anos.** O vínculo do responsável com o atleta não tem limite de
   idade: o responsável continua vendo saúde e dados socioeconômicos do atleta adulto até a
   coordenação desfazer o vínculo. Os textos já dizem isso. Decidir se o vínculo deve acabar ou
   pedir confirmação aos 18 anos.
5. **Menores no site público.** Publicações públicas (notícias, conquistas) podem trazer fotos e
   nomes de menores. O sistema não confere a autorização de imagem antes de publicar. Os arquivos
   públicos têm os dados técnicos removidos (local e data); essa remoção ainda precisa de teste no
   ambiente real.
6. **Atletas importados.** Os atletas que já treinam hoje serão carregados na entrega, mas só existe
   cadastro pela matrícula pública e aprovação. Quem for carregado de outra forma não terá
   nenhum consentimento registrado. Decidir como as famílias dão o consentimento (por exemplo,
   todas preenchem o formulário público).
7. **Cópias de segurança.** Só o banco de dados tem cópia diária. Documentos, fotos e autorizações
   de viagem guardados na Cloudflare não têm cópia própria.
8. **Prestadores.** O desenvolvedor mantém o servidor e tem acesso técnico aos dados. Falta um
   contrato de operador (art. 39) entre a escola e o desenvolvedor, e conferir o contrato da
   hospedagem, da Cloudflare e da Resend.

## 4. Pontos que precisam de decisão do advogado

1. **Bases legais.** O texto cita consentimento (de responsável, para menores), execução de
   contrato, obrigação legal, proteção da vida e da saúde, e interesse legítimo. As regras das
   federações (CBAt) são regras privadas, e por isso o texto as trata como parte do contrato, não
   como obrigação legal. O interesse legítimo não vale para dados sensíveis (art. 11). O art. 9
   pede a base de cada categoria de dado: pedir ao advogado uma tabela "categoria de dado x base
   legal".
2. **Dados sensíveis e de menores.** Dizer se as caixas separadas da seção 3, item 1, bastam para o
   consentimento específico e destacado (arts. 11 e 14 da LGPD).
3. **Uso de imagem.** O texto antigo remetia a um contrato de matrícula assinado pela família. Esse
   contrato **não** aparece no formulário digital. O advogado precisa dizer se existe um contrato
   em papel, se ele cobre foto e vídeo (site, redes sociais, menores) e como a autorização será
   colhida no sistema (seção 3, item 2).
4. **Prazo de guarda.** O cliente decidiu guardar por prazo indeterminado os dados de atletas e
   responsáveis; matrículas sem resposta ou recusadas são apagadas em 6 meses. Confirmar se é aceitável,
   se deve haver prazo por tipo de dado (por exemplo, atleta que saiu da escola) e como o direito
   à exclusão convive com o histórico de uso.
5. **Transferência internacional.** A Resend (e-mail) fica nos Estados Unidos, e a Cloudflare e o
   servidor podem tratar dados fora do Brasil. Confirmar a base legal e se são necessárias
   cláusulas específicas. A localização exata do servidor precisa ser confirmada no contrato de
   hospedagem.
6. **Encarregado (DPO).** O texto usa a coordenação e o e-mail da escola como canal. Confirmar se
   é preciso nomear uma pessoa e publicar o nome.
7. **Responsável pelos dados.** O CNPJ 07.956.862/0001-31 (informado pelo Mateus em 14/12/2026) está
   escrito direto nos dois textos, porque o site público não recebe esse dado. O nome ao lado do
   CNPJ vem de uma configuração que a coordenação pode editar. Confirmar o nome empresarial do
   CNPJ, se o responsável é a escola ou a fundação, e como o texto deve nomeá-lo.
8. **Prazo de resposta a pedidos.** O texto promete responder em até 15 dias (art. 19 da LGPD).
   Confirmar se a escola consegue cumprir.
9. **Foro e lei aplicável.** O texto indica a comarca de Rio Verde, GO. Confirmar, inclusive a
   ressalva de consumidor e de menores.
10. **Responsabilidade.** Os limites de responsabilidade dos Termos precisam de revisão (o que pode
    ser limitado e o que não pode).
11. **Incidente de segurança.** O texto promete avisar titulares e a ANPD. Confirmar o procedimento
    interno.
12. **Registro de IP.** O texto diz que o sistema usa o IP para limitar abusos e que o histórico de
    uso, as sessões e as matrículas guardam o IP. Confirmar se isso precisa de base legal ou aviso
    próprio.
13. **E-mails.** O sistema só envia e-mails de serviço (convite, redefinição de senha, pedido de
    documento e resumo mensal para a coordenação). Se um dia houver comunicados da escola por
    e-mail, será preciso um consentimento próprio e um modo de sair da lista.
14. **Mudanças nos textos.** Os textos dizem que mudanças que dependam de consentimento só valem
    depois de nova concordância. O site ainda não tem um modo de avisar a todos sobre uma mudança.

## 5. O que fazer depois da aprovação

1. Aplicar as mudanças do advogado nos dois arquivos de `apps/site/content/legal/`.
2. Fazer as mudanças do sistema que o advogado exigir (seção 3), antes do teste com o cliente.
3. Remover a primeira linha ("Texto em revisão jurídica") de cada arquivo.
4. Conferir o CNPJ e o nome (ponto 7) e atualizar a data de "Última atualização".
5. Se o texto de aceite do formulário mudar, atualizar `consents-section.tsx` e seus testes.
