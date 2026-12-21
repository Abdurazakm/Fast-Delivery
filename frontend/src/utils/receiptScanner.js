// One serialized worker per page: no repeated initialization or parallel WASM heaps.
export function createReceiptScanner({
  createWorker,
  prepareImage,
  prepareOriginal = async (file) => file,
  prepareRegion = prepareReceiptRegion,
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
    { signal, onProgress = () => {}, original = false, referenceRegion } = {},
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
          original ? prepareOriginal(file) : prepareImage(file),
        ]);
        worker = prepared[0];
        const image = prepared[1];
        const recognitionImage = referenceRegion
          ? await prepareRegion(image, referenceRegion)
          : image;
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
          worker.recognize(recognitionImage, {}, { text: true, blocks: true }),
          aborted,
        ]);
        signal?.throwIfAborted();
        onProgress(100);
        return {
          text: result?.data?.text || "",
          confidence: Number.isFinite(result?.data?.confidence)
            ? result.data.confidence
            : null,
          lines: (result?.data?.blocks || []).flatMap((block) =>
            (block.paragraphs || []).flatMap((paragraph) =>
              (paragraph.lines || []).map((line) => ({
                bbox: line.bbox,
                words: (line.words || []).map(({ text, confidence, bbox }) => ({
                  text, confidence, bbox,
                })),
              })),
            ),
          ),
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

// Re-read a low-confidence transaction line with stronger contrast. Coordinates refer
// to the prepared OCR image; the uploaded original File is never modified.
export async function prepareReceiptRegion(file, region) {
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
    const imageWidth = source.naturalWidth || source.width;
    const imageHeight = source.naturalHeight || source.height;
    if (![region.x0, region.y0, region.x1, region.y1].every(Number.isFinite))
      throw new Error("Invalid reference region");
    const padding = 8;
    const left = Math.max(0, Math.floor(region.x0 - padding));
    const top = Math.max(0, Math.floor(region.y0 - padding));
    const width = Math.min(imageWidth, Math.ceil(region.x1 + padding)) - left;
    const height = Math.min(imageHeight, Math.ceil(region.y1 + padding)) - top;
    if (width <= 0 || height <= 0) throw new Error("Empty reference region");
    const scale = Math.min(1, 1600 / width, 1600 / height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare reference region");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(source, left, top, width, height, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const luminance = 0.299 * pixels.data[index] +
        0.587 * pixels.data[index + 1] + 0.114 * pixels.data[index + 2];
      const value = luminance < 180 ? 0 : 255;
      pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = value;
    }
    context.putImageData(pixels, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error("Could not prepare reference region")),
      "image/png",
    ));
  } finally {
    source?.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

// The original File is never changed; only OCR receives the smaller PNG copy.
export async function prepareReceiptImage(file, maxEdge = 1600) {
  let objectUrl;
  try {
    // Draw from an <img>, and do not call decode() or createImageBitmap(): those
    // unpack every pixel first (about 190 MB for a 48 MP photo), which can crash
    // phones with little memory. Drawing lets the browser decode JPEGs smaller.
    objectUrl = URL.createObjectURL(file);
    const source = new Image();
    await new Promise((resolve, reject) => {
      source.onload = resolve;
      source.onerror = () => reject(new Error("Could not open this image."));
      source.src = objectUrl;
    });
    const width = source.naturalWidth;
    const height = source.naturalHeight;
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
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
