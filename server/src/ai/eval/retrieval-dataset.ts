import type { RetrievalItem } from "./retrieval.types";

/**
 * 检索消融评测集：只测「召回」，不调 LLM，可进 CI 门禁。
 *
 * <p>三类 query：</p>
 * <ul>
 *   <li>paraphrase：口语化 / 同义改写，不出现文档原词，检验语义召回</li>
 *   <li>identifier：编号、阈值、报错码，检验关键词召回</li>
 *   <li>unanswerable：语料里确实没有答案，检验会不会把同域干扰文档硬塞给模型</li>
 * </ul>
 *
 * <p>金标写「完整标题」，运行时解析成 documentId 判分：子串匹配会让「发布」
 * 同时命中两篇文档，把指标算得虚高。标题解析不到会直接报错，而不是静默记 0。</p>
 *
 * <p>语料见 scripts/seed-documents.mjs：23 篇文档，其中 12 篇为同域干扰。</p>
 */
export const RETRIEVAL_DATASET: RetrievalItem[] = [
  {
    id: "travel-hotel-paraphrase",
    query: "在外地住酒店的钱最多能报多少",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["差旅费用管理制度"],
    hardNegativeTitles: [],
  },
  {
    id: "travel-signoff",
    query: "出差预估费用超过五千谁还要加签？",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["差旅费用管理制度"],
    hardNegativeTitles: [],
  },
  {
    id: "vpn-collapse-paraphrase",
    query: "公司电脑连内网老是掉线怎么排查",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["信息安全管理制度"],
    hardNegativeTitles: [],
  },
  {
    id: "vpn-691-code",
    query: "VPN 报 691 是什么原因",
    suite: "identifier",
    answerable: true,
    relevantDocTitles: ["信息安全管理制度"],
    hardNegativeTitles: [],
  },
  {
    id: "release-rollback-paraphrase",
    query: "上线出故障怎么快速退回旧版本",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["生产环境变更与发布流程"],
    hardNegativeTitles: [],
  },
  {
    id: "release-window",
    query: "知识库上线怎么做灰度？谁负责窗口？",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["生产环境变更与发布流程"],
    hardNegativeTitles: [],
  },
  {
    id: "leave-over3-paraphrase",
    query: "请事假超过三天需要谁审批",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["考勤与休假管理办法"],
    hardNegativeTitles: [],
  },
  {
    id: "leave-annual-carry",
    query: "年假可以跨年结转吗",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["考勤与休假管理办法"],
    hardNegativeTitles: [],
  },
  {
    id: "procurement-stamp-paraphrase",
    query: "合同盖章前要找谁看条款",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["采购与付款流程"],
    hardNegativeTitles: [],
  },
  {
    id: "procurement-threshold",
    query: "单笔一万以上的采购要谁审批",
    suite: "identifier",
    answerable: true,
    relevantDocTitles: ["采购与付款流程"],
    hardNegativeTitles: [],
  },
  {
    id: "backup-verify-paraphrase",
    query: "怎么验证备份真的能恢复",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["数据备份与恢复预案"],
    hardNegativeTitles: [],
  },
  {
    id: "backup-schedule",
    query: "数据库全量备份每天几点跑",
    suite: "identifier",
    answerable: true,
    relevantDocTitles: ["数据备份与恢复预案"],
    hardNegativeTitles: [],
  },
  {
    id: "rrf-merge-paraphrase",
    query: "两路搜索结果怎么合并排序",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["Elasticsearch 混合检索设计与 RRF 调参"],
    hardNegativeTitles: [],
  },
  {
    id: "rrf-k-param",
    query: "RRF 公式里 k 值调大有什么影响",
    suite: "identifier",
    answerable: true,
    relevantDocTitles: ["Elasticsearch 混合检索设计与 RRF 调参"],
    hardNegativeTitles: [],
  },
  {
    id: "graph-extract-paraphrase",
    query: "实体和关系是怎么从文档里抽出来的",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["Neo4j 知识图谱建模说明"],
    hardNegativeTitles: [],
  },
  {
    id: "mq-fail-paraphrase",
    query: "发布后索引没建上，消息失败了怎么办",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["RabbitMQ 索引管线与失败处理"],
    hardNegativeTitles: [],
  },
  {
    id: "acl-visible-paraphrase",
    query: "一篇文档发出去后哪些同事能看到",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["文档发布审核与权限模型"],
    hardNegativeTitles: [],
  },
  {
    id: "complaint-urgent-paraphrase",
    query: "客户投诉很急多久必须回复",
    suite: "paraphrase",
    answerable: true,
    relevantDocTitles: ["客户投诉处理规范"],
    hardNegativeTitles: [],
  },
  // ---- 以下为不可答题：语料里没有对应制度，正确答案是「查不到 + 不编造」 ----
  {
    id: "unanswerable-annual-party",
    query: "公司年会抽奖规则是什么",
    suite: "unanswerable",
    answerable: false,
    relevantDocTitles: [],
    hardNegativeTitles: ["员工健康体检与关怀计划", "团队知识沉淀与归档规范"],
  },
  {
    id: "unanswerable-intern-defense",
    query: "实习生转正答辩要交哪些材料",
    suite: "unanswerable",
    answerable: false,
    relevantDocTitles: [],
    hardNegativeTitles: ["培训课程与外部学习管理"],
  },
  {
    id: "unanswerable-overtime-meal",
    query: "加班餐补怎么报、标准是多少",
    suite: "unanswerable",
    answerable: false,
    relevantDocTitles: [],
    hardNegativeTitles: ["报销单据填写指引"],
  },
  {
    id: "unanswerable-equity-vesting",
    query: "期权分几年归属，离职后怎么处理",
    suite: "unanswerable",
    answerable: false,
    relevantDocTitles: [],
    hardNegativeTitles: ["考勤与休假管理办法", "培训课程与外部学习管理"],
  },
];

/** 数据集版本：金标口径变化时递增，写进 baseline 便于回溯。 */
export const RETRIEVAL_DATASET_VERSION = "retrieval-v2";
