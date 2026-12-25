// Minimal ZIP reader for EPUB files. No dependencies: entries are inflated
// with the browser's DecompressionStream ("deflate-raw", Safari 16.4+).

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;

export async function openZip(buffer) {
  const view = new DataView(buffer);
  let eocd = -1;
  const lowest = Math.max(0, buffer.byteLength - 65557);
  for (let index = buffer.byteLength - 22; index >= lowest; index -= 1) {
    if (view.getUint32(index, true) === EOCD) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error("El archivo no es un EPUB válido.");

  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const names = new TextDecoder();
  const entries = new Map();
  for (let entry = 0; entry < count && offset + 46 <= buffer.byteLength; entry += 1) {
    if (view.getUint32(offset, true) !== CENTRAL) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = names.decode(new Uint8Array(buffer, offset + 46, nameLength));
    entries.set(name, { method, compressedSize, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }

  // Count actual output bytes. Optional art must not exhaust the text budget.
  const remaining = { text: 32 * 1024 * 1024, image: 32 * 1024 * 1024 };
  const read = async (name, kind = "text") => {
    if (kind === "image" && remaining.image <= 0) return null;
    const entry = entries.get(name);
    if (!entry) return null;
    const local = entry.localOffset;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = new Uint8Array(buffer, start, entry.compressedSize);
    let available = Math.min(remaining[kind], 8 * 1024 * 1024);
    const charge = (size) => {
      available -= size;
      if (available < 0) throw new Error("El texto del EPUB es demasiado grande.");
      remaining[kind] -= size;
    };
    if (entry.method === 0) {
      charge(data.length);
      return data;
    }
    if (entry.method !== 8) throw new Error("El EPUB usa una compresión no compatible.");
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const bounded = stream.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        charge(chunk.byteLength);
        controller.enqueue(chunk);
      }
    }));
    try {
      return new Uint8Array(await new Response(bounded).arrayBuffer());
    } catch {
      // Response.arrayBuffer() can mask the stream error as "Failed to fetch".
      if (available < 0) throw new Error("El texto del EPUB es demasiado grande.");
      throw new Error("No se ha podido descomprimir el EPUB.");
    }
  };

  const readText = async (name) => {
    const bytes = await read(name);
    return bytes ? new TextDecoder().decode(bytes) : null;
  };

  return { names: [...entries.keys()], has: (name) => entries.has(name), read, readText };
}
