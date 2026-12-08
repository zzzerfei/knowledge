import { Body, Controller, Inject, Post } from '@nestjs/common';
import { SearchIndexService } from '../pipeline/search-index.service';
import { SearchDocumentsDto } from './dto/search.dto';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { PermissionCode } from '../common/constants/permissions';
import type { AuthUser } from '../auth/auth-user.interface';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  LIBRARY_ACCESS_PORT,
  type LibraryAccessPort,
} from '../library/library-access.port';

@Controller('search')
export class SearchController {
  constructor(
    private readonly searchIndex: SearchIndexService,
    @Inject(LIBRARY_ACCESS_PORT)
    private readonly libraryAccess: LibraryAccessPort,
  ) {}

  /** 关键词检索已发布文档（ES kh_document） */
  @Post()
  @RequirePermission(PermissionCode.search)
  async search(@Body() dto: SearchDocumentsDto, @CurrentUser() user: AuthUser) {
    const scope = await this.libraryAccess.readableScope(user);
    return this.searchIndex.searchDocuments({
      keyword: dto.keyword,
      page: dto.page,
      pageSize: dto.pageSize,
      categoryId: dto.categoryId,
      libraryId: dto.libraryId,
      authorId: dto.authorId,
      scope,
    });
  }
}
