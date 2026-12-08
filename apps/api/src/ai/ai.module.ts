import { Module } from '@nestjs/common';
import { PipelineModule } from '../pipeline/pipeline.module';
import { LibraryModule } from '../library/library.module';
import { AiChatService } from './ai-chat.service';
import { AiStreamService } from './ai-stream.service';
import { AiController } from './ai.controller';
import { AiFeedbackController } from './ai-feedback.controller';
import { AdminFeedbackController } from './admin-feedback.controller';
import { AiFeedbackService } from './ai-feedback.service';
import { FeedbackRepository } from './feedback.repository';
import { ChatSessionService } from './chat-session.service';
import { ChatShortMemoryService } from './chat-short-memory.service';
import { ChatLongMemoryService } from './chat-long-memory.service';
import { ChatQueryRewriteService } from './chat-query-rewrite.service';
import { HybridRetrievalService } from './hybrid-retrieval.service';
import { RerankerService } from './reranker.service';
import { WebSearchService } from './web-search.service';

@Module({
  imports: [PipelineModule, LibraryModule],
  controllers: [AiController, AiFeedbackController, AdminFeedbackController],
  providers: [
    AiFeedbackService,
    FeedbackRepository,
    AiChatService,
    AiStreamService,
    ChatSessionService,
    ChatShortMemoryService,
    ChatLongMemoryService,
    ChatQueryRewriteService,
    HybridRetrievalService,
    RerankerService,
    WebSearchService,
  ],
  exports: [AiFeedbackService, FeedbackRepository],
})
export class AiModule {}
