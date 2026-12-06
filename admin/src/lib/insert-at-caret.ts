/** Insert text at the caret of an input or textarea. */
export function insertAtCaret(
  element: HTMLTextAreaElement | HTMLInputElement,
  token: string,
  current: string,
  onChange: (next: string) => void,
) {
  const start = element.selectionStart ?? current.length;
  const end = element.selectionEnd ?? current.length;
  const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
  onChange(next);
  requestAnimationFrame(() => {
    const pos = start + token.length;
    element.focus();
    element.setSelectionRange(pos, pos);
  });
}

export function insertVariableAtInput(
  element: HTMLInputElement | null,
  token: string,
  current: string,
  onChange: (next: string) => void,
) {
  if (!element) {
    onChange(`${current}${token}`);
    return;
  }
  insertAtCaret(element, token, current, onChange);
}
