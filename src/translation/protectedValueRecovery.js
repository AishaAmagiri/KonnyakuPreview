'use strict';

const { KonnyakuError } = require('../errors/errorHandling');
const { ProtectedValueIntegrityError } = require('../markdown/protectedText');

async function translateBatchWithProtectedValueRecovery(
  batch,
  translateAttempt,
  options = {}
) {
  if (!Array.isArray(batch) || batch.length === 0) {
    throw new TypeError('A non-empty translation batch is required.');
  }
  if (typeof translateAttempt !== 'function') {
    throw new TypeError('A translation batch attempt function is required.');
  }

  if (options.enabled !== true) {
    return translateAttempt(batch);
  }

  const diagnostics = [];
  const checkAborted = typeof options.checkAborted === 'function'
    ? options.checkAborted
    : () => {};
  const onDiagnostic = typeof options.onDiagnostic === 'function'
    ? options.onDiagnostic
    : undefined;

  const emit = (reason, action, items, splitDepth, retryAttempt = 0) => {
    const event = Object.freeze({
      reason,
      action,
      batchItemCount: items.length,
      splitDepth,
      retryAttempt
    });
    diagnostics.push(event);
    if (onDiagnostic) {
      onDiagnostic(event);
    }
  };

  const recover = async (items, splitDepth) => {
    checkAborted();

    try {
      return await translateAttempt(items);
    } catch (error) {
      if (!(error instanceof ProtectedValueIntegrityError)) {
        throw error;
      }

      checkAborted();

      if (items.length > 1) {
        emit(error.code, 'split', items, splitDepth);
        const midpoint = Math.ceil(items.length / 2);
        const left = await recover(items.slice(0, midpoint), splitDepth + 1);
        checkAborted();
        const right = await recover(items.slice(midpoint), splitDepth + 1);
        return left.concat(right);
      }

      emit(error.code, 'retry', items, splitDepth, 1);
      checkAborted();

      try {
        return await translateAttempt(items);
      } catch (retryError) {
        if (!(retryError instanceof ProtectedValueIntegrityError)) {
          throw retryError;
        }

        checkAborted();
        emit(retryError.code, 'exhausted', items, splitDepth, 1);
        checkAborted();
        throw new KonnyakuError('translation-response-invalid', {
          reason: retryError.code,
          recovery: diagnostics
        });
      }
    }
  };

  return recover(batch, 0);
}

module.exports = {
  translateBatchWithProtectedValueRecovery
};
