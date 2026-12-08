import {
  DOCUMENT_STATUS_LABEL,
  DocumentStatus,
} from '@knowledge-hub/shared';

export { DOCUMENT_STATUS_LABEL, DocumentStatus };

/**
 * PUT publish 允许的来源状态
 * Archived 可重新上架；PendingReview 在 publish 内单独拦截（不可重复提审）
 */
export function canPublishFrom(status: DocumentStatus): boolean {
  return (
    status === DocumentStatus.Draft ||
    status === DocumentStatus.Published ||
    status === DocumentStatus.Archived ||
    status === DocumentStatus.PendingReview
  );
}

/**
 * PATCH 更新时是否允许改正文/标题
 * 待审核期间禁止改内容；归档仅允许改元数据（若业务需要）
 */
export function canEditContent(status: DocumentStatus): boolean {
  return (
    status === DocumentStatus.Draft ||
    status === DocumentStatus.Published ||
    status === DocumentStatus.Archived
  );
}

/** 仅已发布文档可归档 */
export function canArchive(status: DocumentStatus): boolean {
  return status === DocumentStatus.Published;
}

/** 草稿或已发布可提交审核（已发布再提审会先清索引） */
export function canSubmitReview(status: DocumentStatus): boolean {
  return (
    status === DocumentStatus.Draft || status === DocumentStatus.Published
  );
}
