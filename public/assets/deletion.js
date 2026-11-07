/** A response only confirms deletion when both the status and target agree.
 * A missing object is not proof that an already-sent publication cannot finish.
 * Never discard the owner's token on an uncertain or merely absent result.
 */
export function deletionResult(status, body, id) {
  if (status === 200 && typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) && body?.deleted === true && body?.id === id) {
    return { deleted: true, message: 'Deleted. The shared copy was removed. Copies already loaded in a browser or saved elsewhere are not erased. Never replay the original publish request. An already-sent publication could still finish later; keep the receipt if publication was interrupted.' };
  }
  if (status === 404 && body?.error === 'not_found') {
    return { deleted: false, message: 'Not found now. Keep the token and private receipt if publication may still be in flight; a delayed request can finish later. This is not a permanent cancellation. Check again before discarding them.' };
  }
  if (status === 401 && body?.error === 'unauthorized') {
    return { deleted: false, message: 'The site did not accept this delete token. Nothing was confirmed deleted. Keep the original receipt and contact the site operator.' };
  }
  return { deleted: false, message: 'Deletion could not be confirmed. Keep the token and private receipt. Check availability or deliberately retry deletion; this page never republishes a snapshot.' };
}
