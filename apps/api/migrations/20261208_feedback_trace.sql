-- 回答反馈 + trace_id：把点踩原因关联到具体一轮问答
-- 幂等：可重复执行；01-schema.sql 已同步结构，供全新环境使用

ALTER TABLE kh_ai_message ADD COLUMN IF NOT EXISTS trace_id VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_kh_ai_message_trace_id
    ON kh_ai_message(trace_id);

CREATE TABLE IF NOT EXISTS kh_ai_feedback (
    id BIGINT PRIMARY KEY,
    message_id BIGINT NOT NULL REFERENCES kh_ai_message(id) ON DELETE CASCADE,
    session_id BIGINT NOT NULL REFERENCES kh_ai_session(id) ON DELETE CASCADE,
    trace_id VARCHAR(64),
    user_id BIGINT NOT NULL,
    rating SMALLINT NOT NULL,
    reason VARCHAR(200),
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_kh_ai_feedback_session
    ON kh_ai_feedback(session_id, created_at);
