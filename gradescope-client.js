'use strict';

(function (root) {
const pending = new Map();
document.addEventListener('gsa:gradescope:response', event => {
  const response = JSON.parse(event.detail);
  const request = pending.get(response.id);
  if (!request) return;
  pending.delete(response.id);
  if (response.error) request.reject(new Error(response.error));
  else request.resolve(response.result);
});

function request(method, args) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    pending.set(id, { resolve, reject });
    const unhandled = document.dispatchEvent(new CustomEvent('gsa:gradescope:request', {
      cancelable: true, detail: JSON.stringify({ id, method, args }),
    }));
    if (unhandled) {
      pending.delete(id);
      reject(new Error('Gradescope bridge is unavailable. Reload this page after updating GS Assist.'));
    }
  });
}

root.gsaGradescope = Object.freeze({
  readSnapshot: options => request('readSnapshot', options),
  applyGrade: args => request('applyGrade', args),
});
})(globalThis);
