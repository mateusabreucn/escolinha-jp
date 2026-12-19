import {
  getApiPublicEnrollmentOptionsOptions,
  postApiPublicEnrollments,
  type EnrollmentOptions,
} from '@escolinha/api-client';
import type { EnrollmentForm } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { FormProvider, useForm, useWatch, type FieldErrors } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { messageForError } from '@/features/auth/api-error';
import {
  AddressSection,
  AthleteSection,
  HealthSection,
  SchoolSection,
  SocioeconomicSection,
} from './athlete-sections';
import { ConsentsSection } from './consents-section';
import type { AttachedFile } from './documents';
import { DocumentsSection } from './documents-section';
import { FoundationContact } from './foundation-contact';
import { GuardiansSection } from './guardians-section';
import { defaultValues, STEPS, type FormValues, type StepId } from './form-values';
import { isMinorToday } from './minor';
import { ModalitiesSection } from './modalities-section';
import { enrollmentResolver } from './resolver';
import { ReviewSection } from './review-section';

const SEND_ERROR =
  'Não foi possível enviar a inscrição agora. Seus dados continuam aqui; tente novamente em instantes.';
const TOO_LARGE_ERROR =
  'Os arquivos são grandes demais para o envio. Cada arquivo pode ter até 10 MB e, juntos, até 30 MB. Remova ou troque um arquivo e envie de novo. O que você digitou continua aqui.';

/** A submission the server refused: the HTTP status and whatever body came with it. */
class SubmitFailure extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`The enrollment was refused with status ${status}`);
  }
}

/** The API's pt-BR messages worth showing as they are. Anything else gets `SEND_ERROR`. */
const SHOWN_CODES = [
  'rate_limited',
  'validation_failed',
  'too_many_files',
  'file_too_large',
  'files_too_large',
  'file_type_not_allowed',
  'invalid_document_type',
];

/** A public page: no login, no app shell. The shield and the foundation's name come first. */
function EnrollmentLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <header className="flex items-center gap-3">
        <img src="/brand/shield.svg" alt="" width={56} height={56} className="shrink-0" />
        <p className="text-base font-semibold leading-tight text-primary">
          Escolinha de Atletismo e Fundação Social JP
        </p>
      </header>
      <h1 className="text-2xl font-semibold">Inscrição</h1>
      {children}
    </main>
  );
}

function Success({ protocol, onAnother }: { protocol: string; onAnother: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <Card className="flex flex-col gap-3">
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">
        Inscrição enviada
      </h2>
      <p>Guarde o número do protocolo:</p>
      <p className="w-fit rounded-md bg-accent px-3 py-2 text-xl font-bold text-accent-foreground">
        {protocol}
      </p>
      <p className="text-sm">
        Nossa equipe vai analisar a inscrição e entrar em contato pelo telefone ou e-mail informado.
        Se precisar falar com a fundação antes disso, cite o número do protocolo.
      </p>
      <FoundationContact />
      <Button type="button" variant="secondary" className="w-full sm:w-fit" onClick={onAnother}>
        Inscrever outro atleta
      </Button>
    </Card>
  );
}

function stepContent(
  id: StepId,
  ctx: {
    options: EnrollmentOptions;
    isMinor: boolean;
    values: FormValues;
    attached: AttachedFile[];
    setAttached: (files: AttachedFile[]) => void;
    goTo: (step: StepId) => void;
    documentTypes: EnrollmentOptions['documentTypes'];
  },
): ReactNode {
  switch (id) {
    case 'athlete':
      return <AthleteSection />;
    case 'address':
      return <AddressSection />;
    case 'school':
      return <SchoolSection />;
    case 'health':
      return <HealthSection />;
    case 'guardians':
      return <GuardiansSection isMinor={ctx.isMinor} />;
    case 'modalities':
      return <ModalitiesSection modalities={ctx.options.modalities} />;
    case 'socioeconomic':
      return <SocioeconomicSection />;
    case 'consents':
      return <ConsentsSection />;
    case 'documents':
      return (
        <DocumentsSection
          documentTypes={ctx.documentTypes}
          attached={ctx.attached}
          onChange={ctx.setAttached}
        />
      );
    case 'review':
      return (
        <ReviewSection
          values={ctx.values}
          options={ctx.options}
          attached={ctx.attached}
          onEdit={ctx.goTo}
        />
      );
  }
}

function EnrollmentWizard({ options }: { options: EnrollmentOptions }) {
  const [stepIndex, setStepIndex] = useState(0);
  const [attached, setAttached] = useState<AttachedFile[]>([]);
  const [protocol, setProtocol] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const step = STEPS[stepIndex] ?? STEPS[0];
  const stepRef = useRef<StepId>(step?.id ?? 'athlete');
  const resolver = useMemo(() => enrollmentResolver(() => stepRef.current), []);
  const form = useForm<FormValues, unknown, EnrollmentForm>({
    defaultValues,
    resolver,
    // Errors show when the user presses Avançar, not on blur: a message appearing or vanishing
    // while a finger is on the button would move it and lose the tap.
    mode: 'onSubmit',
  });

  // A field that shows an error is checked again as it is edited, so the message goes away as soon
  // as it is fixed.
  const { watch, trigger, clearErrors, getFieldState } = form;
  useEffect(() => {
    const subscription = watch((_values, { name }) => {
      if (!name || !getFieldState(name).error) return;
      if (name === 'guardians') clearErrors('guardians');
      else void trigger(name);
    });
    return () => subscription.unsubscribe();
  }, [watch, trigger, clearErrors, getFieldState]);

  const birthDate = useWatch({ control: form.control, name: 'athlete.birthDate' });
  const isMinor = isMinorToday(birthDate);
  // Types meant for minors only are offered to minors; files already picked for them go with them.
  const documentTypes = options.documentTypes.filter((type) => isMinor || !type.minorsOnly);
  const offered = new Set(documentTypes.map((type) => type.id));
  const sendable = attached.filter((item) => offered.has(item.documentTypeId));

  const stepId = step?.id ?? 'athlete';
  useEffect(() => {
    stepRef.current = stepId;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    heading.current?.focus();
  }, [stepId]);

  const submit = useMutation({
    // Called directly, not through the generated mutation, because that one throws only the parsed
    // body: a 413 from the web server has no `{ error }` shape, and its status is what matters.
    mutationFn: async (options: Parameters<typeof postApiPublicEnrollments>[0]) => {
      const result = await postApiPublicEnrollments(options);
      if (result.data !== undefined) return result.data;
      throw new SubmitFailure(
        result.response?.status ?? 0,
        'error' in result ? result.error : undefined,
      );
    },
    onSuccess: (data) => {
      setProtocol(data.protocol);
      // Nothing about the family stays in memory once the protocol is on screen.
      form.reset(defaultValues);
      setAttached([]);
      setHoneypot('');
    },
    onError: (error) => {
      if (error instanceof SubmitFailure) {
        const large = error.status === 413;
        setTooLarge(large);
        setSendError(
          large ? TOO_LARGE_ERROR : messageForError(error.body, SHOWN_CODES, SEND_ERROR),
        );
        return;
      }
      setTooLarge(false);
      setSendError(messageForError(error, SHOWN_CODES, SEND_ERROR));
    },
  });

  if (protocol !== null) {
    // The form was already emptied on success, so a sibling starts from step 1 with nothing typed.
    return (
      <Success
        protocol={protocol}
        onAnother={() => {
          setProtocol(null);
          setStepIndex(0);
          setSendError(null);
          setTooLarge(false);
        }}
      />
    );
  }
  if (!step) return null;

  const isReview = step.id === 'review';

  function goToDocuments() {
    setSendError(null);
    setTooLarge(false);
    setStepIndex(STEPS.findIndex((item) => item.id === 'documents'));
  }

  async function advance() {
    setSendError(null);
    setTooLarge(false);
    if (step && step.fields.length > 0) {
      const valid = await form.trigger([...step.fields], { shouldFocus: true });
      if (!valid) return;
    }
    setStepIndex((index) => Math.min(index + 1, STEPS.length - 1));
  }

  function showFirstInvalidStep(errors: FieldErrors<FormValues>) {
    const index = STEPS.findIndex((candidate) => candidate.fields.some((field) => field in errors));
    if (index >= 0) setStepIndex(index);
  }

  const send = form.handleSubmit((data) => {
    setSendError(null);
    setTooLarge(false);
    submit.mutate({
      body: {
        snapshot: data,
        website: honeypot,
        documents: sendable.map((item) => item.file),
        documentTypeIds: sendable.map((item) => item.documentTypeId),
      },
    });
  }, showFirstInvalidStep);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void (isReview ? send() : advance());
  }

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">
            {`Etapa ${stepIndex + 1} de ${STEPS.length}`}
          </p>
          <progress
            aria-label="Progresso da inscrição"
            value={stepIndex + 1}
            max={STEPS.length}
            className="h-2 w-full appearance-none overflow-hidden rounded-full [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
          />
        </div>
        <Card className="flex flex-col gap-4">
          <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">
            {step.title}
          </h2>
          {stepContent(step.id, {
            options,
            isMinor,
            values: form.getValues(),
            attached: sendable,
            setAttached,
            goTo: (target) => setStepIndex(STEPS.findIndex((item) => item.id === target)),
            documentTypes,
          })}
        </Card>
        {/* The honeypot: people never see it, so anything typed here is a robot. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            Não preencha este campo
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(event) => setHoneypot(event.target.value)}
            />
          </label>
        </div>
        {sendError && isReview && (
          <div className="flex flex-col items-start gap-2">
            <p role="alert" className="text-sm font-medium text-danger">
              {sendError}
            </p>
            {tooLarge && (
              <Button type="button" variant="secondary" onClick={goToDocuments}>
                Ir para Documentos
              </Button>
            )}
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          {stepIndex > 0 ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStepIndex((index) => Math.max(index - 1, 0))}
            >
              Voltar
            </Button>
          ) : (
            <span />
          )}
          {isReview ? (
            <Button type="submit" disabled={submit.isPending}>
              {submit.isPending ? 'Enviando…' : 'Enviar inscrição'}
            </Button>
          ) : (
            <Button type="submit">Avançar</Button>
          )}
        </div>
      </form>
    </FormProvider>
  );
}

export function EnrollmentFormPage() {
  const options = useQuery(getApiPublicEnrollmentOptionsOptions());
  useEffect(() => {
    document.title = 'Inscrição | Escolinha JP';
  }, []);

  return (
    <EnrollmentLayout>
      {options.isPending && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {options.isError && (
        <Card className="flex flex-col items-start gap-3">
          <p>Não foi possível carregar o formulário. Verifique a conexão e tente novamente.</p>
          <Button type="button" onClick={() => void options.refetch()}>
            Tentar novamente
          </Button>
        </Card>
      )}
      {options.data && <EnrollmentWizard options={options.data} />}
    </EnrollmentLayout>
  );
}
