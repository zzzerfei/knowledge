import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { CategoryService } from './category.service';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { RoleCode } from '../common/constants/roles';

/**
 * 分类接口
 * - 读取：登录即可（文档编辑页、搜索页的下拉需要）
 * - 变更：管理员
 */
@Controller('categories')
export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  @Get('tree')
  tree() {
    return this.categoryService.tree();
  }

  @Get('list')
  list() {
    return this.categoryService.flat();
  }

  @Post()
  @Roles(RoleCode.ADMIN)
  @RequirePermission('document:category')
  create(@Body() dto: CreateCategoryDto) {
    return this.categoryService.create(dto);
  }

  @Put(':id')
  @Roles(RoleCode.ADMIN)
  @RequirePermission('document:category')
  update(@Param('id') id: string, @Body() dto: UpdateCategoryDto) {
    return this.categoryService.update(id, dto);
  }

  @Delete(':id')
  @Roles(RoleCode.ADMIN)
  @RequirePermission('document:category')
  remove(@Param('id') id: string) {
    return this.categoryService.remove(id);
  }
}
