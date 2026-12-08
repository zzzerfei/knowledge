import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";

type TraceStore = { traceId: string };

/**
 * 请求级 trace 上下文。
 *
 * <p>一次问答内部要经过多次异步调用（意图 → 检索 → rerank → 生成），
 * 逐层传 traceId 会把观测参数塞进每个函数签名，因此改用 AsyncLocalStorage：
 * 入口 set 一次，后面的埋点直接读。</p>
 */
const storage = new AsyncLocalStorage<TraceStore>();

/** 32 位十六进制，与 OTel / Langfuse 的 trace id 形态一致，便于以后对接。 */
export function newTraceId(): string {
  return randomBytes(16).toString("hex");
}

/** 在当前异步上下文写入 traceId，后续 await 链都能读到。 */
export function enterTrace(traceId: string): void {
  storage.enterWith({ traceId });
}

export function currentTraceId(): string | undefined {
  return storage.getStore()?.traceId;
}
