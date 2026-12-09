-- 表结构（不含业务数据）；新环境 migration 基线也执行这一份

-- 文档元数据表
CREATE TABLE IF NOT EXISTS kh_document (
    id BIGINT PRIMARY KEY,
    title VARCHAR NOT NULL,
    content_id VARCHAR NOT NULL UNIQUE,
    summary VARCHAR,
    category_id BIGINT,
    team_id BIGINT,
    author_id BIGINT,
    cover_image VARCHAR,
    tags VARCHAR,
    status SMALLINT NOT NULL DEFAULT 0,
    remark VARCHAR,
    view_count INT NOT NULL DEFAULT 0,
    like_count INT NOT NULL DEFAULT 0,
    comment_count INT NOT NULL DEFAULT 0,
    favourite_count INT NOT NULL DEFAULT 0,
    word_count INT NOT NULL DEFAULT 0,
    publish_time TIMESTAMP,
    is_public BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    create_by BIGINT,
    update_by BIGINT,
    deleted BOOLEAN NOT NULL DEFAULT false
);

-- 文档发布审核记录
-- 一次「提交审核」一行；approve/reject 后 review_result 非空，不再出现在待办列表
CREATE TABLE IF NOT EXISTS kh_document_review (
    id BIGINT PRIMARY KEY,                          -- 审核记录 ID（雪花）
    document_id BIGINT NOT NULL,                    -- 被审文档 ID → kh_document.id
    reviewer_id BIGINT,                             -- 审核人 ID；待审时为 NULL
    reviewer_name VARCHAR,                          -- 审核人姓名
    review_result SMALLINT,                         -- NULL=待审 1=通过 2=驳回
    review_comment VARCHAR,                         -- 审核意见（驳回必填）
    before_status SMALLINT NOT NULL,                -- 提审前文档 status（0 草稿 / 1 已发布）
    reviewed_at TIMESTAMP,                          -- 审核完成时间
    created_at TIMESTAMP NOT NULL DEFAULT NOW()     -- 提交审核时间
);

-- 按文档查审核历史
CREATE INDEX IF NOT EXISTS idx_kh_document_review_document_id ON kh_document_review(document_id);

-- 待办列表：仅 review_result IS NULL 的行
CREATE INDEX IF NOT EXISTS idx_kh_document_review_pending ON kh_document_review(review_result) WHERE review_result IS NULL;

-- ==================== 用户与角色 ====================

CREATE TABLE IF NOT EXISTS kh_user (
    id BIGINT PRIMARY KEY,                          -- 用户 ID（雪花）
    username VARCHAR(50) NOT NULL,                  -- 登录用户名
    password VARCHAR(255) NOT NULL,                 -- 密码（bcrypt 哈希）
    email VARCHAR(100),                             -- 邮箱（可选）
    real_name VARCHAR(50),                          -- 真实姓名 / 显示名
    avatar VARCHAR(500),                            -- 头像 URL
    email_verified SMALLINT NOT NULL DEFAULT 1,     -- 0 未验证 1 已验证
    status SMALLINT NOT NULL DEFAULT 1,             -- 0 禁用 1 启用
    last_login_at TIMESTAMP,                        -- 最后登录时间
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),    -- 创建时间
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),    -- 更新时间
    deleted BOOLEAN NOT NULL DEFAULT false          -- 软删除标记
);

-- 未删除用户名唯一
CREATE UNIQUE INDEX IF NOT EXISTS uk_kh_user_username ON kh_user(username) WHERE deleted = false;

CREATE TABLE IF NOT EXISTS kh_role (
    id BIGINT PRIMARY KEY,                          -- 角色 ID（雪花）
    role_name VARCHAR(50) NOT NULL,                 -- 角色名称（展示用）
    role_code VARCHAR(50) NOT NULL UNIQUE,          -- 角色编码，如 ROLE_ADMIN / ROLE_REVIEWER / ROLE_USER
    description VARCHAR(200),                     -- 角色描述
    status SMALLINT NOT NULL DEFAULT 1              -- 0 禁用 1 启用
);

CREATE TABLE IF NOT EXISTS kh_user_role (
    id BIGINT PRIMARY KEY,                          -- 关联 ID（雪花）
    user_id BIGINT NOT NULL REFERENCES kh_user(id), -- 用户 ID
    role_id BIGINT NOT NULL REFERENCES kh_role(id), -- 角色 ID
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),    -- 分配时间
    UNIQUE (user_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_kh_user_role_user_id ON kh_user_role(user_id);

-- ==================== 权限 RBAC ====================

CREATE TABLE IF NOT EXISTS kh_permission (
    id BIGINT PRIMARY KEY,                          -- 权限 ID（雪花）
    parent_id BIGINT NOT NULL DEFAULT 0,            -- 父权限 ID，0 为根
    permission_name VARCHAR(50) NOT NULL,           -- 权限名称
    permission_code VARCHAR(100) NOT NULL UNIQUE,   -- 权限编码（运行时校验）
    permission_type SMALLINT NOT NULL,              -- 1 菜单 2 按钮 3 接口
    menu_url VARCHAR(200),                          -- 菜单路径
    api_url VARCHAR(500),                           -- 接口 URL 模式
    method VARCHAR(10),                             -- HTTP 方法
    icon VARCHAR(50),                               -- 图标
    sort INT NOT NULL DEFAULT 0,
    status SMALLINT NOT NULL DEFAULT 1,             -- 0 禁用 1 启用
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS kh_role_permission (
    id BIGINT PRIMARY KEY,
    role_id BIGINT NOT NULL REFERENCES kh_role(id),
    permission_id BIGINT NOT NULL REFERENCES kh_permission(id),
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS kh_user_permission (
    id BIGINT PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES kh_user(id),
    permission_id BIGINT NOT NULL REFERENCES kh_permission(id),
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, permission_id)
);

-- ==================== 团队 ====================

CREATE TABLE IF NOT EXISTS kh_team (
    id BIGINT PRIMARY KEY,                          -- 团队 ID（雪花）
    team_name VARCHAR(100) NOT NULL,                -- 团队名称
    team_code VARCHAR(50),                          -- 团队编码
    description VARCHAR(500),                       -- 描述
    leader_id BIGINT,                               -- 负责人 → kh_user.id
    parent_id BIGINT NOT NULL DEFAULT 0,            -- 父团队 ID，0 为根
    sort INT NOT NULL DEFAULT 0,                    -- 排序
    status SMALLINT NOT NULL DEFAULT 1,             -- 0 禁用 1 启用
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_kh_team_parent_id ON kh_team(parent_id);

CREATE TABLE IF NOT EXISTS kh_team_member (
    id BIGINT PRIMARY KEY,                          -- 关联 ID（雪花）
    team_id BIGINT NOT NULL REFERENCES kh_team(id),
    user_id BIGINT NOT NULL REFERENCES kh_user(id),
    member_role VARCHAR(20) NOT NULL DEFAULT 'member', -- leader / member
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (team_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_kh_team_member_user_id ON kh_team_member(user_id);

-- ==================== AI 会话 ====================

CREATE TABLE IF NOT EXISTS kh_ai_session (
    id BIGINT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    title VARCHAR(80) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kh_ai_session_user_updated
    ON kh_ai_session(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS kh_ai_message (
    id BIGINT PRIMARY KEY,
    session_id BIGINT NOT NULL REFERENCES kh_ai_session(id) ON DELETE CASCADE,
    role VARCHAR(16) NOT NULL,
    content TEXT NOT NULL,
    sources JSONB,
    trace_id VARCHAR(64),
    meta JSONB,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kh_ai_message_session_id
    ON kh_ai_message(session_id, created_at);

CREATE INDEX IF NOT EXISTS idx_kh_ai_message_trace_id
    ON kh_ai_message(trace_id);

-- ==================== 回答反馈 ====================

CREATE TABLE IF NOT EXISTS kh_ai_feedback (
    id BIGINT PRIMARY KEY,
    message_id BIGINT NOT NULL REFERENCES kh_ai_message(id) ON DELETE CASCADE,
    session_id BIGINT NOT NULL REFERENCES kh_ai_session(id) ON DELETE CASCADE,
    trace_id VARCHAR(64),
    user_id BIGINT NOT NULL,
    rating SMALLINT NOT NULL,
    reason VARCHAR(200),
    status VARCHAR(16) NOT NULL DEFAULT 'open',
    admin_note TEXT,
    handled_by BIGINT,
    handled_at TIMESTAMP,
    promoted_case_id BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_kh_ai_feedback_session
    ON kh_ai_feedback(session_id, created_at);

CREATE INDEX IF NOT EXISTS idx_kh_ai_feedback_status
    ON kh_ai_feedback(status, created_at);

CREATE INDEX IF NOT EXISTS idx_kh_ai_feedback_rating
    ON kh_ai_feedback(rating, created_at);

CREATE INDEX IF NOT EXISTS idx_kh_ai_feedback_trace
    ON kh_ai_feedback(trace_id);

-- ==================== 评测用例（反馈回流） ====================

CREATE TABLE IF NOT EXISTS kh_eval_case (
    id BIGINT PRIMARY KEY,
    feedback_id BIGINT NOT NULL UNIQUE
        REFERENCES kh_ai_feedback(id) ON DELETE CASCADE,
    message_id BIGINT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    answerable BOOLEAN NOT NULL DEFAULT true,
    gold_doc_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
    key_points JSONB NOT NULL DEFAULT '[]'::jsonb,
    must_not_contain JSONB NOT NULL DEFAULT '[]'::jsonb,
    export_batch VARCHAR(64),
    exported_at TIMESTAMP,
    created_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kh_eval_case_export
    ON kh_eval_case(export_batch, created_at);

CREATE INDEX IF NOT EXISTS idx_kh_eval_case_created
    ON kh_eval_case(created_at);

-- ==================== 运行观测 ====================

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

-- ==================== 知识库 ====================

CREATE TABLE IF NOT EXISTS kh_library (
    id BIGINT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(500),
    owner_id BIGINT,
    team_id BIGINT,
    is_public BOOLEAN NOT NULL DEFAULT false,
    chunk_strategy VARCHAR(20) NOT NULL DEFAULT 'fixed',
    chunk_size INT NOT NULL DEFAULT 512,
    chunk_overlap INT NOT NULL DEFAULT 64,
    retrieval_top_k INT NOT NULL DEFAULT 5,
    retrieval_min_score DOUBLE PRECISION NOT NULL DEFAULT 0.4,
    rerank_enabled BOOLEAN NOT NULL DEFAULT true,
    rebuild_status VARCHAR(16) NOT NULL DEFAULT 'idle',
    last_rebuilt_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    create_by BIGINT,
    update_by BIGINT,
    deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_kh_library_owner ON kh_library(owner_id);

CREATE INDEX IF NOT EXISTS idx_kh_library_team ON kh_library(team_id);

-- 一个库可关联多个团队；kh_library.team_id 保留一个版本做兼容
CREATE TABLE IF NOT EXISTS kh_library_team (
    library_id BIGINT NOT NULL REFERENCES kh_library(id) ON DELETE CASCADE,
    team_id BIGINT NOT NULL REFERENCES kh_team(id) ON DELETE CASCADE,
    PRIMARY KEY (library_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_kh_library_team_team
    ON kh_library_team(team_id);

ALTER TABLE kh_document ADD COLUMN IF NOT EXISTS library_id BIGINT;

UPDATE kh_document SET library_id = 100000000000000001 WHERE library_id IS NULL;

ALTER TABLE kh_document ALTER COLUMN library_id SET DEFAULT 100000000000000001;

ALTER TABLE kh_document ALTER COLUMN library_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_kh_document_library ON kh_document(library_id);

ALTER TABLE kh_document ADD COLUMN IF NOT EXISTS index_config JSONB;
