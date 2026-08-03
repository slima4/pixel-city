export class ContentLoadError extends Error {
  readonly source: string;

  constructor(message: string, source: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ContentLoadError';
    this.source = source;
  }
}

export class ContentValidationError extends Error {
  readonly source: string;
  readonly issues: readonly string[];

  constructor(source: string, issues: readonly string[]) {
    super(`Invalid city content at ${source}: ${issues.join('; ')}`);
    this.name = 'ContentValidationError';
    this.source = source;
    this.issues = issues;
  }
}
