import type { AuthUser } from '../auth/auth-user.interface';
import type { LibraryAccessScope } from './library-visibility';

/**
 * 库可见性端口：检索 / 搜索 / 文档服务只依赖这个接口。
 * 生产实现是 LibraryService；单测注入 fake，不连 PG / Redis。
 */
export interface LibraryAccessPort {
  readableScope(user?: AuthUser): Promise<LibraryAccessScope>;
}

export const LIBRARY_ACCESS_PORT = Symbol('LIBRARY_ACCESS_PORT');
