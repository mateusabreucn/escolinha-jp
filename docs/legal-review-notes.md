# Notas para a revisão jurídica (Termos de Uso e Política de Privacidade)

Este arquivo acompanha `apps/site/content/legal/privacidade.md` e `apps/site/content/legal/termos.md`.
Foi escrito em português porque quem lê é o advogado. Os dois textos são rascunhos feitos por IA
(decisão do Mateus em 09/12/2026) e **só podem ir ao ar depois da aprovação de um advogado**.
Quando o advogado aprovar, ele ou o Mateus remove a primeira linha ("Texto em revisão
jurídica") de cada arquivo.

## 1. Como ler

- A coluna "De onde vem" diz onde a afirmação foi conferida no sistema (especificações em
  `docs/superpowers/specs/` e código).
- A seção 3 lista o que **precisa de decisão do advogado**. O texto atual traz a escolha mais
  provável, mas não é decisão final.

## 2. Afirmações dos textos e a origem de cada uma

| Afirmação nos textos | De onde vem |
| --- | --- |
| Dados do atleta (nome, CPF, RG, nascimento, sexo, telefone, e-mail, endereço, escola e série, contato de emergência, tamanhos) | `packages/shared/src/enrollment/form.ts` (formulário de matrícula) |
| Dados de saúde (tipo sanguíneo, alergias, observações médicas) | mesmo arquivo; spec do sistema §3.3 |
| Dados socioeconômicos (faixa de renda, pessoas na casa, tipo de escola, programa social) | mesmo arquivo |
| Dados dos responsáveis (nome, CPF, parentesco, telefone, e-mail), até 3 por matrícula | mesmo arquivo; `MAX_ENROLLMENT_GUARDIANS` |
| Quem vê o quê: atleta e responsáveis veem tudo do atleta; treinadores veem saúde, nunca socioeconômico; coordenação e administração veem tudo | spec do sistema §3.2 e §3.3 |
| Frequência, justificativas com anexo, convocações, resultados e marcas, autorização de viagem | specs M6 e M7 |
| Pasta digital com versões, nada é apagado | spec do sistema §4.4 |
| Fotos no mural, sem marcar atletas; imagem segue o contrato de matrícula | spec M8 (decisão do Mateus em 09/12/2026) |
| Mural só mostra a quem foi dirigido | spec M8 |
| Senha guardada com argon2id; sessão de 30 dias desde o último uso; convite vale 7 dias e redefinição 1 hora | spec do sistema §3.1; `apps/api/src/modules/auth/session-expiry.ts`, `user-token-expiry.ts` |
| Histórico de uso (quem fez o quê, com IP) que o sistema não apaga | spec do sistema §3.4 (tabela só de inclusão) |
| E-mails enviados: convite, redefinição de senha, novo documento, frequência mensal | `apps/api/src/modules/email/email.templates.ts` |
| Arquivos em área privada, entregues pela API depois de conferir permissão; só imagens do site ficam em área pública | spec do sistema §5.2 |
| Cópia de segurança diária criptografada em local separado | spec do sistema §6 (backups) |
| Site sem cookies, sem estatística, sem publicidade; mapa do Google e links externos | spec M9; `apps/site` (conferir de novo antes do ar) |
| IP usado para limitar abusos | limite de requisições da API (`/api/public/*` e login) |
| Retenção por prazo indeterminado | decisão do cliente, spec do sistema §1 |
| Aceite único dos Termos e da Política na matrícula | `apps/web/src/features/enrollment-form/consents-section.tsx` |

## 3. Pontos que precisam de decisão do advogado

1. **Bases legais.** O texto cita consentimento (de responsável, para menores), execução de
   contrato, obrigação legal, proteção da vida e da saúde, e interesse legítimo. Confirmar quais
   cabem em cada tipo de dado, principalmente **dados sensíveis** (saúde e socioeconômicos) e
   **dados de menores** (art. 11 e art. 14 da LGPD). Dizer se um aceite único (um checkbox) é
   suficiente para o consentimento específico e destacado de menores.
2. **Uso de imagem.** O sistema guarda, na aprovação da matrícula, que o atleta autorizou o uso de
   imagem, a partir do aceite único. O texto diz que o uso de imagem segue o contrato de
   matrícula. O advogado precisa dizer se o contrato atual cobre isso (foto e vídeo, site,
   redes sociais, menores) e onde ele é apresentado à família. Hoje o contrato **não** é mostrado
   nem anexado no formulário digital. Pode ser preciso citar uso de imagem no texto do aceite.
3. **Prazo de guarda.** O cliente decidiu guardar por prazo indeterminado. Confirmar se é
   aceitável, se deve haver prazo por tipo de dado (por exemplo, atleta que saiu da escola) e
   como o direito à exclusão convive com o histórico de uso, que o sistema não apaga.
4. **Transferência internacional.** O armazenamento de arquivos e o envio de e-mails usam
   prestadores que podem tratar dados fora do Brasil. Confirmar a base legal e se é preciso
   cláusulas específicas ou aviso mais claro. A localização exata do servidor também precisa ser
   confirmada com o contrato de hospedagem.
5. **Encarregado (DPO).** O texto usa a coordenação e o e-mail da escola como canal. Confirmar se
   é preciso nomear uma pessoa e publicar o nome.
6. **CNPJ.** O CNPJ da escola (07.956.862/0001-31, informado pelo Mateus em 14/12/2026) está escrito
   direto nos dois textos, porque o site público não recebe esse dado. Confirmar se é o CNPJ
   correto do responsável pelos dados (escola ou fundação) e se deve constar o nome empresarial.
7. **Prazo de resposta a pedidos.** O texto promete responder em até 15 dias (art. 19 da LGPD).
   Confirmar se a escola consegue cumprir.
8. **Foro e lei aplicável.** O texto indica a comarca de Rio Verde, GO. Confirmar, inclusive a
   ressalva de consumidor e de menores.
9. **Responsabilidade.** Os limites de responsabilidade dos Termos precisam de revisão (o que
   pode ser limitado e o que não pode).
10. **Incidente de segurança.** O texto promete avisar titulares e a ANPD. Confirmar o procedimento
    interno.
11. **Registro de IP.** O texto diz que o sistema usa o IP para limitar abusos e que o histórico
    de uso guarda o IP. Confirmar se isso precisa de base legal ou aviso próprio.
12. **Aceite dos dois documentos num só checkbox** (Termos de Uso, Política de Privacidade e
    recebimento de e-mails). Confirmar se o consentimento para e-mails deve ser separado.

## 4. O que fazer depois da aprovação

1. Aplicar as mudanças do advogado nos dois arquivos de `apps/site/content/legal/`.
2. Remover a primeira linha ("Texto em revisão jurídica") de cada arquivo.
3. Conferir o CNPJ (ponto 6) e atualizar a data de "Última atualização".
4. Se o contrato de matrícula mudar, atualizar o texto de aceite do formulário.
