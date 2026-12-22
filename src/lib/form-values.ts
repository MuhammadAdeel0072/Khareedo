/**
 * Current value of a form field, by id.
 *
 * The sign-in, account and search inputs are uncontrolled and read on submit.
 * React state would miss whatever was typed or autofilled before the page
 * became interactive, and the form would then submit empty values.
 */
export function fieldValue(form: HTMLFormElement, id: string): string {
  const field = form.elements.namedItem(id);
  return field instanceof HTMLInputElement ? field.value : "";
}
