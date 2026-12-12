export const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again or contact an admin.';

const INTERNAL_ERROR_TYPES = new Set(['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError']);

/**
 * True when an error came from the database driver, Node, or a programming bug,
 * rather than from a message the app wrote on purpose (`throw new Error('...')`).
 */
export function isInternalError(err) {
	if (!(err instanceof Error)) return true;
	if (INTERNAL_ERROR_TYPES.has(err.name)) return true;
	// mysql2 and Node system errors carry one or more of these fields.
	return Boolean(err.code || err.errno || err.sqlState || err.sqlMessage);
}

/**
 * The message to show a user for an error caught in a form action.
 * App-written messages pass through; internal ones are logged and replaced
 * with a generic message so database and code details never reach the client.
 */
export function userErrorMessage(err) {
	if (!isInternalError(err)) return err.message;
	console.error(err);
	return GENERIC_ERROR_MESSAGE;
}
