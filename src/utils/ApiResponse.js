/**
 * Builds a consistent JSON API response payload.
 */
export class ApiResponse {
  /**
   * @param {string} message
   * @param {unknown} [data]
   * @param {boolean} [success=true]
   */
  static success(message, data = undefined) {
    const payload = {
      success: true,
      message,
    };

    if (data !== undefined) {
      payload.data = data;
    }

    return payload;
  }

  /**
   * @param {string} message
   * @param {unknown[]} [errors]
   */
  static error(message, errors = undefined) {
    const payload = {
      success: false,
      message,
    };

    if (errors && errors.length > 0) {
      payload.errors = errors;
    }

    return payload;
  }
}
