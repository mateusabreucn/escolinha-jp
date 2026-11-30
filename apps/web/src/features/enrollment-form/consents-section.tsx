import { CheckboxField } from './fields';
import { FoundationContact } from './foundation-contact';

/** Two separate choices: the image consent is optional, the data consent is required. */
export function ConsentsSection() {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Os dados ficam guardados com segurança e só a equipe autorizada da fundação os vê. Dúvidas
        sobre os seus dados? Fale com a coordenação da Escolinha JP:
      </p>
      <FoundationContact />
      <CheckboxField
        name="imageConsent"
        label="Autorizo o uso de imagem do atleta em fotos e vídeos da Escolinha JP (opcional)"
      />
      <CheckboxField
        name="dataConsent"
        label="Concordo com o tratamento dos dados pessoais e de saúde do atleta para a inscrição e as atividades da Escolinha JP (obrigatório)"
      />
    </div>
  );
}
