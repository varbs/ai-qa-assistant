// An error that carries an HTTP status and a message that is safe to show users.
export class AppError extends Error {
  constructor(statusCode, publicMessage, details) {
    super(publicMessage);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.publicMessage = publicMessage;
    this.details = details; // for our server logs only, never sent to the browser
  }
}