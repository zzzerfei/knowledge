import { Module } from '@nestjs/common';
import { PipelineModule } from '../pipeline/pipeline.module';
import { LibraryModule } from '../library/library.module';
import { SearchController } from './search.controller';

@Module({
  imports: [PipelineModule, LibraryModule],
  controllers: [SearchController],
})
export class SearchModule {}
