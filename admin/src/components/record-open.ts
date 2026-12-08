let suppressRecordOpenUntil = 0;

/** The actions menu is portaled, so its click can land on the row after it closes. */
export function suppressRecordOpen() {
  suppressRecordOpenUntil = Date.now() + 400;
}

export function recordOpenSuppressed() {
  return Date.now() < suppressRecordOpenUntil;
}
