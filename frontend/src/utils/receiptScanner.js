// One serialized worker per page: no repeated initialization or parallel WASM heaps.
export function createReceiptScanner({
  createWorker,
  prepareImage,
  idleMs = 120000,
}) {
  let workerPromise;
  let queue = Promise.resolve();
  let pending = 0;
  let idleTimer;
  let reportProgress;

  function retire() {
    clearTimeout(idleTimer);
    const previous = workerPromise;
    workerPromise = undefined;
    return previous?.then((worker) => worker.terminate()).catch(() => {});
  }

  function scheduleRelease() {
    clearTimeout(idleTimer);
    if (!pending && workerPromise) idleTimer = setTimeout(retire, idleMs);
  }

  function ensureWorker() {
    clearTimeout(idleTimer);
    if (!workerPromise) {
      workerPromise = createWorker((event) => {
        if (event.status === "recognizing text") {
          reportProgress?.(Math.round(event.progress * 100));
        }
      }).catch((error) => {
        workerPromise = undefined;
        throw error;
      });
    }
    return workerPromise;
  }

  async function warmup() {
    await ensureWorker();
    scheduleRelease();
  }

  function scan(
    file,
    { signal, onProgress = () => {}, original = false } = {},
  ) {
    pending += 1;
    clearTimeout(idleTimer);
    const requestedAt = performance.now();
    const job = queue.then(async () => {
      signal?.throwIfAborted();
      reportProgress = onProgress;
      onProgress(0);
      const startedAt = performance.now();
      let worker;
      let abortHandler;
      try {
        // Decode/resize and engine initialization can run concurrently.
        const prepared = await Promise.all([
          ensureWorker(),
          original ? Promise.resolve(file) : prepareImage(file),
        ]);
        worker = prepared[0];
        const image = prepared[1];
        signal?.throwIfAborted();
        const readyAt = performance.now();
        const aborted = new Promise((_, reject) => {
          abortHandler = () =>
            reject(
              signal.reason || new DOMException("Scan cancelled", "AbortError"),
            );
          signal?.addEventListener("abort", abortHandler, { once: true });
        });
        const result = await Promise.race([
          worker.recognize(image, {}, { text: true }),
          aborted,
        ]);
        signal?.throwIfAborted();
        onProgress(100);
        return {
          text: result?.data?.text || "",
          confidence: Number.isFinite(result?.data?.confidence)
            ? result.data.confidence
            : null,
          resized: image !== file,
          timings: {
            queueMs: Math.round(startedAt - requestedAt),
            preparationMs: Math.round(readyAt - startedAt),
            recognitionMs: Math.round(performance.now() - readyAt),
            totalMs: Math.round(performance.now() - requestedAt),
          },
        };
      } catch (error) {
        // Aborted recognition must release the busy worker so the next receipt
        // does not wait for an obsolete scan. Ordinary successful scans reuse it.
        if (worker) await retire();
        throw error;
      } finally {
        if (abortHandler) signal?.removeEventListener("abort", abortHandler);
        reportProgress = undefined;
      }
    });
    const settled = job.finally(() => {
      pending -= 1;
      scheduleRelease();
    });
    queue = settled.catch(() => {});
    return settled;
  }

  return { warmup, scan, dispose: () => queue.then(retire) };
}

// The original File is never changed; only OCR receives the smaller PNG copy.
export async function prepareReceiptImage(file, maxEdge = 1600) {
  let source;
  let objectUrl;
  try {
    if (typeof createImageBitmap === "function") {
      source = await createImageBitmap(file);
    } else {
      objectUrl = URL.createObjectURL(file);
      source = new Image();
      source.src = objectUrl;
      await source.decode();
    }
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    if (scale === 1) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) =>
      canvas.toBlob((blob) => resolve(blob || file), "image/png"),
    );
  } finally {
    source?.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
