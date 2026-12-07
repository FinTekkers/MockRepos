/** A client error with the HTTP status the API answers with (400 or 404). */
export class TaxLotError extends Error {
  constructor(
    readonly status: 400 | 404,
    message: string
  ) {
    super(message);
    this.name = "TaxLotError";
  }
}
