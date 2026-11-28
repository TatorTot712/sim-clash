'use strict';
// The game server's request bodies (server.js readBody): what a POST may carry, and the 400
// for one that is not that. A page, a launch-monitor bridge or curl may send a body cut off
// mid-way, or JSON that is not an object; that is the sender's mistake, answered 400 with
// what was wrong, never an internal error.

class BadRequest extends Error {
  constructor(message) {
    super(message);
    this.name = 'BadRequest';
    this.status = 400;
  }
}

/**
 * @param {string} text the body as sent
 * @returns {object} the body: a JSON object, or {} for no body (empty, white space, or null)
 * @throws {BadRequest} not JSON, or JSON that is not an object (a number, a string, an array, true)
 */
function parseJsonBody(text) {
  const s = typeof text === 'string' ? text : String(text == null ? '' : text);
  if (!s.trim()) return {};
  let v;
  try { v = JSON.parse(s); } catch (_) {
    throw new BadRequest('The request body is not valid JSON (was it cut off?)');
  }
  if (v === null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw new BadRequest('The request body must be a JSON object');
  return v;
}

module.exports = { parseJsonBody, BadRequest };
