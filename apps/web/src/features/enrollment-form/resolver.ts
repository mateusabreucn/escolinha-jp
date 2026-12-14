import { enrollmentFormSchema, type EnrollmentForm } from '@escolinha/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { Resolver } from 'react-hook-form';
import { translateErrors } from './error-messages';
import type { FormValues, StepId } from './form-values';

const zod = zodResolver(enrollmentFormSchema);

/** Only these steps ask for the data consent; on every other step it is not the user's turn yet. */
const CONSENT_STEPS: readonly StepId[] = ['consents', 'review'];

/**
 * Validates the whole form with the shared `enrollmentFormSchema`, the one the API uses, and says
 * the errors in pt-BR. Each step then reads only the errors of its own fields (`trigger`), so the
 * schema is never copied or split. Cross-field rules, such as "a minor needs a guardian", only run
 * once every other field is valid; the data consent is the one field that is still empty then, so
 * until the consent step it is filled in for validation (the stored value is untouched).
 */
export function enrollmentResolver(
  currentStep: () => StepId,
): Resolver<FormValues, unknown, EnrollmentForm> {
  return async (values, context, options) => {
    const consentTurn = CONSENT_STEPS.includes(currentStep());
    const checked = consentTurn ? values : { ...values, agreementAccepted: true as const };
    const result = await zod(checked, context, options);
    if (Object.keys(result.errors).length === 0) return result;
    return { values: {}, errors: translateErrors(result.errors, values) };
  };
}
