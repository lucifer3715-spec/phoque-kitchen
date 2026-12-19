import { base64ToBytes, bytesToBase64 } from "../server/auth.js";

const encoder = new TextEncoder();

export function randomUUID() {
  return crypto.randomUUID();
}

// Shared store and vision code only hash one UTF-8 string or one image per call.
export function createHash(algorithm) {
  if (algorithm !== "sha256") throw new Error("不支持的摘要算法");
  return {
    update(input) {
      const bytes = typeof input === "string" ? encoder.encode(input) : input;
      return {
        digest(format) {
          if (format !== "hex") throw new Error("不支持的摘要格式");
          const hash = window.KitchenNative.sha256(bytesToBase64(bytes));
          if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("无法核对数据摘要");
          return hash;
        }
      };
    }
  };
}

// Imported by the packaged vision module only. Keep Node globals out of the UI.
export class Buffer extends Uint8Array {
  static from(data, format) {
    if (format !== "base64") throw new Error("不支持的图片编码");
    return new Buffer(base64ToBytes(data).buffer);
  }

  static concat(chunks) {
    const result = new Buffer(chunks.reduce((n, chunk) => n + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }

  toString(format, start, end) {
    const bytes = this.subarray(start, end);
    if (format === "hex") return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    if (format === "ascii") return String.fromCharCode(...bytes);
    if (format === "utf8") return new TextDecoder().decode(bytes);
    throw new Error("不支持的编码");
  }
}

const pending = new Map();

// The native side limits reply size and refuses redirects. The shared vision
// module owns request timeouts and handles provider-specific response errors.
export function fetchVision(url, { method, headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const cancel = () => {
      pending.delete(id);
      reject(new DOMException("已取消识别", "AbortError"));
    };
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });
    pending.set(id, (status, text) => {
      signal.removeEventListener("abort", cancel);
      if (!status) return reject(new Error("无法连接图片识别服务"));
      const ok = status >= 200 && status < 300;
      // A plain array also works with for-await on older Android WebViews.
      resolve({ ok, status, body: ok ? [encoder.encode(text)] : null });
    });
    window.onVisionResponse = onVisionResponse;
    try {
      window.KitchenNative.requestVision(url, JSON.stringify({ method, headers, body }), id);
    } catch {
      onVisionResponse(id, 0);
    }
  });
}

function onVisionResponse(id, status, text) {
  const reply = pending.get(id);
  pending.delete(id);
  reply?.(status, text);
}
