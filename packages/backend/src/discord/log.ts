let logger: (message: string) => void = () => {};

/** Route Discord connection diagnostics to the Caido log. */
export function setDiscordLog(next: (message: string) => void) {
  logger = next;
}

export function log(message: string) {
  logger(message);
}
