-- 阶段 A 批次 3：观测页所需的运行数据表
-- 幂等：可重复执行；01-schema.sql 已同步结构，供全新环境使用

ALTER TABLE kh_ai_message ADD COLUMN IF NOT EXISTS meta JSONB;
ALTER TABLE kh_ai_message ALTER COLUMN trace_id TYPE VARCHAR(64);

CREATE TABLE IF NOT EXISTS kh_pipeline_task (
    id BIGINT PRIMARY KEY,
    document_id BIGINT,
    stage VARCHAR(16) NOT NULL,
    status VARCHAR(16) NOT NULL,
    detail VARCHAR(200),
    error TEXT,
    latency_ms INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_kh_pipeline_task_created
    ON kh_pipeline_task(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kh_pipeline_task_document
    ON kh_pipeline_task(document_id);

CREATE TABLE IF NOT EXISTS kh_chat_trace_span (
    id BIGINT PRIMARY KEY,
    trace_id VARCHAR(32) NOT NULL,
    session_id BIGINT,
    name VARCHAR(32) NOT NULL,
    latency_ms INT NOT NULL DEFAULT 0,
    ok BOOLEAN NOT NULL DEFAULT true,
    detail VARCHAR(200),
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_kh_chat_trace_span_trace
    ON kh_chat_trace_span(trace_id);
CREATE INDEX IF NOT EXISTS idx_kh_chat_trace_span_created
    ON kh_chat_trace_span(created_at DESC);

CREATE TABLE IF NOT EXISTS kh_ai_call_log (
    id BIGINT PRIMARY KEY,
    session_id BIGINT,
    trace_id VARCHAR(32),
    scene VARCHAR(24) NOT NULL,
    model VARCHAR(64) NOT NULL DEFAULT '',
    prompt_tokens INT NOT NULL DEFAULT 0,
    llm_calls INT NOT NULL DEFAULT 0,
    prompt_tokens_peak INT NOT NULL DEFAULT 0,
    completion_tokens INT NOT NULL DEFAULT 0,
    latency_ms INT NOT NULL DEFAULT 0,
    ok BOOLEAN NOT NULL DEFAULT true,
    error TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_kh_ai_call_log_session
    ON kh_ai_call_log(session_id);
CREATE INDEX IF NOT EXISTS idx_kh_ai_call_log_trace
    ON kh_ai_call_log(trace_id);
CREATE INDEX IF NOT EXISTS idx_kh_ai_call_log_scene
    ON kh_ai_call_log(scene);
CREATE INDEX IF NOT EXISTS idx_kh_ai_call_log_created
    ON kh_ai_call_log(created_at DESC);
