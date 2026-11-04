import { BadRequestException, ValidationError } from '@nestjs/common';
import { I18nContext } from 'nestjs-i18n';

// class-validator keeps the numeric/array threshold a constraint needs (e.g.
// the 50 in "must be shorter than or equal to 50 characters") only baked
// into its rendered English message, not as structured data on
// ValidationError — so the first translation argument is recovered from
// that default message rather than from class-validator's API.
function firstArgFromDefaultMessage(
  defaultMessage: string | undefined,
): string {
  if (!defaultMessage) return '';
  const listMatch = defaultMessage.match(/values?:\s*(.+)$/i);
  if (listMatch) return listMatch[1].trim();
  const numberMatch = defaultMessage.match(/-?\d+(\.\d+)?/);
  return numberMatch ? numberMatch[0] : '';
}

function translateConstraint(
  property: string,
  constraintKey: string,
  defaultMessage: string,
): string {
  const i18n = I18nContext.current();
  if (!i18n) return defaultMessage;
  const translated = i18n.t(`validation.${constraintKey}`, {
    defaultValue: '',
  }) as unknown as string;
  if (!translated) return defaultMessage;
  return translated
    .replace(/\{property\}/g, property)
    .replace(/\{0\}/g, firstArgFromDefaultMessage(defaultMessage));
}

function flattenErrors(errors: ValidationError[], parentPath = ''): string[] {
  const messages: string[] = [];
  for (const error of errors) {
    const path = parentPath
      ? `${parentPath}.${error.property}`
      : error.property;
    if (error.constraints) {
      for (const [constraintKey, defaultMessage] of Object.entries(
        error.constraints,
      )) {
        messages.push(translateConstraint(path, constraintKey, defaultMessage));
      }
    }
    if (error.children?.length) {
      messages.push(...flattenErrors(error.children, path));
    }
  }
  return messages;
}

// Global ValidationPipe exceptionFactory: translates each class-validator
// constraint via its constraint name (e.g. "isEmail"), not its rendered
// English message, so it works for every DTO without touching decorators.
export function i18nValidationExceptionFactory(
  errors: ValidationError[],
): BadRequestException {
  return new BadRequestException(flattenErrors(errors));
}
