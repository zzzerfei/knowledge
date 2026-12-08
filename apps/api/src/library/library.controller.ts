import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { RequirePermission } from "../auth/decorators/require-permission.decorator";
import type { AuthUser } from "../auth/auth-user.interface";
import { PermissionCode } from "../common/constants/permissions";
import { LibraryService } from "./library.service";
import {
  CreateLibraryDto,
  LibraryItemDto,
  UpdateLibraryDto,
} from "./dto/library.dto";

/** 知识库接口：读用 document:list 权限，写沿用 document:create/edit */
@ApiTags("libraries")
@ApiBearerAuth("bearer")
@Controller("libraries")
export class LibraryController {
  constructor(private readonly libraries: LibraryService) {}

  /** 当前用户可读的库列表 */
  @Get()
  @RequirePermission(PermissionCode.documentList)
  @ApiOkResponse({ type: [LibraryItemDto] })
  list(@CurrentUser() user: AuthUser) {
    return this.libraries.list(user);
  }

  /** 库详情（含文档数、重建状态） */
  @Get(":id")
  @RequirePermission(PermissionCode.documentList)
  @ApiOkResponse({ type: LibraryItemDto })
  findOne(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.libraries.findOne(id, user);
  }

  /** 新建库 */
  @Post()
  @RequirePermission(PermissionCode.documentCreate)
  @ApiOkResponse({ type: LibraryItemDto })
  create(@Body() dto: CreateLibraryDto, @CurrentUser() user: AuthUser) {
    return this.libraries.create(dto, user);
  }

  /** 更新库配置；返回 needRebuild 提示是否需要手动重建 */
  @Patch(":id")
  @RequirePermission(PermissionCode.documentEdit)
  @ApiOkResponse({ type: LibraryItemDto })
  update(
    @Param("id") id: string,
    @Body() dto: UpdateLibraryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.libraries.update(id, dto, user);
  }

  /** 删除库（级联清理库内文档与索引） */
  @Delete(":id")
  @RequirePermission(PermissionCode.documentDelete)
  remove(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.libraries.remove(id, user);
  }

  /** 手动整库重建（按当前切分配置重新分块→嵌入） */
  @Post(":id/reindex")
  @RequirePermission(PermissionCode.documentEdit)
  reindex(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.libraries.reindex(id, user);
  }
}
